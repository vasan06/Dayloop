CREATE TABLE IF NOT EXISTS finance_savings_entries (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id uuid NOT NULL,
    entry_type text NOT NULL CHECK (entry_type IN ('deposit', 'withdrawal')),
    amount numeric(14,2) NOT NULL CHECK (amount > 0 AND amount < 1000000000000),
    currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    entry_date date NOT NULL,
    note varchar(240) NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    voided_at timestamptz,
    PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS finance_savings_entries_active_idx
    ON finance_savings_entries (user_id, currency, entry_date DESC, created_at DESC, id DESC)
    WHERE voided_at IS NULL;
