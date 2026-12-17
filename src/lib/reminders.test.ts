import { describe, expect, it } from 'vitest';
import type { Reminder } from '../types';
import { remindersByDue, reminderWhen } from './reminders';

const reminder = (overrides: Partial<Reminder> = {}): Reminder => ({
  id: 'rem-1',
  customerId: 'cust-1',
  dueDate: '2026-12-17',
  note: 'Call about oil change',
  createdAt: '2026-12-01T09:00:00.000Z',
  ...overrides,
});

const now = new Date(2026, 11, 17, 10, 30, 0);

describe('reminderWhen', () => {
  it('names an overdue day, today, tomorrow and later days', () => {
    expect(reminderWhen('2026-12-15', now)).toEqual({ label: 'Overdue by 2 days', tone: 'red' });
    expect(reminderWhen('2026-12-16', now)).toEqual({ label: 'Overdue by 1 day', tone: 'red' });
    expect(reminderWhen('2026-12-17', now)).toEqual({ label: 'Today', tone: 'amber' });
    expect(reminderWhen('2026-12-18', now)).toEqual({ label: 'Tomorrow', tone: 'slate' });
    expect(reminderWhen('2026-12-24', now)).toEqual({ label: 'In 7 days', tone: 'slate' });
    expect(reminderWhen('', now)).toEqual({ label: 'No date', tone: 'slate' });
  });
});

describe('remindersByDue', () => {
  it('puts the most overdue or soonest first, then the oldest first', () => {
    const list = [
      reminder({ id: 'later', dueDate: '2026-12-24' }),
      reminder({ id: 'today', dueDate: '2026-12-17' }),
      reminder({ id: 'late-b', dueDate: '2026-12-15', createdAt: '2026-12-02T09:00:00.000Z' }),
      reminder({ id: 'late-a', dueDate: '2026-12-15', createdAt: '2026-12-01T09:00:00.000Z' }),
    ];

    expect(remindersByDue(list).map((entry) => entry.id)).toEqual([
      'late-a',
      'late-b',
      'today',
      'later',
    ]);
    expect(list.map((entry) => entry.id)).toEqual(['later', 'today', 'late-b', 'late-a']);
    expect(remindersByDue()).toEqual([]);
  });
});
