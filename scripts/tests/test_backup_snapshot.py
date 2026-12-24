import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import subprocess
import shutil
import unittest
import zipfile

SCRIPT = Path(__file__).resolve().parents[1] / "backup_snapshot.py"
spec = importlib.util.spec_from_file_location("backup_snapshot", SCRIPT)
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)

class BackupSnapshotTest(unittest.TestCase):
    def test_catalog_rows_preserve_complete_column_names(self):
        rows = [("habit_entries", "habit_id"), ("habits", "id"), ("habits", "user_id")]
        self.assertEqual(backup.columns_by_table(rows), {
            "habit_entries": {"habit_id"}, "habits": {"id", "user_id"}
        })

    def test_categories_partition_application_data_and_exclude_oauth_tokens(self):
        self.assertEqual(backup.category_for("habit_entries"), "habits")
        self.assertEqual(backup.category_for("finance_savings_entries"), "finance")
        self.assertEqual(backup.category_for("note_blocks"), "notes")
        self.assertEqual(backup.category_for("new_module"), "system")
        self.assertIn("drive_connections", backup.EXCLUDED_TABLE_DATA)
        self.assertIn("drive_transfer_consent", backup.EXCLUDED_TABLE_DATA)

    def test_verify_rejects_corrupted_and_extra_payloads(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / "snapshot.zip"
            data = b"age-encryption.org/v1\nexample"
            manifest = {"format": 1, "files": {"database.dump.age": hashlib.sha256(data).hexdigest()}}
            with zipfile.ZipFile(archive,"w") as z:
                z.writestr("manifest.json", json.dumps(manifest))
                z.writestr("database.dump.age", data)
            self.assertEqual(backup.verify_bundle(archive)["format"], 1)
            with zipfile.ZipFile(archive,"w") as z:
                z.writestr("manifest.json", json.dumps(manifest))
                z.writestr("database.dump.age", data + b"x")
            with self.assertRaises(ValueError):
                backup.verify_bundle(archive)
            with zipfile.ZipFile(archive,"w") as z:
                z.writestr("manifest.json", json.dumps(manifest))
                z.writestr("database.dump.age", data)
                z.writestr("../private.txt", b"secret")
            with self.assertRaises(ValueError):
                backup.verify_bundle(archive)

    @unittest.skipUnless(shutil.which("openssl"), "OpenSSL required")
    def test_signature_rejects_modification(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data, signature = root / "snapshot.zip", root / "snapshot.sig"
            private, public = root / "signer.pem", root / "signer.pub"
            data.write_bytes(b"fixture encrypted snapshot")
            subprocess.run(["openssl", "genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256", "-out", str(private)], check=True, capture_output=True)
            subprocess.run(["openssl", "pkey", "-in", str(private), "-pubout", "-out", str(public)], check=True, capture_output=True)
            subprocess.run(["openssl", "dgst", "-sha256", "-sign", str(private), "-out", str(signature), str(data)], check=True)
            backup.verify_signature(data, signature, public)
            data.write_bytes(b"tampered snapshot")
            with self.assertRaises(subprocess.CalledProcessError):
                backup.verify_signature(data, signature, public)
