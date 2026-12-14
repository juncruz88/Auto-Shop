import { describe, expect, it } from 'vitest';
import type { Job } from '../types';
import { estimatesToFollowUp, waitingText } from './estimate';

const job = (id: string, number: number, status: Job['status'], createdAt: string): Job => ({
  id,
  number,
  customerId: 'c1',
  vehicleId: 'v1',
  status,
  technician: '',
  promisedAt: '2026-01-01',
  mileageIn: 0,
  notes: '',
  createdAt,
  items: [],
});

describe('estimatesToFollowUp', () => {
  it('keeps only quotes, the longest wait first', () => {
    const list = estimatesToFollowUp([
      job('j1', 1045, 'estimate', '2026-03-02T09:00:00.000Z'),
      job('j2', 1044, 'approved', '2026-02-01T09:00:00.000Z'),
      job('j3', 1043, 'estimate', '2026-03-01T09:00:00.000Z'),
      job('j4', 1042, 'completed', '2026-01-01T09:00:00.000Z'),
    ]);

    expect(list.map((entry) => entry.number)).toEqual([1043, 1045]);
  });

  it('has nothing to follow up when no quote is waiting', () => {
    expect(estimatesToFollowUp([job('j1', 1044, 'ready', '2026-03-01T09:00:00.000Z')])).toEqual(
      [],
    );
  });
});

describe('waitingText', () => {
  const now = Date.parse('2026-03-10T12:00:00.000Z');

  it('names the day of the quote and each day after', () => {
    expect(waitingText('2026-03-10T09:00:00.000Z', now)).toBe('Today');
    expect(waitingText('2026-03-09T09:00:00.000Z', now)).toBe('1 day');
    expect(waitingText('2026-03-01T09:00:00.000Z', now)).toBe('9 days');
  });

  it('says nothing when the quote has no date', () => {
    expect(waitingText('', now)).toBe('');
  });
});
