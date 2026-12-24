import contextlib
import importlib.util
import io
import os
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location("monitor_health", Path(__file__).resolve().parents[2] / ".github/scripts/monitor_health.py")
monitor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(monitor)


class MonitorHealthTest(unittest.TestCase):
    def run_monitor(self, env, effects):
        output = io.StringIO()
        with patch.dict(os.environ, env, clear=True), patch.object(monitor, "get_json", side_effect=effects) as request, patch.object(monitor.time, "sleep") as sleep, contextlib.redirect_stdout(output):
            result = monitor.main()
            return result, output.getvalue(), request.call_count, sleep.call_count

    def test_missing_key_probes_public_api_and_labels_readiness_unknown(self):
        result, output, requests, sleeps = self.run_monitor(
            {"DAYLOOP_HEALTH_BASE_URL": "https://example.test/api/v1"}, [{"status": "ok"}])
        self.assertEqual((result, requests, sleeps), (1, 1, 0))
        self.assertIn("Public API health: OK", output)
        self.assertIn("database readiness unverified", output)

    def test_rate_limit_is_not_immediately_retried(self):
        result, output, requests, sleeps = self.run_monitor(
            {"DAYLOOP_HEALTH_BASE_URL": "https://example.test/api/v1", "DAYLOOP_ADMIN_KEY":"test-only"},
            [HTTPError("https://example.test/api/v1/health", 429, "Too Many Requests", {"x-render-routing":"hibernate-rate-limited"}, None)])
        self.assertEqual((result, requests, sleeps), (1, 1, 0))
        self.assertIn("HTTP 429; routing=hibernate-rate-limited", output)
        self.assertNotIn("test-only", output)

    def test_health_and_db_checked_separately(self):
        result, output, requests, sleeps = self.run_monitor(
            {"DAYLOOP_HEALTH_BASE_URL": "https://example.test/api/v1", "DAYLOOP_ADMIN_KEY":"test-only"},
            [{"status":"ok"}, {"status":"ready", "database":{"size_bytes":1}}])
        self.assertEqual((result, requests, sleeps), (0, 2, 0))
        self.assertIn("Backend and database ready.", output)
        self.assertNotIn("test-only", output)

    def test_502_is_bounded_and_preserves_routing(self):
        error = HTTPError("https://example.test/api/v1/health", 502, "Bad Gateway", {"x-render-routing":"no-deploy"}, None)
        result, output, requests, sleeps = self.run_monitor({"DAYLOOP_HEALTH_BASE_URL":"https://example.test/api/v1"}, [error,error,error])
        self.assertEqual((result, requests, sleeps), (1, 3, 2))
        self.assertIn("public API: HTTP 502; routing=no-deploy", output)


if __name__ == "__main__":
    unittest.main()
