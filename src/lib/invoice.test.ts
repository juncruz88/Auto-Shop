import { describe, expect, it } from 'vitest';
import type { Job, Payment } from '../types';
import { formatMoney } from './format';
import { customerText, invoiceData, invoiceHtml, invoiceText, type InvoiceShop } from './invoice';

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

  it('takes the discount off before tax and shows it to the customer', () => {
    const discounted: Job = { ...job, discountKind: 'senior', discountRate: 0.2 };
    const data = invoiceData(discounted, shop());
    expect(data.subtotal).toBe(1000);
    expect(data.discount).toBe(200);
    expect(data.tax).toBe(96);
    expect(data.total).toBe(896);
    const text = invoiceText(data, money);
    expect(text).toContain('Senior citizen discount (20%)');
    expect(text).toContain(`-${money(200)}`);
    expect(invoiceHtml(data, money)).toContain('Senior citizen discount');
  });

  it('charges no tax and nothing at all at a 100% discount', () => {
    const free: Job = { ...job, discountKind: 'pwd', discountRate: 1 };
    const data = invoiceData(free, shop());
    expect(data.discount).toBe(1000);
    expect(data.tax).toBe(0);
    expect(data.total).toBe(0);
  });

  it('keeps a tax-exempt sale at the discounted amount', () => {
    const exempt: Job = { ...job, taxExempt: true, discountKind: 'senior', discountRate: 0.2 };
    const data = invoiceData(exempt, shop());
    expect(data.tax).toBe(0);
    expect(data.total).toBe(800);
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

describe('customerText', () => {
  it('names the shop, the work order, the vehicle and the amount due', () => {
    const text = customerText(invoiceData(job, shop()), money);
    expect(text).toContain('Ridgeline Auto Service');
    expect(text).toContain('Work order #1042: 2019 Toyota Hilux (ABC 1234)');
    expect(text).toContain('Amount due: ₱1,120.00');
  });

  it('shows the balance after a part payment and no minus sign', () => {
    const text = customerText(invoiceData(job, shop([payment(120)])), money);
    expect(text).toContain('Amount due: ₱1,000.00');
    expect(text).toContain('Status: Completed');
    expect(text).not.toContain('-₱');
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
