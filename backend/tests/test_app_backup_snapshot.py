import os
import re
import shutil
import subprocess
import uuid
from pathlib import Path

import psycopg
import pytest
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row


def test_policy_covers_every_migration_table():
    from app.features.backup.snapshot import TABLES, EXCLUDED
    migrations = Path(__file__).resolve().parents[1] / "migrations"
    created = set()
    for path in migrations.glob("*.sql"):
        created.update(re.findall(r"CREATE TABLE (?:IF NOT EXISTS )?([a-z_]+)", path.read_text(), re.I))
    assert created == set(TABLES) | set(EXCLUDED) | {"schema_migrations"}
    assert not set(TABLES) & set(EXCLUDED)
    assert {"users", "finance_savings_entries", "upi_passbook_deposits", "habit_entries", "account_deletions"} <= set(TABLES)


def test_manifest_rejects_plaintext_or_unknown_members(tmp_path):
    from app.features.backup.snapshot import verify_archive
    import zipfile
    import json
    path = tmp_path / "fake.zip"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("manifest.json", json.dumps({"format": 2, "files": {"metadata.json.age": "bad"}}))
        z.writestr("metadata.json.age", b"plaintext")
    with pytest.raises(ValueError):
        verify_archive(path)


def test_restore_requires_staging_name(tmp_path):
    from app.features.backup.snapshot import restore_staging
    with pytest.raises(ValueError, match="staging"):
        restore_staging(tmp_path / "not-there", tmp_path / "identity", "postgresql://localhost/production", tmp_path / "sig", tmp_path / "pub")


@pytest.mark.skipif(not os.getenv("DAYLOOP_TEST_APP_BACKUP_POSTGRES_URL"), reason="requires isolated PostgreSQL fixture")
def test_encrypted_app_backup_roundtrip(tmp_path, monkeypatch):
    from app.features.backup.snapshot import build_snapshot, restore_staging, verify_archive, age_path
    from app.db.migrate import apply_migrations
    from app.core.config import get_settings
    from app.core.database import get_pool
    fixture = os.environ["DAYLOOP_TEST_APP_BACKUP_POSTGRES_URL"]
    name = "dayloop_restore_" + uuid.uuid4().hex[:12]
    source_name = "dayloop_restore_" + uuid.uuid4().hex[:12]
    source = make_conninfo(fixture, dbname=source_name)
    destination = make_conninfo(fixture, dbname=name)
    from psycopg import sql
    keygen = Path(age_path()).with_name("age-keygen")
    if not keygen.exists():
        keygen = shutil.which("age-keygen")
    assert keygen
    key = tmp_path / "identity"
    subprocess.run([str(keygen), "-o", str(key)], check=True, capture_output=True)
    recipient = subprocess.check_output([str(keygen), "-y", str(key)], text=True).strip()
    with psycopg.connect(fixture, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(source_name)))
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        try:
            for dsn in (source, destination):
                monkeypatch.setenv("DATABASE_URL", dsn)
                get_settings.cache_clear()
                get_pool.cache_clear()
                apply_migrations()
                get_pool().close()
                get_pool.cache_clear()
            with psycopg.connect(source, row_factory=dict_row) as connection:
                connection.execute("INSERT INTO schema_migrations(version) VALUES ('retired_legacy_migration.sql')")
                first = connection.execute("INSERT INTO users(firebase_uid,email) VALUES ('fixture-a','a@example.invalid') RETURNING id").fetchone()["id"]
                second = connection.execute("INSERT INTO users(firebase_uid,email) VALUES ('fixture-b','b@example.invalid') RETURNING id").fetchone()["id"]
                connection.execute("INSERT INTO tasks(user_id,title,description) VALUES (%s,%s,%s),(%s,%s,%s)", (first,"first","comma, newline\n emoji 🐱",second,"second",""))
                connection.execute("INSERT INTO drive_connections(user_id,drive_owner,refresh_token) VALUES (%s,'fixture','DO-NOT-EXPORT')", (first,))
                connection.execute("CREATE TABLE public.provider_private(secret text)")
                connection.execute("INSERT INTO public.provider_private VALUES ('DO-NOT-EXPORT')")
            archive = tmp_path / "snapshot.zip"
            with psycopg.connect(source, row_factory=dict_row) as connection:
                build_snapshot(connection, archive, recipient)
            assert verify_archive(archive)["format"] == 2
            assert b"DO-NOT-EXPORT" not in archive.read_bytes()
            signer = tmp_path / "signer.pem"
            pub = tmp_path / "public.pem"
            sig = tmp_path / "snapshot.sig"
            subprocess.run(["openssl", "genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256", "-out", str(signer)], check=True)
            subprocess.run(["openssl", "pkey", "-in", str(signer), "-pubout", "-out", str(pub)], check=True)
            subprocess.run(["openssl", "dgst", "-sha256", "-sign", str(signer), "-out", str(sig), str(archive)], check=True)
            bad = tmp_path / "bad.sig"
            bad.write_bytes(b"invalid signature")
            with pytest.raises(subprocess.CalledProcessError):
                restore_staging(archive, key, destination, bad, pub)
            restore_staging(archive, key, destination, sig, pub)
            with psycopg.connect(destination) as conn:
                assert conn.execute("SELECT title,description FROM tasks ORDER BY title").fetchall() == [("first","comma, newline\n emoji 🐱"),("second","")]
                assert conn.execute("SELECT count(*) FROM users").fetchone()[0] == 2
                assert conn.execute("SELECT count(*) FROM drive_connections").fetchone()[0] == 0
                assert conn.execute("SELECT to_regclass('public.provider_private')").fetchone()[0] is None
            with pytest.raises(ValueError, match="empty"):
                restore_staging(archive, key, destination, sig, pub)
        finally:
            get_pool.cache_clear()
            get_settings.cache_clear()
            admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(source_name)))
            admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))


def test_migration_history_keeps_current_schema_and_records_legacy_versions():
    from app.features.backup.snapshot import migration_metadata, SnapshotFailure
    current = ["001_initial_schema.sql", "002_current.sql"]
    history = ["001_initial_schema.sql", "002_current.sql", "old_renamed_migration.sql"]
    assert migration_metadata(history, current) == {
        "migrations": current, "source_migrations": history,
    }
    with pytest.raises(SnapshotFailure) as exc:
        migration_metadata(history[:1], current)
    assert exc.value.diagnostics == {"stage": "migration_check", "reason": "missing_migrations"}


def test_snapshot_stage_reports_only_fixed_categories():
    from app.features.backup.snapshot import snapshot_stage, SnapshotFailure
    import psycopg
    with pytest.raises(SnapshotFailure) as exc:
        with snapshot_stage("table_export", "tasks"):
            raise psycopg.errors.InsufficientPrivilege("private record and connection data")
    assert exc.value.diagnostics == {"stage":"table_export","reason":"database_error",
                                     "table":"tasks","sqlstate":"42501"}
    assert "private record" not in str(exc.value)
