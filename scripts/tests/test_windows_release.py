"""Windows publishing must be independent of the Android updater."""
import json
import hashlib
import os
import shutil
import subprocess
import tempfile
import textwrap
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
        self.assertFalse(config["bundle"]["createUpdaterArtifacts"])
        self.assertEqual(config["plugins"]["updater"]["endpoints"], ["https://github.com/vasan06/Dayloop/releases/download/windows-updater/latest.json"])
        capabilities = json.loads((ROOT / "desktop/src-tauri/capabilities/default.json").read_text())
        self.assertIn("updater:default", capabilities["permissions"])
        workflow = (ROOT / ".github/workflows/windows-desktop.yml").read_text()
        self.assertIn("TAURI_SIGNING_PRIVATE_KEY", workflow)
        self.assertIn("DayLoop-Windows-Setup.exe.sig", workflow)
        self.assertIn("windows-updater", workflow)
        self.assertNotIn("releases/latest/download/latest.json", workflow)

    def test_manual_installer_is_built_without_private_secret_and_feed_is_conditional(self):
        workflow = (ROOT / ".github/workflows/windows-desktop.yml").read_text()
        build = workflow.split("- name: Build production Windows installer", 1)[1].split("- name: Sign production Windows installer", 1)[0]
        self.assertNotIn("TAURI_SIGNING_PRIVATE_KEY", build)
        sign = workflow.split("- name: Sign production Windows installer", 1)[1].split("- name: Validate installer", 1)[0]
        self.assertIn("continue-on-error: true", sign)
        self.assertIn("-SignOnly", sign)
        self.assertIn("steps.sign.outcome", workflow)
        self.assertIn("needs.windows.outputs.signed == 'true'", workflow)
        self.assertIn("Manual download only", workflow)
        self.assertIn("if [ \"$SIGNED\" = true ]; then", workflow)

    @unittest.skipUnless(all(shutil.which(tool) for tool in ("bash", "jq", "sha256sum")), "POSIX release tools required")
    def test_publish_routes_manual_and_signed_assets_separately(self):
        workflow = (ROOT / ".github/workflows/windows-desktop.yml").read_text()
        script = textwrap.dedent(workflow.split("- name: Verify artifact and publish separate Windows preview", 1)[1].split("run: |\n", 1)[1])
        for signed in ("false", "true", "unknown"):
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                (root / "desktop/src-tauri").mkdir(parents=True)
                (root / "dist/windows").mkdir(parents=True)
                for source in ("desktop/release.json", "desktop/src-tauri/tauri.conf.json"):
                    shutil.copyfile(ROOT / source, root / source)
                files = root / "dist/windows"
                names = ["DayLoop-Windows-Setup.exe"]
                if signed == "true":
                    names += ["DayLoop-Windows-Setup.exe.sig", "updater-public-key.txt", "latest.json"]
                for name in names:
                    (files / name).write_bytes(b"test-fixture")
                (files / "SHA256SUMS.txt").write_text("".join(hashlib.sha256((files / name).read_bytes()).hexdigest() + "  " + name + "\n" for name in names))
                fake = root / "gh"
                fake.write_text('#!/bin/bash\nprintf "%s\\n" "$*" >> "$RUNNER_TEMP/gh.log"\nif [ "$2" = view ]; then exit 1; fi\n')
                fake.chmod(0o700)
                result = subprocess.run(["bash", "-c", script], cwd=root, env={**os.environ, "PATH":str(root)+os.pathsep+os.environ["PATH"], "RUNNER_TEMP":str(root), "SIGNED":signed, "GITHUB_REPOSITORY":"test/repo", "GITHUB_SHA":"fixture"}, capture_output=True,text=True)
                log = (root / "gh.log").read_text()
                if signed == "unknown":
                    self.assertNotEqual(result.returncode, 0)
                    self.assertNotIn("release create", log)
                else:
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertIn("windows-v", log)
                    self.assertIn("--latest=false", log)
                    if signed == "false":
                        self.assertNotIn("windows-updater", log)
                        self.assertNotIn(".exe.sig", log)
                        self.assertIn("Manual download only", (root / "windows-notes.md").read_text())
                    else:
                        self.assertIn("release create windows-updater", log)
                        self.assertIn(".exe.sig", log)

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
