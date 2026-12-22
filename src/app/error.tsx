'use client';

import { BrandMark } from './app/icons';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main id="main" className="shell state-page">
    <div className="state-card card">
      <BrandMark />
      <h1>This page did not load</h1>
      <p>Your saved records are unaffected. Try again, and reload the browser if it keeps happening.</p>
      <button className="primary" onClick={reset}>Try again</button>
    </div>
  </main>;
}
