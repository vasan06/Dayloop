"""Publish signed APK and update metadata atomically through a GitHub draft release."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import subprocess
import tempfile

repo = os.environ["GITHUB_REPOSITORY"]
if not re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
    raise SystemExit("Invalid GitHub repository")
def gh(*args):
    # Repository view takes the repository as a positional argument.
    # Release commands instead accept the --repo option.
    if args[:2] == ("repo", "view"):
        command = ["gh", "repo", "view", repo, *args[2:]]
    else:
        command = ["gh", *args, "--repo", repo]
    return subprocess.check_output(command, text=True)
def read_release():
    return json.loads(Path("release.json").read_text(encoding="utf-8"))


def git_tag_exists(tag):
    # Check the exact ref as well as releases, including older or orphaned tags.
    result = subprocess.run(["git", "ls-remote", "--exit-code", "--refs", "origin", f"refs/tags/{tag}"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    if result.returncode == 0:
        return True
    if result.returncode == 2:
        return False
    raise SystemExit("Unable to check the remote release tag; do not build or publish.")


def validate_release(release, code, *, skip_existing=False):
    if json.loads(gh("repo", "view", "--json", "visibility"))["visibility"] != "PUBLIC":
        raise SystemExit("Token-free updates require a public release repository.")
    version = release["version"]
    if not re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", version):
        raise SystemExit("Invalid semantic version")
    tag = f"v{version}"
    existing = json.loads(gh("release", "list", "--limit", "100", "--json", "tagName,isDraft,isPrerelease"))
    match = next((r for r in existing if r["tagName"] == tag), None)
    if match:
        if match["isDraft"]:
            raise SystemExit("An unfinished draft release already exists; inspect it before publishing.")
        if skip_existing:
            print("Release already exists; skipping Android publication. Increment release.json to publish a new APK.")
            return None
        raise SystemExit("Release tag already exists. Increment the product version before publishing.")
    if git_tag_exists(tag):
        raise SystemExit("Release tag already exists without a matching release; inspect it before publishing.")
    codes = []
    versions = []
    for r in existing:
        if r["isDraft"] or r["isPrerelease"]:
            continue
        old_tag = r["tagName"]
        if m := re.fullmatch(r"android-(\d+)", old_tag):
            codes.append(int(m.group(1)))
        elif not re.fullmatch(r"v\d+\.\d+\.\d+", old_tag):
            continue
        info = json.loads(gh("release", "view", old_tag, "--json", "body,assets"))
        if not any(asset["name"] == "DayLoop.apk" for asset in info["assets"]):
            continue
        match = re.search(r"<!-- dayloop-update:\s*(.*?)\s*-->", info["body"], re.S)
        if match:
            previous = json.loads(match.group(1))
        else:
            with tempfile.TemporaryDirectory() as legacy:
                gh("release", "download", old_tag, "--pattern", "update.json", "--dir", legacy)
                previous = json.loads((Path(legacy) / "update.json").read_text(encoding="utf-8"))
        if m := re.fullmatch(r"android-(\d+)", old_tag):
            if int(previous["version_code"]) != int(m.group(1)):
                raise SystemExit(f"Version code mismatch on {old_tag}")
        if not re.fullmatch(r"[0-9a-fA-F]{64}", previous["sha256"]):
            raise SystemExit(f"Invalid APK checksum on {old_tag}")
        codes.append(int(previous["version_code"]))
        versions.append(tuple(map(int, previous["version_name"].split("."))))
    if codes and code <= max(codes):
        raise SystemExit("Version code must exceed all published Android releases.")
    if versions and tuple(map(int, version.split("."))) <= max(versions):
        raise SystemExit("Increment the semantic product version before publishing.")
    return tag


def preflight():
    ref = os.environ["GITHUB_REF"]
    # Manual non-main dispatch remains an artifact-only build. No release
    # metadata or credentials are inspected for that explicitly requested build.
    if ref != "refs/heads/main":
        if os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch":
            raise SystemExit("Automatic Android releases are main-only.")
        proceed = True
    else:
        release = read_release()
        try:
            offset = int(os.getenv("VERSION_OFFSET") or "0")
            code = int(os.environ["GITHUB_RUN_NUMBER"]) + offset
            baseline = int(release.get("androidVersionCode", release["build"]))
        except (ValueError, KeyError, TypeError):
            raise SystemExit("Invalid Android release version code or offset.") from None
        if code < baseline or code > 2100000000:
            raise SystemExit("Set DAYLOOP_VERSION_OFFSET so CI version exceeds all installed builds.")
        proceed = validate_release(release, code, skip_existing=True) is not None
    with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as output:
        output.write(f"proceed={str(proceed).lower()}\n")


def publish():
    release = read_release()
    code = int(release.get("androidVersionCode", release["build"]))
    version = release["version"]
    # Revalidate against remote state just before publish. Preflight alone
    # cannot protect against races or intentional manual retries.
    tag = validate_release(release, code)
    apk = Path("mobile/android/app/build/outputs/apk/internal/app-internal.apk")
    if not 0 < apk.stat().st_size <= 100 * 1024 * 1024:
        raise SystemExit("APK exceeds native updater size limit")
    with apk.open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    notes = "\n".join(release["releases"][0]["changes"])
    row = dict(version_code=code,version_name=release["version"],product_build=release["build"],apk_url=f"https://github.com/{repo}/releases/download/{tag}/DayLoop.apk",
        sha256=sha,notes=notes,force_update=False,min_supported_code=1)
    body = "## What is new\n\n" + "\n".join("- " + line for line in notes.splitlines()) + "\n\n<!-- dayloop-update: " + json.dumps(row, ensure_ascii=True).replace("--","\\u002d\\u002d") + " -->\n"
    with tempfile.TemporaryDirectory() as directory:
        folder=Path(directory)
        shutil.copyfile(apk, folder/"DayLoop.apk")
        (folder/"update.json").write_text(json.dumps(row,indent=2),encoding="utf-8")
        (folder/"notes.md").write_text(body,encoding="utf-8")
        gh("release","create",tag,"--draft","--target",os.environ["GITHUB_SHA"],"--title",f"DayLoop v{version} — Build {release['build']}","--notes-file",str(folder/"notes.md"))
        gh("release","upload",tag,str(folder/"DayLoop.apk"),str(folder/"update.json"))
        check=folder/"verify"
        check.mkdir()
        gh("release","download",tag,"--pattern","DayLoop.apk","--dir",str(check))
        with (check/"DayLoop.apk").open("rb") as stream:
            if hashlib.file_digest(stream,"sha256").hexdigest()!=sha:
                raise SystemExit("Uploaded checksum mismatch; release remains draft")
        gh("release","edit",tag,"--draft=false","--latest")
        print(f"Published verified Android build {code}")

if __name__ == "__main__":
    if sys.argv[1:] == ["--preflight"]:
        preflight()
    elif not sys.argv[1:]:
        publish()
    else:
        raise SystemExit("Usage: publish_android.py [--preflight]")
