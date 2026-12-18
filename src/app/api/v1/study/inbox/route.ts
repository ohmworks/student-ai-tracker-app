import { inboxMutation } from '../../../../../contracts/study';
import { accountMutation } from '../../../../../server/account-http';
import { pushPublicKey, studyDb } from '../../../../../server/block-b';
import { failure, success } from '../../../../../server/http';

export function POST(request: Request) {
  return accountMutation(request,inboxMutation,async (student,id,body) => {
    if (body.operation === 'subscribe' && !pushPublicKey()) return failure('EXTERNAL_SERVICE_UNAVAILABLE','Browser push is unavailable.',id);
    const { data,error } = await studyDb(student).rpc('block_b_inbox_manage',{ input:body });
    if (error && ['23514','22007','22023'].includes(error.code)) return failure('VALIDATION_ERROR','Check your settings and browser support.',id);
    if (error) throw error;
    return data ? success({saved:true},id) : failure('RESOURCE_CONFLICT','This change could not be applied.',id);
  });
}
