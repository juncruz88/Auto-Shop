import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../apps/manong-tom-taxi/index.html', import.meta.url), 'utf8');
const modelSource = html.match(/\/\* MTT_MODEL_BEGIN \*\/([\s\S]*?)\/\* MTT_MODEL_END \*\//)?.[1];
if (!modelSource) throw new Error('The Manong Tom Taxi model block is missing');

const model = new Function(
  `${modelSource}
  return {
    parseCentavos,
    centsToPeso,
    parseBasisPoints,
    bpToPercent,
    migrateLocalData,
    mergeLocalWithRemote,
    sumCentavos,
    settlementShares
  };`,
)();

const emptyRecords = () => ({
  vehicle: [],
  driver: [],
  assignment: [],
  trip: [],
  expense: [],
  maintenance: [],
  settlement: [],
});

const localFixture = () => ({
  vehicle: [{ id: 1, type: 'Taxi', plate: 'ABC 123' }],
  driver: [{ id: 2, name: 'Ana' }],
  assignment: [
    {
      id: 3,
      driver: 'Ana',
      vehicle: 'ABC 123 · Taxi',
      payment: 'Percentage sharing',
      amount: '1000.50',
      percentage: '30',
    },
  ],
  trip: [{ id: 4, driver: 'Ana', vehicle: 'ABC 123 · Taxi', amount: '₱250.75' }],
  expense: [{ id: 5, vehicle: 'ABC 123 · Taxi', amount: '100' }],
  maintenance: [{ id: 6, vehicle: 'ABC 123 · Taxi', cost: '50.25' }],
  settlement: [{ id: 7, driver: 'Ana', amount: '200.10' }],
});

describe('Manong Tom Taxi money parsing', () => {
  it('converts peso text and percentage text to integers once', () => {
    expect(model.parseCentavos('₱1,234.56')).toBe(123456);
    expect(model.parseCentavos('0.05')).toBe(5);
    expect(model.parseBasisPoints('30%')).toBe(3000);
    expect(model.parseBasisPoints('0.5')).toBe(50);
  });

  it('rejects malformed and negative money', () => {
    expect(model.parseCentavos('12abc')).toBeNull();
    expect(model.parseCentavos('-1')).toBeNull();
    expect(model.parseCentavos('')).toBeNull();
    expect(model.parseBasisPoints('>100')).toBeNull();
    expect(model.parseBasisPoints('101')).toBeNull();
    expect(model.parseBasisPoints('-5')).toBeNull();
  });
});

describe('Manong Tom Taxi local migration', () => {
  it('adds stable references, ownership and centavos without changing legacy fields', () => {
    const records = localFixture();

    model.migrateLocalData(records, 'owner-1');

    expect(records.vehicle[0]).toMatchObject({
      id: 1,
      local_ref: '1',
      record_id: '1',
      owner_id: 'owner-1',
    });
    expect(records.driver[0]).toMatchObject({
      id: 2,
      local_ref: '2',
      record_id: '2',
      owner_id: 'owner-1',
    });
    expect(records.assignment[0]).toMatchObject({
      id: 3,
      local_ref: '3',
      record_id: '3',
      driver_ref: '2',
      vehicle_ref: '1',
      amount: '1000.50',
      amount_centavos: 100050,
      percentage: '30',
      driver_share_bp: 3000,
      needs_review: false,
    });
    expect(records.trip[0]).toMatchObject({
      amount: '₱250.75',
      amount_centavos: 25075,
      driver_ref: '2',
      vehicle_ref: '1',
      needs_review: false,
    });
    expect(records.expense[0]).toMatchObject({ amount: '100', amount_centavos: 10000 });
    expect(records.maintenance[0]).toMatchObject({ cost: '50.25', cost_centavos: 5025 });
    expect(records.settlement[0]).toMatchObject({ amount: '200.10', amount_centavos: 20010 });
  });

  it('quarantines invalid non-empty money and keeps it out of uploads', () => {
    const records = localFixture();
    records.trip[0].amount = 'twelve pesos';

    model.migrateLocalData(records, 'owner-1');

    expect(records.trip[0].amount_centavos).toBeNull();
    expect(records.trip[0].needs_review).toBe(true);
  });
});

describe('Manong Tom Taxi cloud merge', () => {
  it('keeps local-only rows and lets matching cloud rows win', () => {
    const local = emptyRecords();
    local.trip = [
      { local_ref: 'local-only', amount_centavos: 100 },
      { local_ref: 'shared', amount_centavos: 100 },
    ];
    const remote = emptyRecords();
    remote.trip = [
      { local_ref: 'shared', amount_centavos: 200 },
      { local_ref: 'cloud-only', amount_centavos: 300 },
    ];

    const merged = model.mergeLocalWithRemote(local, remote);

    expect(merged.trip.map((row) => row.local_ref)).toEqual(['shared', 'cloud-only', 'local-only']);
    expect(merged.trip[0].amount_centavos).toBe(200);
    expect(merged.trip[2].amount_centavos).toBe(100);
  });

  it('does not discard an invalid local-only record', () => {
    const local = emptyRecords();
    local.trip = [{ local_ref: 'invalid', amount_centavos: null, needs_review: true }];
    const remote = emptyRecords();

    const merged = model.mergeLocalWithRemote(local, remote);

    expect(merged.trip).toHaveLength(1);
    expect(merged.trip[0].needs_review).toBe(true);
  });
});

describe('Manong Tom Taxi settlement in centavos', () => {
  it('computes percentage sharing without floating-point pesos', () => {
    const result = model.settlementShares(
      [{ amount_centavos: 10000 }],
      { payment: 'Percentage sharing', driver_share_bp: 3000, amount_centavos: 0 },
      [{ amount_centavos: 1000 }],
      '2026-12-01',
      '2026-12-02',
    );

    expect(result).toMatchObject({
      gross: 10000,
      driverShare: 3000,
      operatorShare: 7000,
      already: 1000,
      balance: 2000,
    });
  });

  it('computes a daily boundary in centavos', () => {
    const result = model.settlementShares(
      [{ amount_centavos: 50000 }],
      { payment: 'Daily boundary', driver_share_bp: 0, amount_centavos: 20000 },
      [],
      '2026-12-01',
      '2026-12-02',
    );

    expect(result).toMatchObject({
      gross: 50000,
      driverShare: 10000,
      operatorShare: 40000,
      days: 2,
    });
  });
});
