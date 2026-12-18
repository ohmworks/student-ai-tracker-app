'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { appOrigin, safeReturn } from '../../auth-policy';
import { openAuthEnabled } from '../../server/environment';
import { createStudentClient } from '../../server/supabase';
import { recoveryClient, recoveryCookie, returnCookie, shortCookie, tokenDigest, validActionOrigin } from '../../server/auth-flow';

const emailSchema = z.email().max(254);
const passwordSchema = z.string().min(12).refine(value => new TextEncoder().encode(value).length <= 72);
const unavailable = 'Sign-in services are temporarily unavailable. Try again.';
const invalidLink = 'This link is invalid or has expired. Request a new email.';

export type AuthResult = { message: string; ok?: boolean };

export async function authAction(_state: AuthResult, form: FormData): Promise<AuthResult> {
  let destination: string | undefined;
  try {
    if (!await validActionOrigin()) return { message: 'This request was denied. Reload the page and retry.' };
    const mode = form.get('mode');
    const open = openAuthEnabled();
    if (!open && mode !== 'login' && mode !== 'logout') return { message: 'Use your preset student account to sign in.' };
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
      const email = emailSchema.safeParse(String(form.get('email') ?? '').trim());
      if (!email.success) return { message: 'Enter a valid email address.' };
      if (mode === 'login') {
        if (typeof password !== 'string' || !password || password.length > 1024) return { message: 'Enter your password.' };
        const { error } = await db.auth.signInWithPassword({ email: email.data, password });
        if (error?.code === 'email_not_confirmed') return { message: open ? 'Check your inbox or request another verification email.' : 'Ask the demo organizer to confirm your account.' };
        if (error?.status === 429) return { message: 'Too many attempts. Wait before trying again.' };
        if (error && (!error.status || error.status >= 500)) return { message: unavailable };
        if (error) return { message: 'Unable to sign in with those details.' };
        destination = next;
      } else {
        let error;
        if (mode === 'register') {
          if (!passwordSchema.safeParse(password).success) return { message: 'Use at least 12 characters and at most 72 UTF-8 bytes.' };
          ({ error } = await db.auth.signUp({ email: email.data, password: String(password), options: { emailRedirectTo: origin + '/auth/confirm' } }));
          jar.set(returnCookie, next, shortCookie(3600));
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
        return { ok: true, message: 'If this address is eligible, an email will arrive shortly. Wait before requesting another.' };
      }
    }
  } catch {
    return { message: unavailable };
  }
  redirect(destination);
}
