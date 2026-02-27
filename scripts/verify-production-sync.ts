import process from "node:process";
import { execSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

type BuildInfoResponse = {
  commitSha: string | null;
  branch: string | null;
  deploymentId: string | null;
  environment: string | null;
  projectProductionUrl: string | null;
  timestamp: string;
};

const getExpectedCommit = (): string => {
  const fromCli = process.argv[2]?.trim();
  if (fromCli) {
    return fromCli;
  }
  return execSync("git rev-parse HEAD").toString().trim();
};

const normalizeBaseUrl = (raw: string): string => raw.replace(/\/+$/, "");
const shortSha = (sha: string): string => sha.slice(0, 7);

const fetchBuildInfo = async (baseUrl: string): Promise<BuildInfoResponse> => {
  const response = await fetch(`${baseUrl}/api/build-info`, {
    cache: "no-store",
    headers: {
      "cache-control": "no-cache",
      pragma: "no-cache",
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from /api/build-info`);
  }

  const payload = (await response.json()) as BuildInfoResponse;
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid JSON payload from /api/build-info");
  }

  return payload;
};

const main = async () => {
  const expectedCommit = getExpectedCommit();
  const productionUrl = normalizeBaseUrl(
    process.env.PRODUCTION_URL?.trim() || "https://echo4.vercel.app"
  );

  const maxAttempts = Number(process.env.PROD_SYNC_MAX_ATTEMPTS || 12);
  const retryDelayMs = Number(process.env.PROD_SYNC_RETRY_MS || 5000);

  process.stdout.write(
    `Verifying production sync for ${productionUrl} expecting commit ${expectedCommit}\n`
  );

  let lastSeenCommit: string | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const payload = await fetchBuildInfo(productionUrl);
      lastSeenCommit = payload.commitSha;

      if (!payload.commitSha) {
        throw new Error("Production /api/build-info returned no commitSha");
      }

      const sameCommit =
        payload.commitSha === expectedCommit ||
        shortSha(payload.commitSha) === shortSha(expectedCommit);

      if (sameCommit) {
        process.stdout.write(
          `Production is synced on attempt ${attempt}. deploymentId=${payload.deploymentId ?? "n/a"}\n`
        );
        return;
      }

      process.stdout.write(
        `Attempt ${attempt}/${maxAttempts}: live commit is ${payload.commitSha}, waiting for ${expectedCommit}\n`
      );
    } catch (error) {
      process.stdout.write(
        `Attempt ${attempt}/${maxAttempts} failed: ${(error as Error).message}\n`
      );
    }

    if (attempt < maxAttempts) {
      await sleep(retryDelayMs);
    }
  }

  throw new Error(
    `Production sync failed: expected ${expectedCommit}, last seen ${lastSeenCommit ?? "unknown"}`
  );
};

main().catch((error) => {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exit(1);
});
