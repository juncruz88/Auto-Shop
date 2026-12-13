import { round2 } from './format'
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
      account = { key, name: name.trim(), owed: 0, charged: 0, paid: 0, sales: [], payments: [], lastAt: 0 }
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
  }
  return out.sort((a, b) => b.owed - a.owed || b.lastAt - a.lastAt || a.key.localeCompare(b.key))
}

/** True when a balance still has money in it. Half a cent is rounding noise. */
export const stillOwing = (account: Account) => account.owed > 0.004
