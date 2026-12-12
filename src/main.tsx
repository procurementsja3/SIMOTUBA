import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __SIMOTUBA_BOOTED__?: boolean;
    __SIMOTUBA_RECOVER__?: () => void;
  }
}

const PRELOAD_RETRY_KEY = 'simotuba_preload_retry_ts';

// Tandai segera saat bundle utama mulai dieksekusi agar watchdog tidak mengira aplikasi gagal boot
window.__SIMOTUBA_BOOTED__ = true;

// Tangani kegagalan chunk dinamis (misal setelah deploy/push baru ke GitHub) agar tidak blank putih
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const now = Date.now();
    const lastTry = Number(sessionStorage.getItem(PRELOAD_RETRY_KEY) || '0');
    if (now - lastTry < 20000) return;
    sessionStorage.setItem(PRELOAD_RETRY_KEY, String(now));
  } catch {
    // Ignore sessionStorage errors
  }

  if (typeof window.__SIMOTUBA_RECOVER__ === 'function') {
    window.__SIMOTUBA_RECOVER__();
  } else {
    window.location.reload();
  }
});

const BootMarker: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useEffect(() => {
    window.__SIMOTUBA_BOOTED__ = true;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('_v')) {
        url.searchParams.delete('_v');
        const cleaned = url.pathname + (url.search || '') + (url.hash || '');
        window.history.replaceState(null, '', cleaned);
      }
    } catch {
      // Ignore URL cleanup errors
    }
  }, []);

  return <>{children}</>;
};

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Terjadi kesalahan yang tidak terduga.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    window.__SIMOTUBA_BOOTED__ = true;
    console.error('SIMOTUBA Render Error:', error, info);
  }

  handleCleanReload = () => {
    if (typeof window.__SIMOTUBA_RECOVER__ === 'function') {
      window.__SIMOTUBA_RECOVER__();
    } else {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-6 text-center space-y-4">
            <h1 className="text-lg font-bold text-slate-900">
              Gagal Memuat Tampilan SIMOTUBA
            </h1>
            <p className="text-sm text-slate-600">
              Terjadi kendala saat merender halaman. Silakan muat ulang halaman untuk mencoba kembali.
            </p>
            {this.state.errorMessage && (
              <div className="text-xs font-mono text-left bg-slate-100 text-slate-700 p-3 rounded-lg border border-slate-200 break-words">
                {this.state.errorMessage}
              </div>
            )}
            <button
              type="button"
              onClick={this.handleCleanReload}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <BootMarker>
      <App />
    </BootMarker>
  </AppErrorBoundary>
);
