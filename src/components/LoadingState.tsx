export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <span className="loading-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EventsSkeleton() {
  return (
    <div className="events-skeleton" role="status" aria-live="polite" aria-label="Loading events">
      {Array.from({ length: 4 }, (_, index) => (
        <div className="skeleton-card" aria-hidden="true" key={index}>
          <div className="skeleton-image" />
          <div className="skeleton-copy">
            <span className="skeleton-line skeleton-line-short" />
            <span className="skeleton-line" />
            <span className="skeleton-line skeleton-line-medium" />
          </div>
        </div>
      ))}
      <span className="visually-hidden">Loading events…</span>
    </div>
  );
}

export function PublicErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="public-error" role="alert">
      <div>
        <strong>Could not load events.</strong>
        <p>{message}</p>
      </div>
      {onRetry && (
        <button className="button button-dark" type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
