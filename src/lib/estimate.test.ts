import { describe, expect, it } from 'vitest';
import type { Job } from '../types';
import { estimatesToFollowUp, followUpCounts, lastFollowUpText, waitingText } from './estimate';

const job = (
  id: string,
  number: number,
  status: Job['status'],
  createdAt: string,
  extra: Partial<Job> = {},
): Job => ({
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
  ...extra,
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

describe('follow-up notes', () => {
  const now = new Date(2026, 2, 10, 12);

  it('names the last ask and its day', () => {
    const quote = job('j1', 1044, 'estimate', '2026-03-01T09:00:00.000Z', {
      followUp: { outcome: 'no-answer', date: '2026-03-09' },
    });

    expect(lastFollowUpText(quote, now)).toBe('Asked Mon, Mar 9: No answer');
    expect(
      lastFollowUpText(
        { ...quote, followUp: { outcome: 'yes', date: '2026-03-10' } },
        now,
      ),
    ).toBe('Asked today: Yes');
    expect(lastFollowUpText(job('j2', 1045, 'estimate', '2026-03-01T09:00:00.000Z'))).toBe('');
  });

  it('counts the last answers on waiting quotes only', () => {
    const jobs = [
      job('j1', 1044, 'estimate', '2026-03-01T09:00:00.000Z', {
        followUp: { outcome: 'yes', date: '2026-03-09' },
      }),
      job('j2', 1045, 'estimate', '2026-03-02T09:00:00.000Z', {
        followUp: { outcome: 'no', date: '2026-03-09' },
      }),
      job('j3', 1046, 'estimate', '2026-03-03T09:00:00.000Z', {
        followUp: { outcome: 'no-answer', date: '2026-03-09' },
      }),
      job('j4', 1047, 'estimate', '2026-03-04T09:00:00.000Z'),
      job('j5', 1048, 'approved', '2026-03-05T09:00:00.000Z', {
        followUp: { outcome: 'yes', date: '2026-03-09' },
      }),
    ];

    expect(followUpCounts(jobs)).toEqual({ yes: 1, no: 1, noAnswer: 1, total: 3 });
  });
});
