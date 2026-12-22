import { redirect } from 'next/navigation';
import { authenticatedStudent } from '../server/auth';
import { signUpEnabled } from '../server/environment';
import { EntryFrame } from './cover/entry';
import { EntryLink } from './cover/motion';

export const dynamic = 'force-dynamic';

export default async function CoverPage() {
  // Missing or unreachable account services still show the cover.
  const student = await authenticatedStudent().catch(() => null);
  if (student) redirect('/app');
  return <EntryFrame cover>
    <h1>See what a day off does to your attendance</h1>
    <p>A private workspace for your college timetable, attendance against each subject’s target, deadlines and study plan, with a tutor that answers from your own notes.</p>
    <div className="entry-actions">
      <EntryLink href="/auth/login" className="button primary">Sign in</EntryLink>
      {signUpEnabled() && <EntryLink href="/auth/register" className="button">Create an account</EntryLink>}
    </div>
  </EntryFrame>;
}
