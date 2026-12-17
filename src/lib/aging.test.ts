import { describe, expect, it } from 'vitest';
import type { Customer, Job, Payment } from '../types';
import { balanceText, customerDebts, daysSince } from './aging';

const customer = (id: string, name: string): Customer => ({
  id,
  name,
  phone: '0917 000 0000',
  email: '',
  address: '',
  notes: '',
  createdAt: '',
});

const job = (overrides: Partial<Job> = {}): Job => ({
  id: 'job-1',
  number: 1042,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'completed',
  technician: '',
  promisedAt: '2026-12-01',
  mileageIn: 0,
  notes: '',
  createdAt: '2026-12-01T09:00:00.000Z',
  items: [{ id: 'line-1', kind: 'labor', description: 'Oil change', qty: 1, unitPrice: 100 }],
  ...overrides,
});

const payment = (jobId: string, amount: number, date = '2026-12-12'): Payment => ({
  id: `pay-${jobId}-${date}`,
  jobId,
  amount,
  method: 'cash',
  reference: '',
  date,
  createdAt: `${date}T10:00:00.000Z`,
});

const customers = [customer('cust-1', 'Ana Cruz'), customer('cust-2', 'Ben Reyes')];

describe('daysSince', () => {
  it('counts whole days and never goes below zero', () => {
    expect(daysSince('2026-12-01', '2026-12-13')).toBe(12);
    expect(daysSince('2026-12-13', '2026-12-13')).toBe(0);
    expect(daysSince('2026-12-14', '2026-12-13')).toBe(0);
    expect(daysSince('', '2026-12-13')).toBe(0);
  });
});

describe('customerDebts', () => {
  it('groups open balances by customer and counts from the oldest day', () => {
    const jobs = [
      job({
        id: 'a1',
        number: 1044,
        customerId: 'cust-1',
        completedAt: '2026-12-01T09:00:00.000Z',
      }),
      job({
        id: 'a2',
        number: 1043,
        customerId: 'cust-1',
        completedAt: '2026-12-10T09:00:00.000Z',
      }),
      job({
        id: 'b1',
        customerId: 'cust-2',
        status: 'in-progress',
        createdAt: '2026-12-05T09:00:00.000Z',
      }),
    ];
    const list = customerDebts(jobs, customers, [], 0, [], '2026-12-13');
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      customerId: 'cust-1',
      name: 'Ana Cruz',
      due: 200,
      jobs: [
        { id: 'a2', number: 1043 },
        { id: 'a1', number: 1044 },
      ],
      oldest: '2026-12-01',
      days: 12,
    });
    expect(list[1]).toMatchObject({
      customerId: 'cust-2',
      due: 100,
      jobs: [{ id: 'b1', number: 1042 }],
      oldest: '2026-12-05',
      days: 8,
    });
  });

  it('keeps a part payment on the list and does not reset its age', () => {
    const jobs = [job({ id: 'a1', createdAt: '2026-12-01T09:00:00.000Z' })];
    const list = customerDebts(
      jobs,
      customers,
      [payment('a1', 40, '2026-12-12')],
      0,
      [],
      '2026-12-13',
    );
    expect(list[0].due).toBe(60);
    expect(list[0].days).toBe(12);
  });

  it('leaves out a paid work order and an estimate', () => {
    const jobs = [
      job({ id: 'a1', customerId: 'cust-1' }),
      job({ id: 'a2', customerId: 'cust-2', status: 'estimate' }),
    ];
    const list = customerDebts(jobs, customers, [payment('a1', 100)], 0, [], '2026-12-13');
    expect(list).toHaveLength(0);
  });
});

describe('balanceText', () => {
  const money = (value: number) => `₱${value.toFixed(2)}`;

  it('lists every unpaid work order and the total due', () => {
    const jobs = [
      job({ id: 'a1', number: 1044, customerId: 'cust-1' }),
      job({ id: 'a2', number: 1043, customerId: 'cust-1' }),
    ];
    const [debt] = customerDebts(jobs, customers, [], 0, [], '2026-12-13');
    const text = balanceText(debt, 'Ridgeline Auto Service', money);
    expect(text).toContain('Ridgeline Auto Service');
    expect(text).toContain('Hi Ana Cruz,');
    expect(text).toContain('Unpaid work orders: #1043, #1044');
    expect(text).toContain('Total due: ₱200.00');
    expect(text).toContain('Thank you.');
  });

  it('uses the singular for one unpaid work order', () => {
    const [debt] = customerDebts([job({ id: 'a1' })], customers, [], 0, [], '2026-12-13');
    const text = balanceText(debt, 'Ridgeline Auto Service', money);
    expect(text).toContain('Unpaid work order: #1042');
    expect(text).toContain('Total due: ₱100.00');
  });
});
