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

Adaptive categorization is available in local development. Set `FEATURE_CATEGORIES=1` in the Worker environment after applying `0008_categories.sql` and `0012_category_bulk.sql`. Bulk review matches an exact normalized user note among the latest 500 verified transactions and previews up to 30 uncategorized matches. The preview and undo each expire after 10 minutes. Disabling the flag preserves stored categories and assignments.

## iPhone Shortcut capture

Set `IOS_SHORTCUT_CAPTURE=true` in the local development environment to try device setup from Settings or Capture on the loopback Vite server. The built-in connection test uses no bank message. Device keys expire after 90 days and can be rotated or revoked from Settings. For an app-level retry, reuse the same optional `requestId`.

The production Worker leaves capture disabled pending a verified browser-session identity adapter and a staging ingress that allows the two device POST paths. `createD1IosCapture` takes the verified session owner lookup and selects the transaction store using the device's stored owner. Apply the additive migration in staging first, then verify locked and unlocked automation, sender restrictions, offline replay, manual Shortcut use, and API latency on a real iPhone before rollout.
