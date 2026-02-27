# E2E Test Suite (Full Surface Coverage)

This Playwright suite covers both critical flows and route-surface coverage for EkoAI:

- Auth UX flows (signup/login)
- UI route smoke coverage (`app/**/page.tsx`)
- User API surface coverage (`/api/chat`, billing, memory, security events, etc.)
- Admin API surface coverage (`/api/admin/**`)
- Authorization / RBAC enforcement checks
- Runtime kill-switch checks (AI + Stripe)
- Stripe checkout + webhook signature/idempotence
- Credits audited decrement + ledger integrity
- Account deletion + legal archive verification

## Prerequisites

1. Ensure your app environment is configured (`.env.local`).
2. Ensure required SQL migrations are applied (especially admin, credit ledger, account erasure, system settings).
3. Install Playwright browsers:

```bash
npm run test:e2e:install
```

## Safety guard

These tests **mutate real data** (create users, update settings, delete accounts).

Enable execution explicitly:

```bash
set E2E_ALLOW_MUTATION=true
```

PowerShell:

```powershell
$env:E2E_ALLOW_MUTATION="true"
```

## Run

```bash
npm run test:e2e
```

Run headed:

```bash
npm run test:e2e:headed
```

Run with Playwright UI:

```bash
npm run test:e2e:ui
```

## Notes

- By default, Playwright starts `npm run dev`. Override with `E2E_WEBSERVER_COMMAND`.
- To run against an already running app, set `E2E_SKIP_WEBSERVER=true`.
- If a plan/pack is missing, relevant tests are skipped with explicit reason.
