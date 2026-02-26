import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getAdminUsersPage } from "@/lib/server/admin-analytics";

export const runtime = "nodejs";

const parsePositiveInt = (value: string | null, fallback: number) => {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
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

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const url = new URL(request.url);
    const search = url.searchParams.get("search") ?? "";
    const plan = url.searchParams.get("plan") ?? "";
    const status = url.searchParams.get("status") ?? "";
    const page = parsePositiveInt(url.searchParams.get("page"), 1);
    const perPage = parsePositiveInt(url.searchParams.get("per_page"), 20);
    const includeE2E = parseBoolean(url.searchParams.get("include_e2e"), true);

    const data = await getAdminUsersPage({
      search,
      plan,
      status,
      page,
      perPage,
      includeE2E,
    });

    return NextResponse.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load users list.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
