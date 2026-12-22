'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { appOrigin, parseUsername, safeReturn } from '../../auth-policy';
import { openAuthEnabled, signUpEnabled } from '../../server/environment';
import { emailForUsername } from '../../server/usernames';
import { createStudentClient } from '../../server/supabase';
import { recoveryClient, recoveryCookie, returnCookie, shortCookie, tokenDigest, validActionOrigin } from '../../server/auth-flow';

const emailSchema = z.email().max(254);
const passwordSchema = z.string().min(12).refine(value => new TextEncoder().encode(value).length <= 72);
const unavailable = 'Sign-in services are temporarily unavailable. Try again.';
const invalidLink = 'This link is invalid or has expired. Request a new email.';

export type AuthResult = { message: string; ok?: boolean };

export async function authAction(_state: AuthResult, form: FormData): Promise<AuthResult> {
  let destination: string | undefined;
  let signedIn = false;
  try {
    if (!await validActionOrigin()) return { message: 'This request was denied. Reload the page and retry.' };
    const mode = form.get('mode');
    const open = openAuthEnabled();
    const allowed = mode === 'login' || mode === 'logout' || (mode === 'register' ? signUpEnabled() : open);
    if (!allowed) return { message: 'This option is turned off. Sign in with your existing account.' };
    const next = safeReturn(form.get('next'));
    const password = form.get('password');
    const origin = appOrigin();
    const jar = await cookies();
    const db = await createStudentClient();

    if (mode === 'logout') {
      jar.set(recoveryCookie, '', shortCookie(0));
      jar.set(returnCookie, '', shortCookie(0));
      const { error } = await db.auth.signOut({ scope: 'local' });
      if (error) return { message: 'Sign-out could not finish. Try again.' };
      destination = '/auth/login?notice=signed-out';
    } else if (mode === 'google') {
      const { data, error } = await db.auth.signInWithOAuth({
        provider: 'google', options: { redirectTo: origin + '/auth/callback', scopes: 'openid email profile' },
      });
      if (error || !data.url) return { message: 'Google sign-in could not start. Try again or use email.' };
      jar.set(returnCookie, next, shortCookie(600));
      destination = data.url;
    } else if (mode === 'confirm') {
      const type = form.get('type');
      const token_hash = form.get('token_hash');
      if ((type !== 'email' && type !== 'recovery') || typeof token_hash !== 'string' || !/^[a-zA-Z0-9_-]{16,256}$/.test(token_hash)) return { message: invalidLink };
      const { data, error } = await db.auth.verifyOtp({ type, token_hash });
      if (error || !data.session) return { message: invalidLink };
      if (type === 'recovery') {
        jar.set(recoveryCookie, tokenDigest(data.session.access_token), shortCookie(600));
        destination = '/auth/reset';
      } else {
        destination = safeReturn(jar.get(returnCookie)?.value);
        jar.set(returnCookie, '', shortCookie(0));
      }
    } else if (mode === 'reset') {
      if (!passwordSchema.safeParse(password).success || password !== form.get('confirm_password')) return { message: 'Enter matching passwords of at least 12 characters and at most 72 UTF-8 bytes.' };
      const recovery = await recoveryClient();
      if (!recovery) return { message: invalidLink };
      const { error } = await recovery.auth.updateUser({ password: String(password) });
      if (error) return { message: 'The password could not be updated. Try a different password or request a new link.' };
      jar.set(recoveryCookie, '', shortCookie(0));
      const signOut = await recovery.auth.signOut({ scope: 'global' });
      if (signOut.error) return { message: 'Password updated. Session revocation could not be confirmed. Sign out and sign in again.' };
      destination = '/auth/login?notice=reset';
    } else {
      if (mode === 'login') {
        const identifier = String(form.get('identifier') ?? '').trim();
        const byEmail = identifier.includes('@');
        const username = parseUsername(identifier);
        if (byEmail ? !emailSchema.safeParse(identifier).success : !username) return { message: 'Enter your email address or username.' };
        if (typeof password !== 'string' || !password || password.length > 1024) return { message: 'Enter your password.' };
        let address: string | null = identifier;
        if (!byEmail && username) {
          try { address = await emailForUsername(username); }
          catch { return { message: 'Username sign-in is unavailable. Use your email address instead.' }; }
        }
        // An unknown username gets the same answer as a wrong password.
        if (!address) return { message: 'Unable to sign in with those details.' };
        const { error } = await db.auth.signInWithPassword({ email: address, password });
        if (error?.code === 'email_not_confirmed') return { message: open ? 'Check your inbox or request another verification email.' : 'This account’s email is not confirmed yet. Ask the app’s administrator to confirm it.' };
        if (error?.status === 429) return { message: 'Too many attempts. Wait before trying again.' };
        if (error && (!error.status || error.status >= 500)) return { message: unavailable };
        if (error) return { message: 'Unable to sign in with those details.' };
        destination = next;
      } else {
        const email = emailSchema.safeParse(String(form.get('email') ?? '').trim());
        if (!email.success) return { message: 'Enter a valid email address.' };
        let error;
        if (mode === 'register') {
          const username = parseUsername(form.get('username'));
          if (!username) return { message: 'Choose a username of 3 to 30 letters, numbers, dots or underscores, starting with a letter or number.' };
          if (!passwordSchema.safeParse(password).success) return { message: 'Use a password of at least 12 characters and at most 72 UTF-8 bytes.' };
          if (await emailForUsername(username)) return { message: 'That username is taken. Choose another.' };
          const signUp = await db.auth.signUp({ email: email.data, password: String(password),
            options: { data: { username }, emailRedirectTo: origin + '/auth/confirm' } });
          error = signUp.error;
          if (error?.code === 'user_already_exists' || error?.code === 'email_exists') return { message: 'An account with this email already exists. Sign in instead.' };
          if (error?.code === 'weak_password') return { message: 'Choose a stronger password.' };
          if (error?.code === 'signup_disabled') return { message: 'New accounts are turned off.' };
          // With email confirmation off in Supabase, the new account is signed in straight away.
          signedIn = !error && !!signUp.data.session;
          if (!signedIn) jar.set(returnCookie, next, shortCookie(3600));
        } else if (mode === 'resend') {
          ({ error } = await db.auth.resend({ type: 'signup', email: email.data, options: { emailRedirectTo: origin + '/auth/confirm' } }));
          jar.set(returnCookie, next, shortCookie(3600));
        } else if (mode === 'forgot') {
          ({ error } = await db.auth.resetPasswordForEmail(email.data, { redirectTo: origin + '/auth/confirm' }));
        } else {
          return { message: 'Choose a valid authentication action.' };
        }
        if (error?.status === 429) return { message: 'Wait before requesting another email.' };
        if (error && (!error.status || error.status >= 500)) return { message: unavailable };
        if (error && mode === 'register') return { message: 'The account could not be created. Check your details and try again.' };
        if (!signedIn) return { ok: true, message: 'If this address is eligible, an email will arrive shortly. Wait before requesting another.' };
        destination = next;
      }
    }
  } catch {
    return { message: unavailable };
  }
  redirect(destination);
}
