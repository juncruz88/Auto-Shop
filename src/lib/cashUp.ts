import type { CreditMove, DayClose, ID, Payment } from '../types';
import { uid } from './format';
import { collectionsOn } from './payments';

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

/** Every count recorded for a day, newest first, including reopened ones. */
export function dayCloseHistory(closes: DayClose[], date: string): DayClose[] {
  return closes
    .filter((close) => close.date === date)
    .sort((a, b) => b.closedAt.localeCompare(a.closedAt));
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
