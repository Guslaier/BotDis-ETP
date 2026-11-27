import React from 'react';
import { IconLogout } from '@tabler/icons-react';

export default function Navbar({ mode, lang, setLang, isAdminLoggedIn, onLogout }) {
  const isAdmin = mode === 'admin';

  const contextLabel = isAdmin
    ? (lang === 'th' ? 'จัดการระบบ' : 'Admin')
    : (lang === 'th' ? 'ระบบสนับสนุนเซิร์ฟเวอร์' : 'Server Support');

  return (
    <header className="site-navbar">
      <div
        className="site-navbar-inner"
        style={{
          maxWidth: isAdmin ? 1280 : 1080,
          padding: isAdmin ? '0 20px' : '0 18px'
        }}
      >
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="site-navbar-brand"
          aria-label="GOOLIX Home"
        >
          <img
            src="/goolix-avatar.jpg"
            alt="GOOLIX"
            className="site-navbar-avatar"
          />
          <div className="site-navbar-titles">
            <span className="site-navbar-wordmark">GOOLIX</span>
            <span className="site-navbar-sep" aria-hidden="true">/</span>
            <span className="site-navbar-context">{contextLabel}</span>
          </div>
        </a>

        <div className="site-navbar-actions">
          <div
            className="site-navbar-lang"
            role="group"
            aria-label={lang === 'th' ? 'เลือกภาษา' : 'Language selector'}
          >
            <button
              type="button"
              onClick={() => setLang('th')}
              aria-pressed={lang === 'th'}
              className={`site-navbar-lang-btn${lang === 'th' ? ' is-active' : ''}`}
            >
              TH
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
              className={`site-navbar-lang-btn${lang === 'en' ? ' is-active' : ''}`}
            >
              EN
            </button>
          </div>

          {isAdmin && isAdminLoggedIn && (
            <button
              type="button"
              onClick={onLogout}
              className="site-navbar-logout"
              title={lang === 'th' ? 'ออกจากระบบ' : 'Sign out'}
            >
              <IconLogout size={14} stroke={1.75} />
              <span>{lang === 'th' ? 'ออกจากระบบ' : 'Sign out'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
