from datetime import date, datetime, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.auth import get_current_user
from app.features.finance.routes import router

LEDGER = "/finance/savings-ledger"


@pytest.fixture
def api():
    owner = uuid4()
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_current_user] = lambda: {"id": owner}
    with TestClient(app) as client:
        yield client, owner


def test_read_is_owner_and_currency_scoped_and_not_cacheable(api):
    client, owner = api
    row = {
        "id": uuid4(), "entry_type": "deposit", "amount": Decimal("125.50"), "currency": "INR",
        "entry_date": date(2026, 12, 21), "note": "Trip fund",
        "created_at": datetime(2026, 12, 21, tzinfo=timezone.utc),
        "balance": Decimal("100.01"),
    }
    with patch("app.core.database.get_pool") as pool:
        connection = pool.return_value.connection.return_value.__enter__.return_value
        connection.execute.return_value.fetchall.return_value = [row]
        response = client.get(LEDGER, params={"currency": "inr"})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["balance"] == "100.01"
    assert response.json()["items"][0]["amount"] == "125.50"
    sql, params = connection.execute.call_args.args
    assert "finance_savings_entries" in sql
    assert "finance_transactions" not in sql
    assert params.count(owner) == params.count("INR") == 2


@pytest.mark.parametrize("changes", [
    {"amount": "0"}, {"amount": "-1"}, {"amount": "1.234"}, {"amount": "NaN"},
    {"amount": "0E+100"}, {"entry_date": "20261221"}, {"entry_date": "2026-02-30"},
    {"entry_type": "income"}, {"description": "Unrecognized field"}, {"note": "a\x00b"},
    {"note": "x" * 241}, {"id": "missing"}, {"currency": "NO"},
])
def test_savings_rejects_invalid_input_before_writing(api, changes):
    client, _ = api
    with patch("app.core.database.get_pool") as pool:
        response = client.post(LEDGER, json={
            "id": str(uuid4()), "entry_type": "deposit", "amount": "10.00",
            "entry_date": "2026-12-21", "currency": "INR", **changes,
        })
    assert response.status_code == 422
    pool.assert_not_called()


def test_postgres_savings_exact_balances_replay_and_member_isolation(monkeypatch, api):
    import os

    from app.core.config import get_settings
    from app.core.database import execute
    from app.features.finance.routes import get_summary, get_upi_passbook, set_upi_deposit

    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    monkeypatch.setitem(get_settings(), "database_url", url)
    client, owner = api
    other = uuid4()
    for user in (owner, other):
        execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (user, str(user)))
    entry = {"id": str(uuid4()), "entry_type": "deposit", "amount": "10.10", "entry_date": "2026-12-21", "currency": "INR"}
    withdrawal = {**entry, "id": str(uuid4()), "entry_type": "withdrawal", "amount": "2.03"}
    try:
        set_upi_deposit("2026-12", {"amount": "50.00"}, {"id": owner})
        assert client.post(LEDGER, json=entry).status_code == 201
        assert client.post(LEDGER, json=entry).status_code == 201
        assert client.post(LEDGER, json={**entry, "amount": "12.20"}).status_code == 409
        assert client.post(LEDGER, json=withdrawal).status_code == 201
        assert client.post(LEDGER, json={**entry, "id": str(uuid4()), "currency": "USD"}).status_code == 201
        result = client.get(LEDGER).json()
        assert result["balance"] == "8.07"
        assert {row["id"] for row in result["items"]} == {entry["id"], withdrawal["id"]}
        assert get_summary("2026-12", "INR", {"id": owner})["net"] == 0
        assert get_upi_passbook("2026-12", "INR", {"id": owner})["closing"] == "50.00"
        client.app.dependency_overrides[get_current_user] = lambda: {"id": other}
        assert client.get(LEDGER).json()["items"] == []
        assert client.delete(f"{LEDGER}/{entry['id']}").status_code == 404
        client.app.dependency_overrides[get_current_user] = lambda: {"id": owner}
        assert client.delete(f"{LEDGER}/{entry['id']}").status_code == 204
        assert client.delete(f"{LEDGER}/{entry['id']}").status_code == 204
        assert client.post(LEDGER, json=entry).status_code == 409
        assert client.get(LEDGER).json()["balance"] == "-2.03"
    finally:
        execute("DELETE FROM users WHERE id IN (%s,%s)", (owner, other))


def test_savings_cursor_tracks_last_visible_entry_not_the_lookahead(api):
    client, owner = api
    stamp = datetime(2026, 12, 21, tzinfo=timezone.utc)
    rows = [{
        "id": uuid4(), "entry_type": "deposit", "amount": Decimal("1.00"), "currency": "INR",
        "entry_date": stamp.date(), "note": "", "created_at": stamp,
        "balance": Decimal("21.00"),
    } for _ in range(21)]
    with patch("app.core.database.get_pool") as pool:
        connection = pool.return_value.connection.return_value.__enter__.return_value
        connection.execute.return_value.fetchall.side_effect = [rows, rows[20:]]
        first = client.get(LEDGER).json()
        second = client.get(LEDGER, params={"cursor": first["next_cursor"]}).json()
    assert len(first["items"]) == 20
    assert first["balance"] == second["balance"] == "21.00"
    assert second["next_cursor"] is None
    assert second["items"][0]["id"] == str(rows[20]["id"])
    sql, params = connection.execute.call_args.args
    assert "(entry_date,created_at,id) < (%s,%s,%s)" in sql
    assert params == (owner, "INR", owner, "INR", stamp.date(), stamp, rows[19]["id"], 21)
