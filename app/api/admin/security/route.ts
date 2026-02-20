import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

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
    const offset = (page - 1) * perPage;

    const adminClient = getSupabaseAdminClient();
    let query = adminClient
      .from("security_events")
      .select("id, user_id, event_type, ip_address, user_agent, metadata, created_at")
      .order("created_at", { ascending: false })
      .range(offset, offset + perPage - 1);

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

    const { data, error } = await query;
    if (error) {
      throw error;
    }

    return NextResponse.json({
      page,
      per_page: perPage,
      rows: data ?? [],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load security logs.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
