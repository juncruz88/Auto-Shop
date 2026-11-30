import { describe, expect, it } from 'vitest';
import { reducer } from './store';
import type { AppState, CreditMove, Job, Payment } from './types';
import { jobPaymentTotals } from './lib/payments';

const job = (id: string, number: number, price: number): Job => ({
  id,
  number,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'in-progress',
  technician: '',
  promisedAt: '2026-01-01',
  mileageIn: 0,
  notes: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  items: [{ id: `line-${id}`, kind: 'labor', description: 'Work', qty: 1, unitPrice: price }],
});

const payment = (id: string, jobId: string, amount: number, date = '2026-01-02'): Payment => ({
  id,
  jobId,
  amount,
  method: 'cash',
  reference: '',
  date,
  createdAt: `${date}T00:00:00.000Z`,
});

const move = (
  id: string,
  fromJobId: string,
  amount: number,
  extra: Partial<CreditMove> = {},
): CreditMove => ({
  id,
  fromJobId,
  amount,
  kind: 'transfer',
  reference: '',
  date: '2026-01-03',
  createdAt: '2026-01-03T00:00:00.000Z',
  ...extra,
});

function shopState(payments: Payment[], creditMoves: CreditMove[]): AppState {
  return {
    customers: [],
    vehicles: [],
    items: [],
    jobs: [job('a', 1044, 100), job('b', 1041, 80)],
    payments,
    creditMoves,
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1045,
    taxRate: 0,
  };
}

describe('payment/delete', () => {
  it('keeps the receipt that funded credit applied to another job', () => {
    const payments = [payment('p1', 'a', 120)];
    const state = shopState(payments, [move('m1', 'a', 20, { toJobId: 'b' })]);

    const next = reducer(state, { type: 'payment/delete', id: 'p1' });

    expect(next).toBe(state);
    expect(next.payments).toHaveLength(1);
    expect(jobPaymentTotals(next.jobs[0], next.payments, 0, next.creditMoves)).toMatchObject({
      total: 100,
      paid: 100,
      balance: 0,
      credit: 0,
      status: 'paid',
    });
  });

  it('keeps the receipt that funded a refund', () => {
    const payments = [payment('p1', 'a', 120)];
    const state = shopState(payments, [move('m1', 'a', 20, { kind: 'refund', method: 'cash' })]);

    const next = reducer(state, { type: 'payment/delete', id: 'p1' });

    expect(next).toBe(state);
    expect(jobPaymentTotals(next.jobs[0], next.payments, 0, next.creditMoves).balance).toBe(0);
  });

  it('allows the delete once the credit move is undone', () => {
    const payments = [payment('p1', 'a', 120)];
    const state = shopState(payments, [move('m1', 'a', 20, { toJobId: 'b' })]);

    const undone = reducer(state, { type: 'credit/delete', id: 'm1' });
    const next = reducer(undone, { type: 'payment/delete', id: 'p1' });

    expect(next.payments).toHaveLength(0);
    expect(jobPaymentTotals(next.jobs[0], next.payments, 0, next.creditMoves)).toMatchObject({
      paid: 0,
      balance: 100,
      status: 'unpaid',
    });
  });

  it('deletes a receipt when another one still covers the moved credit', () => {
    const payments = [payment('p1', 'a', 120), payment('p2', 'a', 50, '2026-01-04')];
    const state = shopState(payments, [move('m1', 'a', 20, { toJobId: 'b' })]);

    const next = reducer(state, { type: 'payment/delete', id: 'p1' });

    expect(next.payments.map((entry) => entry.id)).toEqual(['p2']);
    expect(jobPaymentTotals(next.jobs[0], next.payments, 0, next.creditMoves)).toMatchObject({
      total: 100,
      paid: 30,
      balance: 70,
      status: 'partial',
    });
  });
});
