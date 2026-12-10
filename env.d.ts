/// <reference types="@cloudflare/workers-types" />

interface Env {
  FEATURE_CATEGORIES?: string;
  DB: D1Database;
  ASSETS: Fetcher;
  GOOGLE_API_KEY?: string;
}
