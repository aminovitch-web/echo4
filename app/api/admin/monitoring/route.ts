import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getAdminMonitoringAnalytics } from "@/lib/server/admin-analytics";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const data = await getAdminMonitoringAnalytics();
    return NextResponse.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load monitoring.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

