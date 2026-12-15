import { describe, expect, it } from 'vitest';
import type { Job } from '../types';
import { jobCardData, jobCardHtml, jobCardText, type JobCardShop } from './jobCard';

const job: Job = {
  id: 'job-1',
  number: 1042,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'in-progress',
  technician: 'Ben',
  promisedAt: '2026-12-12',
  mileageIn: 88000,
  notes: 'Check the rear brakes too.',
  createdAt: '2026-12-12T09:00:00.000Z',
  taxRate: 0.12,
  discountKind: 'senior',
  discountRate: 0.2,
  items: [
    { id: 'line-1', kind: 'labor', description: 'Oil change', qty: 1, unitPrice: 500, cost: 125.5 },
    { id: 'line-2', kind: 'part', description: 'Oil filter', qty: 2, unitPrice: 250, cost: 80 },
  ],
};

const shop: JobCardShop = {
  settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
  customers: [
    {
      id: 'cust-1',
      name: 'Grace Okafor',
      phone: '0999 111 2222',
      email: '',
      address: '',
      notes: '',
      createdAt: '',
    },
  ],
  vehicles: [
    {
      id: 'veh-1',
      customerId: 'cust-1',
      year: 2019,
      make: 'Toyota',
      model: 'Hilux',
      vin: '',
      plate: 'ABC 1234',
      mileage: 88000,
    },
  ],
};

describe('jobCardData', () => {
  it('reads the job and keeps money out of the card', () => {
    const data = jobCardData(job, shop);
    expect(data.number).toBe(1042);
    expect(data.status).toBe('In progress');
    expect(data.promisedOn).toBe('Dec 12, 2026');
    expect(data.customerName).toBe('Grace Okafor');
    expect(data.vehicle).toBe('2019 Toyota Hilux');
    expect(data.plate).toBe('ABC 1234');
    expect(data.mileage).toBe('88,000 km');
    expect(data.technician).toBe('Ben');
    expect(data.notes).toBe('Check the rear brakes too.');
    expect(data.lines).toEqual([
      { id: 'line-1', description: 'Oil change', kind: 'labor', qty: 1 },
      { id: 'line-2', description: 'Oil filter', kind: 'part', qty: 2 },
    ]);
    const keys = Object.keys(data);
    ['total', 'tax', 'payments', 'paid', 'discountRate'].forEach((key) => {
      expect(keys).not.toContain(key);
    });
  });
});

describe('jobCardText', () => {
  it('lists the work and the notes with no price, cost, tax or total', () => {
    const text = jobCardText(jobCardData(job, shop));
    expect(text).toContain('Ridgeline Auto Service');
    expect(text).toContain('Technician job card #1042');
    expect(text).toContain('Status: In progress');
    expect(text).toContain('Promised: Dec 12, 2026');
    expect(text).toContain('Grace Okafor');
    expect(text).toContain('2019 Toyota Hilux (ABC 1234)');
    expect(text).toContain('Mileage in: 88,000 km');
    expect(text).toContain('Technician: Ben');
    expect(text).toContain('1. Oil change · Labor · qty 1');
    expect(text).toContain('2. Oil filter · Part · qty 2');
    expect(text).toContain('Notes: Check the rear brakes too.');
    const lower = text.toLowerCase();
    ['₱', 'price', 'cost', 'tax', 'total', '500', '250', '125.5', 'amount'].forEach((word) => {
      expect(lower).not.toContain(word);
    });
  });

  it('says when the work order has no lines yet', () => {
    const text = jobCardText(jobCardData({ ...job, items: [] }, shop));
    expect(text).toContain('No labor or parts listed yet.');
  });
});

describe('jobCardHtml', () => {
  it('prints the same card with no price, cost, tax or total', () => {
    const html = jobCardHtml(jobCardData(job, shop));
    expect(html).toContain('Technician job card');
    expect(html).toContain('Grace Okafor');
    expect(html).toContain('88,000 km');
    expect(html).toContain('Oil change');
    expect(html).toContain('Check the rear brakes too.');
    const lower = html.toLowerCase();
    ['₱', 'price', 'cost', 'tax', 'total', '500', '250', '125.5', 'amount'].forEach((word) => {
      expect(lower).not.toContain(word);
    });
  });

  it('escapes text typed on the work order', () => {
    const unsafe: Job = {
      ...job,
      items: [{ ...job.items[0], description: 'Tube <script>alert(1)</script>' }],
      notes: 'Call <b>first</b>',
    };
    const html = jobCardHtml(jobCardData(unsafe, shop));
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<b>first</b>');
    expect(html).toContain('&lt;b&gt;first&lt;/b&gt;');
  });
});
