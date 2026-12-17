import { describe, expect, it } from 'vitest';
import type { ShopSettings } from '../types';
import { readBackup } from './backup';

const FALLBACK: ShopSettings = { shopName: 'Fallback Shop', currency: 'PHP' };
const CREATED = '2026-01-02T03:04:05.000Z';

function fixture() {
  return {
    customers: [
      {
        id: 'c1',
        name: ' Ana Cruz ',
        phone: '0917 555 0100',
        email: 'ana@example.com',
        address: '1 Main Street',
        tin: ' 123-456-789-00000 ',
        notes: 'VIP',
        createdAt: CREATED,
      },
    ],
    vehicles: [
      {
        id: 'v1',
        customerId: 'c1',
        year: 2020,
        make: 'Toyota',
        model: 'Hilux',
        vin: 'VIN123',
        plate: 'ABC 123',
        mileage: 12_000,
      },
    ],
    items: [
      { id: 'part-1', kind: 'part', name: 'Oil filter', price: 350, sku: 'OF-1', stock: 4, reorderAt: 2 },
      { id: 'labor-1', kind: 'labor', name: 'Oil change labour', price: 500 },
    ],
    jobs: [
      {
        id: 'job-1',
        number: 1005,
        customerId: 'c1',
        vehicleId: 'v1',
        status: 'approved',
        technician: 'Rex',
        promisedAt: '2026-02-01',
        mileageIn: 12_000,
        notes: 'Customer waits',
        paid: false,
        createdAt: CREATED,
        items: [
          {
            id: 'line-1',
            itemId: 'part-1',
            kind: 'part',
            description: 'Oil filter',
            qty: 2,
            unitPrice: 350,
          },
        ],
      },
    ],
    payments: [] as Record<string, unknown>[],
    appointments: [
      {
        id: 'appt-1',
        customerId: 'c1',
        vehicleId: 'v1',
        service: 'Oil change',
        date: '2026-02-02',
        time: '09:30',
        durationMin: 45,
        status: 'scheduled',
        notes: '',
      },
    ],
    settings: { shopName: 'Test Shop', currency: 'USD' },
    nextJobNumber: 1006,
    taxRate: 0.1,
  };
}

function backup(state: unknown): string {
  return JSON.stringify({ app: 'ridgeline-autoshop', exportedAt: CREATED, state });
}

describe('readBackup', () => {
  it('normalises a valid wrapped backup', () => {
    const preview = readBackup(backup(fixture()), FALLBACK);

    expect(preview.notes).toEqual([]);
    expect(preview.state.customers[0].name).toBe('Ana Cruz');
    expect(preview.state.customers[0].phone).toBe('0917 555 0100');
    expect(preview.state.customers[0].tin).toBe('123-456-789-00000');
    expect(preview.state.vehicles[0].plate).toBe('ABC 123');
    expect(preview.state.items[0]).toMatchObject({
      kind: 'part',
      sku: 'OF-1',
      stock: 4,
      reorderAt: 2,
    });
    expect(preview.state.jobs[0].items[0].itemId).toBe('part-1');
    expect(preview.state.appointments[0].time).toBe('09:30');
    expect(preview.state.settings).toEqual({ shopName: 'Test Shop', currency: 'USD' });
    expect(preview.state.creditMoves).toEqual([]);
    expect(preview.state.nextJobNumber).toBe(1006);
    expect(preview.state.taxRate).toBe(0.1);
    expect(preview.state.jobs[0].taxRate).toBe(0.1);
  });

  it('accepts a bare state object', () => {
    const preview = readBackup(JSON.stringify(fixture()), FALLBACK);

    expect(preview.state.jobs).toHaveLength(1);
    expect(preview.state.customers).toHaveLength(1);
  });

  it('keeps a work order marked tax exempt', () => {
    const raw = fixture();
    (raw.jobs[0] as { taxExempt?: boolean }).taxExempt = true;

    expect(readBackup(backup(raw), FALLBACK).state.jobs[0].taxExempt).toBe(true);
  });

  it('keeps a complete discount and drops half of one', () => {
    const full = fixture();
    Object.assign(full.jobs[0] as object, { discountKind: 'senior', discountRate: 0.2 });
    expect(readBackup(backup(full), FALLBACK).state.jobs[0]).toMatchObject({
      discountKind: 'senior',
      discountRate: 0.2,
    });

    const half = fixture();
    Object.assign(half.jobs[0] as object, { discountKind: 'pwd' });
    const restored = readBackup(backup(half), FALLBACK).state.jobs[0];
    expect(restored.discountKind).toBeUndefined();
    expect(restored.discountRate).toBeUndefined();
  });

  it('keeps a comeback on a completed work order and drops a broken one', () => {
    const raw = fixture();
    raw.jobs[0].status = 'completed';
    Object.assign(raw.jobs[0] as object, {
      completedAt: '2026-01-05T10:00:00.000Z',
      comeback: { note: ' Brake noise came back ', loggedAt: '2026-01-18T09:00:00.000Z' },
    });

    expect(readBackup(backup(raw), FALLBACK).state.jobs[0].comeback).toEqual({
      note: 'Brake noise came back',
      loggedAt: '2026-01-18T09:00:00.000Z',
    });

    const open = fixture();
    Object.assign(open.jobs[0] as object, {
      comeback: { note: 'Brake noise came back', loggedAt: '2026-01-18T09:00:00.000Z' },
    });
    expect(readBackup(backup(open), FALLBACK).state.jobs[0].comeback).toBeUndefined();

    const broken = fixture();
    broken.jobs[0].status = 'completed';
    Object.assign(broken.jobs[0] as object, {
      comeback: { note: '   ', loggedAt: 'not-a-time' },
    });
    expect(readBackup(backup(broken), FALLBACK).state.jobs[0].comeback).toBeUndefined();
  });

  it('keeps a complete follow-up answer and drops a broken one', () => {
    const raw = fixture();
    raw.jobs[0].status = 'estimate';
    Object.assign(raw.jobs[0] as object, {
      followUp: { outcome: 'no-answer', date: '2026-01-05' },
    });

    expect(readBackup(backup(raw), FALLBACK).state.jobs[0].followUp).toEqual({
      outcome: 'no-answer',
      date: '2026-01-05',
    });

    const badOutcome = fixture();
    Object.assign(badOutcome.jobs[0] as object, {
      followUp: { outcome: 'maybe', date: '2026-01-05' },
    });
    expect(readBackup(backup(badOutcome), FALLBACK).state.jobs[0].followUp).toBeUndefined();

    const badDate = fixture();
    Object.assign(badDate.jobs[0] as object, {
      followUp: { outcome: 'yes', date: '01/05/2026' },
    });
    expect(readBackup(backup(badDate), FALLBACK).state.jobs[0].followUp).toBeUndefined();
  });

  it('keeps a supplier on a part and drops it from a service', () => {
    const raw = fixture();
    Object.assign(raw.items[0] as object, { supplier: ' ABC Parts ' });
    Object.assign(raw.items[1] as object, { supplier: 'Ignored' });

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.state.items[0].supplier).toBe('ABC Parts');
    expect(preview.state.items[1].supplier).toBeUndefined();
  });

  it('keeps valid work order photos, up to the limit, and drops broken ones', () => {
    const raw = fixture();
    const valid = Array.from({ length: 8 }, (_, index) => ({
      id: `p${index}`,
      dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      addedAt: '2026-01-10T09:00:00.000Z',
    }));
    Object.assign(raw.jobs[0] as object, {
      photos: [
        { id: 'bad-data', dataUrl: 'not-a-photo', addedAt: '2026-01-10T09:00:00.000Z' },
        { id: 'bad-time', dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', addedAt: 'never' },
        ...valid,
      ],
    });

    const photos = readBackup(backup(raw), FALLBACK).state.jobs[0].photos;

    expect(photos).toHaveLength(6);
    expect(photos?.map((photo) => photo.id)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
    expect(photos?.[0]).toEqual({
      id: 'p0',
      dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      addedAt: '2026-01-10T09:00:00.000Z',
    });

    expect(readBackup(backup(fixture()), FALLBACK).state.jobs[0].photos).toBeUndefined();
  });

  it('stops restoring photos once the phone photo storage limit is reached', () => {
    const raw = fixture();
    const big = `data:image/jpeg;base64,${'A'.repeat(399_000)}`;
    const extraJobs = Array.from({ length: 3 }, (_, index) => ({
      ...raw.jobs[0],
      id: `job-extra-${index}`,
      number: 1010 + index,
      photos: [{ id: `big-${index}`, dataUrl: big, addedAt: CREATED }],
    }));
    raw.jobs = [
      { ...raw.jobs[0], photos: [{ id: 'big-first', dataUrl: big, addedAt: CREATED }] },
      ...extraJobs,
    ] as typeof raw.jobs;

    const jobs = readBackup(backup(raw), FALLBACK).state.jobs;

    // Three photos fit (about 1.2 M characters); the fourth is left out.
    expect(jobs.map((job) => job.photos?.length ?? 0)).toEqual([1, 1, 1, 0]);
  });

  it('rejects JSON from another app', () => {
    expect(() =>
      readBackup(JSON.stringify({ app: 'other-shop', state: fixture() }), FALLBACK),
    ).toThrow(/different app/);
  });

  it('rejects malformed JSON', () => {
    expect(() => readBackup('{not json', FALLBACK)).toThrow(/not valid JSON/);
  });

  it('rejects objects that are not shop backups', () => {
    expect(() => readBackup(JSON.stringify({ app: 'ridgeline-autoshop' }), FALLBACK)).toThrow(
      /not a shop backup/,
    );
    expect(() =>
      readBackup(JSON.stringify({ app: 'ridgeline-autoshop', state: { customers: [] } }), FALLBACK),
    ).toThrow(/not a shop backup/);
  });

  it('rejects an oversized backup', () => {
    const oversized = fixture();
    oversized.customers = Array.from({ length: 20_001 }, () => ({})) as never;
    expect(() => readBackup(backup(oversized), FALLBACK)).toThrow(/too many records/);
  });

  it('repairs invalid references, enums, numbers, dates and settings', () => {
    const raw = fixture();

    raw.customers.push({ id: 'c1', name: 'Duplicate customer' } as never);
    raw.vehicles.push({
      id: 'v2',
      customerId: 'missing-customer',
      make: 'Ford',
      model: 'Focus',
    } as never);
    raw.items.push({
      id: 'part-2',
      kind: 'mystery',
      name: 'Air filter',
      price: -10,
      stock: -5,
      reorderAt: -3,
    } as never);
    raw.jobs.push({
      id: 'job-2',
      number: 1005,
      customerId: 'c1',
      vehicleId: 'v1',
      status: 'broken',
      technician: '',
      promisedAt: 'not-a-date',
      mileageIn: -50,
      notes: '',
      paid: 'yes',
      createdAt: 'not-a-date',
      items: [
        {
          id: 'line-2',
          itemId: 'missing-part',
          kind: 'part',
          description: 'Unknown part',
          qty: -2,
          unitPrice: -5,
        },
      ],
    } as never);
    raw.appointments.push({
      id: 'appt-2',
      customerId: 'c1',
      vehicleId: 'v1',
      service: '   ',
      date: 'bad',
      time: '99:99',
      durationMin: 1,
      status: 'bad',
      notes: '',
    } as never);
    raw.settings = { shopName: '   ', currency: 'XXX' };
    raw.nextJobNumber = 1;
    raw.taxRate = 9;

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.notes).toEqual([
      '1 customer skipped',
      '1 vehicle skipped',
      '1 appointment skipped',
    ]);
    expect(preview.state.customers).toHaveLength(1);
    expect(preview.state.vehicles).toHaveLength(1);
    expect(preview.state.appointments).toHaveLength(1);

    const repairedItem = preview.state.items.find((item) => item.id === 'part-2');
    expect(repairedItem).toMatchObject({ kind: 'labor', price: 0 });
    expect(repairedItem?.stock).toBeUndefined();

    const repairedJob = preview.state.jobs[1];
    expect(repairedJob.status).toBe('estimate');
    expect(repairedJob.mileageIn).toBe(0);
    expect(repairedJob.promisedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(repairedJob.createdAt))).toBe(false);
    expect(repairedJob.items[0].itemId).toBeUndefined();
    expect(repairedJob.items[0]).toMatchObject({ qty: 1, unitPrice: 0 });

    expect(preview.state.jobs.map((job) => job.number)).toEqual([1005, 1006]);
    expect(preview.state.nextJobNumber).toBe(1007);
    expect(preview.state.settings).toEqual(FALLBACK);
    expect(preview.state.taxRate).toBe(0.5);
    expect(preview.state.payments).toEqual([]);
  });

  it('restores payments and repairs bad ones', () => {
    const raw = fixture();
    raw.payments = [
      {
        id: 'pay-1',
        jobId: 'job-1',
        amount: 350,
        method: 'gcash',
        reference: 'GC-1',
        date: '2026-02-03',
        createdAt: CREATED,
      },
      { id: 'pay-2', jobId: 'missing-job', amount: 10, method: 'cash', date: '2026-02-03' },
      { id: 'pay-3', jobId: 'job-1', amount: 0, method: 'cash', date: '2026-02-03' },
      {
        id: 'pay-4',
        jobId: 'job-1',
        amount: 50,
        method: 'bitcoin',
        reference: '',
        date: 'bad',
        createdAt: CREATED,
      },
    ];

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.notes).toEqual(['2 payments skipped']);
    expect(preview.state.payments).toHaveLength(2);
    expect(preview.state.payments[0]).toMatchObject({
      id: 'pay-1',
      jobId: 'job-1',
      amount: 350,
      method: 'gcash',
      reference: 'GC-1',
      date: '2026-02-03',
    });
    expect(preview.state.payments[1]).toMatchObject({ method: 'cash', reference: '' });
    expect(preview.state.payments[1].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('turns an old paid flag into a recorded payment', () => {
    const raw = fixture();
    raw.jobs[0].paid = true;

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.state.payments).toHaveLength(1);
    expect(preview.state.payments[0]).toMatchObject({
      jobId: 'job-1',
      amount: 770,
      method: 'cash',
    });
  });

  it('does not duplicate a legacy paid flag when payments exist', () => {
    const raw = fixture();
    raw.jobs[0].paid = true;
    raw.payments = [
      {
        id: 'pay-1',
        jobId: 'job-1',
        amount: 400,
        method: 'maya',
        reference: 'MY-9',
        date: '2026-02-03',
        createdAt: CREATED,
      },
    ];

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.state.payments).toHaveLength(1);
    expect(preview.state.payments[0].method).toBe('maya');
  });

  it('keeps every count recorded for a reopened day', () => {
    const raw = fixture();
    (raw as Record<string, unknown>).dayCloses = [
      {
        id: 'dc-1',
        date: '2026-02-03',
        countedCash: 90,
        expectedCash: 100,
        expectedGcash: 0,
        expectedMaya: 0,
        expectedBank: 0,
        expectedTotal: 100,
        variance: -10,
        note: 'First count',
        closedAt: '2026-02-03T18:00:00.000Z',
        reopenedAt: '2026-02-03T19:00:00.000Z',
      },
      {
        id: 'dc-2',
        date: '2026-02-03',
        countedCash: 98,
        expectedCash: 100,
        expectedGcash: 0,
        expectedMaya: 0,
        expectedBank: 0,
        expectedTotal: 100,
        variance: 0,
        note: 'Recount',
        closedAt: '2026-02-03T20:00:00.000Z',
      },
    ];

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.state.dayCloses).toHaveLength(2);
    expect(preview.state.dayCloses[0]).toMatchObject({
      id: 'dc-1',
      countedCash: 90,
      variance: -10,
      note: 'First count',
      reopenedAt: '2026-02-03T19:00:00.000Z',
    });
    expect(preview.state.dayCloses[1]).toMatchObject({ id: 'dc-2', countedCash: 98 });
    expect(preview.state.dayCloses[1].reopenedAt).toBeUndefined();
  });

  it('restores credit moves and skips ones that point nowhere', () => {
    const raw = fixture();
    raw.jobs.push({ ...raw.jobs[0], id: 'job-2', number: 1007, items: [] } as never);
    (raw as Record<string, unknown>).creditMoves = [
      {
        id: 'cm-1',
        fromJobId: 'job-1',
        toJobId: 'job-2',
        amount: 20,
        kind: 'transfer',
        reference: '',
        date: '2026-02-04',
        createdAt: CREATED,
      },
      {
        id: 'cm-2',
        fromJobId: 'job-1',
        amount: 5,
        kind: 'refund',
        method: 'maya',
        reference: 'R-1',
        date: '2026-02-04',
        createdAt: CREATED,
      },
      { id: 'cm-3', fromJobId: 'job-1', toJobId: 'job-1', amount: 5, kind: 'transfer' },
      { id: 'cm-4', fromJobId: 'missing', amount: 5, kind: 'refund' },
      { id: 'cm-5', fromJobId: 'job-1', amount: 0, kind: 'refund' },
    ];

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.notes).toEqual(['3 credit movements skipped']);
    expect(preview.state.creditMoves).toHaveLength(2);
    expect(preview.state.creditMoves[0]).toMatchObject({
      id: 'cm-1',
      fromJobId: 'job-1',
      toJobId: 'job-2',
      amount: 20,
      kind: 'transfer',
      date: '2026-02-04',
    });
    expect(preview.state.creditMoves[1]).toMatchObject({
      id: 'cm-2',
      kind: 'refund',
      method: 'maya',
    });
    expect(preview.state.creditMoves[1].toJobId).toBeUndefined();
  });

  it('restores shop expenses and repairs bad ones', () => {
    const raw = fixture();
    (raw as Record<string, unknown>).expenses = [
      {
        id: 'exp-1',
        date: '2026-02-03',
        category: 'utilities',
        description: ' Electric bill ',
        amount: 1250.5,
        createdAt: CREATED,
      },
      { id: 'exp-2', date: 'bad', category: 'rent', description: 'Rent', amount: 800 },
      { id: 'exp-3', date: '2026-02-03', category: 'utilities', description: '  ', amount: 100 },
      { id: 'exp-4', date: '2026-02-04', category: 'mystery', description: 'Other cost', amount: 50 },
    ];

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.notes).toEqual(['2 expenses skipped']);
    expect(preview.state.expenses).toHaveLength(2);
    expect(preview.state.expenses?.[0]).toMatchObject({
      id: 'exp-1',
      date: '2026-02-03',
      category: 'utilities',
      description: 'Electric bill',
      amount: 1250.5,
    });
    expect(preview.state.expenses?.[1]).toMatchObject({
      id: 'exp-4',
      category: 'other',
      amount: 50,
    });
  });

  it('restores reminders and skips bad ones', () => {
    const raw = fixture();
    (raw as Record<string, unknown>).reminders = [
      {
        id: 'rem-1',
        customerId: 'c1',
        vehicleId: 'v1',
        dueDate: '2026-03-01',
        note: ' Call about oil ',
        createdAt: CREATED,
      },
      { id: 'rem-2', customerId: 'c1', dueDate: 'bad', note: 'No date' },
      { id: 'rem-3', customerId: 'missing', dueDate: '2026-03-02', note: 'No customer' },
      { id: 'rem-4', customerId: 'c1', dueDate: '2026-03-03', note: '   ' },
      {
        id: 'rem-5',
        customerId: 'c1',
        vehicleId: 'missing',
        dueDate: '2026-03-04',
        note: 'Whole customer',
        createdAt: CREATED,
      },
    ];

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.notes).toEqual(['3 reminders skipped']);
    expect(preview.state.reminders).toHaveLength(2);
    expect(preview.state.reminders?.[0]).toMatchObject({
      id: 'rem-1',
      customerId: 'c1',
      vehicleId: 'v1',
      dueDate: '2026-03-01',
      note: 'Call about oil',
    });
    expect(preview.state.reminders?.[1]).toMatchObject({
      id: 'rem-5',
      customerId: 'c1',
      dueDate: '2026-03-04',
      note: 'Whole customer',
    });
    expect(preview.state.reminders?.[1].vehicleId).toBeUndefined();
  });
});
