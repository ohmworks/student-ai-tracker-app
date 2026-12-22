import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { safeReturn } from '../../auth-policy';
import { provisionProfile } from '../../server/auth';
import { getStudent, getWorkspaceIndex } from '../../server/workspace';
import { BrandMark } from './icons';
import { Navigation } from './navigation';

export const dynamic = 'force-dynamic';
export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  let student;
  try {
    student = await getStudent();
    if (student) await provisionProfile(student);
  } catch {
    return <main id="main" className="shell state-page"><div className="state-card card"><BrandMark /><h1>Workspace unavailable</h1>
      <p role="alert">Account services could not be reached.</p><a className="button primary" href="/app">Try again</a></div></main>;
  }
  if (!student) {
    const next = safeReturn((await headers()).get('x-tracker-return'));
    redirect('/auth/login?next=' + encodeURIComponent(next));
  }
  // Shell context only: the same cached index every workspace page already reads. Failures fall back to an empty context.
  const index = await getWorkspaceIndex().catch(() => null);
  const email = student.user.email ?? undefined;
  const name = index?.profile?.display_name?.trim() || email?.split('@')[0] || 'Student';
  const semesters = (index?.semesters ?? []).map(({ id, name, starts_on, ends_on }) => ({ id, name, starts_on, ends_on }));
  return <Navigation name={name} email={email} semesters={semesters} activeSemester={index?.profile?.active_semester_id ?? null}>{children}</Navigation>;
}
