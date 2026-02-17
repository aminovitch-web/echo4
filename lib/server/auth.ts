import type { User } from "@supabase/supabase-js";
import { getSupabaseAuthClient } from "@/lib/server/supabase";

export const readBearerToken = (request: Request) => {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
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
