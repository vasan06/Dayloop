from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.features.profile import routes as profile


def test_profile_only_saves_valid_timezones(monkeypatch):
    written = []
    monkeypatch.setattr(profile, "fetch_one", lambda sql, values: written.append(values) or {"timezone": values[-2]})
    app = FastAPI()
    app.include_router(profile.router)
    app.dependency_overrides[profile.get_current_user] = lambda: {"id": "profile-user"}
    client = TestClient(app)
    data = {"username": "valid_name", "age": 23, "role": "student"}

    assert client.put("/profile", json={**data, "timezone": "Invalid/Location"}).status_code == 422
    assert not written
    response = client.put("/profile", json={**data, "timezone": " Asia/Kolkata "})
    assert response.status_code == 200
    assert response.json()["item"]["timezone"] == "Asia/Kolkata"
