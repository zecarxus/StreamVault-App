import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let display = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(display) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        display = parsed.error;
      }
    } catch {
      // Keep plain error message
    }
    return { hasError: true, message: display };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('StreamVault boundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--sv-bg)] p-6 text-[var(--sv-text)]">
          <div className="w-full max-w-md rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-6 text-center">
            <h1 className="font-display text-lg font-bold text-[var(--sv-text)]">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-[var(--sv-muted)]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center justify-center rounded-lg bg-[var(--sv-accent)] px-4 py-2 text-sm font-semibold text-[var(--sv-accent-fg)]"
            >
              Reload StreamVault
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
