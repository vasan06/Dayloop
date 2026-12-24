"""Encrypted PostgreSQL snapshots with category/user indexes and staging restore.

The database remains authoritative. The snapshot is a single consistent
pg_dump archive, with encrypted per-category per-user counts for discovery.
No live writes are made, and OAuth grants are deliberately not exported.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
import zipfile

EXCLUDED_TABLE_DATA = {"drive_connections", "drive_consent", "drive_transfer_connections", "drive_transfer_consent"}
CHILD_OWNER = {
    "task_dependencies": ("task_id", "tasks"),
    "note_blocks": ("page_id", "note_pages"),
    "habit_schedules": ("habit_id", "habits"),
    "habit_entries": ("habit_id", "habits"),
    "budget_category_limits": ("budget_id", "budgets"),
    "savings_contributions": ("savings_goal_id", "savings_goals"),
    "goal_milestones": ("goal_id", "goals"),
    "tracker_entries": ("tracker_id", "tracker_definitions"),
    "notification_deliveries": ("job_id", "notification_jobs"),
    "task_notes": ("task_id", "tasks"),
}
CATEGORY_PREFIXES = {
    "finance": ("finance_", "budget", "savings_", "upi_"),
    "habits": ("habit", "streak_"),
    "tasks": ("task",),
    "projects": ("project", "goal"),
    "notes": ("note",),
    "calendar": ("calendar_",),
    "trackers": ("tracker_",),
    "account": ("users", "account_", "shortcut_"),
    "notifications": ("notification", "native_notification"),
    "media": ("drive_", "attachment"),
    "admin": ("admin_", "user_feedback"),
}
SAFE_PATH = re.compile(r"(?:database\.dump\.age|categories/[a-z]+/users\.json\.age)")
MAX_BUNDLE_BYTES = 512 * 1024 * 1024
HEADER = b"age-encryption.org/v1\n"


def category_for(table: str) -> str:
    return next((category for category, prefixes in CATEGORY_PREFIXES.items()
                 if table.startswith(prefixes)), "system")


def digest(stream) -> str:
    sha = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        sha.update(chunk)
    return sha.hexdigest()


def verify_bundle(path: Path) -> dict:
    if path.stat().st_size > MAX_BUNDLE_BYTES:
        raise ValueError("Backup exceeds the configured snapshot size cap")
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        if len(names) != len(set(names)) or "manifest.json" not in names:
            raise ValueError("Invalid backup archive")
        if any(n != "manifest.json" and not SAFE_PATH.fullmatch(n) for n in names):
            raise ValueError("Unexpected backup member")
        if sum(i.file_size for i in z.infolist()) > MAX_BUNDLE_BYTES:
            raise ValueError("Backup exceeds the configured expanded size cap")
        manifest = json.loads(z.read("manifest.json"))
        files = manifest.get("files")
        if manifest.get("format") != 1 or not isinstance(files, dict) or "database.dump.age" not in files or set(names) != {"manifest.json", *files}:
            raise ValueError("Invalid backup manifest")
        for name, expected in files.items():
            with z.open(name) as f:
                if f.read(len(HEADER)) != HEADER:
                    raise ValueError("Unencrypted backup member")
            with z.open(name) as f:
                if digest(f) != expected:
                    raise ValueError("Backup checksum mismatch")
    return manifest


def encrypt_bytes(data: bytes, recipient: str, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["age", "-r", recipient, "-o", str(destination)], input=data,
                   stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True)


def columns_by_table(rows) -> dict[str, set[str]]:
    columns: dict[str, set[str]] = {}
    for table, column in rows:
        columns.setdefault(table, set()).add(column)
    return columns


def category_indexes(conn) -> dict:
    """Count records per user in the snapshot, including known nested tables."""
    from psycopg import sql
    rows = conn.execute("""
        SELECT c.table_name::text, c.column_name::text
        FROM information_schema.columns c
        JOIN information_schema.tables t USING (table_catalog, table_schema, table_name)
        WHERE c.table_schema='public' AND t.table_type='BASE TABLE'
        ORDER BY c.table_name, c.ordinal_position
    """).fetchall()
    # information_schema.sql_identifier[] may be returned by psycopg
    # as a PostgreSQL array literal string. Use individual text rows
    # instead so a metadata type change cannot split names into characters.
    columns = columns_by_table(rows)
    # Fail closed on newly introduced credential columns before exporting.
    for table, cols in columns.items():
        if table not in EXCLUDED_TABLE_DATA and any(
            re.search(r"(refresh_token|access_token|password|client_secret|private_key|credential|code_verifier)", c, re.I)
            for c in cols
        ):
            raise ValueError("New credential-bearing table requires backup policy review")
    result: dict = {}
    for table, cols in columns.items():
        if table in EXCLUDED_TABLE_DATA:
            continue
        bucket = result.setdefault(category_for(table), {"tables": {}, "users": {}})
        identifier = sql.Identifier("public", table)
        if table == "users":
            query = sql.SQL("SELECT id::text, count(*) FROM {} GROUP BY id").format(identifier)
        elif "user_id" in cols:
            query = sql.SQL("SELECT user_id::text, count(*) FROM {} GROUP BY user_id").format(identifier)
        elif table in CHILD_OWNER:
            fk, parent = CHILD_OWNER[table]
            if fk not in cols or "user_id" not in columns.get(parent, set()):
                raise ValueError("Backup ownership mapping requires review")
            query = sql.SQL("SELECT p.user_id::text, count(*) FROM {} c JOIN {} p ON c.{}=p.id GROUP BY p.user_id").format(
                identifier, sql.Identifier("public", parent), sql.Identifier(fk))
        else:
            bucket["tables"][table] = conn.execute(sql.SQL("SELECT count(*) FROM {}").format(identifier)).fetchone()[0]
            continue
        pairs = conn.execute(query).fetchall()
        bucket["tables"][table] = sum(count for _, count in pairs)
        for user, count in pairs:
            if user is not None:
                bucket["users"].setdefault(user, {})[table] = count
    return result


def write_snapshot(destination: Path, dsn: str, recipient: str, *, require_tls: bool = True) -> None:
    import psycopg
    from psycopg.conninfo import conninfo_to_dict
    if destination.exists():
        raise ValueError("Refusing to overwrite an existing snapshot")
    if not recipient.startswith("age1"):
        raise ValueError("An age public recipient is required")
    if require_tls and conninfo_to_dict(dsn).get("sslmode") != "verify-full":
        raise ValueError("Production backup connection must use sslmode=verify-full")
    with tempfile.TemporaryDirectory(prefix="dayloop-encrypted-") as temp:
        root = Path(temp)
        encrypted_dump = root / "database.dump.age"
        # The export transaction remains open until pg_dump and indexes finish.
        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY")
            try:
                snapshot = conn.execute("SELECT pg_export_snapshot()").fetchone()[0]
                indexes = category_indexes(conn)
                command = ["pg_dump", "-Fc", "--no-owner", "--no-acl",
                           "--snapshot=" + snapshot]
                command += ["--exclude-table-data=public." + t for t in sorted(EXCLUDED_TABLE_DATA)]
                with subprocess.Popen(command, env=_pg_environment(dsn),
                                      stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as dump:
                    try:
                        encrypted = subprocess.run(["age", "-r", recipient, "-o", str(encrypted_dump)],
                                                   stdin=dump.stdout, stdout=subprocess.DEVNULL,
                                                   stderr=subprocess.PIPE)
                    finally:
                        dump.stdout.close()
                    if dump.wait() != 0 or encrypted.returncode != 0:
                        raise RuntimeError("Database dump or encryption failed")
                for category, contents in indexes.items():
                    encrypt_bytes(json.dumps(contents, separators=(",", ":")).encode(), recipient,
                                  root / "categories" / category / "users.json.age")
            finally:
                conn.execute("ROLLBACK")
        files = {}
        for path in root.rglob("*.age"):
            with path.open("rb") as f:
                files[path.relative_to(root).as_posix()] = digest(f)
        manifest = {"format": 1, "created_at": datetime.now(timezone.utc).isoformat(),
                    "files": files, "excluded_table_data": sorted(EXCLUDED_TABLE_DATA)}
        if sum(p.stat().st_size for p in root.rglob("*.age")) > MAX_BUNDLE_BYTES - 65536:
            raise ValueError("Backup is too large for the configured storage cap")
        destination.parent.mkdir(parents=True, exist_ok=True)
        created = False
        try:
            with zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_STORED) as z:
                created = True
                z.writestr("manifest.json", json.dumps(manifest, sort_keys=True))
                for name in files:
                    z.write(root / name, name)
            verify_bundle(destination)
        except Exception:
            if created:
                destination.unlink(missing_ok=True)
            raise


def verify_signature(bundle: Path, signature: Path, public_key: Path) -> None:
    subprocess.run(["openssl", "dgst", "-sha256", "-verify", str(public_key),
                    "-signature", str(signature), str(bundle)],
                   stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True)


def restore_staging(bundle: Path, key: Path, dsn: str, signature: Path, public_key: Path) -> None:
    """Restore only into an explicitly selected, empty staging database."""
    import psycopg
    from psycopg.conninfo import conninfo_to_dict
    name = conninfo_to_dict(dsn).get("dbname", "")
    if not name.startswith("dayloop_restore_"):
        raise ValueError("Restore target must be a dedicated dayloop_restore_* database")
    verify_signature(bundle, signature, public_key)
    verify_bundle(bundle)
    with psycopg.connect(dsn, autocommit=True) as conn:
        exists = conn.execute("""
            SELECT EXISTS (
                SELECT 1 FROM pg_namespace
                WHERE nspname NOT IN ('public', 'information_schema')
                  AND nspname NOT LIKE 'pg_%'
                UNION ALL
                SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='public'
                UNION ALL
                SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                WHERE n.nspname='public'
                UNION ALL
                SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
                WHERE n.nspname='public'
            )
        """).fetchone()[0]
        if exists:
            raise ValueError("Refusing to restore into a nonempty database")
    # Verify full authenticated decryption before pg_restore starts. Plaintext
    # is kept only in a mode-0700 temporary directory on the restore machine.
    with tempfile.TemporaryDirectory(prefix="dayloop-restore-") as temp:
        encrypted = Path(temp) / "database.dump.age"
        raw = Path(temp) / "database.dump"
        with zipfile.ZipFile(bundle) as z, z.open("database.dump.age") as src, encrypted.open("wb") as out:
            shutil.copyfileobj(src, out)
        subprocess.run(["age", "-d", "-i", str(key), "-o", str(raw), str(encrypted)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True)
        subprocess.run(["pg_restore", "--exit-on-error", "--single-transaction", "--no-owner", "--no-acl",
                        "--dbname=" + name, str(raw)],
                       env=_pg_environment(dsn),
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True)


def _pg_environment(dsn: str) -> dict:
    # pg_restore needs -d for database mode: supply all remaining connection
    # fields via environment rather than including passwords in argv.
    from psycopg.conninfo import conninfo_to_dict
    conn = conninfo_to_dict(dsn)
    allowed = {"host", "hostaddr", "port", "user", "password", "sslmode", "sslrootcert", "sslcert", "sslkey", "connect_timeout"}
    if set(conn) - allowed - {"dbname"}:
        raise ValueError("Unsupported restore connection option")
    # Discard ambient libpq variables so a different host/credential cannot
    # silently override this explicitly supplied connection.
    env = {k: v for k, v in os.environ.items() if not k.startswith("PG")}
    env.update({"PG" + key.upper(): str(value) for key, value in conn.items() if key in allowed})
    env["PGDATABASE"] = str(conn.get("dbname", ""))
    if not env["PGDATABASE"] or not conn.get("host") or not conn.get("user"):
        raise ValueError("Backup connection must explicitly identify database, host and user")
    return env


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    create = sub.add_parser("create")
    create.add_argument("archive", type=Path)
    check = sub.add_parser("verify")
    check.add_argument("archive", type=Path)
    restore = sub.add_parser("restore-staging")
    restore.add_argument("archive", type=Path)
    restore.add_argument("--identity", type=Path, required=True)
    restore.add_argument("--signature", type=Path, required=True)
    restore.add_argument("--signer-public-key", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.command == "create":
            write_snapshot(args.archive, os.environ["DAYLOOP_BACKUP_DATABASE_URL"],
                           os.environ["DAYLOOP_BACKUP_AGE_RECIPIENT"])
        elif args.command == "verify":
            verify_bundle(args.archive)
        else:
            restore_staging(args.archive, args.identity, os.environ["DAYLOOP_RESTORE_DATABASE_URL"],
                            args.signature, args.signer_public_key)
        print("Encrypted snapshot operation completed.")
    except Exception as exc:
        # Never print database connection strings, credentials or record data.
        raise SystemExit(f"Snapshot operation failed ({type(exc).__name__}). Check configuration and backup logs locally.") from None


if __name__ == "__main__":
    main()
