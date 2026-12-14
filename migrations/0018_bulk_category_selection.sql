DROP TRIGGER transition_category_bulk;
DROP INDEX idx_category_bulk_expiry;
ALTER TABLE category_bulk_operations RENAME TO previous_category_bulk_operations;

CREATE TABLE category_bulk_operations (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  target_category_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  entries TEXT NOT NULL CHECK (json_valid(entries) AND json_array_length(entries) BETWEEN 1 AND 500),
  state TEXT NOT NULL CHECK (state IN ('previewed', 'applied', 'undone')),
  expires_at INTEGER NOT NULL,
  changed_at TEXT NOT NULL,
  PRIMARY KEY (user_id,id)
);
CREATE INDEX idx_category_bulk_expiry ON category_bulk_operations(user_id,expires_at);

INSERT INTO category_bulk_operations SELECT * FROM previous_category_bulk_operations;
DROP TABLE previous_category_bulk_operations;

CREATE TRIGGER transition_category_bulk
AFTER UPDATE OF state ON category_bulk_operations
WHEN NEW.state IS NOT OLD.state
BEGIN
  SELECT RAISE(ABORT, 'stale_category_bulk') WHERE
    NOT ((OLD.state = 'previewed' AND NEW.state = 'applied') OR (OLD.state = 'applied' AND NEW.state = 'undone'))
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.entries) AS entry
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
    SELECT json_extract(entry.value, '$.id') FROM json_each(NEW.entries) AS entry
  );
END;
