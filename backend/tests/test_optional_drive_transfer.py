import pytest
from fastapi import HTTPException

from app.features.attachments import drive_transfer as drive


def test_resumable_session_url_stays_on_google_upload_endpoint():
    valid = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=test"
    assert drive.upload_url(valid) == valid
    for invalid in [
        valid.replace("www.googleapis.com", "example.com"),
        valid.replace("www.googleapis.com", "www.googleapis.com.evil.test"),
        valid.replace("www.googleapis.com", "other@www.googleapis.com"),
        valid.replace("https:", "http:"),
        valid.replace("/upload/", "/"),
        valid + "#ignored",
    ]:
        with pytest.raises(HTTPException):
            drive.upload_url(invalid)


def test_chunk_plan_uses_aligned_bounded_original_bytes():
    assert drive.upload_range(0, drive.CHUNK, drive.CHUNK + 13) == f"bytes 0-{drive.CHUNK-1}/{drive.CHUNK+13}"
    assert drive.upload_range(drive.CHUNK, 13, drive.CHUNK + 13) == f"bytes {drive.CHUNK}-{drive.CHUNK+12}/{drive.CHUNK+13}"
    assert drive.upload_range(1, 1, 2) == "bytes 1-1/2"
    assert drive.upload_range(0, 0, 0) == "bytes */0"
    for args in [(0, drive.CHUNK + 1, drive.CHUNK + 1), (0, 1, 2), (-1, 1, 2)]:
        with pytest.raises(HTTPException):
            drive.upload_range(*args)


def test_recovery_never_infers_a_remote_offset():
    assert drive.resume_offset(None, 200) == 0
    assert drive.resume_offset("bytes=0-127", 200) == 128
    for bad in ["bytes=9-127", "bytes=0-205", "bytes=0-x"]:
        with pytest.raises(HTTPException):
            drive.resume_offset(bad, 200)


def test_transfer_session_cannot_cross_workspaces_or_google_accounts(monkeypatch):
    key = drive.Fernet.generate_key()
    monkeypatch.setattr(drive, "config", lambda: ("client", "secret", "redirect", key))
    sealed = drive.seal_session("owner-a", "account-a",
        "https://www.googleapis.com/upload/drive/v3/files?upload_id=test", 123)
    assert drive.open_session(sealed, "owner-a", "account-a")["size"] == 123
    for owner, account in [("owner-b", "account-a"), ("owner-a", "account-b")]:
        with pytest.raises(HTTPException) as rejected:
            drive.open_session(sealed, owner, account)
        assert rejected.value.status_code == 404


def test_drive_copy_tags_stay_private_when_two_workspaces_connect_same_google_account():
    assert drive.workspace_tag("workspace-a") == drive.workspace_tag("workspace-a")
    assert drive.workspace_tag("workspace-a") != drive.workspace_tag("workspace-b")


def test_stream_mismatch_never_publishes_final_chunk():
    class Original:
        closed = False

        def iter_content(self, chunk_size):
            assert chunk_size == 256 * 1024
            yield b"first"
            yield b"last"

        def close(self):
            self.closed = True

    sample = Original()
    good = drive.hashlib.md5(b"firstlast", usedforsecurity=False).hexdigest()
    assert list(drive.verified_original(sample, 9, good)) == [b"first", b"last"]
    assert sample.closed
    corrupted = Original()
    stream = drive.verified_original(corrupted, 9, "0" * 32)
    assert next(stream) == b"first"
    with pytest.raises(IOError):
        next(stream)
    assert corrupted.closed
