import { describe, expect, it } from 'vitest';
import type { AppState, DayClose } from '../types';
import {
  WALK_IN_NAME,
  addQuickSale,
  parseQuickSaleAmount,
  quickSaleTotals,
} from './quickSale';

const state = (): AppState => ({
  customers: [],
  vehicles: [],
  items: [],
  jobs: [],
  payments: [],
  creditMoves: [],
  dayCloses: [],
  appointments: [],
  settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
  nextJobNumber: 1045,
  taxRate: 0.1,
});

const now = new Date(2026, 11, 17, 10, 30, 0);

const close = (date: string): DayClose => ({
  id: `close-${date}`,
  date,
  countedCash: 0,
  expectedCash: 0,
  expectedGcash: 0,
  expectedMaya: 0,
  expectedBank: 0,
  expectedTotal: 0,
  variance: 0,
  note: '',
  closedAt: `${date}T20:00:00.000Z`,
});

describe('quick sale amounts', () => {
  it('reads a positive money amount and refuses blank or zero input', () => {
    expect(parseQuickSaleAmount('120')).toBe(120);
    expect(parseQuickSaleAmount(' 49.995 ')).toBe(50);
    expect(parseQuickSaleAmount('')).toBeNull();
    expect(parseQuickSaleAmount('0')).toBeNull();
    expect(parseQuickSaleAmount('-5')).toBeNull();
    expect(parseQuickSaleAmount('abc')).toBeNull();
  });

  it('adds the shop tax rate unless the sale is tax exempt', () => {
    expect(quickSaleTotals(100, false, 0.1)).toMatchObject({
      subtotal: 100,
      tax: 10,
      total: 110,
      taxExempt: false,
      taxRate: 0.1,
    });
    expect(quickSaleTotals(100, true, 0.1)).toMatchObject({
      subtotal: 100,
      tax: 0,
      total: 100,
      taxExempt: true,
      taxRate: 0,
    });
  });
});

describe('addQuickSale', () => {
  it('creates a completed paid work order under Walk-in', () => {
    const result = addQuickSale(
      state(),
      { service: '  Tire patch  ', amount: 120, method: 'cash', reference: '  ' },
      now,
    );

    expect(result).not.toBeNull();
    expect(result!.customer.name).toBe(WALK_IN_NAME);
    expect(result!.vehicle).toMatchObject({
      customerId: result!.customer.id,
      model: 'Walk-in vehicle',
    });
    expect(result!.job).toMatchObject({
      number: 1045,
      customerId: result!.customer.id,
      vehicleId: result!.vehicle.id,
      status: 'completed',
      completedAt: now.toISOString(),
      promisedAt: '2026-12-17',
      taxRate: 0.1,
    });
    expect(result!.job.items).toEqual([
      expect.objectContaining({
        kind: 'labor',
        description: 'Tire patch',
        qty: 1,
        unitPrice: 120,
      }),
    ]);
    expect(result!.payment).toMatchObject({
      jobId: result!.job.id,
      amount: 132,
      method: 'cash',
      reference: '',
      date: '2026-12-17',
    });
    expect(result!.state.customers).toHaveLength(1);
    expect(result!.state.vehicles).toHaveLength(1);
    expect(result!.state.jobs).toHaveLength(1);
    expect(result!.state.payments).toHaveLength(1);
    expect(result!.state.nextJobNumber).toBe(1046);
  });

  it('reuses the same Walk-in customer and vehicle for the next sale', () => {
    const first = addQuickSale(
      state(),
      { service: 'Tire patch', amount: 120, method: 'cash' },
      now,
    )!;
    const second = addQuickSale(
      first.state,
      { service: 'Oil change', amount: 50, method: 'gcash', reference: ' GC-1 ' },
      now,
    )!;

    expect(second.customer.id).toBe(first.customer.id);
    expect(second.vehicle.id).toBe(first.vehicle.id);
    expect(second.state.customers).toHaveLength(1);
    expect(second.state.vehicles).toHaveLength(1);
    expect(second.state.jobs.map((job) => job.number)).toEqual([1046, 1045]);
    expect(second.payment).toMatchObject({
      amount: 55,
      method: 'gcash',
      reference: 'GC-1',
    });
  });

  it('adds a vehicle when the Walk-in customer has none yet', () => {
    const existing = state();
    existing.customers = [
      {
        id: 'cust-walkin',
        name: 'Walk-in',
        phone: '',
        email: '',
        address: '',
        notes: '',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const result = addQuickSale(
      existing,
      { service: 'Tire patch', amount: 120, method: 'cash' },
      now,
    )!;

    expect(result.customer.id).toBe('cust-walkin');
    expect(result.vehicle.customerId).toBe('cust-walkin');
    expect(result.state.customers).toHaveLength(1);
    expect(result.state.vehicles).toHaveLength(1);
  });

  it('saves a tax-exempt sale for its full amount', () => {
    const result = addQuickSale(
      state(),
      { service: 'Tire patch', amount: 100, method: 'maya', taxExempt: true },
      now,
    )!;

    expect(result.job.taxExempt).toBe(true);
    expect(result.payment.amount).toBe(100);
    expect(result.totals).toMatchObject({ subtotal: 100, tax: 0, total: 100 });
  });

  it('refuses a blank service, a zero amount or a closed day', () => {
    expect(
      addQuickSale(state(), { service: '   ', amount: 100, method: 'cash' }, now),
    ).toBeNull();
    expect(
      addQuickSale(state(), { service: 'Tire patch', amount: 0, method: 'cash' }, now),
    ).toBeNull();
    expect(
      addQuickSale(state(), { service: 'Tire patch', amount: -10, method: 'cash' }, now),
    ).toBeNull();

    const closed = { ...state(), dayCloses: [close('2026-12-17')] };
    expect(
      addQuickSale(closed, { service: 'Tire patch', amount: 100, method: 'cash' }, now),
    ).toBeNull();
  });
});
