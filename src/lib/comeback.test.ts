import { describe, expect, it } from 'vitest';
import type { Job } from '../types';
import { comebackJobs, comebackLagText } from './comeback';

const job = (id: string, number: number, extra: Partial<Job> = {}): Job => ({
  id,
  number,
  customerId: 'c1',
  vehicleId: 'v1',
  status: 'completed',
  technician: '',
  promisedAt: '2026-01-01',
  mileageIn: 0,
  notes: '',
  createdAt: '2026-01-01T09:00:00.000Z',
  completedAt: '2026-01-05T10:00:00.000Z',
  items: [],
  ...extra,
});

describe('comebackJobs', () => {
  it('keeps only marked work orders, the newest logged first', () => {
    const list = comebackJobs([
      job('a', 1043, { comeback: { note: 'Brake noise', loggedAt: '2026-01-10T09:00:00.000Z' } }),
      job('b', 1044),
      job('c', 1045, { comeback: { note: 'Oil leak', loggedAt: '2026-01-20T09:00:00.000Z' } }),
    ]);

    expect(list.map((entry) => entry.number)).toEqual([1045, 1043]);
  });

  it('is empty when nothing came back', () => {
    expect(comebackJobs([job('a', 1043)])).toEqual([]);
  });
});

describe('comebackLagText', () => {
  const at = (loggedAt: string, completedAt = '2026-01-05T10:00:00.000Z') =>
    comebackLagText({ completedAt, comeback: { note: 'Noise', loggedAt } });

  it('counts the days from completion to the day the comeback was logged', () => {
    expect(at('2026-01-05T18:00:00.000Z')).toBe('Returned the same day');
    expect(at('2026-01-06T08:00:00.000Z')).toBe('Returned 1 day after completion');
    expect(at('2026-01-18T08:00:00.000Z')).toBe('Returned 13 days after completion');
  });

  it('says nothing without a completion date or a comeback', () => {
    expect(at('2026-01-18T08:00:00.000Z', '')).toBe('');
    expect(at('not-a-date')).toBe('');
    expect(comebackLagText({ completedAt: '2026-01-05T10:00:00.000Z' })).toBe('');
  });
});
