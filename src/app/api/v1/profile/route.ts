import { profilePatch } from '../../../../contracts/schemas';
import { profileResponse } from '../../../../contracts/accounts';
import { accountMutation, accountRequest, writeAccount } from '../../../../server/account-http';
import { provisionProfile } from '../../../../server/auth';
import { success } from '../../../../server/http';

export function GET() {
  return accountRequest(async (student, requestId) => {
    await provisionProfile(student);
    const { data, error } = await student.db.from('student_profiles').select('*').eq('id', student.userId).single();
    if (error) throw error;
    return success(profileResponse.parse(data), requestId);
  });
}

export function PATCH(request: Request) {
  return accountMutation(request, profilePatch, (student, id, body, key) => writeAccount(student, id, 'profile', key, body, profileResponse));
}
