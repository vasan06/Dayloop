import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response

from app.core.auth import get_current_user
from app.core.database import fetch_all, fetch_one, get_connection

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


@router.get("/summary")
def get_summary(month: str | None = None, currency: str = "INR", user: dict = Depends(get_current_user)) -> dict:
    currency = currency_code(currency)
    if month is None:
        month = fetch_one(
            "SELECT to_char(now() AT TIME ZONE COALESCE("
            "(SELECT name FROM pg_timezone_names WHERE name=u.timezone),'Asia/Kolkata'),'YYYY-MM') "
            "AS month FROM users u WHERE u.id=%s",
            (user["id"],),
        )["month"]
    start = month_start(month)
    rows = fetch_all(
        "SELECT t.transaction_type, COALESCE(c.name,'Uncategorised') AS label, SUM(t.amount) AS value "
        "FROM finance_transactions t LEFT JOIN finance_categories c ON c.id=t.category_id "
        "WHERE t.user_id=%s AND t.currency=%s AND t.voided_at IS NULL AND t.transaction_date >= %s "
        "AND t.transaction_date < %s::date + interval '1 month' "
        "GROUP BY t.transaction_type, label ORDER BY value DESC, label",
        (user["id"], currency, start, start),
    )
    income = sum((row["value"] for row in rows if row["transaction_type"] == "income"), Decimal(0))
    spending = [{"label": row["label"], "value": row["value"]} for row in rows if row["transaction_type"] == "expense"]
    expenses = sum((row["value"] for row in spending), Decimal(0))
    return {"month": month, "currency": currency, "income": income, "expenses": expenses,
            "net": income - expenses, "spending_by_category": spending}


@router.get("/transactions")
def get_transactions(month: str | None = None, user: dict = Depends(get_current_user), cursor: str | None = None) -> dict:
    start = month_start(month) if month else None
    clauses = ["user_id=%s", "voided_at IS NULL"]
    params = [user["id"]]
    if start:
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
    with get_connection() as connection:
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
            "WHERE b.user_id=%s GROUP BY b.id ORDER BY b.period_start DESC",
            (user["id"],),
        )
    }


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
