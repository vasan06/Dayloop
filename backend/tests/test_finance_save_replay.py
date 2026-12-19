from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.features.finance.routes import claim_transaction_request, transaction_request


def test_payload_key_and_signature():
    key = str(uuid4())
    payload = {"request_id": key, "amount": "20", "transaction_date": "2026-12-01"}
    assert str(transaction_request(payload)[0]) == key
    assert transaction_request(payload) == transaction_request(dict(reversed(list(payload.items()))))
    assert transaction_request(payload) != transaction_request({**payload, "amount": "21"})


def test_replay_returns_prior_row_and_rejects_changed_details():
    db, key, transaction_id = Mock(), uuid4(), uuid4()
    db.execute.return_value.fetchone.side_effect = [
        None, {"request_fingerprint": "same", "transaction_id": transaction_id}, {"id": transaction_id},
    ]
    assert claim_transaction_request(db, "owner", key, "same") == {"id": transaction_id}
    assert db.execute.call_args.args[1] == ("owner", transaction_id)
    db.execute.return_value.fetchone.side_effect = [None, {"request_fingerprint": "same", "transaction_id": transaction_id}]
    with pytest.raises(HTTPException) as mismatch:
        claim_transaction_request(db, "owner", key, "different")
    assert mismatch.value.status_code == 409


def test_postgres_duplicate_concurrent_creates_only_one_row(monkeypatch):
    import os
    from concurrent.futures import ThreadPoolExecutor

    from app.core.config import get_settings
    from app.core.database import execute, fetch_one
    from app.features.finance.routes import create_transaction, void_transaction

    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    monkeypatch.setitem(get_settings(), "database_url", url)
    owner, other = {"id": uuid4()}, {"id": uuid4()}
    for user in (owner, other):
        execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (user["id"], str(user["id"])))
    try:
        payload = {"amount": "20", "transaction_type": "expense", "transaction_date": "2026-12-01",
                   "category_name": "Travel", "request_id": str(uuid4()), "description": "Test"}
        with ThreadPoolExecutor(max_workers=2) as pool:
            ids = list(pool.map(lambda _: create_transaction(payload, owner)["item"]["id"], range(2)))
        assert ids[0] == ids[1]
        assert fetch_one("SELECT count(*) AS n FROM finance_transactions WHERE user_id=%s", (owner["id"],))["n"] == 1
        assert create_transaction(payload, other)["item"]["id"] != ids[0]
        with pytest.raises(HTTPException) as mismatch:
            create_transaction({**payload, "amount": "21"}, owner)
        assert mismatch.value.status_code == 409
        void_transaction(ids[0], owner)
        with pytest.raises(HTTPException) as deleted:
            create_transaction(payload, owner)
        assert deleted.value.status_code == 409
    finally:
        execute("DELETE FROM users WHERE id IN (%s,%s)", (owner["id"], other["id"]))
