import type { CreditMove, Customer, ID, Job, Payment } from '../types';
import { today } from './format';
import { jobPaymentTotals } from './payments';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** One day, in milliseconds. The dates are read at noon, so clocks cannot shift them. */
const DAY_MS = 86_400_000;

/** Whole days from one calendar day to another, never negative. */
export function daysSince(day: string, on = today()): number {
  const from = new Date(`${day}T12:00:00`);
  const to = new Date(`${on}T12:00:00`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 0;
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / DAY_MS));
}

/**
 * The day a work order's money started to be owed: the day it was finished, or
 * the day it was opened when it is still open.
 */
function dueDay(job: Pick<Job, 'completedAt' | 'createdAt'>): string {
  return (job.completedAt ?? job.createdAt ?? '').slice(0, 10);
}

export interface CustomerDebt {
  customerId: ID;
  name: string;
  /** Money still due on this customer's open work orders, without tax on it. */
  due: number;
  /** The work orders that owe money, lowest number first. */
  jobs: { id: ID; number: number }[];
  /** The earliest day money became due, `YYYY-MM-DD`. */
  oldest: string;
  /** Days from `oldest` to the day the list was made. */
  days: number;
}

/** A short message to a customer: every unpaid work order and the total due. */
export function balanceText(
  debt: Pick<CustomerDebt, 'name' | 'due' | 'jobs'>,
  shopName: string,
  money: (value: number) => string,
): string {
  const label = debt.jobs.length === 1 ? 'Unpaid work order' : 'Unpaid work orders';
  const numbers = debt.jobs.map((job) => `#${job.number}`).join(', ');
  return [
    shopName,
    `Hi ${debt.name},`,
    `${label}: ${numbers}`,
    `Total due: ${money(debt.due)}`,
    'Thank you.',
  ].join('\n');
}

/**
 * Who owes money, one row per customer, oldest debt first. A work order that
 * is still an estimate is not a debt yet, and a credit or a paid work order
 * adds nothing. The age counts from the day the oldest work order was finished
 * or opened, not from its last payment, so a part payment does not reset it.
 */
export function customerDebts(
  jobs: Job[],
  customers: Customer[],
  payments: Payment[],
  taxRate: number,
  creditMoves: CreditMove[] = [],
  on = today(),
): CustomerDebt[] {
  const rows = new Map<ID, { due: number; jobs: { id: ID; number: number }[]; oldest: string }>();
  jobs.forEach((job) => {
    if (job.status === 'estimate') return;
    const { balance } = jobPaymentTotals(job, payments, taxRate, creditMoves);
    if (balance <= 0.004) return;
    const day = dueDay(job);
    const row = rows.get(job.customerId) ?? { due: 0, jobs: [], oldest: day };
    row.due += balance;
    row.jobs.push({ id: job.id, number: job.number });
    if (day && (!row.oldest || day < row.oldest)) row.oldest = day;
    rows.set(job.customerId, row);
  });

  return [...rows.entries()]
    .map(([customerId, row]) => {
      const customer = customers.find((entry) => entry.id === customerId);
      return {
        customerId,
        name: customer?.name ?? 'Customer',
        due: round2(row.due),
        jobs: row.jobs.sort((a, b) => a.number - b.number),
        oldest: row.oldest,
        days: row.oldest ? daysSince(row.oldest, on) : 0,
      };
    })
    .sort((a, b) => b.days - a.days || b.due - a.due);
}
