"""Only deliberate Android release metadata changes should start APK publishing."""
from pathlib import Path
import unittest

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/android-apk.yml"


class AndroidReleaseTriggerTest(unittest.TestCase):
    def test_push_only_when_android_release_metadata_changes(self):
        trigger = WORKFLOW.read_text().split("concurrency:", 1)[0]
        self.assertIn("workflow_dispatch:", trigger)
        self.assertIn("branches: [main]", trigger)
        paths = {
            line.strip()[2:].strip("'\"")
            for line in trigger.splitlines()
            if line.strip().startswith("- '") or line.strip().startswith('- "')
        }
        self.assertEqual(paths, {"release.json"})

    def test_expensive_checks_and_build_require_preflight(self):
        workflow = WORKFLOW.read_text()
        self.assertIn("python3 scripts/publish_android.py --preflight", workflow)
        self.assertIn("needs: preflight", workflow)
        self.assertIn("needs.preflight.outputs.proceed == 'true'", workflow)
        self.assertIn("needs: [preflight, checks]", workflow)
        self.assertIn("if: github.ref == 'refs/heads/main'", workflow)
