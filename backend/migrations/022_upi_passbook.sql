CREATE TABLE IF NOT EXISTS upi_passbook_deposits (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    currency char(3) NOT NULL,
    ledger text NOT NULL,
    month date NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
    amount numeric(14,2) NOT NULL CHECK (amount >= 0),
    PRIMARY KEY (user_id, currency, ledger, month)
);

CREATE INDEX IF NOT EXISTS finance_transactions_upi_passbook_idx
    ON finance_transactions (user_id, currency, transaction_date)
    WHERE voided_at IS NULL AND payment_method = 'upi' AND transaction_type = 'expense';
