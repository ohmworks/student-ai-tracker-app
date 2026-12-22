import type { ReactNode } from 'react';
import type { Viewport } from 'next';
import './globals.css';

export const metadata = {
  title: { default: 'Student Tracker', template: '%s · Student Tracker' },
  description: 'A private workspace for your timetable, attendance against each subject’s target, deadlines and study plans.',
};
export const viewport: Viewport = {
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#fafafa' }, { media: '(prefers-color-scheme: dark)', color: '#141415' }],
};

// Runs before first paint so the saved theme and sidebar width apply without a flash. Presentation-only storage.
const preferences = `(function(){try{var d=document.documentElement,t=localStorage.getItem('tracker-theme');
if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';d.dataset.theme=t;d.style.colorScheme=t;
if(localStorage.getItem('tracker-sidebar')==='collapsed')d.dataset.sidebar='collapsed';}catch(e){}})();`;

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: preferences }} /></head>
    <body><a className="skip" href="#main">Skip to content</a>{children}</body>
  </html>;
}
