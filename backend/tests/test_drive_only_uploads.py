from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.features.attachments import routes


def test_legacy_attachment_upload_never_writes_to_local_disk(monkeypatch):
    def unexpected():
        raise AssertionError("Legacy upload must not access local attachment storage.")

    monkeypatch.setattr(routes, "get_storage_root", unexpected)
    app = FastAPI()
    app.include_router(routes.router)
    app.dependency_overrides[routes.get_current_user] = lambda: {"id": "demo"}
    response = TestClient(app).post("/attachments", files={"file": ("draft.txt", b"sample", "text/plain")})
    assert response.status_code == 410
    assert "device-local" in response.json()["detail"]


def test_legacy_drive_links_are_owner_scoped_and_uncached(monkeypatch):
    def records(sql, params):
        assert "WHERE user_id=%s AND ready" in sql
        assert params == ("current-owner",)
        assert "refresh_token" not in sql
        return [{"id": "media", "name": "Original", "file_id": "private-file"}]

    monkeypatch.setattr(routes, "fetch_all", records)
    app = FastAPI()
    app.include_router(routes.router)
    app.dependency_overrides[routes.get_current_user] = lambda: {"id": "current-owner"}
    client = TestClient(app)
    response = client.get("/attachments/legacy-drive")
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert response.json() == {"items": [{"id": "media", "name": "Original", "file_id": "private-file"}]}
