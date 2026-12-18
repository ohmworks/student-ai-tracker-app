
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { safeReturn } from '../../../auth-policy';
import { authenticatedStudent } from '../../../server/auth';
import { recoveryClient } from '../../../server/auth-flow';
import { openAuthEnabled } from '../../../server/environment';
import { AuthForm } from '../auth-form';
import { SessionEnded } from '../../app/session-watch';
import { Icon } from '../../app/icons';

export const dynamic = 'force-dynamic';
export const metadata = { referrer: 'no-referrer' as const };
const titles = { login:'Sign in',register:'Create your account',resend:'Verify your email',forgot:'Recover your account',reset:'Reset your password',confirm:'Confirm your email link' };
const notices: Record<string,string> = { deleted:'Your account was deleted.',callback:'Google sign-in did not finish. Start again from this page.',
  reset:'Password updated. Sign in with your new password.','signed-out':'You signed out of this browser session.' };

export default async function AuthPage({ params, searchParams }: {
  params: Promise<{ screen: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { screen } = await params;
  if (!Object.hasOwn(titles,screen)) notFound();
  const query = await searchParams;
  const next = safeReturn(query.next);
  const open = openAuthEnabled();
  if (!open && screen!=='login') redirect('/auth/login?next='+encodeURIComponent(next));
  if (screen==='login' || screen==='register') {
    const student = await authenticatedStudent().catch(()=>null);
    if (student) redirect(next);
  }
  const resetReady = screen!=='reset' || await recoveryClient().catch(()=>null);
  const validLink = screen!=='confirm' || (typeof query.token_hash==='string' &&
    /^[a-zA-Z0-9_-]{16,256}$/.test(query.token_hash) && (query.type==='email' || query.type==='recovery'));
  const brand = <><span className="brand-mark" aria-hidden="true"><Icon name="spark" size={18} /></span><span>Student Tracker</span></>;
  return <main id="main" className="auth-page">
    {screen==='login' && ['signed-out','reset','deleted'].includes(String(query.notice)) && <SessionEnded />}
    <aside className="auth-aside">
      <div className="brand">{brand}</div>
      <div className="auth-pitch"><h2>Plan classes and track attendance</h2><p>See what’s scheduled and check how taking leave would affect your attendance targets.</p>
        <ul className="auth-features">
          <li><Icon name="timetable" /><span>Weekly timetable and dated agenda</span></li>
          <li><Icon name="attendance" /><span>Attendance health against every target</span></li>
          <li><Icon name="tutor" /><span>Study planner and notes-grounded tutor</span></li>
        </ul>
      </div>
      <div className="auth-preview" aria-hidden="true">
        <div className="preview-row"><span className="preview-ring" style={{ ['--value' as string]: '82%' }} /><span><b /><i /></span></div>
        <div className="preview-row"><span className="preview-ring warn" style={{ ['--value' as string]: '68%' }} /><span><b /><i /></span></div>
        <div className="preview-row"><span className="preview-ring" style={{ ['--value' as string]: '91%' }} /><span><b /><i /></span></div>
      </div>
      <p className="auth-foot">Private by default · Your records stay in your account</p>
    </aside>
    <div className="auth-content">
      <div className="brand auth-brand-mobile">{brand}</div>
      <h1>{titles[screen as keyof typeof titles]}</h1>
      {screen==='login' && <p>{open?'Sign in to your academic workspace.':'Use the student account provided for your college demo.'}</p>}
      <div className="card auth-card">
        {typeof query.notice==='string' && Object.hasOwn(notices,query.notice) && <p className="notice success" role="status">{notices[query.notice]}</p>}
        {screen==='confirm' && validLink && <p>Continue only if you requested this email.</p>}
        {resetReady && validLink
          ? <AuthForm mode={screen} next={next} token={screen==='confirm' && typeof query.token_hash==='string' ? query.token_hash : undefined}
            type={typeof query.type==='string' ? query.type : undefined} />
          : <p role="alert">This link is invalid or has expired. Request a new email below.</p>}
        {open && screen==='login' && <AuthForm mode="google" next={next} />}
        {open && <nav aria-label="Account help" className="account-nav">
          {Object.entries({login:'Sign in',register:'Create an account',resend:'Verify email',forgot:'Forgot password?'}).filter(([key])=>key!==screen)
            .map(([key,label])=><Link key={key} href={'/auth/'+key+'?next='+encodeURIComponent(next)}>{label}</Link>)}
        </nav>}
      </div>
    </div>
  </main>;
}
