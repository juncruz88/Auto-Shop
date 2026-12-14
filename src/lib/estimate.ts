import type { Job } from '../types';

const DAY_MS = 86_400_000;

/** Quotes still waiting for the customer's yes, the longest wait first. */
export function estimatesToFollowUp(jobs: Job[]): Job[] {
  return jobs
    .filter((job) => job.status === 'estimate')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** How long a quote has waited: "Today", "1 day" or "9 days". */
export function waitingText(createdAt: string, now = Date.now()): string {
  const started = Date.parse(createdAt);
  if (!Number.isFinite(started)) return '';
  const days = Math.max(0, Math.floor((now - started) / DAY_MS));
  if (days === 0) return 'Today';
  return `${days} day${days === 1 ? '' : 's'}`;
}
