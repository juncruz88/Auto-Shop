import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { cleanCode, hasPack, MAX_ITEMS, money, monthOf, round2, unitPrice } from './format'
import { createSaver, loadState, uid } from './storage'
import { withCostPrices } from './tax'
import type { ActionResult, CartLine, DayClose, Expense, ExpenseKind, Item, ItemInput, Payment, Sale, SaleLine, Settings, StoreState } from './types'

export { mergeCloses, mergeExpenses, mergePayments, mergeSaleLists, readBackup, readSalesArchive, writeBackup, writeSalesArchive, type Backup } from './storage'

/** A saved cost-price fill-in: how many sold lines now count, and a one-tap undo for them. */
export type CostFix = {
  lines: number
  /** Puts the changed sale lines and Inventory costs back as they were. */
  undo: () => void
}

/** A delivery that went into stock: what was added and the money out that went with it. */
export type Receipt = {
  lines: {
    itemId: string
    name: string
    pieces: number
    /** Cost price per piece after this delivery. */
    cost: number
    /** Stock and cost before the delivery, so an undo can put them back. */
    before: { stock: number; cost: number }
  }[]
  /** Cash recorded as money out for this delivery; 0 when none was recorded. */
  paid: number
  /** The money-out entry for the delivery, when one was recorded. */
  expenseId?: string
}

export type Actions = {
  addItem: (input: ItemInput) => ActionResult<Item>
  updateItem: (id: string, input: ItemInput) => ActionResult<Item>
  deleteItem: (id: string) => void
  /** Puts a deleted item back, e.g. from the undo toast. */
  restoreItem: (item: Item) => ActionResult<Item>
  /** Adds many rows at once; rows whose barcode already exists are skipped. */
  importItems: (rows: ItemInput[]) => { added: number; skipped: number }
  adjustStock: (id: string, delta: number) => void
  /** Adds a delivery to stock and sets each cost price from what was paid. Null when nothing was added. */
  receiveStock: (lines: { itemId: string; pieces: number; totalCost: number }[], paid: boolean) => Receipt | null
  /** Takes a receipt's pieces back off stock, restores its old cost prices and removes its money out. */
  undoReceive: (receipt: Receipt) => void
  /** Records the sale and takes the units out of stock. Null when the cart is empty. */
  checkout: (cart: CartLine[], received?: number, customer?: string) => Sale | null
  undoSale: (id: string) => void
  /** Records money handed over against what a person owes. */
  recordPayment: (customer: string, amount: number) => ActionResult<Payment>
  removePayment: (id: string) => void
  /** Records cash taken out of the drawer, e.g. to buy stock. An amount of zero or less is ignored; `at` puts it on another day. */
  recordExpense: (amount: number, kind: ExpenseKind, note: string, at?: number) => void
  removeExpense: (id: string) => void
  /** Saves the cash count for one day. A newer count for the same day replaces the old one. */
  saveDayClose: (day: string, counted: number, expected: number) => void
  /** Takes one month off the phone. Returns how many sales left. */
  archiveSales: (month: string) => number
  /** Puts sales from a month file back. Returns how many were new. */
  mergeSales: (sales: Sale[]) => number
  /** Fills cost prices into the year's sales that had none and into Inventory, with a one-tap undo. */
  fixCostPrices: (year: number, prices: { name: string; cost: number }[]) => CostFix
  setSettings: (patch: Partial<Settings>) => void
  removeDemo: () => void
  resetAll: () => void
  /** Swaps in a parsed backup, settings and all. */
  replaceAll: (next: StoreState) => void
}

type StoreContextValue = {
  state: StoreState
  actions: Actions
  /** Formats a number in the shop's currency. */
  money: (value: number) => string
  /** Set when the newest state did not reach the phone's storage. */
  saveProblem: string | null
  /** Set when the newest save was damaged and the older copy was opened. */
  recovery: string | null
  dismissRecovery: () => void
}

const StoreContext = createContext<StoreContextValue | null>(null)

const whole = (value: number, fallback = 0) => Math.max(0, Math.floor(Number.isFinite(value) ? value : fallback))

function cleanInput(input: ItemInput): ItemInput {
  const price = round2(Math.max(0, Number.isFinite(input.price) ? input.price : 0))
  const cost = round2(Math.max(0, Number.isFinite(input.cost) ? input.cost : 0))
  const packSize = whole(input.packSize)
  const packPrice = round2(Math.max(0, Number.isFinite(input.packPrice) ? input.packPrice : 0))
  // A pack needs at least two pieces and a price; anything less is no pack at all.
  const pack = packSize >= 2 && packPrice > 0
  return {
    name: input.name.trim(),
    barcode: cleanCode(input.barcode),
    category: input.category.trim(),
    price,
    cost,
    packSize: pack ? packSize : 0,
    packPrice: pack ? packPrice : 0,
    stock: whole(input.stock),
    lowAt: whole(input.lowAt),
  }
}

/** Pieces taken off the shelf by one sold line, counting a pack as its pieces. */
const linePieces = (line: SaleLine) => line.qty * (line.pack ? (line.packSize ?? 1) : 1)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [loaded] = useState(loadState)
  const [state, setState] = useState<StoreState>(loaded.state)
  const stateRef = useRef(state)
  stateRef.current = state
  const [saveProblem, setSaveProblem] = useState<string | null>(null)
  const [recovery, setRecovery] = useState<string | null>(loaded.damagedSave ? loaded.notice : null)
  // The first save after a damaged load must not copy the broken text over the good spare.
  const damagedRef = useRef(loaded.damagedSave)
  const [save] = useState(createSaver)

  useEffect(() => {
    const problem = save(state, !damagedRef.current)
    damagedRef.current = false
    setSaveProblem(problem)
  }, [state, save])

  const dismissRecovery = useCallback(() => setRecovery(null), [])

  const addItem = useCallback((input: ItemInput): ActionResult<Item> => {
    const current = stateRef.current
    if (current.items.length >= MAX_ITEMS) {
      return { ok: false, error: `The inventory is full. ${MAX_ITEMS.toLocaleString()} items is the limit.` }
    }
    const clean = cleanInput(input)
    if (!clean.name) return { ok: false, error: 'Give the item a name.' }
    if (clean.barcode) {
      const duplicate = current.items.find((i) => i.barcode === clean.barcode)
      if (duplicate) return { ok: false, error: `That barcode is already on “${duplicate.name}”.` }
    }
    const now = Date.now()
    const item: Item = { id: uid('item'), ...clean, createdAt: now, updatedAt: now }
    setState((prev) => ({ ...prev, items: [item, ...prev.items] }))
    return { ok: true, value: item }
  }, [])

  const updateItem = useCallback((id: string, input: ItemInput): ActionResult<Item> => {
    const current = stateRef.current
    const existing = current.items.find((i) => i.id === id)
    if (!existing) return { ok: false, error: 'That item no longer exists.' }
    const clean = cleanInput(input)
    if (!clean.name) return { ok: false, error: 'Give the item a name.' }
    if (clean.barcode) {
      const duplicate = current.items.find((i) => i.id !== id && i.barcode === clean.barcode)
      if (duplicate) return { ok: false, error: `That barcode is already on “${duplicate.name}”.` }
    }
    const updated: Item = { ...existing, ...clean, updatedAt: Date.now() }
    setState((prev) => ({ ...prev, items: prev.items.map((i) => (i.id === id ? updated : i)) }))
    return { ok: true, value: updated }
  }, [])

  const deleteItem = useCallback((id: string) => {
    setState((prev) => ({ ...prev, items: prev.items.filter((i) => i.id !== id) }))
  }, [])

  const restoreItem = useCallback((item: Item): ActionResult<Item> => {
    const current = stateRef.current
    if (current.items.some((i) => i.id === item.id)) return { ok: true, value: item }
    if (current.items.length >= MAX_ITEMS) {
      return { ok: false, error: `The inventory is full. ${MAX_ITEMS.toLocaleString()} items is the limit.` }
    }
    if (item.barcode && current.items.some((i) => i.barcode === item.barcode)) {
      return { ok: false, error: 'Another item is already using that barcode.' }
    }
    setState((prev) => ({ ...prev, items: [item, ...prev.items] }))
    return { ok: true, value: item }
  }, [])

  const importItems = useCallback((rows: ItemInput[]) => {
    const current = stateRef.current
    const taken = new Set(current.items.map((i) => i.barcode).filter(Boolean))
    const now = Date.now()
    const fresh: Item[] = []
    let skipped = 0

    for (const row of rows) {
      const clean = cleanInput(row)
      if (!clean.name || (clean.barcode !== '' && taken.has(clean.barcode))) {
        skipped += 1
        continue
      }
      if (current.items.length + fresh.length >= MAX_ITEMS) {
        skipped += 1
        continue
      }
      if (clean.barcode) taken.add(clean.barcode)
      fresh.push({ id: uid('item'), ...clean, createdAt: now, updatedAt: now })
    }

    if (fresh.length) setState((prev) => ({ ...prev, items: [...fresh, ...prev.items] }))
    return { added: fresh.length, skipped }
  }, [])

  const adjustStock = useCallback((id: string, delta: number) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.map((i) => (i.id === id ? { ...i, stock: Math.max(0, i.stock + delta), updatedAt: Date.now() } : i)),
    }))
  }, [])

  const receiveStock = useCallback(
    (lines: { itemId: string; pieces: number; totalCost: number }[], paid: boolean): Receipt | null => {
      const current = stateRef.current
      const now = Date.now()
      const taken: Receipt['lines'] = []
      let out = 0
      for (const line of lines) {
        const item = current.items.find((i) => i.id === line.itemId)
        const pieces = Math.floor(line.pieces)
        if (!item || pieces <= 0 || taken.some((done) => done.itemId === item.id)) continue
        const total = round2(Number.isFinite(line.totalCost) ? Math.max(0, line.totalCost) : 0)
        taken.push({
          itemId: item.id,
          name: item.name,
          pieces,
          cost: total > 0 ? round2(total / pieces) : item.cost,
          before: { stock: item.stock, cost: item.cost },
        })
        out += total
      }
      if (!taken.length) return null
      const paidOut = paid && out > 0 ? round2(out) : 0
      const expense: Expense | undefined =
        paidOut > 0
          ?             {
              id: uid('exp'),
              amount: paidOut,
              kind: 'stock',
              note: `Stock: ${[...new Set(taken.map((line) => line.name))].join(', ')}`.slice(0, 80),
              at: now,
            }
          : undefined
      setState((prev) => ({
        ...prev,
        items: prev.items.map((item) => {
          const line = taken.find((done) => done.itemId === item.id)
          return line ? { ...item, stock: item.stock + line.pieces, cost: line.cost, updatedAt: now } : item
        }),
        ...(expense ? { expenses: [expense, ...(prev.expenses ?? [])] } : {}),
      }))
      return { lines: taken, paid: paidOut, ...(expense ? { expenseId: expense.id } : {}) }
    },
    [],
  )

  const undoReceive = useCallback((receipt: Receipt) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        const line = receipt.lines.find((done) => done.itemId === item.id)
        return line ? { ...item, stock: Math.max(0, item.stock - line.pieces), cost: line.before.cost, updatedAt: Date.now() } : item
      }),
      ...(receipt.expenseId ? { expenses: (prev.expenses ?? []).filter((expense) => expense.id !== receipt.expenseId) } : {}),
    }))
  }, [])

  const checkout = useCallback((cart: CartLine[], received?: number, customer?: string): Sale | null => {
    const current = stateRef.current
    const lines: Sale['lines'] = []
    for (const line of cart) {
      const item = current.items.find((i) => i.id === line.itemId)
      if (!item || line.qty <= 0) continue
      const pack = line.pack === true && hasPack(item)
      lines.push({
        itemId: item.id,
        name: item.name,
        barcode: item.barcode,
        price: unitPrice(item, pack),
        cost: pack ? round2(item.cost * item.packSize) : item.cost,
        qty: Math.floor(line.qty),
        ...(pack ? { pack: true as const, packSize: item.packSize } : {}),
      })
    }
    if (!lines.length) return null
    const total = round2(lines.reduce((sum, l) => sum + l.price * l.qty, 0))
    const paid = Number.isFinite(received) ? round2(Math.max(0, received as number)) : undefined
    // An utang sale names who owes it and takes no cash, so it carries no change.
    const who = (customer ?? '').trim()
    const sale: Sale = {
      id: uid('sale'),
      at: Date.now(),
      lines,
      total,
      ...(who ? { customer: who } : {}),
      ...(paid === undefined || who ? {} : { received: paid, change: round2(Math.max(0, paid - total)) }),
    }
    setState((prev) => ({
      ...prev,
      sales: [sale, ...prev.sales],
      items: prev.items.map((item) => {
        const sold = lines.filter((l) => l.itemId === item.id).reduce((sum, l) => sum + linePieces(l), 0)
        return sold ? { ...item, stock: Math.max(0, item.stock - sold), updatedAt: sale.at } : item
      }),
    }))
    return sale
  }, [])

  const undoSale = useCallback((id: string) => {
    setState((prev) => {
      const sale = prev.sales.find((s) => s.id === id)
      if (!sale) return prev
      return {
        ...prev,
        sales: prev.sales.filter((s) => s.id !== id),
        items: prev.items.map((item) => {
          const sold = sale.lines.filter((l) => l.itemId === item.id).reduce((sum, l) => sum + linePieces(l), 0)
          return sold ? { ...item, stock: item.stock + sold, updatedAt: Date.now() } : item
        }),
      }
    })
  }, [])

  const recordPayment = useCallback((customer: string, amount: number): ActionResult<Payment> => {
    const name = customer.trim()
    if (!name) return { ok: false, error: 'Type the name of the person who paid.' }
    const value = round2(amount)
    if (!(value > 0)) return { ok: false, error: 'Type an amount bigger than zero.' }
    const payment: Payment = { id: uid('pay'), customer: name, amount: value, at: Date.now() }
    setState((prev) => ({ ...prev, payments: [payment, ...(prev.payments ?? [])] }))
    return { ok: true, value: payment }
  }, [])

  const removePayment = useCallback((id: string) => {
    setState((prev) => ({ ...prev, payments: (prev.payments ?? []).filter((payment) => payment.id !== id) }))
  }, [])

  const recordExpense = useCallback((amount: number, kind: ExpenseKind, note: string, at = Date.now()) => {
    const value = round2(amount)
    if (!(value > 0)) return
    const when = Number.isFinite(at) && at > 0 ? at : Date.now()
    const expense: Expense = { id: uid('exp'), amount: value, kind, note: note.trim().slice(0, 80), at: when }
    setState((prev) => ({ ...prev, expenses: [expense, ...(prev.expenses ?? [])] }))
  }, [])

  const removeExpense = useCallback((id: string) => {
    setState((prev) => ({ ...prev, expenses: (prev.expenses ?? []).filter((expense) => expense.id !== id) }))
  }, [])

  const saveDayClose = useCallback((day: string, counted: number, expected: number) => {
    const close: DayClose = {
      day,
      at: Date.now(),
      counted: round2(Math.max(0, counted)),
      expected: round2(Math.max(0, expected)),
    }
    setState((prev) => ({
      ...prev,
      closes: [close, ...(prev.closes ?? []).filter((item) => item.day !== day)].sort((a, b) => (a.day < b.day ? 1 : -1)),
    }))
  }, [])

  const archiveSales = useCallback((month: string) => {
    const archived = stateRef.current.sales.filter((sale) => monthOf(sale.at) === month)
    if (!archived.length) return 0
    setState((prev) => ({
      ...prev,
      sales: prev.sales.filter((sale) => monthOf(sale.at) !== month),
      archivedMonths: [...new Set([...(prev.archivedMonths ?? []), month])].sort(),
    }))
    return archived.length
  }, [])

  const mergeSales = useCallback((sales: Sale[]) => {
    const known = new Set(stateRef.current.sales.map((sale) => sale.id))
    const fresh = sales.filter((sale) => !known.has(sale.id))
    if (!fresh.length) return 0
    const loaded = new Set(fresh.map((sale) => monthOf(sale.at)))
    setState((prev) => ({
      ...prev,
      sales: [...fresh, ...prev.sales].sort((a, b) => b.at - a.at),
      archivedMonths: (prev.archivedMonths ?? []).filter((month) => !loaded.has(month)),
    }))
    return fresh.length
  }, [])

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setState((prev) => {
      const next: Settings = { ...prev.settings, ...patch }
      return {
        ...prev,
        settings: {
          storeName: next.storeName.trim() || prev.settings.storeName,
          owner: next.owner.trim().slice(0, 80),
          tin: next.tin.trim().slice(0, 30),
          address: next.address.replace(/\s+/g, ' ').trim().slice(0, 120),
          currency: next.currency || prev.settings.currency,
          lowStockAt: Math.max(0, Math.floor(next.lowStockAt)),
          startingCash: round2(Math.max(0, next.startingCash)),
        },
      }
    })
  }, [])

  const fixCostPrices = useCallback((year: number, prices: { name: string; cost: number }[]): CostFix => {
    const current = stateRef.current
    const fixed = withCostPrices(year, current.sales, current.items, prices)
    if (!fixed.lines) return { lines: 0, undo: () => {} }
    // Keep only the sale lines and items that changed, so an undo leaves newer sales and items alone.
    const oldSales = new Map<string, Sale>()
    current.sales.forEach((sale, index) => {
      if (fixed.sales[index] !== sale) oldSales.set(sale.id, sale)
    })
    const oldItems = new Map<string, Item>()
    current.items.forEach((item, index) => {
      if (fixed.items[index] !== item) oldItems.set(item.id, item)
    })
    setState((prev) => ({ ...prev, sales: fixed.sales, items: fixed.items }))
    const undo = () => {
      setState((prev) => ({
        ...prev,
        sales: prev.sales.map((sale) => oldSales.get(sale.id) ?? sale),
        items: prev.items.map((item) => oldItems.get(item.id) ?? item),
      }))
    }
    return { lines: fixed.lines, undo }
  }, [])

  const removeDemo = useCallback(() => {
    setState((prev) => ({
      ...prev,
      items: prev.items.filter((i) => !i.demo),
      sales: prev.sales.filter((s) => !s.demo),
      seededDemo: false,
    }))
  }, [])

  const resetAll = useCallback(() => {
    setState((prev) => ({
      settings: prev.settings,
      items: [],
      sales: [],
      payments: [],
      expenses: [],
      closes: [],
      archivedMonths: [],
      seededDemo: false,
    }))
  }, [])

  const replaceAll = useCallback((next: StoreState) => {
    setState(next)
  }, [])

  const actions = useMemo<Actions>(
    () => ({
      addItem,
      updateItem,
      deleteItem,
      restoreItem,
      importItems,
      adjustStock,
      receiveStock,
      undoReceive,
      checkout,
      undoSale,
      recordPayment,
      removePayment,
      recordExpense,
      removeExpense,
      saveDayClose,
      archiveSales,
      mergeSales,
      fixCostPrices,
      setSettings,
      removeDemo,
      resetAll,
      replaceAll,
    }),
    [
      addItem,
      updateItem,
      deleteItem,
      restoreItem,
      importItems,
      adjustStock,
      receiveStock,
      undoReceive,
      checkout,
      undoSale,
      recordPayment,
      removePayment,
      recordExpense,
      removeExpense,
      saveDayClose,
      archiveSales,
      mergeSales,
      fixCostPrices,
      setSettings,
      removeDemo,
      resetAll,
      replaceAll,
    ],
  )

  const value = useMemo<StoreContextValue>(
    () => ({
      state,
      actions,
      money: (v: number) => money(v, state.settings.currency),
      saveProblem,
      recovery,
      dismissRecovery,
    }),
    [state, actions, saveProblem, recovery, dismissRecovery],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore must be used inside StoreProvider')
  return value
}
