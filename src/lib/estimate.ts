import type { FollowUpOutcome, Job } from '../types';
import { daysSince } from './aging';
import { isoDate, plural, prettyDate } from './format';

/** The quick answers the shop can tap on an estimate. */
export const FOLLOW_UP_OUTCOMES: { id: FollowUpOutcome; label: string }[] = [
  { id: 'yes', label: 'Yes' },
  { id: 'no', label: 'No' },
  { id: 'no-answer', label: 'No answer' },
];

export const FOLLOW_UP_LABEL: Record<FollowUpOutcome, string> = {
  yes: 'Yes',
  no: 'No',
  'no-answer': 'No answer',
};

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

/** The last ask on an estimate: "Asked today: No answer" or "Asked Mon, Jan 5: No". */
export function lastFollowUpText(job: Job, now = new Date()): string {
  if (!job.followUp) return '';
  const day = job.followUp.date === isoDate(now) ? 'today' : prettyDate(job.followUp.date);
  return `Asked ${day}: ${FOLLOW_UP_LABEL[job.followUp.outcome]}`;
}

export interface FollowUpCounts {
  yes: number;
  no: number;
  noAnswer: number;
  total: number;
}

/** The last answers on the quotes still waiting, so lost work is easy to see. */
export function followUpCounts(jobs: Job[]): FollowUpCounts {
  const counts: FollowUpCounts = { yes: 0, no: 0, noAnswer: 0, total: 0 };
  jobs.forEach((job) => {
    if (job.status !== 'estimate' || !job.followUp) return;
    counts.total += 1;
    if (job.followUp.outcome === 'yes') counts.yes += 1;
    else if (job.followUp.outcome === 'no') counts.no += 1;
    else counts.noAnswer += 1;
  });
  return counts;
}
