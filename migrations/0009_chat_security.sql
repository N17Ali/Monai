CREATE TABLE chat_messages_with_conversation (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  parts TEXT NOT NULL,
  created_at TEXT NOT NULL,
  conversation_id TEXT NOT NULL DEFAULT 'conversation-1',
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, conversation_id) REFERENCES conversations (user_id, id) ON DELETE CASCADE
);

INSERT INTO chat_messages_with_conversation (id, user_id, role, parts, created_at, conversation_id)
SELECT messages.id, messages.user_id, messages.role, messages.parts, messages.created_at, messages.conversation_id
FROM chat_messages AS messages
JOIN conversations ON conversations.user_id = messages.user_id AND conversations.id = messages.conversation_id
WHERE messages.role IN ('user', 'assistant')
ORDER BY messages.rowid;

DROP TABLE chat_messages;
ALTER TABLE chat_messages_with_conversation RENAME TO chat_messages;
CREATE INDEX idx_chat_messages_user_time ON chat_messages (user_id, created_at);
CREATE INDEX idx_chat_messages_user_conversation_time ON chat_messages (user_id, conversation_id, created_at);

CREATE TABLE chat_admissions (
  user_id TEXT NOT NULL,
  request_key TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  PRIMARY KEY (user_id, request_key)
);
CREATE INDEX idx_chat_admissions_user_time ON chat_admissions (user_id, started_at);
