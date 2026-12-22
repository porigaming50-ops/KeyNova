import type { DurationUnit } from '../types/app.ts';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBengaliDigits(input: number | string): string {
  return String(input).replace(/\d/g, (digit) => BN_DIGITS[Number(digit)] ?? digit);
}

export function unitLabelBn(unit: DurationUnit): string {
  if (unit === 'minute') return 'মিনিট';
  if (unit === 'day') return 'দিন';
  return 'ঘণ্টা';
}

export function formatDurationBn(value: number, unit: DurationUnit): string {
  return `${toBengaliDigits(value)} ${unitLabelBn(unit)}`;
}

export function formatCountdownHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  if (days > 0) {
    return `${toBengaliDigits(days)} দিন ${toBengaliDigits(hh)}:${toBengaliDigits(mm)}:${toBengaliDigits(ss)}`;
  }
  return `${toBengaliDigits(hh)}:${toBengaliDigits(mm)}:${toBengaliDigits(ss)}`;
}

export function formatDateTimeBn(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return dt.toLocaleString();
  }
}

export function formatShortDateBn(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  } catch {
    return isoDate.slice(5);
  }
}

export function formatSecondsReadableBn(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) return `${toBengaliDigits(safe)} সেকেন্ড`;
  if (safe < 3600) {
    const mins = Math.floor(safe / 60);
    return `${toBengaliDigits(mins)} মিনিট`;
  }
  if (safe < 86400) {
    const hrs = Math.floor(safe / 3600);
    const remMins = Math.floor((safe % 3600) / 60);
    return remMins > 0
      ? `${toBengaliDigits(hrs)} ঘণ্টা ${toBengaliDigits(remMins)} মিনিট`
      : `${toBengaliDigits(hrs)} ঘণ্টা`;
  }
  const days = Math.floor(safe / 86400);
  const remHrs = Math.floor((safe % 86400) / 3600);
  return remHrs > 0
    ? `${toBengaliDigits(days)} দিন ${toBengaliDigits(remHrs)} ঘণ্টা`
    : `${toBengaliDigits(days)} দিন`;
}
