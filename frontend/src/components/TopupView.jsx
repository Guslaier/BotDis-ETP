import React, { useState, useEffect } from 'react';
import Modal from './Modal';
import { PLAN_LIMITS } from '../planLimits';
import { 
  IconSparkles, IconCircleCheck, IconAlertCircle, IconGift, IconServer, IconShieldCheck, 
  IconClock, IconArrowRight, IconCopy, IconBolt, IconMusic, IconAward,
  IconFileText, IconX, IconCheck, IconHeadphones, IconLock,
  IconBulb, IconUsers, IconFlame, IconHelp, IconSearch, IconChevronDown, IconChevronUp,
  IconQrcode, IconUpload, IconReceipt2, IconClipboard, IconExternalLink, IconBrandDiscord
} from '@tabler/icons-react';

function IconTrueMoneyVoucher({ size = 20, style = {}, className = '', ...props }) {
  return (
    <img
      src="/truemoney-wallet.png"
      alt="TrueMoney Wallet"
      width={size}
      height={size}
      className={className}
      style={{
        display: 'inline-block',
        verticalAlign: 'middle',
        objectFit: 'contain',
        flexShrink: 0,
        borderRadius: 4,
        ...style
      }}
      {...props}
    />
  );
}

export default function TopupView({ lang, onToast, onNavigateAddBot, startAtSupport = false, onSupportShown }) {
  const [guildId, setGuildId] = useState('');
  const [userId, setUserId] = useState('');
  const [guildData, setGuildData] = useState(null);
  const [guildError, setGuildError] = useState(null);
  const [botInviteUrl, setBotInviteUrl] = useState('https://discord.com/oauth2/authorize?client_id=1525402020096249856&permissions=8&scope=bot%20applications.commands');
  const [loadingGuild, setLoadingGuild] = useState(false);
  const [formTab, setFormTab] = useState('voucher'); // 'voucher' | 'promo'
  const [showTosModal, setShowTosModal] = useState(false);
  const [showVoucherGuideModal, setShowVoucherGuideModal] = useState(false);
  const [openAccordion, setOpenAccordion] = useState(null);

  // Forms & PromptPay SlipOK
  const [voucher, setVoucher] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [referrerName, setReferrerName] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [submittingTopup, setSubmittingTopup] = useState(false);
  const [submittingPromo, setSubmittingPromo] = useState(false);

  const [promptpayData, setPromptpayData] = useState(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [slipFile, setSlipFile] = useState(null);
  const [slipPreview, setSlipPreview] = useState('');
  const [submittingSlip, setSubmittingSlip] = useState(false);

  const fetchPromptPayQr = async (amount) => {
    setLoadingQr(true);
    try {
      const url = amount ? `/api/public/promptpay-qr?amount=${amount}` : '/api/public/promptpay-qr';
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setPromptpayData(data);
      }
    } catch (err) {
      console.error('Failed to load PromptPay QR:', err);
    } finally {
      setLoadingQr(false);
    }
  };

  const [activeCampaign, setActiveCampaign] = useState(null);
  const [publicConfig, setPublicConfig] = useState(null);

  const fetchActiveCampaign = async () => {
    try {
      const res = await fetch('/api/public/campaign/active');
      const data = await res.json();
      if (data.success && data.config) {
        setPublicConfig(data.config);
        fetchPromptPayQr(data.config.price30Days);
      } else {
        fetchPromptPayQr();
      }
      if (data.success && data.campaign && data.campaign.isActive) {
        setActiveCampaign(data.campaign);
      } else {
        setActiveCampaign(null);
      }
    } catch {
      fetchPromptPayQr();
    }
  };

  const remainingDays = (guildData?.guild?.isSupporter && guildData?.guild?.expiresAt && guildData.guild.expiresAt > Date.now())
    ? Math.ceil((guildData.guild.expiresAt - Date.now()) / (24 * 3600 * 1000))
    : (guildData?.guild?.remainingDays || 0);

  const isAdvanceLocked = Boolean(guildData?.guild?.isAdvanceLocked !== undefined
    ? guildData.guild.isAdvanceLocked
    : (remainingDays > (guildData?.guild?.maxAdvanceDays || 60)));
  const isMaxStacked = isAdvanceLocked;

  const formatCountdown = (targetMs, l) => {
    if (!targetMs) return null;
    const diff = targetMs - Date.now();
    if (diff <= 0) return l === 'th' ? 'หมดเวลาแล้ว' : 'Expired';
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    if (days > 0) {
      return l === 'th' ? `เหลืออีก ${days} วัน ${hours} ชม.` : `${days}d ${hours}h left`;
    }
    return l === 'th' ? `เหลืออีก ${hours} ชม. ${minutes} นาที` : `${hours}h ${minutes}m left`;
  };

  // Read URL query params on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const g = params.get('guildId') || params.get('guild') || params.get('guild_id') || '';
    const u = params.get('userId') || params.get('user') || params.get('user_id') || '';
    const ref = params.get('ref') || params.get('referral') || '';
    if (g) setGuildId(g);
    if (u) setUserId(u);
    if (ref) setReferralCode(ref.toUpperCase());

    if (g) {
      verifyGuild(g, u);
    }
    fetchActiveCampaign();
  }, []);

  const verifyGuild = async (targetGuildId = guildId, targetUserId = userId) => {
    if (!targetGuildId.trim()) return;
    setLoadingGuild(true);
    try {
      const res = await fetch(`/api/public/verify-guild?guildId=${encodeURIComponent(targetGuildId.trim())}&userId=${encodeURIComponent(targetUserId.trim())}`);
      const data = await res.json();
      if (data.success) {
        setGuildData(data);
        setGuildError(null);
        if (data.inviteUrl) setBotInviteUrl(data.inviteUrl);
      } else {
        setGuildData(null);
        setGuildError(data.error || 'NOT_FOUND');
        if (data.inviteUrl) setBotInviteUrl(data.inviteUrl);
        onToast('error', lang === 'th' ? 'ไม่พบเซิร์ฟเวอร์' : 'Guild Not Found', data.error || (lang === 'th' ? 'กรุณาตรวจสอบว่าบอทอยู่ในเซิร์ฟเวอร์นี้' : 'Ensure bot is joined in server'));
      }
    } catch (err) {
      onToast('error', 'Network Error', err.message);
    } finally {
      setLoadingGuild(false);
    }
  };

  const verifyReferral = async (code) => {
    if (!code.trim()) {
      setReferrerName('');
      return;
    }
    try {
      const res = await fetch(`/api/public/verify-referral?code=${encodeURIComponent(code.trim())}&guildId=${encodeURIComponent(guildId.trim())}`);
      const data = await res.json();
      if (data.success && data.referrerGuildName) {
        setReferrerName(data.referrerGuildName);
        onToast('success', lang === 'th' ? 'พบรหัสแนะนำเพื่อน' : 'Referral Applied', lang === 'th' ? `เซิร์ฟเวอร์: ${data.referrerGuildName}` : `Referrer: ${data.referrerGuildName}`);
      } else {
        setReferrerName('');
        onToast('info', lang === 'th' ? 'บันทึกโค้ดแล้ว' : 'Code Saved', lang === 'th' ? 'ระบบจะตรวจสอบเมื่อกดยืนยันการสนับสนุน' : 'Will be validated on confirmation');
      }
    } catch {
      setReferrerName('');
    }
  };

  const handleApplyReferral = (e) => {
    if (e) e.preventDefault();
    if (!referralCode.trim()) {
      onToast('warning', lang === 'th' ? 'กรุณาระบุโค้ด' : 'Enter Code');
      return;
    }
    verifyReferral(referralCode);
  };

  const handleSlipChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('warning', lang === 'th' ? 'กรุณาเลือกไฟล์รูปภาพ' : 'Image files only', lang === 'th' ? 'รองรับ JPG, PNG' : 'JPG or PNG supported');
      return;
    }
    setSlipFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      setSlipPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleVerifySlip = async (e) => {
    if (e) e.preventDefault();
    if (isAdvanceLocked) {
      const lockMsg = guildData?.guild?.advanceLockMessage || (
        lang === 'th'
          ? `เซิร์ฟเวอร์นี้มีวันใช้งานคงเหลือเกิน ${guildData?.guild?.maxAdvanceDays || 60} วันแล้ว (เหลือ ${remainingDays} วัน) จะสามารถเติมรอบใหม่ได้เมื่อวันคงเหลือต่ำกว่า ${guildData?.guild?.maxAdvanceDays || 60} วัน`
          : `This server has more than ${guildData?.guild?.maxAdvanceDays || 60} days remaining (${remainingDays} days left). You will be able to top up when remaining days are below ${guildData?.guild?.maxAdvanceDays || 60} days.`
      );
      onToast('warning', lang === 'th' ? 'จำกัดการเติมล่วงหน้า' : 'Advance Top-up Locked', lockMsg);
      return;
    }
    if (!guildId.trim()) {
      onToast('warning', lang === 'th' ? 'กรุณาระบุ Guild ID' : 'Missing Guild ID', lang === 'th' ? 'เลือกหรือกรอกไอดีเซิร์ฟเวอร์ก่อนครับ' : 'Provide Guild ID first');
      return;
    }
    if (!slipPreview) {
      onToast('warning', lang === 'th' ? 'กรุณาแนบรูปสลิป' : 'Missing Slip Image', lang === 'th' ? 'กรุณาเลือกรูปสลิปธนาคารที่มี QR Code ชัดเจนครับ' : 'Attach payslip image with QR');
      return;
    }

    setSubmittingSlip(true);
    try {
      const res = await fetch('/api/public/verify-slip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: guildId.trim(),
          userId: userId.trim(),
          slipImage: slipPreview,
          referralCode: referralCode.trim()
        })
      });
      const data = await res.json();
      if (data.success) {
        onToast('success', lang === 'th' ? 'ตรวจสอบสลิปสำเร็จ!' : 'Slip Verified!', lang === 'th' ? `ปลดล็อกผู้สนับสนุน +${data.addedDays} วัน (ยอด ${data.amount} บาท โดย ${data.senderName})` : `Added +${data.addedDays} Supporter days (${data.amount} THB)`);
        setSlipFile(null);
        setSlipPreview('');
        verifyGuild(guildId, userId);
      } else {
        onToast('error', lang === 'th' ? 'ตรวจสอบสลิปไม่สำเร็จ' : 'Verification Failed', data.error || 'Invalid slip');
      }
    } catch (err) {
      onToast('error', 'Error', err.message);
    } finally {
      setSubmittingSlip(false);
    }
  };

  const handleTopup = async (e) => {
    if (e) e.preventDefault();
    if (isAdvanceLocked) {
      const lockMsg = guildData?.guild?.advanceLockMessage || (
        lang === 'th'
          ? `เซิร์ฟเวอร์นี้มีวันใช้งานคงเหลือเกิน ${guildData?.guild?.maxAdvanceDays || 60} วันแล้ว (เหลือ ${remainingDays} วัน) จะสามารถเติมรอบใหม่ได้เมื่อวันคงเหลือต่ำกว่า ${guildData?.guild?.maxAdvanceDays || 60} วัน`
          : `This server has more than ${guildData?.guild?.maxAdvanceDays || 60} days remaining (${remainingDays} days left). You will be able to top up when remaining days are below ${guildData?.guild?.maxAdvanceDays || 60} days.`
      );
      onToast('warning', lang === 'th' ? 'จำกัดการเติมล่วงหน้า' : 'Advance Top-up Locked', lockMsg);
      return;
    }
    if (!guildId.trim()) {
      onToast('warning', lang === 'th' ? 'กรุณาระบุ Guild ID' : 'Missing Guild ID', lang === 'th' ? 'เลือกหรือกรอกไอดีเซิร์ฟเวอร์ก่อนครับ' : 'Provide Guild ID first');
      return;
    }
    if (!voucher.trim()) {
      onToast('warning', lang === 'th' ? 'กรุณาระบุลิงก์ซอง' : 'Missing Voucher', lang === 'th' ? 'วางลิงก์ซองของขวัญ TrueMoney ครับ' : 'Enter voucher link');
      return;
    }

    setSubmittingTopup(true);
    try {
      const res = await fetch('/api/public/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: guildId.trim(),
          userId: userId.trim(),
          voucher: voucher.trim(),
          referralCode: referralCode.trim()
        })
      });
      const data = await res.json();
      if (data.success) {
        if (data.cyclesUnlocked > 0) {
          const remText = data.currentBalance > 0
            ? (lang === 'th' ? ` (คงเหลือเศษสะสม ${data.currentBalance} บาทรอบหน้า)` : ` (${data.currentBalance} THB carried forward)`)
            : '';
          onToast(
            'success',
            lang === 'th' ? 'ปลดล็อกสถานะสำเร็จ!' : 'Supporter Unlocked!',
            lang === 'th'
              ? `ปลดล็อกวันผู้สนับสนุน +${data.addedDays} วัน (ยอด ${data.amount} บาท)${remText}`
              : `Added +${data.addedDays} Supporter days (${data.amount} THB)${remText}`
          );
        } else {
          onToast(
            'info',
            lang === 'th' ? 'สะสมยอดสำเร็จ!' : 'Deposit Accumulated!',
            lang === 'th'
              ? `สะสมแล้ว ${data.currentBalance}/${priceRate} บาท (ขาดอีก ${data.neededBaht} บาท เพื่อปลดล็อก 30 วัน)`
              : `Progress: ${data.currentBalance}/${priceRate} THB (needs ${data.neededBaht} THB more for 30 days)`
          );
        }
        setVoucher('');
        verifyGuild(guildId, userId);
      } else {
        onToast('error', lang === 'th' ? 'ทำรายการไม่สำเร็จ' : 'Transaction Failed', data.error || 'Voucher invalid');
      }
    } catch (err) {
      onToast('error', 'Error', err.message);
    } finally {
      setSubmittingTopup(false);
    }
  };

  const handleRedeemPromo = async (e) => {
    if (e) e.preventDefault();
    if (!guildId.trim()) {
      onToast('warning', lang === 'th' ? 'กรุณาระบุ Guild ID' : 'Missing Guild ID');
      return;
    }
    if (!promoCode.trim()) {
      onToast('warning', lang === 'th' ? 'กรุณาระบุโค้ด' : 'Missing Code');
      return;
    }

    setSubmittingPromo(true);
    try {
      const res = await fetch('/api/public/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: guildId.trim(),
          userId: userId.trim(),
          code: promoCode.trim()
        })
      });
      const data = await res.json();
      if (data.success) {
        onToast('success', lang === 'th' ? 'เคลมสิทธิ์สำเร็จ!' : 'Code Redeemed!', lang === 'th' ? `ได้รับสิทธิ์ ${data.campaignName} (+${data.addedDays} วัน)` : `Received +${data.addedDays} days`);
        setPromoCode('');
        verifyGuild(guildId, userId);
      } else {
        onToast('error', lang === 'th' ? 'เคลมไม่สำเร็จ' : 'Redeem Failed', data.error || 'Code invalid');
      }
    } catch (err) {
      onToast('error', 'Error', err.message);
    } finally {
      setSubmittingPromo(false);
    }
  };

  const copyReferralLink = () => {
    if (!guildData?.guild?.referralCode) return;
    const link = `${window.location.origin}/?ref=${guildData.guild.referralCode}`;
    navigator.clipboard.writeText(link);
    onToast('success', lang === 'th' ? 'คัดลอกลิงก์แล้ว' : 'Copied Link', link);
  };

  const formatExpiry = (timestamp) => {
    if (!timestamp || timestamp <= Date.now()) {
      return lang === 'th' ? 'ยังไม่มีสถานะ Supporter (ทั่วไป)' : 'No Active Supporter';
    }
    const diff = timestamp - Date.now();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    return `${days} ${lang === 'th' ? 'วัน' : 'days'} ${hours} ${lang === 'th' ? 'ชม.' : 'hrs'} (${new Date(timestamp).toLocaleDateString('th-TH')})`;
  };

  const priceRate = guildData?.config?.price30Days ?? publicConfig?.price30Days ?? 29;
  const priceLabel = lang === 'th' ? `${priceRate} บาท/30 วัน` : `${priceRate} THB / 30 days`;

  // Scrolls to a step card. Its field takes focus only with a mouse, so phones don't open the keyboard mid-scroll.
  const goToStep = (step) => {
    const card = document.getElementById(`step-${step}`);
    if (!card) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const field = window.matchMedia('(pointer: fine)').matches && card.querySelector('input:not(:disabled)');
    card.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    (field || card).focus({ preventScroll: true });
  };

  const isPlainClick = (e) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
  const stepLink = (step) => ({
    href: `#step-${step}`,
    onClick: (e) => {
      if (!isPlainClick(e)) return;
      e.preventDefault();
      goToStep(step);
    }
  });

  // Supporting needs a checked server first, so the main button goes to whichever step is next.
  const nextStep = guildData?.guild ? 'support' : 'guild';

  useEffect(() => {
    if (!startAtSupport) return;
    goToStep(nextStep);
    onSupportShown?.();
  }, [startAtSupport]);

  const { free, supporter } = PLAN_LIMITS;
  const isTh = lang === 'th';
  const songs = (n) => (isTh ? `${n} เพลง` : `${n} songs`);
  const perks = [
    { icon: IconMusic, label: isTh ? 'คิวเพลงสูงสุด' : 'Queue size', value: songs(supporter.queue) },
    { icon: IconHeadphones, label: isTh ? 'คุณภาพเสียง' : 'Audio quality', value: `${supporter.kbps} kbps HQ` },
    { icon: IconClock, label: isTh ? 'เพลงและคลิปยาว' : 'Long tracks', value: isTh ? `เกิน ${free.songMinutes} นาทีได้` : `Over ${free.songMinutes} min` },
    { icon: IconSparkles, label: 'Smart Autoplay', value: isTh ? 'เล่นต่อให้เอง' : 'Keeps playing' },
    { icon: IconBolt, label: 'Priority Slot', value: isTh ? 'มีช่องสำรอง' : 'Reserved slots' }
  ];
  const steps = [
    { id: 'guild', done: Boolean(guildData?.guild), title: isTh ? 'กรอก Guild ID' : 'Enter your Guild ID', hint: isTh ? 'เช็คว่าบอทอยู่ในเซิร์ฟเวอร์แล้ว' : 'Checks that the bot is in your server' },
    { id: 'compare', title: isTh ? 'เปรียบเทียบสิทธิ์' : 'Compare plans', hint: isTh ? 'ทั่วไปกับ Supporter ต่างกันตรงไหน' : 'Standard and Supporter side by side' },
    { id: 'support', title: isTh ? 'สนับสนุน' : 'Support', hint: isTh ? `${priceLabel} เปิดสิทธิ์ให้อัตโนมัติ` : `${priceLabel}, unlocks automatically` }
  ];
  const planRows = [
    { label: isTh ? 'คิวเพลงสูงสุด' : 'Queue size', free: songs(free.queue), plus: songs(supporter.queue) },
    { label: isTh ? 'คุณภาพเสียง' : 'Audio quality', free: `${free.kbps} kbps`, plus: `${supporter.kbps} kbps HQ` },
    { label: isTh ? 'ความยาวต่อเพลง' : 'Track length', free: isTh ? `ไม่เกิน ${free.songMinutes} นาที` : `Up to ${free.songMinutes} min`, plus: isTh ? `เกิน ${free.songMinutes} นาทีได้` : `Over ${free.songMinutes} min` },
    { label: isTh ? 'เพลย์ลิสต์ต่อครั้ง' : 'Per playlist', free: songs(free.playlist), plus: songs(supporter.playlist) },
    { label: isTh ? 'ช่องเล่นเพลง' : 'Stream slot', free: isTh ? 'ใช้ร่วมกัน เต็มต้องรอ' : 'Shared, may wait', plus: isTh ? 'Priority มีช่องสำรอง' : 'Priority, reserved' },
    { label: 'Smart Autoplay', free: isTh ? 'ไม่มี' : 'No', plus: isTh ? 'เล่นต่อให้เอง' : 'Included' },
    { label: isTh ? 'เปิดตรงจากลิงก์ (ตรงปก)' : 'Exact track from link', free: isTh ? 'ได้' : 'Yes', plus: isTh ? 'ได้' : 'Yes' }
  ];

  return (
    <div className="portal-page fade-in">
      
      {/* --- DYNAMIC LAUNCH CAMPAIGN ANNOUNCEMENT BANNER --- */}
      {activeCampaign && (
        <div style={{
          marginBottom: 32,
          padding: '24px 28px',
          borderRadius: 20,
          background: 'linear-gradient(135deg, rgba(0, 255, 136, 0.12) 0%, rgba(10, 15, 25, 0.95) 100%)',
          border: '1px solid rgba(0, 255, 136, 0.4)',
          boxShadow: '0 12px 40px rgba(0, 255, 136, 0.12)',
          position: 'relative',
          overflow: 'hidden'
        }}>
          {/* Ambient Glow */}
          <div style={{
            position: 'absolute',
            top: -40,
            right: -40,
            width: 180,
            height: 180,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(0, 255, 136, 0.25) 0%, transparent 70%)',
            pointerEvents: 'none'
          }} />

          {/* Top Pill Row */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(0, 255, 136, 0.18)',
              border: '1px solid #34D399',
              color: '#34D399',
              fontSize: 15,
              fontWeight: 800,
              letterSpacing: '0.04em',
              textTransform: 'uppercase'
            }}>
              <span>{activeCampaign.announcement?.badgeText || '✦ BETA LAUNCH'}</span>
            </div>

            {activeCampaign.announcement?.showCountdown !== false && activeCampaign.endsAt && (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 14px',
                borderRadius: 999,
                background: 'rgba(251, 191, 36, 0.12)',
                border: '1px solid rgba(251, 191, 36, 0.4)',
                color: '#FBBF24',
                fontSize: 15,
                fontWeight: 700
              }}>
                <IconClock size={14} />
                <span>{formatCountdown(activeCampaign.endsAt, lang)}</span>
              </div>
            )}
          </div>

          {/* Title & Subtitle */}
          <h2 style={{
            fontSize: 'clamp(1.4rem, 3vw, 1.85rem)',
            fontWeight: 800,
            color: '#FFFFFF',
            lineHeight: 1.3,
            margin: '0 0 10px 0',
            letterSpacing: '-0.02em'
          }}>
            {activeCampaign.announcement?.bannerTitle || activeCampaign.name}
          </h2>

          {activeCampaign.announcement?.bannerSubtitle && (
            <p style={{
              fontSize: 'clamp(13px, 1.8vw, 14.5px)',
              lineHeight: 1.6,
              color: '#CBD5E1',
              margin: '0 0 16px 0',
              maxWidth: 900
            }}>
              {activeCampaign.announcement.bannerSubtitle}
            </p>
          )}

          {/* 3 Bullet Info Points */}
          {Array.isArray(activeCampaign.announcement?.infoPoints) && activeCampaign.announcement.infoPoints.length > 0 && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 12,
              marginTop: 14,
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              paddingTop: 16
            }}>
              {activeCampaign.announcement.infoPoints.map((point, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 12,
                    background: 'rgba(0, 0, 0, 0.35)',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    fontSize: 15,
                    lineHeight: 1.55,
                    color: '#E2E8F0'
                  }}
                >
                  <div style={{ color: '#34D399', fontWeight: 700, marginBottom: 4 }}>
                    • {point.split(':')[0]}
                  </div>
                  <div style={{ color: '#94A3B8', fontSize: 15 }}>
                    {point.includes(':') ? point.split(':').slice(1).join(':').trim() : point}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 1. HERO: what it is, what the server gets, and the two ways in */}
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-wave" aria-hidden="true">
          {[22, 38, 28, 54, 42, 70, 48, 34, 65, 84, 58, 92, 68, 80, 46, 62, 38, 74, 44, 58, 30, 46, 24].map((h, i) => (
            <span key={i} style={{ height: `${h}%` }} />
          ))}
        </div>

        <div className="hero-copy">
          <p className="hero-badge">✦ GOOLIX SUPPORTER PERKS</p>
          <h1 id="hero-title">
            {isTh ? (
              <>
                เปิดเพลงลื่นไหล ไม่มีสะดุดกลางคัน<br />
                และขยายคอมมูของเราให้เติบโต
              </>
            ) : (
              <>
                Seamless music, no interruptions<br />
                And help our community grow
              </>
            )}
          </h1>
          <p className="hero-lead">
            {isTh
              ? 'เพลิดเพลินกับเสียงคุณภาพสูงและช่องสตรีมพิเศษที่ไม่ต้องรอคิวกับห้องทั่วไป ฟังต่อเนื่องยาวนานด้วยระบบรันเพลงอัตโนมัติ เพียงร่วมสนับสนุนค่าบริการเซิร์ฟเวอร์'
              : 'Enjoy high-quality audio and priority stream slots kept apart from the free ones, plus automatic playback that keeps the music going. Simply support the server running costs.'}
          </p>

          <div className="hero-cta">
            <a {...stepLink(nextStep)} className="btn btn-primary btn-lg">
              <IconSparkles size={19} stroke={2} aria-hidden="true" />
              <span>{isTh ? 'สนับสนุนเซิร์ฟเวอร์' : 'Support your server'} {priceLabel}</span>
            </a>
            <a
              href="/addbot"
              onClick={(e) => {
                if (!onNavigateAddBot || !isPlainClick(e)) return;
                e.preventDefault();
                onNavigateAddBot();
              }}
              className="btn btn-discord btn-lg"
            >
              <IconBrandDiscord size={20} stroke={1.9} aria-hidden="true" />
              <span>{isTh ? 'เพิ่มบอท' : 'Add Bot'}</span>
            </a>
          </div>
          <p className="hero-note">
            {isTh
              ? 'เซิร์ฟเวอร์ที่ยังไม่มี GOOLIX ให้เพิ่มบอทก่อน แล้วค่อยกลับมาสนับสนุน'
              : 'No GOOLIX in your server yet? Add the bot first, then come back to support.'}
          </p>
        </div>

        <div className="hero-perks">
          <h2>{isTh ? 'ทุกคนในเซิร์ฟเวอร์ได้ใช้ร่วมกัน' : 'What the whole server gets'}</h2>
          <ul>
            {perks.map(({ icon: Icon, label, value }) => (
              <li key={label}>
                <Icon size={20} stroke={1.8} aria-hidden="true" />
                <span>{label}</span>
                <strong>{value}</strong>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 2. EARLY-BIRD DROP BANNER (When Active) */}
      {guildData?.campaign && (
        <div className="glass-panel" style={{
          padding: '16px 22px',
          marginBottom: 24,
          border: '1px solid rgba(16, 185, 129, 0.35)',
          background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.08) 0%, rgba(14, 20, 34, 0.98) 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#34D399'
            }}>
              <IconGift size={20} stroke={1.8} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px' }}>
                <span style={{ fontWeight: 800, fontSize: 16, color: '#FFF' }}>
                  {guildData.campaign.name}
                </span>
                <span className="slime-badge" style={{ fontSize: 13, padding: '2px 8px' }}>
                  FREE {guildData.campaign.days || 30} DAYS
                </span>
              </div>
              <div style={{ fontSize: 15, color: 'var(--text-sub)', marginTop: 2 }}>
                {lang === 'th' ? 'สิทธิ์เปิดตัวเซิร์ฟเวอร์ เหลือเพียง' : 'Launch Drop remaining:'}{' '}
                <strong style={{ color: '#34D399' }}>{guildData.campaign.remaining}</strong> / {guildData.campaign.maxClaims} {lang === 'th' ? 'สิทธิ์' : 'claims'}
                {guildData.campaign.expiresAt && (
                  <span style={{ marginLeft: 8 }}>
                    • {lang === 'th' ? 'หมดเขต:' : 'Ends:'} <strong style={{ color: 'var(--amber-warn)' }}>{new Date(guildData.campaign.expiresAt).toLocaleDateString('th-TH')}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          <form onSubmit={handleRedeemPromo} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="text"
              placeholder={lang === 'th' ? 'กรอกรหัสแคมเปญ...' : 'Promo code...'}
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              aria-label={lang === 'th' ? 'รหัสแคมเปญ' : 'Promo code'}
              style={{ width: 170 }}
            />
            <button type="submit" disabled={submittingPromo} className="btn btn-primary">
              {submittingPromo ? '...' : (lang === 'th' ? 'รับสิทธิ์' : 'Claim')}
            </button>
          </form>
        </div>
      )}

      {/* 3. THREE STEPS: Guild ID, compare, support */}
      <ol className="flow" aria-label={isTh ? 'ขั้นตอนการสนับสนุน' : 'How to support'}>
        {steps.map((step, i) => (
          <li key={step.id} className={step.done ? 'is-done' : undefined}>
            <a {...stepLink(step.id)}>
              <span className="terminal-badge">{step.done ? <IconCheck size={18} stroke={2.6} aria-label={isTh ? 'เสร็จแล้ว' : 'Done'} /> : i + 1}</span>
              <span>
                <strong>{step.title}</strong>
                <small>{step.hint}</small>
              </span>
            </a>
          </li>
        ))}
      </ol>

      <div className="steps-layout">
        <div className="steps-column">

          {/* STEP 1: TARGET GUILD */}
          <section id="step-guild" tabIndex={-1} className="glass-panel step-card" aria-labelledby="step-guild-title">
            <div className="step-head">
              <span className="terminal-badge" aria-hidden="true">1</span>
              <div>
                <h2 id="step-guild-title">{isTh ? 'กรอก Guild ID ของเซิร์ฟเวอร์' : 'Enter your Guild ID'}</h2>
                <p>{isTh ? 'ระบบจะเช็คว่าบอทอยู่ในเซิร์ฟเวอร์นี้และมีสถานะอะไร' : 'We check that the bot is in this server and what status it has'}</p>
              </div>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); verifyGuild(); }}>
              <label className="field-label" htmlFor="guild-id">Discord Guild ID (Server ID)</label>
              <div className="field-row">
                <input
                  id="guild-id"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  className={`mono${guildError ? ' field-invalid' : ''}`}
                  placeholder={isTh ? 'เช่น 809106810929807361' : 'e.g. 809106810929807361'}
                  value={guildId}
                  aria-invalid={Boolean(guildError)}
                  aria-describedby="guild-result"
                  onChange={(e) => {
                    setGuildId(e.target.value.trim());
                    if (guildError) setGuildError(null);
                  }}
                />
                <button type="submit" disabled={loadingGuild} className="btn">
                  <IconSearch size={17} aria-hidden="true" />
                  <span>{loadingGuild ? (isTh ? 'กำลังค้นหา' : 'Searching') : (isTh ? 'ค้นหา' : 'Search')}</span>
                </button>
              </div>
            </form>

            <details className="guild-help">
              <summary>
                <IconHelp size={17} aria-hidden="true" />
                <span>{isTh ? 'หา Guild ID ได้ที่ไหน' : 'Where do I find the Guild ID?'}</span>
              </summary>
              <ol>
                <li>{isTh ? 'ใน Discord เปิด User Settings > Advanced แล้วเปิด Developer Mode' : 'In Discord, open User Settings > Advanced and turn on Developer Mode'}</li>
                <li>{isTh ? 'คลิกขวาที่ไอคอนเซิร์ฟเวอร์ (มือถือให้กดค้าง)' : 'Right-click your server icon (press and hold on mobile)'}</li>
                <li>{isTh ? 'เลือก Copy Server ID แล้วนำมาวางในช่องนี้' : 'Choose Copy Server ID and paste it here'}</li>
              </ol>
            </details>

            <div id="guild-result" aria-live="polite">
              {guildData?.guild ? (
                <div className="plate">
                  <div className="guild-id">
                    {guildData.guild.icon ? (
                      <img src={guildData.guild.icon} alt="" className="guild-icon" />
                    ) : (
                      <div className="guild-icon" aria-hidden="true">
                        {guildData.guild.name ? guildData.guild.name.substring(0, 2).toUpperCase() : 'BN'}
                      </div>
                    )}
                    <div>
                      <div className="guild-name">
                        <span>{guildData.guild.name}</span>
                        <IconCircleCheck size={18} aria-hidden="true" />
                      </div>
                      <div className="guild-meta">
                        <span>ID: {guildData.guild.id}</span>
                        <span>{guildData.guild.memberCount || 0} {isTh ? 'สมาชิก' : 'members'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="guild-status">
                    <span>
                      {isTh ? 'สถานะ:' : 'Status:'}
                      <strong className={guildData.guild.isSupporter ? 'is-supporter' : undefined}>
                        {guildData.guild.isSupporter ? <IconShieldCheck size={18} aria-hidden="true" /> : null}
                        {guildData.guild.isSupporter ? 'SUPPORTER' : (isTh ? 'ทั่วไป (STANDARD)' : 'STANDARD')}
                      </strong>
                    </span>
                    <a {...stepLink('support')} className="btn">
                      <span>{isTh ? 'ไปขั้นตอนสนับสนุน' : 'Go to support'}</span>
                      <IconArrowRight size={17} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              ) : guildError ? (
                <div className="plate plate-error">
                  <IconAlertCircle size={28} aria-hidden="true" />
                  <div>
                    <strong>{isTh ? 'ไม่พบบอท GOOLIX ในเซิร์ฟเวอร์นี้' : 'GOOLIX Bot Not Found'}</strong>
                    {isTh
                      ? 'ไม่พบบอทในเซิร์ฟเวอร์ ID นี้ กรุณาตรวจสอบ ID ให้ถูกต้อง หรือเชิญบอท GOOLIX เข้าเซิร์ฟเวอร์ก่อนเติมเงิน'
                      : 'Bot is not in this server. Please check the Guild ID or invite GOOLIX to your server before top-up.'}
                  </div>
                  <a href={botInviteUrl} target="_blank" rel="noreferrer" className="btn btn-discord">
                    <IconBrandDiscord size={18} aria-hidden="true" />
                    <span>{isTh ? 'เชิญบอทเข้าเซิร์ฟเวอร์' : 'Invite GOOLIX Bot'}</span>
                    <IconExternalLink size={16} aria-hidden="true" />
                  </a>
                </div>
              ) : (
                <div className="plate plate-empty">
                  <IconServer size={24} aria-hidden="true" />
                  <span>{isTh ? 'ผลการตรวจสอบเซิร์ฟเวอร์จะแสดงตรงนี้' : 'Your server status will show here'}</span>
                </div>
              )}
            </div>
          </section>

          {/* STEP 2: PLAN COMPARISON */}
          <section id="step-compare" tabIndex={-1} className="glass-panel step-card" aria-labelledby="step-compare-title">
            <div className="step-head">
              <span className="terminal-badge" aria-hidden="true">2</span>
              <div>
                <h2 id="step-compare-title">{isTh ? 'เปรียบเทียบสิทธิประโยชน์' : 'Plan comparison'}</h2>
                <p>{isTh ? 'สิทธิ์ระดับเซิร์ฟเวอร์ ปลดล็อกพร้อมกันทุกคนในห้องเสียง' : 'Unlocks for everyone in the server at once'}</p>
              </div>
              <span className="price-chip">{priceLabel}</span>
            </div>

            <table className="plan-table" aria-labelledby="step-compare-title">
              <thead>
                <tr>
                  <td />
                  <th scope="col">{isTh ? 'ทั่วไป' : 'Standard'}</th>
                  <th scope="col" className="is-plus">Supporter</th>
                </tr>
              </thead>
              <tbody>
                {planRows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.free}</td>
                    <td className="is-plus">{row.plus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        {/* STEP 3: CHECKOUT */}
        <section id="step-support" tabIndex={-1} className="glass-panel step-card" aria-labelledby="step-support-title">
          <div className="step-head">
            <span className="terminal-badge" aria-hidden="true">3</span>
            <div>
              <h2 id="step-support-title">{isTh ? 'สนับสนุนเซิร์ฟเวอร์' : 'Support your server'}</h2>
              <p>{isTh ? 'ร่วมสมทบทุนค่าใช้จ่ายด้านเซิร์ฟเวอร์เพื่อรับสิทธิ์ Priority Slot และสถานะ SUPPORTER (ไม่คืนเงินทุกกรณี)' : 'Contribute to server costs for Priority Slot & SUPPORTER status (Non-refundable)'}</p>
            </div>
          </div>

          <div className="pay-tabs" role="group" aria-label={isTh ? 'วิธีรับสิทธิ์' : 'How to unlock'}>
            <button type="button" aria-pressed={formTab === 'voucher'} onClick={() => setFormTab('voucher')}>
              <IconTrueMoneyVoucher size={18} alt="" />
              <span>{isTh ? 'ซอง TrueMoney' : 'TrueMoney Voucher'}</span>
            </button>
            <button type="button" aria-pressed={formTab === 'promo'} onClick={() => setFormTab('promo')}>
              <IconGift size={17} aria-hidden="true" />
              <span>{isTh ? 'โค้ดกิจกรรม' : 'Promo Drop'}</span>
            </button>
          </div>


          {/* Form Content */}
          {formTab === 'voucher' ? (
            <form onSubmit={handleTopup} style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
              
              {/* Supporter Accumulation Pot */}
              {(() => {
                const potBalance = guildData?.guild?.balanceBaht || 0;
                const potNeeded = Math.max(0, priceRate - potBalance);
                const potPercent = Math.min(100, Math.round((potBalance / Math.max(1, priceRate)) * 100));
                return (
                  <div style={{
                    marginBottom: 14,
                    padding: '13px 15px',
                    borderRadius: 12,
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid ' + (potBalance > 0 ? 'rgba(16, 185, 129, 0.3)' : 'rgba(255, 255, 255, 0.08)'),
                    position: 'relative'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <IconFlame size={15} style={{ color: '#34D399' }} />
                        <span style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF' }}>
                          {lang === 'th' ? 'หลอดสะสมยอดสนับสนุน' : 'Supporter Accumulation Pot'}
                        </span>
                      </div>
                      <div style={{
                        fontSize: 14,
                        fontWeight: 800, whiteSpace: 'nowrap',
                        color: potBalance > 0 ? '#34D399' : 'var(--text-dim)',
                        background: potBalance > 0 ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255, 255, 255, 0.05)',
                        padding: '2px 8px',
                        borderRadius: 6,
                        border: '1px solid ' + (potBalance > 0 ? 'rgba(16, 185, 129, 0.3)' : 'rgba(255, 255, 255, 0.08)')
                      }}>
                        {potBalance} / {priceRate} {lang === 'th' ? 'บาท' : 'THB'}
                      </div>
                    </div>

                    {/* Progress Bar Track */}
                    <div style={{
                      height: 9,
                      width: '100%',
                      borderRadius: 999,
                      background: 'rgba(255, 255, 255, 0.08)',
                      overflow: 'hidden',
                      position: 'relative'
                    }}>
                      <div style={{
                        height: '100%',
                        width: `${potPercent}%`,
                        background: '#10B981',
                        borderRadius: 999,
                        transition: 'width 0.4s ease',
                        boxShadow: 'none'
                      }} />
                    </div>

                    {/* Status Pill / Caption */}
                    <div style={{
                      fontSize: 14,
                      marginTop: 8,
                      color: potBalance > 0 ? '#E2E8F0' : 'var(--text-dim)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8
                    }}>
                      <span>
                        {guildData?.guild ? (
                          potBalance > 0
                            ? (lang === 'th' ? `สะสมแล้ว ${potBalance}/${priceRate} บาท (ขาดอีก ${potNeeded} บาท เพื่อปลดล็อก 30 วัน)` : `Progress: ${potBalance}/${priceRate} THB (needs ${potNeeded} THB more)`)
                            : (lang === 'th' ? `สะสม 0/${priceRate} บาท (เติมซองขั้นต่ำ 10 บาท หรือ ${priceRate} บาทเพื่อปลดล็อกทันที)` : `0/${priceRate} THB (min 10 THB, or ${priceRate} THB to unlock)`)
                        ) : (
                          lang === 'th' ? 'เลือกหรือค้นหา Guild ID เพื่อดูหลอดสะสมของเซิร์ฟเวอร์' : 'Verify a Guild ID to view server pot'
                        )}
                      </span>
                      <span style={{ fontWeight: 700, color: '#34D399', fontSize: 14 }}>
                        {potPercent}%
                      </span>
                    </div>

                    {/* Compact rules summary */}
                    <div style={{
                      fontSize: 14,
                      color: 'var(--text-dim)',
                      marginTop: 8,
                      paddingTop: 8,
                      borderTop: '1px dashed rgba(255, 255, 255, 0.08)',
                      lineHeight: 1.5
                    }}>
                      {activeCampaign?.topupPolicy
                        ? (lang === 'th'
                            ? `ขั้นต่ำ 10 บาท/ซอง • ครบ ${priceRate} บาท ปลดล็อก 30 วัน • สะสมได้สูงสุด ${activeCampaign.topupPolicy.maxAccumulatedDays || 37} วัน`
                            : `Min 10 THB/voucher • ${priceRate} THB unlocks 30 days • Max ${activeCampaign.topupPolicy.maxAccumulatedDays || 37} days`)
                        : (lang === 'th'
                            ? `ขั้นต่ำ 10 บาท/ซอง • ครบ ${priceRate} บาท ปลดล็อก 30 วัน (เศษเงินทบยอดรอบหน้า อายุ 60 วัน • สะสมวันสูงสุด 90 วัน)`
                            : `Min 10 THB/voucher • ${priceRate} THB unlocks 30 days (excess carries 60 days • max 90 days)`)}
                    </div>
                  </div>
                );
              })()}

              {/* Advance Lock Alert (When remainingDays > 60) */}
              {isAdvanceLocked && (
                <div style={{
                  marginBottom: 14,
                  padding: '12px 15px',
                  borderRadius: 12,
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  fontSize: 15,
                  lineHeight: 1.5,
                  color: '#FDE68A',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10
                }}>
                  <IconLock size={18} style={{ color: '#FBBF24', flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <div style={{ fontWeight: 800, color: '#FBBF24', marginBottom: 2 }}>
                      {lang === 'th' ? 'จำกัดการเติมล่วงหน้า (Advance Lock)' : 'Advance Top-up Locked'}
                    </div>
                    <div>
                      {guildData?.guild?.advanceLockMessage || (
                        lang === 'th'
                          ? `เซิร์ฟเวอร์นี้มีวันใช้งานคงเหลือเกิน ${guildData?.guild?.maxAdvanceDays || 60} วันแล้ว (เหลือ ${remainingDays} วัน) จะสามารถเติมรอบใหม่ได้เมื่อวันคงเหลือต่ำกว่า ${guildData?.guild?.maxAdvanceDays || 60} วัน`
                          : `This server has more than ${guildData?.guild?.maxAdvanceDays || 60} days remaining (${remainingDays} days left). You will be able to top up when remaining days are below ${guildData?.guild?.maxAdvanceDays || 60} days.`
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Voucher URL Input */}
              <div style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 12 }}>
                  <label htmlFor="voucher-link" className="field-label" style={{ marginBottom: 0 }}>
                    {lang === 'th' ? 'ลิงก์ซองของขวัญ TrueMoney' : 'TrueMoney Voucher Link'} <span style={{ color: '#EF4444' }}>*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowVoucherGuideModal(true)}
                    className="text-button"
                  >
                    <IconHelp size={13} />
                    <span>{lang === 'th' ? 'วิธีสร้างซองของขวัญ' : 'How to create voucher?'}</span>
                  </button>
                </div>

                <div className="field-row">
                  <input
                    id="voucher-link"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    aria-describedby="voucher-hint"
                    placeholder={isAdvanceLocked ? (guildData?.guild?.advanceLockMessage || (lang === 'th' ? `เซิร์ฟเวอร์มีวันคงเหลือเกิน ${guildData?.guild?.maxAdvanceDays || 60} วันแล้ว` : `Remaining days > ${guildData?.guild?.maxAdvanceDays || 60} days`)) : "https://gift.truemoney.com/campaign/?v=..."}
                    value={voucher}
                    onChange={(e) => setVoucher(e.target.value)}
                    disabled={isAdvanceLocked}
                    required={!isAdvanceLocked}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (isMaxStacked) return;
                      try {
                        const text = await navigator.clipboard.readText();
                        if (text && text.trim()) {
                          setVoucher(text.trim());
                          onToast('info', lang === 'th' ? 'วางสำเร็จ' : 'Pasted', lang === 'th' ? 'วางลิงก์จากคลิปบอร์ดแล้ว' : 'Pasted from clipboard');
                        } else {
                          onToast('warning', lang === 'th' ? 'คลิปบอร์ดว่างเปล่า' : 'Empty Clipboard', lang === 'th' ? 'ไม่พบข้อความในคลิปบอร์ดครับ' : 'No text in clipboard');
                        }
                      } catch {
                        onToast('warning', lang === 'th' ? 'ไม่สามารถเข้าถึงคลิปบอร์ด' : 'Permission Required', lang === 'th' ? 'กรุณากดวาง (Paste) ด้วยตนเองครับ' : 'Please paste manually');
                      }
                    }}
                    disabled={isMaxStacked}
                    title={lang === 'th' ? 'กดเพื่อวางลิงก์ซองจากคลิปบอร์ด' : 'Paste voucher link from clipboard'}
                    className="btn"
                  >
                    <IconClipboard size={15} />
                    <span>{lang === 'th' ? 'วางลิงก์' : 'Paste'}</span>
                  </button>
                </div>

                <div id="voucher-hint" className="field-hint">
                  {lang === 'th' ? 'สร้างซองของขวัญแบบ "แบ่งเท่ากัน 1 คน" ในแอป TrueMoney' : 'Set to equal amount, 1 recipient'}
                </div>
              </div>

              {/* Referral Code Input */}
              <div style={{ marginBottom: 14 }}>
                <label htmlFor="referral-code" className="field-label">
                  {lang === 'th' ? 'รหัสชวนเพื่อน (ถ้ามี)' : 'Referral Code (Optional)'}
                </label>
                {guildData?.referralConfig?.enabled === false ? (
                  <div style={{ padding: '9px 12px', background: 'rgba(255, 255, 255, 0.025)', border: '1px solid rgba(255, 255, 255, 0.07)', borderRadius: 10, fontSize: 15, color: 'var(--text-dim)' }}>
                    {lang === 'th' ? 'แคมเปญชวนเพื่อนปิดรับสิทธิ์ชั่วคราวครับ' : 'Referral program is temporarily paused'}
                  </div>
                ) : (guildData?.referralConfig?.expiresAt && Date.now() > guildData.referralConfig.expiresAt) ? (
                  <div style={{ padding: '9px 12px', background: 'rgba(255, 255, 255, 0.025)', border: '1px solid rgba(255, 255, 255, 0.07)', borderRadius: 10, fontSize: 15, color: 'var(--text-dim)' }}>
                    {lang === 'th'
                      ? `โปรโมชั่นโค้ดชวนเพื่อนหมดเขตแล้ว (${new Date(guildData.referralConfig.expiresAt).toLocaleDateString('th-TH')})`
                      : `Referral promo has ended (${new Date(guildData.referralConfig.expiresAt).toLocaleDateString()})`}
                  </div>
                ) : (
                  <>
                    <div className="field-row">
                      <input
                        id="referral-code"
                        className="mono"
                        type="text"
                        autoComplete="off"
                        placeholder={lang === 'th' ? 'เช่น REF-27641D หรือ VIPPLUS' : 'e.g. REF-27641D'}
                        value={referralCode}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase();
                          setReferralCode(val);
                          if (!val) setReferrerName('');
                        }}
                        disabled={isMaxStacked}
                      />
                      <button
                        type="button"
                        onClick={handleApplyReferral}
                        disabled={isMaxStacked}
                        className="btn"
                      >
                        {lang === 'th' ? 'ใช้โค้ด' : 'Apply'}
                      </button>
                    </div>

                    {referrerName && (
                      <div style={{ fontSize: 14, color: '#34D399', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                        <IconCircleCheck size={13} />
                        <span>{lang === 'th' ? `ผู้แนะนำ: เซิร์ฟเวอร์ ${referrerName}` : `Referrer: ${referrerName}`}</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Confirm Support Button */}
              <div style={{ marginTop: 4 }}>
                <button
                  type="submit"
                  disabled={isMaxStacked || submittingTopup}
                  className="btn btn-primary"
                  style={{
                    width: '100%',
                    padding: '13px 18px',
                    fontSize: 16,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    borderRadius: 12,
                    opacity: isMaxStacked ? 0.6 : 1,
                    cursor: isMaxStacked ? 'not-allowed' : 'pointer',
                    background: isMaxStacked ? 'rgba(255, 255, 255, 0.08)' : undefined,
                    borderColor: isMaxStacked ? 'rgba(255, 255, 255, 0.15)' : undefined
                  }}
                >
                  {isAdvanceLocked ? (
                    <>
                      <IconLock size={16} />
                      <span>{guildData?.guild?.advanceLockMessage ? (lang === 'th' ? `จำกัดการเติมล่วงหน้า (เหลือ ${remainingDays} วัน)` : `Advance Top-up Locked (${remainingDays}d)`) : (lang === 'th' ? `วันคงเหลือเกิน ${guildData?.guild?.maxAdvanceDays || 60} วัน (เหลือ ${remainingDays} วัน)` : `Locked: ${remainingDays} Days Left`)}</span>
                    </>
                  ) : submittingTopup ? (
                    <span>{lang === 'th' ? 'กำลังตรวจสอบยอดและทำรายการ...' : 'Verifying Voucher...'}</span>
                  ) : (
                    <>
                      <IconTrueMoneyVoucher size={20} alt="" style={{ borderRadius: 3 }} />
                      <span>{lang === 'th' ? 'ยืนยันการร่วมสมทบทุนค่าเซิร์ฟเวอร์' : 'Confirm Infrastructure Contribution'}</span>
                    </>
                  )}
                </button>

                <div style={{ fontSize: 14, color: 'var(--text-dim)', textAlign: 'center', textWrap: 'balance', marginTop: 8 }}>
                  {lang === 'th'
                    ? 'เงินสมทบทุนจะนำไปจัดสรรทรัพยากรเซิร์ฟเวอร์ทันที และขอสงวนสิทธิ์ไม่คืนเงินทุกกรณี'
                    : 'Contributions are allocated immediately and are non-refundable.'}
                </div>
              </div>

              {/* Discord Support Help Strip (Post-CTA Secondary Support) */}
              <div style={{
                marginTop: 14,
                padding: '9px 12px',
                borderRadius: 10,
                background: 'rgba(255, 255, 255, 0.025)',
                border: '1px solid rgba(255, 255, 255, 0.07)',
                fontSize: 14,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                columnGap: 12,
                color: 'var(--text-sub)'
              }}>
                <span>{lang === 'th' ? 'พบปัญหาทางเทคนิคหรือสถานะไม่อัปเดต?' : 'Having technical issues?'}</span>
                <a
                  href="https://discord.com/users/640276519603929103"
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    color: '#93C5FD',
                    fontWeight: 600,
                    textDecoration: 'none',
                    fontSize: 14,
                    display: 'inline-flex',
                    alignItems: 'center',
                    minHeight: 44,
                    gap: 4,
                    whiteSpace: 'nowrap'
                  }}
                >
                  <span>{lang === 'th' ? 'ติดต่อทีมงาน Discord' : 'Discord Support'}</span>
                  <IconArrowRight size={12} />
                </a>
              </div>
            </form>
          ) : (
            /* Promo Code Drop Tab */
            <form onSubmit={handleRedeemPromo} style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
              <div style={{ marginBottom: 16 }}>
                <label htmlFor="promo-code" className="field-label">
                  {lang === 'th' ? 'รหัสโค้ดกิจกรรม (Early-Bird Drop Code)' : 'Promo Code'}
                </label>
                <input
                  id="promo-code"
                  autoComplete="off"
                  type="text"
                  placeholder={lang === 'th' ? 'กรอกรหัสแคมเปญ เช่น EARLY30' : 'Enter promo code...'}
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  required
                />
                <div className="field-hint">
                  {lang === 'th' ? 'รหัสโปรโมชันแจกสิทธิ์ผู้สนับสนุนเซิร์ฟเวอร์ฟรี' : 'Redeem limited campaign code for free Supporter perks'}
                </div>
              </div>

              <div style={{ marginTop: 'auto' }}>
                <button
                  type="submit"
                  disabled={submittingPromo}
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '13px 18px', fontSize: 16 }}
                >
                  {submittingPromo ? (
                    <span>{lang === 'th' ? 'กำลังตรวจสอบสิทธิ์...' : 'Claiming...'}</span>
                  ) : (
                    <>
                      <IconGift size={16} />
                      <span>{lang === 'th' ? 'ยืนยันรับสิทธิ์โปรโมชัน' : 'Claim Promo Perk'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* Security & Automation Footer */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-around',
            paddingTop: 12,
            marginTop: 14,
            borderTop: '1px solid rgba(255, 255, 255, 0.06)',
            fontSize: 14,
            color: 'var(--text-dim)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <IconCircleCheck size={14} style={{ color: '#34D399' }} />
              <span>{lang === 'th' ? 'ระบบประมวลผลอัตโนมัติ' : 'Automated Verification'}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <IconBolt size={14} style={{ color: '#34D399' }} />
              <span>{lang === 'th' ? 'รับสิทธิ์ทันทีหลังยืนยัน' : 'Instant Activation'}</span>
            </div>
          </div>

        </section>

      </div>

      {/* 4. TERMS OF SERVICE & LEGAL DISCLAIMER ACCORDION */}
      <section style={{
        padding: '20px 24px',
        borderRadius: 16,
        background: 'rgba(255, 255, 255, 0.02)',
        border: '1px solid var(--border-subtle)',
        marginBottom: 24
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 16,
          paddingBottom: 12,
          borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
          flexWrap: 'wrap',
          gap: 12
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 16, color: '#FFFFFF' }}>
            <IconFileText size={16} style={{ color: '#34D399' }} />
            <span>{lang === 'th' ? 'ข้อกำหนดและเงื่อนไขการสนับสนุน (Disclaimer & Terms of Use)' : 'Terms of Service & Disclaimer'}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowTosModal(true)}
            className="text-button"
          >
            <span>{lang === 'th' ? 'อ่านข้อตกลงฉบับเต็ม' : 'Read Full Terms'}</span>
            <IconArrowRight size={13} />
          </button>
        </div>

        {/* 4-Item Interactive Accordion */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[
            {
              id: 'donation',
              title: lang === 'th' ? '1. โมเดลการสนับสนุนและหลอดสะสมยอด (Supporter Pot Model)' : '1. Supporter Pot & Cycle Model',
              preview: lang === 'th' ? 'ระบบสะสมยอดตามอัตราที่กำหนดต่อรอบ 30 วัน (รับซอง TrueMoney ขั้นต่ำ 10 บาท สะสมครบยอดปลดล็อกทันที)' : 'Accumulation pot per 30-day cycle at the current portal rate (min 10 THB per voucher; unlocks immediately once target is reached).',
              content: lang === 'th' ? 'ระบบกำหนดอัตราการสนับสนุนเซิร์ฟเวอร์ต่อระยะเวลา 30 วัน (สถานะ SUPPORTER) ตามอัตราที่แสดงบนหน้าเว็บไซต์ ณ ขณะนั้น โดยรับผ่านช่องทางที่ระบบรองรับ (ซองของขวัญ TrueMoney ขั้นต่ำ 10 บาท/ซอง หรือ PromptPay) ผู้สนับสนุนสามารถส่งยอดสะสมได้เรื่อยๆ เมื่อยอดรวมครบตามเกณฑ์ของรอบ ระบบจะเปิดสถานะ SUPPORTER 30 วันให้อัตโนมัติทันที และหากมีเงินส่วนเกิน ระบบจะเก็บยอดคงเหลือไว้ในหลอดสะสมสำหรับรอบถัดไป ทั้งนี้อัตราการสนับสนุนอาจมีการปรับเปลี่ยนตามต้นทุนเซิร์ฟเวอร์โดยยึดราคาที่แสดง ณ วันที่ทำรายการ' : 'Server support operates on a 30-day SUPPORTER cycle at the prevailing rate displayed on the portal at the time of contribution. Contributions accumulate in the server pot; once the current cycle target is reached, 30 days of SUPPORTER access unlock automatically and any excess balance carries forward to the next cycle. Rates may be adjusted according to infrastructure costs and apply to new transactions going forward.'
            },
            {
              id: 'nonrefundable',
              title: lang === 'th' ? '2. อายุของยอดสะสมและนโยบายไม่คืนเงิน (Pot Validity & Non-refundable)' : '2. Pot Validity & Non-refundable Policy',
              preview: lang === 'th' ? 'ยอดสะสมที่ยังไม่ครบรอบมีอายุ 60 วันนับจากการเติมล่าสุด และขอสงวนสิทธิ์ไม่คืนเงินทุกกรณี' : 'Unfinished pots expire after 60 days of inactivity. All contributions are strictly non-refundable.',
              content: lang === 'th' ? 'ยอดเงินสะสมที่ยังไม่ครบตามเกณฑ์ปลดล็อกของรอบ จะมีอายุ 60 วันนับจากวันที่เติมเงินครั้งล่าสุด หากไม่มีการเติมต่อภายในระยะเวลาดังกล่าว ยอดค้างสะสมจะถูกตัดเข้ากองทุนบำรุงรักษาโครงสร้างพื้นฐานเซิร์ฟเวอร์ และเนื่องจากเงินสมทบทุนจะถูกนำไปจัดสรรทรัพยากรเซิร์ฟเวอร์ล่วงหน้าทันที จึงขอสงวนสิทธิ์ไม่คืนเงินทุกกรณี รวมถึงกรณีที่ระบบจำเป็นต้องยุติหรือระงับการให้บริการชั่วคราว/ถาวร อันเนื่องมาจากการเปลี่ยนแปลงนโยบายหรือข้อจำกัดทางเทคนิคของแพลตฟอร์มภายนอก (เช่น Discord หรือ แอพที่เกี่ยวข้อง)' : 'Pending balances below the current cycle threshold expire 60 days after the latest deposit and are transferred to the infrastructure maintenance fund if left inactive. Furthermore, because donations are immediately allocated toward upstream node operations, all contributions are non-refundable under any circumstances, including temporary or permanent service cessations arising from upstream platform policy shifts.'
            },
            {
              id: 'support',
              title: lang === 'th' ? '3. กรณีพบปัญหาทางเทคนิค (Technical Support)' : '3. Technical Support & Verification',
              preview: lang === 'th' ? 'หากสถานะไม่ปรับเป็น SUPPORTER อัตโนมัติ สามารถนำลิงก์ซองและ Guild ID ติดต่อทีมงานได้ทันที' : 'If status does not update automatically, contact Discord Support with voucher link and Guild ID.',
              content: lang === 'th' ? 'หากส่งการสนับสนุนแล้วสถานะไม่ปรับเป็น SUPPORTER อัตโนมัติ หรือพบปัญหาการใช้งาน สามารถนำลิงก์ซองและ Guild ID มาติดต่อทีมงานได้ที่ช่องทาง Discord Support เพื่อให้ทีมงานตรวจสอบและเปิดสิทธิ์ให้โดยตรง' : 'If supporter perks do not activate automatically upon voucher redemption or technical glitches occur, please contact our support team on Discord with your voucher link and Guild ID for direct manual activation.'
            },
            {
              id: 'disclaimer',
              title: lang === 'th' ? '4. ข้อจำกัดความรับผิดชอบ (Content & Media Disclaimer)' : '4. Legal Disclaimer & Fair Use',
              preview: lang === 'th' ? 'GOOLIX เป็นเพียงเครื่องมืออำนวยความสะดวกในการเล่นสื่อตามคำสั่ง ไม่ได้จัดเก็บหรือโฮสต์ไฟล์ใดๆ' : 'GOOLIX functions strictly as a playback automation tool and does not host or store media files.',
              content: lang === 'th' ? 'GOOLIX เป็นเพียงเครื่องมืออำนวยความสะดวกในการเล่นสื่อตามคำสั่งของผู้ใช้ ระบบไม่ได้จัดเก็บ ทำซ้ำ หรือโฮสต์ไฟล์เสียงใดๆ ไว้บนเซิร์ฟเวอร์ และทำงานในฐานะตัวกลางส่งผ่านข้อมูลชั่วคราว (Mere Conduit) เท่านั้น' : 'GOOLIX operates solely as an interactive media playback tool responding to user instructions. The system does not permanently store, copy, distribute, or host audio files on its servers and acts strictly as a transient transmission buffer (Mere Conduit).'
            }
          ].map((item, idx) => {
            const isOpen = openAccordion === idx;
            return (
              <div
                key={item.id}
                style={{
                  background: isOpen ? 'rgba(255, 255, 255, 0.04)' : 'rgba(255, 255, 255, 0.015)',
                  border: '1px solid ' + (isOpen ? 'rgba(16, 185, 129, 0.25)' : 'rgba(255, 255, 255, 0.06)'),
                  borderRadius: 10,
                  overflow: 'hidden',
                  transition: 'all 0.2s ease'
                }}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenAccordion(isOpen ? null : idx)}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'none',
                    border: 'none',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                    textAlign: 'left',
                    gap: 12
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: isOpen ? '#34D399' : '#E2E8F0' }}>
                      {item.title}
                    </div>
                    {!isOpen && (
                      <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.preview}
                      </div>
                    )}
                  </div>
                  <div style={{ color: isOpen ? '#34D399' : 'var(--text-dim)', display: 'flex', alignItems: 'center' }}>
                    {isOpen ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
                  </div>
                </button>
                {isOpen && (
                  <div style={{
                    padding: '0 16px 14px 16px',
                    fontSize: 14,
                    color: '#CBD5E1',
                    lineHeight: 1.65,
                    borderTop: '1px solid rgba(255, 255, 255, 0.04)',
                    paddingTop: 10
                  }}>
                    {item.content}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* MODAL 1: HOW TO CREATE TRUEMONEY VOUCHER GUIDE */}
      {showVoucherGuideModal && (
        <Modal className="public-modal" onClose={() => setShowVoucherGuideModal(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="voucher-guide-title" style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 18,
            width: 'min(520px, 94vw)',
            overflow: 'hidden',
            boxShadow: '0 20px 40px rgba(0, 0, 0, 0.8)'
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '18px 22px',
              borderBottom: '1px solid var(--border-subtle)'
            }}>
              <div id="voucher-guide-title" style={{ fontWeight: 800, fontSize: 18, color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: 8 }}>
                <IconTrueMoneyVoucher size={22} alt="" />
                <span>{lang === 'th' ? 'วิธีสร้างซองของขวัญ TrueMoney' : 'How to Create TrueMoney Voucher'}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowVoucherGuideModal(false)}
                autoFocus
                className="btn"
                aria-label={lang === 'th' ? 'ปิด' : 'Close'}
              >
                <IconX size={18} aria-hidden="true" />
              </button>
            </div>

            <div style={{ padding: '20px 22px', fontSize: 15, color: 'var(--text-sub)', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(16, 185, 129, 0.15)', color: '#34D399', fontWeight: 800, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>1</div>
                <div>{lang === 'th' ? 'เปิดแอปพลิเคชัน TrueMoney ในโทรศัพท์ของคุณ' : 'Open the TrueMoney app on your phone'}</div>
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(16, 185, 129, 0.15)', color: '#34D399', fontWeight: 800, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>2</div>
                <div>{lang === 'th' ? 'เลือกเมนู "ส่งของขวัญ" หรือ "ซองของขวัญ"' : 'Select "Send Gift" or "Gift Voucher" menu'}</div>
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(16, 185, 129, 0.15)', color: '#34D399', fontWeight: 800, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>3</div>
                <div>
                  {lang === 'th' ? 'กรอกยอดเงิน ' : 'Enter amount '}
                  <strong style={{ color: '#34D399' }}>{lang === 'th' ? 'ขั้นต่ำ 10 บาทขึ้นไป' : 'min 10 THB'}</strong>
                  <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 2 }}>
                    {lang === 'th' ? `(เช่น 10, 20 หรือ ${priceRate} บาท — ระบบจะสะสมในหลอด เมื่อครบ ${priceRate} บาท ปลดล็อก 30 วันทันที เศษเงินที่เกินจะยกยอดสะสมต่อไป)` : `(e.g. 10, 20 or ${priceRate} THB — accumulates into pot; unlocks 30 days every ${priceRate} THB reached)`}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(16, 185, 129, 0.15)', color: '#34D399', fontWeight: 800, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>4</div>
                <div>
                  {lang === 'th' ? 'เลือกประเภท ' : 'Choose '}
                  <strong style={{ color: '#FFFFFF' }}>"{lang === 'th' ? 'แบ่งจำนวนเงินเท่ากัน' : 'Equal amount'}"</strong>
                  {lang === 'th' ? ' และระบุจำนวนคนรับ ' : ' and set recipients to '}
                  <strong style={{ color: '#34D399' }}>1 {lang === 'th' ? 'คน' : 'person'}</strong>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(16, 185, 129, 0.15)', color: '#34D399', fontWeight: 800, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>5</div>
                <div>{lang === 'th' ? 'กดสร้างซอง แล้วกด "คัดลอกลิงก์" นำมาวางในช่องลิงก์ซองของขวัญ' : 'Generate voucher, copy the link, and paste into the voucher input'}</div>
              </div>

              <button
                type="button"
                onClick={() => setShowVoucherGuideModal(false)}
                className="btn"
              >
                {lang === 'th' ? 'เข้าใจแล้ว' : 'Got it'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 2: FULL TERMS OF SERVICE DIALOG */}
      {showTosModal && (
        <Modal className="public-modal" onClose={() => setShowTosModal(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="tos-title" style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 18,
            width: 'min(720px, 94vw)',
            maxHeight: '86vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 24px 48px rgba(0, 0, 0, 0.85), 0 0 24px rgba(16, 185, 129, 0.08)',
            overflow: 'hidden'
          }}>
            {/* Modal Header */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '20px 26px',
              borderBottom: '1px solid var(--border-subtle)',
              background: 'rgba(255, 255, 255, 0.02)'
            }}>
              <div>
                <div id="tos-title" style={{ fontWeight: 800, fontSize: 18, color: '#FFF' }}>
                  {lang === 'th' ? 'ข้อตกลงและเงื่อนไขการใช้งาน (Terms of Service)' : 'Terms of Service (Full Agreement)'}
                </div>
                <div style={{ fontSize: 14, color: 'var(--text-sub)', marginTop: 2 }}>
                  {lang === 'th' ? 'GOOLIX Audio Engine • อัปเดตล่าสุด: พฤศจิกายน 2026' : 'GOOLIX Audio Engine • Last Updated: November 2026'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTosModal(false)}
                autoFocus
                className="btn"
                aria-label={lang === 'th' ? 'ปิด' : 'Close'}
              >
                <IconX size={16} />
              </button>
            </div>

            {/* Modal Content */}
            <div style={{
              padding: '26px',
              overflowY: 'auto',
              fontSize: 15,
              lineHeight: 1.7,
              color: 'var(--text-sub)',
              display: 'flex',
              flexDirection: 'column',
              gap: 22
            }}>
              <p style={{ margin: 0, color: 'var(--text-dim)', fontStyle: 'italic', paddingBottom: 12, borderBottom: '1px solid var(--border-subtle)' }}>
                {lang === 'th'
                  ? 'การใช้งานบอทและการทำรายการบนหน้าเว็บไซต์ของ GOOLIX ถือว่าผู้ใช้งานได้อ่าน เข้าใจ และยอมรับข้อตกลงดังต่อไปนี้ทุกประการ:'
                  : 'By using the GOOLIX bot and web portal, you acknowledge that you have read, understood, and agreed to all terms below:'}
              </p>

              {/* Section 1 */}
              <div>
                <h4 style={{ margin: '0 0 8px 0', fontSize: 16, fontWeight: 700, color: '#FFF' }}>
                  {lang === 'th'
                    ? '1. โมเดลการสนับสนุนและหลอดสะสมยอด (Supporter Pot Model)'
                    : '1. Supporter Pot & Cycle Model'}
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 12 }}>
                  <div>
                    {lang === 'th'
                      ? 'ระบบกำหนดอัตราการสนับสนุนเซิร์ฟเวอร์ต่อระยะเวลา 30 วัน (สถานะ SUPPORTER) ตามอัตราที่แสดงบนหน้าเว็บไซต์ ณ ขณะนั้น โดยรับผ่านช่องทางที่ระบบรองรับ (ซองของขวัญ TrueMoney ขั้นต่ำ 10 บาท/ซอง หรือ PromptPay) ผู้สนับสนุนสามารถส่งยอดสะสมได้เรื่อยๆ เมื่อยอดรวมครบตามเกณฑ์ของรอบ ระบบจะเปิดสถานะ SUPPORTER 30 วันให้อัตโนมัติทันที และหากมีเงินส่วนเกิน ระบบจะเก็บยอดคงเหลือไว้ในหลอดสะสมสำหรับรอบถัดไป ทั้งนี้อัตราการสนับสนุนอาจมีการปรับเปลี่ยนตามต้นทุนเซิร์ฟเวอร์โดยยึดราคาที่แสดง ณ วันที่ทำรายการ'
                      : 'Server support operates on a 30-day SUPPORTER cycle at the prevailing rate displayed on the portal at the time of contribution. Contributions accumulate in the server pot; once the current cycle target is reached, 30 days of SUPPORTER access unlock automatically and any excess balance carries forward to the next cycle. Rates may be adjusted according to infrastructure costs and apply to new transactions going forward.'}
                  </div>
                </div>
              </div>

              {/* Section 2 */}
              <div>
                <h4 style={{ margin: '0 0 8px 0', fontSize: 16, fontWeight: 700, color: '#FFF' }}>
                  {lang === 'th'
                    ? '2. อายุของยอดสะสมและนโยบายไม่คืนเงิน (Pot Validity & Non-refundable Policy)'
                    : '2. Pot Validity & Non-refundable Policy'}
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 12 }}>
                  <div>
                    {lang === 'th'
                      ? 'ยอดเงินสะสมที่ยังไม่ครบตามเกณฑ์ปลดล็อกของรอบ จะมีอายุ 60 วันนับจากวันที่เติมเงินครั้งล่าสุด หากไม่มีการเติมต่อภายในระยะเวลาดังกล่าว ยอดค้างสะสมจะถูกตัดเข้ากองทุนบำรุงรักษาโครงสร้างพื้นฐานเซิร์ฟเวอร์ และเนื่องจากเงินสมทบทุนจะถูกนำไปจัดสรรทรัพยากรเซิร์ฟเวอร์ล่วงหน้าทันที จึงขอสงวนสิทธิ์ไม่คืนเงินทุกกรณี รวมถึงกรณีที่ระบบจำเป็นต้องยุติหรือระงับการให้บริการชั่วคราว/ถาวร อันเนื่องมาจากการเปลี่ยนแปลงนโยบายหรือข้อจำกัดทางเทคนิคของแพลตฟอร์มภายนอก (เช่น Discord หรือ แอพที่เกี่ยวข้อง)'
                      : 'Pending balances below the current cycle threshold expire 60 days after the latest deposit and are transferred to the infrastructure maintenance fund if left inactive. Furthermore, because donations are immediately allocated toward upstream node operations, all contributions are non-refundable under any circumstances, including temporary or permanent service cessations arising from upstream platform policy shifts.'}
                  </div>
                </div>
              </div>

              {/* Section 3 */}
              <div>
                <h4 style={{ margin: '0 0 8px 0', fontSize: 16, fontWeight: 700, color: '#FFF' }}>
                  {lang === 'th'
                    ? '3. กรณีพบปัญหาทางเทคนิค (Technical Support)'
                    : '3. Technical Support & Manual Activation'}
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 12 }}>
                  <div>
                    {lang === 'th'
                      ? 'หากส่งการสนับสนุนแล้วสถานะไม่ปรับเป็น SUPPORTER อัตโนมัติ หรือพบปัญหาการใช้งาน สามารถนำลิงก์ซองและ Guild ID มาติดต่อทีมงานได้ที่ช่องทาง Discord Support เพื่อให้ทีมงานตรวจสอบและเปิดสิทธิ์ให้โดยตรง:'
                      : 'If supporter perks do not activate automatically upon voucher redemption or technical glitches occur, please contact our support team on Discord with your voucher link and Guild ID for direct manual activation:'}
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <a
                      href="https://discord.com/users/640276519603929103"
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        color: '#C7D2FE',
                        background: 'rgba(88, 101, 242, 0.12)',
                        border: '1px solid rgba(88, 101, 242, 0.3)',
                        padding: '4px 10px',
                        borderRadius: 6,
                        fontSize: 14,
                        fontWeight: 700,
                        textDecoration: 'none'
                      }}
                    >
                      <span>Discord: Guslaier (ID: 640276519603929103)</span>
                      <IconArrowRight size={12} />
                    </a>
                  </div>
                </div>
              </div>

              {/* Section 4 */}
              <div>
                <h4 style={{ margin: '0 0 8px 0', fontSize: 16, fontWeight: 700, color: '#FFF' }}>
                  {lang === 'th'
                    ? '4. ข้อจำกัดความรับผิดชอบ (Content & Media Disclaimer)'
                    : '4. Legal Disclaimer & Mere Conduit'}
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 12 }}>
                  <div>
                    {lang === 'th'
                      ? 'GOOLIX เป็นเพียงเครื่องมืออำนวยความสะดวกในการเล่นสื่อตามคำสั่งของผู้ใช้ ระบบไม่ได้จัดเก็บ ทำซ้ำ หรือโฮสต์ไฟล์เสียงใดๆ ไว้บนเซิร์ฟเวอร์ และทำงานในฐานะตัวกลางส่งผ่านข้อมูลชั่วคราว (Mere Conduit) เท่านั้น'
                      : 'GOOLIX operates solely as an interactive media playback tool responding to user instructions. The system does not permanently store, copy, distribute, or host audio files on its servers and acts strictly as a transient transmission buffer (Mere Conduit).'}
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '16px 26px',
              borderTop: '1px solid var(--border-subtle)',
              background: 'rgba(255, 255, 255, 0.02)',
              display: 'flex',
              justifyContent: 'flex-end'
            }}>
              <button
                type="button"
                onClick={() => setShowTosModal(false)}
                className="btn btn-primary"
                style={{ padding: '9px 24px', fontSize: 15 }}
              >
                {lang === 'th' ? 'เข้าใจและยอมรับข้อตกลง' : 'I Understand & Agree'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
