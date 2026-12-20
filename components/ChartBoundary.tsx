'use client';

import React, { Component, Suspense, type ReactNode } from 'react';

/** Placeholder shaped like a chart panel, shown while its data loads. */
export function ChartSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex h-80 w-full flex-col justify-end gap-3 p-2"
    >
      <div className="flex flex-1 items-end gap-2">
        {[38, 62, 45, 80, 56, 70, 34].map((h, i) => (
          <div
            key={i}
            className="w-full animate-pulse rounded-t-md bg-white/8"
            style={{ height: `${h}%`, animationDelay: `${i * 80}ms` }}
          />
        ))}
      </div>
      <span className="text-subtle text-center text-xs">{label}</span>
    </div>
  );
}

interface BoundaryState {
  error: Error | null;
}

class ErrorCatcher extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="text-muted flex h-80 flex-col items-center justify-center gap-1 text-center text-sm">
          <p className="text-cream font-medium">This chart couldn&apos;t load.</p>
          <p className="text-xs">{this.state.error.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Suspense + error boundary around a chart. The child reads its data with
 * `resource.read()`, so the skeleton shows until the data is ready.
 */
export default function ChartBoundary({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <ErrorCatcher>
      <Suspense fallback={<ChartSkeleton label={label} />}>{children}</Suspense>
    </ErrorCatcher>
  );
}
