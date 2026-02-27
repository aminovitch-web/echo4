export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({
    commitSha: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
    branch: process.env.VERCEL_GIT_COMMIT_REF ?? null,
    deploymentId: process.env.VERCEL_DEPLOYMENT_ID ?? null,
    environment: process.env.VERCEL_ENV ?? null,
    projectProductionUrl: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? null,
    timestamp: new Date().toISOString(),
  });
}
