import type { AppState, Job } from '../types';
import {
  JOB_STATUS,
  appliedDiscountRate,
  discountName,
  jobTotals,
  vehicleName,
} from './format';
import { PAYMENT_METHOD_LABEL, jobPaymentTotals, paymentsForJob } from './payments';

/** The shop records an invoice reads. The rest of the state is not needed. */
export type InvoiceShop = Pick<
  AppState,
  'settings' | 'customers' | 'vehicles' | 'payments' | 'creditMoves' | 'taxRate'
>;

export interface InvoiceLine {
  id: string;
  description: string;
  kind: 'labor' | 'part';
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface InvoicePayment {
  id: string;
  date: string;
  method: string;
  reference: string;
  amount: number;
}

export interface InvoiceData {
  /** An invoice while money is due, a receipt once the work order is settled. */
  title: 'Invoice' | 'Receipt';
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  number: number;
  issuedOn: string;
  status: string;
  customerName: string;
  customerPhone: string;
  vehicle: string;
  plate: string;
  mileage: number;
  technician: string;
  lines: InvoiceLine[];
  labor: number;
  parts: number;
  subtotal: number;
  discount: number;
  discountRate: number;
  discountLabel: string;
  tax: number;
  taxRate: number;
  taxExempt: boolean;
  total: number;
  payments: InvoicePayment[];
  paid: number;
  balance: number;
  credit: number;
}

/** A date the customer can read: `2026-12-12` becomes `Dec 12, 2026`. */
export function longDate(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * The amounts on a work order, in the words a customer reads. Every figure comes
 * from the same totals the app shows, so the paper cannot disagree with the screen.
 */
export function invoiceData(job: Job, shop: InvoiceShop): InvoiceData {
  const totals = jobTotals(job, shop.taxRate);
  const settled = jobPaymentTotals(job, shop.payments, shop.taxRate, shop.creditMoves);
  const customer = shop.customers.find((entry) => entry.id === job.customerId);
  const vehicle = shop.vehicles.find((entry) => entry.id === job.vehicleId);
  // Oldest payment first, so a receipt reads like a statement.
  const payments = paymentsForJob(shop.payments, job.id).reverse();
  return {
    title: settled.balance <= 0 && settled.paid > 0 ? 'Receipt' : 'Invoice',
    shopName: shop.settings.shopName,
    shopAddress: shop.settings.address ?? '',
    shopPhone: shop.settings.phone ?? '',
    number: job.number,
    issuedOn: longDate(job.createdAt),
    status: JOB_STATUS[job.status].label,
    customerName: customer?.name ?? 'Customer',
    customerPhone: customer?.phone ?? '',
    vehicle: vehicleName(vehicle),
    plate: vehicle?.plate ?? '',
    mileage: job.mileageIn,
    technician: job.technician,
    lines: job.items.map((line) => ({
      id: line.id,
      description: line.description,
      kind: line.kind,
      qty: line.qty,
      unitPrice: line.unitPrice,
      amount: Math.round(line.qty * line.unitPrice * 100) / 100,
    })),
    labor: totals.labor,
    parts: totals.parts,
    subtotal: totals.subtotal,
    discount: totals.discount,
    discountRate: appliedDiscountRate(job),
    discountLabel: discountName(job.discountKind),
    tax: totals.tax,
    taxRate: job.taxExempt ? 0 : job.taxRate ?? shop.taxRate,
    taxExempt: job.taxExempt === true,
    total: totals.total,
    payments: payments.map((payment) => ({
      id: payment.id,
      date: longDate(payment.date),
      method: PAYMENT_METHOD_LABEL[payment.method],
      reference: payment.reference,
      amount: payment.amount,
    })),
    paid: settled.paid,
    balance: settled.balance,
    credit: settled.credit,
  };
}

export const esc = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );

/** The invoice as plain text, for Viber, Messenger, SMS or an email. */
export function invoiceText(data: InvoiceData, money: (value: number) => string): string {
  const out: string[] = [];
  out.push(data.shopName);
  if (data.shopAddress) out.push(data.shopAddress);
  if (data.shopPhone) out.push(data.shopPhone);
  out.push('');
  out.push(`${data.title} No. ${data.number} · ${data.issuedOn}`);
  out.push('');
  out.push(`Customer: ${data.customerName}`);
  if (data.customerPhone) out.push(`Phone: ${data.customerPhone}`);
  out.push(`Vehicle: ${data.vehicle}${data.plate ? ` (${data.plate})` : ''}`);
  if (data.mileage > 0) out.push(`Mileage in: ${data.mileage.toLocaleString('en-US')} km`);
  if (data.technician) out.push(`Technician: ${data.technician}`);
  out.push('');
  if (data.lines.length === 0) {
    out.push('No labor or parts listed yet.');
  } else {
    data.lines.forEach((line, index) => {
      out.push(`${index + 1}. ${line.description}`);
      out.push(`   ${line.qty} × ${money(line.unitPrice)} = ${money(line.amount)}`);
    });
  }
  out.push('');
  if (data.labor > 0) out.push(`Labor: ${money(data.labor)}`);
  if (data.parts > 0) out.push(`Parts: ${money(data.parts)}`);
  out.push(`Subtotal: ${money(data.subtotal)}`);
  if (data.discount > 0) {
    out.push(
      `${data.discountLabel} (${Number((data.discountRate * 100).toFixed(2))}%): -${money(data.discount)}`,
    );
  }
  out.push(
    data.taxExempt
      ? 'Tax: exempt'
      : `Tax (${Number((data.taxRate * 100).toFixed(2))}%): ${money(data.tax)}`,
  );
  out.push(`Total: ${money(data.total)}`);
  out.push(`Paid: ${money(data.paid)}`);
  if (data.balance > 0) out.push(`Balance due: ${money(data.balance)}`);
  if (data.credit > 0) out.push(`Credit: ${money(data.credit)}`);
  if (data.payments.length > 0) {
    out.push('');
    out.push('Payments received:');
    data.payments.forEach((payment) => {
      const reference = payment.reference ? ` · ${payment.reference}` : '';
      out.push(`  ${payment.date} · ${payment.method}${reference} · ${money(payment.amount)}`);
    });
  }
  out.push('');
  out.push(`Thank you from ${data.shopName}.`);
  return out.join('\n');
}

/** A short message for the customer: the work order, the vehicle and what is due. */
export function customerText(data: InvoiceData, money: (value: number) => string): string {
  const vehicle = data.plate ? `${data.vehicle} (${data.plate})` : data.vehicle;
  // A work order paid past its total shows nothing due, never a minus amount.
  const due = Math.max(0, data.balance);
  return [
    data.shopName,
    `Hi ${data.customerName},`,
    `Work order #${data.number}: ${vehicle}`,
    `Status: ${data.status}`,
    `Amount due: ${money(due)}`,
    'Thank you.',
  ].join('\n');
}

/**
 * Styles every printed sheet shares: the invoice, the receipt and the job card.
 * The Android app prints a stand-alone page, so the styles travel with it.
 */
export const printBaseCss = `  @page { margin: 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #16202c; font-size: 13px; line-height: 1.45; }
  .shop { border-bottom: 2px solid #16202c; padding-bottom: 10px; margin-bottom: 16px; }
  .shop strong { display: block; font-size: 19px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 16px; }
  .head h1 { margin: 0; font-size: 15px; letter-spacing: 0.1em; text-transform: uppercase; }
  .head .meta { text-align: right; color: #4a5a6b; font-size: 12.5px; }
  .party { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 18px; margin-bottom: 16px; }
  .label { display: block; font-size: 10.5px; letter-spacing: 0.07em; text-transform: uppercase; color: #7a8794; }
  .party b { font-weight: 600; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
  th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.07em; color: #7a8794; border-bottom: 1px solid #d8e0e8; padding: 6px 4px; }
  td { padding: 7px 4px; border-bottom: 1px solid #eef2f6; vertical-align: top; }
  th.num, td.num { text-align: right; white-space: nowrap; }
  .kind { display: block; color: #7a8794; font-size: 11px; }
`;

/**
 * The same invoice as a stand-alone page. The Android app prints this one, so it
 * carries its own styles and needs no network.
 */
export function invoiceHtml(data: InvoiceData, money: (value: number) => string): string {
  const lines = data.lines
    .map(
      (line) => `<tr>
        <td>${esc(line.description)}<span class="kind">${line.kind === 'labor' ? 'Labor' : 'Part'}</span></td>
        <td class="num">${line.qty}</td>
        <td class="num">${esc(money(line.unitPrice))}</td>
        <td class="num">${esc(money(line.amount))}</td>
      </tr>`,
    )
    .join('');
  const payments = data.payments
    .map(
      (payment) => `<tr>
        <td>${esc(payment.date)}</td>
        <td>${esc(payment.method)}${payment.reference ? ` · ${esc(payment.reference)}` : ''}</td>
        <td class="num">${esc(money(payment.amount))}</td>
      </tr>`,
    )
    .join('');
  const totals: string[] = [];
  if (data.labor > 0) totals.push(`<div><span>Labor</span><span>${esc(money(data.labor))}</span></div>`);
  if (data.parts > 0) totals.push(`<div><span>Parts</span><span>${esc(money(data.parts))}</span></div>`);
  totals.push(`<div><span>Subtotal</span><span>${esc(money(data.subtotal))}</span></div>`);
  if (data.discount > 0) {
    totals.push(
      `<div class="discount"><span>${esc(data.discountLabel)} (${Number((data.discountRate * 100).toFixed(2))}%)</span><span>-${esc(money(data.discount))}</span></div>`,
    );
  }
  totals.push(
    data.taxExempt
      ? '<div><span>Tax</span><span>Exempt</span></div>'
      : `<div><span>Tax (${Number((data.taxRate * 100).toFixed(2))}%)</span><span>${esc(money(data.tax))}</span></div>`,
  );
  totals.push(`<div class="grand"><span>Total</span><span>${esc(money(data.total))}</span></div>`);
  totals.push(`<div><span>Paid</span><span>${esc(money(data.paid))}</span></div>`);
  if (data.balance > 0) {
    totals.push(`<div class="due"><span>Balance due</span><span>${esc(money(data.balance))}</span></div>`);
  }
  if (data.credit > 0) {
    totals.push(`<div class="credit"><span>Credit</span><span>${esc(money(data.credit))}</span></div>`);
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`${data.title} ${data.number} — ${data.shopName}`)}</title>
<style>
${printBaseCss}  .shop span { display: block; color: #4a5a6b; font-size: 12.5px; }
  .totals { width: 240px; margin-left: auto; margin-top: 12px; }
  .totals div { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; font-variant-numeric: tabular-nums; }
  .totals .grand { border-top: 1px solid #16202c; margin-top: 4px; padding-top: 6px; font-weight: 700; font-size: 15px; }
  .totals .due { font-weight: 700; color: #b42318; }
  .totals .credit, .totals .discount { color: #067647; }
  .payments { margin-top: 18px; }
  .payments h2 { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.07em; color: #7a8794; margin: 0 0 4px; }
  .thanks { margin-top: 18px; color: #4a5a6b; }
</style>
</head>
<body>
  <header class="shop">
    <strong>${esc(data.shopName)}</strong>
    ${data.shopAddress ? `<span>${esc(data.shopAddress)}</span>` : ''}
    ${data.shopPhone ? `<span>${esc(data.shopPhone)}</span>` : ''}
  </header>
  <div class="head">
    <h1>${esc(data.title)}</h1>
    <div class="meta">No. ${data.number}<br>${esc(data.issuedOn)}</div>
  </div>
  <div class="party">
    <div><span class="label">Customer</span><b>${esc(data.customerName)}</b>${
      data.customerPhone ? `<span>${esc(data.customerPhone)}</span>` : ''
    }</div>
    <div><span class="label">Vehicle</span><b>${esc(data.vehicle)}</b>${
      data.plate ? `<span>${esc(data.plate)}</span>` : ''
    }</div>
    ${
      data.mileage > 0
        ? `<div><span class="label">Mileage in</span><b>${data.mileage.toLocaleString('en-US')} km</b></div>`
        : ''
    }
    ${
      data.technician
        ? `<div><span class="label">Technician</span><b>${esc(data.technician)}</b></div>`
        : ''
    }
  </div>
  <table>
    <thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead>
    <tbody>${lines || '<tr><td colspan="4">No labor or parts listed yet.</td></tr>'}</tbody>
  </table>
  <div class="totals">${totals.join('')}</div>
  ${
    payments
      ? `<div class="payments"><h2>Payments received</h2><table><tbody>${payments}</tbody></table></div>`
      : ''
  }
  <p class="thanks">Thank you from ${esc(data.shopName)}.</p>
</body>
</html>`;
}
