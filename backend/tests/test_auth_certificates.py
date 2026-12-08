import pytest

from app.core import auth


class CertificateResponse:
    headers = {"Cache-Control": "public, max-age=600"}

    def __init__(self, certificates):
        self.certificates = certificates

    def raise_for_status(self):
        pass

    def json(self):
        return self.certificates


def test_certificate_cache_reuses_known_key_and_accepts_rotation(monkeypatch):
    now = [10.0]
    responses = iter([{"key-one": "certificate-one"}, {"key-two": "certificate-two"}])
    requests = []

    def get_certificates(url, *, timeout):
        requests.append((url, timeout))
        return CertificateResponse(next(responses))

    monkeypatch.setattr(auth, "_CERT_CACHE", {"expires_at": 0.0, "next_attempt_at": 0.0, "certs": {}})
    monkeypatch.setattr(auth.time, "monotonic", lambda: now[0])
    monkeypatch.setattr(auth.requests, "get", get_certificates)

    assert auth._firebase_signing_cert("key-one") == "certificate-one"
    assert auth._firebase_signing_cert("key-one") == "certificate-one"
    assert len(requests) == 1

    # A key learned since the last fetch can be picked up at the next
    # refresh window without expiring or replacing still-valid cached keys.
    with pytest.raises(ValueError, match="signing key was not found"):
        auth._firebase_signing_cert("key-two")
    assert auth._firebase_signing_cert("key-one") == "certificate-one"
    assert len(requests) == 1
    now[0] += auth._CERT_REFRESH_INTERVAL
    assert auth._firebase_signing_cert("key-two") == "certificate-two"
    assert len(requests) == 2


@pytest.mark.parametrize("kid", ["", None, "a" * 129])
def test_key_id_requires_valid_metadata(monkeypatch, kid):
    monkeypatch.setattr(auth, "get_settings", lambda: {"firebase_project_id": "test"})
    monkeypatch.setattr(auth.jwt, "get_unverified_header", lambda _: {"kid": kid, "alg": "RS256"})
    with pytest.raises(ValueError, match="key ID is invalid"):
        auth.verify_firebase_id_token("unused")
