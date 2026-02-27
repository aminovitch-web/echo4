# Plan De Lancement V1 - EkoAI

## 1. Etat Actuel (audit rapide)

### Checks executes localement
- `npx tsc --noEmit`: OK
- `npm run lint`: OK
- `npm run build`: OK
- `npx playwright test tests/e2e/authorization-coverage.spec.ts`: 2/2 OK
- Suite E2E totale detectee: 52 scenarios (`npx playwright test --list`)

### Lecture realiste
- Le produit est **avancé fonctionnellement** (chat, billing, admin, sécurité, arena).
- La base est **techniquement deployable**.
- Il reste des points de **hardening pre-lancement public** (stabilite multiplayer, observabilite, run E2E complet en conditions prod-like, process incident/rollback).

## 2. Pourcentage Recommande

### Completion produit (fonctionnalités)
- **~88%**

### Readiness lancement public (production-grade)
- **~72%**

### Verdict
- **Oui, lancement possible maintenant en beta privee.**
- **Pour un lancement public large:** finir la checklist section 4 avant.

## 3. Peut-on lancer maintenant ?

Oui, si objectif:
- beta utilisateurs limitee
- feedback reel
- correction rapide

Non recommande pour:
- grosse acquisition trafic immediate
- promesse forte de SLA/support enterprise

## 4. Gap critique avant lancement public

1. Stabiliser Arena Multiplayer en charge reelle (2 navigateurs, latence, reconnection).
2. Executer la suite E2E complete sur environnement de preprod avec variables definitives.
3. Mettre observabilite complete:
   - erreurs runtime
   - tracing API
   - alerting uptime
4. Finaliser runbook incident:
   - rollback deploy
   - rotation secrets
   - gestion webhook en echec
5. Verifier migration DB de zero sur projet Supabase vierge.

## 5. Hebergement recommande

## Choix principal
- **Frontend/API Next.js: Vercel**
- **DB/Auth/Storage/Realtime: Supabase**
- **Paiement: Stripe**
- **Email: Resend**

Pourquoi:
- Le couple Next.js + Vercel est le plus simple pour ce stack.
- Supabase couvre déjà auth/DB/realtime et est intégré dans le projet.

## Nom de domaine
- Achat domaine possible chez Vercel, mais je recommande souvent:
  - **domaine chez Cloudflare Registrar**
  - **app hebergee sur Vercel**

Raison:
- meilleur controle DNS
- sécurité edge et operations DNS solides

## 6. Variables d'environnement production

A configurer dans Vercel (Project Settings > Environment Variables):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_APP_URL`
- `APP_URL`
- `NEXT_PUBLIC_CHAT_IMAGE_BUCKET`
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
- `OPENAI_API_KEY`
- `OPENAI_TRANSCRIBE_MODEL` (optionnel)
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `CHECKOUT_ALLOWED_ORIGINS`
- `RESEND_API_KEY`
- `BILLING_FROM_EMAIL`
- `BILLING_LOGO_URL` (optionnel)
- `ADMIN_SESSION_SECRET` (>= 32 chars, obligatoire)
- `CREDIT_PACK_ALLOW_GPT4O` (optionnel)

Ne jamais exposer en public:
- `SUPABASE_SERVICE_ROLE_KEY`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `OPENAI_API_KEY`
- `ADMIN_SESSION_SECRET`

## 7. Etapes de mise en ligne (ordre exact)

1. **Geler le code**
   - commit propre
   - branch release (`release/v1-beta`)

2. **Creer un nouveau projet Supabase production**
   - recuperer URL + keys
   - config Auth providers + redirect URLs

3. **Executer les migrations SQL dans l'ordre**
   - dossier: `supabase/sql`
   - ordre chronologique par nom de fichier
   - verifier tables/rls/functions/policies

4. **Configurer Stripe production/sandbox final**
   - products/prices alignes avec plans de l'app
   - webhook endpoint: `https://<domaine>/api/stripe/webhook`
   - copier le `STRIPE_WEBHOOK_SECRET`

5. **Configurer Resend**
   - domaine d’envoi valide
   - `BILLING_FROM_EMAIL` coherent SPF/DKIM

6. **Configurer Captcha (Turnstile)**
   - domaine prod + preview
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
   - secret captcha cote Supabase/Auth

7. **Creer projet Vercel et connecter GitHub**
   - framework detecte Next.js
   - renseigner toutes les env vars
   - deploy production

8. **Brancher domaine**
   - DNS vers Vercel
   - HTTPS actif

9. **Smoke test post-deploy (manuel + script)**
   - signup/login/reset password
   - checkout subscription + credit pack
   - webhook Stripe reçu
   - chat + image upload + transcription (si active)
   - admin access + logs + security page
   - arena solo + multiplayer

10. **Lancer beta privee**
    - 20-50 users cibles
    - monitoring + bugfix rapide

## 8. Monitoring et analytics a ajouter (recommande)

Minimum Day-1:
- **Sentry** (front + API routes)
- **Vercel Analytics / Speed Insights**
- **Uptime check** (Better Stack / UptimeRobot) sur endpoints critiques

Produit & usage:
- **PostHog** (events produit, funnels)

Business:
- dashboard Stripe + events webhook monitor

## 9. Definition de "Go Public"

Conditions minimales:
- 0 erreur bloquante sur parcours paiement/chat/admin
- E2E critique green sur preprod
- logs d’erreur monitorés (Sentry) + alerting actif
- backup/restore DB valide
- runbook incident prêt

Quand ces points sont verts, tu peux ouvrir le lancement public avec risque controle.

