ALTER TABLE finance_transactions ADD COLUMN budget_id UUID;
ALTER TABLE finance_transactions ADD CONSTRAINT finance_transactions_budget_owner_fk
    FOREIGN KEY (budget_id,user_id) REFERENCES budgets(id,user_id);
CREATE INDEX finance_transactions_budget_id_idx ON finance_transactions(user_id,budget_id)
    WHERE budget_id IS NOT NULL AND voided_at IS NULL;
