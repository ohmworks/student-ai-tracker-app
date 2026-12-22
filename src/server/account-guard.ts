import 'server-only';
import { createHmac } from 'node:crypto';
import { headers } from 'next/headers';
import { studyService } from './block-b';

type Attempt = 'sign_in' | 'sign_in_network' | 'sign_up_network' | 'email_network';

/** The last hop is the address the host's own proxy saw, so a visitor cannot invent it. */
export async function networkAddress() {
  return (await headers()).get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
}

function digest(kind: Attempt, subject: string) {
  return createHmac('sha256', String(process.env.TRACKER_WORKER_SERVICE_KEY)).update(kind + '\0' + subject).digest('hex');
}

/** Counts one attempt. False means the limit in migration 013 is used up. Throws without the server key. */
export async function countAttempt(kind: Attempt, subject: string) {
  const { data, error } = await studyService().rpc('account_attempt', { kind, subject: digest(kind, subject) });
  if (error) throw error;
  return data === true;
}

export async function clearAttempts(kind: Attempt, subject: string) {
  await studyService().rpc('account_attempt', { kind, subject: digest(kind, subject), succeeded: true });
}

export async function emailTaken(address: string) {
  const { data, error } = await studyService().rpc('account_email_taken', { address });
  if (error) throw error;
  return data === true;
}
