ALTER TABLE transactions ADD COLUMN matched_transfer_tx_id TEXT;
ALTER TABLE transactions ADD COLUMN sms_observed_at TEXT;
CREATE UNIQUE INDEX idx_one_sms_per_transfer_leg ON transactions(user_id, matched_transfer_tx_id)
  WHERE matched_transfer_tx_id IS NOT NULL;

CREATE TRIGGER validate_transfer_sms BEFORE UPDATE OF matched_transfer_tx_id ON transactions
WHEN NEW.matched_transfer_tx_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM transactions leg
    JOIN transfer_links link ON link.user_id = leg.user_id AND leg.id IN (link.in_tx_id, link.out_tx_id)
    WHERE leg.id = NEW.matched_transfer_tx_id AND leg.user_id = NEW.user_id
      AND OLD.status = 'needs_review' AND OLD.source IN ('clipboard', 'ios_shortcut') AND OLD.date_was_inferred = 0
      AND NEW.status = 'rejected' AND NEW.account_ref IS NOT NULL AND NEW.account_ref = leg.account_ref
      AND leg.status = 'verified' AND leg.source = 'manual' AND leg.sms_observed_at IS NULL
      AND leg.amount_rial = OLD.amount_rial AND leg.amount_rial > 0
      AND (
        (leg.kind IN ('transfer_out', 'cash_withdrawal') AND OLD.kind IN ('expense', 'transfer_out', 'cash_withdrawal'))
        OR (leg.kind = 'transfer_in' AND OLD.kind IN ('income', 'transfer_in'))
      )
      AND abs((julianday(leg.occurred_at) - julianday(OLD.occurred_at)) * 86400) <= 600.001
  )
BEGIN
  SELECT RAISE(ABORT, 'invalid transfer SMS match');
END;

CREATE TRIGGER attach_transfer_sms AFTER UPDATE OF matched_transfer_tx_id ON transactions
WHEN OLD.matched_transfer_tx_id IS NULL AND NEW.matched_transfer_tx_id IS NOT NULL
BEGIN
  UPDATE transactions SET
    sms_observed_at = NEW.occurred_at,
    source_date_text = NEW.source_date_text,
    bank_id = NEW.bank_id,
    account_id = NEW.account_id,
    balance_after_rial = NEW.balance_after_rial,
    original_message = NEW.original_message
  WHERE user_id = NEW.user_id AND id = NEW.matched_transfer_tx_id;
END;

CREATE TRIGGER return_edited_transfer_sms AFTER UPDATE OF account_ref, amount_rial, occurred_at, kind, status ON transactions
WHEN OLD.sms_observed_at IS NOT NULL AND (
  OLD.account_ref IS NOT NEW.account_ref OR OLD.amount_rial IS NOT NEW.amount_rial OR
  OLD.occurred_at IS NOT NEW.occurred_at OR OLD.kind IS NOT NEW.kind OR OLD.status IS NOT NEW.status
)
BEGIN
  UPDATE transactions SET matched_transfer_tx_id = NULL, status = 'needs_review'
    WHERE user_id = OLD.user_id AND matched_transfer_tx_id = OLD.id;
  UPDATE transactions SET sms_observed_at = NULL, source_date_text = NULL, bank_id = NULL,
    account_id = NULL, balance_after_rial = NULL, original_message = NULL
    WHERE user_id = OLD.user_id AND id = OLD.id;
END;

CREATE TRIGGER return_deleted_transfer_sms AFTER DELETE ON transactions
WHEN OLD.sms_observed_at IS NOT NULL
BEGIN
  UPDATE transactions SET matched_transfer_tx_id = NULL, status = 'needs_review'
    WHERE user_id = OLD.user_id AND matched_transfer_tx_id = OLD.id;
END;

CREATE TABLE reconciliation_reviews (
  user_id TEXT NOT NULL,
  account_ref TEXT NOT NULL,
  from_snapshot_id TEXT NOT NULL,
  to_snapshot_id TEXT NOT NULL,
  case_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'deferred', 'resolved')),
  note TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, account_ref, from_snapshot_id, to_snapshot_id),
  FOREIGN KEY (user_id, account_ref) REFERENCES accounts(user_id, id)
);
