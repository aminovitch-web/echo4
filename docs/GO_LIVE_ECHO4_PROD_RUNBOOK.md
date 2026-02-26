# GO LIVE Runbook - ECHO4 (Production)

## 0) Scope
This runbook is for launching ECHO4 in production with:
- Next.js app on Vercel
- Supabase (Auth/DB/Storage/Realtime)
- Stripe (Checkout + Webhook)
- Turnstile (captcha)
- Resend (billing emails)

---

## 1) Freeze release
1. Create a release branch and freeze features.
2. Run local checks:
   - `npm ci`
   - `npx tsc --noEmit`
   - `npm run build`
3. Tag release candidate.

---

## 2) Provision production services
1. Create a new Supabase production project.
2. Create Stripe production account/config (or dedicated live workspace).
3. Configure Resend sending domain (SPF/DKIM ready).
4. Create Cloudflare Turnstile widget for production hostname.

---

## 3) Apply SQL schema (mandatory)
Run SQL files in strict chronological order from `supabase/sql`:
- `2026-02-15-chat-media.sql`
- ...
- `2026-02-26-arena-session-ownership-hardening.sql`
- `2026-02-26-arena-matchmaking-scalability.sql`

PowerShell (if using `psql` + direct DB URL):

```powershell
Get-ChildItem supabase/sql/*.sql | Sort-Object Name | ForEach-Object {
  psql "$env:SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f $_.FullName
}
```

If you run manually in Supabase SQL Editor, keep same order.

---

## 4) Production environment variables (Vercel)
Set these in Vercel Project Settings > Environment Variables (Production):

### Core
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_APP_URL`
- `APP_URL`

### Auth/Captcha
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
- `ADMIN_SESSION_SECRET` (>= 32 chars, random)

### AI
- `OPENAI_API_KEY`
- `OPENAI_TRANSCRIBE_MODEL` (optional)

### Billing
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `CHECKOUT_ALLOWED_ORIGINS` (include production origin only, comma-separated if needed)
- `RESEND_API_KEY`
- `BILLING_FROM_EMAIL`
- `BILLING_LOGO_URL` (optional)

### Product flags
- `NEXT_PUBLIC_CHAT_IMAGE_BUCKET` (optional, default `chat-images`)
- `CREDIT_PACK_ALLOW_GPT4O` (optional)

### Arena
- `ARENA_FREE_MATCH_LIMIT` (ex: `1`)
- `ARENA_UPGRADE_URL` (ex: `https://your-domain/pricing`)
- `ARENA_UNLIMITED_PLAN_IDS` (comma separated plan IDs)
- `ARENA_MATCHMAKING_USER_LIMIT` (ex: `20`)
- `ARENA_MATCHMAKING_IP_LIMIT` (ex: `300`)
- `ARENA_MATCHMAKING_WINDOW_SECONDS` (ex: `60`)

---

## 5) Supabase production settings
1. Auth > URL Configuration:
   - Site URL = `https://your-domain`
   - Redirect URLs include:
     - `https://your-domain/chat`
     - `https://your-domain/reset-password`
2. Auth providers (Google/Apple) configured with production callback URLs.
3. Attack protection:
   - Turnstile enabled with production keys.
4. Storage:
   - Bucket `chat-images` exists and policies are valid.

---

## 6) Stripe production setup
1. Ensure plans/prices are valid in DB (`subscription_plans.stripe_price_id`).
2. Optional sync script:
   - `node scripts/stripe/sync-subscription-prices.mjs`
3. Add webhook endpoint:
   - `https://your-domain/api/stripe/webhook`
4. Enable required events:
   - `checkout.session.completed`
   - `invoice.paid`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
5. Copy webhook signing secret to `STRIPE_WEBHOOK_SECRET`.

---

## 7) Deploy to Vercel
1. Import Git repository in Vercel.
2. Framework: Next.js (auto).
3. Configure env vars (section 4).
4. Deploy production.
5. Add custom domain and verify TLS active.

---

## 8) Post-deploy smoke test (mandatory)
Run on production domain:
1. Signup / Login / Forgot password / Reset password.
2. Start chat, send message, upload image, transcribe (if enabled).
3. Stripe subscription checkout + return flow.
4. Credit pack checkout.
5. Stripe webhook processing (check logs + DB side effects).
6. Account settings:
   - sessions/devices
   - invoice history
   - delete account
7. Admin:
   - session bootstrap
   - users filters/actions
   - system settings/tools
8. Arena:
   - solo quiz
   - multiplayer quiz
   - multiplayer flag
   - leave session

---

## 9) Monitoring and alerts (day 1)
1. Sentry (frontend + API errors).
2. Uptime checks (homepage + key APIs).
3. Alert on 5xx spikes and webhook failures.
4. Keep Supabase/Stripe dashboards open during first launch window.

---

## 10) Rollback plan
1. Keep previous Vercel deployment ready.
2. If severe issue:
   - rollback Vercel to previous stable deployment
   - toggle maintenance mode via admin if needed
3. Fix in hotfix branch, redeploy after verification.

---

## 11) Go/No-Go checklist
- [ ] All SQL migrations applied in order
- [ ] All production env vars set
- [ ] Stripe webhook verified (signature + event processing)
- [ ] Auth redirects + OAuth working
- [ ] Smoke tests passed
- [ ] Monitoring and alerts active
- [ ] Rollback path validated

