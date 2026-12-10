CREATE TABLE account_merges (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  source_account_ref TEXT NOT NULL,
  target_account_ref TEXT NOT NULL,
  preview_version TEXT NOT NULL,
  source_transaction_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  UNIQUE (user_id, source_account_ref),
  FOREIGN KEY (user_id, source_account_ref) REFERENCES accounts(user_id, id),
  FOREIGN KEY (user_id, target_account_ref) REFERENCES accounts(user_id, id),
  CHECK (source_account_ref <> target_account_ref)
);
CREATE INDEX idx_account_merges_target ON account_merges(user_id, target_account_ref);

CREATE TRIGGER validate_account_merge BEFORE INSERT ON account_merges
WHEN NOT EXISTS (
  SELECT 1 FROM accounts source
  JOIN accounts target ON target.user_id = source.user_id
  WHERE source.user_id = NEW.user_id AND source.id = NEW.source_account_ref AND target.id = NEW.target_account_ref
    AND source.status = 'active' AND target.status = 'active'
    AND source.type = target.type
    AND (source.bank_id IS NULL OR target.bank_id IS NULL OR source.bank_id = target.bank_id)
)
OR EXISTS (
  WITH RECURSIVE tally(id) AS (
    SELECT NEW.source_account_ref
    UNION ALL SELECT child.source_account_ref FROM account_merges child JOIN tally ON child.target_account_ref = tally.id
      WHERE child.user_id = NEW.user_id
  ), destination(id) AS (
    SELECT NEW.target_account_ref
    UNION ALL SELECT child.source_account_ref FROM account_merges child JOIN destination ON child.target_account_ref = destination.id
      WHERE child.user_id = NEW.user_id
  )
  SELECT 1 FROM transfer_links link
  JOIN transactions outgoing ON outgoing.user_id = link.user_id AND outgoing.id = link.out_tx_id
  JOIN transactions incoming ON incoming.user_id = link.user_id AND incoming.id = link.in_tx_id
  WHERE link.user_id = NEW.user_id AND (
    (outgoing.account_ref IN tally AND incoming.account_ref IN destination)
    OR (outgoing.account_ref IN destination AND incoming.account_ref IN tally)
  )
)
BEGIN SELECT RAISE(ABORT, 'invalid account merge'); END;

CREATE TRIGGER archive_merged_account AFTER INSERT ON account_merges
BEGIN
  UPDATE accounts SET status = 'archived' WHERE user_id = NEW.user_id AND id = NEW.source_account_ref;
  UPDATE account_aliases SET account_ref = NEW.target_account_ref
    WHERE user_id = NEW.user_id AND account_ref = NEW.source_account_ref;
END;

CREATE TRIGGER keep_merged_account_archived BEFORE UPDATE OF status ON accounts
WHEN NEW.status = 'active' AND EXISTS (
  SELECT 1 FROM account_merges WHERE user_id = NEW.user_id AND source_account_ref = NEW.id
)
BEGIN SELECT RAISE(ABORT, 'merged account must stay archived'); END;

CREATE TABLE account_aliases (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  account_ref TEXT NOT NULL,
  bank_id TEXT NOT NULL,
  alias_type TEXT NOT NULL CHECK (alias_type = 'exact_bank_identifier'),
  identifier_key TEXT NOT NULL,
  masked_identifier TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  UNIQUE (user_id, bank_id, identifier_key),
  FOREIGN KEY (user_id, account_ref) REFERENCES accounts(user_id, id)
);
CREATE INDEX idx_account_aliases_account ON account_aliases(user_id, account_ref);

CREATE TRIGGER validate_account_alias BEFORE INSERT ON account_aliases
WHEN NOT EXISTS (
  SELECT 1 FROM accounts WHERE user_id = NEW.user_id AND id = NEW.account_ref AND status = 'active' AND type = 'bank'
    AND (bank_id IS NULL OR bank_id = NEW.bank_id)
)
BEGIN SELECT RAISE(ABORT, 'invalid account alias'); END;

CREATE TRIGGER validate_transfer_after_account_merge BEFORE INSERT ON transfer_links
WHEN EXISTS (
  WITH RECURSIVE lineage(role, id) AS (
    SELECT 'out', account_ref FROM transactions WHERE user_id = NEW.user_id AND id = NEW.out_tx_id
    UNION ALL SELECT 'in', account_ref FROM transactions WHERE user_id = NEW.user_id AND id = NEW.in_tx_id
    UNION ALL SELECT lineage.role, merge.target_account_ref FROM lineage
      JOIN account_merges merge ON merge.source_account_ref = lineage.id AND merge.user_id = NEW.user_id
  )
  SELECT 1 FROM lineage outgoing JOIN lineage incoming ON incoming.id = outgoing.id
    WHERE outgoing.role = 'out' AND incoming.role = 'in'
)
BEGIN SELECT RAISE(ABORT, 'invalid transfer link'); END;
