from contextlib import nullcontext
from types import SimpleNamespace

import pytest

from app.features.backup import download


def configure(monkeypatch, result):
    monkeypatch.setenv("ACTIONS_ID_TOKEN_REQUEST_URL", "https://oidc-fixture.invalid")
    monkeypatch.setenv("ACTIONS_ID_TOKEN_REQUEST_TOKEN", "fixture-request-token")
    def get(url, **kwargs):
        assert kwargs["allow_redirects"] is False
        if url.endswith("/health"):
            return SimpleNamespace(status_code=200)
        assert kwargs["params"] == {"audience": "dayloop-backup-export"}
        return SimpleNamespace(status_code=200, json=lambda: {"value":"fixture-oidc"})
    def post(url, **kwargs):
        assert url == download.API + "/internal/backups/snapshot"
        assert kwargs["headers"]["Authorization"] == "Bearer fixture-oidc"
        assert kwargs["allow_redirects"] is False
        return nullcontext(result)
    monkeypatch.setattr(download.requests, "get", get)
    monkeypatch.setattr(download.requests, "post", post)


def test_download_rejects_redirect_and_does_not_write(monkeypatch, tmp_path):
    configure(monkeypatch, SimpleNamespace(status_code=302, headers={}))
    target = tmp_path / "snapshot.zip"
    with pytest.raises(RuntimeError):
        download.download(target)
    assert not target.exists()


def test_download_rejects_wrong_format(monkeypatch, tmp_path):
    configure(monkeypatch, SimpleNamespace(status_code=200, headers={"Content-Type":"application/zip"}))
    target = tmp_path / "snapshot.zip"
    with pytest.raises(RuntimeError):
        download.download(target)
    assert not target.exists()


def test_download_rejects_over_limit_and_removes_partial_file(monkeypatch, tmp_path):
    configure(monkeypatch, SimpleNamespace(status_code=200, headers={"Content-Type":"application/zip","X-DayLoop-Backup-Format":"2"}, iter_content=lambda n: iter([b"123", b"456"])))
    monkeypatch.setattr(download, "LIMIT", 4)
    target = tmp_path / "snapshot.zip"
    with pytest.raises(ValueError):
        download.download(target)
    assert not target.exists()


def test_http_failure_diagnostics_do_not_echo_response_secrets(monkeypatch, tmp_path):
    from app.features.backup.download import BackupDownloadError
    configure(monkeypatch, SimpleNamespace(status_code=503, headers={
        "X-DayLoop-Backup-Stage":"table_export", "X-DayLoop-Backup-Reason":"database_error",
        "X-DayLoop-Backup-Table":"tasks", "X-DayLoop-Backup-SQLSTATE":"42501",
    }, text="Do not log secret body"))
    with pytest.raises(BackupDownloadError) as exc:
        download.download(tmp_path / "snapshot.zip")
    assert str(exc.value) == "Encrypted backup HTTP 503 (table_export/database_error/table=tasks/sqlstate=42501)"
    configure(monkeypatch, SimpleNamespace(status_code=503, headers={
        "X-DayLoop-Backup-Stage":"private-token-not-a-stage", "X-DayLoop-Backup-Table":"sensitive",
    }))
    with pytest.raises(BackupDownloadError) as exc:
        download.download(tmp_path / "snapshot.zip")
    assert str(exc.value) == "Encrypted backup HTTP 503"
