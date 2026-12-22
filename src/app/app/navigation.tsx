'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AuthForm } from '../auth/auth-form';
import { SessionWatch } from './session-watch';
import { BrandMark, Icon, type IconName } from './icons';

type Destination = { href: string; label: string; icon: IconName; scoped?: boolean };
const sections: { title: string; items: Destination[] }[] = [
  { title: 'Plan', items: [
    { href: '/app', label: 'Overview', icon: 'overview', scoped: true },
    { href: '/app/timetable', label: 'Timetable', icon: 'timetable', scoped: true },
    { href: '/app/leave', label: 'Leave planner', icon: 'leave', scoped: true },
  ] },
  { title: 'Track', items: [
    { href: '/app/attendance', label: 'Attendance', icon: 'attendance', scoped: true },
    { href: '/app/subjects', label: 'Subjects', icon: 'subjects', scoped: true },
  ] },
  { title: 'Study', items: [
    { href: '/app/deadlines', label: 'Deadlines', icon: 'deadlines', scoped: true },
    { href: '/app/planner', label: 'Study planner', icon: 'planner', scoped: true },
    { href: '/app/tutor', label: 'AI tutor', icon: 'tutor', scoped: true },
    { href: '/app/classroom', label: 'Classroom', icon: 'classroom', scoped: true },
  ] },
  { title: 'Account', items: [
    { href: '/app/inbox', label: 'Notifications', icon: 'inbox', scoped: true },
    { href: '/app/settings', label: 'Settings', icon: 'settings' },
    { href: '/app/security', label: 'Account security', icon: 'security' },
  ] },
];
const extraTitles: Record<string, [string, string]> = {
  '/app/onboarding': ['Plan', 'Semester setup'], '/app/timetable-import': ['Plan', 'Import timetable'],
};

function locate(pathname: string): [string, string] {
  for (const section of sections) {
    const item = section.items.find(entry => entry.href===pathname);
    if (item) return [section.title, item.label];
  }
  return extraTitles[pathname] ?? ['Workspace', 'Student Tracker'];
}

type Theme = 'light' | 'dark' | 'system';
function applyTheme(choice: Theme) {
  const dark = choice==='dark' || (choice==='system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.colorScheme = dark ? 'dark' : 'light';
}

function useTheme() {
  const [theme, setTheme] = useState<Theme>('system');
  const [resolved, setResolved] = useState<'light'|'dark'>('light');
  useEffect(() => {
    let saved: Theme = 'system';
    try { const value = localStorage.getItem('tracker-theme'); if (value==='light' || value==='dark') saved = value; } catch { /* Storage may be blocked. */ }
    setTheme(saved);
    setResolved(document.documentElement.dataset.theme==='dark' ? 'dark' : 'light');
    const media = matchMedia('(prefers-color-scheme: dark)');
    const follow = () => {
      let current: string | null = null;
      try { current = localStorage.getItem('tracker-theme'); } catch { /* Storage may be blocked. */ }
      if (current!=='light' && current!=='dark') { applyTheme('system'); setResolved(media.matches ? 'dark' : 'light'); }
    };
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, []);
  function choose(next: Theme) {
    try { if (next==='system') localStorage.removeItem('tracker-theme'); else localStorage.setItem('tracker-theme', next); } catch { /* Presentation-only. */ }
    applyTheme(next);
    setTheme(next);
    setResolved(document.documentElement.dataset.theme==='dark' ? 'dark' : 'light');
  }
  return { theme, resolved, choose };
}

type SemesterSummary = { id: string; name: string; starts_on: string; ends_on: string };

export function Navigation({ children, name, email, semesters = [], activeSemester }: {
  children: ReactNode; name: string; email?: string; semesters?: SemesterSummary[]; activeSemester?: string | null;
}) {
  const pathname = usePathname();
  const id = useSearchParams().get('semester_id');
  const query = id ? '?semester_id='+encodeURIComponent(id) : '';
  const [collapsed, setCollapsed] = useState(false);
  const { theme, resolved, choose } = useTheme();
  const menu = useRef<HTMLDetailsElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [section, page] = locate(pathname);
  const semester = semesters.find(item => item.id===(id ?? activeSemester)) ?? semesters.find(item => item.id===activeSemester) ?? semesters[0];

  useEffect(() => { setCollapsed(document.documentElement.dataset.sidebar==='collapsed'); }, []);
  useEffect(() => {
    function outside(event: MouseEvent) {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    }
    function escape(event: KeyboardEvent) {
      if (event.key==='Escape' && menu.current?.open) { menu.current.open = false; menu.current.querySelector('summary')?.focus(); }
    }
    document.addEventListener('click', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('click', outside); document.removeEventListener('keydown', escape); };
  }, []);
  useEffect(() => { if (menu.current) menu.current.open = false; }, [pathname]);
  // On the mobile bottom bar the destinations scroll sideways: keep the current one in view.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('a[aria-current]');
    if (!nav || !active || nav.scrollWidth<=nav.clientWidth) return;
    nav.scrollTo({ left: Math.max(0, active.offsetLeft-(nav.clientWidth-active.offsetWidth)/2) });
  }, [pathname]);

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    if (next) document.documentElement.dataset.sidebar = 'collapsed'; else delete document.documentElement.dataset.sidebar;
    try { localStorage.setItem('tracker-sidebar', next ? 'collapsed' : 'expanded'); } catch { /* Presentation-only. */ }
  }

  const initial = name.slice(0,1).toUpperCase();
  return <div className="workspace">
    <SessionWatch />
    <aside className="sidebar" aria-label="Sidebar">
      <div className="sidebar-head">
        <Link href={'/app'+query} className="brand" aria-label="Student Tracker home">
          <BrandMark />
          <span className="brand-text">Student Tracker</span>
        </Link>
      </div>
      <nav aria-label="Workspace" className="primary-nav" ref={navRef}>
        {sections.map(group => <div className="nav-group" key={group.title} role="group" aria-labelledby={'nav-'+group.title}>
          <p className="nav-section" id={'nav-'+group.title}>{group.title}</p>
          <ul>{group.items.map(item => <li key={item.href}>
            <Link href={item.href+(item.scoped ? query : '')} aria-current={pathname===item.href ? 'page' : undefined} data-tip={item.label}>
              <span className="nav-icon" aria-hidden="true"><Icon name={item.icon} /></span><span className="nav-label">{item.label}</span>
            </Link>
          </li>)}</ul>
        </div>)}
      </nav>
      <div className="sidebar-foot">
        <button type="button" className="sidebar-toggle" onClick={toggleSidebar} aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <span className="nav-icon" aria-hidden="true"><Icon name="collapse" /></span><span className="nav-label" aria-hidden="true">Collapse</span>
        </button>
      </div>
    </aside>
    <div className="workspace-body">
      <header className="topbar">
        <Link href={'/app'+query} className="brand topbar-brand" aria-label="Student Tracker home" tabIndex={-1}>
          <BrandMark />
        </Link>
        <div className="topbar-context">
          <p className="crumbs"><span className="crumb-section">{section}</span><span className="crumb-sep" aria-hidden="true">/</span>
            <span className="crumb-current">{page}</span></p>
          {semester && <p className="semester-chip" title={semester.name}><span className="sr-only">Semester: </span>{semester.name}</p>}
        </div>
        <div className="topbar-actions">
          <button type="button" className="icon-button" onClick={() => choose(resolved==='dark' ? 'light' : 'dark')}
            aria-label={resolved==='dark' ? 'Switch to light theme' : 'Switch to dark theme'} title={resolved==='dark' ? 'Light theme' : 'Dark theme'}>
            <Icon name={resolved==='dark' ? 'sun' : 'moon'} />
          </button>
          <details className="user-menu" ref={menu}>
            <summary aria-label={'Account menu for '+name}>
              <span className="avatar" aria-hidden="true">{initial}</span>
              <span className="user-name">{name}</span>
            </summary>
            <div className="menu-panel">
              <div className="identity"><span className="avatar" aria-hidden="true">{initial}</span>
                <div><strong>{name}</strong>{email && <small>{email}</small>}</div></div>
              <div className="menu-block" role="group" aria-label="Color theme">
                <p className="menu-label">Theme</p>
                <div className="theme-choices">{(['light','dark','system'] as const).map(option =>
                  <button key={option} type="button" aria-pressed={theme===option} onClick={() => choose(option)}>
                    <Icon name={option==='light' ? 'sun' : option==='dark' ? 'moon' : 'monitor'} size={16} />
                    {option[0].toUpperCase()+option.slice(1)}
                  </button>)}</div>
              </div>
              <div className="menu-block sign-out"><AuthForm mode="logout" /></div>
            </div>
          </details>
        </div>
      </header>
      <main id="main" className="workspace-main">{children}</main>
    </div>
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
