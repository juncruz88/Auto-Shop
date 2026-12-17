import { describe, expect, it } from 'vitest';
import type { AppState, CreditMove, DayClose, Job, JobPhoto, Payment } from '../types';
import { mergeAdded, mergeBackup } from './merge';

const CREATED = '2026-01-02T03:04:05.000Z';

function job(id: string, number: number, extra: Partial<Job> = {}): Job {
  return {
    id,
    number,
    customerId: 'cust-1',
    vehicleId: 'veh-1',
    status: 'approved',
    technician: '',
    promisedAt: '2026-02-01',
    mileageIn: 0,
    notes: '',
    createdAt: CREATED,
    items: [{ id: `line-${id}`, kind: 'labor', description: 'Work', qty: 1, unitPrice: 100 }],
    ...extra,
  };
}

function payment(id: string, jobId: string, date = '2026-01-03'): Payment {
  return {
    id,
    jobId,
    amount: 100,
    method: 'cash',
    reference: '',
    date,
    createdAt: `${date}T09:00:00.000Z`,
  };
}

function move(id: string, fromJobId: string, extra: Partial<CreditMove> = {}): CreditMove {
  return {
    id,
    fromJobId,
    amount: 20,
    kind: 'refund',
    reference: '',
    date: '2026-01-03',
    createdAt: '2026-01-03T09:00:00.000Z',
    ...extra,
  };
}

function close(date: string): DayClose {
  return {
    id: `close-${date}`,
    date,
    countedCash: 100,
    expectedCash: 100,
    expectedGcash: 0,
    expectedMaya: 0,
    expectedBank: 0,
    expectedTotal: 100,
    variance: 0,
    note: '',
    closedAt: `${date}T20:00:00.000Z`,
  };
}

function state(overrides: Partial<AppState> = {}): AppState {
  return {
    customers: [
      {
        id: 'cust-1',
        name: 'Ana Cruz',
        phone: '0917 000 0000',
        email: '',
        address: '',
        notes: '',
        createdAt: CREATED,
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
        plate: 'ABC 123',
        mileage: 45000,
      },
    ],
    items: [
      { id: 'part-1', kind: 'part', name: 'Oil filter', price: 350, stock: 4, sku: 'OF-1' },
    ],
    jobs: [job('a', 1044)],
    payments: [],
    creditMoves: [],
    dayCloses: [],
    appointments: [],
    settings: { shopName: 'This Shop', currency: 'PHP' },
    nextJobNumber: 1045,
    taxRate: 0.1,
    ...overrides,
  };
}

describe('mergeBackup', () => {
  it('adds records this phone does not have and keeps its own copies of shared ones', () => {
    const local = state({
      customers: [{ ...state().customers[0], name: 'Local Ana' }],
      jobs: [job('a', 1044)],
      payments: [payment('p1', 'a')],
      dayCloses: [close('2026-01-02')],
    });
    const incoming = state({
      customers: [
        { ...state().customers[0], name: 'Other Ana' },
        { ...state().customers[0], id: 'cust-2', name: 'Ben Lim' },
      ],
      vehicles: [
        state().vehicles[0],
        { ...state().vehicles[0], id: 'veh-2', customerId: 'cust-2', plate: 'XYZ 999' },
      ],
      items: [
        { ...state().items[0], price: 999, stock: 99 },
        { id: 'part-2', kind: 'part', name: 'Battery', price: 4500, stock: 2 },
      ],
      jobs: [job('a', 1044, { notes: 'Other phone note' }), job('b', 1045)],
      payments: [payment('p1', 'a'), payment('p2', 'b')],
      creditMoves: [move('m1', 'b', { kind: 'transfer', toJobId: 'a' })],
      dayCloses: [close('2026-01-05')],
      appointments: [
        {
          id: 'appt-1',
          customerId: 'cust-2',
          vehicleId: 'veh-2',
          service: 'Oil change',
          date: '2026-02-02',
          time: '09:00',
          durationMin: 30,
          status: 'scheduled',
          notes: '',
        },
      ],
      settings: { shopName: 'Other Shop', currency: 'USD' },
      taxRate: 0.2,
      nextJobNumber: 1046,
    });

    const { state: next, counts } = mergeBackup(local, incoming);

    expect(counts).toMatchObject({
      customers: 1,
      vehicles: 1,
      items: 1,
      jobs: 1,
      payments: 1,
      creditMoves: 1,
      appointments: 1,
      kept: 5,
    });
    expect(next.customers.map((customer) => customer.name)).toEqual(['Local Ana', 'Ben Lim']);
    expect(next.vehicles).toHaveLength(2);
    expect(next.items[0]).toMatchObject({ id: 'part-1', price: 350, stock: 4 });
    expect(next.items[1]).toMatchObject({ id: 'part-2', name: 'Battery' });
    expect(next.jobs.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(next.jobs[0].notes).toBe('');
    expect(next.payments.map((entry) => entry.id)).toEqual(['p1', 'p2']);
    expect(next.creditMoves.map((entry) => entry.id)).toEqual(['m1']);
    expect(next.appointments.map((entry) => entry.id)).toEqual(['appt-1']);
    expect(next.settings).toEqual(local.settings);
    expect(next.taxRate).toBe(0.1);
    expect(next.dayCloses).toEqual(local.dayCloses);
    expect(next.nextJobNumber).toBe(1046);
  });

  it('gives a new work order the next free number when its number is in use', () => {
    const local = state({ jobs: [job('a', 1044)], nextJobNumber: 1045 });
    const incoming = state({
      jobs: [job('b', 1044), job('c', 1050)],
      nextJobNumber: 1051,
    });

    const { state: next, counts } = mergeBackup(local, incoming);

    expect(counts.renumbered).toBe(1);
    expect(next.jobs.map((entry) => [entry.id, entry.number])).toEqual([
      ['a', 1044],
      ['b', 1051],
      ['c', 1050],
    ]);
    expect(next.nextJobNumber).toBe(1052);
  });

  it('leaves out receipts dated on a closed day and moves off work already here', () => {
    const local = state({ dayCloses: [close('2026-01-02')] });
    const incoming = state({
      jobs: [job('a', 1044), job('b', 1045)],
      payments: [
        payment('p-closed', 'b', '2026-01-02'),
        payment('p-open', 'b', '2026-01-03'),
      ],
      creditMoves: [
        move('m-local', 'a', { date: '2026-01-03' }),
        move('m-closed', 'b', { date: '2026-01-02' }),
        move('m-ok', 'b', { date: '2026-01-03' }),
      ],
      nextJobNumber: 1046,
    });

    const { state: next, counts } = mergeBackup(local, incoming);

    expect(counts.closedDayPayments).toBe(1);
    expect(counts.skippedMoves).toBe(2);
    expect(counts.payments).toBe(1);
    expect(counts.creditMoves).toBe(1);
    expect(next.payments.map((entry) => entry.id)).toEqual(['p-open']);
    expect(next.creditMoves.map((entry) => entry.id)).toEqual(['m-ok']);
  });

  it('keeps photos on new work orders until phone photo storage is full', () => {
    const photo = (id: string, size: number): JobPhoto => ({
      id,
      dataUrl: 'x'.repeat(size),
      addedAt: CREATED,
    });
    const local = state({
      jobs: [
        job('a', 1044, {
          photos: [photo('la', 399_000), photo('lb', 399_000), photo('lc', 399_000)],
        }),
      ],
    });
    const incoming = state({
      jobs: [
        job('b', 1045, { photos: [photo('p1', 300_000), photo('p2', 399_000)] }),
      ],
      nextJobNumber: 1046,
    });

    const { state: next, counts } = mergeBackup(local, incoming);

    expect(counts.photosDropped).toBe(1);
    const added = next.jobs.find((entry) => entry.id === 'b');
    expect(added?.photos?.map((entry) => entry.id)).toEqual(['p1']);
  });

  it('adds expenses from another phone and keeps ones already here', () => {
    const local = state({
      expenses: [
        {
          id: 'exp-1',
          date: '2026-01-02',
          category: 'rent',
          description: 'Local rent',
          amount: 800,
          createdAt: CREATED,
        },
      ],
    });
    const incoming = state({
      expenses: [
        {
          id: 'exp-1',
          date: '2026-01-02',
          category: 'rent',
          description: 'Other rent',
          amount: 900,
          createdAt: CREATED,
        },
        {
          id: 'exp-2',
          date: '2026-01-03',
          category: 'utilities',
          description: 'Power',
          amount: 300,
          createdAt: CREATED,
        },
      ],
    });

    const { state: next, counts } = mergeBackup(local, incoming);

    expect(counts.expenses).toBe(1);
    expect(counts.kept).toBe(5);
    expect(mergeAdded(counts)).toBe(true);
    expect(next.expenses?.map((expense) => expense.description)).toEqual([
      'Local rent',
      'Power',
    ]);
  });

  it('adds reminders for customers on this phone and keeps local copies', () => {
    const local = state({
      reminders: [
        {
          id: 'rem-1',
          customerId: 'cust-1',
          vehicleId: 'veh-1',
          dueDate: '2026-01-02',
          note: 'Local reminder',
          createdAt: CREATED,
        },
      ],
    });
    const incoming = state({
      reminders: [
        {
          id: 'rem-1',
          customerId: 'cust-1',
          dueDate: '2026-01-02',
          note: 'Other reminder',
          createdAt: CREATED,
        },
        {
          id: 'rem-2',
          customerId: 'cust-1',
          vehicleId: 'veh-1',
          dueDate: '2026-01-03',
          note: 'Call about oil',
          createdAt: CREATED,
        },
        {
          id: 'rem-3',
          customerId: 'missing',
          dueDate: '2026-01-04',
          note: 'No customer',
          createdAt: CREATED,
        },
        {
          id: 'rem-4',
          customerId: 'cust-1',
          vehicleId: 'missing',
          dueDate: '2026-01-05',
          note: 'No vehicle',
          createdAt: CREATED,
        },
      ],
    });

    const { state: next, counts } = mergeBackup(local, incoming);

    expect(counts.reminders).toBe(1);
    expect(counts.kept).toBe(5);
    expect(mergeAdded(counts)).toBe(true);
    expect(next.reminders?.map((reminder) => reminder.note)).toEqual([
      'Local reminder',
      'Call about oil',
    ]);
  });

  it('reports when a backup adds nothing new', () => {
    const local = state();
    const { counts } = mergeBackup(local, local);

    expect(counts.kept).toBe(4);
    expect(mergeAdded(counts)).toBe(false);
  });
});
