import { describe, expect, it } from 'vitest';
import type { Job, LineItem, Payment } from '../types';
import { periodSalesTax } from './salesTax';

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

const payment = (jobId: string, date: string, amount = 100): Payment => ({
  id: `pay-${jobId}-${date}`,
  jobId,
  amount,
  method: 'cash',
  reference: '',
  date,
  createdAt: `${date}T10:00:00.000Z`,
});

describe('periodSalesTax', () => {
  it('adds up only the work orders completed inside the month', () => {
    const jobs = [
      job({
        id: 'a',
        completedAt: '2026-12-08T10:00:00.000Z',
        taxRate: 0.12,
        items: [line({ kind: 'labor', unitPrice: 1000 })],
      }),
      job({
        id: 'b',
        completedAt: '2026-12-01T10:00:00.000Z',
        taxRate: 0.12,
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
    const month = periodSalesTax(jobs, [], 0.0825, '2026-12-01', '2026-12-31');
    expect(month.jobCount).toBe(2);
    expect(month.sales).toBe(1500);
    expect(month.tax).toBe(180);
    expect(month.total).toBe(1680);
    expect(month.undated).toBe(0);
  });

  it('takes the discount off sales before tax and uses the shop rate when none is saved', () => {
    const jobs = [
      job({
        id: 'a',
        completedAt: '2026-12-08T10:00:00.000Z',
        discountRate: 0.2,
        items: [line({ unitPrice: 1000 })],
      }),
    ];
    const month = periodSalesTax(jobs, [], 0.1, '2026-12-01', '2026-12-31');
    expect(month.grossSales).toBe(1000);
    expect(month.discounts).toBe(200);
    expect(month.sales).toBe(800);
    expect(month.tax).toBe(80);
    expect(month.total).toBe(880);
  });

  it('adds no tax on a tax-exempt work order and names its sales', () => {
    const jobs = [
      job({
        id: 'a',
        completedAt: '2026-12-08T10:00:00.000Z',
        taxExempt: true,
        taxRate: 0.12,
        items: [line({ unitPrice: 500 })],
      }),
      job({
        id: 'b',
        completedAt: '2026-12-09T10:00:00.000Z',
        taxRate: 0.12,
        items: [line({ unitPrice: 100 })],
      }),
    ];
    const month = periodSalesTax(jobs, [], 0.12, '2026-12-01', '2026-12-31');
    expect(month.sales).toBe(600);
    expect(month.tax).toBe(12);
    expect(month.total).toBe(612);
    expect(month.exemptSales).toBe(500);
  });

  it('dates an older completed work order by the day it last took money', () => {
    const older = job({
      id: 'old',
      createdAt: '2026-11-30T09:00:00.000Z',
      taxRate: 0.1,
      items: [line({ unitPrice: 200 })],
    });
    const payments = [payment('old', '2026-12-01'), payment('old', '2026-12-09')];
    const month = periodSalesTax([older], payments, 0.1, '2026-12-01', '2026-12-31');
    expect(month.jobCount).toBe(1);
    expect(month.tax).toBe(20);
    expect(month.undated).toBe(1);
    expect(periodSalesTax([older], payments, 0.1, '2026-11-01', '2026-11-30').jobCount).toBe(0);
  });
});
