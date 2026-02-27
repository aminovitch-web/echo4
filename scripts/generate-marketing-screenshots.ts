import { spawn, type ChildProcess } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OUTPUT_DIR = path.join(process.cwd(), "public", "marketing");

const SHOTS: Array<{ view: string; file: string }> = [
  { view: "quiz", file: "ekoarena-quiz.png" },
  { view: "flag", file: "ekoarena-flag.png" },
  { view: "leaderboard", file: "ekoarena-leaderboard.png" },
  { view: "review", file: "ekoarena-review.png" },
];

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

const startServer = (): ChildProcess => {
  const child = spawn(
    `${npmCommand} run dev -- --hostname 127.0.0.1 --port ${PORT}`,
    {
      cwd: process.cwd(),
      stdio: "inherit",
      shell: true,
    }
  );

  return child;
};

const waitForServer = async () => {
  const timeoutMs = 90_000;
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(`${BASE_URL}/ekoarena?demo=true&view=quiz`);
      if (response.ok) {
        return;
      }
    } catch {
      // server not ready yet
    }
    await sleep(1_000);
  }

  throw new Error("Local server did not start in time.");
};

const optimizePng = async (filePath: string) => {
  const buffer = await sharp(filePath)
    .png({
      compressionLevel: 9,
      effort: 10,
      palette: true,
      quality: 95,
    })
    .toBuffer();

  await sharp(buffer).toFile(filePath);
};

const stopServer = async (child: ChildProcess | null) => {
  if (!child || child.killed || child.exitCode !== null) {
    return;
  }

  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore",
      detached: true,
    });
    await sleep(1_000);
    return;
  }

  child.kill("SIGTERM");
  await sleep(1_000);
};

const generateScreenshots = async () => {
  await mkdir(OUTPUT_DIR, { recursive: true });

  const server = startServer();

  try {
    await waitForServer();

    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    for (const shot of SHOTS) {
      const url = `${BASE_URL}/ekoarena?demo=true&view=${shot.view}`;
      await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
      await page.waitForTimeout(1_400);
      await page.waitForSelector("text=EkoArena Demo", { timeout: 20_000 });

      const outputPath = path.join(OUTPUT_DIR, shot.file);
      await page.screenshot({
        path: outputPath,
        fullPage: false,
        animations: "disabled",
      });
      await optimizePng(outputPath);
      process.stdout.write(`Generated ${shot.file}\n`);
    }

    await context.close();
    await browser.close();
  } finally {
    await stopServer(server);
  }
};

generateScreenshots().catch(async (error) => {
  console.error(error);
  process.exitCode = 1;
});
