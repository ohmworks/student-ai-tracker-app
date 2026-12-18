import type { ReactNode } from 'react';
import Link from 'next/link';
import { SemesterPicker } from './navigation';

export const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function academicLink(path: string, semesterId: string, more?: Record<string,string>) {
  return path+'?'+new URLSearchParams({ semester_id: semesterId, ...more });
}

export function prettyDate(date: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(new Date(date+'T12:00:00Z'));
}

export function classTime(instant: string, zone: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant));
}

export function shiftDate(date: string, amount: number) {
  const value = new Date(date+'T12:00:00Z');
  value.setUTCDate(value.getUTCDate()+amount);
  return value.toISOString().slice(0,10);
}

export function percentage(value: number | null) {
  return value===null ? '—' : new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(value)+'%';
}

export function PageHeader({ title, description, semesters = [], active, action, eyebrow }: {
  title: string; description?: string; semesters?: { id: string; name: string }[]; active?: string; action?: ReactNode; eyebrow?: string;
}) {
  return <header className="page-header">
    <div className="page-heading">{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p>{description}</p>}</div>
    {(semesters.length>0 || action) && <div className="page-actions"><SemesterPicker semesters={semesters} active={active} />{action}</div>}
  </header>;
}

/** Lightweight decorative illustration for empty states. */
export function EmptyArt({ kind = 'list' }: { kind?: 'list' | 'calendar' | 'chart' }) {
  return <svg className="empty-art" viewBox="0 0 120 84" aria-hidden="true" focusable="false">
    <rect x="10" y="10" width="100" height="64" rx="12" className="art-surface" />
    {kind==='calendar' ? <>
      <path d="M10 28h100" className="art-line" />
      {[0,1,2,3,4].map(i => <rect key={i} x={20+i*18} y="38" width="12" height="10" rx="3" className={i===2 ? 'art-accent-fill' : 'art-block'} />)}
      {[0,1,2].map(i => <rect key={i} x={20+i*18} y="54" width="12" height="10" rx="3" className="art-block" />)}
    </> : kind==='chart' ? <>
      {[22,34,18,40,28].map((h,i) => <rect key={i} x={24+i*16} y={64-h} width="9" height={h} rx="3" className={i===3 ? 'art-accent-fill' : 'art-block'} />)}
    </> : <>
      {[0,1,2].map(i => <g key={i}><circle cx="26" cy={28+i*16} r="4" className={i===0 ? 'art-accent-fill' : 'art-block'} />
        <rect x="36" y={25+i*16} width={i===0 ? 56 : 44-i*6} height="6" rx="3" className="art-block" /></g>)}
    </>}
  </svg>;
}

export function Empty({ title, children, action, art }: { title: string; children: ReactNode; action?: ReactNode; art?: 'list' | 'calendar' | 'chart' }) {
  return <div className="empty"><EmptyArt kind={art} /><strong>{title}</strong><p>{children}</p>{action}</div>;
}

export function MissingSemester({ title, semesters }: { title: string; semesters: { id: string; name: string }[] }) {
  return <><PageHeader title={title} semesters={semesters} /><section className="card">
    <Empty title={semesters.length ? 'Choose a semester' : 'Set up your first semester'} art="calendar"
      action={<Link href="/app/onboarding" className="button primary">Set up a semester</Link>}>
      Publish your subjects and attendance rules to start building a timetable.
    </Empty>
  </section></>;
}

export type Tone = 'neutral'|'positive'|'negative'|'warning'|'accent';
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={'badge '+tone}>{children}</span>;
}

/**
 * Radial progress meter. Purely visual: callers render the value as text alongside it,
 * so the chart always has an equivalent text representation.
 */
export function Ring({ value, target, tone = 'accent', size = 64 }: { value: number | null; target?: number; tone?: Tone; size?: number }) {
  const radius = 15.5, circumference = 2*Math.PI*radius;
  const filled = value===null ? 0 : Math.max(0, Math.min(100, value));
  const marker = target===undefined ? null : Math.max(0, Math.min(100, target));
  return <svg className={'meter-ring '+tone} width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" focusable="false">
    <circle cx="18" cy="18" r={radius} className="ring-track" />
    <circle cx="18" cy="18" r={radius} className="ring-value" strokeDasharray={`${filled/100*circumference} ${circumference}`} />
    {marker!==null && <line x1="18" y1="0.8" x2="18" y2="5.2" className="ring-target" transform={`rotate(${marker*3.6} 18 18)`} />}
  </svg>;
}

/** Horizontal meter with an optional target tick. Decorative; pair with visible text. */
export function Bar({ value, target, tone = 'accent' }: { value: number | null; target?: number; tone?: Tone }) {
  const filled = value===null ? 0 : Math.max(0, Math.min(100, value));
  return <span className={'bar '+tone} aria-hidden="true">
    <span className="bar-fill" style={{ inlineSize: filled+'%' }} />
    {target!==undefined && <span className="bar-target" style={{ insetInlineStart: Math.max(0, Math.min(100, target))+'%' }} />}
  </span>;
}

export function classState(lecture: { status: string; attendance?: string; starts_at: string }, now: string) {
  if (lecture.status==='cancelled') return { label: 'Cancelled', tone: 'neutral' } as const;
  if (lecture.status==='rescheduled') return { label: 'Rescheduled', tone: 'accent' } as const;
  if (lecture.attendance==='present') return { label: 'Present', tone: 'positive' } as const;
  if (lecture.attendance==='absent') return { label: 'Absent', tone: 'negative' } as const;
  if (lecture.status==='held') return { label: 'Held · unrecorded', tone: 'warning' } as const;
  return Date.parse(lecture.starts_at)<=Date.parse(now)
    ? { label: 'Unrecorded', tone: 'warning' } as const
    : { label: 'Scheduled', tone: 'accent' } as const;
}

export function ClassBadge({ lecture, now }: { lecture: Parameters<typeof classState>[0]; now: string }) {
  const { label, tone } = classState(lecture,now);
  return <Badge tone={tone}>{label}</Badge>;
}

export function ScheduleUnavailable() {
  return <div className="card callout warning" role="status">Scheduling and attendance require the latest workspace database update.</div>;
}
