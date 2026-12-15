import type { AppState, Job } from '../types';
import { JOB_STATUS, vehicleName } from './format';
import { esc, longDate, printBaseCss } from './invoice';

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
  /** Mileage in with its unit, e.g. `88,000 km`. Empty when not recorded. */
  mileage: string;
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
    mileage: job.mileageIn > 0 ? `${job.mileageIn.toLocaleString('en-US')} km` : '',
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
  if (data.mileage) out.push(`Mileage in: ${data.mileage}`);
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
${printBaseCss}  .notes { margin-top: 18px; }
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
      data.mileage
        ? `<div><span class="label">Mileage in</span><b>${data.mileage}</b></div>`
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
