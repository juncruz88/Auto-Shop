import type { ID, Job, LineItem, Payment } from '../types';
import { appliedDiscountRate } from './format';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** A cost counts only when it is a real, non-negative number. */
function costOf(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** What one line cost the shop, or undefined when the line has no cost. */
export function lineCost(line: LineItem): number | undefined {
  const unit = costOf(line.cost);
  return unit === undefined ? undefined : round2(unit * line.qty);
}

export interface ItemMargin {
  /** What one unit cost the shop. */
  cost: number;
  /** Price less cost, for one unit. Negative when it sells below cost. */
  amount: number;
  /** The amount as a whole percent of the price. Null when the price is zero. */
  percent: number | null;
}

/**
 * What one unit of a catalog item makes over its cost. Returns null when the
 * item has no cost recorded.
 */
export function itemMargin(price: number, cost?: number): ItemMargin | null {
  const unit = costOf(cost);
  if (unit === undefined) return null;
  const safePrice = Number.isFinite(price) && price > 0 ? price : 0;
  const amount = round2(safePrice - unit);
  return {
    cost: unit,
    amount,
    percent: safePrice > 0 ? Math.round((amount / safePrice) * 100) : null,
  };
}

export interface JobProfit {
  /** What the shop billed for labor and parts, without tax. */
  billed: number;
  /** Cost of the lines that carry a cost. */
  cost: number;
  profit: number;
  /** Lines with no cost, so the profit can be higher than the truth. */
  costMissing: number;
}

/**
 * What one work order earned: the billed amount without tax, less the discount
 * a customer was given and the cost of the lines.
 */
export function jobProfit(job: Pick<Job, 'items' | 'discountRate'>): JobProfit {
  let billed = 0;
  let cost = 0;
  let costMissing = 0;
  job.items.forEach((line) => {
    billed += line.qty * line.unitPrice;
    const lineTotal = lineCost(line);
    if (lineTotal === undefined) costMissing += 1;
    else cost += lineTotal;
  });
  // Rounded the same way as the work order totals, so the two cannot differ.
  const discount = round2(billed * appliedDiscountRate(job));
  billed = round2(billed - discount);
  cost = round2(cost);
  return { billed, cost, profit: round2(billed - cost), costMissing };
}

export interface ProfitTotal extends JobProfit {
  /** Completed work orders counted. */
  jobCount: number;
  /** Completed work orders with no completion day saved, dated by a fallback. */
  undated: number;
}

/** The latest day money was taken on each work order. */
function lastMoneyDay(payments: Payment[]): Map<ID, string> {
  const days = new Map<ID, string>();
  payments.forEach((payment) => {
    const day = payment.date.slice(0, 10);
    if (!day) return;
    const old = days.get(payment.jobId);
    if (!old || day > old) days.set(payment.jobId, day);
  });
  return days;
}

/**
 * The day a completed work order counts as done. A work order finished before
 * the app kept that day falls back to the last day it took money, then to the
 * day it opened, so an older job still lands in a real week.
 */
function completionDay(
  job: Pick<Job, 'id' | 'completedAt' | 'createdAt'>,
  moneyDays: Map<ID, string>,
): string {
  const stamp = job.completedAt ?? moneyDays.get(job.id) ?? job.createdAt ?? '';
  return stamp.slice(0, 10);
}

/**
 * Completed work orders dated between two days, both ends included. Leave the
 * range out for every completed work order.
 */
export function completedInPeriod(
  jobs: Job[],
  payments: Payment[],
  from?: string,
  to?: string,
): Job[] {
  const moneyDays = lastMoneyDay(payments);
  return jobs.filter((job) => {
    if (job.status !== 'completed') return false;
    if (!from || !to) return true;
    const day = completionDay(job, moneyDays);
    return day >= from && day <= to;
  });
}

/** The day a completed work order counts as done, using payments for older jobs. */
export function jobCompletionDay(
  job: Pick<Job, 'id' | 'completedAt' | 'createdAt'>,
  payments: Payment[],
): string {
  return completionDay(job, lastMoneyDay(payments));
}

/**
 * Profit on the work orders completed between two days, both ends included.
 * Leave the range out for every completed work order.
 */
export function periodProfit(
  jobs: Job[],
  payments: Payment[],
  from?: string,
  to?: string,
): ProfitTotal {
  const total: ProfitTotal = {
    billed: 0,
    cost: 0,
    profit: 0,
    costMissing: 0,
    jobCount: 0,
    undated: 0,
  };
  completedInPeriod(jobs, payments, from, to).forEach((job) => {
    const entry = jobProfit(job);
    total.billed += entry.billed;
    total.cost += entry.cost;
    total.costMissing += entry.costMissing;
    total.jobCount += 1;
    if (!job.completedAt) total.undated += 1;
  });
  total.billed = round2(total.billed);
  total.cost = round2(total.cost);
  total.profit = round2(total.billed - total.cost);
  return total;
}
