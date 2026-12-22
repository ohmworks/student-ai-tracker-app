import { studyMutation } from '../../../../contracts/study';
import { accountMutation, limited } from '../../../../server/account-http';
import { failure, success } from '../../../../server/http';
import { missingStudySchema, studyDb } from '../../../../server/block-b';

export function POST(request: Request) {
  return accountMutation(request, studyMutation, async (student, id, body, key) => {
    const { data, error } = await studyDb(student).rpc('block_b_mutate', { request_key: key, input: body });
    if (error?.code === '42501') return failure('PERMISSION_DENIED', 'Choose a published subject in this semester.', id);
    if (error && ['23514','23503','23502','22P02','22023','22007','22008','22003'].includes(error.code)) {
      const message = error.code === '23514' && /\.$/.test(error.message)
        ? error.message : 'Check the supplied times and fields, then try again.';
      return failure('VALIDATION_ERROR', message, id);
    }
    if (error && missingStudySchema(error.code)) return failure('EXTERNAL_SERVICE_UNAVAILABLE', 'This feature needs the latest database update. Apply the migrations first.', id);
    if (error) throw error;
    const result = data as { status?: number };
    if (result.status === 409) return failure('RESOURCE_CONFLICT', 'The import was already activated or changed. Reload before retrying.', id);
    if (result.status === 404) return failure('RESOURCE_NOT_FOUND', 'This item is no longer available.', id);
    if (result.status === 429) return limited(id);
    return success({ saved: true }, id);
  });
}
