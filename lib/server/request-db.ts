import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getSupabaseServerEnv } from "@/lib/server/supabase";

export type AuthenticatedUserDbContext = {
  user: User;
  accessToken: string;
  dbClient: SupabaseClient;
};

export const getAuthenticatedUserDbClient = async (
  request: Request
): Promise<AuthenticatedUserDbContext | null> => {
  const authResult = await getAuthenticatedUserFromRequest(request);

  if (!authResult.user || !authResult.accessToken) {
    return null;
  }

  const { supabaseUrl, supabaseAnonKey } = getSupabaseServerEnv();

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing Supabase public environment variables.");
  }

  const dbClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${authResult.accessToken}`,
      },
    },
  });

  return {
    user: authResult.user,
    accessToken: authResult.accessToken,
    dbClient,
  };
};
