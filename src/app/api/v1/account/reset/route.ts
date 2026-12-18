import { resetConfirmation, resetResponse } from '../../../../../contracts/accounts';
import { accountLimit, accountMutation } from '../../../../../server/account-http';
import { studyService } from '../../../../../server/block-b';
import { revokeGoogle } from '../../../../../server/classroom';
import { failure, success } from '../../../../../server/http';

// Clears every semester, subject, class, attendance mark, task, document, study session,
// tutor turn, notification and Classroom link of the signed-in student. The sign-in and
// profile remain so a new semester can be set up immediately.
export function POST(request: Request) {
  return accountMutation(request, resetConfirmation, async (student, id, body) => {
    const throttled = await accountLimit(student, id, 'sensitive');
    if (throttled) return throttled;
    let classroomToken: string | null = null;
    if (process.env.TRACKER_WORKER_SERVICE_KEY) {
      try {
        // Same path as Classroom disconnect: removes the connection and returns the sealed token.
        const { data } = await studyService().rpc('block_b_classroom_connect', { student:student.userId, google_id:null, encrypted:null });
        if (typeof data === 'string') classroomToken = data;
      } catch { /* The reset below still removes the connection row. */ }
    }
    const { data, error } = await student.db.rpc('account_reset', { confirmation: body.confirmation });
    if (error?.code === '42501') return failure('UNAUTHENTICATED', 'Your session ended. Sign in again.', id);
    if (error?.code === '42883' || error?.code === 'PGRST202') return failure('EXTERNAL_SERVICE_UNAVAILABLE', 'Workspace reset is not available until the database is updated.', id);
    if (error) throw error;
    if (classroomToken && process.env.TRACKER_CLASSROOM_TOKEN_KEY) await revokeGoogle(classroomToken, student.userId).catch(() => {});
    return success(resetResponse.parse({ reset: true, removed: data }), id);
  });
}
