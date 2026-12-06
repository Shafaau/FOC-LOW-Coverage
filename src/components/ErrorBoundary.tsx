import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application render error:', error, info);
  }

  render() {
    if (this.state.error) {
      let displayMessage =
        this.state.error.message || 'An unexpected runtime error occurred.';
      try {
        const parsed = JSON.parse(displayMessage) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed && typeof parsed.error === 'string') {
          displayMessage = `${parsed.error}${
            parsed.operationType || parsed.path
              ? ` (${[parsed.operationType, parsed.path].filter(Boolean).join(' on ')})`
              : ''
          }`;
        }
      } catch {
        // Not structured JSON; keep raw error message
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
          <div className="w-full max-w-lg rounded-lg border border-red-200 bg-white p-6 shadow-sm">
            <h1 className="text-base font-bold text-red-700">
              Unable to load Fuvahmulah Low Coverage and FEMTO Status
            </h1>
            <p className="mt-2 text-sm text-slate-600">{displayMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-md bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
