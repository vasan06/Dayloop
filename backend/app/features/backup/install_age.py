"""Install the checksum-pinned age runtime used by production and test fixtures."""
import hashlib
import os
from pathlib import Path
import platform
import shutil
import tarfile
import tempfile
import urllib.request

VERSION = "1.4.0"
DIGESTS = {
    "x86_64": ("amd64", "63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd"),
    "aarch64": ("arm64", "2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192e899eab436"),
}


def install():
    if platform.system() != "Linux" or platform.machine() not in DIGESTS:
        raise RuntimeError("Unsupported age build platform")
    arch, expected = DIGESTS[platform.machine()]
    # Upstream release asset digest, pinned independently of the download.
    name = f"age-v{VERSION}-linux-{arch}.tar.gz"
    url = f"https://github.com/FiloSottile/age/releases/download/v{VERSION}/{name}"
    output = Path(__file__).parent / "_bin"
    output.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        archive = Path(temp) / name
        with urllib.request.urlopen(url, timeout=90) as source, archive.open("wb") as target:
            shutil.copyfileobj(source, target)
        if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
            raise RuntimeError("Age package checksum mismatch")
        with tarfile.open(archive) as tar:
            for program in ("age", "age-keygen"):
                member = tar.getmember(f"age/{program}")
                if not member.isfile():
                    raise RuntimeError("Invalid age package")
                with tar.extractfile(member) as source, (Path(temp) / program).open("wb") as target:
                    shutil.copyfileobj(source, target)
                os.chmod(Path(temp) / program, 0o755)
                shutil.copy2(Path(temp) / program, output / program)


if __name__ == "__main__":
    install()
