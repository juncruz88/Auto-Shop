import { describe, expect, it } from 'vitest';
import type { Customer, Job, Payment, Vehicle } from '../types';
import { buildCustomerHistory, historyDay } from './history';

const customer: Customer = {
  id: 'cust-1',
  name: 'Ana Cruz',
  phone: '',
  email: '',
  address: '',
  notes: '',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const vehicle = (id: string, model: string): Vehicle => ({
  id,
  customerId: 'cust-1',
  year: 2020,
  make: 'Toyota',
  model,
  vin: '',
  plate: '',
  mileage: 0,
});

const job = (overrides: Partial<Job>): Job => ({
  id: 'job-1',
  number: 1043,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'completed',
  technician: 'Nia Patel',
  promisedAt: '2026-12-12',
  mileageIn: 0,
  notes: '',
  createdAt: '2026-12-12T09:00:00.000Z',
  completedAt: '2026-12-12T15:00:00.000Z',
  items: [
    { id: 'l1', kind: 'labor', description: 'Wheel alignment', qty: 1, unitPrice: 100 },
    { id: 'l2', kind: 'part', description: 'Wheel weights', qty: 1, unitPrice: 20 },
  ],
  ...overrides,
});

const payment = (jobId: string, date: string): Payment => ({
  id: `pay-${jobId}-${date}`,
  jobId,
  amount: 100,
  method: 'cash',
  reference: '',
  date,
  createdAt: `${date}T10:00:00.000Z`,
});

describe('historyDay', () => {
  it('uses the completion day, then the last receipt, then the day it opened', () => {
    const done = job({});
    expect(historyDay(done, [])).toBe('2026-12-12');

    const older = job({ completedAt: undefined, createdAt: '2026-11-30T09:00:00.000Z' });
    expect(historyDay(older, [payment('job-1', '2026-12-01')])).toBe('2026-12-01');
    expect(historyDay(older, [])).toBe('2026-11-30');
  });

  it('dates an open job by its promised day', () => {
    const open = job({ status: 'in-progress', completedAt: undefined, promisedAt: '2026-12-18' });
    expect(historyDay(open, [])).toBe('2026-12-18');
  });
});

describe('buildCustomerHistory', () => {
  it('adds up only completed work orders for the total and last visit', () => {
    const history = buildCustomerHistory(
      customer.id,
      [vehicle('veh-1', 'Hilux')],
      [
        job({ id: 'done-old', number: 1001, completedAt: '2026-10-01T10:00:00.000Z' }),
        job({ id: 'done-new', number: 1043, completedAt: '2026-12-12T15:00:00.000Z' }),
        job({
          id: 'open',
          number: 1044,
          status: 'in-progress',
          completedAt: undefined,
          promisedAt: '2026-12-20',
        }),
        job({ id: 'other-customer', customerId: 'cust-2', number: 1045 }),
      ],
      [],
      0.1,
    );

    expect(history.jobCount).toBe(3);
    expect(history.completedCount).toBe(2);
    expect(history.openCount).toBe(1);
    // Each completed job is 120 before tax, 132 with tax.
    expect(history.total).toBe(264);
    expect(history.lastVisit).toBe('2026-12-12');
    expect(history.entries.map((entry) => entry.job.id)).toEqual(['open', 'done-new', 'done-old']);
  });

  it('groups work orders by vehicle and keeps jobs with no vehicle on file', () => {
    const history = buildCustomerHistory(
      customer.id,
      [vehicle('veh-1', 'Hilux'), vehicle('veh-2', 'Corolla')],
      [
        job({ id: 'a', number: 1043, vehicleId: 'veh-1' }),
        job({ id: 'b', number: 1042, vehicleId: 'veh-2', status: 'estimate', completedAt: undefined }),
        job({ id: 'c', number: 1041, vehicleId: 'veh-gone' }),
      ],
      [],
      0,
    );

    expect(history.vehicles.map((entry) => entry.vehicle.id)).toEqual(['veh-1', 'veh-2']);
    expect(history.vehicles[0].entries.map((entry) => entry.job.id)).toEqual(['a']);
    expect(history.vehicles[0].total).toBe(120);
    expect(history.vehicles[1].entries.map((entry) => entry.job.id)).toEqual(['b']);
    expect(history.vehicles[1].completed).toBe(0);
    expect(history.vehicles[1].lastVisit).toBeNull();
    expect(history.otherEntries.map((entry) => entry.job.id)).toEqual(['c']);
  });

  it('names the services on a job and handles a customer with no work', () => {
    const history = buildCustomerHistory(
      customer.id,
      [vehicle('veh-1', 'Hilux')],
      [job({})],
      [],
      0.1,
    );

    expect(history.entries[0].services).toBe('Wheel alignment · Wheel weights');
    expect(history.entries[0].total).toBe(132);

    const empty = buildCustomerHistory(customer.id, [vehicle('veh-1', 'Hilux')], [], [], 0.1);
    expect(empty.jobCount).toBe(0);
    expect(empty.total).toBe(0);
    expect(empty.lastVisit).toBeNull();
    expect(empty.vehicles[0].entries).toEqual([]);
  });
});
