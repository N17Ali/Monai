# Security and privacy audit

The repository does not identify the provider, audiences, owner policy, or hostnames for the current deployment's sign-in. Existing deployment authentication was preserved. The Worker still uses the legacy `local-user` namespace, so verified ownership and origin coverage remain release blockers for device capture and multi-user access.

| Finding | Status |
|---|---|
| SEC-01 | Confirmed fixed local identity in the Worker. Provider, equivalent hostnames and preview policy need deployment evidence before introducing authenticated ownership and migrating legacy records. |
| SEC-02 | The chat API accepts a single user text, an existing conversation ID and an idempotency key. It loads history server-side. Legacy system roles and tool results are excluded from model context. |
| SEC-03 | History writes require an existing owned conversation. The composite D1 foreign key cascades deletes and prevents late writes from leaving orphan messages. The migration copies owned user and assistant rows in their original order. |
| SEC-04 | JSON bodies and transaction pages have server-side caps. Production chat uses D1 to enforce one active request, a minimum interval and a rolling 24-hour quota per data namespace. The model has an output token limit, a step cap and a timeout. The dashboard continues to read the transaction pages for its existing summaries. General API edge rate limits still need verification. |
| SEC-05 | The model prompt preloads no transactions or balances. Read-only tools restrict response size and data fields. Note summary results still contain user-entered labels when requested. An AI preference, provider disclosure and current provider retention evidence are pending. |
| SEC-06 | The normal verified transaction response excludes raw SMS and materializes legacy balance fields before serialization. Draft inbox still provides the original message to support verification. OTP recognition covers additional Persian, Arabic and English forms. Stored-message backfill and deletion are pending a retention policy and dry run. |
| SEC-07 | The application's existing JSON handlers reject malformed JSON, unsupported media and oversized request streams with 400, 415 and 413. |
| SEC-08 | API responses, including SSE, use private no-store, CSP, nosniff and referrer headers. The application rejects cross-origin browser requests. Asset CSP, edge cache and logout behavior need deployed testing. |

Before upgrading an existing D1 database, back it up and count the rows that migration 0009 would omit. This query is read-only and reports aggregate counts.

```sql
SELECT COUNT(*) AS omitted_chat_rows
FROM chat_messages AS messages
LEFT JOIN conversations
  ON conversations.user_id = messages.user_id
 AND conversations.id = messages.conversation_id
WHERE conversations.id IS NULL
   OR messages.role NOT IN ('user', 'assistant');
```

Owner-only full data export and deletion, fresh-session confirmation, backup retention and deletion behavior still require the authenticated identity and retention decisions. Deployment checks must cover the active provider, every deployed hostname, anonymous traffic, expired sessions, logout, and separation across distinct test accounts. The branch does not authorize rollout or migration of live data.
