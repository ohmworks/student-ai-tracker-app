import 'server-only';
/** Read runtime configuration without Next.js public-variable substitution.
 * Server-only access keeps promoted builds and local service stubs isolated. */
export function supabaseConnection(): { url: string | undefined; key: string | undefined } {
  return {
    url: Reflect.get(process.env, 'NEXT_PUBLIC_SUPABASE_URL'),
    key: Reflect.get(process.env, 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
  };
}

/** Students can create an account unless this is switched off. Supabase's own sign-up setting also applies. */
export function signUpEnabled() {
  return process.env.TRACKER_SIGN_UP !== 'false';
}

/** Email links (verification, password recovery) and Google sign-in, which need extra setup in Supabase. */
export function openAuthEnabled() {
  return process.env.TRACKER_OPEN_AUTH === 'true';
}

export function accountDeletionEnabled() {
  const { url, key } = supabaseConnection();
  return process.env.TRACKER_ACCOUNT_DELETION_ENABLED === 'true' && !!(url && key && process.env.SUPABASE_ACCOUNT_ADMIN_KEY);
}
