"""Run with a dedicated test PostgreSQL service and age/pg_dump/pg_restore."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backup_snapshot as backup

DSN = os.getenv("DAYLOOP_TEST_BACKUP_DATABASE_URL", "")

@unittest.skipUnless(DSN and all(shutil.which(x) for x in ("age", "age-keygen", "pg_dump", "pg_restore", "openssl")), "isolated encryption/restore environment required")
class BackupRoundtripTest(unittest.TestCase):
    def test_encrypted_snapshot_category_index_and_restore(self):
        import psycopg
        from psycopg.conninfo import make_conninfo, conninfo_to_dict
        self.assertEqual(conninfo_to_dict(DSN)["dbname"], "dayloop_backup_ci")
        restore_dsn = make_conninfo(DSN, dbname="dayloop_restore_ci")
        with psycopg.connect(DSN, autocommit=True) as db:
            # This is a disposable dedicated CI database, never production.
            db.execute("CREATE TABLE users(id uuid PRIMARY KEY, email text)")
            db.execute("CREATE TABLE habits(id int PRIMARY KEY, user_id uuid REFERENCES users(id), name text)")
            db.execute("CREATE TABLE habit_entries(id int PRIMARY KEY, habit_id int REFERENCES habits(id), note text)")
            db.execute("CREATE TABLE drive_connections(user_id uuid REFERENCES users(id), refresh_token text)")
            db.execute("INSERT INTO users VALUES ('00000000-0000-0000-0000-000000000001','fixture@example.test')")
            db.execute("INSERT INTO habits VALUES (1,'00000000-0000-0000-0000-000000000001','Private habit')")
            db.execute("INSERT INTO habit_entries VALUES (1,1,'Confidential fixture note')")
            db.execute("INSERT INTO drive_connections VALUES ('00000000-0000-0000-0000-000000000001','excluded-token')")
            db.execute("CREATE DATABASE dayloop_restore_ci")
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            identity = root / "identity"
            subprocess.run(["age-keygen", "-o", str(identity)], capture_output=True, check=True)
            recipient = subprocess.check_output(["age-keygen", "-y", str(identity)], text=True).strip()
            archive = root / "snapshot.zip"
            backup.write_snapshot(archive, DSN, recipient, require_tls=False)
            manifest = backup.verify_bundle(archive)
            self.assertIn("categories/habits/users.json.age", manifest["files"])
            self.assertNotIn(b"Confidential fixture note", archive.read_bytes())
            self.assertNotIn(b"fixture@example.test", archive.read_bytes())
            with zipfile.ZipFile(archive) as z:
                data = z.read("categories/habits/users.json.age")
            index = json.loads(subprocess.check_output(["age", "-d", "-i", str(identity)], input=data))
            self.assertEqual(index["users"]["00000000-0000-0000-0000-000000000001"], {"habits": 1, "habit_entries": 1})
            signer, signer_public, signature = root / "signer.pem", root / "signer.pub", root / "snapshot.sig"
            subprocess.run(["openssl", "genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256", "-out", str(signer)], check=True, capture_output=True)
            subprocess.run(["openssl", "pkey", "-in", str(signer), "-pubout", "-out", str(signer_public)], check=True, capture_output=True)
            subprocess.run(["openssl", "dgst", "-sha256", "-sign", str(signer), "-out", str(signature), str(archive)], check=True)
            backup.restore_staging(archive, identity, restore_dsn, signature, signer_public)
            with psycopg.connect(restore_dsn) as db:
                self.assertEqual(db.execute("SELECT note FROM habit_entries").fetchone()[0], "Confidential fixture note")
                self.assertEqual(db.execute("SELECT count(*) FROM drive_connections").fetchone()[0], 0)
            with self.assertRaises(ValueError):
                backup.restore_staging(archive, identity, restore_dsn, signature, signer_public)
