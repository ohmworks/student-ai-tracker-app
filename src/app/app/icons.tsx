import type { ReactNode, SVGProps } from 'react';

// One line icon set on a 24px grid, drawn at 16 or 18px with a 1.5 stroke. Icons take the colour of their text role.
// Icons are decorative: callers keep visible or sr-only text.
const paths = {
  overview: <><rect x="3.5" y="3.5" width="7" height="8" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /><rect x="3.5" y="14.5" width="7" height="6" rx="1.5" /></>,
  timetable: <><rect x="3.5" y="4.5" width="17" height="16" rx="2" /><path d="M3.5 9.5h17M8 2.5v4M16 2.5v4M7.5 13.5h3M13.5 13.5h3M7.5 17h3" /></>,
  attendance: <><rect x="4" y="3.5" width="16" height="17" rx="2" /><path d="M8 8.5h8M8 12.5h4M13.5 16l1.5 1.5 3-3" /></>,
  subjects: <><path d="M4.5 5.5a2 2 0 0 1 2-2h13v14h-13a2 2 0 0 0-2 2z" /><path d="M4.5 19.5a2 2 0 0 0 2 2h13v-4M9 7.5h6" /></>,
  leave: <><path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5" /><path d="M12 7.5V12l3 2M16 3.5l4.5 4.5M20.5 3.5 16 8" /></>,
  deadlines: <><path d="M5.5 21V4M5.5 4.5h11l-2 4 2 4h-11" /></>,
  planner: <><path d="M4.5 19.5V6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v13.5" /><path d="M3 19.5h18M8.5 8.5h7M8.5 12h4.5" /></>,
  tutor: <><path d="M4.5 5.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H11l-4.5 4v-4h0a2 2 0 0 1-2-2z" /><path d="M8.5 8.5h7M8.5 11.5h4.5" /></>,
  classroom: <><rect x="3.5" y="4" width="17" height="12.5" rx="2" /><path d="M8 20.5h8M12 16.5v4M8.5 13a3.5 3.5 0 0 1 7 0" /><circle cx="12" cy="8.5" r="1.75" /></>,
  inbox: <><path d="M6.5 8.5a5.5 5.5 0 1 1 11 0c0 6.5 2.5 7.5 2.5 7.5H4s2.5-1 2.5-7.5" /><path d="M10.25 20a1.9 1.9 0 0 0 3.5 0" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  security: <><path d="M12 3 5 6v5.5c0 4.4 3 8.1 7 9.5 4-1.4 7-5.1 7-9.5V6z" /><path d="m9.5 12 1.75 1.75L14.75 10" /></>,
  collapse: <><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M9 3.5v17M15.5 10l-2 2 2 2" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  monitor: <><rect x="3.5" y="4" width="17" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
  chevron: <path d="m9 6 6 6-6 6" />,
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  'chevron-left': <path d="m15 6-6 6 6 6" />,
  arrow: <path d="M7 17 17 7M8.5 7H17v8.5" />,
  'arrow-right': <path d="M5 12h14M13 6l6 6-6 6" />,
  'arrow-left': <path d="M19 12H5M11 6l-6 6 6 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  logout: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" /></>,
  calendar: <><rect x="3.5" y="4.5" width="17" height="16" rx="2" /><path d="M3.5 9.5h17M8 2.5v4M16 2.5v4" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  upload: <><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></>,
  download: <><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></>,
  refresh: <><path d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9" /><path d="M18.5 3v4.5H14M5.5 21v-4.5H10" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></>,
  file: <><path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-10z" /><path d="M14 3.5v5h5M9 13h6M9 16.5h4" /></>,
  book: <><path d="M12 6.5c-1.6-1.4-4-2-7.5-2v13c3.5 0 5.9.6 7.5 2 1.6-1.4 4-2 7.5-2v-13c-3.5 0-5.9.6-7.5 2z" /><path d="M12 6.5v13" /></>,
  send: <><path d="M20.5 3.5 10 14" /><path d="m20.5 3.5-6.5 17-4-6.5-6.5-4z" /></>,
  trash: <><path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5l1-13" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  external: <><path d="M14 4.5h5.5V10M19.5 4.5 11 13" /><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" /></>,
  more: <><circle cx="5.5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="18.5" cy="12" r="1" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.75h.01" /></>,
  alert: <><path d="M12 3.5 2.5 20h19z" /><path d="M12 10v4M12 17h.01" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M16.5 6.5l2.5 2.5" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>,
  sync: <><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5" /><path d="M20 4v4.5h-4.5M4 20v-4.5h4.5" /></>,
  semester: <><path d="M4.5 4.5h15v15h-15z" /><path d="M4.5 9.5h15M9.5 9.5v10" /></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 16, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="icon" {...props}>{paths[name]}</svg>;
}

/**
 * Brand mark: a ruled register line with the ink tick, flat and in one colour.
 * The tick stroke uses var(--tick) through the .brand-mark .tick rule.
 */
export function BrandMark({ size = 20 }: { size?: number }) {
  return <svg className="brand-mark" width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false">
    <rect x="1.75" y="1.75" width="16.5" height="16.5" rx="4" stroke="currentColor" strokeWidth="1.5" />
    <path d="M5.5 13.5h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".35" />
    <path className="tick" d="M11.5 5.5v8" strokeWidth="2" strokeLinecap="round" />
  </svg>;
}

/** Product wordmark. Pass `sub` for a quiet second line. */
export function Brand({ sub, href }: { sub?: string; href?: string }) {
  const inner = <><BrandMark /><span className="brand-text">Student Tracker{sub && <small>{sub}</small>}</span></>;
  return href ? <a className="brand" href={href}>{inner}</a> : <span className="brand">{inner}</span>;
}
