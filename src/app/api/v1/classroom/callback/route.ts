import { appOrigin } from '../../../../../auth-policy';
import { authenticatedStudent } from '../../../../../server/auth';
import { classroomConfigured, studyDb, studyService } from '../../../../../server/block-b';
import { exchangeGoogle, stateDigest } from '../../../../../server/classroom';
import { ProviderError } from '../../../../../server/ai-provider';

export async function GET(request: Request) {
  const target = new URL('/app/classroom',appOrigin());
  const params = new URL(request.url).searchParams;
  const state = params.get('state');
  const code = params.get('code');
  let status = 'expired';
  try {
    const student = await authenticatedStudent();
    if (student && state && /^[\w-]{43}$/.test(state) && classroomConfigured()) {
      const proof = await studyDb(student).rpc('block_b_oauth',{ digest_value:stateDigest(state) });
      if (typeof proof.data === 'string') {
        if (params.has('error')) status = 'denied';
        else if (code && code.length<=2048) {
          const grant = await exchangeGoogle(code,proof.data,student.userId);
          const { error } = await studyService().rpc('block_b_classroom_connect',
            { student:student.userId,google_id:grant.subject,encrypted:grant.encrypted });
          if (error) throw error;
          status = 'connected';
        }
      }
    }
  } catch (error) {
    status = error instanceof ProviderError && (error.code === 'google_scope' || error.code === 'google_api_disabled')
      ? error.code.replace('google_','') : 'failed';
  }
  target.searchParams.set('result',status);
  return new Response(null,{ status:303,headers:{ Location:target.href,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer' } });
}
