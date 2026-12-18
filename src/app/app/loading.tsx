export default function Loading() {
  return <div className="skeleton-page" aria-busy="true">
    <p role="status" className="sr-only">Loading workspace…</p>
    <div aria-hidden="true">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton-grid">
        <div className="skeleton skeleton-card" /><div className="skeleton skeleton-card" /><div className="skeleton skeleton-card" />
      </div>
      <div className="skeleton skeleton-panel" />
    </div>
  </div>;
}
