# COUVERTURE E2E COMPLETE - EkoAI

## 1) Snapshot actuel

- Suite Playwright executee localement: `20/20` tests passes.
- Fichiers de specs: `10`
- Scenarios: `20`
- Routes UI (`app/**/page.tsx`) couvertes: `21/21`
- Routes API (`app/api/**/route.ts`) couvertes: `32/32`
- Handlers HTTP API (GET/POST/PUT/PATCH/DELETE) couverts: `40/40`

Reference execution:

```bash
$env:E2E_ALLOW_MUTATION="true"
npx playwright test --reporter=list
```

## 2) Inventaire complet des scenarios (20)

1. `admin-actions.spec.ts` - super_admin can perform secured user and system actions with audit logs
2. `admin-api-coverage.spec.ts` - admin session can read all analytics/log surfaces
3. `admin-api-coverage.spec.ts` - remaining admin action and system-tool branches are covered
4. `admin-rbac-coverage.spec.ts` - non-admin cannot bootstrap admin session
5. `admin-rbac-coverage.spec.ts` - admin (non super_admin) can access admin surfaces but not super-admin endpoints
6. `auth-signup-login.spec.ts` - signup displays confirmation feedback
7. `auth-signup-login.spec.ts` - login redirects an authenticated user to /chat
8. `authorization-coverage.spec.ts` - user-protected routes enforce authentication
9. `authorization-coverage.spec.ts` - admin-protected routes enforce admin session and role
10. `billing-webhook.spec.ts` - subscription and credit checkout endpoints create Stripe checkout URLs
11. `billing-webhook.spec.ts` - webhook endpoint accepts signed events and handles idempotent replay
12. `credits-and-account.spec.ts` - audited credit decrement updates balance and ledger
13. `credits-and-account.spec.ts` - account deletion endpoint purges auth user and writes legal archive
14. `runtime-kill-switches.spec.ts` - AI and Stripe global switches effectively block runtime routes
15. `ui-route-smoke.spec.ts` - public routes load successfully
16. `ui-route-smoke.spec.ts` - authenticated user routes resolve to chat surface
17. `ui-route-smoke.spec.ts` - admin UI routes load with active admin session
18. `user-api-coverage.spec.ts` - core authenticated user APIs return valid contracts
19. `user-api-coverage.spec.ts` - memory API endpoints are covered (including item-level routes)
20. `user-api-coverage.spec.ts` - chat/transcribe validation branches are covered without external AI calls

## 3) Couverture UI complete (21/21)

| Route UI | Couverture | Scenario(s) principal(aux) |
|---|---|---|
| `/` | direct | `ui-route-smoke` public routes load successfully |
| `/login` | direct | `ui-route-smoke` public routes load successfully |
| `/signup` | direct + flow complet | `ui-route-smoke`, `auth-signup-login` |
| `/forgot-password` | direct | `ui-route-smoke` public routes load successfully |
| `/reset-password` | direct | `ui-route-smoke` public routes load successfully |
| `/pricing` | direct | `ui-route-smoke` public routes load successfully |
| `/chat` | direct + redirections auth | `ui-route-smoke`, `auth-signup-login` |
| `/dashboard` | redirection valide vers `/chat` | `ui-route-smoke` authenticated routes |
| `/settings` | redirection valide vers `/chat` | `ui-route-smoke` authenticated routes |
| `/admin-access` | non-auth redirect login + auth admin success | `ui-route-smoke` public + admin routes |
| `/admin` | redirection valide vers `/admin/dashboard` | `ui-route-smoke` admin routes |
| `/admin/dashboard` | direct | `ui-route-smoke` admin routes |
| `/admin/users` | direct | `ui-route-smoke` admin routes |
| `/admin/users/[id]` | direct (avec user reel) | `ui-route-smoke` admin routes |
| `/admin/ledger` | direct | `ui-route-smoke` admin routes |
| `/admin/revenue` | direct | `ui-route-smoke` admin routes |
| `/admin/monitoring` | direct | `ui-route-smoke` admin routes |
| `/admin/ai-control` | direct | `ui-route-smoke` admin routes |
| `/admin/logs` | direct | `ui-route-smoke` admin routes |
| `/admin/security` | direct | `ui-route-smoke` admin routes |
| `/admin/system-tools` | direct | `ui-route-smoke` admin routes |

## 4) Couverture API complete (32/32 routes, 40/40 handlers)

### 4.1 User / Chat / Billing / Memory

| Route API | Methodes | Couverture |
|---|---|---|
| `/api/chat/access` | `GET` | `authorization-coverage`, `user-api-coverage`, `runtime-kill-switches` |
| `/api/chat` | `POST` | `user-api-coverage` (validation), `runtime-kill-switches` |
| `/api/chat/edit` | `POST` | `user-api-coverage` (validation), `runtime-kill-switches` |
| `/api/transcribe` | `POST` | `user-api-coverage` (validation branches), `runtime-kill-switches` |
| `/api/billing/invoices` | `GET` | `authorization-coverage`, `user-api-coverage` |
| `/api/billing/credit-ledger` | `GET` | `authorization-coverage`, `user-api-coverage` |
| `/api/stripe/checkout` | `POST` | `authorization-coverage`, `billing-webhook` |
| `/api/credits/checkout` | `POST` | `authorization-coverage`, `billing-webhook` |
| `/api/stripe/portal` | `POST` | `authorization-coverage`, `user-api-coverage` |
| `/api/stripe/subscription` | `GET`, `POST`, `PATCH` | `authorization-coverage`, `user-api-coverage` |
| `/api/stripe/webhook` | `POST` | `billing-webhook` (signature + idempotence), `runtime-kill-switches` |
| `/api/account/delete` | `POST` | `authorization-coverage`, `credits-and-account` |
| `/api/security/events` | `POST` | `user-api-coverage` (valid + invalid event_type) |
| `/api/memory/items` | `GET`, `DELETE` | `authorization-coverage`, `user-api-coverage` |
| `/api/memory/rebuild` | `POST` | `authorization-coverage`, `user-api-coverage` |
| `/api/memory/items/[id]` | `PATCH`, `DELETE` | `authorization-coverage`, `user-api-coverage` |
| `/api/memory/items/[id]/accept` | `POST` | `authorization-coverage`, `user-api-coverage` |
| `/api/memory/items/[id]/reject` | `POST` | `authorization-coverage`, `user-api-coverage` |

### 4.2 Admin / RBAC / Security ops

| Route API | Methodes | Couverture |
|---|---|---|
| `/api/admin/role` | `GET` | `user-api-coverage` |
| `/api/admin/session` | `POST`, `GET`, `DELETE` | `authorization-coverage`, `admin-api-coverage`, `admin-actions`, `admin-rbac-coverage`, `runtime-kill-switches`, `ui-route-smoke` |
| `/api/admin/dashboard` | `GET` | `authorization-coverage`, `admin-api-coverage`, `admin-rbac-coverage`, `ui-route-smoke` |
| `/api/admin/revenue` | `GET` | `authorization-coverage`, `admin-api-coverage`, `ui-route-smoke` |
| `/api/admin/monitoring` | `GET` | `authorization-coverage`, `admin-api-coverage`, `ui-route-smoke` |
| `/api/admin/users` | `GET` | `authorization-coverage`, `admin-api-coverage`, `ui-route-smoke` |
| `/api/admin/users/[id]` | `GET` | `authorization-coverage`, `admin-api-coverage`, `ui-route-smoke` |
| `/api/admin/users/[id]/actions` | `POST` | `authorization-coverage`, `admin-actions`, `admin-api-coverage` |
| `/api/admin/ledger` | `GET` | `authorization-coverage`, `admin-api-coverage`, `ui-route-smoke` |
| `/api/admin/logs` | `GET` | `authorization-coverage`, `admin-api-coverage` (counts + sections), `admin-rbac-coverage`, `ui-route-smoke` |
| `/api/admin/security` | `GET` | `authorization-coverage`, `admin-api-coverage`, `ui-route-smoke` |
| `/api/admin/system-settings` | `GET`, `PUT` | `authorization-coverage`, `admin-api-coverage`, `admin-actions`, `admin-rbac-coverage`, `runtime-kill-switches` |
| `/api/admin/system-tools` | `POST` | `authorization-coverage`, `admin-api-coverage` |
| `/api/admin/ai-settings` | `GET`, `PUT` | `authorization-coverage`, `admin-api-coverage` |

## 5) Couverture metier critique (au-dela des routes)

- Auth: signup, login, redirections post-auth.
- RBAC: non-admin bloque, admin limite, super_admin autorise.
- Billing: checkout abonnement + checkout credit pack.
- Stripe webhook: signature valide + replay idempotent.
- Credits: decrement audite + verification ledger + solde.
- Account deletion: confirmation, purge auth user, archive legale verifiee.
- Security ops: kill switches IA/Stripe appliques runtime (503 + codes explicites).
- Admin ops: actions utilisateur critiques + ecriture audit logs.
- Logs admin: lecture counts + sections paginees.

## 6) Ce que cette couverture ne pretend pas (normal)

- Ce n'est pas une preuve de qualite semantique des reponses IA (contenu LLM).
- Ce n'est pas un test de charge/performance volumetrique.
- Ce n'est pas une preuve de non-regression visuelle pixel-perfect.
- Ce n'est pas un remplacement d'audits securite externes (pentest, SAST/DAST complets).

## 7) Commandes utiles

```bash
# suite complete
$env:E2E_ALLOW_MUTATION="true"
npx playwright test

# lister tous les scenarios
npx playwright test --list

# un fichier precis
$env:E2E_ALLOW_MUTATION="true"
npx playwright test tests/e2e/ui-route-smoke.spec.ts --reporter=list
```

---

Document de couverture genere a partir des specs `tests/e2e/*.spec.ts` et des routes `app/**`, `app/api/**` actuellement presentes dans la codebase.
