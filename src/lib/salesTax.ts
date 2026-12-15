import type { Job, Payment } from '../types';
import { jobTotals } from './format';
import { completionDay, lastMoneyDay } from './profit';

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface SalesTaxTotal {
  /** Labor and parts before any discount, without tax. */
  grossSales: number;
  /** Senior citizen or PWD discount given. */
  discounts: number;
  /** Sales after discount, without tax. */
  sales: number;
  /** Tax charged on the sales. */
  tax: number;
  /** Sales plus tax. */
  total: number;
  /** Part of `sales` on work orders marked tax exempt. */
  exemptSales: number;
  /** Completed work orders counted. */
  jobCount: number;
  /** Counted work orders with no completion day saved, dated by a fallback. */
  undated: number;
}

/**
 * Sales and tax on the work orders completed between two days, both ends
 * included. The tax rate saved on a work order wins; the shop rate is the
 * fallback, the same as on its invoice.
 */
export function periodSalesTax(
  jobs: Job[],
  payments: Payment[],
  shopTaxRate: number,
  from: string,
  to: string,
): SalesTaxTotal {
  const moneyDays = lastMoneyDay(payments);
  const total: SalesTaxTotal = {
    grossSales: 0,
    discounts: 0,
    sales: 0,
    tax: 0,
    total: 0,
    exemptSales: 0,
    jobCount: 0,
    undated: 0,
  };
  jobs.forEach((job) => {
    if (job.status !== 'completed') return;
    const day = completionDay(job, moneyDays);
    if (day < from || day > to) return;
    const jobTotal = jobTotals(job, shopTaxRate);
    const sales = round2(jobTotal.subtotal - jobTotal.discount);
    total.grossSales += jobTotal.subtotal;
    total.discounts += jobTotal.discount;
    total.sales += sales;
    total.tax += jobTotal.tax;
    total.total += jobTotal.total;
    if (job.taxExempt) total.exemptSales += sales;
    total.jobCount += 1;
    if (!job.completedAt) total.undated += 1;
  });
  total.grossSales = round2(total.grossSales);
  total.discounts = round2(total.discounts);
  total.sales = round2(total.sales);
  total.tax = round2(total.tax);
  total.total = round2(total.total);
  total.exemptSales = round2(total.exemptSales);
  return total;
}
