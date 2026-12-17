import { describe, expect, it } from 'vitest';
import { reducer } from './store';
import type {
  AppState,
  CatalogItem,
  CreditMove,
  DayClose,
  Expense,
  Job,
  JobPhoto,
  Payment,
  Reminder,
} from './types';
import { jobHeldMoney, jobPaymentTotals } from './lib/payments';
import { dayCloseOn, isDayClosed } from './lib/cashUp';
import { formatMoney, today } from './lib/format';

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

const close = (date: string, countedCash = 100, expectedCash = 100): DayClose => ({
  id: `close-${date}`,
  date,
  countedCash,
  expectedCash,
  expectedGcash: 0,
  expectedMaya: 0,
  expectedBank: 0,
  expectedTotal: expectedCash,
  variance: countedCash - expectedCash,
  note: '',
  closedAt: `${date}T20:00:00.000Z`,
});

function shopState(
  payments: Payment[],
  creditMoves: CreditMove[],
  dayCloses: DayClose[] = [],
): AppState {
  return {
    customers: [],
    vehicles: [],
    items: [],
    jobs: [job('a', 1044, 100), job('b', 1041, 80)],
    payments,
    creditMoves,
    dayCloses,
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1045,
    taxRate: 0,
  };
}

describe('money log', () => {
  it('records a receipt with its day, work order and amount', () => {
    const state = shopState([], []);

    const next = reducer(state, { type: 'payment/add', payment: payment('p1', 'a', 100) });

    expect(next.moneyLog?.[0]).toMatchObject({
      kind: 'receipt',
      date: '2026-01-02',
      amount: 100,
      jobNumber: 1044,
      detail: 'Cash receipt',
    });
  });

  it('keeps the log newest first', () => {
    const first = reducer(shopState([], []), {
      type: 'payment/add',
      payment: payment('p1', 'a', 100),
    });
    const next = reducer(first, { type: 'payment/delete', id: 'p1' });

    expect(next.moneyLog?.map((entry) => entry.kind)).toEqual([
      'receipt-deleted',
      'receipt',
    ]);
  });

  it('records an undone refund', () => {
    const withRefund = shopState(
      [payment('p1', 'a', 150)],
      [move('m1', 'a', 20, { kind: 'refund', method: 'cash' })],
    );

    const next = reducer(withRefund, { type: 'credit/delete', id: 'm1' });

    expect(next.moneyLog?.[0]).toMatchObject({
      kind: 'move-undone',
      amount: 20,
      detail: 'Refund undone',
    });
  });
});

describe('restore and reset log', () => {
  it('writes one line for each past day a restore changes, newest first', () => {
    const before = shopState(
      [payment('p1', 'a', 100, '2026-01-02'), payment('p2', 'a', 120, '2026-01-05')],
      [],
    );
    const incoming = {
      ...shopState(
        [payment('p3', 'a', 110, '2026-01-02'), payment('p4', 'a', 90, '2026-01-05')],
        [],
      ),
      moneyLog: [
        {
          id: 'old',
          at: '2026-01-04T09:00:00.000Z',
          kind: 'receipt' as const,
          date: '2026-01-02',
          amount: 110,
          detail: 'Cash receipt',
        },
      ],
    };

    const next = reducer(before, { type: 'data/import', state: incoming });
    const lines = (next.moneyLog ?? []).filter((entry) => entry.kind === 'data-restored');

    expect(lines.map((entry) => entry.date)).toEqual(['2026-01-05', '2026-01-02']);
    expect(lines[0]).toMatchObject({
      amount: 0,
      detail: `Backup restored; the total went from ${formatMoney(120, 'PHP')} to ${formatMoney(
        90,
        'PHP',
      )}`,
    });
    expect(lines[1].detail).toBe(
      `Backup restored; the total went from ${formatMoney(100, 'PHP')} to ${formatMoney(110, 'PHP')}`,
    );
    // The log that came with the backup stays behind the new lines.
    expect(next.moneyLog?.map((entry) => entry.kind)).toEqual([
      'data-restored',
      'data-restored',
      'receipt',
    ]);
  });

  it('reads the day total without its refunds, and a removed day as zero', () => {
    const before = shopState(
      [payment('p1', 'a', 200, '2026-01-02')],
      [move('m1', 'a', 50, { kind: 'refund', date: '2026-01-02' })],
    );

    const next = reducer(before, { type: 'data/import', state: shopState([], []) });

    expect(next.moneyLog?.[0]).toMatchObject({
      kind: 'data-restored',
      date: '2026-01-02',
      amount: 0,
      detail: `Backup restored; the total went from ${formatMoney(150, 'PHP')} to ${formatMoney(
        0,
        'PHP',
      )}`,
    });
  });

  it('writes no line when a restore leaves every past day as it was', () => {
    const payments = [payment('p1', 'a', 100, '2026-01-02')];
    const next = reducer(shopState(payments, []), {
      type: 'data/import',
      state: shopState([payment('p9', 'a', 100, '2026-01-02')], []),
    });

    expect(next.moneyLog ?? []).toHaveLength(0);
  });

  it('records a demo reset on today', () => {
    const before = shopState([payment('p1', 'a', 100, '2026-01-02')], []);

    const next = reducer(before, { type: 'reset' });

    expect(next.moneyLog?.[0]).toMatchObject({
      kind: 'data-reset',
      date: today(),
      amount: 0,
      detail: 'Demo data reset; the money records were removed',
    });
    expect(next.settings).toEqual(before.settings);
  });
});

describe('job/delete with credit from another job', () => {
  it('refuses the delete while another job sent credit to this one', () => {
    const state = shopState([], [move('m1', 'b', 20, { toJobId: 'a' })]);

    expect(reducer(state, { type: 'job/delete', id: 'a' })).toBe(state);
  });

  it('allows the delete once that credit move is undone', () => {
    const withTransfer = shopState([], [move('m1', 'b', 20, { toJobId: 'a' })]);
    const undone = reducer(withTransfer, { type: 'credit/delete', id: 'm1' });

    expect(reducer(undone, { type: 'job/delete', id: 'a' }).jobs.map((entry) => entry.id)).toEqual([
      'b',
    ]);
  });

  it('still allows the delete when the sending job is gone', () => {
    const state = shopState([], [move('m1', 'gone', 20, { toJobId: 'a' })]);

    expect(reducer(state, { type: 'job/delete', id: 'a' }).jobs).toHaveLength(1);
  });
});

describe('day/reopen reason', () => {
  it('keeps the reason on the day and in the money log', () => {
    const state = shopState([payment('p1', 'a', 100)], [], [close('2026-01-02')]);

    const next = reducer(state, {
      type: 'day/reopen',
      date: '2026-01-02',
      reason: 'Bank deposit was late',
    });

    expect(next.dayCloses[0].reopenReason).toBe('Bank deposit was late');
    expect(next.moneyLog?.[0]).toMatchObject({ kind: 'day-reopened' });
    expect(next.moneyLog?.[0].detail).toContain('Bank deposit was late');
  });

  it('reopens without a reason when none is given', () => {
    const state = shopState([payment('p1', 'a', 100)], [], [close('2026-01-02')]);

    const next = reducer(state, { type: 'day/reopen', date: '2026-01-02' });

    expect(next.dayCloses[0].reopenReason).toBeUndefined();
    expect(isDayClosed(next.dayCloses, '2026-01-02')).toBe(false);
  });
});

describe('settings/save', () => {
  it('stores the shop tax rate with the shop details', () => {
    const state = shopState([], []);

    const next = reducer(state, {
      type: 'settings/save',
      settings: { shopName: 'New Name', currency: 'USD' },
      taxRate: 0.0725,
    });

    expect(next.taxRate).toBe(0.0725);
    expect(next.settings).toEqual({ shopName: 'New Name', currency: 'USD' });
  });

  it('keeps the shop tax rate through a demo reset', () => {
    const state = { ...shopState([], []), taxRate: 0.05 };

    expect(reducer(state, { type: 'reset' }).taxRate).toBe(0.05);
  });
});

describe('job/save tax rate', () => {
  it('stamps the shop tax rate on a new work order', () => {
    const state = { ...shopState([], []), taxRate: 0.1 };

    const next = reducer(state, { type: 'job/save', job: job('c', 1046, 100) });

    expect(next.jobs[0].taxRate).toBe(0.1);
    expect(jobPaymentTotals(next.jobs[0], [], next.taxRate).total).toBe(110);
  });

  it('keeps the rate an existing work order was written with', () => {
    const written = { ...job('a', 1044, 100), taxRate: 0.0825 };
    const state = { ...shopState([], []), jobs: [written], taxRate: 0.1 };

    const next = reducer(state, { type: 'job/save', job: { ...written, notes: 'Edited' } });

    expect(next.jobs[0].taxRate).toBe(0.0825);
    expect(jobPaymentTotals(next.jobs[0], [], next.taxRate).total).toBe(108.25);
  });

  it('re-quotes an existing work order at the rate typed on it', () => {
    const written = { ...job('a', 1044, 100), taxRate: 0.0825 };
    const state = { ...shopState([], []), jobs: [written], taxRate: 0.1 };

    const next = reducer(state, {
      type: 'job/save',
      job: { ...written, taxRate: 0.1, notes: 'Re-quoted' },
    });

    expect(next.jobs[0].taxRate).toBe(0.1);
    expect(jobPaymentTotals(next.jobs[0], [], next.taxRate).total).toBe(110);
  });

  it('keeps a typed rate inside the shop limit', () => {
    const state = shopState([], []);

    const next = reducer(state, {
      type: 'job/save',
      job: { ...job('new', 1046, 100), taxRate: 0.9 },
    });

    expect(next.jobs[0].taxRate).toBe(0.5);
  });
});

describe('job/save re-quote guard', () => {
  const written = { ...job('a', 1044, 100), taxRate: 0.0825 };
  const payments = [payment('p1', 'a', 120)];
  const refund = move('m1', 'a', 11.75, { kind: 'refund', method: 'cash' });
  const state: AppState = {
    ...shopState(payments, [refund]),
    jobs: [written, job('b', 1041, 80)],
  };
  const workOrderA = (next: AppState) => next.jobs.find((entry) => entry.id === 'a')!;

  it('refuses a rate change that would hand back credit already refunded', () => {
    const next = reducer(state, { type: 'job/save', job: { ...written, taxRate: 0.05 } });

    expect(next).toBe(state);
    expect(workOrderA(next).taxRate).toBe(0.0825);
  });

  it('allows the same rate change once the refund is undone', () => {
    const undone = reducer(state, { type: 'credit/delete', id: 'm1' });
    const next = reducer(undone, { type: 'job/save', job: { ...written, taxRate: 0.05 } });

    expect(workOrderA(next).taxRate).toBe(0.05);
    expect(
      jobPaymentTotals(workOrderA(next), next.payments, next.taxRate, next.creditMoves),
    ).toMatchObject({ total: 105, paid: 120, credit: 15 });
  });

  it('allows a re-quote that raises the total past the moved credit', () => {
    const next = reducer(state, { type: 'job/save', job: { ...written, taxRate: 0.12 } });

    expect(workOrderA(next).taxRate).toBe(0.12);
  });

  it('refuses a cheaper line that would hand back credit already refunded', () => {
    const edited = {
      ...written,
      items: [{ ...written.items[0], unitPrice: 50 }],
    };

    const next = reducer(state, { type: 'job/save', job: edited });

    expect(next).toBe(state);
    expect(workOrderA(next).items[0].unitPrice).toBe(100);
  });

  it('refuses a cheaper line that would hand back credit already moved', () => {
    const transferred = move('m1', 'a', 11.75, { toJobId: 'b' });
    const moved: AppState = { ...shopState(payments, [transferred]), jobs: [written] };
    const edited = {
      ...written,
      items: [{ ...written.items[0], unitPrice: 80 }],
    };

    const next = reducer(moved, { type: 'job/save', job: edited });

    expect(next).toBe(moved);
    expect(workOrderA(next).items[0].unitPrice).toBe(100);
  });

  it('allows a cheaper line once the refund is undone', () => {
    const undone = reducer(state, { type: 'credit/delete', id: 'm1' });
    const edited = {
      ...written,
      items: [{ ...written.items[0], unitPrice: 50 }],
    };

    const next = reducer(undone, { type: 'job/save', job: edited });

    expect(workOrderA(next).items[0].unitPrice).toBe(50);
    expect(
      jobPaymentTotals(workOrderA(next), next.payments, next.taxRate, next.creditMoves),
    ).toMatchObject({ total: 54.13, paid: 120, credit: 65.87 });
  });

  it('allows a line edit that raises the total past the moved credit', () => {
    const edited = {
      ...written,
      items: [{ ...written.items[0], unitPrice: 150 }],
    };

    const next = reducer(state, { type: 'job/save', job: edited });

    expect(workOrderA(next).items[0].unitPrice).toBe(150);
  });

  it('keeps saving unrelated edits on a job that moved credit', () => {
    const next = reducer(state, { type: 'job/save', job: { ...written, notes: 'Edited' } });

    expect(workOrderA(next).notes).toBe('Edited');
    expect(workOrderA(next).taxRate).toBe(0.0825);
  });
});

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

describe('job/delete', () => {
  it('erases the receipts and refunds the warning has to name', () => {
    const payments = [payment('p1', 'a', 120), payment('p2', 'b', 50)];
    const state = shopState(payments, [
      move('m1', 'a', 20, { kind: 'refund', method: 'cash' }),
      move('m2', 'a', 10, { toJobId: 'b' }),
    ]);

    const held = jobHeldMoney('a', state.payments, state.creditMoves);
    const next = reducer(state, { type: 'job/delete', id: 'a' });

    expect(held).toMatchObject({
      receipts: 120,
      refunds: 20,
      transfers: 10,
      held: true,
    });
    expect(next.jobs.map((entry) => entry.id)).toEqual(['b']);
    expect(next.payments.map((entry) => entry.jobId)).toEqual(['b']);
    expect(next.creditMoves).toHaveLength(0);
  });
});

describe('closed days', () => {
  const closed = close('2026-01-02');
  const payments = [payment('p1', 'a', 100, '2026-01-02')];
  const state = shopState(payments, [], [closed]);

  it('records a close once and refuses a second close of the same day', () => {
    const open = shopState(payments, []);
    const next = reducer(open, { type: 'day/close', close: closed });

    expect(next.dayCloses).toEqual([closed]);
    expect(reducer(next, { type: 'day/close', close: close('2026-01-02', 90, 100) })).toBe(next);
  });

  it('ignores a close with an impossible date', () => {
    const open = shopState(payments, []);
    expect(reducer(open, { type: 'day/close', close: close('not-a-date') })).toBe(open);
  });

  it('refuses a receipt dated inside a closed day', () => {
    const next = reducer(state, { type: 'payment/add', payment: payment('p2', 'a', 50, '2026-01-02') });

    expect(next).toBe(state);
  });

  it('accepts a receipt on a day that is still open', () => {
    const next = reducer(state, {
      type: 'payment/add',
      payment: payment('p2', 'a', 50, '2026-01-06'),
    });

    expect(next.payments).toHaveLength(2);
  });

  it('refuses deleting a receipt from a closed day', () => {
    expect(reducer(state, { type: 'payment/delete', id: 'p1' })).toBe(state);
  });

  it('refuses a refund dated inside a closed day', () => {
    const withCredit = shopState([payment('p1', 'a', 120, '2026-01-02')], [], [closed]);
    const next = reducer(withCredit, {
      type: 'credit/move',
      move: move('m2', 'a', 20, { kind: 'refund', method: 'cash', date: '2026-01-02' }),
    });

    expect(next).toBe(withCredit);
  });

  it('refuses undoing a refund dated inside a closed day', () => {
    const refund = move('m1', 'a', 20, {
      kind: 'refund',
      method: 'cash',
      date: '2026-01-02',
    });
    const withRefund = shopState([payment('p1', 'a', 120, '2026-01-02')], [refund], [closed]);

    expect(reducer(withRefund, { type: 'credit/delete', id: 'm1' })).toBe(withRefund);
  });

  it('refuses deleting a work order that holds money from a closed day', () => {
    expect(reducer(state, { type: 'job/delete', id: 'a' })).toBe(state);
  });

  it('allows the delete again once the day is reopened', () => {
    const reopened = reducer(state, { type: 'day/reopen', date: '2026-01-02' });

    expect(reopened.dayCloses).toHaveLength(1);
    expect(reopened.dayCloses[0].reopenedAt).toBeTruthy();
    expect(isDayClosed(reopened.dayCloses, '2026-01-02')).toBe(false);
    expect(reducer(reopened, { type: 'payment/delete', id: 'p1' }).payments).toHaveLength(0);
    expect(reducer(reopened, { type: 'job/delete', id: 'a' }).jobs).toHaveLength(1);
  });

  it('keeps the earlier counted cash and variance when a reopened day is locked again', () => {
    const first = close('2026-01-02', 90, 100);
    const firstState = shopState(payments, [], [first]);
    const reopened = reducer(firstState, { type: 'day/reopen', date: '2026-01-02' });
    const second = { ...close('2026-01-02', 98, 100), id: 'close-2' };
    const relocked = reducer(reopened, { type: 'day/close', close: second });

    expect(relocked.dayCloses).toHaveLength(2);
    const original = relocked.dayCloses.find((entry) => entry.id === first.id);
    expect(original).toMatchObject({ countedCash: 90, expectedCash: 100, variance: -10 });
    expect(original?.reopenedAt).toBeTruthy();
    expect(dayCloseOn(relocked.dayCloses, '2026-01-02')).toMatchObject({
      id: 'close-2',
      countedCash: 98,
      variance: -2,
    });
    expect(
      reducer(relocked, {
        type: 'payment/add',
        payment: payment('p2', 'a', 10, '2026-01-02'),
      }),
    ).toBe(relocked);
  });
});

describe('job/followUp', () => {
  const quote = (extra: Partial<Job> = {}): Job => ({
    ...job('a', 1044, 100),
    status: 'estimate',
    ...extra,
  });

  it('logs the last answer and its day on an estimate', () => {
    const state = { ...shopState([], []), jobs: [quote()] };

    const next = reducer(state, {
      type: 'job/followUp',
      id: 'a',
      outcome: 'no-answer',
      date: '2026-01-05',
    });

    expect(next.jobs[0].followUp).toEqual({ outcome: 'no-answer', date: '2026-01-05' });

    const later = reducer(next, {
      type: 'job/followUp',
      id: 'a',
      outcome: 'yes',
      date: '2026-01-06',
    });
    expect(later.jobs[0].followUp).toEqual({ outcome: 'yes', date: '2026-01-06' });
    expect(
      reducer(later, { type: 'job/followUp', id: 'a', outcome: 'yes', date: '2026-01-06' }),
    ).toBe(later);
  });

  it('refuses a follow-up on other work and ignores bad input', () => {
    const state = shopState([], []);
    const estimate = { ...shopState([], []), jobs: [quote()] };

    expect(
      reducer(state, {
        type: 'job/followUp',
        id: 'a',
        outcome: 'no',
        date: '2026-01-05',
      }),
    ).toBe(state);
    expect(
      reducer(estimate, {
        type: 'job/followUp',
        id: 'a',
        outcome: 'maybe' as 'yes',
        date: '2026-01-05',
      }),
    ).toBe(estimate);
    expect(
      reducer(estimate, {
        type: 'job/followUp',
        id: 'a',
        outcome: 'no',
        date: '01/05/2026',
      }),
    ).toBe(estimate);
    expect(
      reducer(estimate, {
        type: 'job/followUp',
        id: 'missing',
        outcome: 'no',
        date: '2026-01-05',
      }),
    ).toBe(estimate);
  });
});

describe('job/comeback', () => {
  const done = (extra: Partial<Job> = {}): Job => ({
    ...job('a', 1044, 100),
    status: 'completed',
    completedAt: '2026-01-05T10:00:00.000Z',
    ...extra,
  });

  it('logs a comeback on a finished work order', () => {
    const state = { ...shopState([], []), jobs: [done()] };

    const next = reducer(state, {
      type: 'job/comeback',
      id: 'a',
      note: '  Brake noise came back  ',
    });

    expect(next.jobs[0].comeback).toMatchObject({ note: 'Brake noise came back' });
    expect(Number.isNaN(Date.parse(next.jobs[0].comeback!.loggedAt))).toBe(false);
  });

  it('refuses a comeback on a work order that is not finished', () => {
    const state = shopState([], []);

    expect(reducer(state, { type: 'job/comeback', id: 'a', note: 'Brake noise' })).toBe(state);
  });

  it('keeps the first logged time when the note is edited', () => {
    const logged = done({
      comeback: { note: 'Brake noise', loggedAt: '2026-01-10T09:00:00.000Z' },
    });
    const state = { ...shopState([], []), jobs: [logged] };

    const next = reducer(state, { type: 'job/comeback', id: 'a', note: 'Brake noise again' });

    expect(next.jobs[0].comeback).toEqual({
      note: 'Brake noise again',
      loggedAt: '2026-01-10T09:00:00.000Z',
    });
  });

  it('clears a comeback and ignores an empty note', () => {
    const logged = done({
      comeback: { note: 'Brake noise', loggedAt: '2026-01-10T09:00:00.000Z' },
    });
    const state = { ...shopState([], []), jobs: [logged] };
    const cleared = reducer(state, { type: 'job/comeback', id: 'a', note: null });

    expect(cleared.jobs[0].comeback).toBeUndefined();
    expect(reducer(cleared, { type: 'job/comeback', id: 'a', note: '   ' })).toBe(cleared);
  });

  it('keeps a comeback through a form save and drops it when work is not finished', () => {
    const logged = done({
      comeback: { note: 'Brake noise', loggedAt: '2026-01-10T09:00:00.000Z' },
    });
    const state = { ...shopState([], []), jobs: [logged] };

    const saved = reducer(state, {
      type: 'job/save',
      job: { ...job('a', 1044, 100), status: 'completed' },
    });
    expect(saved.jobs[0].comeback).toEqual(logged.comeback);

    const reopened = reducer(state, {
      type: 'job/save',
      job: { ...job('a', 1044, 100), status: 'in-progress' },
    });
    expect(reopened.jobs[0].comeback).toBeUndefined();
    expect(reopened.jobs[0].completedAt).toBeUndefined();
  });

  it('drops a comeback when the status moves back from completed', () => {
    const logged = done({
      comeback: { note: 'Brake noise', loggedAt: '2026-01-10T09:00:00.000Z' },
    });
    const state = { ...shopState([], []), jobs: [logged] };

    const next = reducer(state, { type: 'job/setStatus', id: 'a', status: 'ready' });

    expect(next.jobs[0].comeback).toBeUndefined();
  });
});

describe('job/photos', () => {
  const photo = (id: string, dataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='): JobPhoto => ({
    id,
    dataUrl,
    addedAt: '2026-01-10T09:00:00.000Z',
  });

  it('adds a photo to a work order and removes it', () => {
    const state = shopState([], []);

    const added = reducer(state, { type: 'job/photoAdd', id: 'a', photo: photo('p1') });
    expect(added.jobs[0].photos).toEqual([photo('p1')]);
    expect(added.jobs[1].photos).toBeUndefined();

    const removed = reducer(added, { type: 'job/photoRemove', id: 'a', photoId: 'p1' });
    expect(removed.jobs[0].photos).toBeUndefined();
  });

  it('refuses data that is not a photo and a repeated photo id', () => {
    const state = shopState([], []);
    expect(
      reducer(state, {
        type: 'job/photoAdd',
        id: 'a',
        photo: photo('p1', 'not-a-photo'),
      }),
    ).toBe(state);

    const added = reducer(state, { type: 'job/photoAdd', id: 'a', photo: photo('p1') });
    expect(reducer(added, { type: 'job/photoAdd', id: 'a', photo: photo('p1') })).toBe(added);
  });

  it('stops at six photos on one work order', () => {
    let state = shopState([], []);
    for (let index = 0; index < 6; index += 1) {
      state = reducer(state, { type: 'job/photoAdd', id: 'a', photo: photo(`p${index}`) });
    }
    expect(state.jobs[0].photos).toHaveLength(6);

    expect(reducer(state, { type: 'job/photoAdd', id: 'a', photo: photo('p6') })).toBe(state);
  });

  it('keeps photos through a form save and a status change', () => {
    const added = reducer(shopState([], []), { type: 'job/photoAdd', id: 'a', photo: photo('p1') });

    const saved = reducer(added, {
      type: 'job/save',
      job: { ...job('a', 1044, 100), photos: [] },
    });
    expect(saved.jobs[0].photos).toEqual([photo('p1')]);

    const finished = reducer(added, { type: 'job/setStatus', id: 'a', status: 'completed' });
    expect(finished.jobs[0].photos).toEqual([photo('p1')]);

    const reopened = reducer(finished, { type: 'job/setStatus', id: 'a', status: 'ready' });
    expect(reopened.jobs[0].photos).toEqual([photo('p1')]);
  });

  it('does not let a new work order bring photos with it on save', () => {
    const state = shopState([], []);
    const next = reducer(state, {
      type: 'job/save',
      job: { ...job('new', 1045, 50), photos: [photo('p1')] },
    });

    expect(next.jobs.find((entry) => entry.id === 'new')?.photos).toBeUndefined();
  });

  it('ignores removing a photo that is not on the work order', () => {
    const state = shopState([], []);
    expect(reducer(state, { type: 'job/photoRemove', id: 'a', photoId: 'missing' })).toBe(state);
  });
});

describe('quickSale/save', () => {
  it('adds a paid completed work order under Walk-in and logs its receipt', () => {
    const state = { ...shopState([], []), taxRate: 0.1 };

    const next = reducer(state, {
      type: 'quickSale/save',
      sale: { service: 'Tire patch', amount: 100, method: 'gcash', reference: 'GC-1' },
    });

    expect(next.customers).toEqual([expect.objectContaining({ name: 'Walk-in' })]);
    expect(next.vehicles).toEqual([expect.objectContaining({ model: 'Walk-in vehicle' })]);
    expect(next.jobs[0]).toMatchObject({
      number: 1045,
      status: 'completed',
      taxRate: 0.1,
      items: [expect.objectContaining({ description: 'Tire patch', unitPrice: 100 })],
    });
    expect(
      jobPaymentTotals(next.jobs[0], next.payments, next.taxRate, next.creditMoves),
    ).toMatchObject({ total: 110, paid: 110, balance: 0, status: 'paid' });
    expect(next.moneyLog?.[0]).toMatchObject({
      kind: 'receipt',
      amount: 110,
      jobNumber: 1045,
      detail: 'GCash receipt',
    });
  });

  it('does not save when today is closed in Cash-up', () => {
    const closed = { ...shopState([], [], [close(today())]), taxRate: 0.1 };

    expect(
      reducer(closed, {
        type: 'quickSale/save',
        sale: { service: 'Tire patch', amount: 100, method: 'cash' },
      }),
    ).toBe(closed);
  });
});

describe('expense/add and expense/delete', () => {
  const expense = (overrides: Partial<Expense> = {}): Expense => ({
    id: 'exp-1',
    date: '2026-12-17',
    category: 'utilities',
    description: 'Electric bill',
    amount: 1250.5,
    createdAt: '2026-12-17T09:00:00.000Z',
    ...overrides,
  });

  it('adds an expense at the front of the list', () => {
    const state = shopState([], []);
    const next = reducer(state, { type: 'expense/add', expense: expense() });

    expect(next.expenses).toEqual([expense()]);

    const second = reducer(next, {
      type: 'expense/add',
      expense: expense({ id: 'exp-2', description: '  Shop rent  ', amount: 800 }),
    });

    expect(second.expenses?.map((entry) => entry.description)).toEqual([
      'Shop rent',
      'Electric bill',
    ]);
  });

  it('refuses a blank description, a zero amount, a bad date or an unknown category', () => {
    const state = shopState([], []);

    expect(
      reducer(state, { type: 'expense/add', expense: expense({ description: '   ' }) }),
    ).toBe(state);
    expect(reducer(state, { type: 'expense/add', expense: expense({ amount: 0 }) })).toBe(state);
    expect(
      reducer(state, { type: 'expense/add', expense: expense({ date: '17/12/2026' }) }),
    ).toBe(state);
    expect(
      reducer(state, {
        type: 'expense/add',
        expense: expense({ category: 'tax' as never }),
      }),
    ).toBe(state);
  });

  it('deletes an expense and ignores a missing one', () => {
    const added = reducer(shopState([], []), { type: 'expense/add', expense: expense() });
    const next = reducer(added, { type: 'expense/delete', id: 'exp-1' });

    expect(next.expenses).toEqual([]);
    expect(reducer(next, { type: 'expense/delete', id: 'missing' })).toBe(next);
  });
});

describe('reminder actions', () => {
  const reminder = (overrides: Partial<Reminder> = {}): Reminder => ({
    id: 'rem-1',
    customerId: 'cust-1',
    vehicleId: 'veh-1',
    dueDate: '2026-12-24',
    note: 'Call about oil change',
    createdAt: '2026-12-17T09:00:00.000Z',
    ...overrides,
  });

  const withCustomer = (): AppState => ({
    ...shopState([], []),
    customers: [
      {
        id: 'cust-1',
        name: 'Ana Cruz',
        phone: '',
        email: '',
        address: '',
        notes: '',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'cust-2',
        name: 'Ben Lim',
        phone: '',
        email: '',
        address: '',
        notes: '',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    vehicles: [
      {
        id: 'veh-1',
        customerId: 'cust-1',
        year: 2020,
        make: 'Toyota',
        model: 'Hilux',
        vin: '',
        plate: '',
        mileage: 0,
      },
      {
        id: 'veh-2',
        customerId: 'cust-2',
        year: 2021,
        make: 'Toyota',
        model: 'Corolla',
        vin: '',
        plate: '',
        mileage: 0,
      },
    ],
  });

  it('adds a reminder at the front with its note trimmed', () => {
    const state = withCustomer();
    const next = reducer(state, {
      type: 'reminder/add',
      reminder: reminder({ note: '  Call about oil  ' }),
    });

    expect(next.reminders).toEqual([reminder({ note: 'Call about oil' })]);

    const customerWide = reducer(next, {
      type: 'reminder/add',
      reminder: reminder({ id: 'rem-2', vehicleId: undefined, note: 'Fleet invoice' }),
    });
    expect(customerWide.reminders?.map((entry) => entry.id)).toEqual(['rem-2', 'rem-1']);
    expect(customerWide.reminders?.[0].vehicleId).toBeUndefined();
  });

  it('refuses a blank note, bad date, missing customer or wrong vehicle', () => {
    const state = withCustomer();

    expect(
      reducer(state, { type: 'reminder/add', reminder: reminder({ note: '   ' }) }),
    ).toBe(state);
    expect(
      reducer(state, { type: 'reminder/add', reminder: reminder({ dueDate: '24/12/2026' }) }),
    ).toBe(state);
    expect(
      reducer(state, { type: 'reminder/add', reminder: reminder({ customerId: 'missing' }) }),
    ).toBe(state);
    expect(
      reducer(state, {
        type: 'reminder/add',
        reminder: reminder({ customerId: 'cust-2', vehicleId: 'veh-1' }),
      }),
    ).toBe(state);

    const added = reducer(state, { type: 'reminder/add', reminder: reminder() });
    expect(reducer(added, { type: 'reminder/add', reminder: reminder() })).toBe(added);
  });

  it('removes a reminder and ignores a missing one', () => {
    const added = reducer(withCustomer(), { type: 'reminder/add', reminder: reminder() });
    const removed = reducer(added, { type: 'reminder/remove', id: 'rem-1' });

    expect(removed.reminders).toEqual([]);
    expect(reducer(removed, { type: 'reminder/remove', id: 'missing' })).toBe(removed);
  });

  it('clears reminders when a customer is deleted', () => {
    const state: AppState = {
      ...shopState([], []),
      jobs: [],
      customers: [
        {
          id: 'cust-1',
          name: 'Ana Cruz',
          phone: '',
          email: '',
          address: '',
          notes: '',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'cust-2',
          name: 'Ben Lim',
          phone: '',
          email: '',
          address: '',
          notes: '',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      vehicles: [
        {
          id: 'veh-1',
          customerId: 'cust-1',
          year: 2020,
          make: 'Toyota',
          model: 'Hilux',
          vin: '',
          plate: '',
          mileage: 0,
        },
        {
          id: 'veh-2',
          customerId: 'cust-2',
          year: 2021,
          make: 'Toyota',
          model: 'Corolla',
          vin: '',
          plate: '',
          mileage: 0,
        },
      ],
      reminders: [
        reminder({ id: 'rem-wide', vehicleId: undefined }),
        reminder({ id: 'rem-vehicle' }),
        reminder({ id: 'rem-other', customerId: 'cust-2', vehicleId: 'veh-2' }),
      ],
    };

    const next = reducer(state, { type: 'customer/delete', id: 'cust-1' });

    expect(next.reminders?.map((entry) => entry.id)).toEqual(['rem-other']);
  });

  it('clears reminders for a vehicle removed from a customer', () => {
    const state: AppState = {
      ...withCustomer(),
      jobs: [],
      reminders: [
        reminder({ id: 'rem-wide', vehicleId: undefined }),
        reminder({ id: 'rem-vehicle' }),
        reminder({ id: 'rem-other', customerId: 'cust-2', vehicleId: 'veh-2' }),
      ],
    };
    const customer = state.customers[0];
    const keptVehicle = { ...state.vehicles[0], id: 'veh-3' };

    const next = reducer(state, {
      type: 'customer/save',
      customer,
      vehicles: [keptVehicle],
    });

    expect(next.reminders?.map((entry) => entry.id)).toEqual(['rem-wide', 'rem-other']);
  });
});

describe('data/merge', () => {
  it('adds work from another phone and keeps local settings and tax rate', () => {
    const state = shopState([], []);
    const incoming = {
      ...shopState([], []),
      jobs: [job('c', 1050, 70)],
      settings: { shopName: 'Other Shop', currency: 'USD' },
      taxRate: 0.2,
      nextJobNumber: 1051,
    };

    const next = reducer(state, { type: 'data/merge', incoming });

    expect(next.jobs.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(next.settings).toEqual(state.settings);
    expect(next.taxRate).toBe(0);
    expect(next.nextJobNumber).toBe(1051);
  });
});

describe('item/receiveStock', () => {
  const part: CatalogItem = {
    id: 'part-1',
    kind: 'part',
    name: 'Oil filter',
    price: 250,
    cost: 80,
    supplier: 'Old Supplier',
    stock: 18,
    reorderAt: 6,
  };
  const withPart = () => ({ ...shopState([], []), items: [part] });

  it('adds the quantity and updates the cost and supplier', () => {
    const next = reducer(withPart(), {
      type: 'item/receiveStock',
      id: 'part-1',
      qty: 6,
      unitCost: 92.5,
      supplier: ' ABC Parts ',
    });

    expect(next.items[0]).toMatchObject({ stock: 24, cost: 92.5, supplier: 'ABC Parts' });
  });

  it('keeps the cost and supplier when they are not given', () => {
    const next = reducer(withPart(), { type: 'item/receiveStock', id: 'part-1', qty: 2 });

    expect(next.items[0]).toMatchObject({ stock: 20, cost: 80, supplier: 'Old Supplier' });
  });

  it('clears the supplier when blank is saved', () => {
    const next = reducer(withPart(), {
      type: 'item/receiveStock',
      id: 'part-1',
      qty: 2,
      supplier: '  ',
    });

    expect(next.items[0].supplier).toBeUndefined();
  });

  it('ignores a bad quantity, a bad cost, a missing part and a service', () => {
    const state = {
      ...withPart(),
      items: [part, { id: 'svc-1', kind: 'labor' as const, name: 'Oil change', price: 500 }],
    };

    expect(reducer(state, { type: 'item/receiveStock', id: 'part-1', qty: 0 })).toBe(state);
    expect(reducer(state, { type: 'item/receiveStock', id: 'part-1', qty: 1.5 })).toBe(state);
    expect(
      reducer(state, { type: 'item/receiveStock', id: 'part-1', qty: 2, unitCost: -1 }),
    ).toBe(state);
    expect(reducer(state, { type: 'item/receiveStock', id: 'svc-1', qty: 2 })).toBe(state);
    expect(reducer(state, { type: 'item/receiveStock', id: 'missing', qty: 2 })).toBe(state);
  });
});
