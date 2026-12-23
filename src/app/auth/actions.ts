'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { appOrigin, parseUsername, passwordProblem, safeReturn } from '../../auth-policy';
import { emailLinksEnabled, openAuthEnabled, signUpEnabled } from '../../server/environment';
import { emailForUsername } from '../../server/usernames';
import { clearAttempts, countAttempt, emailTaken, networkAddress } from '../../server/account-guard';
import { createStudentClient } from '../../server/supabase';
import { recoveryClient, recoveryCookie, returnCookie, shortCookie, tokenDigest, validActionOrigin, verifyCookie } from '../../server/auth-flow';

const emailSchema = z.email().max(254);
const unavailable = 'Sign-in services are temporarily unavailable. Try again.';
const slowDown = 'Too many attempts. Wait 15 minutes and try again.';
const invalidLink = 'This link is invalid or has expired. Request a new email.';
const wrongCode = 'That code is wrong or has expired. Check the newest email, or send a new code.';

export type AuthResult = { message: string; ok?: boolean };

export async function authAction(_state: AuthResult, form: FormData): Promise<AuthResult> {
  let destination: string | undefined;
  let signedIn = false;
  try {
    if (!await validActionOrigin()) return { message: 'This request was denied. Reload the page and retry.' };
    const mode = form.get('mode');
    const links = emailLinksEnabled();
    const allowed = mode === 'login' || mode === 'logout' || (mode === 'register' ? signUpEnabled() : mode === 'google' ? openAuthEnabled()
      // A new account confirms its email with a code, so the code steps work whenever sign-up does.
      : mode === 'verify' || mode === 'resend' ? links || signUpEnabled() : links);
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
    } else if (mode === 'verify') {
      const email = emailSchema.safeParse(String(form.get('email') ?? '').trim());
      if (!email.success) return { message: 'Enter the email address you signed up with.' };
      const code = String(form.get('code') ?? '').replace(/\s/g, '');
      if (!/^\d{6,10}$/.test(code)) return { message: 'Enter the code from the email. It is 6 to 10 digits.' };
      // Guessing codes counts like guessing passwords.
      const counted = !!process.env.TRACKER_WORKER_SERVICE_KEY;
      const person = 'code\0' + email.data.toLowerCase() + '\0' + await networkAddress();
      if (counted && !await countAttempt('sign_in', person).catch(() => true)) return { message: slowDown };
      const { data, error } = await db.auth.verifyOtp({ type: 'email', email: email.data, token: code });
      if (error?.status === 429) return { message: 'Too many attempts. Wait before trying again.' };
      if (error && (!error.status || error.status >= 500)) return { message: unavailable };
      if (error || !data.session) return { message: wrongCode };
      if (counted) await clearAttempts('sign_in', person).catch(() => undefined);
      jar.set(verifyCookie, '', shortCookie(0));
      destination = safeReturn(jar.get(returnCookie)?.value);
      jar.set(returnCookie, '', shortCookie(0));
    } else if (mode === 'reset') {
      const problem = passwordProblem(password);
      if (problem) return { message: problem };
      if (password !== form.get('confirm_password')) return { message: 'The passwords do not match.' };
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
        const network = await networkAddress();
        // Without the server key there is nothing to count with. Email sign-in then relies on Supabase's own limits.
        const counted = !!process.env.TRACKER_WORKER_SERVICE_KEY;
        if (counted && !await countAttempt('sign_in_network', network).catch(() => true)) return { message: slowDown };
        let address: string | null = identifier;
        if (!byEmail && username) {
          try { address = await emailForUsername(username); }
          catch { return { message: 'Username sign-in is unavailable. Use your email address instead.' }; }
        }
        // An unknown username gets the same answer as a wrong password.
        if (!address) return { message: 'Unable to sign in with those details.' };
        const person = address.toLowerCase() + '\0' + network;
        if (counted && !await countAttempt('sign_in', person).catch(() => true)) return { message: slowDown };
        const { error } = await db.auth.signInWithPassword({ email: address, password });
        if (error?.code === 'email_not_confirmed') {
          // Only the right password gets this far, so it tells a stranger nothing new.
          jar.set(verifyCookie, address, shortCookie(3600));
          jar.set(returnCookie, next, shortCookie(3600));
          destination = '/auth/verify?notice=unconfirmed';
        } else {
          if (error?.status === 429) return { message: 'Too many attempts. Wait before trying again.' };
          if (error && (!error.status || error.status >= 500)) return { message: unavailable };
          if (error) return { message: 'Unable to sign in with those details.' };
          if (counted) await clearAttempts('sign_in', person).catch(() => undefined);
          destination = next;
        }
      } else {
        const email = emailSchema.safeParse(String(form.get('email') ?? '').trim());
        if (!email.success) return { message: 'Enter a valid email address.' };
        // People never see this field. Programs that fill in every field do.
        if (form.get('website')) return { message: 'The account could not be created. Check your details and try again.' };
        let error;
        if (mode === 'register') {
          const username = parseUsername(form.get('username'));
          if (!username) return { message: 'Choose a username of 3 to 30 letters, numbers, dots or underscores, starting with a letter or number.' };
          const problem = passwordProblem(password, username);
          if (problem) return { message: problem };
          if (!await countAttempt('sign_up_network', await networkAddress())) return { message: 'Too many new accounts from this network. Wait an hour and try again.' };
          if (await emailTaken(email.data)) return { message: 'An account with this email already exists. Sign in instead.' };
          if (await emailForUsername(username)) return { message: 'That username is taken. Choose another.' };
          const signUp = await db.auth.signUp({ email: email.data, password: String(password),
            options: { data: { username }, emailRedirectTo: origin + '/auth/confirm' } });
          error = signUp.error;
          if (error?.code === 'user_already_exists' || error?.code === 'email_exists') return { message: 'An account with this email already exists. Sign in instead.' };
          if (error?.code === 'weak_password') return { message: 'Choose a stronger password.' };
          if (error?.code === 'signup_disabled') return { message: 'New accounts are turned off.' };
          // With email confirmation off in Supabase, the new account is signed in straight away.
          signedIn = !error && !!signUp.data.session;
          if (!signedIn) {
            jar.set(returnCookie, next, shortCookie(3600));
            jar.set(verifyCookie, email.data, shortCookie(3600));
          }
        } else if (process.env.TRACKER_WORKER_SERVICE_KEY && !await countAttempt('email_network', await networkAddress()).catch(() => true)) {
          return { message: 'Too many emails requested. Wait an hour and try again.' };
        } else if (mode === 'resend') {
          ({ error } = await db.auth.resend({ type: 'signup', email: email.data, options: { emailRedirectTo: origin + '/auth/confirm' } }));
          jar.set(returnCookie, next, shortCookie(3600));
          jar.set(verifyCookie, email.data, shortCookie(3600));
        } else if (mode === 'forgot') {
          ({ error } = await db.auth.resetPasswordForEmail(email.data, { redirectTo: origin + '/auth/confirm' }));
        } else {
          return { message: 'Choose a valid authentication action.' };
        }
        if (error?.status === 429) return { message: 'Wait before requesting another email.' };
        if (error && (!error.status || error.status >= 500)) return { message: unavailable };
        if (error && mode === 'register') return { message: 'The account could not be created. Check your details and try again.' };
        // Sign-up and resend both lead to the code screen, whether or not the address has an account waiting.
        if (!signedIn && (mode === 'register' || mode === 'resend')) destination = '/auth/verify?notice=sent';
        else if (!signedIn) return { ok: true, message: 'If this address is eligible, an email will arrive shortly. Wait before requesting another.' };
        else destination = next;
      }
    }
  } catch {
    return { message: unavailable };
  }
  redirect(destination);
}
