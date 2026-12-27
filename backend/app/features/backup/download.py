"""GitHub Actions client: request short-lived identity and fetch ciphertext only."""
import os
from pathlib import Path
import sys
import time

import requests

from .auth import AUDIENCE
from .snapshot import CHUNK, LIMIT, verify_archive

API = "https://dayloop-ktpj.onrender.com/api/v1"


def download(destination: Path) -> None:
    # Wake the backend before obtaining the short-lived OIDC token.
    for _ in range(6):
        try:
            health = requests.get(f"{API}/health", timeout=20, allow_redirects=False)
            if health.status_code == 200:
                break
        except requests.RequestException:
            pass
        time.sleep(10)
    else:
        raise RuntimeError("Backup backend unavailable")
    response = requests.get(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"],
                            params={"audience": AUDIENCE},
                            headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]},
                            timeout=15, allow_redirects=False)
    if response.status_code != 200:
        raise RuntimeError("Workflow identity unavailable")
    token = response.json()["value"]
    if destination.exists():
        raise ValueError("Refusing to overwrite snapshot")
    try:
        with requests.post(f"{API}/internal/backups/snapshot", headers={"Authorization": "Bearer " + token},
                           timeout=(15, 300), stream=True, allow_redirects=False) as result:
            if (result.status_code != 200 or result.headers.get("X-DayLoop-Backup-Format") != "2"
                    or result.headers.get("Content-Type", "").split(";")[0] != "application/zip"):
                raise RuntimeError("App backup rejected or unavailable")
            count = 0
            with destination.open("xb") as out:
                for chunk in result.iter_content(CHUNK):
                    count += len(chunk)
                    if count > LIMIT:
                        raise ValueError("Backup size cap exceeded")
                    out.write(chunk)
            verify_archive(destination)
    except BaseException:
        destination.unlink(missing_ok=True)
        raise


if __name__ == "__main__":
    try:
        download(Path(sys.argv[1]))
    except Exception:
        # Never print token-bearing URLs, response bodies or secrets.
        raise SystemExit("Encrypted app backup download failed") from None
    print("Encrypted app snapshot verified")
