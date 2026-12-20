import type {
  AppState,
  CreditMove,
  MonthlyShopCost,
  Payment,
  TaxFilingMark,
  TaxProfile,
  TaxRegime,
} from '../types';
import { formatMoney, isoDate, today, uid } from './format';
import { jobProfit } from './profit';
import { shopCostTotal } from './shopCosts';

const round2 = (value: number) => Math.round(value * 100) / 100;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const PERCENTAGE_TAX_RATE = 0.03;
const VAT_RATE = 0.12;
const EIGHT_PERCENT = 0.08;
const EIGHT_PERCENT_DEDUCTION = 250_000;
const VAT_THRESHOLD = 3_000_000;
const OSD_RATE = 0.4;
/** A return that is due within this many days shows as due soon. */
const DUE_SOON_DAYS = 14;

export const DEFAULT_TAX_PROFILE: TaxProfile = {
  registeredName: '',
  tin: '',
  rdo: '',
  address: '',
  regime: 'non-vat-graduated',
  hasEmployees: false,
  withholdsExpanded: false,
  mixedIncome: false,
  vatInclusive: true,
};

const REGIMES: readonly TaxRegime[] = ['non-vat-graduated', 'non-vat-8', 'vat'];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function text(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

/** Reads a saved BIR profile, repairing missing or unknown fields. */
export function taxProfileFrom(value: unknown): TaxProfile {
  const entry = (
    typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}
  ) as Record<string, unknown>;
  return {
    registeredName: text(entry.registeredName, 80),
    tin: text(entry.tin, 20),
    rdo: text(entry.rdo, 8),
    address: text(entry.address, 200),
    regime: REGIMES.includes(entry.regime as TaxRegime)
      ? (entry.regime as TaxRegime)
      : DEFAULT_TAX_PROFILE.regime,
    hasEmployees: entry.hasEmployees === true,
    withholdsExpanded: entry.withholdsExpanded === true,
    mixedIncome: entry.mixedIncome === true,
    vatInclusive: entry.vatInclusive !== false,
  };
}

/** Reads the filed marks of a backup or a saved shop, skipping broken rows. */
export function taxFilingsFrom(value: unknown): TaxFilingMark[] {
  if (!Array.isArray(value)) return [];
  const marks: TaxFilingMark[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const form = text(entry.form, 12).toUpperCase();
    const year =
      typeof entry.year === 'number' && Number.isInteger(entry.year) && entry.year >= 2000 && entry.year <= 2200
        ? entry.year
        : 0;
    const period = text(entry.period, 8);
    const filedOn = typeof entry.filedOn === 'string' && DATE.test(entry.filedOn) ? entry.filedOn : '';
    if (!form || !year || !period || !filedOn) continue;
    const key = filingKey(form, year, period);
    if (seen.has(key)) continue;
    seen.add(key);
    const amount = typeof entry.amount === 'number' ? entry.amount : Number(entry.amount);
    marks.push({
      id: text(entry.id, 64) || uid(),
      form,
      year,
      period,
      filedOn,
      reference: text(entry.reference, 60),
      amount: Number.isFinite(amount) && amount >= 0 ? round2(amount) : 0,
      note: text(entry.note, 240),
    });
  }
  return marks;
}

function filingKey(form: string, year: number, period: string): string {
  return `${form}:${year}:${period}`;
}

/** The BIR profile in force, with the shop name and address filling blanks. */
export function taxProfileOf(state: Pick<AppState, 'settings' | 'taxProfile'>): TaxProfile {
  const saved = taxProfileFrom(state.taxProfile);
  return {
    ...saved,
    registeredName: saved.registeredName || state.settings.shopName,
    address: saved.address || state.settings.address || '',
  };
}

/** A date the user can read: `2026-04-27` becomes `Apr 27, 2026`. */
export function longDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Moves a due date that lands on a weekend to the next Monday. */
function workingDay(year: number, month: number, day: number): string {
  const date = new Date(year, month - 1, day, 12);
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() + 1);
  return isoDate(date);
}

/** Last day of `month` (1-based, may be 13 to mean January next year), moved off a weekend. */
function endOfMonthWorking(year: number, month: number): string {
  const date = new Date(year, month, 0, 12);
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() + 1);
  return isoDate(date);
}

function monthBounds(year: number, month: number): { from: string; to: string } {
  const last = new Date(year, month, 0, 12).getDate();
  const padded = String(month).padStart(2, '0');
  return { from: `${year}-${padded}-01`, to: `${year}-${padded}-${String(last).padStart(2, '0')}` };
}

function quarterBounds(year: number, quarter: 1 | 2 | 3 | 4): { from: string; to: string } {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = quarter * 3;
  const start = monthBounds(year, startMonth);
  const end = monthBounds(year, endMonth);
  return { from: start.from, to: end.to };
}

function quarterRangeLabel(year: number, quarter: 1 | 2 | 3 | 4): string {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = quarter * 3;
  return `${MONTH_SHORT[startMonth - 1]} 1 – ${MONTH_SHORT[endMonth - 1]} ${new Date(year, endMonth, 0, 12).getDate()}, ${year}`;
}

/** The shared period fields of a yearly return. */
function yearBounds(year: number) {
  return {
    period: 'year',
    periodLabel: String(year),
    rangeLabel: `Jan 1 – Dec 31, ${year}`,
    from: `${year}-01-01`,
    to: `${year}-12-31`,
  };
}

function utcDay(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/** Days from `on` to `due`: 0 on the due day, negative after it. */
export function daysUntil(due: string, on = today()): number {
  return Math.round(utcDay(due) - utcDay(on));
}

interface TaxReceipts {
  receipts: number;
  refunds: number;
  net: number;
}

/** Payments received in a span, less the refunds paid out in it. */
function receiptsBetween(
  payments: Payment[],
  creditMoves: CreditMove[],
  from: string,
  to: string,
): TaxReceipts {
  const inside = (date: string) => date >= from && date <= to;
  const receipts = round2(
    payments.filter((payment) => inside(payment.date)).reduce((sum, payment) => sum + payment.amount, 0),
  );
  const refunds = round2(
    creditMoves
      .filter((move) => move.kind === 'refund' && inside(move.date))
      .reduce((sum, move) => sum + move.amount, 0),
  );
  return { receipts, refunds, net: round2(receipts - refunds) };
}

/** Quarterly percentage tax on net receipts. */
export function percentageTax(net: number): number {
  return round2(Math.max(0, net) * PERCENTAGE_TAX_RATE);
}

/**
 * Splits net receipts into VATable sales and output VAT. A VAT-inclusive price
 * already holds the 12%, so the VAT is 12/112 of it; an exclusive price adds 12%.
 */
export function vatOn(net: number, inclusive: boolean): { vatableSales: number; outputVat: number } {
  const amount = Math.max(0, net);
  if (inclusive) {
    const vatableSales = round2((amount * 100) / 112);
    return { vatableSales, outputVat: round2(amount - vatableSales) };
  }
  return { vatableSales: round2(amount), outputVat: round2(amount * VAT_RATE) };
}

/** Graduated income tax table for 2023 onward. */
export function graduatedIncomeTax(taxable: number): number {
  const income = Math.max(0, taxable);
  if (income <= 250_000) return 0;
  if (income <= 400_000) return round2((income - 250_000) * 0.15);
  if (income <= 800_000) return round2(22_500 + (income - 400_000) * 0.2);
  if (income <= 2_000_000) return round2(102_500 + (income - 800_000) * 0.25);
  if (income <= 8_000_000) return round2(402_500 + (income - 2_000_000) * 0.3);
  return round2(2_202_500 + (income - 8_000_000) * 0.35);
}

/** Taxable income under the 40% optional standard deduction. */
function osdTaxableIncome(gross: number): number {
  return round2(Math.max(0, gross) * (1 - OSD_RATE));
}

export type TaxReturnKind =
  | 'percentage'
  | 'vat'
  | 'income-quarter'
  | 'income-annual'
  | 'payroll-month'
  | 'payroll-annual'
  | 'ewt-month'
  | 'ewt-quarter'
  | 'ewt-annual';

export type TaxReturnStatus = 'filed' | 'overdue' | 'due' | 'upcoming';

export type TaxShopState = Pick<
  AppState,
  'payments' | 'creditMoves' | 'settings' | 'taxProfile' | 'taxFilings' | 'jobs' | 'shopCosts'
>;

export interface TaxReturnEntry {
  key: string;
  form: string;
  title: string;
  year: number;
  /** `Q1`–`Q4`, `01`–`12` or `year`. */
  period: string;
  periodLabel: string;
  rangeLabel: string;
  from: string;
  to: string;
  due: string;
  kind: TaxReturnKind;
  /** Estimated amount from recorded receipts. Null when the app has no data for it. */
  amount: number | null;
  amountHint: string;
  warning: string;
  status: TaxReturnStatus;
  daysLeft: number;
  filed?: TaxFilingMark;
}

const MONTHLY_EWT = [1, 2, 4, 5, 7, 8, 10, 11];

interface PeriodExpenses {
  /** Parts cost of billed work orders opened in the period's months. */
  partsCost: number;
  /** Rent, wages, utilities and supplies for the months entered in the period. */
  shopCost: number;
  /** Parts cost plus shop costs. */
  total: number;
  /** Months in the period with shop costs entered. */
  monthsWithCosts: number;
  /** Calendar months in the period. */
  months: number;
  /** Work orders in the period with a part line that has no cost. */
  missingCostJobs: number;
}

/** Month keys, `YYYY-MM`, from the month of `from` to the month of `to`. */
function monthKeysBetween(from: string, to: string): string[] {
  const end = to.slice(0, 7);
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const keys: string[] = [];
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return keys;
  for (let count = 0; count < 120; count += 1) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (key > end) break;
    keys.push(key);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return keys;
}

/** Actual expenses for a span of months: parts cost plus shop costs. */
function expensesFor(
  state: Pick<TaxShopState, 'jobs' | 'shopCosts'>,
  from: string,
  to: string,
): PeriodExpenses {
  const months = monthKeysBetween(from, to);
  const inside = new Set(months);
  let partsCost = 0;
  let missingCostJobs = 0;
  (state.jobs ?? []).forEach((job) => {
    if (job.status === 'estimate' || !inside.has(job.createdAt.slice(0, 7))) return;
    const profit = jobProfit(job);
    partsCost += profit.partsCost;
    if (profit.missingCost) missingCostJobs += 1;
  });
  const costs = new Map<string, MonthlyShopCost>();
  (state.shopCosts ?? []).forEach((cost) => {
    if (inside.has(cost.month) && !costs.has(cost.month)) costs.set(cost.month, cost);
  });
  let shopCost = 0;
  costs.forEach((cost) => {
    shopCost += shopCostTotal(cost);
  });
  partsCost = round2(partsCost);
  shopCost = round2(shopCost);
  return {
    partsCost,
    shopCost,
    total: round2(partsCost + shopCost),
    monthsWithCosts: costs.size,
    months: months.length,
    missingCostJobs,
  };
}

type IncomeMethod = '8%' | 'osd' | 'itemized';

interface IncomeFigures {
  /** Method the estimate uses: 8%, 40% deduction, or actual expenses. */
  method: IncomeMethod;
  /** Deduction used by the chosen method. */
  deduction: number;
  taxable: number;
  tax: number;
  /** The two graduated estimates, whichever method is used. */
  osdDeduction: number;
  osdTaxable: number;
  osdTax: number;
  expenseTaxable: number;
  expensesTax: number;
}

const METHOD_LABEL: Record<IncomeMethod, string> = {
  '8%': '8% option',
  osd: '40% optional standard deduction',
  itemized: 'actual expenses from shop records',
};

/**
 * Income tax to date. The 8% option never deducts expenses. The graduated
 * table compares the 40% optional standard deduction with actual expenses
 * (parts cost and shop costs) and uses the lower tax.
 */
function incomeFigures(profile: TaxProfile, netToDate: number, expenses: number): IncomeFigures {
  if (profile.regime === 'non-vat-8') {
    const deduction = profile.mixedIncome ? 0 : EIGHT_PERCENT_DEDUCTION;
    const taxable = round2(Math.max(0, netToDate - deduction));
    const tax = round2(taxable * EIGHT_PERCENT);
    return {
      method: '8%',
      deduction,
      taxable,
      tax,
      osdDeduction: 0,
      osdTaxable: 0,
      osdTax: 0,
      expenseTaxable: 0,
      expensesTax: 0,
    };
  }
  const osdTaxable = osdTaxableIncome(netToDate);
  const osdDeduction = round2(Math.max(0, netToDate - osdTaxable));
  const osdTax = graduatedIncomeTax(osdTaxable);
  const expenseTaxable = round2(Math.max(0, netToDate - expenses));
  const expensesTax = graduatedIncomeTax(expenseTaxable);
  const useExpenses = expensesTax < osdTax;
  return {
    method: useExpenses ? 'itemized' : 'osd',
    deduction: useExpenses ? expenses : osdDeduction,
    taxable: useExpenses ? expenseTaxable : osdTaxable,
    tax: useExpenses ? expensesTax : osdTax,
    osdDeduction,
    osdTaxable,
    osdTax,
    expenseTaxable,
    expensesTax,
  };
}

/** Notes that say which expense data is missing from the estimate. */
function expenseNotes(expenses: PeriodExpenses, periodLabel: string): string[] {
  const notes: string[] = [];
  if (expenses.monthsWithCosts === 0) {
    notes.push(
      `No shop costs are entered for ${periodLabel}. Add them on the Dashboard to include rent, wages, utilities and supplies in this estimate.`,
    );
  } else if (expenses.monthsWithCosts < expenses.months) {
    const missing = expenses.months - expenses.monthsWithCosts;
    notes.push(
      `Shop costs are entered for ${expenses.monthsWithCosts} of ${expenses.months} months in ${periodLabel}. Add the other ${missing} on the Dashboard to include them in this estimate.`,
    );
  }
  if (expenses.missingCostJobs > 0) {
    const count = expenses.missingCostJobs;
    notes.push(
      `${count} work order${count === 1 ? '' : 's'} in ${periodLabel} ${
        count === 1 ? 'has' : 'have'
      } no part cost, so parts cost may be too low.`,
    );
  }
  return notes;
}

function netToMonth(
  state: Pick<TaxShopState, 'payments' | 'creditMoves'>,
  year: number,
  month: number,
): number {
  const end = monthBounds(year, month).to;
  return receiptsBetween(state.payments ?? [], state.creditMoves ?? [], `${year}-01-01`, end).net;
}

/**
 * Every BIR return the shop files for one tax year, oldest deadline first.
 * Amounts come from the payments and refunds recorded in the app; payroll and
 * expanded withholding amounts are left for the shop to fill in.
 */
export function buildTaxReturns(state: TaxShopState, year: number, on = today()): TaxReturnEntry[] {
  const profile = taxProfileOf(state);
  const payments = state.payments ?? [];
  const creditMoves = state.creditMoves ?? [];
  const filings = state.taxFilings ?? [];
  const entries: TaxReturnEntry[] = [];

  const annualNet = netToMonth(state, year, 12);
  const warning =
    profile.regime !== 'vat' && annualNet > VAT_THRESHOLD
      ? profile.regime === 'non-vat-8'
        ? 'Receipts for the year pass ₱3,000,000. The 8% option is not allowed above the VAT threshold. Check your graduated income tax and VAT registration with your accountant.'
        : 'Receipts for the year pass ₱3,000,000, the VAT threshold. Check your VAT registration with your accountant.'
      : '';

  const add = (entry: Omit<TaxReturnEntry, 'key' | 'status' | 'daysLeft' | 'warning' | 'filed'>) => {
    const key = filingKey(entry.form, year, entry.period);
    const filed = filings.find(
      (mark) => mark.form === entry.form && mark.year === year && mark.period === entry.period,
    );
    const daysLeft = daysUntil(entry.due, on);
    const status: TaxReturnStatus = filed
      ? 'filed'
      : daysLeft < 0
        ? 'overdue'
        : daysLeft <= DUE_SOON_DAYS
          ? 'due'
          : 'upcoming';
    entries.push({
      ...entry,
      key,
      warning,
      status,
      daysLeft,
      ...(filed ? { filed } : {}),
    });
  };

  // Business tax: quarterly percentage tax or VAT.
  for (const quarter of [1, 2, 3, 4] as const) {
    const bounds = quarterBounds(year, quarter);
    const due = workingDay(year, quarter * 3 + 1, 25);
    const label = `Q${quarter} ${year}`;
    if (profile.regime === 'vat') {
      const split = vatOn(
        receiptsBetween(payments, creditMoves, bounds.from, bounds.to).net,
        profile.vatInclusive,
      );
      add({
        form: '2550Q',
        title: 'Quarterly VAT return',
        year,
        period: `Q${quarter}`,
        periodLabel: label,
        rangeLabel: quarterRangeLabel(year, quarter),
        from: bounds.from,
        to: bounds.to,
        due,
        kind: 'vat',
        amount: split.outputVat,
        amountHint: 'Output VAT before input VAT',
      });
    } else if (profile.regime === 'non-vat-graduated') {
      const net = receiptsBetween(payments, creditMoves, bounds.from, bounds.to).net;
      add({
        form: '2551Q',
        title: 'Quarterly percentage tax return',
        year,
        period: `Q${quarter}`,
        periodLabel: label,
        rangeLabel: quarterRangeLabel(year, quarter),
        from: bounds.from,
        to: bounds.to,
        due,
        kind: 'percentage',
        amount: percentageTax(net),
        amountHint: 'Estimated tax (3%)',
      });
    }
  }

  const expensesTo = (endMonth: number) =>
    expensesFor(state, `${year}-01-01`, monthBounds(year, endMonth).to);

  // Quarterly income tax, Q1 to Q3. Q4 is covered by the annual return.
  for (const quarter of [1, 2, 3] as const) {
    const bounds = quarterBounds(year, quarter);
    const cumulative = netToMonth(state, year, quarter * 3);
    const current = incomeFigures(profile, cumulative, expensesTo(quarter * 3).total);
    const before =
      quarter === 1
        ? 0
        : incomeFigures(
            profile,
            netToMonth(state, year, (quarter - 1) * 3),
            expensesTo((quarter - 1) * 3).total,
          ).tax;
    add({
      form: '1701Q',
      title: 'Quarterly income tax return',
      year,
      period: `Q${quarter}`,
      periodLabel: `Q${quarter} ${year}`,
      rangeLabel: quarterRangeLabel(year, quarter),
      from: bounds.from,
      to: bounds.to,
      due: workingDay(year, quarter * 3 + 2, 15),
      kind: 'income-quarter',
      amount: round2(current.tax - before),
      amountHint:
        profile.regime === 'non-vat-8'
          ? 'Estimated tax (8%)'
          : current.method === 'itemized'
            ? 'Estimated tax (graduated, actual expenses)'
            : 'Estimated tax (graduated, 40% deduction)',
    });
  }

  // Annual income tax return.
  {
    const annual = incomeFigures(profile, annualNet, expensesTo(12).total);
    const before = incomeFigures(profile, netToMonth(state, year, 9), expensesTo(9).total).tax;
    add({
      form: profile.mixedIncome || annual.method === 'itemized' ? '1701' : '1701A',
      title: 'Annual income tax return',
      year,
      ...yearBounds(year),
      due: workingDay(year + 1, 4, 15),
      kind: 'income-annual',
      amount: round2(annual.tax - before),
      amountHint: 'Estimated balance due',
    });
  }

  if (profile.hasEmployees) {
    for (let month = 1; month <= 12; month += 1) {
      const bounds = monthBounds(year, month);
      add({
        form: '1601-C',
        title: "Monthly withholding tax on employees' pay",
        year,
        period: String(month).padStart(2, '0'),
        periodLabel: `${MONTH_NAMES[month - 1]} ${year}`,
        rangeLabel: `${MONTH_NAMES[month - 1]} ${year}`,
        from: bounds.from,
        to: bounds.to,
        due: month === 12 ? workingDay(year + 1, 1, 15) : workingDay(year, month + 1, 10),
        kind: 'payroll-month',
        amount: null,
        amountHint: 'From payroll',
      });
    }
    add({
      form: '1604-C',
      title: "Annual summary of tax withheld on employees' pay",
      year,
      ...yearBounds(year),
      due: workingDay(year + 1, 1, 31),
      kind: 'payroll-annual',
      amount: null,
      amountHint: 'Annual summary',
    });
  }

  if (profile.withholdsExpanded) {
    for (const month of MONTHLY_EWT) {
      const bounds = monthBounds(year, month);
      add({
        form: '0619-E',
        title: 'Monthly expanded withholding tax',
        year,
        period: String(month).padStart(2, '0'),
        periodLabel: `${MONTH_NAMES[month - 1]} ${year}`,
        rangeLabel: `${MONTH_NAMES[month - 1]} ${year}`,
        from: bounds.from,
        to: bounds.to,
        due: workingDay(year, month + 1, 10),
        kind: 'ewt-month',
        amount: null,
        amountHint: 'From withholding records',
      });
    }
    for (const quarter of [1, 2, 3, 4] as const) {
      const bounds = quarterBounds(year, quarter);
      add({
        form: '1601-EQ',
        title: 'Quarterly expanded withholding tax return',
        year,
        period: `Q${quarter}`,
        periodLabel: `Q${quarter} ${year}`,
        rangeLabel: quarterRangeLabel(year, quarter),
        from: bounds.from,
        to: bounds.to,
        due: endOfMonthWorking(year, quarter * 3 + 1),
        kind: 'ewt-quarter',
        amount: null,
        amountHint: 'From withholding records',
      });
    }
    add({
      form: '1604-E',
      title: 'Annual information return of income payments',
      year,
      ...yearBounds(year),
      due: workingDay(year + 1, 3, 1),
      kind: 'ewt-annual',
      amount: null,
      amountHint: 'Annual summary',
    });
  }

  return entries.sort(
    (a, b) =>
      a.due.localeCompare(b.due) || a.form.localeCompare(b.form) || a.period.localeCompare(b.period),
  );
}

interface TaxSheetLine {
  label: string;
  detail?: string;
  /** Amount in pesos. `null` draws a blank line to fill in by hand. */
  amount: number | null;
  strong?: boolean;
}

export interface TaxSheet {
  key: string;
  form: string;
  title: string;
  periodLabel: string;
  rangeLabel: string;
  dueLabel: string;
  year: number;
  taxpayerName: string;
  tin: string;
  rdo: string;
  address: string;
  lines: TaxSheetLine[];
  notes: string[];
  warning: string;
  amount: number | null;
  amountHint: string;
  filed?: TaxFilingMark;
}

function monthShort(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return `${MONTH_SHORT[date.getMonth()]} ${date.getDate()}`;
}

/**
 * The printable filing sheet for one return. Figures come from the same
 * receipts and rules as the list, so the sheet and the screen cannot disagree.
 */
export function buildTaxSheet(
  state: TaxShopState,
  year: number,
  key: string,
  on = today(),
): TaxSheet | null {
  const entry = buildTaxReturns(state, year, on).find((item) => item.key === key);
  if (!entry) return null;
  const profile = taxProfileOf(state);
  const payments = state.payments ?? [];
  const creditMoves = state.creditMoves ?? [];

  const sheet = (
    lines: TaxSheetLine[],
    notes: string[],
  ): TaxSheet => ({
    key: entry.key,
    form: entry.form,
    title: entry.title,
    periodLabel: entry.periodLabel,
    rangeLabel: entry.rangeLabel,
    dueLabel: longDate(entry.due),
    year: entry.year,
    taxpayerName: profile.registeredName,
    tin: profile.tin,
    rdo: profile.rdo,
    address: profile.address,
    lines,
    notes,
    warning: entry.warning,
    amount: entry.amount,
    amountHint: entry.amountHint,
    ...(entry.filed ? { filed: entry.filed } : {}),
  });

  if (entry.kind === 'percentage') {
    const period = receiptsBetween(payments, creditMoves, entry.from, entry.to);
    return sheet(
      [
        { label: 'Receipts recorded in the app', amount: period.receipts },
        { label: 'Less: refunds paid in the period', amount: period.refunds },
        { label: 'Net gross sales/receipts', amount: period.net },
        {
          label: 'Percentage tax due',
          detail: '3% of net receipts',
          amount: percentageTax(period.net),
          strong: true,
        },
      ],
      [
        'Copy these amounts into BIR Form 2551Q in eBIRForms.',
        'Amounts come from payments recorded in this app for the period, less refunds paid.',
        'Keep your sales receipts and invoices for the period with your records.',
      ],
    );
  }

  if (entry.kind === 'vat') {
    const period = receiptsBetween(payments, creditMoves, entry.from, entry.to);
    const split = vatOn(period.net, profile.vatInclusive);
    return sheet(
      [
        { label: 'Receipts recorded in the app', amount: period.receipts },
        { label: 'Less: refunds paid in the period', amount: period.refunds },
        {
          label: 'Net receipts',
          detail: profile.vatInclusive ? 'Prices recorded include VAT' : 'Prices recorded exclude VAT',
          amount: period.net,
        },
        { label: 'VATable sales', amount: split.vatableSales },
        { label: 'Output VAT', detail: '12% VAT', amount: split.outputVat, strong: true },
        { label: 'Less: input VAT', detail: 'Enter from your VAT purchase receipts', amount: null },
        { label: 'VAT payable', detail: 'Output VAT less input VAT', amount: null, strong: true },
      ],
      [
        'Copy these amounts into BIR Form 2550Q in eBIRForms.',
        'Enter the input VAT from your purchase receipts, then subtract it from output VAT on the return.',
        profile.vatInclusive
          ? 'Net receipts are treated as VAT-inclusive, so VATable sales are 100/112 of the net receipts.'
          : 'Net receipts are treated as VAT-exclusive, so 12% VAT is added to them.',
      ],
    );
  }

  if (entry.kind === 'income-quarter') {
    const quarter = Number(entry.period.slice(1)) as 1 | 2 | 3;
    const cumulative = netToMonth(state, year, quarter * 3);
    const expenses = expensesFor(state, `${year}-01-01`, monthBounds(year, quarter * 3).to);
    const current = incomeFigures(profile, cumulative, expenses.total);
    const before =
      quarter === 1
        ? 0
        : incomeFigures(
            profile,
            netToMonth(state, year, (quarter - 1) * 3),
            expensesFor(state, `${year}-01-01`, monthBounds(year, (quarter - 1) * 3).to).total,
          ).tax;
    const payable = round2(current.tax - before);
    const span = `Jan 1 – ${monthShort(entry.to)}`;
    const earlier = quarter === 1 ? 0 : quarter - 1;
    const earlierDetail = quarter === 1 ? 'None yet' : `${earlier} earlier return${earlier === 1 ? '' : 's'}`;
    if (profile.regime === 'non-vat-8') {
      return sheet(
        [
          { label: 'Cumulative net receipts', detail: span, amount: cumulative },
          {
            label: 'Less: ₱250,000 deduction',
            detail: profile.mixedIncome ? 'Not used for mixed income' : 'For business income only',
            amount: current.deduction,
          },
          { label: 'Taxable amount', amount: current.taxable },
          { label: '8% income tax due to date', detail: '8% of the taxable amount', amount: current.tax },
          { label: 'Less: tax due on earlier 1701Q returns', detail: earlierDetail, amount: before },
          { label: 'Income tax payable for this quarter', amount: payable, strong: true },
        ],
        [
          'Copy these amounts into BIR Form 1701Q in eBIRForms.',
          'The 8% rate replaces the graduated income tax and the 3% percentage tax.',
          'The 8% option needs gross receipts of ₱3,000,000 or less and no VAT registration.',
          'The 8% option does not allow expenses. Parts cost and shop costs are not deducted from this estimate.',
          ...(profile.mixedIncome
            ? ['You also earn a salary, so the ₱250,000 deduction is not used. Enter salary details in eBIRForms.']
            : []),
        ],
      );
    }
    return sheet(
      [
        { label: 'Cumulative net receipts', detail: span, amount: cumulative },
        {
          label: 'Less: 40% optional standard deduction',
          detail: 'Option A: 40% of net receipts',
          amount: current.osdDeduction,
        },
        { label: 'Estimated taxable income with the 40% deduction', amount: current.osdTaxable },
        { label: 'Graduated income tax with the 40% deduction', amount: current.osdTax },
        {
          label: 'Less: parts cost of work orders',
          detail: 'Option B: from work orders opened in the period',
          amount: expenses.partsCost,
        },
        {
          label: 'Less: shop costs',
          detail: 'Rent, wages, utilities and supplies for the months in the period',
          amount: expenses.shopCost,
        },
        { label: 'Estimated taxable income with actual expenses', amount: current.expenseTaxable },
        { label: 'Graduated income tax with actual expenses', amount: current.expensesTax },
        {
          label: 'Estimated income tax due to date',
          detail: `Uses the lower of Option A and Option B: ${METHOD_LABEL[current.method]}`,
          amount: current.tax,
        },
        { label: 'Less: tax due on earlier 1701Q returns', detail: earlierDetail, amount: before },
        { label: 'Estimated income tax payable for this quarter', amount: payable, strong: true },
      ],
      [
        'Copy these amounts into BIR Form 1701Q in eBIRForms.',
        'This is an estimate. It uses the lower of the 40% optional standard deduction and actual expenses from shop records. Choose one method for the year and confirm it with your bookkeeper.',
        'Actual expenses are the parts cost of work orders opened in the period plus the shop costs entered for its months. Receipts are the payments recorded in the period.',
        ...(profile.mixedIncome ? ['You also earn a salary. Enter your own figures if needed.'] : []),
        ...expenseNotes(expenses, entry.periodLabel),
        profile.regime === 'vat'
          ? 'VAT (Form 2550Q) is filed separately.'
          : 'Percentage tax (Form 2551Q) is filed separately.',
      ],
    );
  }

  if (entry.kind === 'income-annual') {
    const annualNet = netToMonth(state, year, 12);
    const expenses = expensesFor(state, `${year}-01-01`, `${year}-12-31`);
    const annual = incomeFigures(profile, annualNet, expenses.total);
    const before = incomeFigures(
      profile,
      netToMonth(state, year, 9),
      expensesFor(state, `${year}-01-01`, monthBounds(year, 9).to).total,
    ).tax;
    const balance = round2(annual.tax - before);
    const head: TaxSheetLine[] = [
      { label: 'Net receipts for the year', detail: `Jan 1 – Dec 31, ${year}`, amount: annualNet },
    ];
    if (profile.regime === 'non-vat-8') {
      head.push(
        {
          label: 'Less: ₱250,000 deduction',
          detail: profile.mixedIncome ? 'Not used for mixed income' : 'For business income only',
          amount: annual.deduction,
        },
        { label: 'Taxable amount', amount: annual.taxable },
        { label: '8% income tax for the year', detail: '8% of the taxable amount', amount: annual.tax },
      );
    } else {
      head.push(
        {
          label: 'Less: 40% optional standard deduction',
          detail: 'Option A: 40% of net receipts',
          amount: annual.osdDeduction,
        },
        { label: 'Estimated taxable income with the 40% deduction', amount: annual.osdTaxable },
        { label: 'Graduated income tax with the 40% deduction', amount: annual.osdTax },
        {
          label: 'Less: parts cost of work orders',
          detail: 'Option B: from work orders opened in the period',
          amount: expenses.partsCost,
        },
        {
          label: 'Less: shop costs',
          detail: 'Rent, wages, utilities and supplies for the months in the period',
          amount: expenses.shopCost,
        },
        { label: 'Estimated taxable income with actual expenses', amount: annual.expenseTaxable },
        { label: 'Graduated income tax with actual expenses', amount: annual.expensesTax },
        {
          label: 'Estimated income tax for the year',
          detail: `Uses the lower of Option A and Option B: ${METHOD_LABEL[annual.method]}`,
          amount: annual.tax,
        },
      );
    }
    return sheet(
      [
        ...head,
        { label: 'Less: tax due on 1701Q returns for the year', detail: 'Q1 to Q3', amount: before },
        { label: 'Balance due (or overpayment) with this return', amount: balance, strong: true },
      ],
      [
        'Use BIR Form 1701A when you chose the 8% option or the 40% optional standard deduction, with no salary. Use BIR Form 1701 when you itemize expenses or also earn a salary.',
        'Copy these amounts into the return in eBIRForms.',
        ...(profile.regime === 'non-vat-8'
          ? [
              'The 8% option needs gross receipts of ₱3,000,000 or less and no VAT registration.',
              'The 8% option does not allow expenses. Parts cost and shop costs are not deducted from this estimate.',
            ]
          : [
              'This is an estimate. It uses the lower of the 40% optional standard deduction and actual expenses from shop records. Choose one method for the year.',
              'Actual expenses are the parts cost of work orders opened in the period plus the shop costs entered for its months. Receipts are the payments recorded in the period.',
              ...expenseNotes(expenses, entry.periodLabel),
            ]),
        'This is an estimate from receipts in the app. Confirm the final figures with your bookkeeper.',
      ],
    );
  }

  if (entry.kind === 'payroll-month') {
    return sheet(
      [
        { label: 'Taxable compensation paid this month', detail: 'Enter from your payroll book', amount: null },
        { label: 'Tax withheld from employees', detail: 'Enter from your payroll book', amount: null },
      ],
      [
        'The app does not keep payroll records, so fill these amounts from your payroll book.',
        'Copy them into BIR Form 1601-C in eBIRForms. December is due on January 15.',
      ],
    );
  }

  if (entry.kind === 'payroll-annual') {
    return sheet(
      [
        { label: 'Taxable compensation paid for the year', detail: 'Enter from your payroll book', amount: null },
        { label: 'Total tax withheld for the year', detail: 'Enter from your payroll book', amount: null },
      ],
      [
        'The app does not keep payroll records, so fill these amounts from your payroll book.',
        'This is the annual summary of taxes withheld from employees. File BIR Form 1604-C in eBIRForms.',
      ],
    );
  }

  if (entry.kind === 'ewt-month') {
    return sheet(
      [
        { label: 'Income payments subject to expanded withholding', amount: null },
        { label: 'Tax withheld', amount: null },
      ],
      [
        'The app does not keep rent or supplier records, so fill these amounts from your pay records.',
        'File BIR Form 0619-E for the first two months of each quarter. The third month goes into Form 1601-EQ.',
        'Give each payee a BIR Form 2307 within 20 days after the quarter.',
      ],
    );
  }

  if (entry.kind === 'ewt-quarter') {
    return sheet(
      [
        { label: 'Total income payments for the quarter', amount: null },
        { label: 'Total tax withheld for the quarter', amount: null },
        { label: 'Less: tax paid on 0619-E for the first two months', amount: null },
        { label: 'Tax payable (or overpayment)', amount: null, strong: true },
      ],
      [
        'Fill these amounts from your pay records, then copy them into BIR Form 1601-EQ in eBIRForms.',
        'Attach the quarterly alphalist of payees.',
      ],
    );
  }

  return sheet(
    [
      { label: 'Total income payments subject to expanded withholding for the year', amount: null },
      { label: 'Total tax withheld for the year', amount: null },
    ],
    ['Fill these amounts from your pay records, then copy them into BIR Form 1604-E in eBIRForms.'],
  );
}

const esc = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );

/** The filing sheet as a stand-alone page, for printing and saving as PDF. */
export function taxSheetHtml(sheet: TaxSheet, money: (value: number) => string): string {
  const lines = sheet.lines
    .map(
      (line) => `<tr${line.strong ? ' class="strong"' : ''}>
        <td>${esc(line.label)}${line.detail ? `<span class="detail">${esc(line.detail)}</span>` : ''}</td>
        <td class="num">${
          line.amount === null
            ? '<span class="blank"></span>'
            : esc(money(line.amount))
        }</td>
      </tr>`,
    )
    .join('');
  const notes = sheet.notes.map((note) => `<li>${esc(note)}</li>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`BIR Form ${sheet.form} ${sheet.periodLabel} — ${sheet.taxpayerName}`)}</title>
<style>
  @page { margin: 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #16202c; font-size: 13px; line-height: 1.45; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 2px solid #16202c; }
  .kicker { display: block; font-size: 10.5px; letter-spacing: 0.09em; text-transform: uppercase; color: #7a8794; }
  h1 { margin: 2px 0 2px; font-size: 21px; }
  .sub { color: #4a5a6b; font-size: 12.5px; }
  .meta { text-align: right; color: #4a5a6b; font-size: 11.5px; }
  .meta span { display: block; font-size: 10px; letter-spacing: 0.07em; text-transform: uppercase; color: #7a8794; margin-top: 6px; }
  .meta b { display: block; color: #16202c; font-size: 13px; }
  .meta em { font-style: normal; }
  .notice { padding: 9px 12px; margin-bottom: 14px; border: 1px solid #fbdba7; border-radius: 8px; background: #fffaeb; color: #93400b; font-size: 12px; }
  .party { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 18px; margin-bottom: 16px; }
  .party span { display: block; font-size: 10px; letter-spacing: 0.07em; text-transform: uppercase; color: #7a8794; }
  .party b { display: block; font-weight: 600; overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 7px 4px; border-bottom: 1px solid #e6ebf0; vertical-align: top; }
  td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; min-width: 130px; }
  tr.strong td { font-weight: 700; border-bottom: 1px solid #16202c; }
  .detail { display: block; color: #7a8794; font-size: 11px; }
  .blank { display: inline-block; width: 120px; height: 14px; border-bottom: 1px solid #16202c; }
  .warning { margin-top: 14px; padding: 9px 12px; border: 1px solid #f3c1bc; border-radius: 8px; background: #fef3f2; color: #912018; font-size: 12px; }
  .filed { margin-top: 12px; color: #166534; font-size: 12px; }
  h2 { margin: 18px 0 4px; font-size: 10.5px; letter-spacing: 0.07em; text-transform: uppercase; color: #7a8794; }
  ul { margin: 0; padding-left: 18px; color: #3b4a59; }
  li { margin-bottom: 3px; }
  .foot { margin-top: 18px; color: #7a8794; font-size: 11px; }
</style>
</head>
<body>
  <header class="head">
    <div>
      <span class="kicker">BIR filing worksheet</span>
      <h1>BIR Form ${esc(sheet.form)}</h1>
      <div class="sub">${esc(sheet.title)}</div>
    </div>
    <div class="meta">
      <span>Tax period</span>
      <b>${esc(sheet.periodLabel)}</b>
      <em>${esc(sheet.rangeLabel)}</em>
      <span>Due date</span>
      <b>${esc(sheet.dueLabel)}</b>
    </div>
  </header>
  <div class="notice">Filing worksheet only. This is not an official BIR form. Copy the figures into eBIRForms or give this sheet to your bookkeeper.</div>
  <section class="party">
    <div><span>Registered name</span><b>${esc(sheet.taxpayerName)}</b></div>
    <div><span>TIN</span><b>${esc(sheet.tin || '—')}</b></div>
    <div><span>RDO</span><b>${esc(sheet.rdo || '—')}</b></div>
    <div><span>Registered address</span><b>${esc(sheet.address || '—')}</b></div>
  </section>
  <table><tbody>${lines}</tbody></table>
  ${sheet.warning ? `<div class="warning">${esc(sheet.warning)}</div>` : ''}
  ${
    sheet.filed
      ? `<p class="filed">Marked filed ${esc(longDate(sheet.filed.filedOn))}${
          sheet.filed.reference ? ` · Ref. ${esc(sheet.filed.reference)}` : ''
        } · Paid ${esc(money(sheet.filed.amount))}${
          sheet.filed.note ? ` · ${esc(sheet.filed.note)}` : ''
        }</p>`
      : ''
  }
  <h2>Before you file</h2>
  <ul>${notes}</ul>
  <p class="foot">Prepared from the shop records in Ridgeline Auto Shop. Amounts are in Philippine pesos.</p>
</body>
</html>`;
}

/** Formats a peso amount for the tax screens, whatever currency the shop shows. */
export function peso(value: number): string {
  return formatMoney(value, 'PHP');
}
