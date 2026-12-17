import type { Reminder, Tone } from '../types';

/** One day, in milliseconds. The dates are read at noon, so clocks cannot shift them. */
const DAY_MS = 86_400_000;

/** Whole days from one calendar day to another. Negative means the day has passed. */
export function daysUntil(dueDate: string, from = new Date()): number {
  const due = new Date(`${dueDate}T12:00:00`);
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12);
  if (Number.isNaN(due.getTime())) return Number.NaN;
  return Math.round((due.getTime() - start.getTime()) / DAY_MS);
}

export interface ReminderWhen {
  label: string;
  tone: Tone;
}

/** A short phrase for a reminder's day, and the badge tone to show it in. */
export function reminderWhen(dueDate: string, now = new Date()): ReminderWhen {
  const days = daysUntil(dueDate, now);
  if (Number.isNaN(days)) return { label: 'No date', tone: 'slate' };
  if (days < 0) return { label: `Overdue by ${-days} day${days === -1 ? '' : 's'}`, tone: 'red' };
  if (days === 0) return { label: 'Today', tone: 'amber' };
  if (days === 1) return { label: 'Tomorrow', tone: 'slate' };
  return { label: `In ${days} days`, tone: 'slate' };
}

/** Open reminders, the most overdue or soonest first. */
export function openReminders(reminders: Reminder[] = []): Reminder[] {
  return reminders
    .filter((reminder) => !reminder.doneAt)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt));
}
