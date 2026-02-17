import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cachedAdminClient: SupabaseClient | null = null;

export const getSupabaseServerEnv = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  return {
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
  };
};

export const hasSupabasePublicEnv = () => {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseServerEnv();
  return Boolean(supabaseUrl && supabaseAnonKey);
};

export const hasSupabaseServiceEnv = () => {
  const { supabaseUrl, supabaseServiceRoleKey } = getSupabaseServerEnv();
  return Boolean(supabaseUrl && supabaseServiceRoleKey);
};

export const getSupabaseAuthClient = () => {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseServerEnv();

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing Supabase public environment variables.");
  }

  return createClient(supabaseUrl, supabaseAnonKey);
};

export const getSupabaseAdminClient = () => {
  const { supabaseUrl, supabaseServiceRoleKey } = getSupabaseServerEnv();

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error("Missing Supabase service role environment variables.");
  }

  if (!cachedAdminClient) {
    cachedAdminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return cachedAdminClient;
};
