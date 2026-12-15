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
  const on = (day: number, hour = 12) => new Date(2026, 2, day, hour);

  it('names the day of the quote and each day after', () => {
    expect(waitingText(on(10).toISOString(), on(10))).toBe('Today');
    expect(waitingText(on(9).toISOString(), on(10))).toBe('1 day');
    expect(waitingText(on(1).toISOString(), on(10))).toBe('9 days');
  });

  it('counts calendar days, not 24-hour blocks', () => {
    expect(waitingText(on(9, 23).toISOString(), on(10, 8))).toBe('1 day');
  });

  it('says nothing when the quote has no date', () => {
    expect(waitingText('', on(10))).toBe('');
  });
});
