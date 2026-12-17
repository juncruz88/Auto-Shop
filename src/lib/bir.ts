import type { Customer, Job, Payment } from '../types';
import { isoDate, jobTotals } from './format';
import { completedInPeriod, jobCompletionDay } from './profit';

const round2 = (value: number) => Math.round(value * 100) / 100;

export type BirTaxType = 'vat' | 'percentage' | 'income8';

export const BIR_TAX_TYPES: { id: BirTaxType; label: string }[] = [
  { id: 'vat', label: 'VAT-registered' },
  { id: 'percentage', label: 'Non-VAT, 3% percentage tax' },
  { id: 'income8', label: 'Non-VAT, 8% income tax' },
];

export interface BirQuarter {
  year: number;
  quarter: 1 | 2 | 3 | 4;
  /** First month of the quarter, `YYYY-MM`. */
  month: string;
  from: string;
  to: string;
  label: string;
}

/** The calendar quarter that holds the month, `YYYY-MM`. */
export function birQuarter(month: string): BirQuarter {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  const now = new Date();
  const year = match ? Number(match[1]) : now.getFullYear();
  const picked = match ? Number(match[2]) : now.getMonth() + 1;
  const monthNumber = Math.min(12, Math.max(1, picked));
  const quarter = (Math.floor((monthNumber - 1) / 3) + 1) as BirQuarter['quarter'];
  const start = (quarter - 1) * 3 + 1;
  const end = start + 2;
  const pad = (value: number) => String(value).padStart(2, '0');
  const lastDay = new Date(year, end, 0).getDate();
  return {
    year,
    quarter,
    month: `${year}-${pad(start)}`,
    from: `${year}-${pad(start)}-01`,
    to: `${year}-${pad(end)}-${pad(lastDay)}`,
    label: `Q${quarter} ${year}`,
  };
}

function localDate(day: string): Date {
  return new Date(`${day}T12:00:00`);
}

/** A due day with its year, e.g. "Mon, Jan 25, 2027". */
function dueLabel(day: string): string {
  const date = localDate(day);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function addDaysTo(day: string, days: number): string {
  const date = localDate(day);
  if (Number.isNaN(date.getTime())) return day;
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

/** The next weekday, because a return due on a weekend moves to Monday. */
export function nextWeekday(day: string): string {
  const date = localDate(day);
  if (Number.isNaN(date.getTime())) return day;
  while (date.getDay() === 0 || date.getDay() === 6) {
    date.setDate(date.getDate() + 1);
  }
  return isoDate(date);
}

/** Business tax returns are due 25 days after the quarter closes. */
export function birBusinessTaxDue(quarter: BirQuarter): string {
  return nextWeekday(addDaysTo(quarter.to, 25));
}

function incomeTaxQuarterDue(quarter: BirQuarter): string {
  const month = quarter.quarter === 1 ? '05' : quarter.quarter === 2 ? '08' : '11';
  return nextWeekday(`${quarter.year}-${month}-15`);
}

function annualIncomeTaxDue(quarter: BirQuarter): string {
  return nextWeekday(`${quarter.year + 1}-04-15`);
}

export interface BirFiling {
  form: string;
  title: string;
  due: string;
  detail: string;
}

/**
 * The returns a shop usually needs for the quarter, based on the BIR
 * registration chosen on screen. Withholding tax applies only to some shops.
 */
export function birFilings(quarter: BirQuarter, taxType: BirTaxType): BirFiling[] {
  const businessDue = dueLabel(birBusinessTaxDue(quarter));
  const items: BirFiling[] = [];
  if (taxType === 'vat') {
    items.push({
      form: '2550Q',
      title: 'Quarterly VAT return',
      due: `Due ${businessDue}`,
      detail:
        '25 days after the quarter ends. Report VATable and exempt sales, and output tax. Subtract input tax and credits on the return.',
    });
  } else if (taxType === 'percentage') {
    items.push({
      form: '2551Q',
      title: 'Quarterly percentage tax return',
      due: `Due ${businessDue}`,
      detail: '25 days after the quarter ends. Report gross sales and pay 3% percentage tax.',
    });
  } else if (quarter.quarter === 4) {
    items.push({
      form: 'Annual ITR',
      title: 'Annual income tax return (8% option)',
      due: `Due ${dueLabel(annualIncomeTaxDue(quarter))}`,
      detail:
        'Covers the whole year, including Q4. The 8% option replaces the 3% percentage tax and graduated income tax.',
    });
  } else {
    items.push({
      form: '1701Q',
      title: 'Quarterly income tax return (8% option)',
      due: `Due ${dueLabel(incomeTaxQuarterDue(quarter))}`,
      detail:
        'Covers cumulative sales for the year. The 8% option replaces the 3% percentage tax and graduated income tax.',
    });
  }

  if (taxType !== 'income8') {
    if (quarter.quarter === 4) {
      items.push({
        form: 'Annual ITR',
        title: 'Annual income tax return',
        due: `Due ${dueLabel(annualIncomeTaxDue(quarter))}`,
        detail:
          'Form 1701, 1701A or 1701-MS for a sole proprietor. Form 1702 for a corporation.',
      });
    } else {
      items.push({
        form: '1701Q / 1702Q',
        title: 'Quarterly income tax return',
        due: `1701Q due ${dueLabel(incomeTaxQuarterDue(quarter))} · 1702Q within 60 days after the quarter`,
        detail:
          'For a sole proprietor, file 1701Q. For a corporation, file 1702Q. Q4 goes on the annual return.',
      });
    }
  }

  items.push({
    form: '0619-E / 1601-EQ / 1601-C',
    title: 'Withholding tax, if it applies',
    due: 'Monthly by the 10th of the next month · 1601-EQ by the end of the month after the quarter',
    detail:
      'Only if you pay rent, contractors or professional fees (0619-E and 1601-EQ), or employee wages (1601-C).',
  });
  return items;
}

export interface BirSalesJournalRow {
  date: string;
  customerTin: string;
  customerName: string;
  address: string;
  description: string;
  reference: string;
  /** Labor and parts before discount and before VAT. */
  amount: number;
  discount: number;
  /** Output VAT. Zero for a non-VAT shop. */
  vat: number;
  /** Sales after discount and before VAT. */
  netSales: number;
}

/** One row for each completed work order in the range, by day then number. */
export function birSalesJournalRows(
  jobs: Job[],
  customers: Customer[],
  payments: Payment[],
  shopTaxRate: number,
  from: string,
  to: string,
  taxType: BirTaxType,
): BirSalesJournalRow[] {
  const byId = new Map(customers.map((customer) => [customer.id, customer]));
  return completedInPeriod(jobs, payments, from, to)
    .map((job) => {
      const totals = jobTotals(job, shopTaxRate);
      const customer = byId.get(job.customerId);
      const description = job.items
        .map((line) =>
          line.qty === 1 ? line.description : `${line.description} x${line.qty}`,
        )
        .join('; ');
      return {
        date: jobCompletionDay(job, payments),
        customerTin: '',
        customerName: customer?.name ?? 'Customer',
        address: customer?.address ?? '',
        description: description || 'Auto repair service',
        reference: String(job.number),
        amount: round2(totals.subtotal),
        discount: totals.discount,
        vat: taxType === 'vat' ? totals.tax : 0,
        netSales: round2(totals.subtotal - totals.discount),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.reference) - Number(b.reference));
}

const BIR_HEADER = [
  'Date',
  "Customer's TIN",
  "Customer's Name",
  'Address',
  'Description',
  'Reference/Document No.',
  'Amount',
  'Discount',
  'VAT Amount (Output Tax)',
  'Net Sales',
];

function cell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const amount = (value: number): string => value.toFixed(2);

/** The quarter's BIR sales journal as CSV text. */
export function birSalesJournalCsv(rows: BirSalesJournalRow[]): string {
  const lines = [
    BIR_HEADER.join(','),
    ...rows.map((row) =>
      [
        row.date,
        row.customerTin,
        row.customerName,
        row.address,
        row.description,
        row.reference,
        amount(row.amount),
        amount(row.discount),
        amount(row.vat),
        amount(row.netSales),
      ]
        .map(cell)
        .join(','),
    ),
  ];
  return lines.join('\n');
}

export function birSalesJournalFilename(shopName: string, quarter: BirQuarter): string {
  const slug = shopName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'shop'}-bir-sales-journal-${quarter.year}-Q${quarter.quarter}.csv`;
}
