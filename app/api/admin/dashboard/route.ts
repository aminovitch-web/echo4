import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getAdminDashboardAnalytics } from "@/lib/server/admin-analytics";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const url = new URL(request.url);
    const rawPage = Number.parseInt(url.searchParams.get("page") ?? "", 10);
    const rawPerPage = Number.parseInt(url.searchParams.get("per_page") ?? "", 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const perPage = Number.isFinite(rawPerPage) && rawPerPage > 0 ? rawPerPage : 12;

    const data = await getAdminDashboardAnalytics({ page, perPage });
    return NextResponse.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load admin dashboard.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

