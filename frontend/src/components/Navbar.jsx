import React from 'react';
import { IconBrandDiscord, IconLogout, IconSparkles } from '@tabler/icons-react';

export default function Navbar({
  mode,
  publicPage = 'donate',
  onNavigatePublic,
  lang,
  setLang,
  isAdminLoggedIn,
  onLogout
}) {
  const isAdmin = mode === 'admin';
  const isAddBot = !isAdmin && publicPage === 'addbot';

  const contextLabel = isAdmin
    ? (lang === 'th' ? 'จัดการระบบ' : 'Admin')
    : isAddBot
      ? (lang === 'th' ? 'เพิ่มบอทเข้าเซิร์ฟเวอร์' : 'Add Bot')
      : (lang === 'th' ? 'ระบบสนับสนุนเซิร์ฟเวอร์' : 'Server Support');

  const handleNavClick = (event, targetPage) => {
    if (!onNavigatePublic) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onNavigatePublic(targetPage);
  };

  return (
    <header className="site-navbar">
      <div
        className="site-navbar-inner"
        style={{
          maxWidth: isAdmin ? 1280 : 1080,
          paddingInline: isAdmin ? 20 : 18
        }}
      >
        <a
          href={isAdmin ? '#top' : '/'}
          onClick={(e) => {
            if (isAdmin) {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
              return;
            }
            handleNavClick(e, 'donate');
          }}
          className="site-navbar-brand"
          aria-label="GOOLIX Home"
        >
          <img
            src="/goolix-avatar.jpg"
            alt="GOOLIX"
            width={30}
            height={30}
            className="site-navbar-avatar"
          />
          <div className="site-navbar-titles">
            <span className="site-navbar-wordmark">GOOLIX</span>
            <span className="site-navbar-sep" aria-hidden="true">/</span>
            <span className="site-navbar-context">{contextLabel}</span>
          </div>
        </a>

        <div className="site-navbar-actions">
          {!isAdmin && (
            <nav
              className="site-navbar-nav"
              aria-label={lang === 'th' ? 'เมนูหลัก' : 'Primary'}
            >
              <ul className="site-navbar-nav-list">
                <li>
                  <a
                    href="/"
                    onClick={(e) => handleNavClick(e, 'donate')}
                    aria-current={publicPage === 'donate' ? 'page' : undefined}
                    className="site-navbar-link"
                  >
                    <IconSparkles size={14} stroke={1.8} aria-hidden="true" />
                    <span>{lang === 'th' ? 'สนับสนุน' : 'Support'}</span>
                  </a>
                </li>
                <li>
                  <a
                    href="/addbot"
                    onClick={(e) => handleNavClick(e, 'addbot')}
                    aria-current={publicPage === 'addbot' ? 'page' : undefined}
                    className="site-navbar-link site-navbar-link-invite"
                  >
                    <IconBrandDiscord size={14} stroke={1.9} aria-hidden="true" />
                    <span>{lang === 'th' ? 'เพิ่มบอท' : 'Add Bot'}</span>
                  </a>
                </li>
              </ul>
            </nav>
          )}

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
              <IconLogout size={14} stroke={1.75} aria-hidden="true" />
              <span>{lang === 'th' ? 'ออกจากระบบ' : 'Sign out'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
