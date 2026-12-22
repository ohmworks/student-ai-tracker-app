import { notFound, redirect } from 'next/navigation';
import { safeReturn } from '../../../auth-policy';
import { authenticatedStudent } from '../../../server/auth';
import { recoveryClient } from '../../../server/auth-flow';
import { emailLinksEnabled, openAuthEnabled, signUpEnabled } from '../../../server/environment';
import { AuthForm } from '../auth-form';
import { SessionEnded } from '../../app/session-watch';
import { EntryFrame } from '../../cover/entry';
import { EntryLink } from '../../cover/motion';

export const dynamic = 'force-dynamic';
const titles = { login:'Sign in',register:'Create your account',resend:'Verify your email',forgot:'Recover your account',reset:'Reset your password',confirm:'Confirm your email link' };
const notices: Record<string,string> = { deleted:'Your account was deleted.',callback:'Google sign-in did not finish. Start again from this page.',
  reset:'Password updated. Sign in with your new password.','signed-out':'You signed out of this browser session.' };

export async function generateMetadata({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  // Email links carry one-time tokens, so other sites never receive this address. `no-referrer` would also blank the
  // Origin header, and the server then rejects a sign-in submitted before the page's scripts have loaded.
  return { referrer: 'same-origin' as const, title: Object.hasOwn(titles,screen) ? titles[screen as keyof typeof titles] : undefined };
}

export default async function AuthPage({ params, searchParams }: {
  params: Promise<{ screen: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { screen } = await params;
  if (!Object.hasOwn(titles,screen)) notFound();
  const query = await searchParams;
  const next = safeReturn(query.next);
  const open = openAuthEnabled();
  const links = emailLinksEnabled();
  const signUp = signUpEnabled();
  if (screen!=='login' && !(screen==='register' ? signUp : links)) redirect('/auth/login?next='+encodeURIComponent(next));
  if (screen==='login' || screen==='register') {
    const student = await authenticatedStudent().catch(()=>null);
    if (student) redirect(next);
  }
  const resetReady = screen!=='reset' || await recoveryClient().catch(()=>null);
  const validLink = screen!=='confirm' || (typeof query.token_hash==='string' &&
    /^[a-zA-Z0-9_-]{16,256}$/.test(query.token_hash) && (query.type==='email' || query.type==='recovery'));
  return <EntryFrame>
    {screen==='login' && ['signed-out','reset','deleted'].includes(String(query.notice)) && <SessionEnded />}
    <h1>{titles[screen as keyof typeof titles]}</h1>
    {screen==='login' && <p>Use your email or username, and your password.</p>}
    {typeof query.notice==='string' && Object.hasOwn(notices,query.notice) &&
      <p className={query.notice==='callback'?'notice':'notice success'} role="status">{notices[query.notice]}</p>}
    {screen==='confirm' && validLink && <p>Continue only if you requested this email.</p>}
    {resetReady && validLink
      ? <AuthForm mode={screen} next={next} token={screen==='confirm' && typeof query.token_hash==='string' ? query.token_hash : undefined}
        type={typeof query.type==='string' ? query.type : undefined} />
      : <p role="alert">This link is invalid or has expired. Request a new email below.</p>}
    {open && screen==='login' && <AuthForm mode="google" next={next} />}
    {(links || signUp) && <nav aria-label="Account help" className="account-nav">
      {Object.entries({login:'Sign in',register:'Create an account',resend:'Verify email',forgot:'Forgot password?'}).filter(([key])=>key!==screen && (key==='login' || (key==='register' ? signUp : links)))
        .map(([key,label])=><EntryLink key={key} href={'/auth/'+key+'?next='+encodeURIComponent(next)}>{label}</EntryLink>)}
    </nav>}
  </EntryFrame>;
}
