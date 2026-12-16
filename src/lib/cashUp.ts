import type { CreditMove, DayClose, ID, Job, Payment } from '../types';
import { uid } from './format';
import { longDate } from './invoice';
import { collectionsOn, jobPaymentTotals } from './payments';

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface DayExpected {
  date: string;
  cash: number;
  gcash: number;
  maya: number;
  bank: number;
  total: number;
  receiptCount: number;
  refundCount: number;
}

/** What the day's receipts and refunds say each method should hold. */
export function expectedForDay(
  payments: Payment[],
  date: string,
  creditMoves: CreditMove[] = [],
): DayExpected {
  const day = collectionsOn(payments, date, creditMoves);
  const amountFor = (method: string) =>
    day.byMethod.find((entry) => entry.id === method)?.amount ?? 0;
  return {
    date,
    cash: amountFor('cash'),
    gcash: amountFor('gcash'),
    maya: amountFor('maya'),
    bank: amountFor('bank'),
    total: day.total,
    receiptCount: day.count,
    refundCount: day.refundCount,
  };
}

/** Counted minus expected, in cents-accurate money. Positive is over, negative short. */
export function cashVariance(countedCash: number, expectedCash: number): number {
  return round2(countedCash - expectedCash);
}

export function varianceTone(variance: number): 'ok' | 'over' | 'short' {
  if (Math.abs(variance) < 0.005) return 'ok';
  return variance > 0 ? 'over' : 'short';
}

export function varianceLabel(variance: number, money: (value: number) => string): string {
  const tone = varianceTone(variance);
  if (tone === 'ok') return 'Balanced';
  return `${money(Math.abs(variance))} ${tone}`;
}

/**
 * The close that currently locks one trading day. A reopened count is kept on
 * record but no longer locks anything, so it is not returned here.
 */
export function dayCloseOn(closes: DayClose[], date: string): DayClose | undefined {
  return closes.find((close) => close.date === date && !close.reopenedAt);
}

export function isDayClosed(closes: DayClose[], date: string): boolean {
  return dayCloseOn(closes, date) !== undefined;
}

/** The closed day as a short message for the owner, partner or accountant. */
export function closeOutText(
  close: DayClose,
  shopName: string,
  money: (value: number) => string,
): string {
  const out: string[] = [];
  out.push(shopName);
  out.push(`Day close — ${longDate(close.date)}`);
  out.push('');
  out.push(`Total collected: ${money(close.expectedTotal)}`);
  out.push(`Cash: ${money(close.expectedCash)}`);
  out.push(`GCash: ${money(close.expectedGcash)}`);
  out.push(`Maya: ${money(close.expectedMaya)}`);
  out.push(`Bank transfer: ${money(close.expectedBank)}`);
  out.push('');
  out.push(`Counted cash: ${money(close.countedCash)}`);
  out.push(`Difference: ${varianceLabel(close.variance, money)}`);
  if (close.note) out.push(`Note: ${close.note}`);
  return out.join('\n');
}

/**
 * Freezes the day with the totals the shop just checked against, so later
 * changes to receipts cannot rewrite what was counted.
 */
export function buildDayClose({
  date,
  countedCash,
  note,
  payments,
  creditMoves = [],
}: {
  date: string;
  countedCash: number;
  note: string;
  payments: Payment[];
  creditMoves?: CreditMove[];
}): DayClose {
  const expected = expectedForDay(payments, date, creditMoves);
  const counted = round2(countedCash);
  return {
    id: uid(),
    date,
    countedCash: counted,
    expectedCash: expected.cash,
    expectedGcash: expected.gcash,
    expectedMaya: expected.maya,
    expectedBank: expected.bank,
    expectedTotal: expected.total,
    variance: cashVariance(counted, expected.cash),
    note: note.trim().slice(0, 300),
    closedAt: new Date().toISOString(),
  };
}

/**
 * Why a credit move cannot be saved. The reducer and the credit modal both ask
 * this, so the refusal and the reason shown to the user cannot disagree.
 */
export type CreditMoveBlock =
  | { reason: 'closed-day'; date: string }
  | { reason: 'unknown-job' }
  | { reason: 'bad-amount' }
  | { reason: 'bad-kind' }
  | { reason: 'unknown-target' }
  | { reason: 'same-job' }
  | { reason: 'over-credit'; available: number };

/**
 * The first reason a credit move cannot be saved, or null when it can go
 * ahead. The checks run in the same order the reducer needs them, so a move
 * that passes here is accepted there.
 */
export function creditMoveBlock({
  move,
  jobs,
  payments,
  taxRate,
  creditMoves = [],
  closes = [],
}: {
  move: CreditMove;
  jobs: Job[];
  payments: Payment[];
  taxRate: number;
  creditMoves?: CreditMove[];
  closes?: DayClose[];
}): CreditMoveBlock | null {
  if (isDayClosed(closes, move.date)) return { reason: 'closed-day', date: move.date };
  const fromJob = jobs.find((job) => job.id === move.fromJobId);
  if (!fromJob) return { reason: 'unknown-job' };
  const amount = round2(move.amount);
  if (!Number.isFinite(move.amount) || amount <= 0) return { reason: 'bad-amount' };
  if (move.kind !== 'transfer' && move.kind !== 'refund') return { reason: 'bad-kind' };
  if (move.kind === 'transfer') {
    const toJob = jobs.find((job) => job.id === move.toJobId);
    if (!toJob) return { reason: 'unknown-target' };
    if (toJob.id === fromJob.id) return { reason: 'same-job' };
  }
  const { credit } = jobPaymentTotals(fromJob, payments, taxRate, creditMoves);
  if (amount > credit + 0.004) return { reason: 'over-credit', available: round2(credit) };
  return null;
}

/** The reason a blocked credit move is shown to the user, in plain words. */
export function creditMoveMessage(
  block: CreditMoveBlock,
  money: (value: number) => string,
): string {
  switch (block.reason) {
    case 'closed-day':
      return `Cash-up is already closed for ${block.date}. Reopen that day, or pick an open date.`;
    case 'unknown-job':
      return 'This work order no longer exists, so the credit cannot move.';
    case 'bad-amount':
      return 'Enter an amount above 0.';
    case 'bad-kind':
      return 'This credit type cannot be saved.';
    case 'unknown-target':
      return 'Pick another work order that still has a balance.';
    case 'same-job':
      return 'Credit cannot move to the same work order.';
    case 'over-credit':
      return `Only ${money(block.available)} of credit is available.`;
  }
}

/**
 * Credit moved onto this work order from another one. Deleting the work order
 * would erase that move too, so the other job's balance would change with it.
 * Returns the move and the job that sent it, or null when there is none.
 */
export function jobIncomingCredit(
  jobId: ID,
  creditMoves: CreditMove[],
  jobs: Job[],
): { move: CreditMove; fromJobNumber: number } | null {
  const move = creditMoves.find(
    (entry) => entry.kind === 'transfer' && entry.toJobId === jobId,
  );
  if (!move) return null;
  const fromJob = jobs.find((job) => job.id === move.fromJobId);
  if (!fromJob) return null;
  return { move, fromJobNumber: fromJob.number };
}

/**
 * Deleting a work order removes its receipts. Returns the closed day that
 * would lose money, or null when the delete is safe.
 */
export function jobClosedDay(
  jobId: ID,
  payments: Payment[],
  creditMoves: CreditMove[],
  closes: DayClose[],
): string | null {
  const locked = new Set(
    closes.filter((close) => !close.reopenedAt).map((close) => close.date),
  );
  const payment = payments.find((entry) => entry.jobId === jobId && locked.has(entry.date));
  if (payment) return payment.date;
  const move = creditMoves.find(
    (entry) =>
      (entry.fromJobId === jobId || entry.toJobId === jobId) && locked.has(entry.date),
  );
  return move ? move.date : null;
}
