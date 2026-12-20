import {createClient} from '@supabase/supabase-js';

export const SUPABASE_SCHEMA = 'energy_monitor';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const supabaseUrl = rawUrl;
export const supabaseAnonKey = rawAnonKey;

export const isSupabaseConfigured =
  rawUrl.startsWith('https://') &&
  rawAnonKey.length > 0 &&
  !rawUrl.includes('YOUR_PROJECT_REF');

// Avoid crashing during unconfigured preview; callers check isSupabaseConfigured before querying.
export const supabase = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      db: {schema: SUPABASE_SCHEMA},
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
