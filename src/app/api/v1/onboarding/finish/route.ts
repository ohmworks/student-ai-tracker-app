import { finishRequest, finishResponse } from '../../../../../contracts/onboarding';
import { mutationResult } from '../../../../../contracts/mutations';
import { accountMutation, limited } from '../../../../../server/account-http';
import { success, failure } from '../../../../../server/http';
export function POST(request:Request){
 return accountMutation(request,finishRequest,async(student,id,body,key)=>{
  const {data:raw,error}=await student.db.rpc('onboarding_finish',{request_key:key,body});
  if(error){
   if(error.code==='42501')return failure('PERMISSION_DENIED','One of these records is not available to your account.',id);
   if(['23514','23505','23503','23502','22023','22P02','22007','22008','22003'].includes(error.code))
    return failure('VALIDATION_ERROR','Review subjects, policies, exceptions and opening totals. Existing subjects and balances cannot be removed here; published counting rules and historical dates cannot be rewritten. Your draft is safe.',id);
   if(['40001','40P01'].includes(error.code))return failure('RESOURCE_CONFLICT','Another update is in progress. Retry Finish.',id);
   throw error;
  }
  const data=mutationResult.parse(raw);
  if(data.status===200)return success(finishResponse.parse(data.data),id);
  if(data.status===429)return limited(id);
  if(data.status===404)return failure('RESOURCE_NOT_FOUND','Draft or semester is unavailable.',id);
  return failure('RESOURCE_CONFLICT','Your draft or semester changed. Reload the latest version before publishing.',id);
 });
}
