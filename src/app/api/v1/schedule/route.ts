
import { scheduleMutation } from '../../../../contracts/schedule';
import { mutationResult } from '../../../../contracts/mutations';
import { accountMutation, limited } from '../../../../server/account-http';
import { success, failure } from '../../../../server/http';

export function POST(request: Request) {
  return accountMutation(request, scheduleMutation, async (student, id, body, key) => {
    const { data, error } = await student.db.rpc('academic_schedule_write', { request_key: key, body });
    if (error) {
      if (error.code === '42501') return failure('PERMISSION_DENIED', 'This workspace is unavailable to your account.', id);
      if (error.code === '23505') return failure('RESOURCE_CONFLICT', 'A class has already been scheduled at that time.', id);
      if (['40001', '40P01'].includes(error.code)) return failure('RESOURCE_CONFLICT', 'Another change is in progress. Retry shortly.', id);
      if (['23514', '23503', '23502', '22023', '22P02', '22007', '22008', '22003'].includes(error.code)) {
        const message = error.code === '23514' && /\.$/.test(error.message) ? error.message : 'Check the class details and try again.';
        return failure('VALIDATION_ERROR', message, id);
      }
      throw error;
    }
    switch (mutationResult.parse(data).status) {
      case 200: return success({ saved: true }, id);
      case 404: return failure('RESOURCE_NOT_FOUND', 'The semester or class is no longer available.', id);
      case 429: return limited(id);
      default: return failure('RESOURCE_CONFLICT', 'A class changed since you opened this page. Reload it before saving.', id);
    }
  });
}
