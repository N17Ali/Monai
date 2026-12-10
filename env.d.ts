/// <reference types="@cloudflare/workers-types" />

interface Env {
  CASHFLOW_FORECAST?: string;
  FEATURE_CATEGORIES?: string;
  DB: D1Database;
  ASSETS: Fetcher;
  GOOGLE_API_KEY?: string;
  CHAT_GENUI?: string;
  ACCOUNT_LEDGER_ENABLED?: string;
}
