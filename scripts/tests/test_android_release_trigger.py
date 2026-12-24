"""A desktop-only frontend merge must not publish a new Android APK."""
from pathlib import Path
import unittest

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/android-apk.yml"

class AndroidReleaseTriggerTest(unittest.TestCase):
    def test_push_only_when_android_release_metadata_or_native_files_change(self):
        trigger = WORKFLOW.read_text().split("concurrency:", 1)[0]
        self.assertIn("workflow_dispatch:", trigger)
        self.assertIn("branches: [main]", trigger)
        paths = {
            line.strip()[2:].strip("'\"")
            for line in trigger.splitlines()
            if line.strip().startswith("- '") or line.strip().startswith('- "')
        }
        self.assertEqual(paths, {"release.json", "mobile/**"})
