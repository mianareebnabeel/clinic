import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/*
 * Public client credentials for the clinic's own Supabase project
 * ("Clinic", ap-south-1 Mumbai). The publishable key is safe to embed in the
 * app bundle — this is how Supabase client apps work: the key alone grants
 * nothing, because Row Level Security only lets LOGGED-IN users read or write
 * the clinic tables. There is no service_role (secret) key anywhere in this
 * app, and there must never be one: it would bypass all security.
 * To point the app at another project, set VITE_SUPABASE_URL and
 * VITE_SUPABASE_PUBLISHABLE_KEY when building instead of editing this file.
 *
 * SINGLE-ACCOUNT-ONLY (v2.2.18, audit C3): the Phase 12 schema's RLS policy
 * (`clinic_auth_all ... using (true)`) lets ANY authenticated Supabase user
 * read/write every clinic table. The app is designed for ONE clinic login;
 * do not create extra Supabase users for this project unless the RLS policy
 * is first tightened. A ready-to-run migration that scopes all 15 tables to
 * the clinic user's UUID is at
 * ~/workspace/clinic-software/supabase-rls-single-owner-migration.sql —
 * run it (with the real UUID filled in) after creating the clinic user.
 */
const ALG_DEFAULT_SUPABASE_URL = 'https://fghttqedbwqfkigvfwcz.supabase.co';
const ALG_DEFAULT_SUPABASE_KEY = 'sb_publishable_Z9kDWhfE9vWMtrgVgVIHSQ_kUAVxJW1';

export const ALG_SUPABASE_URL =
  (import.meta.env?.VITE_SUPABASE_URL as string | undefined) || ALG_DEFAULT_SUPABASE_URL;
const ALG_SUPABASE_KEY =
  (import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) || ALG_DEFAULT_SUPABASE_KEY;

export const algSupabase: SupabaseClient = createClient(ALG_SUPABASE_URL, ALG_SUPABASE_KEY, {
  auth: {
    // The session is kept in the browser, so a signed-in user stays signed in
    // and the app keeps working offline. Only the FIRST sign-in needs internet.
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

/** Supabase's auth errors are technical; translate the common ones into plain words. */
export function algFriendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  // v2.2.19 (m23): one generic message for every credential failure — the
  // old 'email not confirmed' and 'user not found' branches told a stranger
  // whether an account exists. (Supabase returns 'Invalid login credentials'
  // for both cases now anyway, so those branches were dead.)
  if (m.includes('invalid login credentials') || m.includes('email not confirmed') || m.includes('user not found'))
    return 'Wrong email or password. Check both and try again.';
  if (m.includes('failed to fetch') || m.includes('network') || m.includes('fetch'))
    return 'Could not reach the server. Check your internet connection and try again.';
  if (m.includes('too many requests')) return 'Too many sign-in attempts. Wait a few minutes and try again.';
  return message || 'Sign-in failed. Please try again.';
}

/** Friendly wording for a sync failure (shown in the sync indicator, never a crash). */
export function algFriendlySyncError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('could not find the table') || m.includes('pgrst205') || m.includes('schema cache'))
    return 'Cloud tables are not created yet. Run the SQL file in the Supabase dashboard (SQL Editor), then Sync again.';
  if (m.includes('failed to fetch') || m.includes('network') || m.includes('fetch'))
    return 'No internet connection. Your data is saved on this device and will sync when you are back online.';
  if (m.includes('jwt') || m.includes('not authenticated') || m.includes('row-level security'))
    return 'Your login has expired. Log out and sign in again.';
  return message || 'Sync failed. Your data is safe on this device; it will retry later.';
}

export async function algSignIn(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await algSupabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) return { ok: false, error: algFriendlyAuthError(error.message) };
  return { ok: true };
}

export async function algSignOut(): Promise<void> {
  await algSupabase.auth.signOut();
}
