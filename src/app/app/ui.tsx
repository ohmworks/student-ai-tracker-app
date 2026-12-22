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

export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  // Quiet by design: a title, one line and at most one action.
  return <div className="empty"><strong>{title}</strong><p>{children}</p>{action}</div>;
}

export function MissingSemester({ title, semesters }: { title: string; semesters: { id: string; name: string }[] }) {
  return <><PageHeader title={title} semesters={semesters} /><section className="card">
    <Empty title={semesters.length ? 'Choose a semester' : 'Set up your first semester'}
      action={<Link href="/app/onboarding" className="button primary">Set up a semester</Link>}>
      Publish your subjects and attendance rules to start building a timetable.
    </Empty>
  </section></>;
}

export type Tone = 'neutral'|'positive'|'negative'|'warning'|'accent';
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={'badge '+tone}>{children}</span>;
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
