import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { clearAppCaches, isModuleLoadError, triggerSafeModuleReload } from '../utils/lazyWithRetry';

interface Props {
  children: ReactNode;
  inline?: boolean;
  resetKey?: string;
  activePage?: string;
}

interface State {
  hasError: boolean;
  isRecovering: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    isRecovering: false,
    error: null,
    errorInfo: null
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      isRecovering: isModuleLoadError(error),
      error,
      errorInfo: null
    };
  }

  public componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({
        hasError: false,
        isRecovering: false,
        error: null,
        errorInfo: null
      });
    }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught application error:", error, errorInfo);
    this.setState({ errorInfo });

    try {
      const payload = JSON.stringify({
        type: 'react.ErrorBoundary',
        message: error?.message || String(error),
        stack: `${error?.stack || ''}\n${errorInfo?.componentStack || ''}`.slice(0, 1500),
        url: typeof window !== 'undefined' ? window.location.href : '',
      });
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon('/api/client-error', new Blob([payload], { type: 'application/json' }));
      } else {
        fetch('/api/client-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {}

    // Silently auto-recover from dynamic module / chunk loading errors
    if (isModuleLoadError(error)) {
      const reloaded = triggerSafeModuleReload(this.props.activePage);
      if (!reloaded) {
        this.setState({ isRecovering: false });
      }
    }
  }

  private handleRetryInline = () => {
    this.setState({
      hasError: false,
      isRecovering: false,
      error: null,
      errorInfo: null
    });
  };

  private handleReload = () => {
    clearAppCaches().finally(() => {
      window.location.reload();
    });
  };

  private handleReset = () => {
    try {
      sessionStorage.clear();
    } catch (e) {
      console.error(e);
    }
    clearAppCaches().finally(() => {
      window.location.reload();
    });
  };

  public render() {
    if (this.state.hasError) {
      if (this.state.isRecovering) {
        return (
          <div className={this.props.inline
            ? "flex-1 w-full flex flex-col items-center justify-center min-h-[250px] p-6"
            : "min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 font-sans"
          }>
            <div className="w-10 h-10 border-4 border-[#007AFF] border-t-transparent rounded-full animate-spin mb-3" />
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              Inasasisha moduli... / Refreshing module...
            </p>
          </div>
        );
      }

      const containerClass = this.props.inline
        ? "flex-1 w-full flex items-center justify-center p-6 font-sans"
        : "min-h-screen bg-slate-900 text-white flex items-center justify-center p-6 font-sans";

      const cardClass = this.props.inline
        ? "max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center shadow-xl space-y-5 text-slate-900 dark:text-white"
        : "max-w-md w-full bg-slate-800 border border-slate-700 rounded-3xl p-8 text-center shadow-2xl space-y-6";

      return (
        <div className={containerClass}>
          <div className={cardClass}>
            <div className="w-16 h-16 bg-red-500/20 text-red-500 dark:text-red-400 rounded-full flex items-center justify-center mx-auto ring-8 ring-red-500/10">
              <AlertTriangle className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h2 className="text-xl font-bold">Kuna hitilafu imetokea / Error occurred</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Mfumo umepata hitilafu ndogo ya muda. Bonyeza kitufe hapa chini kufungua upya.
              </p>
            </div>

            {this.state.error && (
              <div className="p-3 bg-slate-100 dark:bg-slate-950/80 rounded-xl text-left font-mono text-xs text-red-600 dark:text-red-300 overflow-x-auto max-h-32 border border-slate-200 dark:border-slate-800">
                {this.state.error.message || String(this.state.error)}
              </div>
            )}

            <div className="flex flex-col gap-3">
              {this.props.inline && (
                <button
                  onClick={this.handleRetryInline}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Jaribu Tena (Retry Module)</span>
                </button>
              )}

              <button
                onClick={this.handleReload}
                className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Pakia Upya (Reload)</span>
              </button>

              {!this.props.inline && (
                <button
                  onClick={this.handleReset}
                  className="w-full py-2.5 bg-slate-700 hover:bg-slate-600 text-slate-300 font-medium text-xs rounded-xl transition-all cursor-pointer"
                >
                  Safisha Kikao na Fungua Upya (Reset Session)
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
