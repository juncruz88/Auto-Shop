import type { Sale } from './types'

/** Days of recent sales that set each item's rate of sale. */
const DAYS_WINDOW = 14

/** Days left at or below this number stand out as a warning. */
const DAYS_LOW = 3

const DAY_MS = 86_400_000

/**
 * Pieces sold per day for each item over the last two weeks, counting a pack
 * as all the pieces in it. An item with no sale in that time is left out.
 * A new shop has less than two weeks of history, so only the days it has
 * traded count.
 */
export function dailyUse(sales: Sale[], now = Date.now()): Map<string, number> {
  const from = now - DAYS_WINDOW * DAY_MS
  const pieces = new Map<string, number>()
  let first = now
  for (const sale of sales) {
    if (sale.at > now) continue
    first = Math.min(first, sale.at)
    if (sale.at < from) continue
    for (const line of sale.lines) {
      if (!line.itemId) continue
      const count = line.qty * (line.pack ? (line.packSize ?? 1) : 1)
      pieces.set(line.itemId, (pieces.get(line.itemId) ?? 0) + count)
    }
  }
  const covered = Math.min(DAYS_WINDOW, Math.max(1, (now - first) / DAY_MS))
  const perDay = new Map<string, number>()
  for (const [id, count] of pieces) perDay.set(id, count / covered)
  return perDay
}

type StockLeft = {
  /** The figure in words, e.g. "4 days left". */
  label: string
  /** True when the figure shown is DAYS_LOW days or less. */
  low: boolean
}

/** How long a stock level lasts at a rate of use, in words. Null when it has not sold. */
export function daysLeft(stock: number, perDay: number | undefined): StockLeft | null {
  if (stock <= 0 || !perDay) return null
  const days = stock / perDay
  if (days < 1) return { label: 'Under 1 day left', low: true }
  if (days > 99) return { label: 'Over 99 days left', low: false }
  const whole = Math.floor(days)
  return { label: `${whole} ${whole === 1 ? 'day' : 'days'} left`, low: whole <= DAYS_LOW }
}
