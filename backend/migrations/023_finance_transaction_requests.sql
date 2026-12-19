CREATE TABLE IF NOT EXISTS finance_transaction_requests (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    request_fingerprint text NOT NULL,
    transaction_id uuid REFERENCES finance_transactions(id) ON DELETE SET NULL,
    PRIMARY KEY (user_id, request_id)
);
