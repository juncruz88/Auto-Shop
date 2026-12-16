import { round2, startOfDay } from './format'
import type { Payment, Sale } from './types'

/*
  The utang book, worked out from what is already saved.

  An utang sale names the person who owes it. A payment names the person who
  paid. A balance is the utang sales of one name minus the payments of that
  name, so a half payment needs no new kind of record, and a payment never
  rewrites an old sale.

  Names group without their case or extra spaces, so "Nena" and "nena " are one
  person. The newest spelling is the one shown.
*/

/** One name, compared without case or extra spaces. */
export function customerKey(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

export type Account = {
  key: string
  /** The name as it was last typed. */
  name: string
  /** Still to pay, never below zero. */
  owed: number
  /** The total of every utang sale of this person. */
  charged: number
  /** The total of every payment this person made. */
  paid: number
  sales: Sale[]
  payments: Payment[]
  /** The newest sale or payment, for sorting. */
  lastAt: number
  /** When the oldest sale that money has not covered was made, or null when all is paid. */
  oldestAt: number | null
}

/**
 * Every person on the utang book, newest activity first. People who have paid
 * everything stay in the list with `owed` at zero.
 */
export function utangAccounts(sales: Sale[], payments: Payment[]): Account[] {
  const byKey = new Map<string, Account>()

  const get = (name: string) => {
    const key = customerKey(name)
    let account = byKey.get(key)
    if (!account) {
      account = { key, name: name.trim(), owed: 0, charged: 0, paid: 0, sales: [], payments: [], lastAt: 0, oldestAt: null }
      byKey.set(key, account)
    }
    return account
  }

  for (const sale of sales) {
    if (!sale.customer) continue
    const account = get(sale.customer)
    account.name = sale.customer.trim()
    account.sales.push(sale)
    account.charged = round2(account.charged + sale.total)
    account.lastAt = Math.max(account.lastAt, sale.at)
  }

  for (const payment of payments) {
    const account = get(payment.customer)
    account.payments.push(payment)
    account.paid = round2(account.paid + payment.amount)
    account.lastAt = Math.max(account.lastAt, payment.at)
  }

  const out = [...byKey.values()]
  for (const account of out) {
    account.owed = round2(Math.max(0, account.charged - account.paid))
    account.sales.sort((a, b) => b.at - a.at)
    account.payments.sort((a, b) => b.at - a.at)
    // Payments settle the oldest sale first, so the first sale the money does not
    // cover sets how old the unpaid balance is.
    let covered = account.paid
    for (let i = account.sales.length - 1; i >= 0; i--) {
      const sale = account.sales[i]
      if (round2(sale.total - covered) > 0) {
        account.oldestAt = sale.at
        break
      }
      covered = round2(covered - sale.total)
    }
  }
  return out.sort((a, b) => b.owed - a.owed || b.lastAt - a.lastAt || a.key.localeCompare(b.key))
}

/** True when a balance still has money in it. */
export const stillOwing = (account: Account) => account.owed > 0

/** Whole calendar days since the oldest unpaid sale; 0 when it was made today. */
export function utangAge(account: Account, now = Date.now()) {
  if (account.oldestAt === null) return 0
  const from = startOfDay(new Date(account.oldestAt)).getTime()
  const to = startOfDay(new Date(now)).getTime()
  return Math.max(0, Math.round((to - from) / 86_400_000))
}
