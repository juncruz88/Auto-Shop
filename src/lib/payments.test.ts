import { describe, expect, it } from 'vitest';
import type { CreditMove, DayClose, Job, Payment } from '../types';
import {
  collectionDays,
  collectionsBetween,
  collectionsOn,
  creditHeld,
  creditJobs,
  creditSentAway,
  editCreditHandback,
  refundRows,
  fundingMethod,
  jobDeletePastDaysNote,
  jobHeldMoney,
  jobPaymentTotals,
  migratedMoneyNotice,
  moneyHistoryDaysNote,
  incomingMoneyDaysNote,
  closedDaysDroppedNote,
  dayMoneyTotal,
  pastDayDeleteNote,
  pastDaySaveNote,
  pastMoneyDays,
  paymentDeleteShortfall,
  refundNeedsReference,
  restoredDayDetail,
} from './payments';

const job = (id: string, price: number, number = 1000): Job => ({
  id,
  number,
  customerId: 'c1',
  vehicleId: 'v1',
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

describe('creditHeld', () => {
  it('adds the credit left on every open work order', () => {
    const jobs = [job('a', 100, 1044), job('b', 200, 1041)];
    const payments = [payment('p1', 'a', 130), payment('p2', 'b', 250)];

    expect(creditHeld(jobs, payments, 0)).toEqual({ total: 80, count: 2 });
  });

  it('leaves out estimates and work orders with no credit', () => {
    const jobs = [
      { ...job('a', 100), status: 'estimate' as const },
      job('b', 200, 1041),
      job('c', 50, 1040),
    ];
    const payments = [payment('p1', 'a', 150), payment('p2', 'b', 200)];

    expect(creditHeld(jobs, payments, 0)).toEqual({ total: 0, count: 0 });
  });

  it('counts credit the job sent away as no longer held', () => {
    const jobs = [job('a', 100, 1044), job('b', 200, 1041)];
    const payments = [payment('p1', 'a', 160)];
    const moves = [move('m1', 'a', 40, { toJobId: 'b' })];

    expect(creditHeld(jobs, payments, 0, moves)).toEqual({ total: 20, count: 1 });
  });
});

describe('creditJobs', () => {
  const customers = [
    {
      id: 'c1',
      name: 'Ana Cruz',
      phone: '',
      email: '',
      address: '',
      notes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  it('lists each work order that holds credit, with its customer', () => {
    const jobs = [job('a', 100, 1044), job('b', 200, 1041)];
    const payments = [payment('p1', 'a', 130)];

    expect(creditJobs(jobs, customers, payments, 0)).toEqual([
      { jobId: 'a', number: 1044, name: 'Ana Cruz', credit: 30 },
    ]);
  });

  it('puts the largest credit first', () => {
    const jobs = [job('a', 100, 1044), job('b', 200, 1041)];
    const payments = [payment('p1', 'a', 110), payment('p2', 'b', 250)];

    expect(creditJobs(jobs, customers, payments, 0).map((row) => [row.number, row.credit])).toEqual([
      [1041, 50],
      [1044, 10],
    ]);
  });

  it('leaves out estimates, paid work orders and credit already moved', () => {
    const jobs = [
      { ...job('a', 100), status: 'estimate' as const },
      job('b', 200, 1041),
      job('c', 60, 1040),
    ];
    const payments = [payment('p1', 'a', 150), payment('p2', 'b', 180), payment('p3', 'c', 80)];
    const moves = [move('m1', 'c', 20, { toJobId: 'b' })];

    expect(creditJobs(jobs, customers, payments, 0, moves)).toEqual([]);
  });
});

describe('refundRows', () => {
  const customers = [
    {
      id: 'c1',
      name: 'Ana Cruz',
      phone: '',
      email: '',
      address: '',
      notes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  it('lists each refund, newest first, with its work order number', () => {
    const jobs = [job('a', 100, 1044), job('b', 200, 1041)];
    const moves = [
      move('m1', 'a', 30, {
        kind: 'refund',
        method: 'gcash',
        reference: 'RF-1',
        date: '2026-01-04',
        createdAt: '2026-01-04T00:00:00.000Z',
      }),
      move('m2', 'b', 10, {
        kind: 'refund',
        date: '2026-01-06',
        createdAt: '2026-01-06T00:00:00.000Z',
      }),
      move('m3', 'a', 20, { toJobId: 'b', date: '2026-01-07' }),
    ];

    expect(refundRows(jobs, customers, moves)).toEqual([
      {
        moveId: 'm2',
        jobId: 'b',
        number: 1041,
        name: 'Ana Cruz',
        amount: 10,
        method: 'cash',
        reference: '',
        date: '2026-01-06',
      },
      {
        moveId: 'm1',
        jobId: 'a',
        number: 1044,
        name: 'Ana Cruz',
        amount: 30,
        method: 'gcash',
        reference: 'RF-1',
        date: '2026-01-04',
      },
    ]);
  });

  it('keeps a refund whose work order is gone, without a number', () => {
    expect(refundRows([], customers, [move('m1', 'a', 15, { kind: 'refund' })])).toEqual([
      {
        moveId: 'm1',
        jobId: 'a',
        number: null,
        name: 'Customer',
        amount: 15,
        method: 'cash',
        reference: '',
        date: '2026-01-03',
      },
    ]);
  });
});

describe('collectionsBetween', () => {
  const payments = [
    payment('p1', 'a', 100, '2026-02-01'),
    payment('p2', 'a', 50, '2026-02-07'),
    payment('p3', 'a', 70, '2026-02-08'),
  ];
  const refunds = [move('m1', 'a', 20, { kind: 'refund', method: 'cash', date: '2026-02-05' })];

  it('totals receipts and refunds inside the range, both ends included', () => {
    const totals = collectionsBetween(payments, '2026-02-01', '2026-02-07', refunds);

    expect(totals).toMatchObject({ receiptCount: 2, refundCount: 1, receipts: 150, refunds: 20, net: 130 });
    expect(totals.byMethod[0]).toMatchObject({ id: 'cash', receipts: 150, refunds: 20, net: 130 });
  });

  it('leaves out days outside the range', () => {
    const totals = collectionsBetween(payments, '2026-02-01', '2026-02-07', refunds);

    expect(totals.receiptCount).toBe(2);
    expect(totals.receipts).toBe(150);
  });
});

describe('pastDayDeleteNote', () => {
  it('names the past day before a delete', () => {
    expect(pastDayDeleteNote('receipt', '2026-12-07', '2026-12-10')).toBe(
      'This receipt is dated Mon, Dec 7. Deleting it changes the Cash-up total for that past day. ',
    );
    expect(pastDayDeleteNote('refund', '2026-12-07', '2026-12-10')).toBe(
      'This refund is dated Mon, Dec 7. Deleting it changes the Cash-up total for that past day. ',
    );
  });

  it('says nothing for today or a later day', () => {
    expect(pastDayDeleteNote('receipt', '2026-12-10', '2026-12-10')).toBe('');
    expect(pastDayDeleteNote('refund', '2026-12-11', '2026-12-10')).toBe('');
    expect(pastDayDeleteNote('refund', '', '2026-12-10')).toBe('');
  });
});

describe('jobDeletePastDaysNote', () => {
  it('names each past day a work order delete would rewrite', () => {
    const payments = [
      payment('p1', 'a', 100, '2026-12-07'),
      payment('p2', 'a', 50, '2026-12-09'),
      payment('p3', 'b', 20, '2026-12-05'),
      payment('p4', 'a', 30, '2026-12-10'),
    ];
    const refunds = [move('m1', 'a', 10, { kind: 'refund', date: '2026-12-07' })];

    expect(jobDeletePastDaysNote('a', payments, refunds, '2026-12-10')).toBe(
      'This work order has records dated Mon, Dec 7 and Wed, Dec 9. Deleting it changes the Cash-up totals for those past days. ',
    );
  });

  it('speaks of one past day in the singular', () => {
    expect(jobDeletePastDaysNote('a', [payment('p1', 'a', 100, '2026-12-07')], [], '2026-12-10')).toBe(
      'This work order has records dated Mon, Dec 7. Deleting it changes the Cash-up total for that past day. ',
    );
  });

  it('says nothing for today or a later day', () => {
    expect(
      jobDeletePastDaysNote('a', [payment('p1', 'a', 100, '2026-12-10')], [], '2026-12-10'),
    ).toBe('');
    expect(
      jobDeletePastDaysNote('a', [payment('p1', 'a', 100, '2026-12-11')], [], '2026-12-10'),
    ).toBe('');
  });
});

const dayClose = (date: string, countedCash: number, extra: Partial<DayClose> = {}): DayClose => ({
  id: `dc-${date}`,
  date,
  countedCash,
  expectedCash: countedCash,
  expectedGcash: 0,
  expectedMaya: 0,
  expectedBank: 0,
  expectedTotal: countedCash,
  variance: 0,
  note: '',
  closedAt: `${date}T21:00:00.000Z`,
  ...extra,
});

const money = (value: number) => `₱${value.toFixed(2)}`;

describe('pastDaySaveNote', () => {
  it('names the past day before money is added to it', () => {
    expect(pastDaySaveNote('receipt', '2026-12-07', '2026-12-10')).toBe(
      'This receipt is dated Mon, Dec 7. Saving it changes the Cash-up total for that past day. ',
    );
    expect(pastDaySaveNote('refund', '2026-12-07', '2026-12-10')).toBe(
      'This refund is dated Mon, Dec 7. Saving it changes the Cash-up total for that past day. ',
    );
  });

  it('adds the counted cash when the past day has a count on record', () => {
    expect(
      pastDaySaveNote('receipt', '2026-12-07', '2026-12-10', {
        money,
        closes: [dayClose('2026-12-07', 3200)],
      }),
    ).toBe(
      'This receipt is dated Mon, Dec 7. Saving it changes the Cash-up total for that past day. That day was closed with ₱3200.00 counted. ',
    );
  });

  it('says nothing for today or a later day', () => {
    expect(pastDaySaveNote('receipt', '2026-12-10', '2026-12-10')).toBe('');
    expect(pastDaySaveNote('refund', '2026-12-11', '2026-12-10')).toBe('');
    expect(pastDaySaveNote('refund', '', '2026-12-10')).toBe('');
  });
});

describe('closedDaysDroppedNote', () => {
  it('names the single closed day a replace drops', () => {
    expect(closedDaysDroppedNote([dayClose('2026-12-06', 3200)])).toBe(
      'This also drops the closed day Sun, Dec 6 and its counted cash. ',
    );
  });

  it('counts the closed days and names the first three', () => {
    expect(
      closedDaysDroppedNote([
        dayClose('2026-12-06', 100),
        dayClose('2026-12-07', 200),
        dayClose('2026-12-08', 300),
        dayClose('2026-12-09', 400),
        dayClose('2026-12-07', 500, { reopenedAt: '2026-12-07T22:00:00.000Z' }),
      ]),
    ).toBe(
      'This also drops 4 closed days and their counted cash: Sun, Dec 6, Mon, Dec 7 and 2 more days. ',
    );
  });

  it('says nothing when no day was closed', () => {
    expect(closedDaysDroppedNote([])).toBe('');
  });
});

describe('pastMoneyDays', () => {
  it('adds up what came in and what went out for each past day', () => {
    const payments = [
      payment('p1', 'a', 100.5, '2026-12-07'),
      payment('p2', 'b', 50.25, '2026-12-07'),
      payment('p3', 'a', 20, '2026-12-10'),
    ];
    const refunds = [
      move('m1', 'a', 5, { kind: 'refund', date: '2026-12-07' }),
      move('m2', 'b', 7, { toJobId: 'a', date: '2026-12-08' }),
    ];

    expect(pastMoneyDays(payments, refunds, '2026-12-10')).toEqual([
      { date: '2026-12-07', taken: 150.75, refunded: 5 },
    ]);
  });

  it('marks a past day that is closed and ignores a reopened count', () => {
    const payments = [payment('p1', 'a', 10, '2026-12-07')];

    expect(
      pastMoneyDays(payments, [], '2026-12-10', [dayClose('2026-12-07', 3200)]),
    ).toEqual([{ date: '2026-12-07', taken: 10, refunded: 0, countedCash: 3200 }]);
    expect(
      pastMoneyDays(payments, [], '2026-12-10', [
        dayClose('2026-12-07', 3200, { reopenedAt: '2026-12-07T22:00:00.000Z' }),
      ]),
    ).toEqual([{ date: '2026-12-07', taken: 10, refunded: 0 }]);
  });
});

describe('the day total a restore writes', () => {
  const money = (value: number) => `₱${value.toFixed(2)}`;

  it('takes the refunds off what came in', () => {
    expect(dayMoneyTotal({ date: '2026-12-07', taken: 150.75, refunded: 5 })).toBe(145.75);
    expect(dayMoneyTotal({ date: '2026-12-07', taken: 0.3, refunded: 0.1 })).toBe(0.2);
  });

  it('reads a day that holds no money as zero', () => {
    expect(dayMoneyTotal()).toBe(0);
  });

  it('says the total before the restore and the total after', () => {
    expect(
      restoredDayDetail(
        { date: '2026-12-07', taken: 100, refunded: 0 },
        { date: '2026-12-07', taken: 110, refunded: 5 },
        money,
      ),
    ).toBe('Backup restored; the total went from ₱100.00 to ₱105.00');
  });

  it('reads a day the restore removes or adds as zero on that side', () => {
    const day = { date: '2026-12-07', taken: 40, refunded: 0 };

    expect(restoredDayDetail(day, undefined, money)).toBe(
      'Backup restored; the total went from ₱40.00 to ₱0.00',
    );
    expect(restoredDayDetail(undefined, day, money)).toBe(
      'Backup restored; the total went from ₱0.00 to ₱40.00',
    );
  });
});

describe('moneyHistoryDaysNote with amounts and counts', () => {
  it('names each past day with its money and its count', () => {
    const payments = [payment('p1', 'a', 540, '2026-12-06')];
    const refunds = [move('m1', 'a', 90, { kind: 'refund', date: '2026-12-06' })];

    expect(
      moneyHistoryDaysNote(payments, refunds, '2026-12-10', {
        money,
        closes: [dayClose('2026-12-06', 3200)],
      }),
    ).toBe(
      'The shop has money records dated Sun, Dec 6 (₱540.00 taken, ₱90.00 refunded, closed with ₱3200.00 counted). This changes the Cash-up total for that past day. ',
    );
  });
});

describe('incomingMoneyDaysNote extras', () => {
  it('adds the shop days the incoming data does not have', () => {
    expect(
      incomingMoneyDaysNote(
        [payment('p1', 'a', 100, '2026-11-20')],
        [],
        '2026-12-10',
        'This backup',
        { missingDays: ['2026-12-08', '2026-12-09'] },
      ),
    ).toBe(
      'This backup has money records dated Fri, Nov 20. Restoring it changes the Cash-up total for that past day. The shop has totals for Tue, Dec 8 and Wed, Dec 9 that this data does not have. Those totals are removed too. ',
    );
  });

  it('names the missing shop day alone when the incoming data holds no past money', () => {
    expect(
      incomingMoneyDaysNote([], [], '2026-12-10', 'This snapshot', {
        missingDays: ['2026-12-08'],
      }),
    ).toBe(
      'The shop has totals for Tue, Dec 8 that this data does not have. That total is removed too. ',
    );
  });
});

describe('moneyHistoryDaysNote', () => {
  it('names every past day that holds a receipt or a refund', () => {
    const payments = [
      payment('p1', 'a', 100, '2026-12-07'),
      payment('p2', 'b', 50, '2026-12-03'),
      payment('p3', 'a', 20, '2026-12-10'),
      payment('p4', 'a', 10, '2026-12-12'),
    ];
    const refunds = [move('m1', 'a', 5, { kind: 'refund', date: '2026-12-08' })];

    expect(moneyHistoryDaysNote(payments, refunds, '2026-12-10')).toBe(
      'The shop has money records dated Thu, Dec 3, Mon, Dec 7 and Tue, Dec 8. This changes the Cash-up totals for those past days. ',
    );
  });

  it('speaks of one past day in the singular', () => {
    expect(
      moneyHistoryDaysNote([payment('p1', 'a', 10, '2026-12-07')], [], '2026-12-10'),
    ).toBe(
      'The shop has money records dated Mon, Dec 7. This changes the Cash-up total for that past day. ',
    );
  });

  it('ignores today, later days, empty dates and credit transfers', () => {
    const payments = [
      payment('p1', 'a', 10, '2026-12-10'),
      payment('p2', 'a', 10, '2026-12-11'),
      payment('p3', 'a', 10, ''),
    ];
    const transfer = move('m1', 'a', 5, { toJobId: 'b', date: '2026-12-05' });

    expect(moneyHistoryDaysNote(payments, [transfer], '2026-12-10')).toBe('');
  });
});

describe('incomingMoneyDaysNote', () => {
  it('names each past day the incoming records hold', () => {
    const payments = [
      payment('p1', 'a', 100, '2026-11-20'),
      payment('p2', 'b', 50, '2026-11-25'),
    ];

    expect(incomingMoneyDaysNote(payments, [], '2026-12-10', 'This backup')).toBe(
      'This backup has money records dated Fri, Nov 20 and Wed, Nov 25. Restoring it changes the Cash-up totals for those past days. ',
    );
  });

  it('speaks of one past day in the singular and names a snapshot', () => {
    expect(
      incomingMoneyDaysNote(
        [payment('p1', 'a', 10, '2026-11-20')],
        [],
        '2026-12-10',
        'This snapshot',
      ),
    ).toBe(
      'This snapshot has money records dated Fri, Nov 20. Restoring it changes the Cash-up total for that past day. ',
    );
  });

  it('says nothing when the incoming records hold no past day', () => {
    const payments = [payment('p1', 'a', 10, '2026-12-10'), payment('p2', 'a', 10, '2026-12-11')];
    const transfer = move('m1', 'a', 5, { toJobId: 'b', date: '2026-12-05' });

    expect(incomingMoneyDaysNote(payments, [transfer], '2026-12-10')).toBe('');
    expect(incomingMoneyDaysNote([], [], '2026-12-10')).toBe('');
  });
});

describe('migratedMoneyNotice', () => {
  it('names the old day the upgrade wrote a receipt on', () => {
    expect(migratedMoneyNotice(['2026-12-07'])).toBe(
      'Older paid work orders became cash receipts dated Mon, Dec 7. Check the Cash-up total for that past day.',
    );
    expect(migratedMoneyNotice(['2026-12-07', '2026-12-09'])).toBe(
      'Older paid work orders became cash receipts dated Mon, Dec 7 and Wed, Dec 9. Check the Cash-up totals for those past days.',
    );
  });

  it('says nothing when no old receipt was written', () => {
    expect(migratedMoneyNotice([])).toBe('');
  });
});

describe('refundNeedsReference', () => {
  it('asks for a reference only from the large refund limit up', () => {
    expect(refundNeedsReference(999.99)).toBe(false);
    expect(refundNeedsReference(1000)).toBe(true);
    expect(refundNeedsReference(Number.NaN)).toBe(false);
  });
});

describe('fundingMethod', () => {
  it('names the method of the newest receipt on the work order', () => {
    const payments = [
      { ...payment('p1', 'a', 50, '2026-01-02'), method: 'cash' as const },
      { ...payment('p2', 'a', 50, '2026-01-05'), method: 'gcash' as const },
    ];

    expect(fundingMethod(payments, 'a')).toBe('gcash');
  });

  it('falls back to cash when the work order took no money', () => {
    expect(fundingMethod([], 'a')).toBe('cash');
  });
});

describe('jobPaymentTotals', () => {
  it('adds no tax to a tax-exempt work order', () => {
    const totals = jobPaymentTotals({ ...job('a', 100), taxExempt: true }, [], 0.1);

    expect(totals).toMatchObject({ total: 100, balance: 100, status: 'unpaid' });
  });

  it('carries an overpayment as credit', () => {
    const totals = jobPaymentTotals(job('a', 100), [payment('p1', 'a', 120)], 0);

    expect(totals).toMatchObject({
      total: 100,
      paid: 120,
      balance: -20,
      credit: 20,
      status: 'paid',
    });
  });

  it('moves credit to another job and settles the source', () => {
    const source = job('a', 100);
    const target = job('b', 80, 1001);
    const payments = [payment('p1', 'a', 120)];
    const transfer = move('m1', 'a', 20, { toJobId: 'b' });

    expect(jobPaymentTotals(source, payments, 0, [transfer])).toMatchObject({
      paid: 100,
      balance: 0,
      credit: 0,
      status: 'paid',
    });
    expect(jobPaymentTotals(target, payments, 0, [transfer])).toMatchObject({
      paid: 20,
      balance: 60,
      credit: 0,
      status: 'partial',
    });
  });

  it('keeps the unused part of a partial credit move as credit', () => {
    const source = job('a', 100);
    const payments = [payment('p1', 'a', 120)];

    const totals = jobPaymentTotals(source, payments, 0, [
      move('m1', 'a', 5, { toJobId: 'b' }),
    ]);

    expect(totals).toMatchObject({ paid: 115, balance: -15, credit: 15 });
  });

  it('clears credit when it is refunded', () => {
    const source = job('a', 100);
    const payments = [payment('p1', 'a', 120)];
    const refund = move('m1', 'a', 20, { kind: 'refund', method: 'cash' });

    expect(jobPaymentTotals(source, payments, 0, [refund])).toMatchObject({
      paid: 100,
      balance: 0,
      credit: 0,
      status: 'paid',
    });
  });
});

describe('collectionsOn', () => {
  const payments = [payment('p1', 'a', 120)];
  const transfer = move('m1', 'a', 20, { toJobId: 'b' });

  it('does not treat a credit transfer as cash', () => {
    const paymentDay = collectionsOn(payments, '2026-01-02', [transfer]);
    const transferDay = collectionsOn(payments, '2026-01-03', [transfer]);

    expect(paymentDay.total).toBe(120);
    expect(transferDay).toMatchObject({ count: 0, refundCount: 0, total: 0 });
    expect(transferDay.byMethod.every((method) => method.amount === 0)).toBe(true);
  });

  it('subtracts a refund from that day and its method', () => {
    const refund = move('m2', 'a', 20, { kind: 'refund', method: 'cash' });
    const day = collectionsOn(payments, '2026-01-03', [refund]);

    expect(day).toMatchObject({
      count: 0,
      refundCount: 1,
      receiptTotal: 0,
      refundTotal: 20,
      total: -20,
    });
    expect(day.byMethod.find((method) => method.id === 'cash')).toMatchObject({
      count: 0,
      refunds: 1,
      amount: -20,
    });
  });
});

describe('paymentDeleteShortfall', () => {
  it('refuses to delete the receipt that funded credit moved to another job', () => {
    const source = job('a', 100);
    const payments = [payment('p1', 'a', 120)];
    const transfer = move('m1', 'a', 20, { toJobId: 'b' });

    expect(paymentDeleteShortfall(source, payments, payments[0], 0, [transfer])).toBe(20);
  });

  it('refuses to delete the receipt that funded a refund', () => {
    const source = job('a', 100);
    const payments = [payment('p1', 'a', 120)];
    const refund = move('m1', 'a', 20, { kind: 'refund', method: 'cash' });

    expect(paymentDeleteShortfall(source, payments, payments[0], 0, [refund])).toBe(20);
  });

  it('allows the delete while another receipt still covers the credit', () => {
    const source = job('a', 100);
    const payments = [payment('p1', 'a', 120), payment('p2', 'a', 50, '2026-01-04')];
    const transfer = move('m1', 'a', 20, { toJobId: 'b' });

    expect(paymentDeleteShortfall(source, payments, payments[0], 0, [transfer])).toBe(0);
  });

  it('allows deleting a receipt when no credit has moved', () => {
    const source = job('a', 100);
    const payments = [payment('p1', 'a', 40)];

    expect(paymentDeleteShortfall(source, payments, payments[0], 0)).toBe(0);
  });
});

describe('editCreditHandback', () => {
  const written = { ...job('a', 100), taxRate: 0.0825 };
  const payments = [payment('p1', 'a', 120)];
  const refund = move('m1', 'a', 11.75, { kind: 'refund', method: 'cash' });

  it('holds back the credit a lower rate would hand back after a refund', () => {
    expect(creditSentAway([refund], 'a')).toBe(11.75);
    expect(jobPaymentTotals(written, payments, 0, [refund])).toMatchObject({
      paid: 108.25,
      balance: 0,
      credit: 0,
      status: 'paid',
    });

    const requoted = { ...written, taxRate: 0.05 };

    expect(editCreditHandback(written, requoted, payments, 0, [refund])).toBe(3.25);
    expect(jobPaymentTotals(requoted, payments, 0, [refund]).credit).toBe(3.25);
  });

  it('holds back the credit a cheaper line would hand back after a refund', () => {
    const cheaper = {
      ...written,
      items: [{ ...written.items[0], unitPrice: 50 }],
    };

    expect(jobPaymentTotals(cheaper, payments, 0, [refund])).toMatchObject({
      total: 54.13,
      paid: 108.25,
      credit: 54.12,
      status: 'paid',
    });
    expect(editCreditHandback(written, cheaper, payments, 0, [refund])).toBe(54.12);
  });

  it('holds back the credit a cheaper line would hand back after a transfer', () => {
    const transfer = move('m1', 'a', 11.75, { toJobId: 'b' });
    const cheaper = {
      ...written,
      items: [{ ...written.items[0], unitPrice: 80 }],
    };

    expect(editCreditHandback(written, cheaper, payments, 0, [transfer])).toBe(21.65);
  });

  it('allows a line edit that raises the total past what already moved', () => {
    const dearer = {
      ...written,
      items: [{ ...written.items[0], unitPrice: 150 }],
    };

    expect(editCreditHandback(written, dearer, payments, 0, [refund])).toBe(0);
  });

  it('allows an edit when no credit has moved off the job', () => {
    expect(editCreditHandback(written, { ...written, taxRate: 0.05 }, payments, 0)).toBe(0);
  });

  it('allows a re-quote that raises the total past what already moved', () => {
    expect(editCreditHandback(written, { ...written, taxRate: 0.1 }, payments, 0, [refund])).toBe(
      0,
    );
  });

  it('counts only the new credit when the job already carried credit', () => {
    const paid = { ...job('a', 100), taxRate: 0 };
    const receipts = [payment('p1', 'a', 300)];
    const refunded = move('m1', 'a', 50, { kind: 'refund', method: 'cash' });
    const cheaper = { ...paid, items: [{ ...paid.items[0], unitPrice: 90 }] };

    expect(jobPaymentTotals(paid, receipts, 0, [refunded]).credit).toBe(150);
    expect(editCreditHandback(paid, cheaper, receipts, 0, [refunded])).toBe(10);
    expect(editCreditHandback(paid, { ...paid, notes: 'Edited' }, receipts, 0, [refunded])).toBe(
      0,
    );
  });
});

describe('jobHeldMoney', () => {
  it('names the receipts and refunds a delete would erase', () => {
    const held = jobHeldMoney(
      'a',
      [payment('p1', 'a', 120), payment('p2', 'a', 60.5, '2026-01-04'), payment('p3', 'b', 50)],
      [move('m1', 'a', 20, { kind: 'refund', method: 'cash' })],
    );

    expect(held).toEqual({
      receipts: 180.5,
      receiptCount: 2,
      refunds: 20,
      refundCount: 1,
      transfers: 0,
      transferCount: 0,
      held: true,
    });
  });

  it('counts credit moved to or from the job in both directions', () => {
    const held = jobHeldMoney('a', [], [
      move('m1', 'a', 30, { toJobId: 'b' }),
      move('m2', 'b', 10, { toJobId: 'a' }),
    ]);

    expect(held).toMatchObject({ transfers: 40, transferCount: 2, held: true });
  });

  it('reports no money on a work order with no records', () => {
    expect(jobHeldMoney('a', [payment('p1', 'b', 50)], [])).toEqual({
      receipts: 0,
      receiptCount: 0,
      refunds: 0,
      refundCount: 0,
      transfers: 0,
      transferCount: 0,
      held: false,
    });
  });
});

describe('collectionDays', () => {
  it('nets refunds into the day total', () => {
    const days = collectionDays(
      [payment('p1', 'a', 120, '2026-01-02')],
      [move('m1', 'a', 20, { kind: 'refund', method: 'cash' })],
    );

    expect(days).toHaveLength(2);
    expect(days[0]).toMatchObject({ date: '2026-01-03', total: -20, count: 0, refunds: 1 });
    expect(days[1]).toMatchObject({ date: '2026-01-02', total: 120, count: 1, refunds: 0 });
  });
});
