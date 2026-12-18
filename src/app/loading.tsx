export default function Loading() {
  return <main id="main" className="shell loading-shell" aria-busy="true">
    <p role="status" className="sr-only">Loading workspace…</p>
    <div className="skeleton-page" aria-hidden="true">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton-grid">
        <div className="skeleton skeleton-card" /><div className="skeleton skeleton-card" /><div className="skeleton skeleton-card" />
      </div>
      <div className="skeleton skeleton-panel" />
    </div>
  </main>;
}
