import { useCallback, useEffect, useState } from 'react';
import { Save, Copy, Check, ShieldCheck, Trash2, AlertCircle } from 'lucide-react';
import type { AdProviderType, AdminAdSettings } from '../../types/app.ts';
import { parseJsonSafely } from '../../utils/apiClient.ts';

interface AdminAdsTabProps {
  adminFetch: (url: string, options?: RequestInit) => Promise<Response>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function AdminAdsTab({ adminFetch, onNotify }: AdminAdsTabProps) {
  const [ads, setAds] = useState<AdminAdSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const loadAds = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await adminFetch('/api/admin/settings/ads');
      const parsed = await parseJsonSafely<{ ads?: AdminAdSettings; error?: string }>(res);
      if (!parsed.ok || !parsed.data?.ads) {
        setLoadError(parsed.data?.error || parsed.error || 'বিজ্ঞাপন সেটিংস লোড করা যায়নি।');
        return;
      }
      setAds(parsed.data.ads);
    } catch {
      setLoadError('সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void loadAds();
  }, [loadAds]);

  if (loading) {
    return <p className="py-8 text-center text-sm text-zinc-400">বিজ্ঞাপন সেটিংস লোড হচ্ছে...</p>;
  }

  if (loadError || !ads) {
    return (
      <div className="charcoal-surface flex items-start gap-2.5 rounded-2xl border border-rose-500/35 p-5 text-sm text-rose-100">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
        <div className="space-y-1.5">
          <p className="font-semibold">{loadError || 'বিজ্ঞাপন সেটিংস পাওয়া যায়নি।'}</p>
          <button
            type="button"
            onClick={() => void loadAds()}
            className="text-xs font-semibold text-amber-300 underline hover:text-amber-200"
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      </div>
    );
  }

  const webhookUrl = `${window.location.origin}/api/ads/webhook`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        provider: ads.provider,
        providerLabel: ads.providerLabel,
        appId: ads.appId,
        unitId: ads.unitId,
        minWatchSeconds: ads.minWatchSeconds,
        requireS2sWebhook: ads.requireS2sWebhook,
        rateLimitMaxPerHour: ads.rateLimitMaxPerHour,
        rateLimitCooldownSeconds: ads.rateLimitCooldownSeconds,
        simulateFailureOnceForTest: ads.simulateFailureOnceForTest,
      };
      if (webhookSecret.trim()) {
        payload.webhookSecret = webhookSecret.trim();
      }
      const res = await adminFetch('/api/admin/settings/ads', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const parsed = await parseJsonSafely<{ ads?: AdminAdSettings; error?: string }>(res);
      if (!parsed.ok || !parsed.data?.ads) {
        onNotify(parsed.data?.error || parsed.error || 'বিজ্ঞাপন সেটিংস সংরক্ষণ করা যায়নি।', 'error');
        return;
      }
      setAds(parsed.data.ads);
      setWebhookSecret('');
      onNotify('বিজ্ঞাপন ও রেট লিমিট সেটিংস সংরক্ষণ করা হয়েছে।', 'success');
    } catch {
      onNotify('সার্ভারের সাথে সংযোগ করা যায়নি।', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClearSecret = async () => {
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/settings/ads', {
        method: 'PUT',
        body: JSON.stringify({ ...ads, clearWebhookSecret: true }),
      });
      const data = (await res.json()) as { ads?: AdminAdSettings };
      if (res.ok && data.ads) {
        setAds(data.ads);
        onNotify('Webhook Secret মুছে ফেলা হয়েছে।', 'success');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      window.setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <div className="charcoal-surface rounded-2xl p-5 sm:p-6 space-y-5">
        <div>
          <h3 className="text-base font-semibold text-white">অনুমোদিত বিজ্ঞাপন প্রোভাইডার সেটিংস</h3>
          <p className="mt-1 text-xs text-zinc-400">
            শুধুমাত্র অনুমোদিত Rewarded Ad নেটওয়ার্ক ব্যবহার করুন। বিজ্ঞাপন সম্পূর্ণ হওয়া সার্ভারে যাচাইয়ের পরই কি তৈরি হয়।
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              বিজ্ঞাপন প্রোভাইডার
            </label>
            <select
              value={ads.provider}
              onChange={(e) =>
                setAds((a) => (a ? { ...a, provider: e.target.value as AdProviderType } : a))
              }
              className="w-full rounded-lg border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
            >
              <option value="verified_preview">সার্ভার-যাচাইকৃত প্রিভিউ / বিল্ট-ইন</option>
              <option value="google_gpt">Google AdSense / AdMob Rewarded (GPT)</option>
              <option value="unity_rewarded">Unity Ads Rewarded</option>
              <option value="applovin_max">AppLovin MAX Rewarded</option>
              <option value="custom_s2s">Custom Authorized S2S Provider</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              প্রদর্শনী নাম (Label)
            </label>
            <input
              type="text"
              value={ads.providerLabel}
              onChange={(e) => setAds((a) => (a ? { ...a, providerLabel: e.target.value } : a))}
              className="w-full rounded-lg border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              App ID / Publisher ID
            </label>
            <input
              type="text"
              value={ads.appId}
              onChange={(e) => setAds((a) => (a ? { ...a, appId: e.target.value } : a))}
              placeholder="ca-pub-xxxxxxxxxxxxxxxx"
              className="w-full rounded-lg border border-white/15 bg-[#101014] px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              Rewarded Ad Unit ID
            </label>
            <input
              type="text"
              value={ads.unitId}
              onChange={(e) => setAds((a) => (a ? { ...a, unitId: e.target.value } : a))}
              placeholder="/123456/rewarded_key"
              className="w-full rounded-lg border border-white/15 bg-[#101014] px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              ন্যূনতম দেখার সময় (সর্বনিম্ন ২০ সে.)
            </label>
            <input
              type="number"
              min={20}
              max={300}
              value={ads.minWatchSeconds}
              onChange={(e) =>
                setAds((a) =>
                  a ? { ...a, minWatchSeconds: Math.max(20, Number(e.target.value) || 22) } : a
                )
              }
              className="w-full rounded-lg border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white tabular-nums focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        {/* S2S Webhook config */}
        <div className="rounded-xl border border-white/10 bg-[#101014] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <ShieldCheck className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Server-to-Server (S2S) Webhook যাচাই</span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyWebhook()}
              className="inline-flex items-center gap-1.5 text-xs text-amber-300 hover:text-amber-200"
            >
              {copiedWebhook ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedWebhook ? 'কপি হয়েছে' : 'Webhook URL কপি'}</span>
            </button>
          </div>
          <p className="break-all font-mono text-xs text-zinc-300">{webhookUrl}</p>

          <div className="max-w-md">
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-zinc-300">
                Webhook Secret {ads.hasWebhookSecret && `(${ads.webhookSecretHint || 'সংরক্ষিত'})`}
              </label>
              {ads.hasWebhookSecret && (
                <button
                  type="button"
                  onClick={() => void handleClearSecret()}
                  className="inline-flex items-center gap-1 text-[11px] text-rose-300"
                >
                  <Trash2 className="h-3 w-3" /> মুছুন
                </button>
              )}
            </div>
            <input
              type="password"
              autoComplete="new-password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="নতুন Webhook Secret লিখুন"
              className="w-full rounded-lg border border-white/15 bg-[#0C0C10] px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-200">
            <input
              type="checkbox"
              checked={ads.requireS2sWebhook}
              onChange={(e) => setAds((a) => (a ? { ...a, requireS2sWebhook: e.target.checked } : a))}
              className="h-4 w-4 rounded border-white/25 accent-amber-500"
            />
            <span>কঠোর S2S Webhook যাচাই বাধ্যতামূলক করুন (Webhook ছাড়া কি ইস্যু হবে না)</span>
          </label>
        </div>

        {/* Rate Limit */}
        <div className="grid gap-4 sm:grid-cols-2 border-t border-white/10 pt-5">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              প্রতি ঘণ্টায় সর্বোচ্চ কি (প্রতি ডিভাইস/IP)
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={ads.rateLimitMaxPerHour}
              onChange={(e) =>
                setAds((a) =>
                  a ? { ...a, rateLimitMaxPerHour: Math.max(1, Number(e.target.value) || 12) } : a
                )
              }
              className="w-full rounded-lg border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white tabular-nums focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              দুটি কি নেওয়ার মধ্যবর্তী বিরতি (সেকেন্ড)
            </label>
            <input
              type="number"
              min={0}
              max={3600}
              value={ads.rateLimitCooldownSeconds}
              onChange={(e) =>
                setAds((a) =>
                  a
                    ? {
                        ...a,
                        rateLimitCooldownSeconds: Math.max(0, Number(e.target.value) || 0),
                      }
                    : a
                )
              }
              className="w-full rounded-lg border border-white/15 bg-[#101014] px-3.5 py-2.5 text-sm text-white tabular-nums focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={ads.simulateFailureOnceForTest}
            onChange={(e) =>
              setAds((a) => (a ? { ...a, simulateFailureOnceForTest: e.target.checked } : a))
            }
            className="h-4 w-4 rounded border-white/25 accent-amber-500"
          />
          <span>পরীক্ষার জন্য একবার বিজ্ঞাপন লোড ত্রুটি (&quot;আবার চেষ্টা করুন&quot; বাটন) দেখান</span>
        </label>

        <button
          type="submit"
          disabled={saving}
          className="btn-3d btn-3d-gold inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold disabled:opacity-60"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'বিজ্ঞাপন সেটিংস সংরক্ষণ করুন'}</span>
        </button>
      </div>
    </form>
  );
}
