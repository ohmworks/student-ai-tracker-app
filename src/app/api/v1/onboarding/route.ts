import { z } from 'zod';
import { draftSave, draftResponse, onboardingContext } from '../../../../contracts/onboarding';
import { uuid } from '../../../../contracts/schemas';
import { mutationResult } from '../../../../contracts/mutations';
import { accountMutation, accountRequest, limited } from '../../../../server/account-http';
import { success, failure } from '../../../../server/http';
export function GET(request:Request) {
  return accountRequest(async(student,id)=>{
    const params=new URL(request.url).searchParams;
    if(params.has('semester_id')) {
      const parsed=uuid.safeParse(params.get('semester_id'));
      if(!parsed.success||params.size!==1)return failure('VALIDATION_ERROR','Choose a valid semester.',id);
      const {data,error}=await student.db.rpc('onboarding_context',{semester:parsed.data});
      if(error)throw error;
      if(!data)return failure('RESOURCE_NOT_FOUND','Semester not found.',id);
      return success(onboardingContext.parse(data),id);
    }
    if(params.size)return failure('VALIDATION_ERROR','Invalid onboarding query.',id);
    const {data,error}=await student.db.from('onboarding_drafts').select('*').eq('owner_id',student.userId).eq('status','draft').order('updated_at',{ascending:false}).limit(1);
    if(error) throw error;
    return success(z.array(draftResponse).parse(data)[0]??null,id);
  });
}
export function PUT(request: Request) {
  return accountMutation(request,draftSave,async(student,id,body,key)=>{
    const {data:raw,error}=await student.db.rpc('onboarding_save',{request_key:key,body});
    if(error && ['23514','22023','22P02','23503'].includes(error.code)) return failure('VALIDATION_ERROR','Check your draft fields and semester selection.',id);
    if(error) throw error;
    const data=mutationResult.parse(raw);
    if(data.status===200) return success(draftResponse.parse(data.data),id);
    if(data.status===429) return limited(id);
    if(data.status===404) return failure('RESOURCE_NOT_FOUND','This semester is unavailable.',id);
    return failure('RESOURCE_CONFLICT','A newer draft or semester update exists. Reload to resume it; your unsaved edits remain here.',id);
  });
}
