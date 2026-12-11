CREATE TABLE upi_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name varchar(80) NOT NULL,
 archived_at timestamptz,
 UNIQUE(user_id,id)
);
CREATE UNIQUE INDEX upi_active_name ON upi_accounts(user_id,lower(name)) WHERE archived_at IS NULL;
ALTER TABLE finance_transactions ADD COLUMN payment_method text CHECK(payment_method IN ('cash','upi')),
 ADD COLUMN upi_account_id uuid, ADD COLUMN upi_account_name varchar(80),
 ADD FOREIGN KEY(user_id,upi_account_id) REFERENCES upi_accounts(user_id,id),
 ADD CHECK ((payment_method IS NOT DISTINCT FROM 'upi') = (upi_account_id IS NOT NULL));
CREATE TRIGGER sync_upi_accounts AFTER INSERT OR UPDATE OR DELETE ON upi_accounts
 FOR EACH ROW EXECUTE FUNCTION dayloop_record_sync_change();
