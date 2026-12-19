from datetime import date
from decimal import Decimal
from unittest.mock import patch

import pytest
from fastapi import HTTPException

from app.features.finance.routes import get_upi_passbook, set_upi_deposit


def test_carry_forward_and_deficit():
    row = {"started_month": date(2026, 1, 1), "previous_deposits": Decimal("100.10"), "previous_spending": Decimal("80.08"),
           "deposit": Decimal("50.04"), "editable_deposit": Decimal("50.04"), "spending": Decimal("75.09")}
    with patch("app.features.finance.routes.fetch_one", return_value=row) as query:
        result = get_upi_passbook("2026-02", "inr", {"id": "owner"})
    assert result["opening"] == "20.02"
    assert result["closing"] == "-5.03"
    sql, params = query.call_args.args
    assert params[1:3] == ("owner", "INR")
    assert "t.payment_method='upi'" in sql and "t.transaction_type='expense'" in sql
    assert "t.voided_at IS NULL" in sql
    assert "t.transaction_date >= l.started_month" in sql
    assert result["started_month"] == "2026-01"


def test_monthly_funding_update_is_idempotent_and_zero_clears_it():
    with patch("app.features.finance.routes.execute") as execute:
        response = set_upi_deposit("2026-02", {"currency": "INR", "amount": "0.00"}, {"id": "owner"})
        assert response.status_code == 204
        assert "ON CONFLICT (user_id,currency,ledger,month)" in execute.call_args.args[0]
        assert execute.call_args.args[1][:2] == ("owner", "INR")


@pytest.mark.parametrize("bad", ["-1", "1.001", "NaN", True, {}])
def test_invalid_deposits(bad):
    with pytest.raises(HTTPException) as error:
        set_upi_deposit("2026-02", {"amount": bad}, {"id": "owner"})
    assert error.value.status_code == 422


def test_account_filter_rejects_foreign_account():
    from uuid import uuid4

    with patch("app.features.finance.routes.fetch_one", return_value=None) as lookup:
        with pytest.raises(HTTPException) as error:
            get_upi_passbook("2026-02", "INR", {"id": "owner"}, uuid4())
        assert error.value.status_code == 404
        assert lookup.call_args.args[1][1] == "owner"


def test_postgres_upi_passbook_balances_and_isolation(monkeypatch):
    import os
    from uuid import uuid4

    from app.core.config import get_settings
    from app.core.database import execute
    from app.features.finance.routes import add_upi_account, create_transaction

    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    monkeypatch.setitem(get_settings(), "database_url", url)
    owner, other = {"id": uuid4()}, {"id": uuid4()}
    for user in (owner, other):
        execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (user["id"], str(user["id"])))
    try:
        account = add_upi_account({"name": "Daily"}, owner)["item"]["id"]
        set_upi_deposit("2026-01", {"amount": "100"}, owner, account)
        set_upi_deposit("2026-02", {"amount": "12"}, owner)
        set_upi_deposit("2026-02", {"amount": "99"}, other)
        create_transaction({"amount": "900", "transaction_type": "expense", "payment_method": "upi",
                            "upi_account_id": str(account), "transaction_date": "2025-12-31"}, owner)
        assert get_upi_passbook("2025-12", "INR", owner)["closing"] == "0.00"
        for month, method, kind, amount in (
            ("01", "upi", "expense", "87.33"),
            ("02", "upi", "expense", "25.01"),
            ("02", "cash", "expense", "12"),
            ("02", "upi", "income", "50"),
        ):
            create_transaction({"amount": amount, "transaction_type": kind, "payment_method": method,
                                "upi_account_id": str(account) if method == "upi" else None,
                                "transaction_date": f"2026-{month}-13"}, owner)
        feb = get_upi_passbook("2026-02", "INR", owner)
        assert (feb["opening"], feb["deposit"], feb["spending"], feb["closing"]) == ("12.67", "12.00", "25.01", "-0.34")
        assert get_upi_passbook("2026-03", "INR", owner)["opening"] == "-0.34"
        assert get_upi_passbook("2026-02", "INR", owner, account)["closing"] == "-12.34"
        assert get_upi_passbook("2026-02", "INR", other)["closing"] == "99.00"
    finally:
        execute("DELETE FROM users WHERE id IN (%s,%s)", (owner["id"], other["id"]))
