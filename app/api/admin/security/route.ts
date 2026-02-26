import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type SecurityEventDbRow = {
  id: string;
  user_id: string | null;
  event_type: string | null;
  ip_address: string | null;
  user_agent: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
};

const parsePositiveInt = (value: string | null, fallback: number, max: number) => {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(parsed, max);
};

const parseBoolean = (value: string | null, fallback: boolean) => {
  if (!value) {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }

  return fallback;
};

const isE2EAuthUser = (user: {
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
  raw_user_meta_data?: Record<string, unknown> | null;
}) => {
  const email = (user.email ?? "").toLowerCase();
  if (email.startsWith("e2e-")) {
    return true;
  }

  const metadata = user.user_metadata ?? user.raw_user_meta_data ?? null;
  if (!metadata || typeof metadata !== "object") {
    return false;
  }

  const e2eFlag = (metadata as Record<string, unknown>).e2e;
  if (e2eFlag === true) {
    return true;
  }
  if (typeof e2eFlag === "string" && e2eFlag.trim().toLowerCase() === "true") {
    return true;
  }

  return false;
};

const listE2EUserIds = async (adminClient: ReturnType<typeof getSupabaseAdminClient>) => {
  const ids: string[] = [];
  const perPage = 200;
  let page = 1;

  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      throw error;
    }

    const batch = data?.users ?? [];
    for (const user of batch) {
      if (!user?.id) {
        continue;
      }
      if (isE2EAuthUser(user)) {
        ids.push(user.id);
      }
    }

    if (batch.length < perPage) {
      break;
    }

    if (typeof data?.total === "number" && page * perPage >= data.total) {
      break;
    }

    page += 1;
  }

  return ids;
};

const normalizeString = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

const isSecurityEventE2E = (row: SecurityEventDbRow, e2eUserIds: Set<string>) => {
  const userAgent = normalizeString(row.user_agent);
  if (userAgent.includes("playwright")) {
    return true;
  }

  if (row.user_id && e2eUserIds.has(row.user_id)) {
    return true;
  }

  const metadata =
    row.metadata && typeof row.metadata === "object"
      ? (row.metadata as Record<string, unknown>)
      : null;
  if (!metadata) {
    return false;
  }

  const scenario = normalizeString(metadata.scenario);
  if (scenario.startsWith("e2e")) {
    return true;
  }

  const source = normalizeString(metadata.source);
  if (source === "e2e") {
    return true;
  }

  return false;
};

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request, {
      requireSuperAdmin: true,
    });
    if (!guard.ok) {
      return guard.response;
    }

    const url = new URL(request.url);
    const userId = url.searchParams.get("user_id");
    const ip = url.searchParams.get("ip");
    const eventType = url.searchParams.get("event_type");
    const dateFrom = url.searchParams.get("date_from");
    const dateTo = url.searchParams.get("date_to");
    const page = parsePositiveInt(url.searchParams.get("page"), 1, 10_000);
    const perPage = parsePositiveInt(url.searchParams.get("per_page"), 50, 200);
    const includeE2E = parseBoolean(url.searchParams.get("include_e2e"), true);
    const offset = (page - 1) * perPage;

    const adminClient = getSupabaseAdminClient();
    const buildQuery = (from: number, to: number) => {
      let query = adminClient
        .from("security_events")
        .select("id, user_id, event_type, ip_address, user_agent, metadata, created_at")
        .order("created_at", { ascending: false })
        .range(from, to);

      if (userId && userId.trim().length > 0) {
        query = query.eq("user_id", userId.trim());
      }
      if (ip && ip.trim().length > 0) {
        query = query.ilike("ip_address", `%${ip.trim()}%`);
      }
      if (eventType && eventType.trim().length > 0) {
        query = query.eq("event_type", eventType.trim());
      }
      if (dateFrom && dateFrom.trim().length > 0) {
        query = query.gte("created_at", dateFrom.trim());
      }
      if (dateTo && dateTo.trim().length > 0) {
        query = query.lte("created_at", dateTo.trim());
      }

      return query;
    };

    let rows: SecurityEventDbRow[] = [];

    if (includeE2E) {
      const { data, error } = await buildQuery(offset, offset + perPage - 1);
      if (error) {
        throw error;
      }
      rows = (data ?? []) as SecurityEventDbRow[];
    } else {
      const e2eUserIds = new Set(await listE2EUserIds(adminClient));
      const filteredStart = offset;
      const filteredEndExclusive = offset + perPage;
      const filtered: SecurityEventDbRow[] = [];
      const batchSize = Math.min(200, Math.max(50, perPage * 2));
      let rawOffset = 0;

      for (let attempt = 0; attempt < 80; attempt += 1) {
        const { data, error } = await buildQuery(rawOffset, rawOffset + batchSize - 1);
        if (error) {
          throw error;
        }

        const batch = (data ?? []) as SecurityEventDbRow[];
        if (batch.length === 0) {
          break;
        }

        for (const row of batch) {
          if (!isSecurityEventE2E(row, e2eUserIds)) {
            filtered.push(row);
          }
        }

        if (filtered.length >= filteredEndExclusive) {
          break;
        }

        rawOffset += batch.length;
        if (batch.length < batchSize) {
          break;
        }
      }

      rows = filtered.slice(filteredStart, filteredEndExclusive);
    }

    return NextResponse.json({
      page,
      per_page: perPage,
      include_e2e: includeE2E,
      rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load security logs.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
