import type { Job } from '../types';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Profit as a percent of revenue, one decimal place. */
const marginOf = (profit: number, revenue: number) =>
  revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0;

export interface JobProfit {
  /** Labor sales on the job. */
  labor: number;
  /** Parts sales on the job. */
  partsRevenue: number;
  /** What the parts on the job cost the shop. */
  partsCost: number;
  /** Labor and parts sales, before tax. */
  revenue: number;
  /** Revenue less parts cost. */
  profit: number;
  /** Profit as a percent of revenue, one decimal place. */
  margin: number;
  /** Part lines with no cost recorded. */
  missingCostLines: number;
  missingCost: boolean;
}

/**
 * Profit on one work order. Tax is left out because it is passed on to the
 * government, not kept by the shop. A part line with no cost is counted as an
 * unknown cost, so `missingCost` marks the profit as incomplete.
 */
export function jobProfit(job: Pick<Job, 'items'>): JobProfit {
  let labor = 0;
  let partsRevenue = 0;
  let partsCost = 0;
  let missingCostLines = 0;
  job.items.forEach((line) => {
    const amount = line.qty * line.unitPrice;
    if (line.kind === 'labor') {
      labor += amount;
      return;
    }
    partsRevenue += amount;
    if (line.unitCost === undefined || !Number.isFinite(line.unitCost)) {
      if (line.qty > 0) missingCostLines += 1;
      return;
    }
    partsCost += line.qty * Math.max(0, line.unitCost);
  });
  labor = round2(labor);
  partsRevenue = round2(partsRevenue);
  partsCost = round2(partsCost);
  const revenue = round2(labor + partsRevenue);
  const profit = round2(revenue - partsCost);
  return {
    labor,
    partsRevenue,
    partsCost,
    revenue,
    profit,
    margin: marginOf(profit, revenue),
    missingCostLines,
    missingCost: missingCostLines > 0,
  };
}

export interface MonthProfit {
  /** Month key, `YYYY-MM`. */
  month: string;
  /** Month name for reading, e.g. `December 2026`. */
  label: string;
  jobCount: number;
  revenue: number;
  partsCost: number;
  profit: number;
  margin: number;
  /** Work orders in the month with a part line that has no cost. */
  missingCostJobs: number;
}

/** `2026-12` becomes `December 2026`. */
export function monthLabel(month: string): string {
  const date = new Date(`${month}-01T12:00:00`);
  if (Number.isNaN(date.getTime())) return month;
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

const emptyMonth = (month: string): MonthProfit => ({
  month,
  label: monthLabel(month),
  jobCount: 0,
  revenue: 0,
  partsCost: 0,
  profit: 0,
  margin: 0,
  missingCostJobs: 0,
});

/**
 * Profit for each month that has a billed work order. Estimates are left out,
 * and each work order counts in the month it was opened. Newest month first.
 * Pass `includeMonth` (e.g. `2026-12`) to always show that month, even with no
 * work orders yet.
 */
export function profitByMonth(jobs: Job[], includeMonth?: string): MonthProfit[] {
  const months = new Map<string, MonthProfit>();
  if (includeMonth && /^\d{4}-\d{2}$/.test(includeMonth)) {
    months.set(includeMonth, emptyMonth(includeMonth));
  }
  jobs
    .filter((job) => job.status !== 'estimate')
    .forEach((job) => {
      const month = job.createdAt.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return;
      const line = jobProfit(job);
      const entry = months.get(month) ?? emptyMonth(month);
      entry.jobCount += 1;
      entry.revenue = round2(entry.revenue + line.revenue);
      entry.partsCost = round2(entry.partsCost + line.partsCost);
      entry.profit = round2(entry.profit + line.profit);
      entry.margin = marginOf(entry.profit, entry.revenue);
      if (line.missingCost) entry.missingCostJobs += 1;
      months.set(month, entry);
    });
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}
