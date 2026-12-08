import os
from uuid import uuid4

import psycopg
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.features.finance import routes as finance
from app.features.insights import routes as insights


def test_past_month_filters_finance_and_anchors_analytics(monkeypatch):
    url = os.environ.get("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set DAYLOOP_TEST_POSTGRES_URL to a migrated PostgreSQL test database.")
    owner = uuid4()
    with psycopg.connect(url) as connection:
        connection.execute(
            "INSERT INTO users (id,firebase_uid,timezone) VALUES (%s,%s,'Legacy/Invalid')", (owner, str(owner))
        )
        connection.execute(
            "INSERT INTO finance_transactions (user_id,transaction_type,amount,currency,transaction_date,description) "
            "VALUES (%s,'income',42,'INR','2025-11-20','November'),"
            "(%s,'income',51,'INR','2025-12-01','December')",
            (owner, owner),
        )
    def fetch_all(query, parameters):
        with psycopg.connect(url, row_factory=dict_row) as connection:
            return connection.execute(query, parameters).fetchall()

    monkeypatch.setattr(finance, "fetch_all", fetch_all)
    monkeypatch.setattr(finance, "fetch_one", lambda query, parameters: fetch_all(query, parameters)[0])
    monkeypatch.setattr(insights, "fetch_all", fetch_all)
    monkeypatch.setattr(insights, "fetch_one", lambda query, parameters: fetch_all(query, parameters)[0])
    app = FastAPI()
    app.include_router(finance.router)
    app.include_router(insights.router)
    app.dependency_overrides[finance.get_current_user] = lambda: {"id": owner}
    client = TestClient(app)
    try:
        assert client.get("/finance/transactions", params={"month": "2025-13"}).status_code == 422
        rows = client.get("/finance/transactions", params={"month": "2025-11"}).json()["items"]
        assert [row["description"] for row in rows] == ["November"]
        assert float(client.get("/finance/summary", params={"month": "2025-11"}).json()["income"]) == 42
        fallback_month = fetch_all("SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata','YYYY-MM') AS month", ())[0]["month"]
        current_summary = client.get("/finance/summary")
        assert current_summary.status_code == 200
        assert current_summary.json()["month"] == fallback_month
        trend = client.get("/insights/overview", params={"days": 30, "end_date": "2025-11-30"}).json()["series"]
        assert (len(trend), trend[0]["day"], trend[-1]["day"]) == (30, "2025-11-01", "2025-11-30")
        assert sum(float(row["income"]) for row in trend) == 42
    finally:
        with psycopg.connect(url) as connection:
            connection.execute("DELETE FROM users WHERE id=%s", (owner,))
