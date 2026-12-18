import { activeSemester, profileResponse } from '../../../../../contracts/accounts';
import { accountMutation, writeAccount } from '../../../../../server/account-http';

export function PUT(request: Request) {
  return accountMutation(request, activeSemester, (student, id, body, key) => writeAccount(student, id, 'active', key, body, profileResponse));
}
