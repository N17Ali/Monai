# Monai

Persian-first bank SMS capture, transaction enrichment, and verified-data financial chat.

## Stack

- Bun, React, TypeScript, Vite, Tailwind CSS v4
- shadcn/ui and Hugeicons
- Zod and React Hook Form
- TanStack Query and nuqs
- Sonner
- Drizzle ORM with Cloudflare D1
- Vercel AI SDK and owned AI Elements components
- Google AI Studio through Vercel AI SDK
- Vitest and Playwright

## Setup

```bash
bun install
```

For local Vite development, create an uncommitted `.env` or export the variable in your shell:

```dotenv
GOOGLE_API_KEY=<REDACTED>
```

For Cloudflare production, create the secret:

```bash
bun x wrangler secret put GOOGLE_API_KEY
```

## Commands

```bash
bun run dev
bun run typecheck
bun test
bun run test:e2e
bun run build
bun run db:migrate:local
bun run db:migrate:remote
bun run deploy
```

Local development uses an in-memory Vite API adapter. Production requests are handled by `src/index.ts` and persisted through Drizzle to D1.

Adaptive categorization is available in local development. Set `FEATURE_CATEGORIES=1` in the Worker environment after applying the D1 migrations. The category picker shows favorites and recently used categories for the current owner. Bulk review matches an exact normalized user note among the latest 500 verified transactions and previews up to 30 uncategorized matches. The preview and undo each expire after 10 minutes. Disabling the flag preserves stored categories and assignments.
