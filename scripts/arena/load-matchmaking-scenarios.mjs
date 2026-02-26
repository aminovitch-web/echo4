#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createClient } from "@supabase/supabase-js";

const ROOT_DIR = process.cwd();
const ENV_FILE = path.join(ROOT_DIR, ".env.local");
const ROOM_ACTIVE_STATUSES = ["waiting", "matched", "active", "revealing"];
const DEFAULT_SCENARIOS = [
  { name: "quiz_100_burst", users: 100, mode: "quiz", concurrency: 100, jitterMs: 60 },
  { name: "flag_200_burst", users: 200, mode: "flag", concurrency: 200, jitterMs: 80 },
  { name: "mixed_500_burst", users: 500, mode: "mixed", concurrency: 500, jitterMs: 120 },
];

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) continue;
    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function percentile(sortedValues, p) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.floor((p / 100) * sortedValues.length)));
  return sortedValues[idx] ?? 0;
}

function summarizeLatencies(values) {
  if (values.length === 0) {
    return { avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, value) => acc + value, 0);
  return {
    avg: sum / sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

function parseClaimedRoomId(value) {
  if (typeof value === "string" && value.length > 0) return value;
  if (Array.isArray(value)) {
    const first = value[0];
    if (typeof first === "string" && first.length > 0) return first;
    if (first && typeof first === "object") {
      const named = first.arena_claim_waiting_room_atomic;
      if (typeof named === "string" && named.length > 0) return named;
    }
    return null;
  }
  if (value && typeof value === "object") {
    const named = value.arena_claim_waiting_room_atomic;
    if (typeof named === "string" && named.length > 0) return named;
  }
  return null;
}

function isMissingClaimFunctionError(error) {
  const message = String(error?.message ?? "").toLowerCase();
  const code = String(error?.code ?? "");
  return (
    code === "PGRST202" ||
    message.includes("could not find the function") ||
    message.includes("arena_claim_waiting_room_atomic")
  );
}

async function runWithConcurrency(items, concurrency, task) {
  const results = new Array(items.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) {
        return;
      }
      results[index] = await task(items[index], index);
    }
  });

  await Promise.all(workers);
  return results;
}

async function listAllUserIds(adminClient) {
  const userIds = [];
  let page = 1;
  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 200 });
    if (error) {
      throw new Error(`listUsers failed on page ${page}: ${error.message}`);
    }
    const users = data?.users ?? [];
    for (const user of users) {
      if (typeof user?.id === "string" && user.id.length > 0) {
        userIds.push(user.id);
      }
    }
    if (users.length < 200) break;
    page += 1;
  }
  return userIds;
}

async function createLoadTestUsers(adminClient, count, runTag) {
  const usersToCreate = Array.from({ length: count }, (_, index) => index);
  const createdUserIds = [];
  await runWithConcurrency(usersToCreate, 10, async (index) => {
    const email = `arena-load-${runTag}-${index}@echo4.local`;
    const password = `Echo4!${runTag}${index}X`;
    const { data, error } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { arena_load_test: true, run_tag: runTag },
    });
    if (error) {
      throw new Error(`createUser failed for ${email}: ${error.message}`);
    }
    if (!data?.user?.id) {
      throw new Error(`createUser returned no user id for ${email}`);
    }
    createdUserIds.push(data.user.id);
  });
  return createdUserIds;
}

async function cleanupActiveRoomsForUsers(adminClient, userIds) {
  const chunkSize = 100;
  const nowIso = new Date().toISOString();
  for (let i = 0; i < userIds.length; i += chunkSize) {
    const chunk = userIds.slice(i, i + chunkSize);
    if (chunk.length === 0) continue;

    const payload = {
      status: "abandoned",
      finished_at: nowIso,
      round_started_at: null,
      metadata: {
        lifecycle_event: "loadtest_cleanup",
      },
    };

    const [oneRes, twoRes] = await Promise.all([
      adminClient
        .from("arena_multiplayer_rooms")
        .update(payload)
        .in("status", ROOM_ACTIVE_STATUSES)
        .in("player_one_id", chunk),
      adminClient
        .from("arena_multiplayer_rooms")
        .update(payload)
        .in("status", ROOM_ACTIVE_STATUSES)
        .in("player_two_id", chunk),
    ]);

    if (oneRes.error) {
      throw new Error(`cleanup player_one failed: ${oneRes.error.message}`);
    }
    if (twoRes.error) {
      throw new Error(`cleanup player_two failed: ${twoRes.error.message}`);
    }
  }
}

async function attemptClaimViaRpc(adminClient, { userId, mode, answerInputMode }) {
  const { data, error } = await adminClient.rpc("arena_claim_waiting_room_atomic", {
    p_user_id: userId,
    p_game_mode: mode,
    p_answer_input_mode: answerInputMode,
  });
  if (error) {
    if (isMissingClaimFunctionError(error)) {
      return { roomId: null, missingFunction: true };
    }
    throw new Error(`arena_claim_waiting_room_atomic failed: ${error.message}`);
  }
  return { roomId: parseClaimedRoomId(data), missingFunction: false };
}

async function fallbackClaim(adminClient, { userId, mode, answerInputMode }) {
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .select("id, metadata")
    .eq("status", "waiting")
    .eq("game_mode", mode)
    .is("player_two_id", null)
    .neq("player_one_id", userId)
    .order("created_at", { ascending: true })
    .limit(25);
  if (error) {
    throw new Error(`fallback waiting select failed: ${error.message}`);
  }

  for (const row of data ?? []) {
    const roomId = row.id;
    const roomMode = String(row?.metadata?.answer_input_mode ?? "mcq");
    if (mode === "flag" && roomMode !== answerInputMode) {
      continue;
    }
    const nowIso = new Date().toISOString();
    const { data: updated, error: updateError } = await adminClient
      .from("arena_multiplayer_rooms")
      .update({
        player_two_id: userId,
        status: "matched",
        started_at: nowIso,
        round_started_at: null,
        player_one_answered: false,
        player_two_answered: false,
        reveal_payload: null,
      })
      .eq("id", roomId)
      .eq("status", "waiting")
      .is("player_two_id", null)
      .select("id")
      .maybeSingle();
    if (updateError) {
      continue;
    }
    if (updated?.id) {
      return updated.id;
    }
  }
  return null;
}

async function createWaitingRoom(adminClient, payload) {
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .insert(payload)
    .select("id")
    .single();
  if (error) {
    throw new Error(`create waiting room failed: ${error.message}`);
  }
  return data.id;
}

function pickModeForScenario(scenarioMode, index) {
  if (scenarioMode === "mixed") {
    return index % 2 === 0 ? "quiz" : "flag";
  }
  return scenarioMode;
}

async function runScenario(adminClient, { scenario, users, runTag }) {
  const scenarioId = `${runTag}_${scenario.name}_${Date.now()}`;
  const answerInputMode = "mcq";

  await cleanupActiveRoomsForUsers(adminClient, users.map((item) => item.userId));

  let fallbackModeUsed = false;

  const results = await runWithConcurrency(users, scenario.concurrency, async (user, index) => {
    const mode = pickModeForScenario(scenario.mode, index);
    const start = performance.now();
    if (scenario.jitterMs > 0) {
      await sleep(Math.floor(Math.random() * scenario.jitterMs));
    }
    try {
      let claimResult = await attemptClaimViaRpc(adminClient, {
        userId: user.userId,
        mode,
        answerInputMode,
      });
      let roomId = claimResult.roomId;
      if (claimResult.missingFunction) {
        fallbackModeUsed = true;
        roomId = await fallbackClaim(adminClient, {
          userId: user.userId,
          mode,
          answerInputMode,
        });
      }

      if (roomId) {
        const elapsed = performance.now() - start;
        return {
          ok: true,
          action: "claimed",
          mode,
          latencyMs: elapsed,
          roomId,
          userId: user.userId,
        };
      }

      const nowIso = new Date().toISOString();
      const createdRoomId = await createWaitingRoom(adminClient, {
        game_mode: mode,
        topic: `loadtest:${scenario.name}:${mode}`,
        difficulty: 5,
        total_questions: 10,
        timer_seconds: 30,
        status: "waiting",
        player_one_id: user.userId,
        player_one_pseudo: user.pseudo,
        metadata: {
          test_run_id: scenarioId,
          room_capacity: 2,
          answer_input_mode: answerInputMode,
          lifecycle_event: "loadtest_waiting_created",
          presence: {
            player_one_seen_at: nowIso,
            player_two_seen_at: null,
            heartbeat_every_ms: 5000,
          },
        },
      });
      const elapsed = performance.now() - start;
      return {
        ok: true,
        action: "created",
        mode,
        latencyMs: elapsed,
        roomId: createdRoomId,
        userId: user.userId,
      };
    } catch (error) {
      const elapsed = performance.now() - start;
      return {
        ok: false,
        action: "error",
        mode,
        latencyMs: elapsed,
        userId: user.userId,
        error: String(error?.message ?? error),
      };
    }
  });

  const success = results.filter((item) => item.ok);
  const errors = results.filter((item) => !item.ok);
  const created = success.filter((item) => item.action === "created").length;
  const claimed = success.filter((item) => item.action === "claimed").length;
  const latencies = results.map((item) => item.latencyMs);
  const latencyStats = summarizeLatencies(latencies);

  const roomIds = [...new Set(success.map((item) => item.roomId).filter(Boolean))];
  const { data: rooms, error: roomsError } = await adminClient
    .from("arena_multiplayer_rooms")
    .select("id, status, player_one_id, player_two_id, metadata")
    .in("id", roomIds);
  if (roomsError) {
    throw new Error(`rooms fetch failed: ${roomsError.message}`);
  }

  const statusCounts = {};
  let pairedRooms = 0;
  for (const room of rooms ?? []) {
    const status = room.status ?? "unknown";
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;
    if (room.player_two_id) {
      pairedRooms += 1;
    }
  }

  const summary = {
    name: scenario.name,
    users: users.length,
    mode: scenario.mode,
    concurrency: scenario.concurrency,
    fallbackModeUsed,
    success: success.length,
    errors: errors.length,
    createdRooms: created,
    claimedRooms: claimed,
    uniqueRooms: roomIds.length,
    pairedRooms,
    waitingRooms: (statusCounts.waiting ?? 0),
    matchedRooms: (statusCounts.matched ?? 0),
    activeRooms: (statusCounts.active ?? 0),
    revealingRooms: (statusCounts.revealing ?? 0),
    finishedRooms: (statusCounts.finished ?? 0),
    abandonedRooms: (statusCounts.abandoned ?? 0),
    latencyMs: latencyStats,
    errorSamples: errors.slice(0, 5).map((item) => item.error),
  };

  await adminClient.from("arena_multiplayer_rooms").delete().in("id", roomIds);

  return summary;
}

async function main() {
  loadEnvFile(ENV_FILE);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  }

  const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const runTag = Date.now().toString(36);
  const targetUsers = Math.max(...DEFAULT_SCENARIOS.map((item) => item.users));

  const existingUserIds = await listAllUserIds(adminClient);
  let createdUserIds = [];
  if (existingUserIds.length < targetUsers) {
    const missing = targetUsers - existingUserIds.length;
    console.log(`[load-test] creating ${missing} temporary users...`);
    createdUserIds = await createLoadTestUsers(adminClient, missing, runTag);
  }

  const allUserIds = [...existingUserIds, ...createdUserIds].slice(0, targetUsers);
  const users = allUserIds.map((userId, index) => ({
    userId,
    pseudo: `ltu${String(index + 1).padStart(4, "0")}`,
  }));

  const scenarioSummaries = [];
  const startedAt = performance.now();

  for (const scenario of DEFAULT_SCENARIOS) {
    const scenarioUsers = users.slice(0, scenario.users);
    console.log(
      `[load-test] scenario=${scenario.name} users=${scenario.users} concurrency=${scenario.concurrency}`
    );
    const summary = await runScenario(adminClient, {
      scenario,
      users: scenarioUsers,
      runTag,
    });
    scenarioSummaries.push(summary);
  }

  const totalDurationMs = performance.now() - startedAt;
  const report = {
    generatedAt: new Date().toISOString(),
    durationMs: totalDurationMs,
    scenarios: scenarioSummaries,
  };

  const reportPath = path.join(ROOT_DIR, "docs", "arena-matchmaking-load-test-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  console.log("[load-test] complete");
  console.log(JSON.stringify(report, null, 2));
  console.log(`[load-test] report saved: ${reportPath}`);

  if (createdUserIds.length > 0) {
    console.log(`[load-test] cleaning up ${createdUserIds.length} temporary users...`);
    await runWithConcurrency(createdUserIds, 10, async (userId) => {
      const { error } = await adminClient.auth.admin.deleteUser(userId);
      if (error) {
        console.warn(`[load-test] deleteUser failed for ${userId}: ${error.message}`);
      }
    });
  }
}

main().catch((error) => {
  console.error("[load-test] ERROR:", error.message ?? error);
  process.exit(1);
});

