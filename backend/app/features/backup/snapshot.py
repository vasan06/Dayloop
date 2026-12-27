"""Versioned, application-owned PostgreSQL exports, encrypted before transfer.

COPY preserves PostgreSQL's typed values, including nulls and exact decimals.
No raw records are written to disk: each table is piped directly through age.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

import psycopg
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row

# Referenced parents precede children. Self-references are checked at COPY end.
TABLES = {
    "users": "account", "projects": "projects", "tasks": "tasks",
    "task_dependencies": "tasks", "task_notes": "tasks",
    "note_pages": "notes", "note_blocks": "notes",
    "habits": "habits", "habit_schedules": "habits", "habit_entries": "habits",
    "streak_events": "habits", "finance_categories": "finance", "upi_accounts": "finance",
    "finance_transactions": "finance", "finance_transaction_requests": "finance",
    "finance_savings_entries": "finance", "upi_passbook_deposits": "finance",
    "budgets": "finance", "budget_category_limits": "finance",
    "savings_goals": "finance", "savings_contributions": "finance",
    "goals": "projects", "goal_milestones": "projects",
    "tracker_definitions": "trackers", "tracker_entries": "trackers",
    "calendar_events": "calendar", "notifications": "notifications",
    "notification_jobs": "notifications", "notification_deliveries": "notifications",
    "attachments": "media", "drive_media": "media", "drive_links": "media",
    "user_feedback": "admin", "admin_audit_log": "admin", "admin_workspace_archives": "admin",
    "shortcut_guide_opens": "account", "account_deletions": "account",
}
EXCLUDED = {
    "drive_connections", "drive_consent", "drive_transfer_connections", "drive_transfer_consent",
    "native_notification_actions",  # revocable tickets, never replay on recovery
    "sync_change_log",  # transaction IDs are not portable; rebuild then reset clients
}
PARENTS = {
    "task_dependencies": ("task_id", "tasks"),
    "note_blocks": ("page_id", "note_pages"),
    "habit_schedules": ("habit_id", "habits"), "habit_entries": ("habit_id", "habits"),
    "budget_category_limits": ("budget_id", "budgets"),
    "savings_contributions": ("savings_goal_id", "savings_goals"),
    "goal_milestones": ("goal_id", "goals"),
    "tracker_entries": ("tracker_id", "tracker_definitions"),
    "notification_deliveries": ("job_id", "notification_jobs"),
}
HEADER = b"age-encryption.org/v1\n"
LIMIT = 512 * 1024 * 1024
METADATA_LIMIT = 8 * 1024 * 1024
CHUNK = 1024 * 1024
LOCK_ID = 752031644
CREDENTIAL_COLUMN = re.compile(r"(token|password|client_secret|private_key|credential|code_verifier|ticket_hash)", re.I)


class BackupBusy(RuntimeError):
    pass


STAGES = frozenset({
    "recipient_check", "database_connection", "transaction_setup", "migration_check",
    "schema_check", "table_count", "table_export", "metadata_export", "archive_verify",
})
REASONS = frozenset({
    "missing_migrations", "missing_app_table", "credential_column",
    "database_error", "runtime_missing", "encryption_error", "timeout",
    "validation_failed", "filesystem_error", "internal_error",
})


class SnapshotFailure(RuntimeError):
    """Fixed stage/reason codes only; no exception messages or record contents."""
    def __init__(self, stage, reason, *, table=None, sqlstate=None):
        self.diagnostics = {
            "stage": stage if stage in STAGES else "database_connection",
            "reason": reason if reason in REASONS else "internal_error",
        }
        if table in TABLES:
            self.diagnostics["table"] = table
        if isinstance(sqlstate, str) and re.fullmatch(r"[A-Z0-9]{5}", sqlstate):
            self.diagnostics["sqlstate"] = sqlstate
        super().__init__(f"Backup failed: {self.diagnostics['stage']}/{self.diagnostics['reason']}")


@contextmanager
def snapshot_stage(stage, table=None):
    try:
        yield
    except (BackupBusy, SnapshotFailure):
        raise
    except Exception as exc:
        code = getattr(exc, "sqlstate", None)
        if isinstance(exc, psycopg.Error):
            reason = "database_error"
        elif isinstance(exc, FileNotFoundError):
            reason = "runtime_missing"
        elif isinstance(exc, (subprocess.TimeoutExpired, TimeoutError)):
            reason = "timeout"
        elif isinstance(exc, (BrokenPipeError, subprocess.CalledProcessError)):
            reason = "encryption_error"
        elif isinstance(exc, ValueError):
            reason = "validation_failed"
        elif isinstance(exc, OSError):
            reason = "filesystem_error"
        else:
            reason = "internal_error"
        raise SnapshotFailure(stage, reason, table=table, sqlstate=code) from None


def migration_metadata(applied: list[str], expected: list[str]) -> dict:
    # Long-lived deployments can retain migration names from retired schema
    # revisions. Require every current migration; preserve old history in the
    # encrypted metadata, but restore against the current, checked schema.
    if not expected or not set(expected).issubset(applied):
        raise SnapshotFailure("migration_check", "missing_migrations")
    return {"migrations": expected, "source_migrations": applied}


def age_path() -> str:
    bundled = Path(__file__).parent / "_bin" / "age"
    return str(bundled) if bundled.is_file() else (shutil.which("age") or "age")


def _path(table: str) -> str:
    return f"categories/{TABLES[table]}/{table}.csv.age"


def _members() -> set[str]:
    return {"metadata.json.age", *(_path(table) for table in TABLES)}


def _sha(stream) -> str:
    h = hashlib.sha256()
    for chunk in iter(lambda: stream.read(CHUNK), b""):
        h.update(chunk)
    return h.hexdigest()


def verify_archive(path: Path) -> dict:
    if path.stat().st_size > LIMIT:
        raise ValueError("Backup size cap exceeded")
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        if len(names) != len(set(names)) or set(names) != {"manifest.json", *_members()}:
            raise ValueError("Invalid backup member list")
        if sum(item.file_size for item in z.infolist()) > LIMIT:
            raise ValueError("Expanded size cap exceeded")
        if z.getinfo("manifest.json").file_size > METADATA_LIMIT:
            raise ValueError("Manifest too large")
        manifest = json.loads(z.read("manifest.json"))
        files = manifest.get("files", {})
        if manifest.get("format") != 2 or not isinstance(files, dict) or set(files) != _members():
            raise ValueError("Invalid app backup manifest")
        for member in files:
            with z.open(member) as f:
                if f.read(len(HEADER)) != HEADER:
                    raise ValueError("Unencrypted backup member")
            with z.open(member) as f:
                if _sha(f) != files[member]:
                    raise ValueError("Backup checksum mismatch")
        return manifest


def _expected_migrations() -> list[str]:
    root = Path(__file__).resolve().parents[3] / "migrations"
    return sorted(p.name for p in root.glob("*.sql"))


def _schema(conn) -> dict:
    rows = conn.execute("""
        SELECT table_name::text, column_name::text, data_type::text,
               udt_name::text, is_nullable::text
        FROM information_schema.columns WHERE table_schema='public'
        AND table_name = ANY(%s) ORDER BY table_name, ordinal_position
    """, (list(TABLES),)).fetchall()
    values = {table: [] for table in TABLES}
    for row in rows:
        table, name = row["table_name"], row["column_name"]
        if CREDENTIAL_COLUMN.search(name):
            raise SnapshotFailure("schema_check", "credential_column", table=table)
        values[table].append([name, row["data_type"], row["udt_name"], row["is_nullable"]])
    for table, columns in values.items():
        if not columns:
            raise SnapshotFailure("schema_check", "missing_app_table", table=table)
    return values


def _migrations(conn) -> list[str]:
    return [row["version"] for row in conn.execute(
        "SELECT version FROM public.schema_migrations ORDER BY version"
    ).fetchall()]


def _identifier(table: str):
    return sql.Identifier("public", table)


def _copy_statement(table: str, columns: list, direction: str):
    return sql.SQL("COPY {} ({}) {} WITH (FORMAT CSV, ENCODING 'UTF8')").format(
        _identifier(table), sql.SQL(",").join(sql.Identifier(c[0]) for c in columns),
        sql.SQL(direction),
    )


def _counts(conn, table, columns) -> tuple[int, dict]:
    names = {c[0] for c in columns}
    if table == "users":
        query = sql.SQL("SELECT id::text AS owner, count(*) AS n FROM {} GROUP BY id").format(_identifier(table))
    elif "user_id" in names:
        query = sql.SQL("SELECT user_id::text AS owner, count(*) AS n FROM {} GROUP BY user_id").format(_identifier(table))
    elif table in PARENTS:
        fk, parent = PARENTS[table]
        query = sql.SQL("SELECT p.user_id::text AS owner, count(*) AS n FROM {} t JOIN {} p ON t.{}=p.id GROUP BY p.user_id").format(
            _identifier(table), _identifier(parent), sql.Identifier(fk))
    else:
        return conn.execute(sql.SQL("SELECT count(*) AS n FROM {}").format(_identifier(table))).fetchone()["n"], {}
    pairs = conn.execute(query).fetchall()
    return sum(row["n"] for row in pairs), {row["owner"]: row["n"] for row in pairs if row["owner"] is not None}


def _encrypt_stream(chunks, recipient: str, destination: Path, remaining: int) -> int:
    """Bound plaintext size, propagate failed age and never persist plaintext."""
    written = 0
    with destination.open("xb") as output:
        with subprocess.Popen([age_path(), "-r", recipient], stdin=subprocess.PIPE,
                              stdout=output, stderr=subprocess.DEVNULL) as process:
            try:
                for chunk in chunks:
                    written += len(chunk)
                    if written > remaining:
                        raise ValueError("Backup exceeds configured size cap")
                    process.stdin.write(chunk)
                process.stdin.close()
                if process.wait(timeout=60):
                    raise subprocess.CalledProcessError(process.returncode, "age")
            except BaseException:
                process.kill()
                process.wait()
                raise
    return written


def build_snapshot(conn, destination: Path, recipient: str) -> None:
    with snapshot_stage("recipient_check"):
        if destination.exists() or not re.fullmatch(r"age1[a-z0-9]{50,4096}", recipient):
            raise ValueError("Invalid backup destination or age recipient")
        # Verify the actual configured public key and executable using empty
        # synthetic input before opening the live database export transaction.
        subprocess.run([age_path(), "-r", recipient], input=b"", stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, check=True, timeout=15)
    with tempfile.TemporaryDirectory(prefix="dayloop-snapshot-", dir=destination.parent) as temp:
        root = Path(temp)
        files: dict[str, str] = {}
        metadata: dict = {"tables": {}, "excluded_table_data": sorted(EXCLUDED)}
        remaining = LIMIT - 2 * METADATA_LIMIT
        with conn.transaction():
            with snapshot_stage("transaction_setup"):
                conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                conn.execute("SET LOCAL row_security = off")
                conn.execute("SET LOCAL statement_timeout = '120s'")
                conn.execute("SET LOCAL lock_timeout = '5s'")
                conn.execute("SET LOCAL DateStyle = 'ISO, YMD'")
                conn.execute("SET LOCAL TIME ZONE 'UTC'")
                if not conn.execute("SELECT pg_try_advisory_xact_lock(%s) AS acquired", (LOCK_ID,)).fetchone()["acquired"]:
                    raise BackupBusy("Backup already running")
            with snapshot_stage("migration_check"):
                metadata.update(migration_metadata(_migrations(conn), _expected_migrations()))
            with snapshot_stage("schema_check"):
                schema = _schema(conn)
            for table, columns in schema.items():
                with snapshot_stage("table_count", table):
                    count, owners = _counts(conn, table, columns)
                    metadata["tables"][table] = {"columns": columns, "count": count, "users": owners}
                with snapshot_stage("table_export", table):
                    member = _path(table)
                    target = root / member
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with conn.cursor().copy(_copy_statement(table, columns, "TO STDOUT")) as copy:
                        remaining -= _encrypt_stream(copy, recipient, target, remaining)
                    with target.open("rb") as f:
                        files[member] = _sha(f)
        with snapshot_stage("metadata_export"):
            encoded = json.dumps(metadata, separators=(",", ":"), sort_keys=True).encode()
            if len(encoded) > METADATA_LIMIT:
                raise ValueError("Backup index exceeds configured cap")
            target = root / "metadata.json.age"
            _encrypt_stream([encoded], recipient, target, METADATA_LIMIT)
            with target.open("rb") as f:
                files["metadata.json.age"] = _sha(f)
        with snapshot_stage("archive_verify"):
            manifest = {"format": 2, "created_at": datetime.now(timezone.utc).isoformat(), "files": files}
            try:
                with zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_STORED) as z:
                    z.writestr("manifest.json", json.dumps(manifest, sort_keys=True))
                    for member in sorted(files):
                        z.write(root / member, member)
                verify_archive(destination)
            except BaseException:
                destination.unlink(missing_ok=True)
                raise


def _decrypt_process(bundle: zipfile.ZipFile, member: str, key: Path, temp: Path):
    # Only ciphertext is extracted to the protected temp directory.
    target = temp / "cipher.age"
    with bundle.open(member) as source, target.open("wb") as out:
        shutil.copyfileobj(source, out, length=CHUNK)
    return subprocess.Popen([age_path(), "-d", "-i", str(key), str(target)],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)


def _read_metadata(bundle, key, temp) -> dict:
    with _decrypt_process(bundle, "metadata.json.age", key, temp) as process:
        try:
            raw = process.stdout.read(METADATA_LIMIT + 1)
            if len(raw) > METADATA_LIMIT or process.wait(timeout=30):
                raise ValueError("Invalid encrypted metadata")
            return json.loads(raw)
        except BaseException:
            process.kill()
            process.wait()
            raise


def restore_staging(bundle: Path, key: Path, dsn: str, signature: Path, public_key: Path) -> None:
    """Explicit staging-only, pre-migrated, empty application database."""
    if not conninfo_to_dict(dsn).get("dbname", "").startswith("dayloop_restore_"):
        raise ValueError("Restore target must be a dedicated staging dayloop_restore_* database")
    subprocess.run(["openssl", "dgst", "-sha256", "-verify", str(public_key),
                    "-signature", str(signature), str(bundle)],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    verify_archive(bundle)
    remaining = LIMIT
    with zipfile.ZipFile(bundle) as archive, tempfile.TemporaryDirectory(prefix="dayloop-restore-") as tmp:
        temp = Path(tmp)
        metadata = _read_metadata(archive, key, temp)
        with psycopg.connect(dsn, row_factory=dict_row) as conn:
            with conn.transaction():
                conn.execute("SET LOCAL row_security = off")
                conn.execute("SET LOCAL DateStyle = 'ISO, YMD'")
                conn.execute("SET LOCAL TIME ZONE 'UTC'")
                conn.execute("SELECT pg_advisory_xact_lock(%s)", (LOCK_ID,))
                if _migrations(conn) != metadata.get("migrations") or _migrations(conn) != _expected_migrations():
                    raise ValueError("Staging schema migration versions do not match")
                schema = _schema(conn)
                if set(metadata["tables"]) != set(TABLES) or any(
                    metadata["tables"][table]["columns"] != columns for table, columns in schema.items()
                ):
                    raise ValueError("Staging schema does not match backup")
                # Lock all application tables before emptiness checks.
                for table in [*TABLES, *sorted(EXCLUDED)]:
                    conn.execute(sql.SQL("LOCK TABLE {} IN ACCESS EXCLUSIVE MODE").format(_identifier(table)))
                    if conn.execute(sql.SQL("SELECT EXISTS(SELECT 1 FROM {}) AS present").format(_identifier(table))).fetchone()["present"]:
                        raise ValueError("Restore target must be empty")
                for table, columns in schema.items():
                    with _decrypt_process(archive, _path(table), key, temp) as process:
                        try:
                            with conn.cursor().copy(_copy_statement(table, columns, "FROM STDIN")) as copy:
                                for chunk in iter(lambda: process.stdout.read(CHUNK), b""):
                                    remaining -= len(chunk)
                                    if remaining < 0:
                                        raise ValueError("Restore size cap exceeded")
                                    copy.write(chunk)
                                if process.wait(timeout=60):
                                    raise ValueError("Backup decryption failed")
                        except BaseException:
                            process.kill()
                            process.wait()
                            raise
                    count, owners = _counts(conn, table, columns)
                    if count != metadata["tables"][table]["count"] or owners != metadata["tables"][table]["users"]:
                        raise ValueError("Restored table counts or user ownership differ")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["verify", "restore-staging"])
    parser.add_argument("archive", type=Path)
    parser.add_argument("--identity", type=Path)
    parser.add_argument("--signature", type=Path)
    parser.add_argument("--signer-public-key", type=Path)
    args = parser.parse_args()
    if args.command == "verify":
        verify_archive(args.archive)
    else:
        if not all((args.identity, args.signature, args.signer_public_key)):
            parser.error("Identity, signature and independently trusted public key required")
        restore_staging(args.archive, args.identity, os.environ["DAYLOOP_RESTORE_DATABASE_URL"],
                        args.signature, args.signer_public_key)
    print("Backup check completed")


if __name__ == "__main__":
    main()
