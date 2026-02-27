# EkoAI - Synthese Complete de l'Application

## 1. Vue d'ensemble produit

EkoAI est une application SaaS de chat IA (GPT-4.x) avec:

- Authentification Supabase (email/password + OAuth).
- Chat temps reel avec pieces jointes image et transcription audio.
- Systeme de credits hybride (abonnement mensuel + achats de packs).
- Webhooks Stripe robustes (idempotence, suivi d'etat, reprise).
- Parametres utilisateur avances (memoire, instructions custom, archivage conversations, gestion compte).
- Panneau Admin complet (analytics, users, ledger, monitoring, logs, securite, system tools, AI control).
- Couche securite et audit (RBAC admin/super_admin, journaux immuables, event logs, controls globaux).

## 2. Stack technique

- Frontend: Next.js App Router + React + TypeScript.
- Backend: API Routes Next.js (server-side only pour logique sensible).
- DB/Auth: Supabase Postgres + Supabase Auth + RLS.
- Paiement: Stripe (Checkout, Billing Portal, Webhook).
- IA: OpenAI (chat + transcription).
- Email transactionnel: Resend (recus abonnement / credit pack), templates Supabase Auth personnalises.

## 3. Fonctionnalites principales (utilisateur)

## 3.1 Auth & session

- Inscription email/password avec confirmation email.
- Connexion email/password.
- OAuth (Google, Apple).
- Mot de passe oublie + reset password via lien securise.
- Journalisation securite cote API (`/api/security/events`) pour login success/failed, password reset, etc.

## 3.2 Chat IA

- Conversations persistantes par utilisateur.
- Streaming des reponses IA.
- Selection modele (gpt-4o-mini, gpt-4o, gpt-4.1) selon droits et settings runtime.
- Upload d'images dans le flux (bucket `chat-images`).
- Edition/regeneration d'un message utilisateur.
- Auto-generation intelligente des titres de conversations.
- Blocage si conversation archivee.

## 3.3 Credits, plans et facturation

- Free trial (10 messages) avec suivi.
- Abonnements Stripe (plans mensuels).
- Achat ponctuel de packs de credits (credit_packs_store).
- Consommation FIFO des credits packs puis credits profil.
- Ledger credits auditable et immuable (credits_delta, balance_before/after, source, raison, refs Stripe).
- Portail Stripe (gestion moyen de paiement / abonnements).
- Historique factures utilisateur + URL facture hebergee/PDF.
- Emails recapitulatif:
  - Confirmation achat pack credits.
  - Confirmation abonnement.

## 3.4 Settings utilisateur (dans `/chat`)

Parametres organises en tabs:

- `General`
- `AI Behavior`
- `Memory`
- `Conversations`
- `Account`

Capacites:

- Changer langue.
- Activer/desactiver custom instructions + edition.
- Gestion memoire globale et reconstruction profil memoire.
- Archivage/desarchivage/suppression conversations archivees.
- Suppression de toutes les discussions (avec confirmation).
- Gestion abonnement (annulation reprise), factures, ledger credits.
- Suppression du compte avec confirmation forte (`DELETE`) et purge.

## 3.5 Suppression de compte et retention legale

- Annulation des abonnements Stripe actifs au moment de la suppression.
- Archive legale complete des donnees utilisateur dans `user_data_erasure_archives`.
- Purge des donnees actives apres archivage.
- Archivage des messages supprimes dans `deleted_user_messages` via trigger `before delete` sur `messages`.

## 4. Fonctionnalites Admin (control plane)

## 4.1 Acces et RBAC

- Entree admin: `/admin-access` (creation session admin securisee).
- Session admin via cookie HTTP-only signe (`echo4_admin_session`).
- Roles:
  - `admin`
  - `super_admin`
- Verification role server-side sur toutes routes admin.

## 4.2 Sections Admin UI

- Dashboard
- Users
- Ledger
- Revenue
- Monitoring
- AI Control
- Logs
- IP & Security
- System Tools

## 4.3 Capacites Admin

- Vue revenue/MRR/churn/croissance.
- Liste utilisateurs, recherche, filtres, pagination.
- Fiche utilisateur detaillee:
  - profil, preferences, subscriptions
  - ledger
  - timeline unifiee d'activite
  - stats tokens/couts/messages/revenue
- Actions admin sur utilisateur:
  - `add_credits`
  - `remove_credits`
  - `suspend_user`
  - `ban_user`
  - `soft_delete_user`
  - `force_balance_recalculation`
  - `update_credit_lock`
  - `set_plan_override`
  - `force_logout_all_sessions`
  - `invalidate_refresh_tokens`
  - `trigger_password_reset`
- Monitoring cout IA:
  - requetes/jour
  - tokens
  - cout estime
  - top utilisateurs couteux
  - erreurs API
- Logs operationnels en sections accordions paginees (scalable):
  - webhooks Stripe
  - system events
  - admin action logs
- Security logs filtrables (user, IP, type, date range).
- System tools super_admin:
  - simulation renewal Stripe
  - simulation achat credits
  - reprocess webhook
  - reconciliation ledger
- Runtime toggles globaux:
  - `ai_requests_enabled`
  - `stripe_enabled`
  - `maintenance_mode`
- AI runtime control:
  - temperature, top_p, max_output_tokens
  - penalties
  - prompts system engine/copilot
  - liste modeles actifs + modele par defaut

## 5. Cartographie des routes UI

| Route | Acces | Description |
|---|---|---|
| `/` | public | Landing + pricing preview; redirection `/chat` si session active |
| `/login` | public | Connexion email/password + OAuth |
| `/signup` | public | Inscription email/password + OAuth |
| `/forgot-password` | public | Demande lien reset password |
| `/reset-password` | public (lien recovery) | Definition nouveau mot de passe puis redirection `/chat` |
| `/pricing` | public | Plans; redirige utilisateur connecte vers `/chat?open_subscriptions=1` |
| `/chat` | authentifie | Coeur produit: chat + settings + billing + memory + admin link si role |
| `/dashboard` | authentifie | Redirection vers `/chat` |
| `/settings` | authentifie | Redirection vers `/chat` |
| `/admin-access` | admin/super_admin | Bootstrap session admin via token bearer Supabase |
| `/admin` | admin/super_admin | Redirection vers `/admin/dashboard` |
| `/admin/dashboard` | admin/super_admin | KPIs globaux business |
| `/admin/users` | admin/super_admin | Liste utilisateurs |
| `/admin/users/[id]` | admin/super_admin | Detail utilisateur + actions |
| `/admin/ledger` | admin/super_admin | Ledger global credits |
| `/admin/revenue` | admin/super_admin | Analytics revenus detaillees |
| `/admin/monitoring` | admin/super_admin | Monitoring couts/tokens/erreurs |
| `/admin/ai-control` | super_admin | Reglages runtime IA |
| `/admin/logs` | super_admin | Logs operationnels (accordions + pagination) |
| `/admin/security` | super_admin | IP & security logs |
| `/admin/system-tools` | super_admin | Outils d'operation interne |

## 6. Cartographie des routes API (detaillee)

## 6.1 Chat / IA

| Route | Methodes | Auth | Description |
|---|---|---|---|
| `/api/chat/access` | `GET` | user | Retourne droits IA, credits, modele(s) autorises, trial state, cap journaliere |
| `/api/chat` | `POST` | user (Bearer) | Envoi message (JSON ou multipart), streaming reponse IA, debit credit, memory context |
| `/api/chat/edit` | `POST` | user (Bearer) | Edition/regeneration message (`conversation_id`, `message_id`, `content`) |
| `/api/transcribe` | `POST` | user | Transcription audio OpenAI (plan payant requis), debit credit |

## 6.2 Billing / Stripe / Credits

| Route | Methodes | Auth | Description |
|---|---|---|---|
| `/api/stripe/checkout` | `POST` | user | Cree checkout session abonnement (`plan_id`) |
| `/api/credits/checkout` | `POST` | user | Cree checkout session achat pack credits (`pack_id`) |
| `/api/stripe/portal` | `POST` | user | Ouvre Stripe Billing Portal |
| `/api/stripe/subscription` | `GET` | user | Etat subscription Stripe |
| `/api/stripe/subscription` | `POST` | user | Cancel at period end |
| `/api/stripe/subscription` | `PATCH` | user | Resume renewal |
| `/api/stripe/webhook` | `POST` | Stripe signature | Traite events Stripe (`checkout.session.completed`, `invoice.paid`, `customer.subscription.updated/deleted`), idempotence + logs + recu email |
| `/api/billing/invoices` | `GET` | user | Liste factures utilisateur |
| `/api/billing/credit-ledger` | `GET` | user | Liste entrees ledger credits (`limit`) |

## 6.3 Memory

| Route | Methodes | Auth | Description |
|---|---|---|---|
| `/api/memory/items` | `GET` | user | Lit profil memoire compile |
| `/api/memory/items` | `DELETE` | user | Efface memoire globale + reset profil |
| `/api/memory/rebuild` | `POST` | user | Rebuild profil memoire |
| `/api/memory/items/[id]` | `PATCH` | user | Edite un item memoire |
| `/api/memory/items/[id]` | `DELETE` | user | Supprime un item memoire |
| `/api/memory/items/[id]/accept` | `POST` | user | Passe item a `accepted` |
| `/api/memory/items/[id]/reject` | `POST` | user | Passe item a `rejected` |

## 6.4 Compte & securite utilisateur

| Route | Methodes | Auth | Description |
|---|---|---|---|
| `/api/account/delete` | `POST` | user | Suppression compte (confirmation `DELETE`), annulation Stripe, archivage legal + purge |
| `/api/security/events` | `POST` | public/user | Ingestion events securite (`login_success`, `login_failed`, `password_reset`, etc.) |

## 6.5 Admin - session & role

| Route | Methodes | Auth | Description |
|---|---|---|---|
| `/api/admin/session` | `POST` | admin (Bearer user token) | Cree session admin cookie + log login |
| `/api/admin/session` | `GET` | admin (cookie session) | Verifie session admin |
| `/api/admin/session` | `DELETE` | admin (cookie session) | Logout admin + clear cookie + audit |
| `/api/admin/role` | `GET` | user | Retourne role admin de l'utilisateur courant |

## 6.6 Admin - analytics & operations

| Route | Methodes | Auth | Description |
|---|---|---|---|
| `/api/admin/dashboard` | `GET` | admin session | Widgets MRR/revenue/subscribers + series |
| `/api/admin/revenue` | `GET` | admin session | Revenus + breakdown plans |
| `/api/admin/monitoring` | `GET` | admin session | Metrics IA/couts/erreurs |
| `/api/admin/users` | `GET` | admin session | Liste users (search/plan/status/page/per_page) |
| `/api/admin/users/[id]` | `GET` | admin session | Detail user + timeline + ledger + totaux |
| `/api/admin/users/[id]/actions` | `POST` | admin/super_admin | Actions administratives par utilisateur |
| `/api/admin/ledger` | `GET` | admin session | Ledger global filtre (`user_id`, `type`, `from`, `to`, `limit`) |
| `/api/admin/logs` | `GET` | super_admin | Logs sections + counts + pagination |
| `/api/admin/security` | `GET` | super_admin | Security events filtre (`user_id`, `ip`, `event_type`, dates) |
| `/api/admin/system-settings` | `GET` | admin session | Lit toggles globaux |
| `/api/admin/system-settings` | `PUT` | super_admin | MAJ toggles globaux + audit |
| `/api/admin/system-tools` | `POST` | super_admin | Outils: simulations, reprocess webhook, reconciliation |
| `/api/admin/ai-settings` | `GET` | super_admin | Lit config runtime IA |
| `/api/admin/ai-settings` | `PUT` | super_admin | MAJ config runtime IA + audit |

## 7. Securite et conformite

- RLS activee sur tables sensibles.
- Politiques owner-only sur donnees utilisateur.
- Tables critiques service-role only.
- Admin actions journalisees avec IP et user-agent.
- Journaux immuables:
  - `credit_ledger` (trigger anti update/delete)
  - `admin_action_logs` (trigger anti update/delete)
  - `security_events` (trigger anti update/delete)
- Kill switches globaux (`system_settings`) appliques sur routes IA et Stripe webhook.
- Session hardening admin:
  - cookie HTTP-only signee
  - TTL courte (15 min)
  - secret `ADMIN_SESSION_SECRET` requis (>=32 chars)
- Session invalidation user:
  - `session_version` (profiles + app_metadata)
  - purge refresh tokens / sessions via RPC `invalidate_user_auth_sessions`.

## 8. Schema donnees et migrations SQL

Ordre de migrations detectees (fichiers `supabase/sql`):

| Fichier | Objet principal |
|---|---|
| `2026-02-15-chat-media.sql` | Types media message + bucket storage `chat-images` |
| `2026-02-18-chat-memory.sql` | Summaries conversation + memory profile global |
| `2026-02-18-memory-modules.sql` | Memory items modulaires + custom instructions |
| `2026-02-19-memory-high-signal-cleanup.sql` | Nettoyage/transitions memoire |
| `2026-02-19-security-hardening-owner-rls.sql` | Hardening RLS owner/service/catalgues |
| `2026-02-19-security-hardening-subscriptions.sql` | Hardening subscriptions + webhook events table |
| `2026-02-19-shared-rate-limit.sql` | Rate limiting partage via table + RPC |
| `2026-02-20-account-erasure-legal-archive.sql` | Archivage legal puis purge compte |
| `2026-02-20-conversation-archiving.sql` | Colonnes archivage conversations |
| `2026-02-20-credit-packs.sql` | Packs credits + achats + FIFO consume |
| `2026-02-20-credit-packs-ambiguous-fix.sql` | Correctif RPC ambiguite colonnes |
| `2026-02-20-deleted-messages-retention.sql` | Archive des messages supprimes (trigger) |
| `2026-02-20-trial-credits-fix.sql` | Default trial a 10 credits + recalcul |
| `2026-02-21-admin-control-plane.sql` | Roles admin, admin state, metrics, logs system |
| `2026-02-21-credit-ledger-audit.sql` | Ledger immuable auditable + RPC audites |
| `2026-02-21-ai-runtime-settings.sql` | Runtime IA configurable (modeles/prompts/params) |
| `2026-02-21-admin-security-ops-hardening.sql` | Audit immuable, security events, kill switch, credit lock, plan override, timeline |

## 9. Variables d'environnement importantes

Variables critiques utilisees dans le code:

- Supabase:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY`
- OpenAI:
  - `OPENAI_API_KEY`
  - `OPENAI_TRANSCRIBE_MODEL` (optionnel)
- Stripe:
  - `STRIPE_SECRET_KEY`
  - `STRIPE_WEBHOOK_SECRET`
- URLs:
  - `NEXT_PUBLIC_APP_URL`
  - `APP_URL` (optionnel)
  - `CHECKOUT_ALLOWED_ORIGINS` (recommande en prod)
- Emails (billing):
  - `RESEND_API_KEY`
  - `BILLING_FROM_EMAIL`
  - `BILLING_LOGO_URL` (optionnel)
- Admin:
  - `ADMIN_SESSION_SECRET` (obligatoire pour admin session)
- Feature flags:
  - `CREDIT_PACK_ALLOW_GPT4O` (optionnel)
  - `NEXT_PUBLIC_CHAT_IMAGE_BUCKET` (optionnel)

## 10. Flux metier cles

## 10.1 Achat abonnement

1. User lance `/api/stripe/checkout`.
2. Stripe checkout.
3. Webhook `checkout.session.completed` puis `invoice.paid`.
4. Sync `user_subscriptions`, allocation credits mensuels, ledger audit.
5. Email recapitulatif abonnement.

## 10.2 Achat pack credits

1. User lance `/api/credits/checkout`.
2. Paiement Stripe.
3. Webhook `checkout.session.completed` (mode payment).
4. `grant_credit_pack_purchase_audited`, mise a jour credits dispo.
5. Email recapitulatif achat credits.

## 10.3 Deletion compte

1. User confirme `DELETE`.
2. Annulation abonnements Stripe actifs.
3. RPC `archive_and_purge_user_data`.
4. Suppression `auth.users`.
5. Log system event `account_deleted`.

## 11. Suite E2E critique integree

Infrastructure ajoutee:

- `playwright.config.ts`
- Scripts npm:
  - `npm run test:e2e`
  - `npm run test:e2e:headed`
  - `npm run test:e2e:ui`
  - `npm run test:e2e:install`
- Helpers:
  - `tests/e2e/helpers/env.ts`
  - `tests/e2e/helpers/supabase.ts`
- Documentation:
  - `tests/e2e/README.md`
  - `.env.e2e.example`

Scenarios couverts:

- `tests/e2e/auth-signup-login.spec.ts`
  - signup
  - login + redirection `/chat`
- `tests/e2e/billing-webhook.spec.ts`
  - endpoint checkout abonnement
  - endpoint checkout credits
  - webhook Stripe signe + replay idempotent
- `tests/e2e/credits-and-account.spec.ts`
  - decrement credits audite + validation ledger
  - suppression compte + archive legale
- `tests/e2e/admin-actions.spec.ts`
  - session super_admin
  - actions admin critiques utilisateur
  - toggles system settings + audit logs

---

Document genere automatiquement a partir de la codebase courante (routes `app/**`, API `app/api/**`, migrations `supabase/sql/**`).
