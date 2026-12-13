CREATE INDEX IF NOT EXISTS finance_transactions_ledger_order_idx
    ON finance_transactions (user_id, transaction_date DESC, created_at DESC, id DESC)
    WHERE voided_at IS NULL;
