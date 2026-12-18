import { classroomMutation, type Classroom } from '../../../../contracts/study';
import { accountMutation, type Student } from '../../../../server/account-http';
import { classroomConfigured, studyDb, studyService } from '../../../../server/block-b';
import { googleConsent, revokeGoogle } from '../../../../server/classroom';
import { failure, success } from '../../../../server/http';
import { syncClassroomNow } from '../../../../server/study-worker';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Sync inline and report the outcome; a worker-side failure still leaves the job for the scheduler.
async function syncNow(student: Student, force: boolean) {
  const run = await syncClassroomNow(student.userId, force).catch(() => ({ ran: false, code: 'google_unavailable' }));
  const { data } = await studyDb(student).rpc('block_b_classroom_view');
  const view = data as Classroom | null;
  return { saved: true, ran: run.ran, sync_status: view?.sync_status ?? null, error_code: view?.error_code ?? run.code };
}

export function POST(request: Request) {
  return accountMutation(request,classroomMutation,async (student,id,body) => {
    if (!classroomConfigured() && body.operation !== 'disconnect') {
      return failure('EXTERNAL_SERVICE_UNAVAILABLE','Google Classroom is unavailable until it is configured.',id);
    }
    const db = studyDb(student);
    if (body.operation === 'connect') {
      const consent = googleConsent();
      const { data,error } = await db.rpc('block_b_oauth',{ digest_value:consent.digest, verifier_value:consent.verifier });
      if (error) throw error;
      return data ? success({ url:consent.url },id) : failure('RATE_LIMITED','Too many connect attempts.',id);
    }
    if (body.operation === 'disconnect') {
      const { data,error } = await studyService().rpc('block_b_classroom_connect',{ student:student.userId,google_id:null,encrypted:null });
      if (error) throw error;
      if (typeof data === 'string') await revokeGoogle(data,student.userId).catch(() => {});
      return success({ saved:true },id);
    }
    if (body.operation === 'sync') return success(await syncNow(student,false),id);
    const rows = body.operation === 'map_many' ? body.mappings
      : body.operation === 'map' ? [{ external_course:body.external_course, course_id:body.course_id }] : [null];
    for (const row of rows) {
      const { data,error } = await db.rpc('block_b_classroom_manage', {
        action: row ? 'map' : 'refresh', external_course_id:row?.external_course ?? null, local_course:row?.course_id ?? null,
      });
      if (error?.code === '42501') return failure('PERMISSION_DENIED','Choose an available Classroom course and published subject.',id);
      if (error) throw error;
      if (!data) return failure('RESOURCE_CONFLICT',row
        ? 'Classroom allows up to 10 mapped courses. Reconnect Classroom if it needs attention.'
        : 'Reconnect Classroom or wait before refreshing again.',id);
    }
    return success(await syncNow(student,body.operation === 'refresh'),id);
  });
}
