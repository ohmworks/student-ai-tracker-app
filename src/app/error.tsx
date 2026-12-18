'use client';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main id="main" className="shell state-page">
    <div className="state-card card">
      <svg className="state-art" viewBox="0 0 120 90" aria-hidden="true" focusable="false">
        <rect x="14" y="14" width="92" height="62" rx="12" className="art-surface" />
        <path d="M14 32h92" className="art-line" /><circle cx="26" cy="23" r="3" className="art-dot" /><circle cx="36" cy="23" r="3" className="art-dot" />
        <path d="M60 44v12M60 63h.01" className="art-accent" />
      </svg>
      <h1>We couldn’t load this page</h1>
      <p>Please try again. Your saved records are unaffected.</p>
      <button className="primary" onClick={reset}>Retry</button>
    </div>
  </main>;
}
