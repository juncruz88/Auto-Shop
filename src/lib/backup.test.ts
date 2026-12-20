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
    expect(preview.state.shopCosts).toEqual([]);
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

  it('restores the BIR details and filed returns', () => {
    const raw = fixture() as unknown as Record<string, unknown>;
    raw.taxProfile = {
      registeredName: 'Cruz Auto',
      tin: '123-456-789-00000',
      rdo: '049',
      address: '12 Rizal St, Cebu',
      regime: 'vat',
      hasEmployees: true,
      withholdsExpanded: false,
      mixedIncome: false,
      vatInclusive: false,
    };
    raw.taxFilings = [
      {
        id: 'fr-1',
        form: '2550Q',
        year: 2026,
        period: 'Q1',
        filedOn: '2026-04-27',
        reference: 'EB-1',
        amount: 1200,
        note: '',
      },
      { id: 'fr-2', form: '2550Q', year: 2026, period: 'Q1', filedOn: '2026-04-28' },
      { id: 'fr-3', form: '2550Q', year: 2026, period: 'Q2', filedOn: 'bad' },
    ];

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.state.taxProfile).toMatchObject({
      registeredName: 'Cruz Auto',
      tin: '123-456-789-00000',
      rdo: '049',
      regime: 'vat',
      hasEmployees: true,
      vatInclusive: false,
    });
    expect(preview.state.taxFilings).toHaveLength(1);
    expect(preview.state.taxFilings?.[0]).toMatchObject({
      form: '2550Q',
      period: 'Q1',
      reference: 'EB-1',
    });
  });

  it('keeps part costs and the cost frozen on a work order line', () => {
    const raw = fixture();
    (raw.items[0] as { cost?: number }).cost = 210;
    (raw.items[1] as { cost?: number }).cost = 999;
    (raw.jobs[0].items[0] as { unitCost?: number }).unitCost = 190;
    raw.jobs[0].items.push({
      id: 'line-2',
      itemId: 'part-1',
      kind: 'part',
      description: 'No cost part',
      qty: 1,
      unitPrice: 350,
    });

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.state.items[0].cost).toBe(210);
    expect(preview.state.items[1].cost).toBeUndefined();
    expect(preview.state.jobs[0].items[0].unitCost).toBe(190);
    expect(preview.state.jobs[0].items[1].unitCost).toBeUndefined();
  });

  it('drops a bad cost instead of trusting it', () => {
    const raw = fixture();
    (raw.items[0] as { cost?: number }).cost = -50;
    (raw.jobs[0].items[0] as { unitCost?: number }).unitCost = -10;

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.state.items[0].cost).toBeUndefined();
    expect(preview.state.jobs[0].items[0].unitCost).toBeUndefined();
  });

  it('uses default BIR details for an older backup without them', () => {
    const preview = readBackup(backup(fixture()), FALLBACK);

    expect(preview.state.taxProfile).toMatchObject({
      regime: 'non-vat-graduated',
      hasEmployees: false,
      withholdsExpanded: false,
    });
    expect(preview.state.taxFilings).toEqual([]);
  });

  it('restores monthly shop costs and skips broken or duplicate months', () => {
    const raw = fixture() as unknown as Record<string, unknown>;
    raw.shopCosts = [
      { month: '2026-02', rent: 1200, wages: 800, utilities: 250, supplies: 100 },
      { month: '2026-02', rent: 50, wages: 0, utilities: 0, supplies: 0 },
      { month: 'bad', rent: 50 },
      { month: '2026-03', rent: -5, wages: 100, utilities: 10, supplies: '' },
      'nonsense',
    ];

    const preview = readBackup(backup(raw), FALLBACK);

    expect(preview.notes).toEqual(['3 shop cost months skipped']);
    expect(preview.state.shopCosts).toEqual([
      { month: '2026-02', rent: 1200, wages: 800, utilities: 250, supplies: 100 },
      { month: '2026-03', rent: 0, wages: 100, utilities: 10, supplies: 0 },
    ]);
  });
});
