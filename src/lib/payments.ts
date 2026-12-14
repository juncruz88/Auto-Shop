import type { CreditMove, Customer, DayClose, ID, Job, Payment, PaymentMethod } from '../types';
import { jobTotals, prettyDate, today } from './format';

export const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'gcash', label: 'GCash' },
  { id: 'maya', label: 'Maya' },
  { id: 'bank', label: 'Bank transfer' },
];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Cash',
  gcash: 'GCash',
  maya: 'Maya',
  bank: 'Bank transfer',
};

export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Money on one past day: what came in, what went out, and its count. */
export interface DayMoney {
  date: string;
  taken: number;
  refunded: number;
  /** Set when the day is closed on this device, as it was counted. */
  countedCash?: number;
}

/** Extra facts a warning can add to the days it names. */
export interface MoneyNoteOptions {
  /** Formats an amount for the note. Leave it out to name the days alone. */
  money?: (value: number) => string;
  /** Counts already taken, so a named day can say it was counted. */
  closes?: DayClose[];
}

/**
 * The words a delete puts in front of its question when the row sits on a day
 * that is already behind us. Deleting a receipt or a refund on that day
 * rewrites a Cash-up total the shop has already counted. Empty when the row
 * is dated today or later.
 */
export function pastDayDeleteNote(
  row: 'receipt' | 'refund',
  date: string,
  on = today(),
  options: MoneyNoteOptions = {},
): string {
  if (!date || date >= on) return '';
  return `This ${row} is dated ${prettyDate(date)}. Deleting it changes the Cash-up total for that past day. ${closedDaySentence(date, options)}`;
}

/**
 * The words a save puts in front of its question when the new receipt or
 * refund sits on a day that is already behind us. Adding money to a past day
 * raises or lowers a Cash-up total the shop has already counted. Empty when
 * the row is dated today or later.
 */
export function pastDaySaveNote(
  row: 'receipt' | 'refund',
  date: string,
  on = today(),
  options: MoneyNoteOptions = {},
): string {
  if (!date || date >= on) return '';
  return `This ${row} is dated ${prettyDate(date)}. Saving it changes the Cash-up total for that past day. ${closedDaySentence(date, options)}`;
}

/** Sun, Dec 6 → "Sun, Dec 6"; two days → "Sun, Dec 6 and Mon, Dec 7". */
function dayList(days: string[], describe?: (date: string) => string): string {
  const named = days.map((date) => describe?.(date) ?? prettyDate(date));
  if (named.length <= 1) return named[0] ?? '';
  return `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
}

/** Up to three days by name, then a count, so a long list stays readable. */
function dayListShort(days: string[]): string {
  if (days.length <= 3) return dayList(days);
  return `${days.slice(0, 2).map(prettyDate).join(', ')} and ${days.length - 2} more days`;
}

/** Says the named day was already counted, when the count is still on record. */
function closedDaySentence(date: string, { money, closes }: MoneyNoteOptions): string {
  const close = closes?.find((item) => item.date === date && !item.reopenedAt);
  if (!close) return '';
  return money
    ? `That day was closed with ${money(close.countedCash)} counted. `
    : 'That day is already closed. ';
}

/** One day in a warning: its name, then what the day holds in brackets. */
function describeDay(day: DayMoney, money?: (value: number) => string): string {
  const parts: string[] = [];
  if (money && day.taken > 0) parts.push(`${money(day.taken)} taken`);
  if (money && day.refunded > 0) parts.push(`${money(day.refunded)} refunded`);
  if (day.countedCash !== undefined) {
    parts.push(money ? `closed with ${money(day.countedCash)} counted` : 'already closed');
  }
  return parts.length === 0 ? prettyDate(day.date) : `${prettyDate(day.date)} (${parts.join(', ')})`;
}

/** The days of a warning, each with its amounts where a formatter is given. */
function dayListMoney(days: DayMoney[], money?: (value: number) => string): string {
  return dayList(
    days.map((day) => day.date),
    (date) => {
      const day = days.find((entry) => entry.date === date);
      return day ? describeDay(day, money) : prettyDate(date);
    },
  );
}

/**
 * The words a work order delete puts in front of its question when the delete
 * also erases records dated on days already behind us. Deleting the work order
 * rewrites the Cash-up total for each of those days, so the question names
 * them. Empty when every record is dated today or later.
 */
export function jobDeletePastDaysNote(
  jobId: ID,
  payments: Payment[],
  creditMoves: CreditMove[] = [],
  on = today(),
  options: MoneyNoteOptions = {},
): string {
  const days = new Set<string>();
  const keep = (date: string) => {
    if (date && date < on) days.add(date);
  };
  payments.filter((payment) => payment.jobId === jobId).forEach((payment) => keep(payment.date));
  creditMoves
    .filter((move) => move.fromJobId === jobId || move.toJobId === jobId)
    .forEach((move) => keep(move.date));
  const list = [...days].sort();
  if (list.length === 0) return '';
  const names = dayList(list);
  const closed = closedDaysSentence(list, options);
  return (
    list.length === 1
      ? `This work order has records dated ${names}. Deleting it changes the Cash-up total for that past day. `
      : `This work order has records dated ${names}. Deleting it changes the Cash-up totals for those past days. `
  ) + closed;
}

/** One sentence per closed day in the list, using the count on record. */
function closedDaysSentence(days: string[], { money, closes }: MoneyNoteOptions): string {
  if (!closes || closes.length === 0) return '';
  return days
    .map((date) => {
      const close = closes.find((item) => item.date === date && !item.reopenedAt);
      if (!close) return '';
      return money
        ? `${prettyDate(date)} was closed with ${money(close.countedCash)} counted. `
        : `${prettyDate(date)} is already closed. `;
    })
    .join('');
}

/**
 * The words a replace adds about covered days. A restore or a reset drops the
 * counts taken on this device, and those counts are the shop's own record, so
 * the question says how many are lost and which ones.
 */
export function closedDaysDroppedNote(closes: DayClose[]): string {
  const days = [...new Set(closes.map((close) => close.date))].sort();
  if (days.length === 0) return '';
  return days.length === 1
    ? `This also drops the closed day ${dayList(days)} and its counted cash. `
    : `This also drops ${days.length} closed days and their counted cash: ${dayListShort(days)}. `;
}

/** Every past day that holds a receipt or a refund, oldest first. */
export function pastMoneyDays(
  payments: Payment[],
  creditMoves: CreditMove[] = [],
  on = today(),
  closes: DayClose[] = [],
): DayMoney[] {
  const days = new Map<string, DayMoney>();
  const day = (date: string) => {
    const found = days.get(date);
    if (found) return found;
    const close = closes.find((item) => item.date === date && !item.reopenedAt);
    const entry: DayMoney = {
      date,
      taken: 0,
      refunded: 0,
      ...(close ? { countedCash: close.countedCash } : {}),
    };
    days.set(date, entry);
    return entry;
  };
  payments.forEach((payment) => {
    if (payment.date && payment.date < on) day(payment.date).taken += payment.amount;
  });
  creditMoves
    .filter((move) => move.kind === 'refund')
    .forEach((move) => {
      if (move.date && move.date < on) day(move.date).refunded += move.amount;
    });
  return [...days.values()]
    .map((entry) => ({ ...entry, taken: round2(entry.taken), refunded: round2(entry.refunded) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** One day's whole total: what came in, less what went out. */
export function dayMoneyTotal(day?: DayMoney): number {
  return round2((day?.taken ?? 0) - (day?.refunded ?? 0));
}

/**
 * The line a restore writes for one past day. The day's own total is what
 * Cash-up shows for it, so the log says the total before the restore and the
 * total after. A day on one side of the restore holds no money and reads 0.
 */
export function restoredDayDetail(
  before: DayMoney | undefined,
  after: DayMoney | undefined,
  money: (value: number) => string,
): string {
  return `Backup restored; the total went from ${money(dayMoneyTotal(before))} to ${money(
    dayMoneyTotal(after),
  )}`;
}

/**
 * The words a replace puts in front of its question when the records it drops
 * sit on days already behind us. Restoring a backup or resetting the demo shop
 * removes receipts and refunds, so the Cash-up totals for those days change.
 * Empty when the shop holds no money on a past day.
 */
export function moneyHistoryDaysNote(
  payments: Payment[],
  creditMoves: CreditMove[] = [],
  on = today(),
  options: MoneyNoteOptions = {},
): string {
  const list = pastMoneyDays(payments, creditMoves, on, options.closes ?? []);
  if (list.length === 0) return '';
  const names = dayListMoney(list, options.money);
  return list.length === 1
    ? `The shop has money records dated ${names}. This changes the Cash-up total for that past day. `
    : `The shop has money records dated ${names}. This changes the Cash-up totals for those past days. `;
}

/**
 * The words a restore puts in front of its question when the data on its way in
 * holds money on days already behind us. The incoming file becomes the shop's
 * records, so those past Cash-up totals change. Empty when none of the incoming
 * records is dated before today.
 */
export function incomingMoneyDaysNote(
  payments: Payment[],
  creditMoves: CreditMove[] = [],
  on = today(),
  source = 'This backup',
  options: MoneyNoteOptions & {
    /** Past days the open shop holds and the incoming data does not. */
    missingDays?: string[];
  } = {},
): string {
  const list = pastMoneyDays(payments, creditMoves, on, options.closes ?? []);
  const missing = [...(options.missingDays ?? [])].sort();
  let note = '';
  if (list.length > 0) {
    const names = dayListMoney(list, options.money);
    note +=
      list.length === 1
        ? `${source} has money records dated ${names}. Restoring it changes the Cash-up total for that past day. `
        : `${source} has money records dated ${names}. Restoring it changes the Cash-up totals for those past days. `;
  }
  if (missing.length > 0) {
    note += `The shop has totals for ${dayListShort(missing)} that this data does not have. ${
      missing.length === 1 ? 'That total is' : 'Those totals are'
    } removed too. `;
  }
  return note;
}

/**
 * The words that explain the receipts an upgrade has just written. Older shops
 * only had a paid flag, so each paid work order becomes a cash receipt dated
 * the day the work order was opened — a past day the shop may have counted.
 */
export function migratedMoneyNotice(days: string[]): string {
  if (days.length === 0) return '';
  const names = dayList(days);
  return days.length === 1
    ? `Older paid work orders became cash receipts dated ${names}. Check the Cash-up total for that past day.`
    : `Older paid work orders became cash receipts dated ${names}. Check the Cash-up totals for those past days.`;
}

/** Payments recorded against one job, newest first. */
export function paymentsForJob(payments: Payment[], jobId: ID): Payment[] {
  return payments
    .filter((payment) => payment.jobId === jobId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

/** Credit moved into or out of one job, newest first. */
export function creditMovesForJob(moves: CreditMove[], jobId: ID): CreditMove[] {
  return moves
    .filter((move) => move.fromJobId === jobId || move.toJobId === jobId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

/**
 * What a job has actually settled: direct receipts, plus credit applied from
 * another job, minus credit moved away or refunded to the customer.
 */
export function jobPaymentTotals(
  job: Job,
  payments: Payment[],
  taxRate: number,
  creditMoves: CreditMove[] = [],
) {
  const { total } = jobTotals(job, taxRate);
  const received = payments
    .filter((payment) => payment.jobId === job.id)
    .reduce((sum, payment) => sum + payment.amount, 0);
  const appliedHere = creditMoves
    .filter((move) => move.toJobId === job.id)
    .reduce((sum, move) => sum + move.amount, 0);
  const movedAway = creditMoves
    .filter((move) => move.fromJobId === job.id)
    .reduce((sum, move) => sum + move.amount, 0);
  const paid = round2(received + appliedHere - movedAway);
  const balance = round2(total - paid);
  const credit = balance < 0 ? round2(-balance) : 0;
  const status: PaymentStatus = paid <= 0 ? 'unpaid' : balance > 0 ? 'partial' : 'paid';
  return { total, paid, credit, balance, status };
}

/** Credit one job has already sent to another job or refunded to the customer. */
export function creditSentAway(creditMoves: CreditMove[], jobId: ID): number {
  return round2(
    creditMoves
      .filter((move) => move.fromJobId === jobId)
      .reduce((sum, move) => sum + move.amount, 0),
  );
}

export interface JobHeldMoney {
  receipts: number;
  receiptCount: number;
  refunds: number;
  refundCount: number;
  transfers: number;
  transferCount: number;
  /** True when deleting the work order erases money records. */
  held: boolean;
}

/**
 * Money a work order still holds. Deleting the work order erases its receipts,
 * its refunds and any credit moved to or from it, so Cash-up then shows a
 * different total for the days involved. The caller names these amounts in the
 * warning before the delete. All zero and `held: false` means no money is lost.
 */
export function jobHeldMoney(
  jobId: ID,
  payments: Payment[],
  creditMoves: CreditMove[] = [],
): JobHeldMoney {
  const receipts = payments.filter((payment) => payment.jobId === jobId);
  const refunds = creditMoves.filter(
    (move) => move.fromJobId === jobId && move.kind === 'refund',
  );
  const transfers = creditMoves.filter(
    (move) =>
      move.kind === 'transfer' && (move.fromJobId === jobId || move.toJobId === jobId),
  );
  const sum = (entries: { amount: number }[]) =>
    round2(entries.reduce((total, entry) => total + entry.amount, 0));
  return {
    receipts: sum(receipts),
    receiptCount: receipts.length,
    refunds: sum(refunds),
    refundCount: refunds.length,
    transfers: sum(transfers),
    transferCount: transfers.length,
    held: receipts.length > 0 || refunds.length > 0 || transfers.length > 0,
  };
}

/**
 * Credit the shop owes customers on open work orders. Cash-up counts cash
 * only, so this total is the shop's own debt and must be visible on its own.
 */
export function creditHeld(
  jobs: Job[],
  payments: Payment[],
  taxRate: number,
  creditMoves: CreditMove[] = [],
): { total: number; count: number } {
  let total = 0;
  let count = 0;
  jobs
    .filter((job) => job.status !== 'estimate')
    .forEach((job) => {
      const { credit } = jobPaymentTotals(job, payments, taxRate, creditMoves);
      if (credit > 0.004) {
        total += credit;
        count += 1;
      }
    });
  return { total: round2(total), count };
}

/** One work order that holds credit, with the customer who paid it. */
export interface JobCredit {
  jobId: ID;
  number: number;
  name: string;
  credit: number;
}

/**
 * Work orders that hold credit to use or refund, largest credit first. The shop
 * can then open the work order and move the credit or pay it back. An estimate
 * is not a sale yet, so it never holds credit.
 */
export function creditJobs(
  jobs: Job[],
  customers: Customer[],
  payments: Payment[],
  taxRate: number,
  creditMoves: CreditMove[] = [],
): JobCredit[] {
  return jobs
    .filter((job) => job.status !== 'estimate')
    .map((job) => {
      const { credit } = jobPaymentTotals(job, payments, taxRate, creditMoves);
      const customer = customers.find((entry) => entry.id === job.customerId);
      return {
        jobId: job.id,
        number: job.number,
        name: customer?.name ?? 'Customer',
        credit,
      };
    })
    .filter((row) => row.credit > 0.004)
    .sort((a, b) => b.credit - a.credit || a.number - b.number);
}

/** One refund paid back to a customer, from the work order that held the credit. */
export interface JobRefund {
  moveId: ID;
  jobId: ID;
  /** Work order number, or null when the work order was deleted. */
  number: number | null;
  name: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  date: string;
}

/**
 * Refunds paid back to customers, newest first. Each row keeps the work order
 * that held the credit, so the shop can open it and check the refund.
 */
export function refundRows(
  jobs: Job[],
  customers: Customer[],
  creditMoves: CreditMove[] = [],
): JobRefund[] {
  return creditMoves
    .filter((move) => move.kind === 'refund')
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((move) => {
      const job = jobs.find((entry) => entry.id === move.fromJobId);
      const customer = job ? customers.find((entry) => entry.id === job.customerId) : undefined;
      return {
        moveId: move.id,
        jobId: move.fromJobId,
        number: job?.number ?? null,
        name: customer?.name ?? 'Customer',
        amount: move.amount,
        method: move.method ?? 'cash',
        reference: move.reference,
        date: move.date,
      };
    });
}

/** Receipts and refunds between two trading days, both ends included. */
export function collectionsBetween(
  payments: Payment[],
  from: string,
  to: string,
  creditMoves: CreditMove[] = [],
) {
  const inside = (date: string) => date >= from && date <= to;
  const receipts = payments.filter((payment) => inside(payment.date));
  const refunds = creditMoves.filter((move) => move.kind === 'refund' && inside(move.date));
  const byMethod = PAYMENT_METHODS.map((method) => {
    const taken = receipts.filter((payment) => payment.method === method.id);
    const paidOut = refunds.filter((move) => (move.method ?? 'cash') === method.id);
    const receiptTotal = round2(taken.reduce((sum, payment) => sum + payment.amount, 0));
    const refundTotal = round2(paidOut.reduce((sum, move) => sum + move.amount, 0));
    return {
      ...method,
      count: taken.length,
      refundCount: paidOut.length,
      receipts: receiptTotal,
      refunds: refundTotal,
      net: round2(receiptTotal - refundTotal),
    };
  });
  const receiptTotal = round2(receipts.reduce((sum, payment) => sum + payment.amount, 0));
  const refundTotal = round2(refunds.reduce((sum, move) => sum + move.amount, 0));
  return {
    from,
    to,
    receiptCount: receipts.length,
    refundCount: refunds.length,
    receipts: receiptTotal,
    refunds: refundTotal,
    net: round2(receiptTotal - refundTotal),
    byMethod,
  };
}

/** A refund this large must carry a reference, so the payout can be checked. */
export const LARGE_REFUND = 1000;

export function refundNeedsReference(amount: number): boolean {
  return Number.isFinite(amount) && amount >= LARGE_REFUND - 0.004;
}

/**
 * The method the job's money came in by. A refund should go back the same way
 * by default, so cash is not paid out for a card or bank receipt.
 */
export function fundingMethod(payments: Payment[], jobId: ID): PaymentMethod {
  const newest = paymentsForJob(payments, jobId)[0];
  return newest?.method ?? 'cash';
}

/**
 * Credit an edit would hand back on a job that already sent money away.
 * The receipts that funded that move were taken against the old total, so a
 * lower total must not make the same money refundable a second time. A cheaper
 * line drops the total the same way a lower rate does, so both are measured the
 * same way. Credit the job already carried is the baseline and is not counted
 * twice, so unrelated edits on a job that has credit still save. Zero means the
 * edit is safe to save.
 */
export function editCreditHandback(
  written: Job,
  edited: Job,
  payments: Payment[],
  taxRate: number,
  creditMoves: CreditMove[] = [],
): number {
  if (creditSentAway(creditMoves, written.id) <= 0) return 0;
  const settled = jobPaymentTotals(written, payments, taxRate, creditMoves).credit;
  const after = jobPaymentTotals(edited, payments, taxRate, creditMoves).credit;
  const handback = round2(after - settled);
  return handback > 0.004 ? handback : 0;
}

/**
 * Credit that has already moved off a job must stay covered by a receipt.
 * Deleting the receipt that paid for it would leave the job owing more than its
 * own total, so the delete is refused while any credit would be unfunded.
 * Returns the uncovered amount — zero means the receipt is safe to delete.
 */
export function paymentDeleteShortfall(
  job: Job,
  payments: Payment[],
  payment: Payment,
  taxRate: number,
  creditMoves: CreditMove[] = [],
): number {
  const remaining = payments.filter((entry) => entry.id !== payment.id);
  const { paid } = jobPaymentTotals(job, remaining, taxRate, creditMoves);
  return paid < -0.004 ? round2(-paid) : 0;
}

/**
 * Cash taken on a calendar day. Refunds paid out that day reduce the total, so
 * the drawer matches what was collected. Credit moved between jobs is not cash
 * and never appears here.
 */
export function collectionsOn(payments: Payment[], date: string, creditMoves: CreditMove[] = []) {
  const receipts = payments
    .filter((payment) => payment.date === date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const refunds = creditMoves
    .filter((move) => move.kind === 'refund' && move.date === date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const byMethod = PAYMENT_METHODS.map((method) => {
    const matching = receipts.filter((payment) => payment.method === method.id);
    const refunded = refunds.filter((move) => (move.method ?? 'cash') === method.id);
    return {
      ...method,
      count: matching.length,
      refunds: refunded.length,
      amount: round2(
        matching.reduce((sum, payment) => sum + payment.amount, 0) -
          refunded.reduce((sum, move) => sum + move.amount, 0),
      ),
    };
  });

  const receiptTotal = round2(receipts.reduce((sum, payment) => sum + payment.amount, 0));
  const refundTotal = round2(refunds.reduce((sum, move) => sum + move.amount, 0));

  return {
    date,
    receipts,
    refunds,
    count: receipts.length,
    refundCount: refunds.length,
    receiptTotal,
    refundTotal,
    total: round2(receiptTotal - refundTotal),
    byMethod,
  };
}

/** One row per day that saw a receipt or a refund, newest day first. */
export function collectionDays(payments: Payment[], creditMoves: CreditMove[] = []) {
  const days = new Map<
    string,
    { date: string; total: number; count: number; refunds: number }
  >();
  const dayFor = (date: string) => {
    const day = days.get(date) ?? { date, total: 0, count: 0, refunds: 0 };
    days.set(date, day);
    return day;
  };

  payments.forEach((payment) => {
    const day = dayFor(payment.date);
    day.total = round2(day.total + payment.amount);
    day.count += 1;
  });
  creditMoves
    .filter((move) => move.kind === 'refund')
    .forEach((move) => {
      const day = dayFor(move.date);
      day.total = round2(day.total - move.amount);
      day.refunds += 1;
    });

  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Older shops only had a paid/unpaid switch. Turn each paid work order into a
 * single cash payment so the balance history survives the upgrade.
 */
export function migrateLegacyPayments(jobs: Job[], taxRate: number): Payment[] {
  const payments: Payment[] = [];
  jobs.forEach((job) => {
    const legacy = (job as Job & { paid?: boolean }).paid;
    if (legacy !== true) return;
    const { total } = jobTotals(job, taxRate);
    if (total <= 0) return;
    const created = job.createdAt.slice(0, 10);
    payments.push({
      id: `legacy-${job.id}`,
      jobId: job.id,
      amount: total,
      method: 'cash',
      reference: 'Migrated from paid flag',
      date: /^\d{4}-\d{2}-\d{2}$/.test(created) ? created : today(),
      createdAt: job.createdAt,
    });
  });
  return payments;
}
