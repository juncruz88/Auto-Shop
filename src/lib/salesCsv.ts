import type { Customer, Job, Payment } from '../types';
import { jobTotals } from './format';
import { completedInPeriod, jobCompletionDay } from './profit';

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface SalesRow {
  number: number;
  /** The day the work order counts as completed in this month. */
  date: string;
  customer: string;
  /** Sales after any discount, without tax. */
  sales: number;
  discount: number;
  tax: number;
  total: number;
}

/** One row for each completed work order in the range, by day then number. */
export function salesRows(
  jobs: Job[],
  customers: Customer[],
  payments: Payment[],
  shopTaxRate: number,
  from: string,
  to: string,
): SalesRow[] {
  const names = new Map(customers.map((customer) => [customer.id, customer.name]));
  return completedInPeriod(jobs, payments, from, to)
    .map((job) => {
      const totals = jobTotals(job, shopTaxRate);
      return {
        number: job.number,
        date: jobCompletionDay(job, payments),
        customer: names.get(job.customerId) ?? 'Customer',
        sales: round2(totals.subtotal - totals.discount),
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number);
}

const CSV_HEADER = [
  'Work order',
  'Date',
  'Customer',
  'Sales before tax',
  'Discount',
  'Tax',
  'Total',
];

export function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvAmount = (value: number): string => value.toFixed(2);

/** The month's sales as CSV text: one row for each completed work order. */
export function salesCsv(rows: SalesRow[]): string {
  const lines = [
    CSV_HEADER.join(','),
    ...rows.map((row) =>
      [
        row.number,
        row.date,
        row.customer,
        csvAmount(row.sales),
        csvAmount(row.discount),
        csvAmount(row.tax),
        csvAmount(row.total),
      ]
        .map(csvCell)
        .join(','),
    ),
  ];
  return lines.join('\n');
}

export function shopSlug(shopName: string): string {
  const slug = shopName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'shop';
}

export function salesCsvFilename(shopName: string, month: string): string {
  return `${shopSlug(shopName)}-sales-${month}.csv`;
}

declare global {
  interface Window {
    AndroidDownloads?: { save: (filename: string, content: string) => void };
  }
}

/** Saves a CSV file: the Android app's file picker, or a normal browser download. */
export function saveCsvFile(filename: string, content: string): 'android' | 'download' {
  // The byte order mark helps Excel read the file as UTF-8, so names keep their letters.
  const text = `\uFEFF${content}`;
  const href =
    location.protocol === 'file:'
      ? `data:text/csv;charset=utf-8,${encodeURIComponent(text)}`
      : URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));

  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  if (href.startsWith('blob:')) {
    window.setTimeout(() => URL.revokeObjectURL(href), 2000);
  }
  return window.AndroidDownloads?.save ? 'android' : 'download';
}
