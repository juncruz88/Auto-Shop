import { describe, expect, it } from 'vitest';
import { loadStoredState } from './startup';

function savedState(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    customers: [],
    vehicles: [],
    items: [],
    jobs: [],
    appointments: [],
    settings: { shopName: 'Saved Shop', currency: 'USD' },
    taxRate: 0.1,
    nextJobNumber: 1001,
    ...overrides,
  });
}

describe('loadStoredState', () => {
  it('treats missing saved data as a new install', () => {
    const loaded = loadStoredState(null);

    expect(loaded.corrupt).toBe(false);
    expect(loaded.state.customers.length).toBeGreaterThan(0);
  });

  it('loads a valid saved shop without flagging corruption', () => {
    const loaded = loadStoredState(savedState());

    expect(loaded.corrupt).toBe(false);
    expect(loaded.state.settings).toEqual({ shopName: 'Saved Shop', currency: 'USD' });
    expect(loaded.state.customers).toEqual([]);
    expect(loaded.state.payments).toEqual([]);
    expect(loaded.state.creditMoves).toEqual([]);
  });

  it('keeps saved shop expenses and gives older saves an empty list', () => {
    const saved = loadStoredState(
      savedState({
        expenses: [
          {
            id: 'exp-1',
            date: '2026-12-01',
            category: 'rent',
            description: 'Shop rent',
            amount: 800,
            createdAt: '2026-12-01T09:00:00.000Z',
          },
        ],
      }),
    );

    expect(saved.state.expenses).toEqual([expect.objectContaining({ id: 'exp-1', amount: 800 })]);
    expect(loadStoredState(savedState()).state.expenses).toEqual([]);
  });

  it('keeps saved reminders and gives older saves an empty list', () => {
    const saved = loadStoredState(
      savedState({
        reminders: [
          {
            id: 'rem-1',
            customerId: 'c1',
            dueDate: '2026-12-24',
            note: 'Call about oil',
            createdAt: '2026-12-17T09:00:00.000Z',
          },
        ],
      }),
    );

    expect(saved.state.reminders).toEqual([
      expect.objectContaining({ id: 'rem-1', note: 'Call about oil' }),
    ]);
    expect(loadStoredState(savedState()).state.reminders).toEqual([]);
  });

  it('migrates a saved paid flag into a recorded payment', () => {
    const loaded = loadStoredState(
      savedState({
        jobs: [
          {
            id: 'job-1',
            number: 1005,
            customerId: 'c1',
            vehicleId: 'v1',
            status: 'completed',
            technician: '',
            promisedAt: '2026-02-01',
            mileageIn: 0,
            notes: '',
            paid: true,
            createdAt: '2026-01-02T03:04:05.000Z',
            items: [
              { id: 'line-1', kind: 'labor', description: 'Oil change', qty: 1, unitPrice: 100 },
            ],
          },
        ],
      }),
    );

    expect(loaded.corrupt).toBe(false);
    expect(loaded.state.payments).toHaveLength(1);
    expect(loaded.state.payments[0]).toMatchObject({
      jobId: 'job-1',
      amount: 110,
      method: 'cash',
      date: '2026-01-02',
    });
  });

  it('reports the past days a paid flag turned into receipts', () => {
    const loaded = loadStoredState(
      savedState({
        jobs: [
          {
            id: 'job-1',
            number: 1005,
            customerId: 'c1',
            vehicleId: 'v1',
            status: 'completed',
            technician: '',
            promisedAt: '2026-02-01',
            mileageIn: 0,
            notes: '',
            paid: true,
            createdAt: '2026-01-02T03:04:05.000Z',
            items: [
              { id: 'line-1', kind: 'labor', description: 'Oil change', qty: 1, unitPrice: 100 },
            ],
          },
        ],
      }),
    );

    expect(loaded.migratedMoneyDays).toEqual(['2026-01-02']);
  });

  it('reports no migrated days when receipts were already recorded', () => {
    expect(loadStoredState(savedState({ payments: [] })).migratedMoneyDays).toEqual([]);
    expect(loadStoredState(null).migratedMoneyDays).toEqual([]);
  });

  it('keeps recorded payments as saved', () => {
    const loaded = loadStoredState(
      savedState({
        payments: [
          {
            id: 'pay-1',
            jobId: 'job-1',
            amount: 50,
            method: 'maya',
            reference: 'MY-1',
            date: '2026-02-02',
            createdAt: '2026-02-02T00:00:00.000Z',
          },
        ],
      }),
    );

    expect(loaded.corrupt).toBe(false);
    expect(loaded.state.payments).toHaveLength(1);
    expect(loaded.state.payments[0].method).toBe('maya');
  });

  it('keeps credit moves as saved', () => {
    const loaded = loadStoredState(
      savedState({
        creditMoves: [
          {
            id: 'cm-1',
            fromJobId: 'job-1',
            toJobId: 'job-2',
            amount: 20,
            kind: 'transfer',
            reference: '',
            date: '2026-02-04',
            createdAt: '2026-02-04T00:00:00.000Z',
          },
        ],
      }),
    );

    expect(loaded.corrupt).toBe(false);
    expect(loaded.state.creditMoves).toHaveLength(1);
    expect(loaded.state.creditMoves[0]).toMatchObject({
      fromJobId: 'job-1',
      toJobId: 'job-2',
      amount: 20,
    });
  });

  it('freezes the tax rate in force on work orders saved before per-job rates', () => {
    const loaded = loadStoredState(
      savedState({
        taxRate: 0.06,
        jobs: [
          {
            id: 'job-1',
            number: 1005,
            customerId: 'c1',
            vehicleId: 'v1',
            status: 'completed',
            technician: '',
            promisedAt: '2026-02-01',
            mileageIn: 0,
            notes: '',
            createdAt: '2026-01-02T03:04:05.000Z',
            items: [
              { id: 'line-1', kind: 'labor', description: 'Oil change', qty: 1, unitPrice: 100 },
            ],
          },
        ],
      }),
    );

    expect(loaded.corrupt).toBe(false);
    expect(loaded.state.jobs[0].taxRate).toBe(0.06);
  });

  it('flags malformed JSON as corrupt', () => {
    expect(loadStoredState('{"customers":').corrupt).toBe(true);
  });

  it('flags saved data with missing collections as corrupt', () => {
    expect(loadStoredState(JSON.stringify({ customers: [] })).corrupt).toBe(true);
  });

  it('flags an invalid settings object as corrupt', () => {
    expect(loadStoredState(savedState({ settings: 'broken' })).corrupt).toBe(true);
  });

  it('falls back for invalid numeric fields instead of treating the shop as corrupt', () => {
    const fallback = loadStoredState(null).state;
    const loaded = loadStoredState(
      savedState({ taxRate: 'not-a-number', nextJobNumber: null }),
    );

    expect(loaded.corrupt).toBe(false);
    expect(loaded.state.taxRate).toBe(fallback.taxRate);
    expect(loaded.state.nextJobNumber).toBe(fallback.nextJobNumber);
  });
});
