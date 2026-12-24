from fastapi.testclient import TestClient
from app.core.config import get_settings
from app.main import create_app

def test_windows_client_preflight_preserves_explicit_origins(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://example.test")
    get_settings.cache_clear()
    try:
        client = TestClient(create_app())
        def preflight(origin):
            return client.options("/api/v1/health", headers={
                "Origin": origin, "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization,content-type",
            })
        for origin in ("http://tauri.localhost", "https://example.test"):
            response = preflight(origin)
            assert response.status_code == 200
            assert response.headers["access-control-allow-origin"] == origin
        assert preflight("https://untrusted.example").status_code == 400
        assert preflight("http://tauri.localhost.evil.example").status_code == 400
    finally:
        get_settings.cache_clear()
