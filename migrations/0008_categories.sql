CREATE TABLE categories (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense','income','other')),
  archived INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id,id),
  FOREIGN KEY (user_id,parent_id) REFERENCES categories(user_id,id)
);
CREATE UNIQUE INDEX idx_category_unique_name ON categories(user_id,type,coalesce(parent_id,''),normalized_name);
CREATE TABLE category_rules (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  signature TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id,id),
  UNIQUE (user_id,kind,signature,category_id),
  FOREIGN KEY (user_id,category_id) REFERENCES categories(user_id,id)
);
CREATE TABLE category_feedback (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  old_category_id TEXT,
  new_category_id TEXT,
  created_at TEXT NOT NULL
);
ALTER TABLE transactions ADD COLUMN category_source TEXT;
ALTER TABLE transactions ADD COLUMN category_assigned_at TEXT;
CREATE INDEX idx_transaction_category ON transactions(user_id,category_id);
CREATE TRIGGER validate_category_insert BEFORE INSERT ON transactions
WHEN NEW.category_id IS NOT NULL AND NEW.category_source = 'manual'
BEGIN
  SELECT RAISE(ABORT,'invalid_transaction_category') WHERE NOT EXISTS (
    SELECT 1 FROM categories WHERE user_id = NEW.user_id AND id = NEW.category_id AND archived = 0
    AND ((type = 'expense' AND NEW.kind IN ('expense','fee','cash_withdrawal'))
      OR (type = 'income' AND NEW.kind IN ('income','refund')))
  );
END;
CREATE TRIGGER validate_category_update BEFORE UPDATE OF category_id,category_assigned_at ON transactions
WHEN NEW.category_id IS NOT NULL AND NEW.category_source = 'manual'
BEGIN
  SELECT RAISE(ABORT,'invalid_transaction_category') WHERE NOT EXISTS (
    SELECT 1 FROM categories WHERE user_id = NEW.user_id AND id = NEW.category_id AND archived = 0
    AND ((type = 'expense' AND NEW.kind IN ('expense','fee','cash_withdrawal'))
      OR (type = 'income' AND NEW.kind IN ('income','refund')))
  );
END;
CREATE TRIGGER record_category_insert AFTER INSERT ON transactions
WHEN NEW.category_id IS NOT NULL AND NEW.category_source = 'manual'
BEGIN
  INSERT INTO category_feedback (user_id,transaction_id,new_category_id,created_at)
  VALUES (NEW.user_id,NEW.id,NEW.category_id,NEW.category_assigned_at);
END;
CREATE TRIGGER record_category_update AFTER UPDATE OF category_id ON transactions
WHEN OLD.category_id IS NOT NEW.category_id AND NEW.category_source = 'manual'
BEGIN
  INSERT INTO category_feedback (user_id,transaction_id,old_category_id,new_category_id,created_at)
  VALUES (NEW.user_id,NEW.id,OLD.category_id,NEW.category_id,NEW.category_assigned_at);
END;
CREATE TRIGGER clear_category_on_kind_change AFTER UPDATE OF kind ON transactions
WHEN NEW.category_id IS NOT NULL AND NEW.category_id IS OLD.category_id
 AND NEW.category_assigned_at IS OLD.category_assigned_at
 AND (CASE
   WHEN NEW.kind IN ('expense','fee','cash_withdrawal') THEN 'expense'
   WHEN NEW.kind IN ('income','refund') THEN 'income'
   ELSE 'other'
 END) != (CASE
   WHEN OLD.kind IN ('expense','fee','cash_withdrawal') THEN 'expense'
   WHEN OLD.kind IN ('income','refund') THEN 'income'
   ELSE 'other'
 END)
BEGIN
  UPDATE transactions SET category_id=NULL,category_source='manual',category_assigned_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE user_id=NEW.user_id AND id=NEW.id;
END;
