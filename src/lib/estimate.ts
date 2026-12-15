import type { Job } from '../types';
import { daysSince } from './aging';
import { isoDate, plural } from './format';

/** Quotes still waiting for the customer's yes, the longest wait first. */
export function estimatesToFollowUp(jobs: Job[]): Job[] {
  return jobs
    .filter((job) => job.status === 'estimate')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Calendar days a quote has waited: "Today", "1 day" or "9 days". */
export function waitingText(createdAt: string, now = new Date()): string {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return '';
  const days = daysSince(isoDate(created), isoDate(now));
  return days === 0 ? 'Today' : plural(days, 'day');
}
