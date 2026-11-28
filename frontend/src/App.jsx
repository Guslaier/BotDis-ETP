import React, { useState, useCallback, lazy, Suspense } from 'react';
import Navbar from './components/Navbar';
import Toast from './components/Toast';

const TopupView = lazy(() => import('./components/TopupView'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const AdminLogin = lazy(() => import('./components/AdminLogin'));

const ROUTE_FALLBACK = (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '45vh', color: 'var(--text-sub)', fontSize: 13 }}>
    Loading portal...
  </div>
);

export default function App() {
  const [lang, setLang] = useState('th');
  const [token, setToken] = useState(() => localStorage.getItem('goolix_admin_token') || '');
  const [toasts, setToasts] = useState([]);

  // Strict Port-Based Isolation: Port 11902 is strictly Admin. Any other port is strictly Public Donate/Topup.
  const isAdmin = window.location.port === '11902' || window.location.search.includes('mode=admin');

  const addToast = useCallback((type, title, message) => {
    const id = Date.now() + Math.random().toString();
    setToasts((prev) => [...prev, { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleLoginSuccess = useCallback((newToken) => {
    setToken(newToken);
    localStorage.setItem('goolix_admin_token', newToken);
  }, []);

  const handleLogout = useCallback(() => {
    setToken('');
    localStorage.removeItem('goolix_admin_token');
    addToast('info', lang === 'th' ? 'ออกจากระบบแล้ว' : 'Logged out', '');
  }, [addToast, lang]);

  return (
    <div
      className={!isAdmin ? 'portal-public' : 'portal-admin'}
      style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}
    >
      <Navbar
        mode={isAdmin ? 'admin' : 'public'}
        lang={lang}
        setLang={setLang}
        isAdminLoggedIn={!!token}
        onLogout={handleLogout}
      />

      <Toast toasts={toasts} onDismiss={dismissToast} />

      <main style={{ flex: 1, paddingBottom: 32 }}>
        <Suspense fallback={ROUTE_FALLBACK}>
          {!isAdmin ? (
            /* Public Portal: Supporter & VIP Soundstage Pass */
            <TopupView lang={lang} onToast={addToast} />
          ) : token ? (
            /* Admin Dedicated Portal: Master Cluster Console */
            <AdminDashboard
              lang={lang}
              token={token}
              setToken={setToken}
              onToast={addToast}
            />
          ) : (
            <AdminLogin
              lang={lang}
              onLoginSuccess={handleLoginSuccess}
              onToast={addToast}
            />
          )}
        </Suspense>
      </main>

      <footer style={{
        textAlign: 'center',
        padding: '28px 16px',
        borderTop: '1px solid var(--border-subtle)',
        fontSize: 12,
        color: 'var(--text-dim)',
        marginTop: 'auto',
        background: 'rgba(5, 7, 11, 0.4)',
        backdropFilter: 'blur(10px)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>{isAdmin ? 'GOOLIX Master Console' : 'GOOLIX Audio Engine'}</span>
          <span style={{ color: 'var(--border-light)' }}>•</span>
          <span>{isAdmin ? 'Internal Cluster Administration & Governance' : 'Cosmic Slime Music Network & Community Support'}</span>
        </div>
      </footer>
    </div>
  );
}
