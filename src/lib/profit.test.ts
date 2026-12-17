import { describe, expect, it } from 'vitest';
import type { Job, LineItem, Payment } from '../types';
import { itemMargin, jobProfit, periodProfit } from './profit';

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

describe('itemMargin', () => {
  it('gives the money and the percent a part makes over its cost', () => {
    expect(itemMargin(250, 80)).toEqual({ cost: 80, amount: 170, percent: 68 });
  });

  it('returns no margin when the item has no cost', () => {
    expect(itemMargin(250)).toBeNull();
    expect(itemMargin(250, Number.NaN)).toBeNull();
    expect(itemMargin(250, -1)).toBeNull();
  });

  it('shows a loss below cost', () => {
    expect(itemMargin(40, 50)).toEqual({ cost: 50, amount: -10, percent: -25 });
  });

  it('has no percent when the price is zero', () => {
    expect(itemMargin(0, 0)).toEqual({ cost: 0, amount: 0, percent: null });
  });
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
    expect(profit.costMissing).toBe(0);
  });

  it('takes the senior or PWD discount off the billed amount', () => {
    const profit = jobProfit({
      items: [line({ unitPrice: 1000, cost: 250 })],
      discountRate: 0.2,
    });
    expect(profit.billed).toBe(800);
    expect(profit.cost).toBe(250);
    expect(profit.profit).toBe(550);
  });

  it('leaves tax out of the billed amount', () => {
    const withTax = job({ taxRate: 0.12, items: [line({ unitPrice: 1000, cost: 250 })] });
    expect(jobProfit(withTax).billed).toBe(1000);
    expect(jobProfit(withTax).profit).toBe(750);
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
    const week = periodProfit(jobs, [], '2026-12-08', '2026-12-14');
    expect(week.jobCount).toBe(2);
    expect(week.billed).toBe(150);
    expect(week.cost).toBe(40);
    expect(week.profit).toBe(110);
    expect(week.costMissing).toBe(1);
    expect(week.undated).toBe(0);
  });

  it('dates an older completed work order by the day it last took money', () => {
    const older = job({
      id: 'old',
      createdAt: '2026-11-30T09:00:00.000Z',
      items: [line({ cost: 20 })],
    });
    const payments = [payment('old', '2026-12-01'), payment('old', '2026-12-09')];
    const week = periodProfit([older], payments, '2026-12-08', '2026-12-14');
    expect(week.jobCount).toBe(1);
    expect(week.profit).toBe(80);
    expect(week.undated).toBe(1);
    expect(periodProfit([older], payments, '2026-11-24', '2026-11-30').jobCount).toBe(0);
  });

  it('falls back to the day it opened when the job took no money', () => {
    const older = job({
      id: 'old',
      createdAt: '2026-11-30T09:00:00.000Z',
      items: [line({ cost: 25 })],
    });
    expect(periodProfit([older], [], '2026-11-24', '2026-11-30').profit).toBe(75);
    expect(periodProfit([older], [], '2026-12-01', '2026-12-07').jobCount).toBe(0);
  });
});
