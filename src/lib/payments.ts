import type { ID, Job, Payment, PaymentMethod } from '../types';
import { jobTotals, today } from './format';

export const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'gcash', label: 'GCash' },
  { id: 'maya', label: 'Maya' },
  { id: 'bank', label: 'Bank transfer' },
];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Cash',
  gcash: 'GCash',
  maya: 'Maya',
  bank: 'Bank transfer',
};

export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Payments recorded against one job, newest first. */
export function paymentsForJob(payments: Payment[], jobId: ID): Payment[] {
  return payments
    .filter((payment) => payment.jobId === jobId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export function jobPaymentTotals(job: Job, payments: Payment[], taxRate: number) {
  const { total } = jobTotals(job, taxRate);
  const paid = round2(
    payments
      .filter((payment) => payment.jobId === job.id)
      .reduce((sum, payment) => sum + payment.amount, 0),
  );
  const balance = round2(total - paid);
  const credit = balance < 0 ? round2(-balance) : 0;
  const status: PaymentStatus = paid <= 0 ? 'unpaid' : balance > 0 ? 'partial' : 'paid';
  return { total, paid, balance, credit, status };
}

export function collectionsOn(payments: Payment[], date: string) {
  const receipts = payments
    .filter((payment) => payment.date === date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const byMethod = PAYMENT_METHODS.map((method) => {
    const matching = receipts.filter((payment) => payment.method === method.id);
    return {
      ...method,
      count: matching.length,
      amount: round2(matching.reduce((sum, payment) => sum + payment.amount, 0)),
    };
  });

  return {
    date,
    receipts,
    count: receipts.length,
    total: round2(receipts.reduce((sum, payment) => sum + payment.amount, 0)),
    byMethod,
  };
}

/** One row per day that has receipts, newest day first. */
export function collectionDays(payments: Payment[]) {
  const days = new Map<string, { date: string; total: number; count: number }>();
  payments.forEach((payment) => {
    const day = days.get(payment.date) ?? { date: payment.date, total: 0, count: 0 };
    day.total = round2(day.total + payment.amount);
    day.count += 1;
    days.set(payment.date, day);
  });
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Older shops only had a paid/unpaid switch. Turn each paid work order into a
 * single cash payment so the balance history survives the upgrade.
 */
export function migrateLegacyPayments(jobs: Job[], taxRate: number): Payment[] {
  const payments: Payment[] = [];
  jobs.forEach((job) => {
    const legacy = (job as Job & { paid?: boolean }).paid;
    if (legacy !== true) return;
    const { total } = jobTotals(job, taxRate);
    if (total <= 0) return;
    const created = job.createdAt.slice(0, 10);
    payments.push({
      id: `legacy-${job.id}`,
      jobId: job.id,
      amount: total,
      method: 'cash',
      reference: 'Migrated from paid flag',
      date: /^\d{4}-\d{2}-\d{2}$/.test(created) ? created : today(),
      createdAt: job.createdAt,
    });
  });
  return payments;
}
