import 'server-only';
import { createHash } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { appOrigin } from '../auth-policy';
import { createStudentClient } from './supabase';

export const recoveryCookie = 'tracker-recovery';
export const returnCookie = 'tracker-return';
/** The address waiting for its sign-up code, so the code screen can fill it in. Only sent to /auth pages. */
export const verifyCookie = 'tracker-verify';

export const shortCookie = (maxAge: number) => ({
  httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production',
  path: '/auth', maxAge,
});

export async function validActionOrigin() {
  return (await headers()).get('origin') === appOrigin();
}

export function tokenDigest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function recoveryClient() {
  const db = await createStudentClient();
  const { data } = await db.auth.getSession();
  const marker = (await cookies()).get(recoveryCookie)?.value;
  if (!marker || !data.session || marker !== tokenDigest(data.session.access_token)) return null;
  const verified = await db.auth.getUser();
  return !verified.error && verified.data.user ? db : null;
}
