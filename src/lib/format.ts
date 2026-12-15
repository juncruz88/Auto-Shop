import type { Job, JobStatus, Tone, Vehicle } from '../types';

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export const CURRENCIES = [
  { code: 'PHP', label: 'Philippine peso (₱)' },
  { code: 'USD', label: 'US dollar ($)' },
  { code: 'EUR', label: 'Euro (€)' },
  { code: 'GBP', label: 'British pound (£)' },
  { code: 'AUD', label: 'Australian dollar ($)' },
  { code: 'CAD', label: 'Canadian dollar ($)' },
  { code: 'SGD', label: 'Singapore dollar ($)' },
  { code: 'AED', label: 'UAE dirham (د.إ)' },
  { code: 'INR', label: 'Indian rupee (₹)' },
  { code: 'JPY', label: 'Japanese yen (¥)' },
];

const CURRENCY_LOCALES: Record<string, string> = {
  PHP: 'en-PH',
  USD: 'en-US',
  EUR: 'de-DE',
  GBP: 'en-GB',
  AUD: 'en-AU',
  CAD: 'en-CA',
  SGD: 'en-SG',
  AED: 'ar-AE',
  INR: 'en-IN',
  JPY: 'ja-JP',
};

export function formatMoney(value: number, currency: string): string {
  try {
    return value.toLocaleString(CURRENCY_LOCALES[currency] ?? 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

/** A tax rate stored as a fraction, shown as a percentage: 0.0825 → "8.25%". */
export function taxPercent(rate: number): string {
  return `${Number.isFinite(rate) ? Number((rate * 100).toFixed(2)) : 0}%`;
}

/** The rate actually charged on a work order: exempt wins, then its frozen rate. */
export function appliedTaxRate(
  job: Pick<Job, 'taxExempt' | 'taxRate'>,
  shopRate: number,
): number {
  return job.taxExempt ? 0 : job.taxRate ?? shopRate;
}

/** The discount on a work order as a fraction from 0 to 1. */
export function appliedDiscountRate(job: Pick<Job, 'discountRate'>): number {
  const value = job.discountRate;
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : 0;
}

/** The words a customer reads for a discount on an invoice. */
export function discountName(kind?: Job['discountKind']): string {
  if (kind === 'senior') return 'Senior citizen discount';
  if (kind === 'pwd') return 'PWD discount';
  return 'Discount';
}

export function jobTotals(
  job: Pick<Job, 'items' | 'taxExempt' | 'taxRate' | 'discountRate'>,
  taxRate: number,
) {
  const labor = job.items
    .filter((i) => i.kind === 'labor')
    .reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const parts = job.items
    .filter((i) => i.kind === 'part')
    .reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const subtotal = labor + parts;
  // The discount comes off the subtotal, and tax is charged on what is left.
  const discount = Math.round(subtotal * appliedDiscountRate(job) * 100) / 100;
  const taxable = Math.round((subtotal - discount) * 100) / 100;
  // The rate frozen on the work order wins; the shop rate is the fallback.
  const rate = appliedTaxRate(job, taxRate);
  const tax = Math.round(taxable * rate * 100) / 100;
  return {
    labor,
    parts,
    subtotal,
    discount,
    tax,
    total: Math.round((taxable + tax) * 100) / 100,
  };
}

export const JOB_STATUS: Record<
  JobStatus,
  { label: string; tone: Tone; next?: JobStatus; action?: string }
> = {
  estimate: { label: 'Estimate', tone: 'slate', next: 'approved', action: 'Approve' },
  approved: { label: 'Approved', tone: 'blue', next: 'in-progress', action: 'Start work' },
  'in-progress': { label: 'In progress', tone: 'amber', next: 'ready', action: 'Mark ready' },
  ready: { label: 'Ready for pickup', tone: 'green', next: 'completed', action: 'Complete' },
  completed: { label: 'Completed', tone: 'slate' },
};

export const JOB_STATUS_ORDER: JobStatus[] = [
  'estimate',
  'approved',
  'in-progress',
  'ready',
  'completed',
];

export function vehicleName(vehicle?: Vehicle): string {
  if (!vehicle) return 'No vehicle';
  return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ');
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

export function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function plural(count: number, label: string): string {
  return `${count} ${label}${count === 1 ? '' : 's'}`;
}

export function today(): string {
  return isoDate(new Date());
}

export function addDays(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

/** The Monday and the Sunday of the week that holds `day`. */
export function weekRange(day: string): { from: string; to: string } {
  const date = new Date(`${day}T12:00:00`);
  if (Number.isNaN(date.getTime())) return { from: day, to: day };
  const offset = (date.getDay() + 6) % 7;
  const from = new Date(date);
  from.setDate(date.getDate() - offset);
  const to = new Date(from);
  to.setDate(from.getDate() + 6);
  return { from: isoDate(from), to: isoDate(to) };
}

/** The first and the last day of the month that holds `day`. */
export function monthRange(day: string): { from: string; to: string } {
  const date = new Date(`${day}T12:00:00`);
  if (Number.isNaN(date.getTime())) return { from: day, to: day };
  const from = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  const to = new Date(date.getFullYear(), date.getMonth() + 1, 0, 12);
  return { from: isoDate(from), to: isoDate(to) };
}

export function prettyDate(iso: string): string {
  if (!iso) return 'No date';
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "2026-12" → "December 2026". */
export function prettyMonth(month: string): string {
  const date = new Date(`${month}-01T12:00:00`);
  if (Number.isNaN(date.getTime())) return month;
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function prettyTime(time: string): string {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}
