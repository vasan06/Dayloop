"""Windows publishing must be independent of the Android updater."""
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]

class WindowsReleaseTest(unittest.TestCase):
    def test_windows_version_matches_all_desktop_manifests(self):
        release = json.loads((ROOT / "desktop/release.json").read_text())
        config = json.loads((ROOT / "desktop/src-tauri/tauri.conf.json").read_text())
        package = json.loads((ROOT / "desktop/package.json").read_text())
        lock = json.loads((ROOT / "desktop/package-lock.json").read_text())
        self.assertEqual(release["version"], config["version"])
        self.assertEqual(release["version"], package["version"])
        self.assertEqual(release["version"], lock["version"])
        self.assertEqual(release["version"], lock["packages"][""]["version"])
        self.assertIn(f'version = "{release["version"]}"', (ROOT / "desktop/src-tauri/Cargo.toml").read_text())
        self.assertTrue(release["changes"])

    def test_publish_only_after_build_on_main_and_never_latest(self):
        workflow = (ROOT / ".github/workflows/windows-desktop.yml").read_text()
        self.assertIn("'desktop/release.json'", workflow)
        self.assertIn("needs: windows", workflow)
        self.assertIn("github.ref == 'refs/heads/main'", workflow)
        self.assertIn("--prerelease", workflow)
        self.assertIn("--latest=false", workflow)
        self.assertIn("DayLoop-Windows-Setup.exe", workflow)
        self.assertIn("SHA256SUMS.txt", workflow)
        self.assertNotIn("DayLoop.apk", workflow)

    def test_windows_actions_use_node24_runtime(self):
        workflow = (ROOT / ".github/workflows/windows-desktop.yml").read_text()
        for action in ("checkout@v5", "setup-node@v5", "upload-artifact@v6", "download-artifact@v7"):
            self.assertIn(f"actions/{action}", workflow)
