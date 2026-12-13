from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.features.finance.routes import transaction_payment


def test_cash_and_legacy_require_no_account_lookup():
    db = Mock()
    assert transaction_payment(db, {}, "owner") == (None, None, None)
    assert transaction_payment(db, {"payment_method": "cash"}, "owner") == ("cash", None, None)
    db.execute.assert_not_called()


@pytest.mark.parametrize("payload", [{"payment_method":"upi"}, {"payment_method":"card"},
                                     {"payment_method":"cash","upi_account_id":str(uuid4())}])
def test_invalid_payment(payload):
    with pytest.raises(HTTPException):
        transaction_payment(Mock(), payload, "owner")


def test_snapshot_and_stale_account():
    db, account = Mock(), uuid4()
    payload = {"payment_method":"upi", "upi_account_id":str(account), "upi_account_name":"ignored"}
    db.execute.return_value.fetchone.return_value = {"name":"Everyday"}
    saved = transaction_payment(db, payload, "owner")
    sql, values = db.execute.call_args.args
    assert values == ("owner", account) and "archived_at IS NULL" in sql
    db.execute.return_value.fetchone.return_value = None
    with pytest.raises(HTTPException):
        transaction_payment(db, payload, "owner")
    assert saved == ("upi", account, "Everyday")


def test_postgres_history_and_owner_isolation(monkeypatch):
    import os

    from app.core.config import get_settings
    from app.core.database import execute
    from app.features.finance import routes
    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    monkeypatch.setitem(get_settings(),"database_url",url)
    owner, other = {"id":uuid4()}, {"id":uuid4()}
    for user in [owner, other]:
        execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)",(user["id"],str(user["id"])))
    try:
        account = routes.add_upi_account({"name":"Everyday"}, owner)["item"]["id"]
        payload = {"transaction_type":"expense","amount":"2.50","currency":"USD"}
        legacy = routes.create_transaction(payload, owner)["item"]
        assert legacy["payment_method"] is None
        with pytest.raises(HTTPException):
            routes.create_transaction({**payload,"payment_method":"upi","upi_account_id":account},other)
        row = routes.create_transaction({**payload,"payment_method":"upi","upi_account_id":account},owner)["item"]
        routes.archive_upi_account(account,owner)
        assert not routes.upi_accounts(owner)["items"]
        saved = next(t for t in routes.get_transactions(None,owner)["items"] if t["id"]==row["id"])
        assert saved["upi_account_name"]=="Everyday" and saved["currency"]=="USD"
        with pytest.raises(HTTPException):
            routes.edit_transaction_payment(row["id"],{"payment_method":"upi","upi_account_id":account},owner)
        with pytest.raises(HTTPException) as denied:
            routes.edit_transaction_payment(row["id"], {"description": "Cross-account"}, other)
        assert denied.value.status_code == 404
        category = routes.create_category({"name":"Fees","category_type":"income"}, owner)["item"]["id"]
        edited_full = routes.edit_transaction_payment(row["id"], {
            "description":"Adjusted","amount":"4.75","currency":"inr",
            "transaction_date":"2026-10-01","transaction_type":"income","category_id":str(category),
        }, owner)["item"]
        assert str(edited_full["amount"]) == "4.75" and edited_full["currency"] == "INR"
        assert edited_full["upi_account_name"] == "Everyday" and edited_full["description"] == "Adjusted"
        assert edited_full["category_id"] == category and edited_full["transaction_type"] == "income"
        assert routes.get_summary("2026-10","INR",owner)["income"] == edited_full["amount"]
        edited=routes.edit_transaction_payment(row["id"],{"payment_method":"cash"},owner)["item"]
        assert edited["amount"]==edited_full["amount"] and edited["upi_account_id"] is None
    finally:
        execute("DELETE FROM users WHERE id IN (%s,%s)",(owner["id"],other["id"]))


def test_postgres_transaction_pages_handle_ties_and_keep_user_and_month_scope(monkeypatch):
    import os

    from app.core.config import get_settings
    from app.core.database import execute
    from app.features.finance import routes

    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    monkeypatch.setitem(get_settings(), "database_url", url)
    owner, other = {"id": uuid4()}, {"id": uuid4()}
    for user in (owner, other):
        execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (user["id"], str(user["id"])))
    try:
        execute(
            "INSERT INTO finance_transactions(user_id, transaction_type, transaction_date, amount) "
            "SELECT %s, 'expense', '2026-10-12'::date, 1 FROM generate_series(1, 255)",
            (owner["id"],),
        )
        routes.create_transaction({"currency": "INR", "amount": "1", "transaction_type": "expense",
                                   "transaction_date": "2026-10-01"}, other)
        routes.create_transaction({"currency": "INR", "amount": "1", "transaction_type": "expense",
                                   "transaction_date": "2026-09-30"}, owner)
        first = routes.get_transactions("2026-10", owner)
        assert len(first["items"]) == 250
        second = routes.get_transactions("2026-10", owner, first["next_cursor"])
        assert len(second["items"]) == 5 and second["next_cursor"] is None
        ids = [item["id"] for item in first["items"] + second["items"]]
        assert sorted(set(ids), reverse=True) == ids
        assert len(routes.get_transactions(None, owner)["items"]) == 250
        with pytest.raises(HTTPException) as invalid:
            routes.get_transactions("2026-10", owner, "broken")
        assert invalid.value.status_code == 422
    finally:
        execute("DELETE FROM users WHERE id IN (%s,%s)", (owner["id"], other["id"]))
