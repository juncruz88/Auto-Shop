import { describe, expect, it } from 'vitest';
import type { Customer, Job, LineItem } from '../types';
import {
  birFilings,
  birQuarter,
  birSalesJournalCsv,
  birSalesJournalFilename,
  birSalesJournalRows,
} from './bir';

const line = (overrides: Partial<LineItem> = {}): LineItem => ({
  id: 'line-1',
  kind: 'labor',
  description: 'Brake job',
  qty: 1,
  unitPrice: 1000,
  ...overrides,
});

const job = (overrides: Partial<Job> = {}): Job => ({
  id: 'job-1',
  number: 1042,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'completed',
  technician: '',
  promisedAt: '2026-12-08',
  mileageIn: 0,
  notes: '',
  createdAt: '2026-12-08T09:00:00.000Z',
  completedAt: '2026-12-08T10:00:00.000Z',
  items: [line()],
  ...overrides,
});

const customer = (id: string, name: string, address = '', tin?: string): Customer => ({
  id,
  name,
  phone: '',
  email: '',
  address,
  ...(tin ? { tin } : {}),
  notes: '',
  createdAt: '',
});

describe('birQuarter', () => {
  it('finds the quarter and its first and last day', () => {
    expect(birQuarter('2026-12')).toEqual({
      year: 2026,
      quarter: 4,
      from: '2026-10-01',
      to: '2026-12-31',
      label: 'Q4 2026',
    });
    expect(birQuarter('2026-02')).toMatchObject({
      quarter: 1,
      from: '2026-01-01',
      to: '2026-03-31',
      label: 'Q1 2026',
    });
  });
});

describe('BIR due dates and forms', () => {
  it('moves a business tax deadline off a weekend', () => {
    expect(birFilings(birQuarter('2026-12'), 'vat')[0].due).toBe('Due Mon, Jan 25, 2027');
    expect(birFilings(birQuarter('2026-02'), 'vat')[0].due).toBe('Due Mon, Apr 27, 2026');
  });

  it('lists the forms for a VAT-registered shop', () => {
    const forms = birFilings(birQuarter('2026-12'), 'vat');

    expect(forms.map((item) => item.form)).toEqual([
      '2550Q',
      'Annual ITR',
      '0619-E / 1601-EQ / 1601-C',
    ]);
    expect(forms[0].due).toBe('Due Mon, Jan 25, 2027');
    expect(forms[1].due).toBe('Due Thu, Apr 15, 2027');
  });

  it('uses 2551Q for percentage tax and leaves it out for the 8% option', () => {
    const percentage = birFilings(birQuarter('2026-12'), 'percentage');
    expect(percentage.map((item) => item.form)).toContain('2551Q');
    expect(percentage.map((item) => item.form)).not.toContain('2550Q');

    const income8 = birFilings(birQuarter('2026-02'), 'income8');
    expect(income8.map((item) => item.form)).toEqual([
      '1701Q',
      '0619-E / 1601-EQ / 1601-C',
    ]);
    expect(income8[0].title).toContain('8% option');
  });
});

describe('birSalesJournalRows', () => {
  it('lists completed work orders with the BIR sales journal columns', () => {
    const jobs = [
      job({
        id: 'job-b',
        number: 1044,
        customerId: 'cust-2',
        completedAt: '2026-12-08T10:00:00.000Z',
        taxRate: 0.12,
        discountKind: 'senior',
        discountRate: 0.2,
        items: [
          line({ description: 'Brake job', unitPrice: 1000 }),
          line({ id: 'line-2', kind: 'part', description: 'Oil filter', qty: 2, unitPrice: 100 }),
        ],
      }),
      job({
        id: 'job-a',
        number: 1043,
        customerId: 'cust-1',
        completedAt: '2026-12-01T10:00:00.000Z',
        taxRate: 0.12,
        taxExempt: true,
        items: [line({ kind: 'part', description: 'Cabin filter', unitPrice: 500 })],
      }),
      job({
        id: 'job-c',
        number: 1045,
        status: 'in-progress',
        items: [line({ unitPrice: 900 })],
      }),
    ];
    const customers = [
      customer('cust-1', 'Ben Reyes', '12 Main St'),
      customer('cust-2', 'Ana Cruz', '44 Willow Rd', '123-456-789-00000'),
    ];

    const rows = birSalesJournalRows(
      jobs,
      customers,
      [],
      0.12,
      '2026-10-01',
      '2026-12-31',
      'vat',
    );

    expect(rows).toEqual([
      {
        date: '2026-12-01',
        customerTin: '',
        customerName: 'Ben Reyes',
        address: '12 Main St',
        description: 'Cabin filter',
        reference: '1043',
        amount: 500,
        discount: 0,
        vat: 0,
        netSales: 500,
      },
      {
        date: '2026-12-08',
        customerTin: '123-456-789-00000',
        customerName: 'Ana Cruz',
        address: '44 Willow Rd',
        description: 'Brake job; Oil filter x2',
        reference: '1044',
        amount: 1200,
        discount: 240,
        vat: 115.2,
        netSales: 960,
      },
    ]);
  });

  it('reports no output VAT for a non-VAT shop', () => {
    const rows = birSalesJournalRows(
      [job({ completedAt: '2026-12-08T10:00:00.000Z', taxRate: 0.12 })],
      [customer('cust-1', 'Ana Cruz')],
      [],
      0.12,
      '2026-10-01',
      '2026-12-31',
      'percentage',
    );

    expect(rows[0]).toMatchObject({ amount: 1000, vat: 0, netSales: 1000 });
  });
});

describe('birSalesJournalCsv', () => {
  it('writes the BIR header, quoted text and plain amounts', () => {
    const csv = birSalesJournalCsv([
      {
        date: '2026-12-08',
        customerTin: '123-456-789-00000',
        customerName: 'Ana "AC" Cruz, Jr.',
        address: '12 Main St',
        description: 'Brake job; Oil filter x2',
        reference: '1044',
        amount: 1200,
        discount: 240,
        vat: 115.2,
        netSales: 960,
      },
    ]);

    expect(csv).toBe(
      [
        "Date,Customer's TIN,Customer's Name,Address,Description,Reference/Document No.,Amount,Discount,VAT Amount (Output Tax),Net Sales",
        '2026-12-08,123-456-789-00000,"Ana ""AC"" Cruz, Jr.",12 Main St,Brake job; Oil filter x2,1044,1200.00,240.00,115.20,960.00',
      ].join('\n'),
    );
  });
});

describe('birSalesJournalFilename', () => {
  it('uses the shop name and quarter', () => {
    expect(
      birSalesJournalFilename('Ridgeline Auto Service', birQuarter('2026-12')),
    ).toBe('ridgeline-auto-service-bir-sales-journal-2026-Q4.csv');
    expect(birSalesJournalFilename('  ', birQuarter('2026-12'))).toBe(
      'shop-bir-sales-journal-2026-Q4.csv',
    );
  });
});
