import { foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: text("created_at").notNull(),
});

export const authSessions = sqliteTable("auth_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  refreshTokenHash: text("refresh_token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("idx_auth_sessions_user").on(table.userId),
  index("idx_auth_sessions_expiry").on(table.expiresAt),
]);

export const legacyClaims = sqliteTable("legacy_claims", {
  key: text("key").primaryKey(),
  userId: text("user_id").notNull(),
  claimedAt: text("claimed_at").notNull(),
});

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    source: text("source").notNull(),
    status: text("status").notNull().default("needs_review"),
    kind: text("kind").notNull().default("unknown"),
    bankId: text("bank_id"),
    accountId: text("account_id"),
    accountRef: text("account_ref"),
    amountRial: integer("amount_rial").notNull(),
    balanceAfterRial: integer("balance_after_rial"),
    matchedTransferTxId: text("matched_transfer_tx_id"),
    smsObservedAt: text("sms_observed_at"),
    occurredAt: text("occurred_at").notNull(),
    sourceDateText: text("source_date_text"),
    dateWasInferred: integer("date_was_inferred", { mode: "boolean" }).notNull().default(false),
    bankDescription: text("bank_description"),
    userNote: text("user_note"),
    categoryId: text("category_id"),
    categorySource: text("category_source", { enum: ["manual"] }),
    categoryAssignedAt: text("category_assigned_at"),
    categoryRevision: integer("category_revision").notNull().default(0),
    originalMessage: text("original_message"),
    fingerprint: text("fingerprint"),
    canonicalFingerprint: text("canonical_fingerprint"),
    captureRequestKey: text("capture_request_key"),
    extractionMeta: text("extraction_meta"),
    createdAt: text("created_at").notNull(),
    verifiedAt: text("verified_at"),
  },
  (table) => [
    index("idx_transactions_user_status").on(table.userId, table.status),
    index("idx_transactions_user_time").on(table.userId, table.occurredAt),
    uniqueIndex("idx_transactions_fingerprint").on(table.userId, table.fingerprint),
    index("idx_transactions_account_time").on(table.userId, table.accountRef, table.occurredAt),
    uniqueIndex("transactions_by_canonical_fingerprint").on(table.userId, table.canonicalFingerprint),
    uniqueIndex("transactions_by_capture_request").on(table.userId, table.captureRequestKey),
  ],
);

export type TransactionRow = typeof transactions.$inferSelect;

export const accounts = sqliteTable("accounts", {
  id: text("id").notNull(),
  userId: text("user_id").notNull(),
  bankId: text("bank_id"),
  maskedIdentifier: text("masked_identifier"),
  name: text("name").notNull(),
  type: text("type", { enum: ["bank", "cash", "other"] }).notNull(),
  currency: text("currency", { enum: ["IRR"] }).notNull().default("IRR"),
  status: text("status", { enum: ["active", "archived"] }).notNull().default("active"),
  includeInLiquidity: integer("include_in_liquidity", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.userId, table.id] })]);

export const balanceSnapshots = sqliteTable("balance_snapshots", {
  id: text("id").notNull(),
  userId: text("user_id").notNull(),
  accountRef: text("account_ref").notNull(),
  observedAt: text("observed_at").notNull(),
  balanceRial: integer("balance_rial").notNull(),
  source: text("source", { enum: ["opening", "manual", "bank"] }).notNull(),
  sourceTransactionId: text("source_transaction_id"),
  quality: text("quality", { enum: ["verified", "inferred"] }).notNull(),
  note: text("note"),
}, (table) => [
  primaryKey({ columns: [table.userId, table.id] }),
  index("idx_balance_snapshots_account_time").on(table.userId, table.accountRef, table.observedAt),
]);

export const transferLinks = sqliteTable("transfer_links", {
  id: text("id").notNull(),
  userId: text("user_id").notNull(),
  outTxId: text("out_tx_id").notNull(),
  inTxId: text("in_tx_id").notNull(),
  feeTxId: text("fee_tx_id"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.id] }),
  uniqueIndex("idx_transfer_out").on(table.userId, table.outTxId),
  uniqueIndex("idx_transfer_in").on(table.userId, table.inTxId),
  uniqueIndex("idx_transfer_fee").on(table.userId, table.feeTxId),
]);

export const reconciliationReviews = sqliteTable("reconciliation_reviews", {
  userId: text("user_id").notNull(),
  accountRef: text("account_ref").notNull(),
  fromSnapshotId: text("from_snapshot_id").notNull(),
  toSnapshotId: text("to_snapshot_id").notNull(),
  caseVersion: text("case_version").notNull(),
  status: text("status", { enum: ["open", "deferred", "resolved"] }).notNull(),
  note: text("note").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.accountRef, table.fromSnapshotId, table.toSnapshotId] }),
]);

export const accountMerges = sqliteTable("account_merges", {
  id: text("id").notNull(),
  userId: text("user_id").notNull(),
  sourceAccountRef: text("source_account_ref").notNull(),
  targetAccountRef: text("target_account_ref").notNull(),
  previewVersion: text("preview_version").notNull(),
  sourceTransactionCount: integer("source_transaction_count").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.id] }),
  uniqueIndex("idx_account_merges_source").on(table.userId, table.sourceAccountRef),
  index("idx_account_merges_target").on(table.userId, table.targetAccountRef),
]);

export const accountAliases = sqliteTable("account_aliases", {
  id: text("id").notNull(),
  userId: text("user_id").notNull(),
  accountRef: text("account_ref").notNull(),
  bankId: text("bank_id").notNull(),
  aliasType: text("alias_type", { enum: ["exact_bank_identifier"] }).notNull(),
  identifierKey: text("identifier_key").notNull(),
  maskedIdentifier: text("masked_identifier").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.id] }),
  uniqueIndex("idx_account_alias_identity").on(table.userId, table.bankId, table.identifierKey),
  index("idx_account_aliases_account").on(table.userId, table.accountRef),
]);

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: text("id").notNull(),
    userId: text("user_id").notNull(),
    conversationId: text("conversation_id").notNull().default("conversation-1"),
    role: text("role").notNull(),
    parts: text("parts").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index("idx_chat_messages_user_time").on(table.userId, table.createdAt),
    index("idx_chat_messages_user_conversation_time").on(table.userId, table.conversationId, table.createdAt),
    foreignKey({
      columns: [table.userId, table.conversationId],
      foreignColumns: [conversations.userId, conversations.id],
    }).onDelete("cascade"),
  ],
);

export type ChatMessageRow = typeof chatMessages.$inferSelect;

export const conversations = sqliteTable(
  "conversations",
  {
    id: text("id").notNull(),
    userId: text("user_id").notNull(),
    number: integer("number").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index("idx_conversations_user_number").on(table.userId, table.number),
  ],
);

export type ConversationRow = typeof conversations.$inferSelect;
