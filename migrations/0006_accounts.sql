CREATE TABLE accounts (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  bank_id TEXT,
  masked_identifier TEXT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('bank', 'cash', 'other')),
  currency TEXT NOT NULL DEFAULT 'IRR' CHECK (currency = 'IRR'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  include_in_liquidity INTEGER NOT NULL CHECK (include_in_liquidity IN (0, 1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE balance_snapshots (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  account_ref TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  balance_rial INTEGER NOT NULL CHECK (typeof(balance_rial) = 'integer' AND balance_rial BETWEEN -9007199254740991 AND 9007199254740991),
  source TEXT NOT NULL CHECK (source IN ('opening', 'manual', 'bank')),
  source_transaction_id TEXT,
  quality TEXT NOT NULL CHECK (quality IN ('verified', 'inferred')),
  note TEXT,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, account_ref) REFERENCES accounts(user_id, id),
  UNIQUE (user_id, source_transaction_id)
);
CREATE INDEX idx_balance_snapshots_account_time ON balance_snapshots (user_id, account_ref, observed_at);
CREATE UNIQUE INDEX idx_one_opening_snapshot_per_account ON balance_snapshots (user_id, account_ref) WHERE source = 'opening';

ALTER TABLE transactions ADD COLUMN account_ref TEXT;
CREATE INDEX idx_transactions_account_time ON transactions (user_id, account_ref, occurred_at);

CREATE TRIGGER transaction_account_insert BEFORE INSERT ON transactions
WHEN NEW.account_ref IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM accounts WHERE user_id = NEW.user_id AND id = NEW.account_ref AND status = 'active'
)
BEGIN SELECT RAISE(ABORT, 'invalid account reference'); END;

CREATE TABLE transfer_links (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  out_tx_id TEXT NOT NULL,
  in_tx_id TEXT NOT NULL,
  fee_tx_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  UNIQUE (user_id, out_tx_id),
  UNIQUE (user_id, in_tx_id),
  UNIQUE (user_id, fee_tx_id)
);

CREATE TRIGGER validate_transfer_link BEFORE INSERT ON transfer_links
WHEN NOT EXISTS (
  SELECT 1 FROM transactions debit
  JOIN transactions credit ON credit.user_id = debit.user_id
  WHERE debit.user_id = NEW.user_id AND debit.id = NEW.out_tx_id AND credit.id = NEW.in_tx_id
    AND debit.status = 'verified' AND credit.status = 'verified'
    AND debit.kind IN ('transfer_out', 'cash_withdrawal') AND credit.kind = 'transfer_in'
    AND debit.account_ref <> credit.account_ref
    AND debit.amount_rial = credit.amount_rial
    AND debit.amount_rial > 0
    AND (
      debit.kind = 'transfer_out' OR EXISTS (
        SELECT 1 FROM accounts WHERE user_id = NEW.user_id AND id = credit.account_ref AND type = 'cash'
      )
    )
    AND (NEW.fee_tx_id IS NULL OR EXISTS (
      SELECT 1 FROM transactions fee WHERE fee.user_id = NEW.user_id AND fee.id = NEW.fee_tx_id
        AND fee.kind = 'fee' AND fee.status = 'verified' AND fee.account_ref = debit.account_ref
    ))
)
BEGIN SELECT RAISE(ABORT, 'invalid transfer link'); END;

CREATE TRIGGER detach_edited_transfer AFTER UPDATE OF kind, status, account_ref, amount_rial, occurred_at ON transactions
WHEN OLD.kind IS NOT NEW.kind OR OLD.status IS NOT NEW.status OR OLD.account_ref IS NOT NEW.account_ref
  OR OLD.amount_rial IS NOT NEW.amount_rial OR OLD.occurred_at IS NOT NEW.occurred_at
BEGIN
  DELETE FROM transfer_links WHERE user_id = OLD.user_id AND OLD.id IN (out_tx_id, in_tx_id, fee_tx_id);
END;

CREATE TRIGGER detach_deleted_transfer AFTER DELETE ON transactions
BEGIN
  DELETE FROM transfer_links WHERE user_id = OLD.user_id AND OLD.id IN (out_tx_id, in_tx_id, fee_tx_id);
END;

CREATE TRIGGER transaction_account_update BEFORE UPDATE OF account_ref, user_id ON transactions
WHEN NEW.account_ref IS NOT NULL
  AND (OLD.account_ref IS NOT NEW.account_ref OR OLD.user_id IS NOT NEW.user_id)
  AND NOT EXISTS (
    SELECT 1 FROM accounts WHERE user_id = NEW.user_id AND id = NEW.account_ref AND status = 'active'
  )
BEGIN SELECT RAISE(ABORT, 'invalid account reference'); END;
