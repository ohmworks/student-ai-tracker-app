import 'server-only';
import { createStudentClient } from './supabase';

export async function authenticatedStudent() {
  const db = await createStudentClient();
  const { data, error } = await db.auth.getUser();
  if (error && (!error.status || error.status >= 500)) throw error;
  if (!data.user?.email_confirmed_at || error) return null;
  const session = await db.rpc('account_session_live');
  if (session.error) throw session.error;
  if (session.data !== true) return null;
  return { db, user: data.user, userId: data.user.id };
}

export async function provisionProfile(student: NonNullable<Awaited<ReturnType<typeof authenticatedStudent>>>) {
  const { error } = await student.db.from('student_profiles')
    .upsert({ id: student.userId }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw error;
}
