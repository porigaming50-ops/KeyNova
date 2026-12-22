import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import type { PublicSettingsDoc } from '../../types/app.ts';
import { savePublicSettings } from '../../services/firestoreService.ts';

interface AdminSettingsFirestoreTabProps {
  settings: PublicSettingsDoc;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function AdminSettingsFirestoreTab({ settings, onNotify }: AdminSettingsFirestoreTabProps) {
  const [siteName, setSiteName] = useState(settings.siteName);
  const [subtitle, setSubtitle] = useState(settings.subtitle);
  const [adsterraNativeEnabled, setAdsterraNativeEnabled] = useState(settings.adsterraNativeEnabled);
  const [adsterraNativeCode, setAdsterraNativeCode] = useState(settings.adsterraNativeCode);
  const [adsterraBannerEnabled, setAdsterraBannerEnabled] = useState(settings.adsterraBannerEnabled);
  const [adsterraBannerCode, setAdsterraBannerCode] = useState(settings.adsterraBannerCode);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSiteName(settings.siteName);
    setSubtitle(settings.subtitle);
    setAdsterraNativeEnabled(settings.adsterraNativeEnabled);
    setAdsterraNativeCode(settings.adsterraNativeCode);
    setAdsterraBannerEnabled(settings.adsterraBannerEnabled);
    setAdsterraBannerCode(settings.adsterraBannerCode);
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await savePublicSettings({
        siteName,
        subtitle,
        adsterraNativeEnabled,
        adsterraNativeCode,
        adsterraBannerEnabled,
        adsterraBannerCode,
      });
      onNotify('সাইট ও Adsterra সেটিংস Firestore-এ সেভ হয়েছে (রিলোড ছাড়াই লাইভ)।', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
      <div className="charcoal-surface rounded-2xl p-5 space-y-4">
        <h3 className="text-base font-bold text-white">সাইটের নাম ও লেখা</h3>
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

      {/* Adsterra Native Banner */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Adsterra Native Banner</h3>
            <p className="text-xs text-zinc-400">হেডারের ঠিক নিচে নির্দিষ্ট জায়গায় দেখাবে।</p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-zinc-200">
            <input
              type="checkbox"
              checked={adsterraNativeEnabled}
              onChange={(e) => setAdsterraNativeEnabled(e.target.checked)}
              className="h-4 w-4 accent-emerald-400"
            />
            <span>{adsterraNativeEnabled ? 'চালু' : 'বন্ধ'}</span>
          </label>
        </div>

        <textarea
          rows={4}
          value={adsterraNativeCode}
          onChange={(e) => setAdsterraNativeCode(e.target.value)}
          placeholder="এখানে আপনার Adsterra Native Banner কোড বসান..."
          className="w-full rounded-xl border border-white/15 bg-[#101014] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
        />
      </div>

      {/* Adsterra Banner */}
      <div className="charcoal-surface rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Adsterra Banner</h3>
            <p className="text-xs text-zinc-400">পেজের তলায় নির্দিষ্ট জায়গায় দেখাবে (popup নয়)।</p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-zinc-200">
            <input
              type="checkbox"
              checked={adsterraBannerEnabled}
              onChange={(e) => setAdsterraBannerEnabled(e.target.checked)}
              className="h-4 w-4 accent-emerald-400"
            />
            <span>{adsterraBannerEnabled ? 'চালু' : 'বন্ধ'}</span>
          </label>
        </div>

        <textarea
          rows={4}
          value={adsterraBannerCode}
          onChange={(e) => setAdsterraBannerCode(e.target.value)}
          placeholder="এখানে আপনার Adsterra Banner কোড বসান..."
          className="w-full rounded-xl border border-white/15 bg-[#101014] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
        />
      </div>

      <button
        type="submit"
        disabled={saving}
        className="btn-3d btn-3d-gold inline-flex items-center gap-2 px-6 py-3 text-sm font-bold disabled:opacity-60"
      >
        <Save className="h-4 w-4" />
        <span>{saving ? 'সেভ হচ্ছে...' : 'সেটিংস সেভ করুন'}</span>
      </button>
    </form>
  );
}
