"""Preflight must fail closed without packaging or publishing duplicate releases."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
with patch.dict(os.environ, {"GITHUB_REPOSITORY": "vasan06/Dayloop"}):
    spec = importlib.util.spec_from_file_location("android_publisher", ROOT / "scripts/publish_android.py")
    publisher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(publisher)


class AndroidPublishPreflightTest(unittest.TestCase):
    release = {"version": "1.4.1", "build": 41, "androidVersionCode": 70}

    def gh(self, *args):
        if args[:2] == ("repo", "view"):
            return json.dumps({"visibility": "PUBLIC"})
        if args[:2] == ("release", "list"):
            return json.dumps(self.releases)
        if args[:2] == ("release", "view"):
            return json.dumps({
                "assets": [{"name": "DayLoop.apk"}],
                "body": '<!-- dayloop-update: {"version_code":69,"version_name":"1.4.0","sha256":"' + "a"*64 + '"} -->'
            })
        self.fail(f"Unexpected publishing operation: {args[:2]}")

    def test_existing_published_release_is_noop_only_in_preflight(self):
        self.releases = [{"tagName":"v1.4.1","isDraft":False,"isPrerelease":False}]
        with patch.object(publisher, "gh", self.gh):
            self.assertIsNone(publisher.validate_release(self.release, 80, skip_existing=True))
            with self.assertRaisesRegex(SystemExit, "already exists"):
                publisher.validate_release(self.release, 80)

    def test_existing_draft_fails_before_packaging(self):
        self.releases = [{"tagName":"v1.4.1","isDraft":True,"isPrerelease":False}]
        with patch.object(publisher, "gh", self.gh):
            with self.assertRaisesRegex(SystemExit, "draft"):
                publisher.validate_release(self.release, 80, skip_existing=True)

    def test_tag_without_release_blocks_new_build(self):
        self.releases = []
        with patch.object(publisher, "gh", self.gh), patch.object(publisher, "git_tag_exists", return_value=True):
            with self.assertRaisesRegex(SystemExit, "tag already exists"):
                publisher.validate_release(self.release, 80, skip_existing=True)

    def test_new_release_and_nonmonotonic_version_code(self):
        self.releases = [{"tagName":"v1.4.0","isDraft":False,"isPrerelease":False}]
        with patch.object(publisher, "gh", self.gh), patch.object(publisher, "git_tag_exists", return_value=False):
            self.assertEqual(publisher.validate_release(self.release, 80, skip_existing=True), "v1.4.1")
            with self.assertRaisesRegex(SystemExit, "Version code must exceed"):
                publisher.validate_release(self.release, 69)

    def test_manual_nonmain_artifact_does_not_query_release_or_publish(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "output"
            with patch.dict(os.environ, {"GITHUB_REF":"refs/heads/46","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_OUTPUT":str(output)}), patch.object(publisher, "gh") as gh:
                publisher.preflight()
                gh.assert_not_called()
                self.assertEqual(output.read_text(), "proceed=true\n")

    def test_main_duplicate_writes_skip_gate(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "output"
            with patch.dict(os.environ, {"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"push","GITHUB_OUTPUT":str(output),"GITHUB_RUN_NUMBER":"80","VERSION_OFFSET":"0"}), patch.object(publisher, "read_release", return_value=self.release), patch.object(publisher, "validate_release", return_value=None):
                publisher.preflight()
                self.assertEqual(output.read_text(), "proceed=false\n")

    def test_tag_lookup_fails_closed(self):
        with patch.object(publisher.subprocess, "run", return_value=subprocess.CompletedProcess([], 128)):
            with self.assertRaisesRegex(SystemExit, "check"):
                publisher.git_tag_exists("v1.4.1")
