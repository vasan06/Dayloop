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
    assert "Google Drive" in response.json()["detail"]
