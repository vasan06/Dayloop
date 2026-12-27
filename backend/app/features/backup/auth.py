"""Trust exactly the protected DayLoop backup workflow, not app/admin sessions."""
import threading
import time

import jwt

ISSUER = "https://token.actions.githubusercontent.com"
AUDIENCE = "dayloop-backup-export"
REPO = "vasan06/Dayloop"
REPO_ID = "1419004891"
OWNER_ID = "169540789"
ENVIRONMENT = "dayloop-backup"
MAIN = "refs/heads/main"
WORKFLOW = f"{REPO}/.github/workflows/dayloop-backup.yml@{MAIN}"
SUBJECTS = {
    f"repo:{REPO}:environment:{ENVIRONMENT}",
    f"repo:vasan06@{OWNER_ID}/Dayloop@{REPO_ID}:environment:{ENVIRONMENT}",
}
_jwks = jwt.PyJWKClient(f"{ISSUER}/.well-known/jwks", timeout=5)
_jwk_guard = threading.Lock()
_jwk_retry_after = 0.0


def _signing_key(kid: str):
    # Unknown key IDs must not force an outbound refresh for each attacker request.
    # PyJWKClient caches the provider's key set; rotation waits for its short TTL.
    global _jwk_retry_after
    if not _jwk_guard.acquire(blocking=False):
        raise ValueError("Backup identity verification busy")
    try:
        if time.monotonic() < _jwk_retry_after:
            raise ValueError("Backup identity temporarily unavailable")
        try:
            keys = _jwks.get_signing_keys()
        except (jwt.PyJWTError, OSError):
            _jwk_retry_after = time.monotonic() + 15
            raise ValueError("Backup identity temporarily unavailable") from None
        for key in keys:
            if key.key_id == kid:
                return key.key
        raise ValueError("Unknown backup signing key")
    finally:
        _jwk_guard.release()


def _require_context(claims: dict) -> None:
    expected = {
        "repository": REPO, "repository_id": REPO_ID, "repository_owner_id": OWNER_ID,
        "environment": ENVIRONMENT, "ref": MAIN, "ref_type": "branch",
        "workflow_ref": WORKFLOW, "runner_environment": "github-hosted",
    }
    if any(claims.get(k) != v for k, v in expected.items()):
        raise ValueError("Invalid backup identity")
    if claims.get("sub") not in SUBJECTS or claims.get("event_name") not in {"schedule", "workflow_dispatch"}:
        raise ValueError("Invalid backup identity")


def verify_workflow_token(token: str) -> dict:
    """No unverified claims, alternate issuers, or user-supplied directories."""
    try:
        if not token or len(token) > 16384:
            raise ValueError("Invalid backup identity")
        header = jwt.get_unverified_header(token)
        if header.get("alg") != "RS256" or not isinstance(header.get("kid"), str):
            raise ValueError("Invalid backup identity")
        # Only use unverified fields to reject obvious non-workflow traffic.
        # Authorization always requires cryptographic verification below.
        _require_context(jwt.decode(token, options={"verify_signature": False}))
        key = _signing_key(header["kid"])
        claims = jwt.decode(
            token, key, algorithms=["RS256"], issuer=ISSUER, audience=AUDIENCE,
            options={"require": ["iss", "aud", "sub", "iat", "nbf", "exp", "jti"]},
            leeway=15,
        )
        _require_context(claims)
        if not isinstance(claims["jti"], str) or not claims["jti"]:
            raise ValueError("Invalid backup identity")
        for name in ("run_id", "run_attempt"):
            if not isinstance(claims.get(name), str) or not claims[name].isdigit():
                raise ValueError("Invalid backup identity")
        if claims["exp"] - claims["iat"] > 600 or time.time() - claims["iat"] > 615:
            raise ValueError("Invalid backup identity")
        return claims
    except (jwt.PyJWTError, TypeError, KeyError, ValueError, OSError):
        raise ValueError("Invalid backup identity") from None
