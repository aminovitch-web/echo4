import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import {
  type AdminLogSection,
  getAdminLogsCounts,
  getAdminLogsSection,
} from "@/lib/server/admin-analytics";

export const runtime = "nodejs";

const parseLimit = (value: string | null) => {
  if (!value) {
    return 50;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 50;
  }
  return Math.min(parsed, 500);
};

const parsePage = (value: string | null) => {
  if (!value) {
    return 1;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 1;
  }
  return parsed;
};

const parseSection = (value: string | null): AdminLogSection | null => {
  if (value === "stripe_webhooks" || value === "system_events" || value === "admin_actions") {
    return value;
  }
  return null;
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
    const mode = url.searchParams.get("mode");
    if (mode === "counts") {
      const counts = await getAdminLogsCounts();
      return NextResponse.json({ counts });
    }

    const section = parseSection(url.searchParams.get("section"));
    if (!section) {
      return NextResponse.json(
        {
          error:
            "Invalid or missing `section`. Expected one of: stripe_webhooks, system_events, admin_actions.",
        },
        { status: 400 }
      );
    }

    const limit = parseLimit(url.searchParams.get("limit"));
    const page = parsePage(url.searchParams.get("page"));
    const data = await getAdminLogsSection({
      section,
      page,
      limit,
    });
    return NextResponse.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load logs.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
