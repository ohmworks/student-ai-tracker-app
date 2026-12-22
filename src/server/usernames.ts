import 'server-only';
import { studyService } from './block-b';

/** The email behind a username, or null when nobody has that name. Throws when the server key or migration 012 is missing. */
export async function emailForUsername(username: string): Promise<string | null> {
  const { data, error } = await studyService().rpc('account_sign_in_email', { name: username });
  if (error) throw error;
  return data;
}
