# Production Anti-Drift Process

This process prevents production from running code that is different from `main`.

## 1. Deployment policy

1. Only deploy production from `main`.
2. Do not run manual `vercel --prod` from feature branches.
3. Use pull requests for all code changes.

## 2. Enforce quality gates

The repository now includes:

- `/.github/workflows/ci.yml`
  - Runs on pull requests and pushes to `main`
  - Executes `npm ci`, `npm run lint`, `npm run build`

- `/.github/workflows/deploy-production.yml`
  - Runs when a pull request to `main` is merged
  - Can also run manually with `workflow_dispatch`
  - Builds with Vercel CLI
  - Deploys to production
  - Verifies that live production commit equals pushed `main` commit

## 3. Required GitHub secrets

Set these secrets in repository settings:

1. `VERCEL_TOKEN`
2. `VERCEL_ORG_ID`
3. `VERCEL_PROJECT_ID`
4. `PRODUCTION_URL` (optional, defaults to `https://echo4.vercel.app` if empty in local scripts)

## 4. Build fingerprint endpoint

The app exposes:

- `GET /api/build-info`

It returns:

- `commitSha`
- `branch`
- `deploymentId`
- `environment`
- `projectProductionUrl`
- `timestamp`

Used for automated and manual production verification.

## 5. Local safe release command

You can run:

```bash
npm run deploy:prod:safe
```

This command:

1. Builds locally
2. Deploys production
3. Verifies live production commit with `/api/build-info`

## 6. Manual verification checklist

After each production deploy:

1. Confirm latest commit on `main`
2. Open `https://echo4.vercel.app/api/build-info`
3. Check `commitSha` equals `git rev-parse HEAD` from `main`
4. Hard refresh browser (`Ctrl+F5`)

## 7. Recommended repository protections

Enable these GitHub branch rules for `main`:

1. Require pull request before merge
2. Require status checks to pass:
   - `CI / validate`
3. Restrict direct pushes to `main`

This removes the most common source of production drift.

## 8. GitHub plan limitation on private repositories

If GitHub returns:

- `Upgrade to GitHub Pro or make this repository public to enable this feature`

Then branch protection cannot be enabled on the current private plan.

In that case, this repository still protects production drift by:

1. Deploying production only on merged pull requests
2. Requiring CI checks in pull requests
3. Verifying live commit fingerprint after deployment
