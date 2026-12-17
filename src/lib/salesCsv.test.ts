// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Customer, Job, LineItem, Payment } from '../types';
import { saveCsvFile, salesCsv, salesCsvFilename, salesRows } from './salesCsv';

const line = (overrides: Partial<LineItem> = {}): LineItem => ({
  id: 'line-1',
  kind: 'part',
  description: 'Oil filter',
  qty: 1,
  unitPrice: 100,
  ...overrides,
});

const job = (overrides: Partial<Job> = {}): Job => ({
  id: 'job-1',
  number: 1042,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'completed',
  technician: '',
  promisedAt: '2026-12-12',
  mileageIn: 0,
  notes: '',
  createdAt: '2026-12-12T09:00:00.000Z',
  items: [line()],
  ...overrides,
});

const customer = (id: string, name: string): Customer => ({
  id,
  name,
  phone: '',
  email: '',
  address: '',
  notes: '',
  createdAt: '',
});

describe('salesRows', () => {
  it('lists each completed work order in the month by day, with its amounts', () => {
    const jobs = [
      job({
        id: 'a',
        number: 1044,
        customerId: 'cust-1',
        completedAt: '2026-12-08T10:00:00.000Z',
        taxRate: 0.12,
        discountRate: 0.2,
        items: [line({ kind: 'labor', unitPrice: 1000 })],
      }),
      job({
        id: 'b',
        number: 1043,
        customerId: 'cust-2',
        completedAt: '2026-12-01T10:00:00.000Z',
        taxRate: 0.12,
        taxExempt: true,
        items: [line({ unitPrice: 500 })],
      }),
      job({
        id: 'c',
        status: 'in-progress',
        completedAt: '2026-12-09T10:00:00.000Z',
        items: [line({ unitPrice: 900 })],
      }),
      job({
        id: 'd',
        completedAt: '2026-11-30T10:00:00.000Z',
        items: [line({ unitPrice: 900 })],
      }),
    ];
    const customers = [customer('cust-1', 'Ana Cruz'), customer('cust-2', 'Ben Reyes')];

    const rows = salesRows(jobs, customers, [], 0.0825, '2026-12-01', '2026-12-31');

    expect(rows).toEqual([
      {
        number: 1043,
        date: '2026-12-01',
        customer: 'Ben Reyes',
        sales: 500,
        discount: 0,
        tax: 0,
        total: 500,
      },
      {
        number: 1044,
        date: '2026-12-08',
        customer: 'Ana Cruz',
        sales: 800,
        discount: 200,
        tax: 96,
        total: 896,
      },
    ]);
  });

  it('dates an older completed work order by the last day it took money', () => {
    const older = job({
      id: 'old',
      number: 1040,
      createdAt: '2026-11-30T09:00:00.000Z',
      taxRate: 0.1,
      items: [line({ unitPrice: 200 })],
    });
    const payments: Payment[] = [
      {
        id: 'pay-1',
        jobId: 'old',
        amount: 200,
        method: 'cash',
        reference: '',
        date: '2026-12-02',
        createdAt: '2026-12-02T10:00:00.000Z',
      },
    ];

    const rows = salesRows([older], [], payments, 0.1, '2026-12-01', '2026-12-31');

    expect(rows).toEqual([
      {
        number: 1040,
        date: '2026-12-02',
        customer: 'Customer',
        sales: 200,
        discount: 0,
        tax: 20,
        total: 220,
      },
    ]);
  });
});

describe('salesCsv', () => {
  it('writes the header, plain amounts and quoted customer names', () => {
    const csv = salesCsv([
      {
        number: 1042,
        date: '2026-12-08',
        customer: 'Ana "AC" Cruz, Jr.',
        sales: 800,
        discount: 200,
        tax: 96,
        total: 896,
      },
    ]);

    expect(csv).toBe(
      [
        'Work order,Date,Customer,Sales before tax,Discount,Tax,Total',
        '1042,2026-12-08,"Ana ""AC"" Cruz, Jr.",800.00,200.00,96.00,896.00',
      ].join('\n'),
    );
  });
});

describe('salesCsvFilename', () => {
  it('uses the shop name and month', () => {
    expect(salesCsvFilename('Ridgeline Auto Service', '2026-12')).toBe(
      'ridgeline-auto-service-sales-2026-12.csv',
    );
    expect(salesCsvFilename('  ', '2026-12')).toBe('shop-sales-2026-12.csv');
  });
});

describe('saveCsvFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete window.AndroidDownloads;
    delete (URL as { createObjectURL?: unknown }).createObjectURL;
    delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
  });

  it('downloads the CSV with its file name', () => {
    const create = vi.fn((_blob: Blob) => 'blob:sales');
    Object.defineProperty(URL, 'createObjectURL', { value: create, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    let filename = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });

    expect(saveCsvFile('shop-sales-2026-12.csv', 'a,b')).toBe('download');
    expect(filename).toBe('shop-sales-2026-12.csv');
    expect(create.mock.calls[0][0].type).toContain('text/csv');
  });

  it('reports the Android file picker when its bridge is present', () => {
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn((_blob: Blob) => 'blob:sales'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    window.AndroidDownloads = { save: vi.fn() };

    expect(saveCsvFile('shop-sales-2026-12.csv', 'a,b')).toBe('android');
  });
});
