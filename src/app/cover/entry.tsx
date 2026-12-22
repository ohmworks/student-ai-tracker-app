import type { ReactNode } from 'react';
import { BrandMark } from '../app/icons';
import { EntryCopy, EntryLink } from './motion';
import { Register } from './register';

/** One surface for the cover and every account screen: brand, a changing column of copy, and the register that stays put. */
export function EntryFrame({ cover = false, children }: { cover?: boolean; children: ReactNode }) {
  const brand = <><BrandMark /><span className="brand-text">Student Tracker</span></>;
  return <main id="main" className={cover ? 'entry entry-cover' : 'entry'}>
    <div className="entry-brand">{cover ? <span className="brand">{brand}</span> : <EntryLink href="/" className="brand">{brand}</EntryLink>}</div>
    <EntryCopy>{children}</EntryCopy>
    <p className="entry-foot">Your records stay in your account</p>
    <div className="entry-visual" aria-hidden="true"><Register /></div>
  </main>;
}
