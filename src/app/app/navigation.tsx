
'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { AuthForm } from '../auth/auth-form';
import { SessionWatch } from './session-watch';

const destinations = [
  ['/app', 'Overview', '◫'],
  ['/app/timetable', 'Timetable', '▦'],
  ['/app/attendance', 'Attendance', '✓'],
  ['/app/subjects', 'Subjects', '▤'],
  ['/app/leave', 'Leave planner', '◷'],
  ['/app/deadlines', 'Deadlines', '◷'],
  ['/app/planner', 'Study planner', '▥'],
  ['/app/tutor', 'AI tutor', '◇'],
  ['/app/inbox', 'Notifications', '◉'],
  ['/app/settings', 'Settings', '⚙'],
] as const;

export function Navigation({ children, name }: { children: ReactNode; name: string }) {
  const pathname = usePathname();
  const id = useSearchParams().get('semester_id');
  const query = id ? '?semester_id='+encodeURIComponent(id) : '';
  return <div className="workspace">
    <SessionWatch />
    <aside className="sidebar">
      <Link href={'/app'+query} className="brand"><span className="brand-mark" aria-hidden="true">S</span><span>Student Tracker<small>Academic workspace</small></span></Link>
      <nav aria-label="Workspace" className="primary-nav">{destinations.map(([href,label,icon]) =>
        <Link key={href} href={href+(href==='/app/settings' ? '' : query)} aria-current={pathname===href?'page':undefined}>
          <span className="nav-icon" aria-hidden="true">{icon}</span><span>{label}</span>
        </Link>)}</nav>
      <div className="sidebar-account">
        <div className="identity"><span aria-hidden="true">{name.slice(0,1).toUpperCase()}</span><strong>{name}</strong></div>
        <Link href="/app/security" aria-current={pathname==='/app/security'?'page':undefined}>Account security</Link>
        <AuthForm mode="logout" />
      </div>
    </aside>
    <main id="main" className="workspace-main">{children}</main>
  </div>;
}

export function SemesterPicker({ semesters, active }: { semesters: { id: string; name: string }[]; active?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  if (!semesters.length) return null;
  return <label className="semester-picker"><span>Semester</span>
    <select aria-label="Semester" value={active ?? ''} onChange={event => router.push(pathname+'?semester_id='+encodeURIComponent(event.target.value))}>
      {!active && <option value="" disabled>Select a semester</option>}
      {semesters.map(semester => <option key={semester.id} value={semester.id}>{semester.name}</option>)}
    </select>
  </label>;
}
