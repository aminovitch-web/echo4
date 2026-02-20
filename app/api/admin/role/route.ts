import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getAdminRoleByUserId } from "@/lib/server/admin";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const role = await getAdminRoleByUserId(user.id);
    return NextResponse.json({
      role,
      is_admin: role === "admin" || role === "super_admin",
      is_super_admin: role === "super_admin",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to resolve admin role.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
