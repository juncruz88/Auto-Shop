import type { Job, LineItem } from '../types';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** A cost is recorded only when the line holds a real, non-negative number. */
function costOf(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** What one line cost the shop, or undefined when the line has no cost. */
export function lineCost(line: LineItem): number | undefined {
  const unit = costOf(line.cost);
  return unit === undefined ? undefined : round2(unit * line.qty);
}

export interface JobProfit {
  /** What the shop billed for labor and parts, without tax. */
  billed: number;
  /** Cost of the lines that carry a cost. */
  cost: number;
  profit: number;
  /** Profit as a fraction of the billed amount. Zero when nothing was billed. */
  margin: number;
  /** Lines with no cost, so the profit can be higher than the truth. */
  costMissing: number;
  /** Work orders counted. Only a period total sets it above one. */
  jobCount: number;
}

/** What one work order earned: the billed amount without tax, less its costs. */
export function jobProfit(job: Pick<Job, 'items'>): JobProfit {
  let billed = 0;
  let cost = 0;
  let costMissing = 0;
  job.items.forEach((line) => {
    billed += line.qty * line.unitPrice;
    const lineTotal = lineCost(line);
    if (lineTotal === undefined) costMissing += 1;
    else cost += lineTotal;
  });
  billed = round2(billed);
  cost = round2(cost);
  const profit = round2(billed - cost);
  return {
    billed,
    cost,
    profit,
    margin: billed > 0 ? profit / billed : 0,
    costMissing,
    jobCount: 1,
  };
}

/** The day a work order counts as done: its completion day, else the day it opened. */
export function completedOn(job: Pick<Job, 'completedAt' | 'createdAt'>): string {
  const stamp = job.completedAt ?? job.createdAt;
  return typeof stamp === 'string' ? stamp.slice(0, 10) : '';
}

/**
 * Profit on the work orders completed between two days, both ends included.
 * Leave the range out for every completed work order.
 */
export function periodProfit(jobs: Job[], from?: string, to?: string): JobProfit {
  const done = jobs.filter((job) => {
    if (job.status !== 'completed') return false;
    if (!from || !to) return true;
    const day = completedOn(job);
    return day >= from && day <= to;
  });
  const total: JobProfit = {
    billed: 0,
    cost: 0,
    profit: 0,
    margin: 0,
    costMissing: 0,
    jobCount: done.length,
  };
  done.forEach((job) => {
    const entry = jobProfit(job);
    total.billed += entry.billed;
    total.cost += entry.cost;
    total.profit += entry.profit;
    total.costMissing += entry.costMissing;
  });
  total.billed = round2(total.billed);
  total.cost = round2(total.cost);
  total.profit = round2(total.profit);
  total.margin = total.billed > 0 ? total.profit / total.billed : 0;
  return total;
}
