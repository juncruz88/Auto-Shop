import type { FollowUpOutcome, Job } from '../types';
import { daysSince } from './aging';
import { isoDate, plural, prettyDate } from './format';

/** The quick answers the shop can tap on an estimate. */
export const FOLLOW_UP_OUTCOMES: { id: FollowUpOutcome; label: string }[] = [
  { id: 'yes', label: 'Yes' },
  { id: 'no', label: 'No' },
  { id: 'no-answer', label: 'No answer' },
];

/** Open estimates, the longest wait first. */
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

/** The last ask on an estimate: "Asked today: No answer" or "Asked Mon, Jan 5: No". */
export function lastFollowUpText(job: Job, now = new Date()): string {
  const followUp = job.followUp;
  if (!followUp) return '';
  const day = followUp.date === isoDate(now) ? 'today' : prettyDate(followUp.date);
  const label =
    FOLLOW_UP_OUTCOMES.find((option) => option.id === followUp.outcome)?.label ??
    followUp.outcome;
  return `Asked ${day}: ${label}`;
}

export interface FollowUpCounts {
  yes: number;
  no: number;
  noAnswer: number;
}

/** The last answers on open estimates, so lost work is easy to see. */
export function followUpCounts(jobs: Job[]): FollowUpCounts {
  const counts: FollowUpCounts = { yes: 0, no: 0, noAnswer: 0 };
  for (const job of jobs) {
    if (job.status !== 'estimate' || !job.followUp) continue;
    if (job.followUp.outcome === 'yes') counts.yes += 1;
    else if (job.followUp.outcome === 'no') counts.no += 1;
    else counts.noAnswer += 1;
  }
  return counts;
}
