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

    def test_signed_windows_release_has_separate_update_channel(self):
        config = json.loads((ROOT / "desktop/src-tauri/tauri.conf.json").read_text())
        self.assertTrue(config["bundle"]["createUpdaterArtifacts"])
        self.assertEqual(config["plugins"]["updater"]["endpoints"], ["https://github.com/vasan06/Dayloop/releases/download/windows-updater/latest.json"])
        capabilities = json.loads((ROOT / "desktop/src-tauri/capabilities/default.json").read_text())
        self.assertIn("updater:default", capabilities["permissions"])
        workflow = (ROOT / ".github/workflows/windows-desktop.yml").read_text()
        self.assertIn("TAURI_SIGNING_PRIVATE_KEY", workflow)
        self.assertIn("DayLoop-Windows-Setup.exe.sig", workflow)
        self.assertIn("windows-updater", workflow)
        self.assertNotIn("releases/latest/download/latest.json", workflow)

    def test_manifest_points_only_at_signed_versioned_windows_installer(self):
        import sys
        sys.path.insert(0, str(ROOT / "scripts"))
        from windows_update_manifest import manifest
        result = manifest({"version":"1.4.2", "changes":["A change"]}, "YWJjZA==")
        self.assertEqual(list(result["platforms"]), ["windows-x86_64"])
        self.assertTrue(result["platforms"]["windows-x86_64"]["url"].endswith("/windows-v1.4.2/DayLoop-Windows-Setup.exe"))
        self.assertEqual(result["platforms"]["windows-x86_64"]["signature"], "YWJjZA==")
        for bad in ("", "not a signature!", "http://evil.example"):
            with self.assertRaises(ValueError):
                manifest({"version":"1.4.2", "changes":["A change"]}, bad)

    def test_native_tauri_plugin_context_has_direct_json_dependency(self):
        # Tauri generates serde_json references for the updater plugin config.
        # A transitive dependency is not visible to the app crate.
        import tomllib
        cargo = tomllib.loads((ROOT / "desktop/src-tauri/Cargo.toml").read_text())
        self.assertIn("serde_json", cargo["dependencies"])
