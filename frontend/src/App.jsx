import React, { useState, useCallback, useEffect, lazy, Suspense } from 'react';
import Navbar from './components/Navbar';
import Toast from './components/Toast';

const TopupView = lazy(() => import('./components/TopupView'));
const AddBotView = lazy(() => import('./components/AddBotView'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const AdminLogin = lazy(() => import('./components/AdminLogin'));

function resolvePublicPage(pathname) {
  const normalized = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (normalized === '/addbot' || normalized === '/invite') {
    return 'addbot';
  }
  return 'donate';
}

const ROUTE_FALLBACK = (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '45vh', color: 'var(--text-sub)', fontSize: 13 }}>
    Loading portal...
  </div>
);

export default function App() {
  const [lang, setLang] = useState('th');
  const [token, setToken] = useState(() => localStorage.getItem('goolix_admin_token') || '');
  const [toasts, setToasts] = useState([]);
  const [publicPage, setPublicPage] = useState(() => resolvePublicPage(window.location.pathname));
  const [startAtSupport, setStartAtSupport] = useState(false);

  // Strict Port-Based Isolation: Port 11902 is strictly Admin. Any other port is strictly Public Donate/AddBot.
  const isAdmin = window.location.port === '11902' || window.location.search.includes('mode=admin');

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    if (isAdmin) {
      document.title = lang === 'th' ? 'จัดการระบบ | GOOLIX' : 'Admin Console | GOOLIX';
    } else if (publicPage === 'addbot') {
      document.title = lang === 'th' ? 'เพิ่มบอท Discord | GOOLIX' : 'Add Bot to Discord | GOOLIX';
    } else {
      document.title = lang === 'th' ? 'สนับสนุนเซิร์ฟเวอร์ | GOOLIX' : 'Server Support | GOOLIX';
    }
  }, [isAdmin, publicPage, lang]);

  useEffect(() => {
    const onPopState = () => {
      setPublicPage(resolvePublicPage(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigatePublic = useCallback((nextPage, toSupport = false) => {
    const targetPath = nextPage === 'addbot' ? '/addbot' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setPublicPage(nextPage);
    setStartAtSupport(toSupport);
    if (!toSupport) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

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
      style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}
    >
      <Navbar
        mode={isAdmin ? 'admin' : 'public'}
        publicPage={publicPage}
        onNavigatePublic={navigatePublic}
        lang={lang}
        setLang={setLang}
        isAdminLoggedIn={!!token}
        onLogout={handleLogout}
      />

      <Toast toasts={toasts} onDismiss={dismissToast} />

      <main style={{ flex: 1, paddingBottom: 32 }}>
        <Suspense fallback={ROUTE_FALLBACK}>
          {!isAdmin ? (
            publicPage === 'addbot' ? (
              <AddBotView
                lang={lang}
                onToast={addToast}
                onNavigateDonate={() => navigatePublic('donate', true)}
              />
            ) : (
              /* Public Portal: Supporter & VIP Soundstage Pass */
              <TopupView
                lang={lang}
                onToast={addToast}
                onNavigateAddBot={() => navigatePublic('addbot')}
                startAtSupport={startAtSupport}
                onSupportShown={() => setStartAtSupport(false)}
              />
            )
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

      <footer className="site-footer" style={{
        textAlign: 'center',
        padding: '28px 16px',
        borderTop: '1px solid var(--border-subtle)',
        fontSize: isAdmin ? 12 : undefined,
        color: 'var(--text-dim)',
        marginTop: 'auto',
        background: 'rgba(5, 7, 11, 0.4)',
        backdropFilter: 'blur(10px)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span>{isAdmin ? 'GOOLIX Master Console' : 'GOOLIX Audio Engine'}</span>
          <span aria-hidden="true" style={{ color: 'var(--border-light)' }}>•</span>
          <span>{isAdmin ? 'Internal Cluster Administration & Governance' : 'Cosmic Slime Music Network & Community Support'}</span>
          {!isAdmin && (
            <>
              <span aria-hidden="true" style={{ color: 'var(--border-light)' }}>•</span>
              <a
                href="/addbot"
                onClick={(e) => {
                  e.preventDefault();
                  navigatePublic('addbot');
                }}
                className="site-footer-link"
              >
                {lang === 'th' ? 'เพิ่มบอทเข้า Discord' : 'Add Bot'}
              </a>
              <span aria-hidden="true" style={{ color: 'var(--border-light)' }}>•</span>
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigatePublic('donate');
                }}
                className="site-footer-link"
              >
                {lang === 'th' ? 'สนับสนุนเซิร์ฟเวอร์' : 'Server Support'}
              </a>
            </>
          )}
        </div>
      </footer>
    </div>
  );
}
