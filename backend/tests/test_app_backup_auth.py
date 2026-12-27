import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient


def claims():
    now = int(time.time())
    return {
        "iss": "https://token.actions.githubusercontent.com",
        "aud": "dayloop-backup-export",
        "sub": "repo:vasan06@169540789/Dayloop@1419004891:environment:dayloop-backup",
        "repository": "vasan06/Dayloop", "repository_id": "1419004891",
        "repository_owner_id": "169540789",
        "environment": "dayloop-backup", "ref": "refs/heads/main", "ref_type": "branch",
        "workflow_ref": "vasan06/Dayloop/.github/workflows/dayloop-backup.yml@refs/heads/main",
        "runner_environment": "github-hosted", "event_name": "workflow_dispatch",
        "iat": now, "nbf": now, "exp": now + 300, "jti": "synthetic-jti",
        "run_id": "1234", "run_attempt": "1",
    }


@pytest.fixture
def signed_token(monkeypatch):
    from app.features.backup import auth
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    class JWK:
        def get_signing_keys(self):
            return [type("Key", (), {"key": key.public_key(), "key_id":"fixture"})()]
    monkeypatch.setattr(auth, "_jwks", JWK())
    def sign(**overrides):
        return jwt.encode({**claims(), **overrides}, key, algorithm="RS256", headers={"kid":"fixture"})
    return sign


@pytest.mark.parametrize("field,value", [
    ("repository_id", "42"), ("repository_owner_id", "42"), ("ref", "refs/heads/44"),
    ("event_name", "pull_request"), ("environment", "production"),
    ("workflow_ref", "vasan06/Dayloop/.github/workflows/dayloop-ci.yml@refs/heads/main"),
    ("aud", "other"), ("iss", "https://example.invalid"), ("sub", "other"),
    ("runner_environment", "self-hosted"), ("exp", 1),
])
def test_reject_wrong_identity(signed_token, field, value):
    from app.features.backup.auth import verify_workflow_token
    with pytest.raises(ValueError):
        verify_workflow_token(signed_token(**{field:value}))


def test_valid_workflow_and_legacy_subject(signed_token):
    from app.features.backup.auth import verify_workflow_token
    assert verify_workflow_token(signed_token())["run_id"] == "1234"
    assert verify_workflow_token(signed_token(sub="repo:vasan06/Dayloop:environment:dayloop-backup"))["run_id"] == "1234"


def test_endpoint_rejects_regular_admin_and_missing_auth(monkeypatch):
    from app.main import app
    from app.features.backup import routes
    monkeypatch.setattr(routes, "get_settings", lambda: {"app_env":"production"})
    monkeypatch.setenv("DAYLOOP_BACKUP_AGE_RECIPIENT", "age1pq1fixture")
    client = TestClient(app)
    endpoint = "/api/v1/internal/backups/snapshot"
    assert client.post(endpoint, headers={"X-DayLoop-Admin-Key":"fixture"}).status_code == 401
    assert client.post(endpoint, headers={"Authorization":"Bearer invalid"}).status_code == 401
    assert client.get(endpoint).status_code == 405


def test_disabled_in_development(monkeypatch):
    from app.main import app
    from app.features.backup import routes
    monkeypatch.setattr(routes, "get_settings", lambda: {"app_env":"development"})
    monkeypatch.setenv("DAYLOOP_BACKUP_AGE_RECIPIENT", "age1pq1fixture")
    assert TestClient(app).post("/api/v1/internal/backups/snapshot").status_code == 404


def test_only_authorized_workflow_can_download_and_replay_is_rejected(monkeypatch, signed_token):
    from contextlib import nullcontext
    from app.main import app
    from app.features.backup import routes
    monkeypatch.setattr(routes, "get_settings", lambda: {"app_env":"production"})
    monkeypatch.setattr(routes, "get_connection", lambda: nullcontext(object()))
    monkeypatch.setattr(routes, "_used", {})
    monkeypatch.setenv("DAYLOOP_BACKUP_AGE_RECIPIENT", "age1pq1fixture")
    called = []
    def build(conn, destination, recipient):
        called.append(recipient)
        destination.write_bytes(b"synthetic-ciphertext")
    monkeypatch.setattr(routes, "build_snapshot", build)
    client = TestClient(app)
    response = client.post("/api/v1/internal/backups/snapshot", headers={"Authorization":"Bearer "+signed_token()})
    assert response.status_code == 200
    assert response.headers["X-DayLoop-Backup-Format"] == "2"
    assert response.headers["Cache-Control"] == "no-store"
    assert response.content == b"synthetic-ciphertext"
    assert client.post("/api/v1/internal/backups/snapshot", headers={"Authorization":"Bearer "+signed_token()}).status_code == 409
    assert called == ["age1pq1fixture"]


def test_export_failure_does_not_leak_error(monkeypatch, signed_token):
    from contextlib import nullcontext
    from app.main import app
    from app.features.backup import routes
    monkeypatch.setattr(routes, "get_settings", lambda: {"app_env":"production"})
    monkeypatch.setattr(routes, "get_connection", lambda: nullcontext(object()))
    monkeypatch.setattr(routes, "_used", {})
    monkeypatch.setenv("DAYLOOP_BACKUP_AGE_RECIPIENT", "age1pq1fixture")
    def fail(*args):
        raise RuntimeError("private-database-url")
    monkeypatch.setattr(routes, "build_snapshot", fail)
    response = TestClient(app).post("/api/v1/internal/backups/snapshot", headers={"Authorization":"Bearer "+signed_token()})
    assert response.status_code == 503
    assert "private-database-url" not in response.text
    assert response.headers["X-DayLoop-Backup-Stage"] == "database_connection"
    assert response.headers["X-DayLoop-Backup-Reason"] == "internal_error"
