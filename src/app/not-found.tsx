import Link from 'next/link';
import { BrandMark } from './app/icons';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return <main id="main" className="shell state-page">
    <div className="state-card card">
      <BrandMark />
      <h1>Page not found</h1>
      <p>The address may be mistyped, or the page has moved.</p>
      <Link href="/" className="button primary">Go to Student Tracker</Link>
    </div>
  </main>;
}
