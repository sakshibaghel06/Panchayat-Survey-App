import { createClient, type SupabaseClient as SupabaseClientType } from '@supabase/supabase-js';
import { getSupabaseConfigurationError } from "@/lib/supabase-config";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigurationError = getSupabaseConfigurationError(
  supabaseUrl,
  publishableKey,
  anonKey,
);
export const isSupabaseConfigured = supabaseConfigurationError === null;

let client: SupabaseClientType | null = null;

export function getSupabaseClient(): SupabaseClientType {
  const key = publishableKey?.trim() || anonKey?.trim();
  if (!isSupabaseConfigured || !supabaseUrl?.trim() || !key) {
    throw new Error(supabaseConfigurationError ?? "Supabase configuration is incomplete.");
  }
  if (!client) {
    client = createClient(
      supabaseUrl.trim(),
      key,
      {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      },
    );
  }
  return client;
}
