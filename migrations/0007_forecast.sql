CREATE TABLE forecast_preferences (
  user_id TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE scheduled_cashflows (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE scheduled_occurrences (
  user_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  due_day TEXT NOT NULL,
  amount_rial INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('expected', 'paid', 'skipped')),
  matched_transaction_id TEXT,
  PRIMARY KEY (user_id, schedule_id, due_day),
  UNIQUE (user_id, matched_transaction_id),
  FOREIGN KEY (user_id, schedule_id) REFERENCES scheduled_cashflows (user_id, id) ON DELETE CASCADE
);
