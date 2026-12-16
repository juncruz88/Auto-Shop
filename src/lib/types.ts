/** Everything the app stores. Kept plain so it round-trips through JSON. */

export type Item = {
  id: string
  name: string
  /** EAN/UPC/QR payload. Empty string when the item has no code. */
  barcode: string
  category: string
  /** Selling price per unit. */
  price: number
  /** What the shop paid per unit; 0 when unknown. */
  cost: number
  stock: number
  /** Warn when stock falls to this number or below. */
  lowAt: number
  createdAt: number
  updatedAt: number
  /** Seeded sample data, so it can be removed in one tap. */
  demo?: boolean
}

export type SaleLine = {
  itemId: string
  name: string
  barcode: string
  price: number
  cost: number
  qty: number
}

export type Sale = {
  id: string
  at: number
  lines: SaleLine[]
  total: number
  /** Cash handed over, when the cashier counted it. */
  received?: number
  /** `received - total`, never below zero. */
  change?: number
  /** Who owes this sale. Set only for an utang sale, where no cash came in. */
  customer?: string
  demo?: boolean
}

/** Money handed over against what a person owes. */
export type Payment = {
  id: string
  /** The name as it was typed; the balance groups names without their case. */
  customer: string
  amount: number
  at: number
}

/** Money paid out of the drawer, e.g. to buy stock. */
export type Expense = {
  id: string
  amount: number
  /** What the money was spent on, e.g. "stock bought". */
  note: string
  at: number
}

/** The cash count saved for one day, so the close can be checked later. */
export type DayClose = {
  /** Local day key, e.g. 2026-12-14. One close is kept per day. */
  day: string
  /** When the cashier saved the count. */
  at: number
  /** Money counted in the drawer. */
  counted: number
  /** What the drawer should have held that day. */
  expected: number
}

export type Settings = {
  storeName: string
  /** ISO 4217 code used for every price in the app. */
  currency: string
  /** Default low-stock threshold for new items. */
  lowStockAt: number
  /** Change money kept in the drawer at the start of each day, added to the cash expected at close. */
  startingCash: number
}

export type StoreState = {
  settings: Settings
  items: Item[]
  sales: Sale[]
  /** Payments against utang sales, newest first. */
  payments?: Payment[]
  /** Money paid out of the drawer, newest first. */
  expenses?: Expense[]
  /** Saved day closes, newest day first. One per day. */
  closes?: DayClose[]
  /** True while sample data from the first run is still in the store. */
  seededDemo?: boolean
  /** Bumped when a stored default changes, so older saves can be migrated once. */
  settingsVersion?: number
}

/** A line in the open basket, before the sale is recorded. */
export type CartLine = { itemId: string; qty: number }

export type ItemInput = {
  name: string
  barcode: string
  category: string
  price: number
  cost: number
  stock: number
  lowAt: number
}

export type ActionResult<T> = { ok: true; value: T } | { ok: false; error: string }
