import { accountDeletionEnabled, supabaseConnection } from '../../../../../server/environment';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { deletionChallengeResponse, deletionCode, deletionResponse, emptyBody } from '../../../../../contracts/accounts';
import { accountLimit, accountMutation } from '../../../../../server/account-http';
import { studyService } from '../../../../../server/block-b';
import { revokeGoogle } from '../../../../../server/classroom';
import { failure, success } from '../../../../../server/http';

const challenge = 'tracker-erasure';
const path = '/api/v1/account/deletion';
function configuration() {
  const { url, key } = supabaseConnection();
  const admin = process.env.SUPABASE_ACCOUNT_ADMIN_KEY;
  if (!url || !key || !admin) throw new Error('Account erasure is not configured');
  return { url, key, admin };
}

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export function POST(request: Request) {
  return accountMutation(request, emptyBody, async (student, id) => {
    if (!accountDeletionEnabled()) return failure('EXTERNAL_SERVICE_UNAVAILABLE', 'Account deletion email is unavailable in this workspace.', id);
    const { url, key } = configuration();
    if (!student.user.email || !student.user.email_confirmed_at) return failure('PERMISSION_DENIED', 'A verified email is required.', id);
    const throttled = await accountLimit(student, id, 'sensitive');
    if (throttled) return throttled;
    const { error } = await createClient(url, key, options).auth.signInWithOtp({
      email: student.user.email, options: { shouldCreateUser: false },
    });
    if (error?.status === 429) return failure('RATE_LIMITED', 'Wait before requesting a new code.', id, 429, { 'Retry-After': '60' });
    if (error) throw error;
    (await cookies()).set(challenge, student.userId, {
      path, maxAge: 600, httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production',
    });
    return success(deletionChallengeResponse.parse({ sent: true }), id);
  });
}

export function DELETE(request: Request) {
  return accountMutation(request, deletionCode, async (student, id, body) => {
    if (!accountDeletionEnabled()) return failure('EXTERNAL_SERVICE_UNAVAILABLE', 'Account deletion email is unavailable in this workspace.', id);
    const { url, key, admin } = configuration();
    const jar = await cookies();
    if (jar.get(challenge)?.value !== student.userId || !student.user.email || !student.user.email_confirmed_at) {
      return failure('PERMISSION_DENIED', 'Request a new code before deleting your account.', id);
    }
    const throttled = await accountLimit(student, id, 'sensitive');
    if (throttled) return throttled;
    const verifier = createClient(url, key, options);
    const proof = await verifier.auth.verifyOtp({ type: 'email', email: student.user.email, token: body.code });
    if (proof.error || proof.data.user?.id !== student.userId || !proof.data.session) {
      return failure('PERMISSION_DENIED', 'The code was invalid or expired. Request a new one if needed.', id);
    }
    let classroomToken: string | null = null;
    if (process.env.TRACKER_WORKER_SERVICE_KEY && process.env.TRACKER_CLASSROOM_TOKEN_KEY) {
      try {
        const credential = await studyService().rpc('block_b_classroom_credential', { student:student.userId });
        if (typeof credential.data === 'string') classroomToken = credential.data;
      } catch { /* Local erasure still proceeds if Google configuration has been removed. */ }
    }
    const deletion = await createClient(url, admin, options).auth.admin.deleteUser(student.userId, false);
    if (deletion.error && deletion.error.code !== 'user_not_found') {
      await verifier.auth.signOut({ scope: 'local' }).catch(() => {});
      return failure('PROCESSING_FAILED', 'Deletion could not be confirmed. Request a new code before retrying.', id);
    }
    if (classroomToken) await revokeGoogle(classroomToken,student.userId).catch(() => {});
    jar.set(challenge, '', { path, maxAge: 0 });
    await student.db.auth.signOut({ scope: 'local' }).catch(() => {});
    // Hard deletion already invalidated the identity. Clear any remaining SSR chunks
    // even if the follow-up Auth request failed.
    const storageKey = 'sb-' + new URL(url).hostname.split('.')[0] + '-auth-token';
    for (const cookie of jar.getAll()) {
      if (cookie.name === storageKey || cookie.name.startsWith(storageKey + '.')) jar.delete(cookie.name);
    }
    return success(deletionResponse.parse({ deleted: true }), id);
  });
}


