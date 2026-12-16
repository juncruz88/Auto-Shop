import { describe, expect, it } from 'vitest';
import type { CreditMove, DayClose, Job, Payment } from '../types';
import {
  buildDayClose,
  cashVariance,
  closeOutText,
  creditMoveBlock,
  creditMoveMessage,
  dayCloseOn,
  expectedForDay,
  isDayClosed,
  jobClosedDay,
  varianceLabel,
  varianceTone,
} from './cashUp';

const payment = (
  id: string,
  amount: number,
  method: Payment['method'],
  date = '2026-02-03',
): Payment => ({
  id,
  jobId: 'job-1',
  amount,
  method,
  reference: '',
  date,
  createdAt: `${date}T09:00:00.000Z`,
});

const refund = (amount: number, method: Payment['method']): CreditMove => ({
  id: `refund-${amount}`,
  fromJobId: 'job-1',
  amount,
  kind: 'refund',
  method,
  reference: '',
  date: '2026-02-03',
  createdAt: '2026-02-03T18:00:00.000Z',
});

const close = (date: string, countedCash: number, expectedCash: number): DayClose => ({
  id: `close-${date}`,
  date,
  countedCash,
  expectedCash,
  expectedGcash: 0,
  expectedMaya: 0,
  expectedBank: 0,
  expectedTotal: expectedCash,
  variance: cashVariance(countedCash, expectedCash),
  note: '',
  closedAt: `${date}T20:00:00.000Z`,
});

describe('creditMoveBlock', () => {
  const job: Job = {
    id: 'job-1',
    number: 1043,
    customerId: 'cust-1',
    vehicleId: 'veh-1',
    status: 'completed',
    technician: '',
    promisedAt: '2026-02-03',
    mileageIn: 0,
    notes: '',
    createdAt: '2026-02-03T08:00:00.000Z',
    items: [{ id: 'line-1', kind: 'labor', description: 'Brake job', qty: 1, unitPrice: 100 }],
  };
  const paid = [payment('p1', 150, 'cash')];
  const ask = (move: CreditMove, closes: DayClose[] = []) =>
    creditMoveBlock({ move, jobs: [job], payments: paid, taxRate: 0, closes });

  it('allows a refund that fits an open day', () => {
    expect(ask(refund(50, 'cash'))).toBeNull();
  });

  it('blocks a refund dated inside a closed day', () => {
    const block = ask(refund(50, 'cash'), [close('2026-02-03', 150, 150)]);

    expect(block).toEqual({ reason: 'closed-day', date: '2026-02-03' });
    expect(creditMoveMessage(block!, (value) => `₱${value.toFixed(2)}`)).toContain(
      'Cash-up is already closed for 2026-02-03',
    );
  });

  it('blocks a refund above the credit the job holds', () => {
    const block = ask(refund(80, 'cash'));

    expect(block).toEqual({ reason: 'over-credit', available: 50 });
    expect(creditMoveMessage(block!, (value) => `₱${value.toFixed(2)}`)).toBe(
      'Only ₱50.00 of credit is available.',
    );
  });
});

describe('expectedForDay', () => {
  const payments = [
    payment('p1', 1000, 'cash'),
    payment('p2', 2500, 'gcash'),
    payment('p3', 800, 'maya'),
    payment('p4', 4000, 'bank'),
    payment('p5', 500, 'cash', '2026-02-04'),
  ];

  it('totals each method for the selected day only', () => {
    const day = expectedForDay(payments, '2026-02-03');

    expect(day).toMatchObject({
      cash: 1000,
      gcash: 2500,
      maya: 800,
      bank: 4000,
      total: 8300,
      receiptCount: 4,
      refundCount: 0,
    });
  });

  it('takes refunds off the method that paid them', () => {
    const day = expectedForDay(payments, '2026-02-03', [refund(200, 'cash'), refund(500, 'gcash')]);

    expect(day.cash).toBe(800);
    expect(day.gcash).toBe(2000);
    expect(day.total).toBe(7600);
    expect(day.refundCount).toBe(2);
  });

  it('reads a day with no receipts as zero', () => {
    expect(expectedForDay(payments, '2026-02-01')).toMatchObject({
      cash: 0,
      gcash: 0,
      maya: 0,
      bank: 0,
      total: 0,
      receiptCount: 0,
    });
  });
});

describe('cashVariance', () => {
  it('is positive when the drawer holds more than the receipts', () => {
    expect(cashVariance(1050.5, 1000)).toBe(50.5);
  });

  it('is negative when the drawer is short', () => {
    expect(cashVariance(990.25, 1000)).toBe(-9.75);
  });

  it('keeps cent arithmetic clean', () => {
    expect(cashVariance(0.3, 0.1)).toBe(0.2);
  });
});

describe('variance display', () => {
  const money = (value: number) => `₱${value.toFixed(2)}`;

  it('calls an exact count balanced', () => {
    expect(varianceTone(0)).toBe('ok');
    expect(varianceLabel(0, money)).toBe('Balanced');
  });

  it('labels an overage and a shortage', () => {
    expect(varianceTone(25)).toBe('over');
    expect(varianceLabel(25, money)).toBe('₱25.00 over');
    expect(varianceTone(-12.5)).toBe('short');
    expect(varianceLabel(-12.5, money)).toBe('₱12.50 short');
  });
});

describe('buildDayClose', () => {
  it('records the counted cash against the expected totals', () => {
    const day = buildDayClose({
      date: '2026-02-03',
      countedCash: 985,
      note: '  Paid the courier from the drawer.  ',
      payments: [payment('p1', 1000, 'cash'), payment('p2', 2500, 'gcash')],
    });

    expect(day).toMatchObject({
      date: '2026-02-03',
      countedCash: 985,
      expectedCash: 1000,
      expectedGcash: 2500,
      expectedMaya: 0,
      expectedBank: 0,
      expectedTotal: 3500,
      variance: -15,
      note: 'Paid the courier from the drawer.',
    });
    expect(Number.isNaN(Date.parse(day.closedAt))).toBe(false);
    expect(day.id).toBeTruthy();
  });

  it('snapshots the totals so later receipts cannot rewrite them', () => {
    const payments = [payment('p1', 500, 'cash')];
    const day = buildDayClose({ date: '2026-02-03', countedCash: 500, note: '', payments });

    payments.push(payment('p2', 700, 'cash'));

    expect(day.expectedCash).toBe(500);
    expect(day.expectedTotal).toBe(500);
    expect(day.variance).toBe(0);
  });
});

describe('closeOutText', () => {
  const money = (value: number) => `₱${value.toFixed(2)}`;

  it('lists the day totals, counted cash, difference and note', () => {
    const day: DayClose = {
      ...close('2026-02-03', 985, 1000),
      expectedGcash: 2500,
      expectedMaya: 800,
      expectedBank: 4000,
      expectedTotal: 8300,
      note: 'Paid the courier from the drawer.',
    };

    const text = closeOutText(day, 'Ridgeline Auto Service', money);

    expect(text).toContain('Ridgeline Auto Service');
    expect(text).toContain('Day close — Feb 3, 2026');
    expect(text).toContain('Total collected: ₱8300.00');
    expect(text).toContain('Cash: ₱1000.00');
    expect(text).toContain('GCash: ₱2500.00');
    expect(text).toContain('Maya: ₱800.00');
    expect(text).toContain('Bank transfer: ₱4000.00');
    expect(text).toContain('Counted cash: ₱985.00');
    expect(text).toContain('Difference: ₱15.00 short');
    expect(text).toContain('Note: Paid the courier from the drawer.');
  });

  it('leaves the note out when there is none', () => {
    const text = closeOutText(close('2026-02-03', 1000, 1000), 'Ridgeline Auto Service', money);

    expect(text).toContain('Difference: Balanced');
    expect(text).not.toContain('Note:');
  });
});

describe('closed days', () => {
  const closes = [close('2026-02-03', 1000, 990), close('2026-02-04', 500, 500)];

  it('finds the close for a date', () => {
    expect(dayCloseOn(closes, '2026-02-04')?.countedCash).toBe(500);
    expect(dayCloseOn(closes, '2026-02-05')).toBeUndefined();
  });

  it('reports whether a day is locked', () => {
    expect(isDayClosed(closes, '2026-02-03')).toBe(true);
    expect(isDayClosed(closes, '2026-02-05')).toBe(false);
  });

  it('names the closed day that blocks deleting a work order', () => {
    const payments = [payment('p1', 990, 'cash', '2026-02-03')];
    const openPayments = [payment('p2', 500, 'cash', '2026-02-05')];

    expect(jobClosedDay('job-1', payments, [], closes)).toBe('2026-02-03');
    expect(jobClosedDay('job-1', openPayments, [], closes)).toBeNull();
  });

  it('blocks the delete when a refund on a closed day came from the job', () => {
    expect(jobClosedDay('job-1', [], [refund(50, 'cash')], closes)).toBe('2026-02-03');
  });

  it('ignores a reopened count when deciding whether a day is locked', () => {
    const reopened = {
      ...close('2026-02-03', 1000, 990),
      reopenedAt: '2026-02-03T21:00:00.000Z',
    };

    expect(dayCloseOn([reopened], '2026-02-03')).toBeUndefined();
    expect(isDayClosed([reopened], '2026-02-03')).toBe(false);
    expect(
      jobClosedDay('job-1', [payment('p1', 990, 'cash')], [], [reopened]),
    ).toBeNull();
  });
});
