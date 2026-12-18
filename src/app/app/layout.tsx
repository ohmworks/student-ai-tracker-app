
import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { safeReturn } from '../../auth-policy';
import { provisionProfile } from '../../server/auth';
import { getStudent } from '../../server/workspace';
import { Navigation } from './navigation';

export const dynamic = 'force-dynamic';
export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  let student;
  try {
    student = await getStudent();
    if (student) await provisionProfile(student);
  } catch {
    return <main id="main" className="shell"><h1>Workspace unavailable</h1><p role="alert">Account services could not be reached.</p><a href="/app">Try again</a></main>;
  }
  if (!student) {
    const next = safeReturn((await headers()).get('x-tracker-return'));
    redirect('/auth/login?next=' + encodeURIComponent(next));
  }
  return <Navigation name={student.user.email?.split('@')[0] || 'Student'}>{children}</Navigation>;
}
