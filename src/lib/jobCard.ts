import type { AppState, Job } from '../types';
import { JOB_STATUS, vehicleName } from './format';
import { esc, longDate } from './invoice';

/** The shop records a technician job card reads. No money records are needed. */
export type JobCardShop = Pick<AppState, 'settings' | 'customers' | 'vehicles'>;

export interface JobCardLine {
  id: string;
  description: string;
  kind: 'labor' | 'part';
  qty: number;
}

/** What the technician sees. It holds no price, cost, tax or total. */
export interface JobCardData {
  shopName: string;
  number: number;
  status: string;
  promisedOn: string;
  customerName: string;
  vehicle: string;
  plate: string;
  mileage: number;
  technician: string;
  notes: string;
  lines: JobCardLine[];
}

export function jobCardData(job: Job, shop: JobCardShop): JobCardData {
  const customer = shop.customers.find((entry) => entry.id === job.customerId);
  const vehicle = shop.vehicles.find((entry) => entry.id === job.vehicleId);
  return {
    shopName: shop.settings.shopName,
    number: job.number,
    status: JOB_STATUS[job.status].label,
    promisedOn: job.promisedAt ? longDate(job.promisedAt) : '',
    customerName: customer?.name ?? 'Customer',
    vehicle: vehicleName(vehicle),
    plate: vehicle?.plate ?? '',
    mileage: job.mileageIn,
    technician: job.technician,
    notes: job.notes,
    lines: job.items.map((line) => ({
      id: line.id,
      description: line.description,
      kind: line.kind,
      qty: line.qty,
    })),
  };
}

/** The card as plain text, for Viber, Messenger, SMS or an email. */
export function jobCardText(data: JobCardData): string {
  const out: string[] = [];
  out.push(data.shopName);
  out.push(`Technician job card #${data.number}`);
  out.push(`Status: ${data.status}`);
  if (data.promisedOn) out.push(`Promised: ${data.promisedOn}`);
  out.push('');
  out.push(`Customer: ${data.customerName}`);
  out.push(`Vehicle: ${data.vehicle}${data.plate ? ` (${data.plate})` : ''}`);
  if (data.mileage > 0) out.push(`Mileage in: ${data.mileage.toLocaleString('en-US')} km`);
  if (data.technician) out.push(`Technician: ${data.technician}`);
  out.push('');
  if (data.lines.length === 0) {
    out.push('No labor or parts listed yet.');
  } else {
    data.lines.forEach((line, index) => {
      out.push(
        `${index + 1}. ${line.description} · ${line.kind === 'labor' ? 'Labor' : 'Part'} · qty ${line.qty}`,
      );
    });
  }
  if (data.notes) {
    out.push('');
    out.push(`Notes: ${data.notes}`);
  }
  return out.join('\n');
}

/**
 * The same card as a stand-alone page. The Android app prints this one, so it
 * carries its own styles and needs no network.
 */
export function jobCardHtml(data: JobCardData): string {
  const lines = data.lines
    .map(
      (line) => `<tr>
        <td>${esc(line.description)}<span class="kind">${line.kind === 'labor' ? 'Labor' : 'Part'}</span></td>
        <td class="num">${line.qty}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`Technician job card #${data.number} — ${data.shopName}`)}</title>
<style>
  @page { margin: 14mm; }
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
  .notes { margin-top: 18px; }
  .notes h2 { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.07em; color: #7a8794; margin: 0 0 4px; }
  .notes p { margin: 0; white-space: pre-wrap; }
</style>
</head>
<body>
  <header class="shop">
    <strong>${esc(data.shopName)}</strong>
  </header>
  <div class="head">
    <h1>Technician job card</h1>
    <div class="meta">No. ${data.number}</div>
  </div>
  <div class="party">
    <div><span class="label">Customer</span><b>${esc(data.customerName)}</b></div>
    <div><span class="label">Vehicle</span><b>${esc(data.vehicle)}</b>${
      data.plate ? `<span>${esc(data.plate)}</span>` : ''
    }</div>
    <div><span class="label">Status</span><b>${esc(data.status)}</b></div>
    ${data.promisedOn ? `<div><span class="label">Promised</span><b>${esc(data.promisedOn)}</b></div>` : ''}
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
    <thead><tr><th>Description</th><th class="num">Qty</th></tr></thead>
    <tbody>${lines || '<tr><td colspan="2">No labor or parts listed yet.</td></tr>'}</tbody>
  </table>
  ${
    data.notes
      ? `<div class="notes"><h2>Notes</h2><p>${esc(data.notes)}</p></div>`
      : ''
  }
</body>
</html>`;
}
