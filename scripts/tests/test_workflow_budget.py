from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2] / ".github/workflows"

class WorkflowBudgetTest(unittest.TestCase):
    def test_pr_not_every_feature_branch_push(self):
        text = (ROOT / "dayloop-ci.yml").read_text().split("permissions:", 1)[0]
        self.assertIn("push:\n", text)
        self.assertIn("branches: [main]", text)
        self.assertNotIn("branches: ['**']", text)
        self.assertIn("pull_request:", text)
        self.assertIn("workflow_call:", text)

    def test_wake_opt_in_daily_health_preserved(self):
        wake = (ROOT / "dayloop-render-wake.yml").read_text()
        self.assertIn("vars.DAYLOOP_WAKE_ENABLED == 'true'", wake)
        self.assertIn("github.event_name == 'workflow_dispatch'", wake)
        self.assertIn("schedule:", (ROOT / "dayloop-health.yml").read_text())
