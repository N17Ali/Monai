ALTER TABLE transactions ADD COLUMN category_revision INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER advance_category_revision
AFTER UPDATE OF kind, amount_rial, occurred_at, user_note, category_id, category_source, category_assigned_at, status ON transactions
WHEN NEW.kind IS NOT OLD.kind OR NEW.amount_rial IS NOT OLD.amount_rial
  OR NEW.occurred_at IS NOT OLD.occurred_at OR NEW.user_note IS NOT OLD.user_note
  OR NEW.category_id IS NOT OLD.category_id OR NEW.category_source IS NOT OLD.category_source
  OR NEW.category_assigned_at IS NOT OLD.category_assigned_at OR NEW.status IS NOT OLD.status
BEGIN
  UPDATE transactions SET category_revision = category_revision + 1 WHERE id = NEW.id AND user_id = NEW.user_id;
END;

CREATE TABLE category_bulk_operations (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  target_category_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  entries TEXT NOT NULL CHECK (json_valid(entries) AND json_array_length(entries) BETWEEN 1 AND 30),
  state TEXT NOT NULL CHECK (state IN ('previewed', 'applied', 'undone')),
  expires_at INTEGER NOT NULL,
  changed_at TEXT NOT NULL,
  PRIMARY KEY (user_id,id)
);
CREATE INDEX idx_category_bulk_expiry ON category_bulk_operations(user_id,expires_at);

-- D1 executes the operation row update, validation, all assignments, and their
-- feedback triggers as one SQLite statement. A stale member rolls it all back.
CREATE TRIGGER transition_category_bulk
AFTER UPDATE OF state ON category_bulk_operations
WHEN NEW.state IS NOT OLD.state
BEGIN
  SELECT RAISE(ABORT, 'stale_category_bulk') WHERE
    NOT ((OLD.state = 'previewed' AND NEW.state = 'applied') OR (OLD.state = 'applied' AND NEW.state = 'undone'))
    OR EXISTS (
      SELECT 1 FROM json_each(OLD.entries) AS entry
      LEFT JOIN transactions AS t ON t.id = json_extract(entry.value, '$.id') AND t.user_id = OLD.user_id
      WHERE t.id IS NULL OR t.status <> 'verified' OR t.kind <> OLD.kind
        OR t.category_revision <> json_extract(entry.value, '$.revision') + CASE WHEN NEW.state = 'undone' THEN 1 ELSE 0 END
        OR t.category_id IS NOT CASE WHEN NEW.state = 'undone' THEN OLD.target_category_id ELSE NULL END
    );

  UPDATE transactions
  SET category_id = CASE WHEN NEW.state = 'applied' THEN OLD.target_category_id ELSE NULL END,
      category_source = 'manual',
      category_assigned_at = NEW.changed_at
  WHERE user_id = OLD.user_id AND id IN (
    SELECT json_extract(entry.value, '$.id') FROM json_each(OLD.entries) AS entry
  );
END;
