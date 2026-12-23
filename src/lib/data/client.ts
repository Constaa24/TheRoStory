import { createClient } from '@supabase/supabase-js';

export const supabaseUrl: string = import.meta.env.VITE_SUPABASE_URL || '';
export const supabaseAnonKey: string = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase URL or Anon Key is missing. Please check your environment variables.');
}

/**
 * PKCE, not the default implicit flow. With the implicit flow any page
 * accepts `#access_token=…` in its address and signs the visitor in as the
 * token's owner (a link someone else crafted would put a reader into the
 * attacker's account, where their notes and saved stories would go). PKCE
 * only accepts a code that this browser asked for. The price: an email link
 * must be opened in the browser that requested it; AuthCallback says so.
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, { auth: { flowType: 'pkce' } });
