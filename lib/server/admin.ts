import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import {
  ADMIN_SESSION_COOKIE_NAME,
  ADMIN_SESSION_TTL_SECONDS,
  type AdminExperienceMode,
  type AdminRole,
  createAdminSessionToken,
  verifyAdminSessionToken,
} from "@/lib/server/admin-session";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

type RequireAdminOptions = {
  requireSuperAdmin?: boolean;
};

type AdminGuardSuccess = {
  ok: true;
  userId: string;
  email: string | null;
  role: AdminRole;
  mode: AdminExperienceMode;
};

type AdminGuardFailure = {
  ok: false;
  response: NextResponse;
};

export type AdminGuardResult = AdminGuardSuccess | AdminGuardFailure;

export const isAdminRole = (value: unknown): value is AdminRole =>
  value === "admin" || value === "super_admin";
const isAdminExperienceMode = (value: unknown): value is AdminExperienceMode =>
  value === "standard" || value === "unlimited";

const isMissingRelationOrColumnError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code === "42P01" || maybeError.code === "42703" || maybeError.code === "PGRST205") {
    return true;
  }

  const text = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();
  return (
    (text.includes("relation") && text.includes("does not exist")) ||
    (text.includes("column") && text.includes("does not exist"))
  );
};

const isLegacyActionNotNullError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code !== "23502") {
    return false;
  }

  const text = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();

  return text.includes("admin_action_logs") && text.includes("column \"action\"");
};

const readIpFromRequest = (request: Request) => {
  const fromHeaders = [
    request.headers.get("cf-connecting-ip"),
    request.headers.get("x-real-ip"),
    request.headers.get("fly-client-ip"),
    request.headers.get("x-forwarded-for"),
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim());

  for (const candidate of fromHeaders) {
    if (candidate.includes(",")) {
      const first = candidate
        .split(",")
        .map((part) => part.trim())
        .find((part) => part.length > 0);
      if (first) {
        return first;
      }
      continue;
    }

    return candidate;
  }

  return null;
};

const readUserAgentFromRequest = (request: Request) => {
  const value = request.headers.get("user-agent");
  if (!value || value.trim().length === 0) {
    return null;
  }
  return value.trim();
};

const sanitizeText = (value: string | null | undefined) => {
  if (!value || value.trim().length === 0) {
    return null;
  }
  return value.trim();
};

const sanitizeObject = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

export const getAdminRoleByUserId = async (userId: string): Promise<AdminRole | null> => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  const roleValue = data && typeof data.role === "string" ? data.role : null;
  return isAdminRole(roleValue) ? roleValue : null;
};

const getUserEmailById = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient.auth.admin.getUserById(userId);

  if (error) {
    throw error;
  }

  return typeof data.user?.email === "string" ? data.user.email : null;
};

const parseCookieValueFromRequest = (request: Request, name: string) => {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }

  const segments = cookieHeader.split(";").map((entry) => entry.trim());
  for (const segment of segments) {
    if (!segment.startsWith(`${name}=`)) {
      continue;
    }
    const raw = segment.slice(name.length + 1);
    return raw.length > 0 ? decodeURIComponent(raw) : null;
  }

  return null;
};

const enforceRolePolicy = (
  role: AdminRole,
  options: RequireAdminOptions | undefined
) => {
  if (!options?.requireSuperAdmin) {
    return true;
  }

  return role === "super_admin";
};

const readModeFromRecord = (value: unknown): AdminExperienceMode | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const record = value as { mode?: unknown };
  return isAdminExperienceMode(record.mode) ? record.mode : null;
};

const getPersistedAdminModeFromLogs = async (userId: string): Promise<AdminExperienceMode | null> => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("admin_action_logs")
    .select("payload_after, metadata")
    .eq("admin_user_id", userId)
    .eq("action_type", "update_admin_mode")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    if (isMissingRelationOrColumnError(error)) {
      return null;
    }
    throw error;
  }

  return readModeFromRecord((data as { payload_after?: unknown } | null)?.payload_after) ??
    readModeFromRecord((data as { metadata?: unknown } | null)?.metadata) ??
    null;
};

export const requireAdminFromBearer = async (
  request: Request,
  options?: RequireAdminOptions
): Promise<AdminGuardResult> => {
  const { user } = await getAuthenticatedUserFromRequest(request);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized." }, { status: 401 }),
    };
  }

  const role = await getAdminRoleByUserId(user.id);
  if (!role) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Admin role required." }, { status: 403 }),
    };
  }

  if (!enforceRolePolicy(role, options)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Super admin role required." }, { status: 403 }),
    };
  }

  return {
    ok: true,
    userId: user.id,
    email: typeof user.email === "string" ? user.email : null,
    role,
    mode: "standard",
  };
};

export const requireAdminFromSessionCookie = async (
  request: Request,
  options?: RequireAdminOptions
): Promise<AdminGuardResult> => {
  let sessionToken: string | null = null;

  try {
    const cookieStore = await cookies();
    sessionToken = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    sessionToken = parseCookieValueFromRequest(request, ADMIN_SESSION_COOKIE_NAME);
  }

  const parsedSession = verifyAdminSessionToken(sessionToken);
  if (!parsedSession) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized." }, { status: 401 }),
    };
  }

  const [role, email] = await Promise.all([
    getAdminRoleByUserId(parsedSession.userId),
    getUserEmailById(parsedSession.userId).catch(() => null),
  ]);

  if (!role) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Admin role required." }, { status: 403 }),
    };
  }

  if (!enforceRolePolicy(role, options)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Super admin role required." }, { status: 403 }),
    };
  }

  return {
    ok: true,
    userId: parsedSession.userId,
    email,
    role,
    mode: parsedSession.mode,
  };
};

export const getAdminSessionModeForUser = async (request: Request, userId: string) => {
  let sessionToken: string | null = null;

  try {
    const cookieStore = await cookies();
    sessionToken = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    sessionToken = parseCookieValueFromRequest(request, ADMIN_SESSION_COOKIE_NAME);
  }

  const parsedSession = verifyAdminSessionToken(sessionToken);
  const role = await getAdminRoleByUserId(userId);
  if (role !== "super_admin") {
    return null;
  }

  const persistedMode = await getPersistedAdminModeFromLogs(userId).catch(() => null);
  if (persistedMode) {
    return persistedMode;
  }

  if (parsedSession && parsedSession.userId === userId) {
    return parsedSession.mode;
  }

  return null;
};

export const setAdminSessionCookie = (
  response: NextResponse,
  input: { userId: string; role: AdminRole; mode?: AdminExperienceMode }
) => {
  const token = createAdminSessionToken({
    userId: input.userId,
    role: input.role,
    mode: input.mode,
    ttlSeconds: ADMIN_SESSION_TTL_SECONDS,
  });

  response.cookies.set(ADMIN_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });
};

export const clearAdminSessionCookie = (response: NextResponse) => {
  response.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
};

export const logAdminAction = async (input: {
  adminUserId: string;
  adminRole: AdminRole;
  adminEmail?: string | null;
  actionType?: string;
  action?: string;
  targetUserId?: string | null;
  payloadBefore?: Record<string, unknown> | null;
  payloadAfter?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  details?: Record<string, unknown> | null;
  request?: Request;
  ipAddress?: string | null;
  userAgent?: string | null;
}) => {
  const adminClient = getSupabaseAdminClient();
  const actionType = sanitizeText(input.actionType ?? input.action) ?? "unknown_admin_action";
  const metadata = sanitizeObject(input.metadata ?? input.details) ?? {};
  const payloadBefore = sanitizeObject(input.payloadBefore);
  const payloadAfter = sanitizeObject(input.payloadAfter);
  const ipAddress =
    sanitizeText(input.ipAddress) ??
    (input.request ? readIpFromRequest(input.request) : null);
  const userAgent =
    sanitizeText(input.userAgent) ??
    (input.request ? readUserAgentFromRequest(input.request) : null);

  const primaryInsert = await adminClient.from("admin_action_logs").insert({
    admin_user_id: input.adminUserId,
    admin_email: sanitizeText(input.adminEmail) ?? null,
    admin_role: input.adminRole,
    action_type: actionType,
    target_user_id: input.targetUserId ?? null,
    payload_before: payloadBefore,
    payload_after: payloadAfter,
    metadata,
    ip_address: ipAddress,
    user_agent: userAgent,
  });

  if (!primaryInsert.error) {
    return;
  }

  if (isLegacyActionNotNullError(primaryInsert.error)) {
    const compatibilityInsert = await adminClient.from("admin_action_logs").insert({
      admin_user_id: input.adminUserId,
      admin_email: sanitizeText(input.adminEmail) ?? null,
      admin_role: input.adminRole,
      action: actionType,
      action_type: actionType,
      target_user_id: input.targetUserId ?? null,
      details: metadata,
      payload_before: payloadBefore,
      payload_after: payloadAfter,
      metadata,
      ip_address: ipAddress,
      user_agent: userAgent,
    });

    if (!compatibilityInsert.error) {
      return;
    }
  }

  if (!isMissingRelationOrColumnError(primaryInsert.error)) {
    throw primaryInsert.error;
  }

  const fallbackInsert = await adminClient.from("admin_action_logs").insert({
    admin_user_id: input.adminUserId,
    admin_role: input.adminRole,
    action: actionType,
    target_user_id: input.targetUserId ?? null,
    details: metadata,
  });

  if (fallbackInsert.error) {
    throw fallbackInsert.error;
  }
};

export const logSecurityEvent = async (input: {
  eventType:
    | "login_success"
    | "login_failed"
    | "password_reset"
    | "token_refresh"
    | "suspicious_activity"
    | "admin_forced_logout";
  userId?: string | null;
  metadata?: Record<string, unknown> | null;
  request?: Request;
  ipAddress?: string | null;
  userAgent?: string | null;
}) => {
  const adminClient = getSupabaseAdminClient();
  const ipAddress =
    sanitizeText(input.ipAddress) ??
    (input.request ? readIpFromRequest(input.request) : null);
  const userAgent =
    sanitizeText(input.userAgent) ??
    (input.request ? readUserAgentFromRequest(input.request) : null);
  const metadata = sanitizeObject(input.metadata) ?? {};

  const { error } = await adminClient.from("security_events").insert({
    user_id: input.userId ?? null,
    event_type: input.eventType,
    ip_address: ipAddress,
    user_agent: userAgent,
    metadata,
  });

  if (!error) {
    return;
  }

  if (isMissingRelationOrColumnError(error)) {
    return;
  }

  throw error;
};

export const logSystemEvent = async (input: {
  eventType: string;
  severity?: "info" | "warning" | "error";
  userId?: string | null;
  actorUserId?: string | null;
  route?: string | null;
  payload?: Record<string, unknown>;
}) => {
  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient.from("system_event_logs").insert({
    event_type: input.eventType,
    severity: input.severity ?? "info",
    user_id: input.userId ?? null,
    actor_user_id: input.actorUserId ?? null,
    route: input.route ?? null,
    payload: input.payload ?? {},
  });

  if (error) {
    throw error;
  }
};

export const resolveRequestIp = (request: Request) => readIpFromRequest(request);
export const resolveRequestUserAgent = (request: Request) => readUserAgentFromRequest(request);
