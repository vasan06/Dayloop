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
