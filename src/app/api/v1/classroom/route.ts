import { classroomMutation } from '../../../../contracts/study';
import { accountMutation } from '../../../../server/account-http';
import { classroomConfigured, studyDb, studyService } from '../../../../server/block-b';
import { googleConsent, revokeGoogle } from '../../../../server/classroom';
import { failure, success } from '../../../../server/http';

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
    const { data,error } = await db.rpc('block_b_classroom_manage', {
      action: body.operation, external_course_id:body.operation === 'map' ? body.external_course : null,
      local_course:body.operation === 'map' ? body.course_id : null,
    });
    if (error?.code === '42501') return failure('PERMISSION_DENIED','Choose an available Classroom course and published subject.',id);
    if (error) throw error;
    return data ? success({saved:true},id) : failure('RESOURCE_CONFLICT','Reconnect Classroom or wait before refreshing again.',id);
  });
}
