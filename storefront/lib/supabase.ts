import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase client for PulseCart accounts.
 *
 * SAFETY:
 * - Only the PUBLISHABLE (anon) key is used here. It is designed to be public.
 * - Row Level Security in supabase/schema.sql decides what each signed-in user
 *   may read/write. The secret service key is NEVER used in the browser.
 * - If env vars are missing, auth is simply disabled (no crash).
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface CustomerProfile {
  full_name: string;
  phone: string;
}
