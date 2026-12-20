import { describe, expect, it } from 'vitest';
import { jobProfit, monthLabel, profitByMonth } from './profit';
import type { Job } from '../types';

function job(id: string, createdAt: string, status: Job['status'], items: Job['items']): Job {
  return {
    id,
    number: 1,
    customerId: 'c1',
    vehicleId: 'v1',
    status,
    technician: '',
    promisedAt: createdAt.slice(0, 10),
    mileageIn: 0,
    notes: '',
    createdAt,
    items,
  };
}

describe('jobProfit', () => {
  it('takes part cost off labor and parts sales, and leaves tax out', () => {
    const result = jobProfit({
      items: [
        { id: 'l1', kind: 'labor', description: 'Labor', qty: 1, unitPrice: 100 },
        { id: 'p1', kind: 'part', description: 'Filter', qty: 2, unitPrice: 20, unitCost: 12 },
      ],
    });

    expect(result.labor).toBe(100);
    expect(result.partsRevenue).toBe(40);
    expect(result.partsCost).toBe(24);
    expect(result.revenue).toBe(140);
    expect(result.profit).toBe(116);
    expect(result.margin).toBe(82.9);
    expect(result.missingCost).toBe(false);
  });

  it('marks profit incomplete when a part line has no cost', () => {
    const result = jobProfit({
      items: [
        { id: 'l1', kind: 'labor', description: 'Labor', qty: 1, unitPrice: 100 },
        { id: 'p1', kind: 'part', description: 'Filter', qty: 2, unitPrice: 20 },
      ],
    });

    expect(result.missingCost).toBe(true);
    expect(result.missingCostLines).toBe(1);
    expect(result.partsCost).toBe(0);
  });

  it('treats a recorded zero cost as known, not missing', () => {
    const result = jobProfit({
      items: [{ id: 'p1', kind: 'part', description: 'Supplied part', qty: 1, unitPrice: 50, unitCost: 0 }],
    });

    expect(result.missingCost).toBe(false);
    expect(result.partsCost).toBe(0);
    expect(result.profit).toBe(50);
  });

  it('counts a job with only labor as complete', () => {
    const result = jobProfit({
      items: [{ id: 'l1', kind: 'labor', description: 'Alignment', qty: 1, unitPrice: 129 }],
    });

    expect(result.missingCost).toBe(false);
    expect(result.profit).toBe(129);
    expect(result.margin).toBe(100);
  });
});

describe('profitByMonth', () => {
  it('groups billed work orders by opening month, newest first, and skips estimates', () => {
    const jobs = [
      job('j1', '2026-11-04T09:00:00.000Z', 'completed', [
        { id: 'l1', kind: 'labor', description: 'Labor', qty: 1, unitPrice: 100 },
        { id: 'p1', kind: 'part', description: 'Pad', qty: 1, unitPrice: 80, unitCost: 50 },
      ]),
      job('j2', '2026-11-20T09:00:00.000Z', 'ready', [
        { id: 'l2', kind: 'labor', description: 'Labor', qty: 1, unitPrice: 50 },
      ]),
      job('j3', '2026-12-02T09:00:00.000Z', 'in-progress', [
        { id: 'p2', kind: 'part', description: 'Filter', qty: 2, unitPrice: 20 },
      ]),
      job('j4', '2026-12-02T09:00:00.000Z', 'estimate', [
        { id: 'l3', kind: 'labor', description: 'Big job', qty: 1, unitPrice: 9999 },
      ]),
    ];

    const rows = profitByMonth(jobs);

    expect(rows.map((row) => row.month)).toEqual(['2026-12', '2026-11']);
    expect(rows[1]).toMatchObject({
      label: 'November 2026',
      jobCount: 2,
      revenue: 230,
      partsCost: 50,
      profit: 180,
      missingCostJobs: 0,
    });
    expect(rows[0]).toMatchObject({
      jobCount: 1,
      revenue: 40,
      partsCost: 0,
      missingCostJobs: 1,
    });
  });

  it('always shows the given month, with zeros when it has no work orders', () => {
    const rows = profitByMonth(
      [job('j1', '2026-11-04T09:00:00.000Z', 'completed', [])],
      '2026-12',
    );

    expect(rows.map((row) => row.month)).toEqual(['2026-12', '2026-11']);
    expect(rows[0]).toMatchObject({
      label: 'December 2026',
      jobCount: 0,
      revenue: 0,
      profit: 0,
      shopCost: 0,
      netProfit: 0,
      netMargin: 0,
      shopCostsEntered: false,
    });
  });

  it('reads a month key as a month name', () => {
    expect(monthLabel('2026-12')).toBe('December 2026');
    expect(monthLabel('not-a-month')).toBe('not-a-month');
  });

  it('subtracts shop costs from profit to show net profit', () => {
    const jobs = [
      job('j1', '2026-11-04T09:00:00.000Z', 'completed', [
        { id: 'l1', kind: 'labor', description: 'Labor', qty: 1, unitPrice: 100 },
        { id: 'p1', kind: 'part', description: 'Pad', qty: 1, unitPrice: 80, unitCost: 50 },
      ]),
      job('j2', '2026-11-20T09:00:00.000Z', 'ready', [
        { id: 'l2', kind: 'labor', description: 'Labor', qty: 1, unitPrice: 50 },
      ]),
    ];

    const [row] = profitByMonth(jobs, undefined, [
      { month: '2026-11', rent: 60, wages: 100, utilities: 20, supplies: 10 },
    ]);

    expect(row).toMatchObject({
      revenue: 230,
      profit: 180,
      shopCost: 190,
      netProfit: -10,
      netMargin: -4.3,
      shopCostsEntered: true,
    });
  });

  it('shows a month with shop costs but no work orders, and marks missing shop costs', () => {
    const rows = profitByMonth(
      [
        job('j1', '2026-11-04T09:00:00.000Z', 'completed', [
          { id: 'l1', kind: 'labor', description: 'Labor', qty: 1, unitPrice: 100 },
        ]),
      ],
      undefined,
      [{ month: '2026-10', rent: 50, wages: 0, utilities: 10, supplies: 0 }],
    );

    expect(rows.map((row) => row.month)).toEqual(['2026-11', '2026-10']);
    expect(rows[0]).toMatchObject({ shopCostsEntered: false, shopCost: 0, netProfit: 100 });
    expect(rows[1]).toMatchObject({
      label: 'October 2026',
      jobCount: 0,
      revenue: 0,
      shopCost: 60,
      netProfit: -60,
      shopCostsEntered: true,
    });
  });

  it('counts one shop cost record per month and ignores a bad month', () => {
    const rows = profitByMonth([], undefined, [
      { month: '2026-10', rent: 50, wages: 0, utilities: 10, supplies: 0 },
      { month: '2026-10', rent: 999, wages: 999, utilities: 999, supplies: 999 },
      { month: 'bad', rent: 10, wages: 0, utilities: 0, supplies: 0 },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0].shopCost).toBe(60);
  });
});
