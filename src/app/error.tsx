'use client';
export default function ErrorPage({ reset }: { reset: () => void }) { return <main id="main" className="shell"><h1>We couldn’t load this page</h1><p>Please try again.</p><button onClick={reset}>Retry</button></main>; }
