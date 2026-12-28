import React, { useState, useEffect, useCallback } from 'react';
import {
  IconBrandDiscord,
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconHeadphones,
  IconLink,
  IconMusic,
  IconServer,
  IconShieldCheck,
  IconSparkles,
  IconTerminal2
} from '@tabler/icons-react';
import { DEFAULT_CLIENT_ID, DEFAULT_INVITE_URL } from '../botInvite';


const QUICK_COMMANDS = [
  { cmd: '/gplay', th: 'เปิดเพลงจาก YouTube, SoundCloud หรือพิมพ์ชื่อเพลง', en: 'Play songs from YouTube, SoundCloud, or keyword search' },
  { cmd: '/gautoplay', plus: true, th: 'เปิดระบบเล่นเพลงต่อเนื่องอัตโนมัติแบบคุมธีม', en: 'Toggle theme-anchored continuous radio autoplay' },
  { cmd: '/gplaylist', th: 'นำเข้าเพลย์ลิสต์เข้าคิวได้ในคำสั่งเดียว', en: 'Import a full playlist directly into the queue' },
  { cmd: '/gqueue', th: 'ดูรายการเพลงในคิวและลำดับเพลงถัดไป', en: 'View the current music queue and upcoming tracks' },
  { cmd: '/gfav', th: 'บันทึกและเปิดเพลงโปรดส่วนตัวของคุณ', en: 'Save and replay your personal favorite tracks' },
  { cmd: '/glyrics', th: 'เปิดดูเนื้อเพลงของเพลงที่กำลังเล่นอยู่', en: 'View lyrics for the currently playing track' }
];

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

export default function AddBotView({ lang, onToast, onNavigateDonate }) {
  const [botInfo, setBotInfo] = useState({
    id: DEFAULT_CLIENT_ID,
    username: 'GOOLIX',
    avatar: '/goolix-avatar.jpg',
    guildCount: null,
    activeStreams: null,
    commandCount: 33,
    online: true
  });
  const [inviteUrl, setInviteUrl] = useState(DEFAULT_INVITE_URL);
  const [copiedTarget, setCopiedTarget] = useState('');
  const [price, setPrice] = useState(29);

  useEffect(() => {
    let active = true;
    fetch('/api/public/bot-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !data.success) return;
        if (data.bot) {
          setBotInfo((prev) => ({
            ...prev,
            ...data.bot,
            avatar: data.bot.avatar || prev.avatar
          }));
        }
        if (data.inviteUrl) {
          setInviteUrl(data.inviteUrl);
        }
      })
      .catch(() => {});

    fetch('/api/public/campaign/active')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.config?.price30Days) setPrice(data.config.price30Days);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const handleCopy = useCallback(async (value, targetKey, labelTh, labelEn) => {
    try {
      await copyText(value);
      setCopiedTarget(targetKey);
      if (onToast) {
        onToast(
          'success',
          lang === 'th' ? 'คัดลอกลิงก์แล้ว' : 'Link copied',
          lang === 'th' ? labelTh : labelEn
        );
      }
      setTimeout(() => {
        setCopiedTarget((prev) => (prev === targetKey ? '' : prev));
      }, 2200);
    } catch {
      if (onToast) {
        onToast(
          'error',
          lang === 'th' ? 'คัดลอกไม่สำเร็จ' : 'Copy failed',
          lang === 'th' ? 'กรุณาคัดลอกลิงก์จากช่องด้านล่างด้วยตนเอง' : 'Select and copy the URL from the box below'
        );
      }
    }
  }, [lang, onToast]);

  const pageShareUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/addbot`
    : '/addbot';

  const isTh = lang === 'th';

  return (
    <div className="portal-page addbot-shell fade-in">
      <div className="addbot-grid">
        <section className="glass-panel deck-panel-highlight addbot-hero">
          <div className="addbot-identity">
            <img
              src={botInfo.avatar || '/goolix-avatar.jpg'}
              alt={`${botInfo.username} avatar`}
              width={68}
              height={68}
              className="addbot-avatar"
              onError={(e) => {
                if (e.currentTarget.src !== `${window.location.origin}/goolix-avatar.jpg`) {
                  e.currentTarget.src = '/goolix-avatar.jpg';
                }
              }}
            />
            <div className="addbot-identity-meta">
              <div className="addbot-name-row">
                <span className="addbot-bot-name">{botInfo.username}</span>
                <span className={`slime-badge${botInfo.online ? '' : ' slime-badge-warning'}`}>
                  {botInfo.online
                    ? (isTh ? 'ออนไลน์พร้อมใช้งาน' : 'Online')
                    : (isTh ? 'กำลังเชื่อมต่อ' : 'Connecting')}
                </span>
              </div>
              <p className="addbot-tagline">
                {isTh
                  ? 'บอทเปิดเพลง Discord เสียงคมชัด รองรับ YouTube, SoundCloud และระบบ Autoplay คุมธีม'
                  : 'Discord music bot with clear audio, YouTube & SoundCloud playback, and theme-anchored Autoplay.'}
              </p>
            </div>
          </div>

          <div className="addbot-intro">
            <h1 id="addbot-heading" tabIndex={-1} className="addbot-title">
              {isTh ? 'เพิ่ม GOOLIX เข้าเซิร์ฟเวอร์ Discord ของคุณ' : 'Add GOOLIX to your Discord server'}
            </h1>

            <p className="addbot-lead">
              {isTh
                ? 'เชิญเข้าห้องได้ทันทีผ่านลิงก์ทางการของ Discord รองรับ Slash Commands ครบชุด ไม่ต้องตั้งค่าเพิ่ม เริ่มเปิดเพลงด้วยคำสั่ง /gplay ได้เลย'
                : 'Authorize once through Discord official OAuth2. Slash commands register automatically so your voice channel can start playing with /gplay right away.'}
            </p>
          </div>

          <div className="addbot-cta-row">
            <a
              href={inviteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-discord btn-lg"
            >
              <IconBrandDiscord size={20} stroke={1.9} aria-hidden="true" />
              <span>{isTh ? 'เพิ่มบอทเข้า Discord' : 'Add Bot to Discord'}</span>
              <IconExternalLink size={15} stroke={1.8} aria-hidden="true" />
            </a>

            <a
              href="/"
              onClick={(e) => {
                if (onNavigateDonate && e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) {
                  e.preventDefault();
                  onNavigateDonate();
                }
              }}
              className="btn btn-primary btn-lg"
            >
              <IconSparkles size={16} stroke={1.8} aria-hidden="true" />
              <span>{isTh ? `สนับสนุนเซิร์ฟเวอร์ ${price} บาท/30 วัน` : `Support your server ${price} THB / 30 days`}</span>
            </a>

            <button
              type="button"
              className="btn"
              onClick={() => handleCopy(
                inviteUrl,
                'invite',
                'คัดลอกลิงก์เชิญบอท Discord เรียบร้อย',
                'Discord bot invite URL copied to clipboard'
              )}
            >
              {copiedTarget === 'invite'
                ? <IconCheck size={16} stroke={2} aria-hidden="true" />
                : <IconCopy size={16} stroke={1.8} aria-hidden="true" />}
              <span>
                {copiedTarget === 'invite'
                  ? (isTh ? 'คัดลอกแล้ว' : 'Copied')
                  : (isTh ? 'คัดลอกลิงก์เชิญ' : 'Copy invite link')}
              </span>
            </button>
          </div>

          <div className="addbot-stats" aria-label={isTh ? 'สถิติบอทปัจจุบัน' : 'Live bot status'}>
            <div className="addbot-stat">
              <IconServer size={20} stroke={1.8} className="addbot-stat-icon" aria-hidden="true" />
              <div>
                <div className="addbot-stat-value">
                  {botInfo.guildCount !== null ? botInfo.guildCount.toLocaleString() : '—'}
                </div>
                <div className="addbot-stat-label">
                  {isTh ? 'เซิร์ฟเวอร์ที่ใช้งาน' : 'Active servers'}
                </div>
              </div>
            </div>

            <div className="addbot-stat">
              <IconTerminal2 size={20} stroke={1.8} className="addbot-stat-icon" aria-hidden="true" />
              <div>
                <div className="addbot-stat-value">{botInfo.commandCount}</div>
                <div className="addbot-stat-label">
                  {isTh ? 'คำสั่ง Slash Commands' : 'Slash commands'}
                </div>
              </div>
            </div>

            <div className="addbot-stat">
              <IconHeadphones size={20} stroke={1.8} className="addbot-stat-icon" aria-hidden="true" />
              <div>
                <div className="addbot-stat-value">
                  {botInfo.activeStreams !== null ? botInfo.activeStreams : '0'}
                </div>
                <div className="addbot-stat-label">
                  {isTh ? 'ห้องที่กำลังเล่นเพลง' : 'Live voice rooms'}
                </div>
              </div>
            </div>
          </div>
        </section>

        <aside className="addbot-rail" aria-label={isTh ? 'คู่มือเริ่มต้นและคำสั่ง' : 'Quickstart and commands'}>
          <section className="glass-panel addbot-panel">
            <h2 className="addbot-section-title">
              <IconMusic size={17} stroke={1.8} aria-hidden="true" />
              <span>{isTh ? 'เริ่มใช้งานใน 3 ขั้นตอน' : 'Get started in 3 steps'}</span>
            </h2>
            <ol className="addbot-steps">
              <li>
                <span className="terminal-badge" aria-hidden="true">1</span>
                <div>
                  <strong>{isTh ? 'กดเพิ่มบอทแล้วเลือกเซิร์ฟเวอร์' : 'Authorize your server'}</strong>
                  <p>{isTh ? 'ต้องมีสิทธิ์ Manage Server ในเซิร์ฟเวอร์ Discord ที่ต้องการเชิญ' : 'Requires Manage Server permission on the target Discord server.'}</p>
                </div>
              </li>
              <li>
                <span className="terminal-badge" aria-hidden="true">2</span>
                <div>
                  <strong>{isTh ? 'เข้าห้องเสียง (Voice Channel)' : 'Join a voice channel'}</strong>
                  <p>{isTh ? 'เข้าห้องเสียงก่อนสั่งเพลง เพื่อให้บอทเชื่อมต่อไปยังห้องของคุณ' : 'Enter any voice channel so GOOLIX knows where to stream audio.'}</p>
                </div>
              </li>
              <li>
                <span className="terminal-badge" aria-hidden="true">3</span>
                <div>
                  <strong>{isTh ? 'พิมพ์ /gplay ตามด้วยชื่อเพลงหรือลิงก์' : 'Run /gplay with a title or URL'}</strong>
                  <p>{isTh ? 'ควบคุมเพลงผ่านปุ่มบนการ์ด Music Player ได้ทันที' : 'Control skip, loop, volume, and Autoplay straight from the music card.'}</p>
                </div>
              </li>
            </ol>
          </section>

          <section className="glass-panel addbot-panel">
            <h2 className="addbot-section-title">
              <IconTerminal2 size={17} stroke={1.8} aria-hidden="true" />
              <span>{isTh ? 'คำสั่งหลักที่ใช้งานบ่อย' : 'Essential commands'}</span>
            </h2>
            <ul className="addbot-command-list">
              {QUICK_COMMANDS.map((item) => (
                <li key={item.cmd} className="addbot-command-item">
                  <code className="addbot-cmd-pill">{item.cmd}</code>
                  <span className="addbot-cmd-desc">
                    {isTh ? item.th : item.en}
                    {item.plus && <span className="plus-tag">Supporter</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      <section className="glass-panel addbot-footer-deck">
        <div className="addbot-url-section">
          <div className="addbot-url-head">
            <h2 className="addbot-section-title">
              <IconLink size={17} stroke={1.8} aria-hidden="true" />
              <span>{isTh ? 'ลิงก์เชิญบอทและลิงก์แชร์หน้านี้' : 'Direct invite and share links'}</span>
            </h2>
            <button
              type="button"
              className="btn"
              onClick={() => handleCopy(
                pageShareUrl,
                'page',
                'คัดลอกลิงก์หน้า /addbot เรียบร้อย',
                'Copied /addbot page URL to clipboard'
              )}
            >
              {copiedTarget === 'page'
                ? <IconCheck size={14} stroke={2} aria-hidden="true" />
                : <IconCopy size={14} stroke={1.8} aria-hidden="true" />}
              <span>{copiedTarget === 'page' ? (isTh ? 'คัดลอกหน้านี้แล้ว' : 'Page URL copied') : (isTh ? 'แชร์หน้า /addbot' : 'Copy /addbot URL')}</span>
            </button>
          </div>

          <div className="addbot-url-box">
            <code className="addbot-url-text">{inviteUrl}</code>
            <a
              href={inviteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
            >
              <span>{isTh ? 'เปิดลิงก์' : 'Open'}</span>
              <IconExternalLink size={13} stroke={1.8} aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="addbot-perms-section">
          <h2 className="addbot-section-title">
            <IconShieldCheck size={17} stroke={1.8} aria-hidden="true" />
            <span>{isTh ? 'สิทธิ์ที่บอทใช้งาน' : 'Permissions used'}</span>
          </h2>
          <ul className="addbot-perms-list">
            <li>{isTh ? 'เชื่อมต่อและส่งเสียงใน Voice Channel' : 'Connect and speak in voice channels'}</li>
            <li>{isTh ? 'ส่งการ์ดควบคุมเพลงและปุ่มกดในช่องแชท' : 'Send interactive Now Playing cards and embeds'}</li>
            <li>{isTh ? 'อ่านประวัติข้อความ เพื่อลบการ์ดเพลงเก่าของบอท' : 'Read message history, to clean up its own old cards'}</li>
            <li>{isTh ? 'ลงทะเบียนและรับคำสั่ง Slash Commands' : 'Register and respond to Slash Commands'}</li>
          </ul>
          <p className="addbot-perms-note">{isTh ? 'ไม่ขอสิทธิ์ Administrator ถ้าจะใช้ในห้องส่วนตัว ให้เพิ่มบอทเข้าห้องนั้นก่อน' : 'Never asks for Administrator. To use a private channel, add the bot to it first.'}</p>
        </div>
      </section>
    </div>
  );
}
