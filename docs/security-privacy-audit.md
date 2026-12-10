# Security and privacy audit

The deployment uses a custom username/password flow with bcrypt hashes and signed access and refresh cookies. The Worker validates the deployed token issuer, audiences and algorithms, then opens financial storage with the verified D1 user ID. The deployed keys, users, sessions and legacy claims retain their existing formats. Registrations have their own data namespace; reassignment of any remaining legacy records requires explicit owner verification.

| Finding | Status |
|---|---|
| SEC-01 | The Worker requires validated session cookies for browser financial routes, isolates storage and chat quotas per user, and has no production fallback to a fixed user ID. Existing unexpired access cookies remain valid until their original expiry. Renewed access cookies are checked against the D1 session so logout revokes access immediately. |
| SEC-02 | The chat API accepts a single user text, an existing conversation ID and an idempotency key. It loads history server-side. Legacy system roles and tool results are excluded from model context. |
| SEC-03 | History writes require an existing owned conversation. The composite D1 foreign key cascades deletes and prevents late writes from leaving orphan messages. The migration copies owned user and assistant rows in their original order. |
| SEC-04 | JSON bodies and transaction pages have server-side caps. Production chat uses D1 to enforce one active request, a minimum interval and a rolling 24-hour quota per data namespace. The model has an output token limit, a step cap and a timeout. The dashboard continues to read the transaction pages for its existing summaries. General API edge rate limits still need verification. |
| SEC-05 | The model prompt preloads no transactions or balances. Read-only tools restrict response size and data fields. Note summary results can contain selected user-entered labels. Account settings disclose the use of Google AI and allow owners to stop future model requests. Current provider retention terms still require operating account evidence. |
| SEC-06 | The normal verified transaction response excludes raw SMS and materializes legacy balance fields before serialization. Draft inbox still provides the original message to support verification. OTP recognition covers additional Persian, Arabic and English forms. Stored-message backfill and deletion are pending a retention policy and dry run. |
| SEC-07 | The application's existing JSON handlers reject malformed JSON, unsupported media and oversized request streams with 400, 415 and 413. |
| SEC-08 | API responses, including SSE, use private no-store, CSP, nosniff and referrer headers. The application rejects cross-origin browser requests. The browser only mounts private queries after authentication and resets its private query cache on expiry, logout and account changes. Asset CSP and deployed edge cache still require verification. |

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

Migration 0014 creates the deployed auth schema on fresh environments and leaves matching tables and records intact on production. Owner-only full data export and deletion, fresh-session confirmation for destructive actions, backup retention and deletion behavior remain to be implemented. Deployment checks must cover each active hostname, anonymous traffic, expired sessions, logout, and separation across distinct test accounts.
