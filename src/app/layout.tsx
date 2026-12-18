import type { ReactNode } from 'react';
import './globals.css';
export const metadata = { title: 'Student Academic Tracker', description: 'Private academic planning and deterministic attendance tracking.' };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><a className="skip" href="#main">Skip to content</a>{children}</body></html>;
}
