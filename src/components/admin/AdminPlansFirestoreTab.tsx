import { useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  Copy,
  Check,
  Save,
  X,
  Eye,
  EyeOff,
  ChevronDown,
  Clock,
  RefreshCw,
} from 'lucide-react';
import type { DurationUnit, PlanColorVariant, PlanDoc } from '../../types/app.ts';
import {
  createPlanInFirestore,
  deletePlanInFirestore,
  durationToSeconds,
  reorderPlansInFirestore,
  seedInitialPlansByAdmin,
  updatePlanInFirestore,
} from '../../services/firestoreService.ts';
import { toBengaliDigits, unitLabelBn } from '../../utils/bengali.ts';
import { parseJsonSafely } from '../../utils/apiClient.ts';

interface AdminPlansFirestoreTabProps {
  plans: PlanDoc[];
  adminFetch: (url: string, options?: RequestInit) => Promise<Response>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface FormState {
  label: string;
  durationValue: number;
  durationUnit: DurationUnit;
  colorVariant: PlanColorVariant;
  isPublished: boolean;
  dailyTotalLimit: number;
  dailyUserLimit: number;
  vplinkUrl: string;
  useVplink: boolean;
  normalAdsEnabled: boolean;
  minReturnSeconds: number;
}

const EMPTY_FORM: FormState = {
  label: '',
  durationValue: 2,
  durationUnit: 'hour',
  colorVariant: 'gold',
  isPublished: true,
  dailyTotalLimit: 0,
  dailyUserLimit: 5,
  vplinkUrl: '',
  useVplink: false,
  normalAdsEnabled: true,
  minReturnSeconds: 22,
};

export function AdminPlansFirestoreTab({
  plans,
  adminFetch,
  onNotify,
}: AdminPlansFirestoreTabProps) {
  const [editingPlan, setEditingPlan] = useState<PlanDoc | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingPlanId, setSyncingPlanId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [timePickerOpen, setTimePickerOpen] = useState(false);

  const MINUTES_LIST = Array.from({ length: 60 }, (_, i) => i + 1);
  const HOURS_LIST = Array.from({ length: 24 }, (_, i) => i + 1);
  const DAYS_LIST = Array.from({ length: 30 }, (_, i) => i + 1);

  const selectDurationFromPicker = (value: number, unit: DurationUnit) => {
    const autoLabel = `${toBengaliDigits(value)} ${unitLabelBn(unit)}`;
    setForm((f) => ({
      ...f,
      durationValue: value,
      durationUnit: unit,
      label: autoLabel,
    }));
    setTimePickerOpen(false);
  };

  const syncButtonToWorker = async (payload: {
    id: string;
    seconds: number;
    dailyTotal: number;
    dailyDevice: number;
    active: boolean;
  }): Promise<string | null> => {
    try {
      const res = await adminFetch('/api/admin/worker/button', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const parsed = await parseJsonSafely<{ ok?: boolean; error?: string; rawError?: string }>(res);
      if (!parsed.ok || !parsed.data?.ok) {
        const base = parsed.data?.error || parsed.error || 'Worker সিঙ্ক ব্যর্থ হয়েছে।';
        const raw = parsed.data?.rawError ? ` [${parsed.data.rawError.slice(0, 60)}]` : '';
        return `${base}${raw}`;
      }
      return null;
    } catch {
      return 'Worker সার্ভারের সাথে সংযোগ করা যায়নি।';
    }
  };

  const handleSyncSinglePlan = async (plan: PlanDoc) => {
    setSyncingPlanId(plan.id);
    try {
      const err = await syncButtonToWorker({
        id: plan.id,
        seconds: plan.durationSeconds,
        dailyTotal: plan.dailyTotalLimit,
        dailyDevice: plan.dailyUserLimit,
        active: plan.isPublished,
      });
      if (err) {
        onNotify(`"${plan.label}" Worker সিঙ্ক ব্যর্থ: ${err}`, 'error');
      } else {
        onNotify(`"${plan.label}" সফলভাবে Worker-এ সিঙ্ক হয়েছে।`, 'success');
      }
    } finally {
      setSyncingPlanId(null);
    }
  };

  const handleSyncAll = async () => {
    if (!plans.length) return;
    setSyncingAll(true);
    try {
      const res = await adminFetch('/api/admin/worker/buttons/sync-all', {
        method: 'POST',
        body: JSON.stringify({
          buttons: plans.map((p) => ({
            id: p.id,
            seconds: p.durationSeconds,
            dailyTotal: p.dailyTotalLimit,
            dailyDevice: p.dailyUserLimit,
            active: p.isPublished,
          })),
        }),
      });
      const parsed = await parseJsonSafely<{
        ok?: boolean;
        synced?: number;
        failed?: number;
        errors?: string[];
        error?: string;
      }>(res);
      if (!parsed.ok || !parsed.data) {
        onNotify(parsed.data?.error || parsed.error || 'সব বাটন সিঙ্ক করা যায়নি।', 'error');
        return;
      }
      if (parsed.data.failed && parsed.data.failed > 0) {
        onNotify(
          `${toBengaliDigits(parsed.data.synced ?? 0)}টি সিঙ্ক হয়েছে, ${toBengaliDigits(parsed.data.failed)}টি ব্যর্থ। ${parsed.data.errors?.[0] || ''}`,
          'error'
        );
      } else {
        onNotify(
          `মোট ${toBengaliDigits(parsed.data.synced ?? plans.length)}টি বাটন Worker-এ সিঙ্ক হয়েছে।`,
          'success'
        );
      }
    } catch {
      onNotify('সব বাটন সিঙ্ক করা যায়নি।', 'error');
    } finally {
      setSyncingAll(false);
    }
  };

  const openAdd = () => {
    setEditingPlan(null);
    const nextColor: PlanColorVariant =
      plans.length % 3 === 0 ? 'gold' : plans.length % 3 === 1 ? 'emerald' : 'ruby';
    setForm({ ...EMPTY_FORM, colorVariant: nextColor });
    setShowAdd(true);
  };

  const openEdit = (plan: PlanDoc) => {
    setShowAdd(false);
    setEditingPlan(plan);
    setForm({
      label: plan.label,
      durationValue: plan.durationValue,
      durationUnit: plan.durationUnit,
      colorVariant: plan.colorVariant,
      isPublished: plan.isPublished,
      dailyTotalLimit: plan.dailyTotalLimit,
      dailyUserLimit: plan.dailyUserLimit,
      vplinkUrl: plan.vplinkUrl,
      useVplink: plan.useVplink,
      normalAdsEnabled: plan.normalAdsEnabled,
      minReturnSeconds: Math.max(20, plan.minReturnSeconds || 22),
    });
  };

  const cancel = () => {
    setShowAdd(false);
    setEditingPlan(null);
    setTimePickerOpen(false);
    setForm(EMPTY_FORM);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const label =
      form.label.trim() || `${toBengaliDigits(form.durationValue)} ${unitLabelBn(form.durationUnit)}`;
    if (form.vplinkUrl.trim() && !/^https?:\/\//i.test(form.vplinkUrl.trim())) {
      onNotify('VPLink অবশ্যই http:// বা https:// দিয়ে শুরু হতে হবে।', 'error');
      return;
    }
    if (form.useVplink && !form.vplinkUrl.trim()) {
      onNotify('VPLink সুইচ চালু করলে একটি বৈধ VPLink লিংক বসাতে হবে।', 'error');
      return;
    }

    setBusy(true);
    const seconds = durationToSeconds(form.durationValue, form.durationUnit);
    try {
      let targetId: string;
      if (editingPlan) {
        await updatePlanInFirestore(editingPlan.id, { ...form, label }, editingPlan);
        targetId = editingPlan.id;
      } else {
        targetId = await createPlanInFirestore({
          ...form,
          label,
          sortOrder: plans.length,
        });
      }

      const syncErr = await syncButtonToWorker({
        id: targetId,
        seconds,
        dailyTotal: form.dailyTotalLimit,
        dailyDevice: form.dailyUserLimit,
        active: form.isPublished,
      });

      if (syncErr) {
        onNotify(`Firestore-এ সংরক্ষণ হয়েছে, কিন্তু Worker সিঙ্ক হয়নি: ${syncErr}`, 'error');
      } else {
        onNotify(
          editingPlan
            ? `"${label}" আপডেট ও Worker-এ সিঙ্ক হয়েছে।`
            : `"${label}" যোগ ও Worker-এ সিঙ্ক হয়েছে।`,
          'success'
        );
      }
      cancel();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'সংরক্ষণে সমস্যা হয়েছে।', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDefaults = async () => {
    setBusy(true);
    try {
      await seedInitialPlansByAdmin();
      const res = await adminFetch('/api/admin/worker/buttons/sync-all', {
        method: 'POST',
        body: JSON.stringify({
          buttons: [
            { id: 'plan_2h', seconds: 7200, dailyTotal: 0, dailyDevice: 5, active: true },
            { id: 'plan_5h', seconds: 18000, dailyTotal: 0, dailyDevice: 5, active: true },
            { id: 'plan_12h', seconds: 43200, dailyTotal: 0, dailyDevice: 5, active: true },
          ],
        }),
      });
      if (!res.ok) {
        onNotify('বাটন তৈরি হয়েছে, Worker Secrets সেট হলে সিঙ্ক করুন।', 'error');
      } else {
        onNotify('ডিফল্ট ৩টি বাটন তৈরি ও Worker-এ সিঙ্ক হয়েছে।', 'success');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'বাটন যুক্ত করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePublish = async (plan: PlanDoc) => {
    setBusy(true);
    const nextActive = !plan.isPublished;
    try {
      await updatePlanInFirestore(plan.id, { isPublished: nextActive }, plan);
      const syncErr = await syncButtonToWorker({
        id: plan.id,
        seconds: plan.durationSeconds,
        dailyTotal: plan.dailyTotalLimit,
        dailyDevice: plan.dailyUserLimit,
        active: nextActive,
      });
      if (syncErr) {
        onNotify(`অবস্থা পরিবর্তন হয়েছে, Worker সিঙ্ক হয়নি: ${syncErr}`, 'error');
      } else {
        onNotify(
          nextActive
            ? `"${plan.label}" পাবলিশ ও Worker-এ চালু হয়েছে।`
            : `"${plan.label}" লুকানো ও Worker-এ বন্ধ হয়েছে।`,
          'success'
        );
      }
    } catch {
      onNotify('অবস্থা পরিবর্তন করা যায়নি।', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleVplink = async (plan: PlanDoc) => {
    const nextUseVplink = !plan.useVplink;
    if (nextUseVplink && !plan.vplinkUrl.trim()) {
      openEdit(plan);
      onNotify('VPLink চালু করতে আগে এই বাটনে একটি VPLink লিংক বসান।', 'error');
      return;
    }
    setBusy(true);
    try {
      await updatePlanInFirestore(
        plan.id,
        {
          useVplink: nextUseVplink,
          normalAdsEnabled: nextUseVplink ? false : true,
        },
        plan
      );
      onNotify(
        nextUseVplink
          ? `"${plan.label}": VPLink চালু ও নরমাল অ্যাড বন্ধ করা হয়েছে।`
          : `"${plan.label}": নরমাল অ্যাড চালু ও VPLink বন্ধ করা হয়েছে।`,
        'success'
      );
    } catch {
      onNotify('অবস্থা পরিবর্তন করা যায়নি।', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleNormalAds = async (plan: PlanDoc) => {
    setBusy(true);
    const nextVal = !plan.normalAdsEnabled;
    try {
      await updatePlanInFirestore(plan.id, { normalAdsEnabled: nextVal }, plan);
      onNotify(
        nextVal
          ? `"${plan.label}": নরমাল অ্যাড চালু করা হয়েছে।`
          : `"${plan.label}": নরমাল অ্যাড বন্ধ করা হয়েছে।`,
        'success'
      );
    } catch {
      onNotify('অবস্থা পরিবর্তন করা যায়নি।', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (plan: PlanDoc) => {
    setBusy(true);
    try {
      await deletePlanInFirestore(plan.id);
      const syncErr = await syncButtonToWorker({
        id: plan.id,
        seconds: plan.durationSeconds,
        dailyTotal: plan.dailyTotalLimit,
        dailyDevice: plan.dailyUserLimit,
        active: false,
      });
      if (syncErr) {
        onNotify(`"${plan.label}" মুছে ফেলা হয়েছে, Worker-এ বন্ধ করা যায়নি: ${syncErr}`, 'error');
      } else {
        onNotify(`"${plan.label}" মুছে ফেলা ও Worker-এ নিষ্ক্রিয় করা হয়েছে।`, 'success');
      }
    } catch {
      onNotify('মুছে ফেলতে সমস্যা হয়েছে।', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= plans.length) return;
    const next = [...plans];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    setBusy(true);
    try {
      await reorderPlansInFirestore(next);
      onNotify('বাটনের ক্রম আপডেট হয়েছে।', 'success');
    } catch {
      onNotify('ক্রম সাজানো যায়নি।', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyDest = async (plan: PlanDoc) => {
    const destUrl = `${window.location.origin}/return?plan=${encodeURIComponent(plan.id)}`;
    try {
      await navigator.clipboard.writeText(destUrl);
      setCopiedId(plan.id);
      onNotify('গন্তব্য লিংক কপি হয়েছে — এটি VPLink-এ টার্গেট হিসেবে বসান।', 'success');
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      onNotify('লিংক কপি করা যায়নি।', 'error');
    }
  };

  const colorLabel = (c: PlanColorVariant) =>
    c === 'gold' ? 'সোনালি' : c === 'emerald' ? 'পান্না' : 'রুবি';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-300">
          মোট বাটন: <strong className="text-white tabular-nums">{toBengaliDigits(plans.length)}</strong>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {plans.length > 0 && (
            <button
              type="button"
              disabled={syncingAll}
              onClick={() => void handleSyncAll()}
              className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-60"
            >
              {syncingAll ? 'সিঙ্ক হচ্ছে...' : 'সব বাটন Worker-এ সিঙ্ক করুন'}
            </button>
          )}
          {plans.length === 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSeedDefaults()}
              className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              ডিফল্ট ৩টি বাটন তৈরি করুন
            </button>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="btn-3d btn-3d-emerald inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>নতুন বাটন</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Modal (always pops open right in view on mobile & desktop) */}
      {(showAdd || editingPlan) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-5"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) cancel();
          }}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="charcoal-surface-strong animate-modal-in max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="sticky top-0 z-10 -mx-5 -mt-5 mb-2 flex items-center justify-between border-b border-white/10 bg-[#1C1C20] px-5 py-3.5">
              <h3 className="text-base font-bold text-white">
                {editingPlan ? `বাটন এডিট করুন (${editingPlan.label})` : 'নতুন বাটন যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={cancel}
                aria-label="বন্ধ করুন"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3-Column Duration Picker Dropdown + Label + 3D Color */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-200 mb-1.5">
                  সময় বাছাই করুন (ক্লিক করলে মিনিট / ঘণ্টা / দিন লিস্ট খুলবে)
                </label>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setTimePickerOpen((o) => !o)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-[#101014] px-3.5 py-2.5 text-left text-sm font-semibold text-white hover:border-amber-400/70"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-400" />
                      <span className="tabular-nums">
                        {toBengaliDigits(form.durationValue)} {unitLabelBn(form.durationUnit)}
                      </span>
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-amber-300 transition-transform ${
                        timePickerOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {timePickerOpen && (
                    <div className="mt-2 rounded-xl border border-white/15 bg-[#0C0C10] p-3 shadow-2xl">
                      <div className="grid grid-cols-3 gap-2">
                        {/* Column 1: 1–60 Minutes */}
                        <div className="flex flex-col">
                          <div className="mb-1.5 rounded-lg bg-amber-500/15 py-1 text-center text-[11px] font-bold text-amber-300">
                            মিনিট (১–৬০)
                          </div>
                          <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
                            {MINUTES_LIST.map((m) => {
                              const selected = form.durationUnit === 'minute' && form.durationValue === m;
                              return (
                                <button
                                  key={`m-${m}`}
                                  type="button"
                                  onClick={() => selectDurationFromPicker(m, 'minute')}
                                  className={`w-full rounded-lg px-2 py-1.5 text-center text-xs font-medium tabular-nums transition-colors ${
                                    selected
                                      ? 'bg-amber-400 font-bold text-zinc-950'
                                      : 'bg-white/[0.03] text-zinc-200 hover:bg-white/10'
                                  }`}
                                >
                                  {toBengaliDigits(m)} মিনিট
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Column 2: 1–24 Hours */}
                        <div className="flex flex-col">
                          <div className="mb-1.5 rounded-lg bg-emerald-500/15 py-1 text-center text-[11px] font-bold text-emerald-300">
                            ঘণ্টা (১–২৪)
                          </div>
                          <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
                            {HOURS_LIST.map((h) => {
                              const selected = form.durationUnit === 'hour' && form.durationValue === h;
                              return (
                                <button
                                  key={`h-${h}`}
                                  type="button"
                                  onClick={() => selectDurationFromPicker(h, 'hour')}
                                  className={`w-full rounded-lg px-2 py-1.5 text-center text-xs font-medium tabular-nums transition-colors ${
                                    selected
                                      ? 'bg-emerald-400 font-bold text-zinc-950'
                                      : 'bg-white/[0.03] text-zinc-200 hover:bg-white/10'
                                  }`}
                                >
                                  {toBengaliDigits(h)} ঘণ্টা
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Column 3: 1–30 Days */}
                        <div className="flex flex-col">
                          <div className="mb-1.5 rounded-lg bg-rose-500/15 py-1 text-center text-[11px] font-bold text-rose-300">
                            দিন (১–৩০)
                          </div>
                          <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
                            {DAYS_LIST.map((d) => {
                              const selected = form.durationUnit === 'day' && form.durationValue === d;
                              return (
                                <button
                                  key={`d-${d}`}
                                  type="button"
                                  onClick={() => selectDurationFromPicker(d, 'day')}
                                  className={`w-full rounded-lg px-2 py-1.5 text-center text-xs font-medium tabular-nums transition-colors ${
                                    selected
                                      ? 'bg-rose-400 font-bold text-zinc-950'
                                      : 'bg-white/[0.03] text-zinc-200 hover:bg-white/10'
                                  }`}
                                >
                                  {toBengaliDigits(d)} দিন
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">
                    কার্ডের লেখা (স্বয়ংক্রিয়ভাবে বসে, চাইলে বদলাতে পারবেন)
                  </label>
                  <input
                    type="text"
                    value={form.label}
                    onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                    placeholder="যেমন: ২ ঘণ্টা"
                    className="w-full rounded-xl border border-white/15 bg-[#101014] px-3 py-2.5 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-300 mb-1">3D রং</label>
                  <select
                    value={form.colorVariant}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, colorVariant: e.target.value as PlanColorVariant }))
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#101014] px-3 py-2.5 text-sm text-white"
                  >
                    <option value="gold">সোনালি (Gold)</option>
                    <option value="emerald">পান্না (Emerald)</option>
                    <option value="ruby">রুবি (Ruby)</option>
                  </select>
                </div>
              </div>
            </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-zinc-300 mb-1">দৈনিক মোট সীমা (0 = সীমাহীন)</label>
              <input
                type="number"
                min={0}
                max={100000}
                value={form.dailyTotalLimit}
                onChange={(e) =>
                  setForm((f) => ({ ...f, dailyTotalLimit: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-full rounded-xl border border-white/15 bg-[#101014] px-3 py-2.5 text-sm text-white tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-300 mb-1">প্রতি ডিভাইস দৈনিক সীমা</label>
              <input
                type="number"
                min={0}
                max={1000}
                value={form.dailyUserLimit}
                onChange={(e) =>
                  setForm((f) => ({ ...f, dailyUserLimit: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-full rounded-xl border border-white/15 bg-[#101014] px-3 py-2.5 text-sm text-white tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-300 mb-1">
                ন্যূনতম ফেরার সময় (সর্বনিম্ন ২০ সে.)
              </label>
              <input
                type="number"
                min={20}
                max={300}
                value={form.minReturnSeconds}
                onChange={(e) =>
                  setForm((f) => ({ ...f, minReturnSeconds: Math.max(20, Number(e.target.value) || 22) }))
                }
                className="w-full rounded-xl border border-white/15 bg-[#101014] px-3 py-2.5 text-sm text-white tabular-nums"
              />
            </div>
          </div>

          {/* Per-card VPLink vs Normal Ads Switches */}
          <div className="rounded-xl border border-white/10 bg-[#101014] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">এই কার্ডে VPLink ব্যবহার করুন</p>
                <p className="text-[11px] text-zinc-400">
                  চালু করলে স্বয়ংক্রিয়ভাবে নরমাল অ্যাড বন্ধ হয়ে যাবে (নিচের সুইচ দিয়ে চাইলে আবার চালু/বন্ধ করতে পারবেন)।
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.useVplink}
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    useVplink: !f.useVplink,
                    normalAdsEnabled: !f.useVplink ? false : true,
                  }))
                }
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  form.useVplink
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/15 bg-white/5 text-zinc-400'
                }`}
              >
                <span
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    form.useVplink ? 'bg-amber-400' : 'bg-zinc-600'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                      form.useVplink ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
                <span>{form.useVplink ? 'VPLink চালু' : 'VPLink বন্ধ'}</span>
              </button>
            </div>

            {form.useVplink && (
              <div>
                <label className="block text-xs text-zinc-300 mb-1">VPLink লিংক</label>
                <input
                  type="url"
                  value={form.vplinkUrl}
                  onChange={(e) => setForm((f) => ({ ...f, vplinkUrl: e.target.value }))}
                  placeholder="https://vplink.in/your-short-link"
                  className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2.5 font-mono text-sm text-white placeholder:text-zinc-600"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
              <div>
                <p className="text-xs font-semibold text-zinc-200">এই কার্ডের নরমাল অ্যাড (Smartlink ও পপআপ ব্যানার)</p>
                <p className="text-[11px] text-zinc-500">
                  VPLink ব্যবহার করলে এটি বন্ধ রাখুন যেন শুধু VPLink চলে।
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.normalAdsEnabled}
                onClick={() => setForm((f) => ({ ...f, normalAdsEnabled: !f.normalAdsEnabled }))}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  form.normalAdsEnabled
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
                }`}
              >
                <span
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    form.normalAdsEnabled ? 'bg-emerald-500' : 'bg-zinc-600'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                      form.normalAdsEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
                <span>{form.normalAdsEnabled ? 'চালু' : 'বন্ধ'}</span>
              </button>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-zinc-200">
            <input
              type="checkbox"
              checked={form.isPublished}
              onChange={(e) => setForm((f) => ({ ...f, isPublished: e.target.checked }))}
              className="h-4 w-4 accent-amber-400"
            />
            <span>মেইন পেজে পাবলিশ রাখুন</span>
          </label>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="btn-3d btn-3d-gold inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>সংরক্ষণ করুন</span>
            </button>
            <button
              type="button"
              onClick={cancel}
              className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-zinc-300 hover:bg-white/10"
            >
              বাতিল
            </button>
          </div>
          </form>
        </div>
      )}

      {/* Plans List */}
      <div className="charcoal-surface divide-y divide-white/10 rounded-2xl overflow-hidden">
        {plans.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">
            Firestore-এ এখনো কোনো বাটন নেই। উপরের বাটন দিয়ে তৈরি করুন।
          </div>
        ) : (
          plans.map((plan, idx) => {
            const destUrl = `${window.location.origin}/return?plan=${plan.id}`;
            return (
              <div key={plan.id} className="p-4 space-y-3 hover:bg-white/[0.02]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold text-white">{plan.label}</span>
                      <span className="text-xs text-zinc-400">
                        · {colorLabel(plan.colorVariant)} ·{' '}
                        {plan.useVplink && plan.vplinkUrl ? 'VPLink চালু' : 'Smartlink / Rewarded Ad'} ·{' '}
                        নরমাল অ্যাড: {plan.normalAdsEnabled ? 'চালু' : 'বন্ধ'}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          plan.isPublished ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        · {plan.isPublished ? 'পাবলিশড' : 'আনপাবলিশড'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      মোট সীমা: {plan.dailyTotalLimit === 0 ? 'সীমাহীন' : toBengaliDigits(plan.dailyTotalLimit)} ·
                      প্রতি ব্যবহারকারী: {plan.dailyUserLimit === 0 ? 'সীমাহীন' : toBengaliDigits(plan.dailyUserLimit)} ·
                      ন্যূনতম সময়: {toBengaliDigits(Math.max(20, plan.minReturnSeconds))} সে.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleVplink(plan)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          plan.useVplink && plan.vplinkUrl
                            ? 'border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                            : 'border-white/15 bg-white/5 text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        VPLink: {plan.useVplink && plan.vplinkUrl ? 'চালু' : 'বন্ধ'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleNormalAds(plan)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          plan.normalAdsEnabled
                            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                            : 'border-rose-400/35 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                        }`}
                      >
                        নরমাল অ্যাড: {plan.normalAdsEnabled ? 'চালু' : 'বন্ধ'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy || idx === 0}
                      onClick={() => void handleMove(idx, -1)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
                      title="উপরে"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || idx === plans.length - 1}
                      onClick={() => void handleMove(idx, 1)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
                      title="নিচে"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleTogglePublish(plan)}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
                    >
                      {plan.isPublished ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span>{plan.isPublished ? 'লুকান' : 'দেখান'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy || syncingPlanId === plan.id}
                      onClick={() => void handleSyncSinglePlan(plan)}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                      title="এই বাটনটি Worker-এ সিঙ্ক করুন"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${syncingPlanId === plan.id ? 'animate-spin' : ''}`}
                      />
                      <span>সিঙ্ক</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(plan)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-amber-300 hover:bg-white/10"
                      title="এডিট"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(plan)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-rose-400 hover:bg-rose-500/15"
                      title="ডিলিট"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Per-button Destination URL box for VPLink */}
                <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-[#101014] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-[11px] text-zinc-500">নিজস্ব গন্তব্য লিংক (VPLink-এ বসান)</p>
                    <p className="truncate font-mono text-xs text-zinc-200">{destUrl}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyDest(plan)}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                  >
                    {copiedId === plan.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedId === plan.id ? 'কপি হয়েছে' : 'লিংক কপি'}</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
