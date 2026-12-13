import { describe, expect, it } from 'vitest';
import type { Job, LineItem } from '../types';
import { jobProfit, periodProfit } from './profit';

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

describe('jobProfit', () => {
  it('counts a line with no cost and keeps the whole billed amount as profit', () => {
    const profit = jobProfit({ items: [line(), line({ id: 'line-2' })] });
    expect(profit.billed).toBe(200);
    expect(profit.cost).toBe(0);
    expect(profit.profit).toBe(200);
    expect(profit.costMissing).toBe(2);
  });

  it('subtracts the unit cost of each line', () => {
    const profit = jobProfit({
      items: [line({ qty: 2, unitPrice: 500, cost: 10 }), line({ id: 'line-2', cost: 40 })],
    });
    expect(profit.billed).toBe(1100);
    expect(profit.cost).toBe(60);
    expect(profit.profit).toBe(1040);
    expect(profit.margin).toBeCloseTo(1040 / 1100);
    expect(profit.costMissing).toBe(0);
  });

  it('leaves tax out of the billed amount', () => {
    const withTax = job({ taxRate: 0.12, items: [line({ unitPrice: 1000, cost: 250 })] });
    const profit = jobProfit(withTax);
    expect(profit.billed).toBe(1000);
    expect(profit.profit).toBe(750);
  });
});

describe('periodProfit', () => {
  it('adds up only the work orders completed inside the range', () => {
    const jobs = [
      job({ id: 'a', completedAt: '2026-12-08T10:00:00.000Z', items: [line({ cost: 40 })] }),
      job({ id: 'b', completedAt: '2026-12-01T10:00:00.000Z', items: [line({ cost: 40 })] }),
      job({ id: 'c', status: 'in-progress', items: [line({ cost: 40 })] }),
      job({ id: 'd', completedAt: '2026-12-10T10:00:00.000Z', items: [line({ unitPrice: 50 })] }),
    ];
    const week = periodProfit(jobs, '2026-12-08', '2026-12-14');
    expect(week.jobCount).toBe(2);
    expect(week.billed).toBe(150);
    expect(week.cost).toBe(40);
    expect(week.profit).toBe(110);
    expect(week.costMissing).toBe(1);
  });

  it('falls back to the day the work order opened', () => {
    const jobs = [job({ createdAt: '2026-11-30T09:00:00.000Z', items: [line({ cost: 25 })] })];
    expect(periodProfit(jobs, '2026-11-24', '2026-11-30').profit).toBe(75);
    expect(periodProfit(jobs, '2026-12-01', '2026-12-07').jobCount).toBe(0);
  });
});
