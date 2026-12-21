import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackMessage?: string;
  resetKey?: string | number;
  compact?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Resilient React error boundary — especially important around WebGL/MapLibre radar views
 * so devices without WebGL still get the full forecast, hourly, and Time Machine experience.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Intentionally silent in production; user sees a clean fallback with Retry
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const {
      fallbackTitle = 'Something went wrong',
      fallbackMessage = 'This view could not render on your device right now.',
      compact = false,
    } = this.props;

    return (
      <div
        role="alert"
        className={`ps-card flex flex-col items-center justify-center text-center ${
          compact ? 'p-5' : 'p-10'
        }`}
      >
        <AlertCircle size={22} className="text-amber-400" aria-hidden="true" />
        <p className="mt-2 text-sm font-semibold">{fallbackTitle}</p>
        <p className="mt-1 max-w-sm text-xs" style={{ color: 'var(--text-secondary)' }}>
          {fallbackMessage}
        </p>
        <button
          type="button"
          onClick={() => this.setState({ hasError: false })}
          className="mt-3 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-85"
          style={{
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--accent)',
          }}
        >
          <RefreshCw size={13} aria-hidden="true" />
          <span>Try Again</span>
        </button>
      </div>
    );
  }
}
