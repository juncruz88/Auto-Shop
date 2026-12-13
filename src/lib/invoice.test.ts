import { describe, expect, it } from 'vitest';
import type { Job, Payment } from '../types';
import { formatMoney } from './format';
import { invoiceData, invoiceHtml, invoiceText, type InvoiceShop } from './invoice';

const money = (value: number) => formatMoney(value, 'PHP');

const job: Job = {
  id: 'job-1',
  number: 1042,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'completed',
  technician: 'Ben',
  promisedAt: '2026-12-12',
  mileageIn: 88000,
  notes: '',
  createdAt: '2026-12-12T09:00:00.000Z',
  taxRate: 0.12,
  items: [
    { id: 'line-1', kind: 'labor', description: 'Oil change', qty: 1, unitPrice: 500 },
    { id: 'line-2', kind: 'part', description: 'Oil filter', qty: 2, unitPrice: 250 },
  ],
};

const shop = (payments: Payment[] = []): InvoiceShop => ({
  settings: {
    shopName: 'Ridgeline Auto Service',
    currency: 'PHP',
    address: '12 Rizal St, Cebu',
    phone: '0917 000 0000',
  },
  customers: [
    { id: 'cust-1', name: 'Grace Okafor', phone: '0999 111 2222', email: '', address: '', notes: '', createdAt: '' },
  ],
  vehicles: [
    { id: 'veh-1', customerId: 'cust-1', year: 2019, make: 'Toyota', model: 'Hilux', vin: '', plate: 'ABC 1234', mileage: 88000 },
  ],
  payments,
  creditMoves: [],
  taxRate: 0.12,
});

const payment = (amount: number): Payment => ({
  id: 'pay-1',
  jobId: 'job-1',
  amount,
  method: 'cash',
  reference: '',
  date: '2026-12-12',
  createdAt: '2026-12-12T10:00:00.000Z',
});

describe('invoiceData', () => {
  it('adds the tax and calls an unpaid work order an invoice', () => {
    const data = invoiceData(job, shop());
    expect(data.title).toBe('Invoice');
    expect(data.subtotal).toBe(1000);
    expect(data.tax).toBe(120);
    expect(data.total).toBe(1120);
    expect(data.balance).toBe(1120);
    expect(data.lines[1].amount).toBe(500);
  });

  it('calls a fully paid work order a receipt', () => {
    const data = invoiceData(job, shop([payment(1120)]));
    expect(data.title).toBe('Receipt');
    expect(data.paid).toBe(1120);
    expect(data.balance).toBe(0);
  });
});

describe('invoiceText', () => {
  it('shows the shop address, the total, the balance and the payment', () => {
    const text = invoiceText(invoiceData(job, shop([payment(500)])), money);
    expect(text).toContain('12 Rizal St, Cebu');
    expect(text).toContain('0917 000 0000');
    expect(text).toContain(`Total: ${money(1120)}`);
    expect(text).toContain(`Balance due: ${money(620)}`);
    expect(text).toContain('Payments received:');
    expect(text).toContain(money(500));
  });
});

describe('costs', () => {
  it('stay off the invoice text and the printed page', () => {
    const withCost: Job = {
      ...job,
      items: job.items.map((line) => ({ ...line, cost: 125.5 })),
    };
    const data = invoiceData(withCost, shop());
    const text = invoiceText(data, money);
    const html = invoiceHtml(data, money);
    expect(text).not.toContain(money(125.5));
    expect(html).not.toContain(money(125.5));
    expect(text.toLowerCase()).not.toContain('cost');
    expect(html.toLowerCase()).not.toContain('cost');
  });
});

describe('invoiceHtml', () => {
  it('escapes text a customer typed and keeps the shop contact', () => {
    const unsafe: Job = {
      ...job,
      items: [{ ...job.items[0], description: 'Tube <script>alert(1)</script>' }],
    };
    const html = invoiceHtml(invoiceData(unsafe, shop()), money);
    expect(html).toContain('12 Rizal St, Cebu');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
