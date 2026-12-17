import type { Job } from '../types';
import { daysSince } from './aging';
import { plural } from './format';

/** Work orders marked as a comeback, the newest logged first. */
export function comebackJobs(jobs: Job[]): Job[] {
  return jobs
    .filter((job) => job.comeback)
    .sort(
      (a, b) =>
        (b.comeback?.loggedAt ?? '').localeCompare(a.comeback?.loggedAt ?? '') ||
        b.number - a.number,
    );
}

/**
 * Whole days from the day the work order was finished to the day the comeback
 * was logged, in words: "Returned 13 days after completion". Empty when the
 * completion day is not on record.
 */
export function comebackLagText(job: Pick<Job, 'completedAt' | 'comeback'>): string {
  const finished = job.completedAt?.slice(0, 10) ?? '';
  const logged = job.comeback?.loggedAt.slice(0, 10) ?? '';
  if (!finished || !logged) return '';
  if (Number.isNaN(Date.parse(finished)) || Number.isNaN(Date.parse(logged))) return '';
  const days = daysSince(finished, logged);
  return days === 0 ? 'Returned the same day' : `Returned ${plural(days, 'day')} after completion`;
}
