import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getAdminLedgerPage } from "@/lib/server/admin-analytics";

export const runtime = "nodejs";

const parseLimit = (value: string | null) => {
  if (!value) return 200;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 200;
  }
  return Math.min(parsed, 500);
};

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const url = new URL(request.url);
    const userId = url.searchParams.get("user_id") ?? undefined;
    const type = url.searchParams.get("type") ?? undefined;
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const limit = parseLimit(url.searchParams.get("limit"));

    const rows = await getAdminLedgerPage({
      userId,
      type,
      from,
      to,
      limit,
    });

    return NextResponse.json({ rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load ledger.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

