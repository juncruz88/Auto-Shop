import { round2 } from './format'
import type { Expense, Sale } from './types'

/** One calendar quarter of shop figures, the period BIR forms ask about. */
export type TaxQuarter = {
  /** 1 to 4. */
  quarter: number
  /** "Q1" to "Q4". */
  label: string
  /** Plain month names, e.g. "Jan-Mar". */
  months: string
  /** First millisecond of the quarter, local time. */
  start: number
  /** First millisecond after the quarter. */
  end: number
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
    return {
      quarter: index + 1,
      label: `Q${index + 1}`,
      months: `${MONTHS[index * 3]}-${MONTHS[index * 3 + 2]}`,
      start,
      end,
      sales: round2(revenue),
      cost: round2(cost),
      profit: round2(revenue - cost),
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

/** The year's quarters and totals as a CSV file: one row per quarter, then the whole year. */
export function taxCsv(tax: TaxYear, currency: string): string {
  const header = [
    'Quarter',
    'Months',
    `Gross sales (${currency})`,
    `Cost of goods (${currency})`,
    `Gross profit (${currency})`,
    `Money out (${currency})`,
  ]
  const row = (label: string, months: string, figures: Pick<TaxQuarter, 'sales' | 'cost' | 'profit' | 'out'>) =>
    [label, months, figures.sales.toFixed(2), figures.cost.toFixed(2), figures.profit.toFixed(2), figures.out.toFixed(2)].join(',')
  const lines = [
    header.join(','),
    ...tax.quarters.map((q) => row(q.label, `${q.months} ${tax.year}`, q)),
    row('Total', `Jan-Dec ${tax.year}`, tax),
  ]
  return `${lines.join('\n')}\n`
}
