import type { User } from "@supabase/supabase-js";
import { getSupabaseAdminClient, getSupabaseAuthClient } from "@/lib/server/supabase";

export const readBearerToken = (request: Request) => {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
};

const base64UrlDecode = (input: string) => {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${padding}`, "base64").toString("utf8");
};

const parseJwtPayload = (token: string) => {
  const parts = token.split(".");
  if (parts.length < 2) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlDecode(parts[1] ?? ""));
    if (!payload || typeof payload !== "object") {
      return null;
    }
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
};

const getSessionVersionFromJwtPayload = (payload: Record<string, unknown> | null) => {
  if (!payload) {
    return null;
  }

  const direct = payload.session_version;
  if (typeof direct === "number" && Number.isFinite(direct) && direct > 0) {
    return Math.floor(direct);
  }

  const appMetadata =
    payload.app_metadata && typeof payload.app_metadata === "object"
      ? (payload.app_metadata as Record<string, unknown>)
      : null;
  const appMetaSessionVersion = appMetadata?.session_version;
  if (
    typeof appMetaSessionVersion === "number" &&
    Number.isFinite(appMetaSessionVersion) &&
    appMetaSessionVersion > 0
  ) {
    return Math.floor(appMetaSessionVersion);
  }

  return null;
};

const safeInsertSecurityEvent = async (input: {
  userId?: string | null;
  eventType: "token_refresh";
  metadata?: Record<string, unknown>;
}) => {
  try {
    const adminClient = getSupabaseAdminClient();
    await adminClient.from("security_events").insert({
      user_id: input.userId ?? null,
      event_type: input.eventType,
      metadata: input.metadata ?? {},
    });
  } catch {
    // no-op
  }
};

const hasValidSessionVersion = async (userId: string, token: string) => {
  const payload = parseJwtPayload(token);
  const tokenSessionVersion = getSessionVersionFromJwtPayload(payload);
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("profiles")
    .select("session_version")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    return true;
  }

  const profileSessionVersion =
    data && typeof data.session_version === "number" && data.session_version > 0
      ? Math.floor(data.session_version)
      : 1;

  if (tokenSessionVersion === null) {
    return profileSessionVersion <= 1;
  }

  return tokenSessionVersion === profileSessionVersion;
};

export const getAuthenticatedUserFromRequest = async (request: Request) => {
  const accessToken = readBearerToken(request);

  if (!accessToken) {
    return {
      user: null,
      accessToken: null,
    } as { user: User | null; accessToken: string | null };
  }

  const authClient = getSupabaseAuthClient();
  const {
    data: { user },
    error,
  } = await authClient.auth.getUser(accessToken);

  if (error || !user) {
    await safeInsertSecurityEvent({
      eventType: "token_refresh",
      metadata: {
        outcome: "invalid_access_token",
        error: error?.message ?? "Unauthorized token.",
      },
    });

    return {
      user: null,
      accessToken: null,
    } as { user: User | null; accessToken: string | null };
  }

  const sessionVersionOk = await hasValidSessionVersion(user.id, accessToken);
  if (!sessionVersionOk) {
    await safeInsertSecurityEvent({
      userId: user.id,
      eventType: "token_refresh",
      metadata: {
        outcome: "session_version_mismatch",
      },
    });
    return {
      user: null,
      accessToken: null,
    } as { user: User | null; accessToken: string | null };
  }

  return {
    user,
    accessToken,
  } as { user: User; accessToken: string };
};
