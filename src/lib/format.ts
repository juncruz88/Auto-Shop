import type { Expense, ExpenseKind, Item, Payment, Sale, SaleLine } from './types'

/** Hard ceiling for the catalogue, mirrored in the store and the inventory UI. */
export const MAX_ITEMS = 2000

export const CURRENCIES: ReadonlyArray<readonly [string, string]> = [
  ['PHP', 'Philippine peso'],
  ['USD', 'US dollar'],
  ['EUR', 'Euro'],
  ['GBP', 'Pound sterling'],
  ['CAD', 'Canadian dollar'],
  ['AUD', 'Australian dollar'],
  ['NZD', 'New Zealand dollar'],
  ['NGN', 'Nigerian naira'],
  ['KES', 'Kenyan shilling'],
  ['GHS', 'Ghanaian cedi'],
  ['ZAR', 'South African rand'],
  ['EGP', 'Egyptian pound'],
  ['INR', 'Indian rupee'],
  ['PKR', 'Pakistani rupee'],
  ['BDT', 'Bangladeshi taka'],
  ['AED', 'UAE dirham'],
  ['SAR', 'Saudi riyal'],
  ['IDR', 'Indonesian rupiah'],
  ['MYR', 'Malaysian ringgit'],
  ['SGD', 'Singapore dollar'],
  ['BRL', 'Brazilian real'],
  ['MXN', 'Mexican peso'],
  ['JPY', 'Japanese yen'],
  ['CNY', 'Chinese yuan'],
  ['TRY', 'Turkish lira'],
  ['PLN', 'Polish złoty'],
  ['SEK', 'Swedish krona'],
  ['CHF', 'Swiss franc'],
]

const moneyCache = new Map<string, Intl.NumberFormat>()

/** ₱1,299.00 — one formatter per currency, built on first use. */
export function money(value: number, code: string) {
  let f = moneyCache.get(code)
  if (!f) {
    try {
      f = new Intl.NumberFormat(undefined, { style: 'currency', currency: code, maximumFractionDigits: 2 })
    } catch {
      f = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 })
    }
    moneyCache.set(code, f)
  }
  return f.format(Number.isFinite(value) ? value : 0)
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Font-size classes that keep one money figure whole on a narrow phone.
 * A short figure gets the big size, a longer one a smaller size. Each max is
 * where the measured text still fits the box at 320 px. The class names stay
 * literal so the stylesheet keeps them.
 */
const FIGURE_FIT = {
  /** Card on a phone: half a row is 108 px, the whole row is 249 px. */
  kpi: [
    [10, 'text-[18px] sm:text-[21px]'],
    [19, 'text-[18px] sm:text-[17px]'],
    [Infinity, 'text-[17px] sm:text-[13.5px]'],
  ],
  /** Card total, 256 px wide at 320 px. */
  total: [
    [17, 'text-[27px] sm:text-[30px]'],
    [Infinity, 'text-[20px] sm:text-[24px]'],
  ],
  /** Sheet total on the dark rail, 248 px wide at 320 px. */
  hero: [
    [15, 'text-[30px]'],
    [Infinity, 'text-[20px] sm:text-[24px]'],
  ],
  /** Today figure in the Sell stat strip: 248 px of room at 320 px. */
  stat: [
    [26, 'text-[12px]'],
    [Infinity, 'text-[11px]'],
  ],
  /** Usual-item tile on Sell: about 100 px of text in a half-width tile at 320 px. */
  tile: [
    [13, 'text-[12px]'],
    [16, 'text-[10.5px]'],
    [Infinity, 'text-[9.5px]'],
  ],
  /** Today tile in the desktop rail: 180 px of text inside the 236 px rail. */
  rail: [
    [16, 'text-[18px]'],
    [20, 'text-[15px]'],
    [24, 'text-[12.5px]'],
    [Infinity, 'text-[11px]'],
  ],
} as const

/** Longest figure that still fits half a KPI card. */
const KPI_HALF = FIGURE_FIT.kpi[0][0]

/** Longest figure that still fits beside the Charge button in the phone bar (168 px). */
const BAR_BESIDE = 15

export function figureFit(text: string, kind: 'kpi' | 'total' | 'hero' | 'rail' | 'stat' | 'tile' = 'kpi') {
  const len = text.trim().length
  const step = FIGURE_FIT[kind].find(([max]) => len <= max) ?? FIGURE_FIT[kind][0]
  return step[1]
}

/** True when a KPI figure needs the whole row, not half of it. */
export const figureWide = (text: string) => text.trim().length > KPI_HALF

/** True when the charge-bar figure needs the whole bar, not the space beside the button. */
export const barWide = (text: string) => text.trim().length > BAR_BESIDE

/* ---------------------------------------------------------------- periods */

export type Mode = 'day' | 'month' | 'year'

export type Period = {
  mode: Mode
  /** First millisecond of the period, local time. */
  start: number
  /** First millisecond after the period. */
  end: number
  label: string
  short: string
  /** Stable identity, e.g. 2026-11-21, 2026-11, 2026. */
  key: string
}

const pad = (n: number) => String(n).padStart(2, '0')

export function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function periodFor(mode: Mode, anchor: Date): Period {
  if (mode === 'day') {
    const start = startOfDay(anchor)
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)
    return {
      mode,
      start: start.getTime(),
      end: end.getTime(),
      key: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
      label: start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      short: start.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
    }
  }
  if (mode === 'month') {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
    const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1)
    return {
      mode,
      start: start.getTime(),
      end: end.getTime(),
      key: `${start.getFullYear()}-${pad(start.getMonth() + 1)}`,
      label: start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      short: start.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
    }
  }
  const start = new Date(anchor.getFullYear(), 0, 1)
  const end = new Date(anchor.getFullYear() + 1, 0, 1)
  return {
    mode,
    start: start.getTime(),
    end: end.getTime(),
    key: `${start.getFullYear()}`,
    label: `${start.getFullYear()}`,
    short: `${start.getFullYear()}`,
  }
}

export function shiftPeriod(mode: Mode, anchor: Date, delta: number) {
  if (mode === 'day') return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + delta)
  if (mode === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1)
  return new Date(anchor.getFullYear() + delta, 0, 1)
}

export function previousPeriod(period: Period): Period {
  const anchor = new Date(period.start)
  return periodFor(period.mode, shiftPeriod(period.mode, anchor, -1))
}

export function isCurrentPeriod(period: Period) {
  return period.key === periodFor(period.mode, new Date()).key
}

export type Bucket = { label: string; start: number; end: number }

/** Hour of day, day of month or month of year — whatever the mode shows. */
export function buckets(period: Period): Bucket[] {
  const out: Bucket[] = []
  if (period.mode === 'year') {
    const year = new Date(period.start).getFullYear()
    for (let m = 0; m < 12; m++) {
      const start = new Date(year, m, 1)
      out.push({
        label: start.toLocaleDateString(undefined, { month: 'short' }),
        start: start.getTime(),
        end: new Date(year, m + 1, 1).getTime(),
      })
    }
    return out
  }
  if (period.mode === 'month') {
    const anchor = new Date(period.start)
    const days = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate()
    for (let d = 1; d <= days; d++) {
      const start = new Date(anchor.getFullYear(), anchor.getMonth(), d)
      out.push({
        label: String(d),
        start: start.getTime(),
        end: new Date(anchor.getFullYear(), anchor.getMonth(), d + 1).getTime(),
      })
    }
    return out
  }
  for (let h = 0; h < 24; h++) {
    const start = new Date(period.start + h * 3600_000)
    out.push({ label: `${pad(h)}:00`, start: start.getTime(), end: start.getTime() + 3600_000 })
  }
  return out
}

/** Index of the bucket "now" falls in, or -1 when the period is not current. */
export function currentBucketIndex(period: Period) {
  const now = Date.now()
  if (now < period.start || now >= period.end) return -1
  return buckets(period).findIndex((b) => now >= b.start && now < b.end)
}

/* ---------------------------------------------------------------- reports */

export type TopItem = { id: string; name: string; qty: number; revenue: number }

export type Summary = {
  revenue: number
  cost: number
  profit: number
  units: number
  /** Number of completed sales. */
  count: number
  avg: number
  top: TopItem[]
  /** Revenue per bucket, same length as `buckets(period)`. */
  series: number[]
  sales: Sale[]
}

/** `topLimit` is how many best sellers to keep; Reports shows 8, the Sell tiles ask for more. */
export function summarize(sales: Sale[], period: Period, topLimit = 8): Summary {
  const bins = buckets(period)
  const series = bins.map(() => 0)
  const inRange: Sale[] = []
  const byItem = new Map<string, TopItem>()

  let revenue = 0
  let cost = 0
  let units = 0

  for (const sale of sales) {
    if (sale.at < period.start || sale.at >= period.end) continue
    inRange.push(sale)
    revenue += sale.total
    for (const line of sale.lines) {
      units += line.qty
      cost += line.cost * line.qty
      const key = line.itemId || line.name
      const entry = byItem.get(key) ?? { id: line.itemId, name: line.name, qty: 0, revenue: 0 }
      entry.qty += line.qty
      entry.revenue += line.price * line.qty
      byItem.set(key, entry)
    }
    const index = bins.findIndex((b) => sale.at >= b.start && sale.at < b.end)
    if (index >= 0) series[index] += sale.total
  }

  inRange.sort((a, b) => b.at - a.at)
  return {
    revenue: round2(revenue),
    cost: round2(cost),
    profit: round2(revenue - cost),
    units,
    count: inRange.length,
    avg: inRange.length ? round2(revenue / inRange.length) : 0,
    top: [...byItem.values()].sort((a, b) => b.revenue - a.revenue).slice(0, topLimit).map((t) => ({ ...t, revenue: round2(t.revenue) })),
    series: series.map(round2),
    sales: inRange,
  }
}

/** What the drawer should hold for a period, and where the rest of the money went. */
export type CashExpected = {
  /** Change money in the drawer at the start of the day. */
  starting: number
  /** Money from cash sales in the period, change already given back. */
  sales: number
  /** Money handed over against utang in the period. */
  payments: number
  /** Cash taken out of the drawer in the period, e.g. to buy stock. */
  out: number
  /** Utang written in the period: goods went out, no cash came in. */
  utang: number
  /** What should sit in the drawer now: starting cash, cash sales and utang payments, less money out. */
  expected: number
}

/** Starting cash, cash sales and money paid on utang, less money taken out, make the cash a day should show. */
export function cashExpected(sales: Sale[], payments: Payment[], expenses: Expense[], period: Period, starting: number): CashExpected {
  let cashSales = 0
  let utang = 0
  for (const sale of sales) {
    if (sale.at < period.start || sale.at >= period.end) continue
    if (sale.customer) utang += sale.total
    else cashSales += sale.total
  }
  let paid = 0
  for (const payment of payments) {
    if (payment.at < period.start || payment.at >= period.end) continue
    paid += payment.amount
  }
  let out = 0
  for (const expense of expenses) {
    if (expense.at < period.start || expense.at >= period.end) continue
    out += expense.amount
  }
  const start = round2(Math.max(0, starting))
  return {
    starting: start,
    sales: round2(cashSales),
    payments: round2(paid),
    out: round2(out),
    utang: round2(utang),
    expected: round2(start + cashSales + paid - out),
  }
}

/** Kinds of cash taken out of the drawer, in the order the picker and the day split show them. */
export const EXPENSE_KINDS: ReadonlyArray<{ id: ExpenseKind; label: string; example: string }> = [
  { id: 'stock', label: 'Stock', example: 'e.g. stock bought' },
  { id: 'bills', label: 'Bills', example: 'e.g. electric bill' },
  { id: 'transport', label: 'Transport', example: 'e.g. tricycle fare' },
  { id: 'other', label: 'Other', example: 'e.g. cellphone load' },
]

export const isExpenseKind = (value: unknown): value is ExpenseKind =>
  EXPENSE_KINDS.some((entry) => entry.id === value)

/** The display name for a kind of money out. */
export function expenseKindLabel(kind: ExpenseKind) {
  return EXPENSE_KINDS.find((entry) => entry.id === kind)?.label ?? 'Other'
}

/** Money out split by kind in the fixed kind order. Kinds with nothing out are left out. */
export function moneyOutByKind(expenses: Expense[]): { kind: ExpenseKind; total: number }[] {
  const totals = new Map<ExpenseKind, number>()
  for (const expense of expenses) totals.set(expense.kind, (totals.get(expense.kind) ?? 0) + expense.amount)
  return EXPENSE_KINDS.flatMap((entry) => {
    const total = round2(totals.get(entry.id) ?? 0)
    return total > 0 ? [{ kind: entry.id, total }] : []
  })
}

export function percentChange(current: number, previous: number) {
  if (!previous) return current > 0 ? null : 0
  return Math.round(((current - previous) / previous) * 100)
}

export function timeLabel(ts: number) {
  return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

export function dateLabel(ts: number) {
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The date word for a day key like 2026-12-14, e.g. "Dec 14, 2026". */
export function dayLabel(day: string) {
  const [year, month, date] = day.split('-').map(Number)
  return dateLabel(new Date(year, month - 1, date).getTime())
}

/** The local month a sale belongs to, e.g. 2026-11. It also names the month's sales file. */
export function monthOf(at: number) {
  const date = new Date(at)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

export type SalesMonth = { key: string; label: string; count: number; units: number; revenue: number }

/** Sales grouped by local month, newest first, for the sales files in Settings. */
export function salesByMonth(sales: Sale[]): SalesMonth[] {
  const months = new Map<string, SalesMonth>()
  for (const sale of sales) {
    const key = monthOf(sale.at)
    const entry = months.get(key) ?? {
      key,
      label: new Date(sale.at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      count: 0,
      units: 0,
      revenue: 0,
    }
    entry.count += 1
    entry.units += sale.lines.reduce((sum, line) => sum + line.qty, 0)
    entry.revenue = round2(entry.revenue + sale.total)
    months.set(key, entry)
  }
  return [...months.values()].sort((a, b) => (a.key < b.key ? 1 : -1))
}

/** Normalised barcode: trim, drop spaces and a leading/trailing junk from wedge scanners. */
export function cleanCode(raw: string) {
  return raw.trim().replace(/\s+/g, '')
}

export const stockLevel = (stock: number, lowAt: number): 'out' | 'low' | 'ok' => (stock <= 0 ? 'out' : stock <= lowAt ? 'low' : 'ok')

/* ------------------------------------------------------------- piece & pack */

/** True when the item also sells by the pack: 2 or more pieces at a pack price. */
export const hasPack = (item: Pick<Item, 'packSize' | 'packPrice'>) => item.packSize >= 2 && item.packPrice > 0

/** Price for one piece, or for one whole pack. */
export const unitPrice = (item: Pick<Item, 'price' | 'packPrice'>, pack: boolean) => (pack ? item.packPrice : item.price)

/** Pieces taken off the shelf by one piece, or by one whole pack. */
export const piecesPer = (item: Pick<Item, 'packSize'>, pack: boolean) => (pack ? item.packSize : 1)

/** "2× Shampoo", or "1× Shampoo (pack of 10)" when the line is a pack. */
export const saleLineText = (line: Pick<SaleLine, 'qty' | 'name' | 'pack' | 'packSize'>) =>
  `${line.qty}× ${line.name}${line.pack ? ` (pack of ${line.packSize ?? 1})` : ''}`
