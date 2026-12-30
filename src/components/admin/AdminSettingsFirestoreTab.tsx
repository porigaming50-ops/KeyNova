import { useEffect, useState } from 'react';
import {
  Save,
  RotateCcw,
  Minus,
  Plus,
  Smartphone,
  Play,
  Trash2,
  AlignLeft,
  AlignCenter,
  AlignRight,
} from 'lucide-react';
import type {
  ButtonAlignMode,
  PlanColorVariant,
  PlanDoc,
  PublicSettingsDoc,
  VideoButtonItem,
} from '../../types/app.ts';
import {
  DEFAULT_PUBLIC_SETTINGS,
  savePublicSettings,
} from '../../services/firestoreService.ts';
import { toBengaliDigits } from '../../utils/bengali.ts';
import { BrandLogo } from '../BrandLogo.tsx';

interface AdminSettingsFirestoreTabProps {
  settings: PublicSettingsDoc;
  plans?: PlanDoc[];
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

function ToggleSwitch({
  checked,
  onChange,
  labelOn = 'চালু',
  labelOff = 'বন্ধ',
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  labelOn?: string;
  labelOff?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
        checked
          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
          : 'border-white/15 bg-white/5 text-zinc-400'
      }`}
    >
      <span
        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
          checked ? 'bg-emerald-500' : 'bg-zinc-600'
        }`}
      >
        <span
          className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-3.5' : 'translate-x-0.5'
          }`}
        />
      </span>
      <span>{checked ? labelOn : labelOff}</span>
    </button>
  );
}

function previewCardColor(variant: PlanColorVariant, idx: number): string {
  if (variant === 'gold') return 'btn-3d-gold';
  if (variant === 'emerald') return 'btn-3d-emerald';
  if (variant === 'ruby') return 'btn-3d-ruby';
  return idx % 3 === 0 ? 'btn-3d-gold' : idx % 3 === 1 ? 'btn-3d-emerald' : 'btn-3d-ruby';
}

export function AdminSettingsFirestoreTab({
  settings,
  plans = [],
  onNotify,
}: AdminSettingsFirestoreTabProps) {
  const [siteName, setSiteName] = useState(settings.siteName);
  const [subtitle, setSubtitle] = useState(settings.subtitle);

  const [socialBarEnabled, setSocialBarEnabled] = useState(settings.socialBarEnabled);
  const [socialBarCode, setSocialBarCode] = useState(settings.socialBarCode);
  const [topAdSpacerPx, setTopAdSpacerPx] = useState(settings.topAdSpacerPx);
  const [cardsTopOffsetPx, setCardsTopOffsetPx] = useState(settings.cardsTopOffsetPx);
  const [buttonAlign, setButtonAlign] = useState<ButtonAlignMode>(settings.buttonAlign || 'center');

  const [adsterraBannerEnabled, setAdsterraBannerEnabled] = useState(settings.adsterraBannerEnabled);
  const [adsterraBannerCode, setAdsterraBannerCode] = useState(settings.adsterraBannerCode);

  const [adsterraNativeEnabled, setAdsterraNativeEnabled] = useState(settings.adsterraNativeEnabled);
  const [adsterraNativeCode, setAdsterraNativeCode] = useState(settings.adsterraNativeCode);

  const [popunderEnabled, setPopunderEnabled] = useState(settings.popunderEnabled);
  const [popunderCode, setPopunderCode] = useState(settings.popunderCode);

  const [smartlinkEnabled, setSmartlinkEnabled] = useState(settings.smartlinkEnabled);
  const [smartlinkUrl, setSmartlinkUrl] = useState(settings.smartlinkUrl);

  const [requiredAdViews, setRequiredAdViews] = useState(settings.requiredAdViews);
  const [minWatchSeconds, setMinWatchSeconds] = useState(settings.minWatchSeconds);

  const [videoButtonsEnabled, setVideoButtonsEnabled] = useState(settings.videoButtonsEnabled);
  const [videoButtonSizePx, setVideoButtonSizePx] = useState(settings.videoButtonSizePx);
  const [videoButtons, setVideoButtons] = useState<VideoButtonItem[]>(settings.videoButtons);

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSiteName(settings.siteName);
    setSubtitle(settings.subtitle);
    setSocialBarEnabled(settings.socialBarEnabled);
    setSocialBarCode(settings.socialBarCode);
    setTopAdSpacerPx(settings.topAdSpacerPx);
    setCardsTopOffsetPx(settings.cardsTopOffsetPx);
    setButtonAlign(settings.buttonAlign || 'center');
    setAdsterraBannerEnabled(settings.adsterraBannerEnabled);
    setAdsterraBannerCode(settings.adsterraBannerCode);
    setAdsterraNativeEnabled(settings.adsterraNativeEnabled);
    setAdsterraNativeCode(settings.adsterraNativeCode);
    setPopunderEnabled(settings.popunderEnabled);
    setPopunderCode(settings.popunderCode);
    setSmartlinkEnabled(settings.smartlinkEnabled);
    setSmartlinkUrl(settings.smartlinkUrl);
    setRequiredAdViews(settings.requiredAdViews);
    setMinWatchSeconds(settings.minWatchSeconds);
    setVideoButtonsEnabled(settings.videoButtonsEnabled);
    setVideoButtonSizePx(settings.videoButtonSizePx);
    setVideoButtons(settings.videoButtons);
  }, [settings]);

  const handleAddVideoButton = () => {
    if (videoButtons.length >= 10) {
      onNotify('সর্বোচ্চ ১০টি ভিডিও বাটন যোগ করা যাবে।', 'error');
      return;
    }
    setVideoButtonsEnabled(true);
    setVideoButtons((prev) => [
      ...prev,
      {
        id: `vid_${Date.now().toString(36)}`,
        label: prev.length === 0 ? 'ভিডিও' : '',
        url: '',
        enabled: true,
      },
    ]);
  };

  const handleUpdateVideoButton = (id: string, patch: Partial<VideoButtonItem>) => {
    setVideoButtons((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const handleDeleteVideoButton = (id: string) => {
    setVideoButtons((prev) => prev.filter((b) => b.id !== id));
  };

  const handleRestoreDefaults = () => {
    setSocialBarEnabled(DEFAULT_PUBLIC_SETTINGS.socialBarEnabled);
    setSocialBarCode(DEFAULT_PUBLIC_SETTINGS.socialBarCode);
    setTopAdSpacerPx(DEFAULT_PUBLIC_SETTINGS.topAdSpacerPx);
    setCardsTopOffsetPx(DEFAULT_PUBLIC_SETTINGS.cardsTopOffsetPx);
    setButtonAlign(DEFAULT_PUBLIC_SETTINGS.buttonAlign);
    setAdsterraBannerEnabled(DEFAULT_PUBLIC_SETTINGS.adsterraBannerEnabled);
    setAdsterraBannerCode(DEFAULT_PUBLIC_SETTINGS.adsterraBannerCode);
    setAdsterraNativeEnabled(DEFAULT_PUBLIC_SETTINGS.adsterraNativeEnabled);
    setAdsterraNativeCode(DEFAULT_PUBLIC_SETTINGS.adsterraNativeCode);
    setPopunderEnabled(DEFAULT_PUBLIC_SETTINGS.popunderEnabled);
    setPopunderCode(DEFAULT_PUBLIC_SETTINGS.popunderCode);
    setSmartlinkEnabled(DEFAULT_PUBLIC_SETTINGS.smartlinkEnabled);
    setSmartlinkUrl(DEFAULT_PUBLIC_SETTINGS.smartlinkUrl);
    setRequiredAdViews(DEFAULT_PUBLIC_SETTINGS.requiredAdViews);
    setMinWatchSeconds(DEFAULT_PUBLIC_SETTINGS.minWatchSeconds);
    onNotify('ডিফল্ট অ্যাড কোড ও মাপ ঘরে বসানো হয়েছে। কার্যকর করতে "সব অ্যাড ও সেটিংস সেভ করুন" চাপুন।', 'success');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (smartlinkUrl.trim() && !/^https?:\/\//i.test(smartlinkUrl.trim())) {
      onNotify('Smartlink অবশ্যই http:// বা https:// দিয়ে শুরু হতে হবে।', 'error');
      return;
    }
    for (const btn of videoButtons) {
      if (btn.url.trim() && !/^https?:\/\//i.test(btn.url.trim())) {
        onNotify('সব ভিডিও বাটনের লিংক http:// বা https:// দিয়ে শুরু হতে হবে।', 'error');
        return;
      }
    }
    setSaving(true);
    try {
      await savePublicSettings({
        siteName,
        subtitle,
        adsterraBannerEnabled,
        adsterraBannerCode,
        adsterraNativeEnabled,
        adsterraNativeCode,
        socialBarEnabled,
        socialBarCode,
        popunderEnabled,
        popunderCode,
        smartlinkEnabled,
        smartlinkUrl,
        topAdSpacerPx: Math.max(0, Math.min(320, Number(topAdSpacerPx) || 0)),
        cardsTopOffsetPx: Math.max(0, Math.min(240, Number(cardsTopOffsetPx) || 0)),
        buttonAlign,
        requiredAdViews: Math.max(1, Math.min(20, Number(requiredAdViews) || 1)),
        minWatchSeconds: Math.max(20, Math.min(300, Number(minWatchSeconds) || 22)),
        videoButtonsEnabled,
        videoButtonSizePx: Math.max(24, Math.min(64, Number(videoButtonSizePx) || 38)),
        videoButtons,
      });
      onNotify('সব অ্যাড, ভিডিও বাটন, কার্ডের অবস্থান ও সেটিংস Firestore-এ সেভ হয়েছে।', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSaving(false);
    }
  };

  const previewPlans = plans.filter((p) => p.isPublished);
  const displayPreviewPlans =
    previewPlans.length > 0
      ? previewPlans.slice(0, 6)
      : ([
          { id: 'p1', label: '২ ঘণ্টা', colorVariant: 'gold' },
          { id: 'p2', label: '৫ ঘণ্টা', colorVariant: 'emerald' },
          { id: 'p3', label: '১২ ঘণ্টা', colorVariant: 'ruby' },
        ] as Array<{ id: string; label: string; colorVariant: PlanColorVariant }>);

  const previewScale = 0.65;
  const scaledTopAdPx = socialBarEnabled ? Math.round(topAdSpacerPx * previewScale) : 0;
  const scaledCardsOffsetPx = Math.round(cardsTopOffsetPx * previewScale);

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
      {/* Live Position Adjuster & Mini Mobile Preview */}
      <div className="charcoal-surface-strong rounded-2xl p-5 space-y-5 border border-amber-400/25">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <Smartphone className="h-4 w-4 text-amber-400" />
              <span>কার্ড ও উপরের অ্যাডের অবস্থান (লাইভ প্রিভিউ)</span>
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              স্লাইডার কমিয়ে-বাড়িয়ে দেখুন কার্ডগুলো কতটা উপরে বা নিচে থাকবে। পছন্দ হলে নিচের সেভ বাটন চাপলেই লাইভ সাইটে বসে যাবে।
            </p>
          </div>
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>ডিফল্ট বসান</span>
          </button>
        </div>

        <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
          {/* Sliders */}
          <div className="space-y-5">
            {/* Top Social Bar Space Slider */}
            <div className="rounded-xl border border-white/10 bg-[#101014] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-white">
                  উপরের Social Bar ফাঁকা জায়গা
                </label>
                <span className="rounded-lg bg-amber-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-300 tabular-nums">
                  {toBengaliDigits(topAdSpacerPx)} px
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setTopAdSpacerPx((v) => Math.max(0, v - 10))}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
                  aria-label="কমান"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={260}
                  step={2}
                  value={topAdSpacerPx}
                  onChange={(e) => setTopAdSpacerPx(Number(e.target.value))}
                  className="w-full accent-amber-400 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setTopAdSpacerPx((v) => Math.min(260, v + 10))}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
                  aria-label="বাড়ান"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[0, 96, 118, 150, 192].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTopAdSpacerPx(preset)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      topAdSpacerPx === preset
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                        : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {toBengaliDigits(preset)}px
                  </button>
                ))}
              </div>
            </div>

            {/* Cards Vertical Offset Slider */}
            <div className="rounded-xl border border-white/10 bg-[#101014] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-white">
                  কার্ডগুলোর উপরে-নিচে অবস্থান
                </label>
                <span className="rounded-lg bg-emerald-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-300 tabular-nums">
                  {toBengaliDigits(cardsTopOffsetPx)} px
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCardsTopOffsetPx((v) => Math.max(0, v - 8))}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
                  aria-label="উপরে তুলুন"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={2}
                  value={cardsTopOffsetPx}
                  onChange={(e) => setCardsTopOffsetPx(Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setCardsTopOffsetPx((v) => Math.min(200, v + 8))}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
                  aria-label="নিচে নামান"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'একদম উপরে (০)', val: 0 },
                  { label: 'স্বাভাবিক (১৬)', val: 16 },
                  { label: 'মাঝারি (৪৮)', val: 48 },
                  { label: 'নিচে (৯৬)', val: 96 },
                ].map((preset) => (
                  <button
                    key={preset.val}
                    type="button"
                    onClick={() => setCardsTopOffsetPx(preset.val)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      cardsTopOffsetPx === preset.val
                        ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                        : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Control 3: Card Horizontal Alignment */}
            <div className="rounded-xl border border-white/10 bg-[#121216] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-200">
                  বাটন সাজানোর অবস্থান (বামে / মাঝখানে / ডানে)
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'left' as const, label: 'বামে', Icon: AlignLeft },
                  { id: 'center' as const, label: 'মাঝখানে', Icon: AlignCenter },
                  { id: 'right' as const, label: 'ডানে', Icon: AlignRight },
                ].map(({ id, label, Icon }) => {
                  const active = buttonAlign === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setButtonAlign(id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-bold transition-colors ${
                        active
                          ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-zinc-500">
                ১টি বা ২টি বাটন রাখলে “মাঝখানে” দিলে একদম সুন্দরভাবে সেন্টারে দেখাবে।
              </p>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="btn-3d btn-3d-gold inline-flex w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'সেভ হচ্ছে...' : 'এই অবস্থান ও সব সেটিংস সেভ করুন'}</span>
            </button>
          </div>

          {/* Live Phone Frame Preview */}
          <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-[26px] border-4 border-zinc-800 bg-[#111113] shadow-2xl">
            {/* Top Social Bar Band Preview */}
            {socialBarEnabled && topAdSpacerPx > 0 && (
              <div
                className="flex w-full items-start justify-center overflow-hidden border-b border-dashed border-amber-400/35 bg-[#0E0E10] px-2 pt-2 transition-[height] duration-100"
                style={{ height: `${Math.max(24, scaledTopAdPx)}px` }}
              >
                <div className="flex w-full max-w-[230px] items-center gap-2 rounded-lg border border-white/10 bg-[#1B1B20] px-2.5 py-1.5">
                  <div className="h-6 w-6 shrink-0 rounded bg-amber-400/20" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[9px] font-semibold text-zinc-200">
                      Social Bar ({toBengaliDigits(topAdSpacerPx)}px)
                    </p>
                    <p className="truncate text-[8px] text-zinc-500">নোটিফিকেশন অ্যাড এরিয়া</p>
                  </div>
                </div>
              </div>
            )}

            {/* Header Preview with Two-Tone BrandLogo & Live Video Buttons */}
            <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-[#141417] px-3 py-2">
              <BrandLogo name={siteName || 'AquaKey'} size="sm" />
              {videoButtonsEnabled &&
                videoButtons
                  .filter((b) => b.enabled)
                  .slice(0, 4)
                  .map((b) => {
                    const scaledH = Math.max(18, Math.round(videoButtonSizePx * 0.65));
                    return (
                      <span
                        key={b.id}
                        style={{ height: `${scaledH}px`, minWidth: `${scaledH}px` }}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-400/45 bg-gradient-to-b from-rose-500 to-rose-700 px-1.5 text-white"
                      >
                        <Play className="h-2.5 w-2.5 fill-current" />
                        {b.label.trim() && (
                          <span className="text-[8px] font-bold leading-none">
                            {b.label.trim()}
                          </span>
                        )}
                      </span>
                    );
                  })}
            </div>

            {/* Cards Preview */}
            <div
              className="px-2.5 pb-4 transition-[padding-top] duration-100"
              style={{ paddingTop: `${scaledCardsOffsetPx}px` }}
            >
              {cardsTopOffsetPx > 6 && (
                <p className="mb-1 text-center text-[8px] text-emerald-400/80">
                  ↑ ফাঁকা দূরত্ব: {toBengaliDigits(cardsTopOffsetPx)}px ↓
                </p>
              )}
              <div
                className={`flex flex-wrap gap-1.5 ${
                  buttonAlign === 'left'
                    ? 'justify-start'
                    : buttonAlign === 'right'
                      ? 'justify-end'
                      : 'justify-center'
                }`}
              >
                {displayPreviewPlans.map((p, i) => (
                  <div
                    key={p.id}
                    className={`btn-3d ${previewCardColor(p.colorVariant, i)} flex h-12 flex-col items-center justify-center rounded-xl px-1 text-center ${
                      displayPreviewPlans.length === 1
                        ? 'w-[58%]'
                        : 'w-[calc((100%-0.75rem)/3)]'
                    }`}
                  >
                    <span className="w-full truncate text-[10px] font-bold leading-tight">
                      {p.label}
                    </span>
                    <span className="text-[7px] font-bold opacity-90">কি নিন</span>
                  </div>
                ))}
              </div>

              {/* Bottom Ads Preview */}
              <div className="mt-4 space-y-2">
                {adsterraBannerEnabled && (
                  <div className="mx-auto flex h-20 w-[160px] items-center justify-center rounded-lg border border-dashed border-amber-400/35 bg-[#16161A] text-center text-[9px] font-medium text-amber-200/80">
                    Banner 300×250
                    <br />
                    (কার্ডের নিচে)
                  </div>
                )}
                {adsterraNativeEnabled && (
                  <div className="flex h-12 w-full items-center justify-center rounded-lg border border-dashed border-emerald-400/35 bg-[#16161A] text-[9px] font-medium text-emerald-200/80">
                    Native Banner (ব্যানারের নিচে)
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Site Name & Tagline */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-white">সাইটের নাম ও লোগো</h3>
          <BrandLogo name={siteName || 'AquaKey'} size="md" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs text-zinc-300 mb-1.5">সাইটের নাম</label>
            <input
              type="text"
              required
              maxLength={60}
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              placeholder="AquaKey"
              className="w-full rounded-xl border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-300 mb-1.5">সংক্ষিপ্ত লাইন (ঐচ্ছিক)</label>
            <input
              type="text"
              maxLength={140}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="ফাঁকা রাখলে বাটন সরাসরি হেডারের নিচে দেখাবে"
              className="w-full rounded-xl border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white"
            />
          </div>
        </div>
      </div>

      {/* Header Video Buttons Manager */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-4 border border-rose-400/20">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">ভিডিও বাটন (সাইটের নামের পাশে)</h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              YouTube, TikTok, Facebook, Instagram — যেকোনো ভিডিওর লিংক দিন। একাধিক বাটন বানাতে, অন/অফ করতে ও সাইজ ছোট-বড় করতে পারবেন।
            </p>
          </div>
          <ToggleSwitch checked={videoButtonsEnabled} onChange={setVideoButtonsEnabled} />
        </div>

        {/* Size Slider */}
        <div className="rounded-xl border border-white/10 bg-[#101014] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-zinc-200">ভিডিও বাটনের সাইজ</label>
            <span className="rounded-lg bg-rose-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-rose-300 tabular-nums">
              {toBengaliDigits(videoButtonSizePx)} px
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setVideoButtonSizePx((v) => Math.max(24, v - 2))}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
              aria-label="ছোট করুন"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={24}
              max={64}
              step={2}
              value={videoButtonSizePx}
              onChange={(e) => setVideoButtonSizePx(Number(e.target.value))}
              className="w-full accent-rose-500 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setVideoButtonSizePx((v) => Math.min(64, v + 2))}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
              aria-label="বড় করুন"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: 'ছোট (৩০)', val: 30 },
              { label: 'মাঝারি (৩৮)', val: 38 },
              { label: 'বড় (৪৬)', val: 46 },
              { label: 'আরও বড় (৫৪)', val: 54 },
            ].map((p) => (
              <button
                key={p.val}
                type="button"
                onClick={() => setVideoButtonSizePx(p.val)}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                  videoButtonSizePx === p.val
                    ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                    : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic list of video buttons */}
        <div className="space-y-2.5">
          {videoButtons.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/15 bg-[#101014] px-4 py-4 text-center text-xs text-zinc-400">
              এখনো কোনো ভিডিও বাটন যোগ করা হয়নি। নিচের বাটন দিয়ে যোগ করুন।
            </p>
          ) : (
            videoButtons.map((btn, idx) => (
              <div
                key={btn.id}
                className="rounded-xl border border-white/10 bg-[#101014] p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-zinc-200">
                    ভিডিও বাটন #{toBengaliDigits(idx + 1)}
                  </span>
                  <div className="flex items-center gap-2">
                    <ToggleSwitch
                      checked={btn.enabled}
                      onChange={(next) => handleUpdateVideoButton(btn.id, { enabled: next })}
                    />
                    <button
                      type="button"
                      onClick={() => handleDeleteVideoButton(btn.id)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                      title="মুছুন"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    maxLength={32}
                    value={btn.label}
                    onChange={(e) => handleUpdateVideoButton(btn.id, { label: e.target.value })}
                    placeholder="লেখা (ফাঁকা রাখলে শুধু আইকন)"
                    className="rounded-lg border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                  />
                  <input
                    type="url"
                    value={btn.url}
                    onChange={(e) => handleUpdateVideoButton(btn.id, { url: e.target.value })}
                    placeholder="যেকোনো ভিডিওর লিংক (YouTube/TikTok/FB...)"
                    className="sm:col-span-2 rounded-lg border border-white/15 bg-[#0A0A0D] px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-500"
                  />
                </div>
              </div>
            ))
          )}
        </div>

        <button
          type="button"
          onClick={handleAddVideoButton}
          className="btn-3d btn-3d-ruby inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold"
        >
          <Plus className="h-4 w-4" />
          <span>নতুন ভিডিও বাটন যোগ করুন</span>
        </button>
      </div>

      {/* Key Generation Ad Count & Timing Controls */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-white">কি জেনারেট করতে অ্যাড সংখ্যা ও সময়</h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            নরমাল অ্যাড কার্ড থেকে একটি কি তৈরি করতে কতবার অ্যাড দেখতে হবে ও ন্যূনতম কত সেকেন্ড অপেক্ষা করবে। (Cloudflare Worker-এ কমপক্ষে ২০ সেকেন্ড এবং সেশন মেয়াদ ৩০ মিনিট।)
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs text-zinc-300 mb-1.5">
              কয়বার অ্যাড দেখতে হবে (প্রতি কি)
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={requiredAdViews}
              onChange={(e) =>
                setRequiredAdViews(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
              }
              className="w-full rounded-xl border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white tabular-nums"
            />
            <p className="mt-1 text-[11px] text-zinc-500">
              বর্তমান: {toBengaliDigits(requiredAdViews)} বার Smartlink খুলতে হবে
            </p>
          </div>

          <div>
            <label className="block text-xs text-zinc-300 mb-1.5">
              ন্যূনতম অপেক্ষার সময় (সেকেন্ড)
            </label>
            <input
              type="number"
              min={20}
              max={300}
              value={minWatchSeconds}
              onChange={(e) =>
                setMinWatchSeconds(Math.max(20, Math.min(300, Number(e.target.value) || 22)))
              }
              className="w-full rounded-xl border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white tabular-nums"
            />
            <p className="mt-1 text-[11px] text-zinc-500">সর্বনিম্ন ২০ সেকেন্ড (সুপারিশ: ২২ সেকেন্ড)</p>
          </div>
        </div>
      </div>

      {/* Social Bar */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Social Bar (উপরের নোটিফিকেশন অ্যাড)</h3>
            <p className="text-xs text-zinc-400">
              সাইটের নাম ও বাটনের উপরে ফাঁকা জায়গায় ({toBengaliDigits(topAdSpacerPx)}px) দেখাবে — তাই কোনো লেখা বা বাটন ঢাকা পড়বে না।
            </p>
          </div>
          <ToggleSwitch checked={socialBarEnabled} onChange={setSocialBarEnabled} />
        </div>
        <textarea
          rows={3}
          value={socialBarCode}
          onChange={(e) => setSocialBarCode(e.target.value)}
          placeholder="এখানে আপনার Social Bar স্ক্রিপ্ট কোড বসান..."
          className="w-full rounded-xl border border-white/15 bg-[#101014] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
        />
      </div>

      {/* Banner 300x250 */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Banner 300x250 (সব কার্ডের নিচে)</h3>
            <p className="text-xs text-zinc-400">
              সবসময় সব কার্ডের নিচে দেখাবে (নতুন কার্ড যোগ করলেও নিচেই থাকবে, কখনো ঢাকা পড়বে না)। কি পপআপেও দেখানো হবে।
            </p>
          </div>
          <ToggleSwitch checked={adsterraBannerEnabled} onChange={setAdsterraBannerEnabled} />
        </div>
        <textarea
          rows={5}
          value={adsterraBannerCode}
          onChange={(e) => setAdsterraBannerCode(e.target.value)}
          placeholder="এখানে আপনার Banner 300x250 কোড বসান..."
          className="w-full rounded-xl border border-white/15 bg-[#101014] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
        />
      </div>

      {/* Native Banner */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Native Banner (ব্যানারের নিচে)</h3>
            <p className="text-xs text-zinc-400">
              কার্ড ও Banner 300x250-এর নিচে স্বয়ংক্রিয় উচ্চতায় দেখাবে যাতে স্ক্রল করতে কোনো সমস্যা না হয়।
            </p>
          </div>
          <ToggleSwitch checked={adsterraNativeEnabled} onChange={setAdsterraNativeEnabled} />
        </div>
        <textarea
          rows={3}
          value={adsterraNativeCode}
          onChange={(e) => setAdsterraNativeCode(e.target.value)}
          placeholder="এখানে আপনার Native Banner কোড বসান..."
          className="w-full rounded-xl border border-white/15 bg-[#101014] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
        />
      </div>

      {/* Smartlink_1 */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Smartlink_1 (কি জেনারেট অ্যাড লিংক)</h3>
            <p className="text-xs text-zinc-400">
              নরমাল অ্যাড কার্ডে ক্লিক করলে কি তৈরির সময় এই Smartlink নতুন ট্যাবে খোলার বাটন দেখাবে।
            </p>
          </div>
          <ToggleSwitch checked={smartlinkEnabled} onChange={setSmartlinkEnabled} />
        </div>
        <input
          type="url"
          value={smartlinkUrl}
          onChange={(e) => setSmartlinkUrl(e.target.value)}
          placeholder="https://..."
          className="w-full rounded-xl border border-white/15 bg-[#101014] px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
        />
      </div>

      {/* Popunder */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Popunder (শুধু মেইন সাইটে)</h3>
            <p className="text-xs text-amber-300/90">
              বাটনে ক্লিক করলে যেন হঠাৎ অন্য অ্যাড না খুলে যায়, সেজন্য মেইন পেজে গ্লোবাল Popunder স্ক্রিপ্ট বন্ধ রাখা হয়েছে। শুধু বাটনের ভেতরের Smartlink/VPLink অ্যাডই চালু থাকবে।
            </p>
          </div>
          <ToggleSwitch checked={popunderEnabled} onChange={setPopunderEnabled} />
        </div>
        <textarea
          rows={3}
          value={popunderCode}
          onChange={(e) => setPopunderCode(e.target.value)}
          placeholder="এখানে আপনার Popunder স্ক্রিপ্ট কোড বসান..."
          className="w-full rounded-xl border border-white/15 bg-[#101014] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
        />
      </div>

      <button
        type="submit"
        disabled={saving}
        className="btn-3d btn-3d-gold inline-flex items-center gap-2 px-6 py-3 text-sm font-bold disabled:opacity-60"
      >
        <Save className="h-4 w-4" />
        <span>{saving ? 'সেভ হচ্ছে...' : 'সব অ্যাড ও সেটিংস সেভ করুন'}</span>
      </button>
    </form>
  );
}
