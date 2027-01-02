import json
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from hashlib import sha256
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response

from app.core.auth import get_current_user
from app.core.database import execute, fetch_all, fetch_one, get_connection

router = APIRouter(prefix="/finance", tags=["finance"])


def currency_code(value: object) -> str:
    if not isinstance(value, str) or not re.fullmatch("[A-Za-z]{3}", value):
        raise HTTPException(status_code=422, detail="Currency must be a three-letter code.")
    return value.upper()


def parse_amount(value: object) -> Decimal:
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as error:
        raise HTTPException(
            status_code=422, detail="Amount must be a valid decimal number."
        ) from error
    if not amount.is_finite() or not 0 < amount < 10**12 or amount.as_tuple().exponent < -2:
        raise HTTPException(
            status_code=422, detail="Amount must be positive with at most two decimal places."
        )
    return amount


def month_start(month: str) -> date:
    try:
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}", month):
            raise ValueError
        return date.fromisoformat(month + "-01")
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Month must use YYYY-MM format.") from error


def date_range(start_date: str, end_date: str) -> tuple[date, date]:
    try:
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", start_date) or not re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}", end_date
        ):
            raise ValueError
        start, end = date.fromisoformat(start_date), date.fromisoformat(end_date)
    except ValueError as error:
        raise HTTPException(422, "Date range must use YYYY-MM-DD.") from error
    if end < start or (end - start).days > 3660:
        raise HTTPException(422, "Choose a valid date range of at most ten years.")
    return start, end


def passbook_ledger(account: UUID | None, owner: UUID) -> str:
    if account is None:
        return "general"
    if not fetch_one("SELECT id FROM upi_accounts WHERE id=%s AND user_id=%s", (account, owner)):
        raise HTTPException(404, "UPI account unavailable.")
    return str(account)


@router.get("/upi-passbook-accounts")
def upi_passbook_accounts(user: dict = Depends(get_current_user)) -> dict:
    return {"items": fetch_all(
        "SELECT id,name,archived_at IS NOT NULL AS archived FROM upi_accounts WHERE user_id=%s ORDER BY archived, name",
        (user["id"],),
    )}


@router.get("/upi-passbook/{month}")
def get_upi_passbook(month: str, currency: str = "INR", user: dict = Depends(get_current_user), account: UUID | None = None) -> dict:
    start, currency = month_start(month), currency_code(currency)
    ledger = passbook_ledger(account, user["id"])
    row = fetch_one(
        """WITH period AS (
            SELECT %s::date AS start, %s::uuid AS owner, %s::text AS currency, %s::text AS ledger, %s::uuid AS account
        ), ledger_start AS (
            SELECT MIN(d.month) AS started_month
            FROM upi_passbook_deposits d CROSS JOIN period p
            WHERE d.user_id=p.owner AND d.currency=p.currency
              AND (p.account IS NULL OR d.ledger=p.ledger)
        ), deposits AS (
            SELECT COALESCE(SUM(d.amount) FILTER (WHERE d.month < p.start),0) AS previous_deposits,
                   COALESCE(SUM(d.amount) FILTER (WHERE d.month = p.start),0) AS deposit
            FROM upi_passbook_deposits d CROSS JOIN period p
            WHERE d.user_id=p.owner AND d.currency=p.currency AND d.month <= p.start
              AND (p.account IS NULL OR d.ledger=p.ledger)
        ), spends AS (
            SELECT COALESCE(SUM(t.amount) FILTER (WHERE t.transaction_date < p.start),0) AS previous_spending,
                   COALESCE(SUM(t.amount) FILTER (WHERE t.transaction_date >= p.start),0) AS spending
            FROM finance_transactions t CROSS JOIN period p CROSS JOIN ledger_start l
            WHERE t.user_id=p.owner AND t.currency=p.currency AND t.voided_at IS NULL
              AND t.payment_method='upi' AND t.transaction_type='expense'
              AND (p.account IS NULL OR t.upi_account_id=p.account)
              AND t.transaction_date >= l.started_month
              AND t.transaction_date < p.start + interval '1 month'
        )
        SELECT deposits.*, spends.*, ledger_start.started_month, COALESCE((
          SELECT d.amount FROM upi_passbook_deposits d CROSS JOIN period p
          WHERE d.user_id=p.owner AND d.currency=p.currency AND d.ledger=p.ledger AND d.month=p.start
        ),0) AS editable_deposit FROM deposits CROSS JOIN spends CROSS JOIN ledger_start""",
        (start, user["id"], currency, ledger, account),
    )
    opening = row["previous_deposits"] - row["previous_spending"]
    closing = opening + row["deposit"] - row["spending"]
    return {"month": month, "currency": currency,
            "started_month": row["started_month"].isoformat()[:7] if row["started_month"] else None, **{
        key: f"{value:.2f}" for key, value in {
            "opening": opening, "deposit": row["deposit"], "editable_deposit": row["editable_deposit"], "spending": row["spending"], "closing": closing,
        }.items()
    }}


@router.put("/upi-passbook/{month}", status_code=204)
def set_upi_deposit(month: str, payload: dict, user: dict = Depends(get_current_user), account: UUID | None = None) -> Response:
    start, currency = month_start(month), currency_code(payload.get("currency", "INR"))
    ledger = passbook_ledger(account, user["id"])
    raw_amount = payload.get("amount")
    try:
        zero = Decimal(str(raw_amount)).as_tuple().exponent >= -2 and Decimal(str(raw_amount)) == 0
    except (InvalidOperation, TypeError, ValueError):
        zero = False
    amount = Decimal(0) if zero else parse_amount(raw_amount)
    execute(
        "INSERT INTO upi_passbook_deposits(user_id,currency,ledger,month,amount) VALUES (%s,%s,%s,%s,%s) "
        "ON CONFLICT (user_id,currency,ledger,month) DO UPDATE SET amount=EXCLUDED.amount",
        (user["id"], currency, ledger, start, amount),
    )
    return Response(status_code=204)


@router.get("/summary")
def get_summary(month: str | None = None, currency: str = "INR",
                user: dict = Depends(get_current_user), start_date: str | None = None,
                end_date: str | None = None) -> dict:
    currency = currency_code(currency)
    if bool(start_date) != bool(end_date):
        raise HTTPException(422, "Provide both start_date and end_date.")
    if start_date and end_date:
        start, range_end = date_range(start_date, end_date)
        month = None
    else:
        if month is None:
            month = fetch_one(
            "SELECT to_char(now() AT TIME ZONE COALESCE("
            "(SELECT name FROM pg_timezone_names WHERE name=u.timezone),'Asia/Kolkata'),'YYYY-MM') "
                "AS month FROM users u WHERE u.id=%s",
                (user["id"],),
            )["month"]
        start = month_start(month)
        range_end = None
    rows = fetch_all(
        "SELECT t.transaction_type, COALESCE(c.name,'Uncategorised') AS label, SUM(t.amount) AS value "
        "FROM finance_transactions t LEFT JOIN finance_categories c ON c.id=t.category_id "
        "WHERE t.user_id=%s AND t.currency=%s AND t.voided_at IS NULL AND t.transaction_date >= %s "
        "AND (%s::date IS NULL AND t.transaction_date < %s::date + interval '1 month' "
        "OR %s::date IS NOT NULL AND t.transaction_date <= %s::date) "
        "GROUP BY t.transaction_type, label ORDER BY value DESC, label",
        (user["id"], currency, start, range_end, start, range_end, range_end),
    )
    income = sum((row["value"] for row in rows if row["transaction_type"] == "income"), Decimal(0))
    spending = [{"label": row["label"], "value": row["value"]} for row in rows if row["transaction_type"] == "expense"]
    expenses = sum((row["value"] for row in spending), Decimal(0))
    return {"month": month, "start_date": start.isoformat(), "end_date": range_end.isoformat() if range_end else None,
            "currency": currency, "income": income, "expenses": expenses,
            "net": income - expenses, "spending_by_category": spending}


@router.get("/transactions")
def get_transactions(month: str | None = None, user: dict = Depends(get_current_user),
                     cursor: str | None = None, start_date: str | None = None,
                     end_date: str | None = None) -> dict:
    if bool(start_date) != bool(end_date):
        raise HTTPException(422, "Provide both start_date and end_date.")
    start = month_start(month) if month else None
    range_end = None
    if start_date and end_date:
        start, range_end = date_range(start_date, end_date)
    clauses = ["user_id=%s", "voided_at IS NULL"]
    params = [user["id"]]
    if start and range_end:
        clauses.append("transaction_date >= %s AND transaction_date <= %s")
        params.extend((start, range_end))
    elif start:
        clauses.append("transaction_date >= %s AND transaction_date < %s::date + interval '1 month'")
        params.extend((start, start))
    if cursor is not None:
        try:
            if len(cursor) > 100:
                raise ValueError
            day, created, item_id = cursor.split("|")
            stamp = datetime.fromisoformat(created)
            if stamp.tzinfo is None:
                raise ValueError
            params.extend((date.fromisoformat(day), stamp, UUID(item_id)))
        except ValueError as error:
            raise HTTPException(422, "Invalid transaction page cursor.") from error
        clauses.append("(transaction_date, created_at, id) < (%s,%s,%s)")
    rows = fetch_all(
        "SELECT id,category_id,transaction_type,amount,currency,transaction_date,description,created_at,"
        "payment_method,upi_account_id,upi_account_name FROM finance_transactions WHERE " +
        " AND ".join(clauses) + " ORDER BY transaction_date DESC, created_at DESC, id DESC LIMIT 251",
        tuple(params),
    )
    boundary = rows[249] if len(rows) > 250 else None
    return {"items": rows[:250], "next_cursor": "|".join((
        boundary["transaction_date"].isoformat(), boundary["created_at"].isoformat(), str(boundary["id"]),
    )) if boundary else None}


@router.get("/upi-accounts")
def upi_accounts(user: dict = Depends(get_current_user)) -> dict:
    return {"items": fetch_all("SELECT id,name FROM upi_accounts WHERE user_id=%s AND archived_at IS NULL ORDER BY name", (user["id"],))}


@router.post("/upi-accounts", status_code=201)
def add_upi_account(payload: dict, user: dict = Depends(get_current_user)) -> dict:
    name = payload.get("name")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
        raise HTTPException(422, "Enter an account name of up to 80 characters.")
    row = fetch_one("INSERT INTO upi_accounts(user_id,name) VALUES (%s,%s) ON CONFLICT DO NOTHING RETURNING id,name",
                    (user["id"], name.strip()))
    if not row:
        raise HTTPException(409, "An account with that name already exists.")
    return {"item": row}


@router.delete("/upi-accounts/{account_id}", status_code=204)
def archive_upi_account(account_id: UUID, user: dict = Depends(get_current_user)) -> Response:
    if not fetch_one("UPDATE upi_accounts SET archived_at=now() WHERE user_id=%s AND id=%s AND archived_at IS NULL RETURNING id",
                     (user["id"], account_id)):
        raise HTTPException(404, "UPI account unavailable.")
    return Response(status_code=204)


def transaction_payment(connection, payload, owner):
    method = payload.get("payment_method")
    account = payload.get("upi_account_id")
    if method not in (None, "cash", "upi") or (method != "upi" and account is not None):
        raise HTTPException(422, "Select Cash or UPI. Only UPI accepts an account.")
    if method != "upi":
        return method, None, None
    try:
        account = UUID(str(account))
    except ValueError as error:
        raise HTTPException(422, "Select a UPI account.") from error
    row = connection.execute("SELECT name FROM upi_accounts WHERE user_id=%s AND id=%s AND archived_at IS NULL FOR SHARE",
                             (owner, account)).fetchone()
    if not row:
        raise HTTPException(422, "The selected UPI account is unavailable.")
    return method, account, row["name"]


def transaction_request(payload: dict) -> tuple[UUID, str] | None:
    key = payload.get("request_id")
    if key is None:
        return None
    try:
        request_id = UUID(str(key))
    except ValueError as error:
        raise HTTPException(422, "Invalid transaction request ID.") from error
    fields = ("transaction_type", "currency", "payment_method", "upi_account_id",
              "amount", "transaction_date", "description", "category_id", "category_name")
    normalized = json.dumps({name: payload.get(name) for name in fields}, sort_keys=True, separators=(",", ":"))
    return request_id, sha256(normalized.encode()).hexdigest()


def claim_transaction_request(connection, owner, request_id: UUID, fingerprint: str) -> dict | None:
    reserved = connection.execute(
        "INSERT INTO finance_transaction_requests(user_id,request_id,request_fingerprint) VALUES (%s,%s,%s) "
        "ON CONFLICT (user_id,request_id) DO NOTHING RETURNING request_id", (owner, request_id, fingerprint),
    ).fetchone()
    if reserved:
        return None
    row = connection.execute(
        "SELECT request_fingerprint,transaction_id FROM finance_transaction_requests WHERE user_id=%s AND request_id=%s",
        (owner, request_id),
    ).fetchone()
    if not row or row["request_fingerprint"] != fingerprint:
        raise HTTPException(409, "This save request was already used with different details.")
    saved = connection.execute(
        "SELECT * FROM finance_transactions WHERE user_id=%s AND id=%s AND voided_at IS NULL",
        (owner, row["transaction_id"]),
    ).fetchone()
    if not saved:
        raise HTTPException(409, "This save was already processed, but the transaction is no longer available.")
    return saved


@router.post("/transactions", status_code=201)
def create_transaction(payload: dict, user: dict = Depends(get_current_user)) -> dict:
    transaction_type = payload.get("transaction_type")
    if transaction_type not in ("income", "expense"):
        raise HTTPException(status_code=422, detail="Transaction type must be income or expense.")
    currency = currency_code(payload.get("currency", "INR"))
    category_id = payload.get("category_id")
    if category_id is not None:
        try:
            category_id = UUID(str(category_id))
        except ValueError as error:
            raise HTTPException(status_code=422, detail="Invalid category ID.") from error
    try:
        transaction_date = date.fromisoformat(str(payload.get("transaction_date", date.today())))
    except ValueError as error:
        raise HTTPException(
            status_code=422, detail="Transaction date must use YYYY-MM-DD."
        ) from error
    amount = parse_amount(payload.get("amount"))
    category_name = payload.get("category_name", "")
    if not isinstance(category_name, str) or len(category_name.strip()) > 80:
        raise HTTPException(status_code=422, detail="Category names may contain up to 80 characters.")
    category_name = category_name.strip()
    if category_name and category_id:
        raise HTTPException(status_code=422, detail="Specify a category name or an existing category ID.")
    request = transaction_request(payload)
    with get_connection() as connection:
        if request:
            saved = claim_transaction_request(connection, user["id"], *request)
            if saved:
                return {"item": saved}
        payment = transaction_payment(connection, payload, user["id"])
        if category_id and not connection.execute(
            "SELECT id FROM finance_categories WHERE id=%s AND user_id=%s AND category_type=%s",
            (category_id, user["id"], transaction_type),
        ).fetchone():
            raise HTTPException(status_code=404, detail="Finance category not found.")
        if category_name:
            category = connection.execute(
                "INSERT INTO finance_categories (user_id,name,category_type) VALUES (%s,%s,%s) "
                "ON CONFLICT (user_id,name,category_type) DO UPDATE SET name=EXCLUDED.name RETURNING id",
                (user["id"], category_name, transaction_type),
            ).fetchone()
            category_id = category["id"]
        transaction = connection.execute(
            "INSERT INTO finance_transactions "
            "(user_id,category_id,transaction_type,amount,currency,transaction_date,description,payment_method,upi_account_id,upi_account_name) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *",
            (user["id"], category_id, transaction_type, amount, currency, transaction_date,
             str(payload.get("description", ""))[:240], *payment),
        ).fetchone()
        if request:
            connection.execute(
                "UPDATE finance_transaction_requests SET transaction_id=%s WHERE user_id=%s AND request_id=%s",
                (transaction["id"], user["id"], request[0]),
            )
    return {"item": transaction}


@router.patch("/transactions/{transaction_id}")
def edit_transaction_payment(transaction_id: UUID, payload: dict, user: dict = Depends(get_current_user)) -> dict:
    allowed = {"transaction_type", "amount", "currency", "transaction_date", "description",
               "category_id", "payment_method", "upi_account_id", "upi_account_name"}
    # The historical client still sends a UPI label; only the server may choose it.
    if not payload.keys() - {"upi_account_name"} or not payload.keys() <= allowed:
        raise HTTPException(422, "Provide supported transaction fields to update.")
    owner = user["id"]
    with get_connection() as db:
        old = db.execute(
            "SELECT * FROM finance_transactions WHERE user_id=%s AND id=%s AND voided_at IS NULL FOR UPDATE",
            (owner, transaction_id),
        ).fetchone()
        if not old:
            raise HTTPException(404, "Transaction unavailable.")
        kind = payload.get("transaction_type", old["transaction_type"])
        if kind not in ("income", "expense"):
            raise HTTPException(422, "Transaction type must be income or expense.")
        amount = parse_amount(payload["amount"]) if "amount" in payload else old["amount"]
        currency = currency_code(payload["currency"]) if "currency" in payload else old["currency"]
        when = old["transaction_date"]
        if "transaction_date" in payload:
            try:
                value = payload["transaction_date"]
                if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
                    raise ValueError
                when = date.fromisoformat(value)
            except ValueError as error:
                raise HTTPException(422, "Transaction date must use YYYY-MM-DD.") from error
        description = payload.get("description", old["description"])
        if not isinstance(description, str) or len(description) > 240 or "\x00" in description:
            raise HTTPException(422, "Description may contain up to 240 characters.")
        category = payload.get("category_id", old["category_id"] if kind == old["transaction_type"] else None)
        if category is not None and ("category_id" in payload or kind != old["transaction_type"]):
            try:
                category = UUID(str(category))
            except ValueError as error:
                raise HTTPException(422, "Invalid category ID.") from error
            if not db.execute(
                "SELECT id FROM finance_categories WHERE id=%s AND user_id=%s AND category_type=%s",
                (category, owner, kind),
            ).fetchone():
                raise HTTPException(404, "Finance category not found.")
        if "payment_method" in payload or "upi_account_id" in payload:
            method = payload.get("payment_method", old["payment_method"])
            account = payload.get("upi_account_id", old["upi_account_id"] if method == "upi" else None)
            payment = transaction_payment(db, {"payment_method": method, "upi_account_id": account}, owner)
        else:
            payment = (old["payment_method"], old["upi_account_id"], old["upi_account_name"])
        row = db.execute(
            "UPDATE finance_transactions SET category_id=%s,transaction_type=%s,amount=%s,currency=%s,transaction_date=%s,"
            "description=%s,payment_method=%s,upi_account_id=%s,upi_account_name=%s,updated_at=now() "
            "WHERE user_id=%s AND id=%s AND voided_at IS NULL RETURNING *",
            (category, kind, amount, currency, when, description, *payment, owner, transaction_id),
        ).fetchone()
    return {"item": row}


@router.get("/categories")
def get_categories(user: dict = Depends(get_current_user)) -> dict:
    return {
        "items": fetch_all(
            "SELECT id,name,category_type,color FROM finance_categories WHERE user_id=%s ORDER BY name",
            (user["id"],),
        )
    }


@router.post("/categories", status_code=201)
def create_category(payload: dict, user: dict = Depends(get_current_user)) -> dict:
    name = str(payload.get("name", "")).strip()
    category_type = payload.get("category_type")
    if not name or len(name) > 80 or category_type not in ("income", "expense"):
        raise HTTPException(
            status_code=422, detail="Provide a category name and income/expense type."
        )
    return {
        "item": fetch_one(
            "INSERT INTO finance_categories (user_id,name,category_type,color) VALUES (%s,%s,%s,%s) "
            "ON CONFLICT (user_id,name,category_type) DO UPDATE SET color=EXCLUDED.color RETURNING *",
            (user["id"], name, category_type, payload.get("color", "persimmon")),
        )
    }


@router.get("/budgets")
def get_budgets(user: dict = Depends(get_current_user)) -> dict:
    return {
        "items": fetch_all(
            "SELECT b.*,COALESCE(SUM(t.amount),0) AS spent FROM budgets b "
            "LEFT JOIN finance_transactions t ON t.user_id=b.user_id AND t.transaction_type='expense' "
            "AND t.transaction_date BETWEEN b.period_start AND b.period_end AND t.currency=b.currency AND t.voided_at IS NULL "
            "AND (t.budget_id=b.id OR t.budget_id IS NULL) "
            "WHERE b.user_id=%s GROUP BY b.id ORDER BY b.period_start DESC",
            (user["id"],),
        )
    }


@router.post("/assign-transactions")
def assign_transactions(payload: dict, user: dict = Depends(get_current_user)) -> dict:
    owner = user["id"]
    try:
        target_type = payload.get("target_type", "budget")
        if target_type not in ("budget", "category"):
            raise ValueError
        target_id = UUID(str(payload.get("target_id")))
        raw_ids = payload.get("transaction_ids")
        if not isinstance(raw_ids, list) or not raw_ids or len(raw_ids) > 250:
            raise ValueError
        transaction_ids = [UUID(str(value)) for value in raw_ids]
    except (TypeError, ValueError) as error:
        raise HTTPException(422, "Select a budget and between 1 and 250 transactions.") from error
    if len(set(transaction_ids)) != len(transaction_ids):
        raise HTTPException(422, "A transaction may only be assigned once per request.")
    with get_connection() as db:
        if target_type == "budget":
            exists = db.execute("SELECT id FROM budgets WHERE id=%s AND user_id=%s FOR UPDATE", (target_id, owner)).fetchone()
        else:
            exists = db.execute("SELECT id FROM finance_categories WHERE id=%s AND user_id=%s AND category_type='expense' FOR UPDATE", (target_id, owner)).fetchone()
        if not exists:
            raise HTTPException(404, "Assignment target unavailable.")
        rows = db.execute(
            "SELECT id,transaction_type,budget_id FROM finance_transactions WHERE user_id=%s AND id=ANY(%s) AND voided_at IS NULL FOR UPDATE",
            (owner, transaction_ids),
        ).fetchall()
        if len(rows) != len(transaction_ids):
            raise HTTPException(404, "One or more transactions are unavailable.")
        if any(row["transaction_type"] != "expense" for row in rows):
            raise HTTPException(422, "Only expense transactions can be assigned to a budget.")
        if target_type == "budget":
            db.execute("UPDATE finance_transactions SET budget_id=%s,updated_at=now() WHERE user_id=%s AND id=ANY(%s) AND voided_at IS NULL",
                       (target_id, owner, transaction_ids))
        else:
            db.execute("UPDATE finance_transactions SET category_id=%s,budget_id=NULL,updated_at=now() WHERE user_id=%s AND id=ANY(%s) AND voided_at IS NULL",
                       (target_id, owner, transaction_ids))
    return {"assigned": len(transaction_ids), "target_type": target_type, "target_id": str(target_id)}


@router.post("/budgets", status_code=201)
def create_budget(payload: dict, user: dict = Depends(get_current_user)) -> dict:
    name = str(payload.get("name", "")).strip()
    if not name or len(name) > 120:
        raise HTTPException(status_code=422, detail="Budget name is required.")
    try:
        period_start = date.fromisoformat(str(payload["period_start"]))
        period_end = date.fromisoformat(str(payload["period_end"]))
    except (KeyError, ValueError) as error:
        raise HTTPException(status_code=422, detail="Provide valid budget dates.") from error
    if period_end < period_start:
        raise HTTPException(status_code=422, detail="Budget end must not precede its start.")
    period_type = payload.get("period_type", "monthly")
    currency = currency_code(payload.get("currency", "INR"))
    if period_type not in ("weekly", "monthly", "custom"):
        raise HTTPException(
            status_code=422, detail="Provide a supported budget period and three-letter currency."
        )
    return {
        "item": fetch_one(
            "INSERT INTO budgets (user_id,name,period_type,period_start,period_end,total_limit,currency) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING *",
            (
                user["id"],
                name,
                period_type,
                period_start,
                period_end,
                parse_amount(payload.get("total_limit")),
                currency,
            ),
        )
    }


@router.patch("/budgets/{budget_id}")
def update_budget(budget_id: UUID, payload: dict, user: dict = Depends(get_current_user)) -> dict:
    allowed = {"name", "period_type", "period_start", "period_end", "total_limit", "currency"}
    if not payload or not payload.keys() <= allowed:
        raise HTTPException(422, "Provide supported budget fields to update.")
    owner = user["id"]
    with get_connection() as db:
        current = db.execute(
            "SELECT * FROM budgets WHERE user_id=%s AND id=%s FOR UPDATE",
            (owner, budget_id),
        ).fetchone()
        if not current:
            raise HTTPException(404, "Budget unavailable.")
        name = payload.get("name", current["name"])
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 120:
            raise HTTPException(422, "Budget name is required and may contain up to 120 characters.")
        period_type = payload.get("period_type", current["period_type"])
        if period_type not in ("weekly", "monthly", "custom"):
            raise HTTPException(422, "Provide a supported budget period.")
        try:
            period_start = date.fromisoformat(str(payload.get("period_start", current["period_start"])))
            period_end = date.fromisoformat(str(payload.get("period_end", current["period_end"])))
        except (TypeError, ValueError) as error:
            raise HTTPException(422, "Provide valid budget dates.") from error
        if period_end < period_start:
            raise HTTPException(422, "Budget end must not precede its start.")
        total_limit = parse_amount(payload.get("total_limit", current["total_limit"]))
        currency = currency_code(payload.get("currency", current["currency"]))
        row = db.execute(
            "UPDATE budgets SET name=%s,period_type=%s,period_start=%s,period_end=%s,total_limit=%s,currency=%s "
            "WHERE user_id=%s AND id=%s RETURNING *",
            (name.strip(), period_type, period_start, period_end, total_limit, currency, owner, budget_id),
        ).fetchone()
    return {"item": row}


@router.get("/savings")
def get_savings(user: dict = Depends(get_current_user)) -> dict:
    return {
        "items": fetch_all(
            "SELECT * FROM savings_goals WHERE user_id=%s ORDER BY created_at DESC", (user["id"],)
        )
    }


@router.post("/savings", status_code=201)
def create_savings_goal(payload: dict, user: dict = Depends(get_current_user)) -> dict:
    name = str(payload.get("name", "")).strip()
    if not name or len(name) > 120:
        raise HTTPException(status_code=422, detail="Enter a savings goal name of up to 120 characters.")
    try:
        target_date = date.fromisoformat(str(payload["target_date"])) if payload.get("target_date") else None
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Provide a valid savings target date.") from error
    currency = currency_code(payload.get("currency", "INR"))
    return {
        "item": fetch_one(
            "INSERT INTO savings_goals (user_id,name,target_amount,currency,target_date) "
            "VALUES (%s,%s,%s,%s,%s) RETURNING *",
            (
                user["id"],
                name,
                parse_amount(payload.get("target_amount")),
                currency,
                target_date,
            ),
        )
    }


@router.delete("/transactions/{transaction_id}", status_code=204)
def void_transaction(transaction_id: UUID, user: dict = Depends(get_current_user)) -> Response:
    row = fetch_one(
        "UPDATE finance_transactions SET voided_at=now() WHERE id=%s AND user_id=%s "
        "AND voided_at IS NULL RETURNING id",
        (transaction_id, user["id"]),
    )
    if not row:
        raise HTTPException(status_code=404, detail="Transaction not found.")
    return Response(status_code=204)


_SAVINGS_FIELDS = "id,entry_type,amount,currency,entry_date,note,created_at"
_SAVINGS_PAGE_SIZE = 20


def _savings_entry(row: dict) -> dict:
    return {key: f"{row[key]:.2f}" if key == "amount" else row[key] for key in _SAVINGS_FIELDS.split(",")}


@router.get("/savings-ledger")
def get_savings_ledger(
    response: Response, currency: str = "INR", cursor: str | None = None, user: dict = Depends(get_current_user),
) -> dict:
    currency = currency_code(currency)
    scope = (user["id"], currency)
    boundary = ()
    cursor_clause = ""
    if cursor is not None:
        try:
            if len(cursor) > 100:
                raise ValueError
            day, created, entry_id = cursor.split("|")
            stamp = datetime.fromisoformat(created)
            if stamp.tzinfo is None:
                raise ValueError
            boundary = (date.fromisoformat(day), stamp, UUID(entry_id))
        except ValueError as error:
            raise HTTPException(422, "Invalid savings page cursor.") from error
        cursor_clause = "AND (entry_date,created_at,id) < (%s,%s,%s) "
    # Balance and page use the same SQL snapshot; paging cannot change the balance.
    rows = fetch_all(
        """SELECT total.balance, page.*
        FROM (
            SELECT COALESCE(SUM(CASE WHEN entry_type='deposit' THEN amount ELSE -amount END),0) AS balance
            FROM finance_savings_entries WHERE user_id=%s AND currency=%s AND voided_at IS NULL
        ) AS total
        LEFT JOIN LATERAL (
            SELECT """ + _SAVINGS_FIELDS + """
            FROM finance_savings_entries WHERE user_id=%s AND currency=%s AND voided_at IS NULL
            """ + cursor_clause + """
            ORDER BY entry_date DESC,created_at DESC,id DESC LIMIT %s
        ) AS page ON TRUE ORDER BY page.entry_date DESC,page.created_at DESC,page.id DESC
        """, (*scope, *scope, *boundary, _SAVINGS_PAGE_SIZE + 1),
    )
    last = rows[_SAVINGS_PAGE_SIZE - 1] if len(rows) > _SAVINGS_PAGE_SIZE else None
    response.headers["Cache-Control"] = "no-store"
    return {
        "balance": f"{rows[0]['balance']:.2f}",
        "items": [_savings_entry(row) for row in rows[:_SAVINGS_PAGE_SIZE] if row["id"] is not None],
        "next_cursor": "|".join((last["entry_date"].isoformat(), last["created_at"].isoformat(), str(last["id"]))) if last else None,
    }


@router.post("/savings-ledger", status_code=201)
def create_savings_entry(payload: dict, response: Response, user: dict = Depends(get_current_user)) -> dict:
    if payload.keys() - {"id", "entry_type", "amount", "currency", "entry_date", "note"}:
        raise HTTPException(422, "Provide supported savings entry fields.")
    kind = payload.get("entry_type")
    if kind not in ("deposit", "withdrawal"):
        raise HTTPException(422, "Select Deposit or Withdrawal.")
    amount = parse_amount(payload.get("amount"))
    currency = currency_code(payload.get("currency", "INR"))
    note = payload.get("note", "")
    if not isinstance(note, str) or len(note) > 240 or "\x00" in note:
        raise HTTPException(422, "Note may contain up to 240 characters.")
    note = note.strip()
    try:
        entry_id = UUID(str(payload.get("id")))
    except ValueError as error:
        raise HTTPException(422, "Invalid savings entry ID.") from error
    try:
        day = payload.get("entry_date")
        if not isinstance(day, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
            raise ValueError
        entry_date = date.fromisoformat(day)
    except ValueError as error:
        raise HTTPException(422, "Savings date must use YYYY-MM-DD.") from error
    owner = user["id"]
    fields = (kind, amount, currency, entry_date, note)
    with get_connection() as db:
        row = db.execute(
            "INSERT INTO finance_savings_entries(user_id,id,entry_type,amount,currency,entry_date,note) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (user_id,id) DO NOTHING RETURNING " + _SAVINGS_FIELDS,
            (owner, entry_id, *fields),
        ).fetchone()
        if not row:
            row = db.execute(
                "SELECT " + _SAVINGS_FIELDS + " FROM finance_savings_entries WHERE user_id=%s AND id=%s AND voided_at IS NULL",
                (owner, entry_id),
            ).fetchone()
            # A retry is safe even if the client lost the first success response.
            if not row or tuple(row[key] for key in ("entry_type", "amount", "currency", "entry_date", "note")) != fields:
                raise HTTPException(409, "This savings request was already processed with different or removed details.")
    response.headers["Cache-Control"] = "no-store"
    return {"item": _savings_entry(row)}


@router.delete("/savings-ledger/{entry_id}", status_code=204)
def remove_savings_entry(entry_id: UUID, user: dict = Depends(get_current_user)) -> Response:
    if not fetch_one(
        "UPDATE finance_savings_entries SET voided_at=COALESCE(voided_at,now()) WHERE user_id=%s AND id=%s RETURNING id",
        (user["id"], entry_id),
    ):
        raise HTTPException(404, "Savings entry unavailable.")
    return Response(status_code=204, headers={"Cache-Control": "no-store"})
