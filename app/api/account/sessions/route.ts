import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { safeLogSystemEvent } from "@/lib/server/admin-observability";

export const runtime = "nodejs";

type AuthSessionRow = {
  id: string;
  created_at: string | null;
  updated_at: string | null;
  refreshed_at: string | null;
  not_after: string | null;
  ip: string | null;
  user_agent: string | null;
  factor_id: string | null;
};

type AuthSessionMinimalRow = {
  id: string;
  created_at: string | null;
  updated_at: string | null;
};

type SessionRpcRow = {
  id: string | null;
  created_at: string | null;
  updated_at: string | null;
  refreshed_at: string | null;
  not_after: string | null;
  ip: string | null;
  user_agent: string | null;
  factor_id: string | null;
};

const isAuthSessionIntrospectionUnavailableError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (
    maybeError.code === "42P01" ||
    maybeError.code === "42703" ||
    maybeError.code === "PGRST205" ||
    maybeError.code === "PGRST106"
  ) {
    return true;
  }

  const text = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();
  return (
    (text.includes("relation") && text.includes("does not exist")) ||
    (text.includes("column") && text.includes("does not exist")) ||
    (text.includes("invalid schema") && text.includes("auth"))
  );
};

const isMissingFunctionError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code === "42883" || maybeError.code === "PGRST202" || maybeError.code === "PGRST204") {
    return true;
  }

  const text = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();

  return text.includes("function") && text.includes("does not exist");
};

const isLegacyInvalidateSessionsTypeMismatchError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code !== "42883") {
    return false;
  }

  const text = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();

  return text.includes("operator does not exist") && text.includes("character varying = uuid");
};

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  if (error && typeof error === "object") {
    const maybe = error as {
      message?: string;
      details?: string | null;
      hint?: string | null;
      code?: string;
    };
    const text = [maybe.message ?? "", maybe.details ?? "", maybe.hint ?? ""]
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .join(" | ");
    if (text.length > 0) {
      return maybe.code ? `[${maybe.code}] ${text}` : text;
    }
  }

  return fallback;
};

const base64UrlDecode = (input: string) => {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${padding}`, "base64").toString("utf8");
};

const parseSessionIdFromAccessToken = (accessToken: string | null) => {
  if (!accessToken) {
    return null;
  }

  const parts = accessToken.split(".");
  if (parts.length < 2) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlDecode(parts[1] ?? ""));
    if (!payload || typeof payload !== "object") {
      return null;
    }

    const sessionId = (payload as { session_id?: unknown }).session_id;
    return typeof sessionId === "string" && sessionId.trim().length > 0 ? sessionId.trim() : null;
  } catch {
    return null;
  }
};

const parseDateMs = (value: string | null) => {
  if (!value) {
    return Number.NaN;
  }
  return Date.parse(value);
};

const toNullableString = (value: unknown) => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const formatDeviceLabel = (userAgent: string | null) => {
  if (!userAgent) {
    return "Unknown device";
  }

  const text = userAgent.toLowerCase();
  const browser = text.includes("edg/")
    ? "Edge"
    : text.includes("chrome/")
      ? "Chrome"
      : text.includes("firefox/")
        ? "Firefox"
        : text.includes("safari/") && !text.includes("chrome/")
          ? "Safari"
          : text.includes("playwright")
            ? "Playwright"
            : "Browser";

  const os = text.includes("windows")
    ? "Windows"
    : text.includes("mac os")
      ? "macOS"
      : text.includes("android")
        ? "Android"
        : text.includes("iphone") || text.includes("ipad")
          ? "iOS"
          : text.includes("linux")
            ? "Linux"
            : "OS";

  return `${browser} on ${os}`;
};

const getProfileSessionVersion = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("profiles")
    .select("session_version")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    throw error;
  }

  if (data && typeof data.session_version === "number" && data.session_version > 0) {
    return Math.floor(data.session_version);
  }

  const { error: ensureProfileError } = await adminClient
    .from("profiles")
    .upsert({ id: userId, credits: 0 }, { onConflict: "id" });
  if (ensureProfileError) {
    throw ensureProfileError;
  }

  const { data: ensuredProfile, error: ensuredProfileError } = await adminClient
    .from("profiles")
    .select("session_version")
    .eq("id", userId)
    .maybeSingle();
  if (ensuredProfileError) {
    throw ensuredProfileError;
  }

  if (
    ensuredProfile &&
    typeof ensuredProfile.session_version === "number" &&
    ensuredProfile.session_version > 0
  ) {
    return Math.floor(ensuredProfile.session_version);
  }

  return 1;
};

const loadAuthSessions = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();

  const rpcQuery = await adminClient.rpc("list_user_auth_sessions", {
    p_user_id: userId,
  });

  if (!rpcQuery.error) {
    return {
      available: true as const,
      rows: ((rpcQuery.data as SessionRpcRow[] | null) ?? [])
        .map((row) => ({
          id: toNullableString(row.id),
          created_at: row.created_at ?? null,
          updated_at: row.updated_at ?? null,
          refreshed_at: row.refreshed_at ?? null,
          not_after: row.not_after ?? null,
          ip: toNullableString(row.ip),
          user_agent: toNullableString(row.user_agent),
          factor_id: toNullableString(row.factor_id),
        }))
        .filter(
          (
            row
          ): row is {
            id: string;
            created_at: string | null;
            updated_at: string | null;
            refreshed_at: string | null;
            not_after: string | null;
            ip: string | null;
            user_agent: string | null;
            factor_id: string | null;
          } => Boolean(row.id)
        ),
    };
  }

  if (!isMissingFunctionError(rpcQuery.error)) {
    throw rpcQuery.error;
  }

  const fullQuery = await adminClient
    .schema("auth")
    .from("sessions")
    .select("id, created_at, updated_at, refreshed_at, not_after, ip, user_agent, factor_id")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(100);

  if (!fullQuery.error) {
    return {
      available: true as const,
      rows: ((fullQuery.data as AuthSessionRow[] | null) ?? []).map((row) => ({
        id: row.id,
        created_at: row.created_at ?? null,
        updated_at: row.updated_at ?? null,
        refreshed_at: row.refreshed_at ?? null,
        not_after: row.not_after ?? null,
        ip: toNullableString(row.ip),
        user_agent: toNullableString(row.user_agent),
        factor_id: toNullableString(row.factor_id),
      })),
    };
  }

  if (isAuthSessionIntrospectionUnavailableError(fullQuery.error)) {
    const fallbackQuery = await adminClient
      .schema("auth")
      .from("sessions")
      .select("id, created_at, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(100);

    if (!fallbackQuery.error) {
      return {
        available: true as const,
        rows: ((fallbackQuery.data as AuthSessionMinimalRow[] | null) ?? []).map((row) => ({
          id: row.id,
          created_at: row.created_at ?? null,
          updated_at: row.updated_at ?? null,
          refreshed_at: null,
          not_after: null,
          ip: null,
          user_agent: null,
          factor_id: null,
        })),
      };
    }

    if (isAuthSessionIntrospectionUnavailableError(fallbackQuery.error)) {
      return {
        available: false as const,
        rows: [] as AuthSessionRow[],
      };
    }

    throw fallbackQuery.error;
  }

  throw fullQuery.error;
};

export async function GET(request: Request) {
  try {
    const { user, accessToken } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const currentSessionId = parseSessionIdFromAccessToken(accessToken);
    const nowMs = Date.now();
    let available = true;
    let rows: Array<{
      id: string;
      created_at: string | null;
      updated_at: string | null;
      refreshed_at: string | null;
      not_after: string | null;
      ip: string | null;
      user_agent: string | null;
      factor_id: string | null;
    }> = [];

    try {
      const loaded = await loadAuthSessions(user.id);
      available = loaded.available;
      rows = loaded.rows;
    } catch (loadSessionsError) {
      available = false;
      rows = [];
      void safeLogSystemEvent({
        eventType: "account_sessions_load_failed",
        severity: "warning",
        userId: user.id,
        actorUserId: user.id,
        route: "api/account/sessions",
        payload: {
          error: getErrorMessage(loadSessionsError, "unknown_session_load_error"),
        },
      });
    }

    const sessions = rows.map((row) => {
      const notAfterMs = parseDateMs(row.not_after);
      const isActive = !Number.isFinite(notAfterMs) || notAfterMs > nowMs;
      const lastSeenAt = row.updated_at ?? row.refreshed_at ?? row.created_at ?? null;

      return {
        id: row.id,
        created_at: row.created_at,
        updated_at: row.updated_at,
        refreshed_at: row.refreshed_at,
        not_after: row.not_after,
        ip: row.ip,
        user_agent: row.user_agent,
        factor_id: row.factor_id,
        is_current: currentSessionId !== null && row.id === currentSessionId,
        is_active: isActive,
        last_seen_at: lastSeenAt,
        device_label: formatDeviceLabel(row.user_agent),
      };
    });

    return NextResponse.json({
      available,
      current_session_id: currentSessionId,
      sessions,
    });
  } catch (error) {
    const message = getErrorMessage(error, "Failed to load account sessions.");
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const adminClient = getSupabaseAdminClient();
    const beforeSessionVersion = await getProfileSessionVersion(user.id);
    const nextSessionVersion = Math.max(1, beforeSessionVersion) + 1;

    const { error: profileError } = await adminClient
      .from("profiles")
      .update({ session_version: nextSessionVersion })
      .eq("id", user.id);
    if (profileError) {
      throw profileError;
    }

    const { data: authUserResult, error: authUserError } = await adminClient.auth.admin.getUserById(
      user.id
    );
    if (authUserError) {
      throw authUserError;
    }

    const appMetadata =
      authUserResult.user?.app_metadata && typeof authUserResult.user.app_metadata === "object"
        ? (authUserResult.user.app_metadata as Record<string, unknown>)
        : {};

    const { error: updateUserError } = await adminClient.auth.admin.updateUserById(user.id, {
      app_metadata: {
        ...appMetadata,
        session_version: nextSessionVersion,
      },
    });
    if (updateUserError) {
      throw updateUserError;
    }

    const { error: invalidateSessionsError } = await adminClient.rpc("invalidate_user_auth_sessions", {
      p_user_id: user.id,
    });
    const skippedAuthTableInvalidation = Boolean(
      invalidateSessionsError &&
        isLegacyInvalidateSessionsTypeMismatchError(invalidateSessionsError)
    );

    if (invalidateSessionsError && !skippedAuthTableInvalidation) {
      throw invalidateSessionsError;
    }

    void safeLogSystemEvent({
      eventType: "user_sessions_revoked",
      severity: "warning",
      userId: user.id,
      actorUserId: user.id,
      route: "api/account/sessions",
      payload: {
        before_session_version: beforeSessionVersion,
        next_session_version: nextSessionVersion,
        auth_table_invalidation_skipped: skippedAuthTableInvalidation,
      },
    });

    return NextResponse.json({
      ok: true,
      session_version: nextSessionVersion,
      auth_table_invalidation_skipped: skippedAuthTableInvalidation,
    });
  } catch (error) {
    const message = getErrorMessage(error, "Failed to revoke account sessions.");
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
