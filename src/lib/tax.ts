import { monthOf, round2 } from './format'
import type { Expense, Sale } from './types'

/** One calendar quarter of shop figures, the period BIR forms ask about. */
export type TaxQuarter = {
  /** "Q1" to "Q4". */
  label: string
  /** Plain month names, e.g. "Jan-Mar". */
  months: string
  /** Every sale recorded in the quarter, cash and utang. */
  sales: number
  /** What the items sold cost the shop. */
  cost: number
  /** Sales less cost of goods. */
  profit: number
  /** Cash paid out of the drawer, e.g. for stock. */
  out: number
  /** Number of sales in the quarter. */
  count: number
}

/** One calendar year of quarters and totals, for the tax summary and its CSV file. */
export type TaxYear = {
  year: number
  quarters: TaxQuarter[]
  sales: number
  cost: number
  profit: number
  out: number
  count: number
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Quarters of one year with their sales, cost of goods, gross profit and money out. */
export function taxYear(year: number, sales: Sale[], expenses: Expense[]): TaxYear {
  const quarters = [0, 1, 2, 3].map((index): TaxQuarter => {
    const start = new Date(year, index * 3, 1).getTime()
    const end = new Date(year, index * 3 + 3, 1).getTime()
    let revenue = 0
    let cost = 0
    let count = 0
    for (const sale of sales) {
      if (sale.at < start || sale.at >= end) continue
      count += 1
      revenue += sale.total
      for (const line of sale.lines) cost += line.cost * line.qty
    }
    let out = 0
    for (const expense of expenses) {
      if (expense.at >= start && expense.at < end) out += expense.amount
    }
    // Round sales and cost first, so profit is exactly the difference of the two shown.
    const qSales = round2(revenue)
    const qCost = round2(cost)
    return {
      label: `Q${index + 1}`,
      months: `${MONTHS[index * 3]}-${MONTHS[index * 3 + 2]}`,
      sales: qSales,
      cost: qCost,
      profit: round2(qSales - qCost),
      out: round2(out),
      count,
    }
  })
  const sum = (field: 'sales' | 'cost' | 'out') => round2(quarters.reduce((total, q) => total + q[field], 0))
  const totalSales = sum('sales')
  const totalCost = sum('cost')
  return {
    year,
    quarters,
    sales: totalSales,
    cost: totalCost,
    profit: round2(totalSales - totalCost),
    out: sum('out'),
    count: quarters.reduce((total, q) => total + q.count, 0),
  }
}

/**
 * Months of `year` whose sales are not all on this phone. `archivedMonths` were taken
 * off the phone, so they count until a sales file is loaded back. `fileMonths` are
 * files found in the phone's folder, and they count only when the month has no sale
 * here, e.g. the file was saved but the month stayed on the phone.
 */
export function monthsOffPhone(year: number, sales: Sale[], archivedMonths: string[], fileMonths: string[] = []): string[] {
  const onPhone = new Set<string>()
  for (const sale of sales) {
    if (new Date(sale.at).getFullYear() === year) onPhone.add(monthOf(sale.at))
  }
  const prefix = `${year}-`
  const off = [
    ...archivedMonths.filter((month) => month.startsWith(prefix)),
    ...fileMonths.filter((month) => month.startsWith(prefix) && !onPhone.has(month)),
  ]
  return [...new Set(off)].sort()
}

/** Names of items sold in `year` with no cost price, so cost and profit may be too low. */
export function itemsWithoutCost(year: number, sales: Sale[]): string[] {
  const names = new Set<string>()
  for (const sale of sales) {
    if (new Date(sale.at).getFullYear() !== year) continue
    for (const line of sale.lines) {
      if (!(line.cost > 0)) names.add(line.name)
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b))
}

/** Who the shop is: printed beside every row of the tax export so the file says whose sales it holds. */
export type TaxShop = {
  name: string
  owner: string
  tin: string
  address: string
}

/** One CSV cell: text with a comma, quote or line break is quoted so columns stay aligned. */
const cell = (value: string) => (/[,"\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)

/** The year's quarters and totals as a CSV file: one row per quarter, then the whole year. */
export function taxCsv(tax: TaxYear, currency: string, shop: TaxShop): string {
  const header = [
    'Store',
    'Owner',
    'TIN',
    'Address',
    'Quarter',
    'Months',
    `Gross sales (${currency})`,
    `Cost of goods (${currency})`,
    `Gross profit (${currency})`,
    `Money out (${currency})`,
  ]
  const who = [shop.name, shop.owner, shop.tin, shop.address].map(cell)
  const row = (label: string, months: string, figures: Pick<TaxQuarter, 'sales' | 'cost' | 'profit' | 'out'>) =>
    [
      ...who,
      label,
      cell(months),
      figures.sales.toFixed(2),
      figures.cost.toFixed(2),
      figures.profit.toFixed(2),
      figures.out.toFixed(2),
    ].join(',')
  const lines = [
    header.join(','),
    ...tax.quarters.map((q) => row(q.label, `${q.months} ${tax.year}`, q)),
    row('Total', `Jan-Dec ${tax.year}`, tax),
  ]
  return `${lines.join('\n')}\n`
}
