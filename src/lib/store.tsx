import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { demoStore } from './demo'
import { cleanCode, MAX_ITEMS, money, round2 } from './format'
import type { ActionResult, CartLine, Item, ItemInput, Sale, Settings, StoreState } from './types'

const KEY = 'tally:v1'

const uid = (prefix: string) =>
  globalThis.crypto?.randomUUID ? `${prefix}-${globalThis.crypto.randomUUID()}` : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

const num = (value: unknown, fallback = 0) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(n) ? n : fallback
}
const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)
const whole = (value: unknown, fallback = 0) => Math.max(0, Math.floor(num(value, fallback)))

function toItem(raw: unknown): Item | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = text(r.id)
  const name = text(r.name).trim()
  if (!id || !name) return null
  return {
    id,
    name,
    barcode: cleanCode(text(r.barcode)),
    category: text(r.category).trim(),
    price: Math.max(0, num(r.price)),
    cost: Math.max(0, num(r.cost)),
    stock: whole(r.stock),
    lowAt: whole(r.lowAt, 5),
    createdAt: num(r.createdAt, Date.now()),
    updatedAt: num(r.updatedAt, Date.now()),
    ...(r.demo === true ? { demo: true as const } : {}),
  }
}

function toSale(raw: unknown): Sale | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = text(r.id)
  const at = num(r.at)
  if (!id || !at || !Array.isArray(r.lines)) return null
  const lines = r.lines
    .map((line) => {
      if (!line || typeof line !== 'object') return null
      const l = line as Record<string, unknown>
      const qty = Math.max(1, Math.floor(num(l.qty, 1)))
      const name = text(l.name).trim()
      if (!name) return null
      return {
        itemId: text(l.itemId),
        name,
        barcode: cleanCode(text(l.barcode)),
        price: Math.max(0, num(l.price)),
        cost: Math.max(0, num(l.cost)),
        qty,
      }
    })
    .filter((l): l is Sale['lines'][number] => l !== null)
  if (!lines.length) return null
  const total = round2(num(r.total, lines.reduce((sum, l) => sum + l.price * l.qty, 0)))
  const received = r.received === undefined ? NaN : num(r.received, NaN)
  return {
    id,
    at,
    lines,
    total,
    ...(Number.isFinite(received) ? { received: round2(received), change: round2(Math.max(0, received - total)) } : {}),
    ...(r.demo === true ? { demo: true as const } : {}),
  }
}

function normalize(raw: Record<string, unknown>): StoreState {
  const settingsRaw = (raw.settings ?? {}) as Record<string, unknown>
  const items = Array.isArray(raw.items)
    ? raw.items.map(toItem).filter((i): i is Item => i !== null).slice(0, MAX_ITEMS)
    : []
  const sales = Array.isArray(raw.sales) ? raw.sales.map(toSale).filter((s): s is Sale => s !== null) : []
  return {
    settings: {
      storeName: text(settingsRaw.storeName, 'My store').trim() || 'My store',
      currency: text(settingsRaw.currency, 'PHP'),
      lowStockAt: whole(settingsRaw.lowStockAt, 5),
    },
    items,
    sales,
    seededDemo: raw.seededDemo === true,
    settingsVersion: num(raw.settingsVersion, 0),
  }
}

const CURRENT_SETTINGS_VERSION = 2

export function loadState(): StoreState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return demoStore()
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const state = normalize(parsed)
    // Saves made before the shop moved to pesos pick up the new default once.
    if ((state.settingsVersion ?? 0) < CURRENT_SETTINGS_VERSION) {
      // An untouched sample catalogue is regenerated at peso prices; anything
      // the shop has added itself is kept and only the currency changes.
      if (state.seededDemo && state.items.length > 0 && state.items.every((item) => item.demo)) {
        const fresh = demoStore()
        fresh.settings.storeName = state.settings.storeName
        fresh.settings.lowStockAt = state.settings.lowStockAt
        return fresh
      }
      state.settings.currency = 'PHP'
      state.settingsVersion = CURRENT_SETTINGS_VERSION
    }
    return state
  } catch {
    return { settings: { storeName: 'My store', currency: 'PHP', lowStockAt: 5 }, items: [], sales: [] }
  }
}

/** A downloaded file holding everything the shop has. */
export type Backup = { state: StoreState; exportedAt: number | null }

export function writeBackup(state: StoreState): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), ...state, settingsVersion: CURRENT_SETTINGS_VERSION })
}

/** Anything that is not a backup comes back as one plain error. */
export function readBackup(text: string): ActionResult<Backup> {
  let raw: Record<string, unknown> | null = null
  try {
    raw = JSON.parse(text) as Record<string, unknown>
  } catch {
    // The shape check below rejects it.
  }
  if (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.sales)) {
    return { ok: false, error: 'That file is not a Tally backup.' }
  }
  const state = normalize(raw)
  // A backup is already at today's defaults, so no older migration may run over it later.
  state.settingsVersion = CURRENT_SETTINGS_VERSION
  const exportedAt = Date.parse(String(raw.exportedAt ?? ''))
  return { ok: true, value: { state, exportedAt: Number.isFinite(exportedAt) ? exportedAt : null } }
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
  /** Records the sale and takes the units out of stock. Null when the cart is empty. */
  checkout: (cart: CartLine[], received?: number) => Sale | null
  undoSale: (id: string) => void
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
}

const StoreContext = createContext<StoreContextValue | null>(null)

function cleanInput(input: ItemInput): ItemInput {
  return {
    name: input.name.trim(),
    barcode: cleanCode(input.barcode),
    category: input.category.trim(),
    price: round2(Math.max(0, Number.isFinite(input.price) ? input.price : 0)),
    cost: round2(Math.max(0, Number.isFinite(input.cost) ? input.cost : 0)),
    stock: whole(input.stock),
    lowAt: whole(input.lowAt),
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoreState>(loadState)
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      // Storage full or blocked: the session keeps working in memory.
    }
  }, [state])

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

  const checkout = useCallback((cart: CartLine[], received?: number): Sale | null => {
    const current = stateRef.current
    const lines: Sale['lines'] = []
    for (const line of cart) {
      const item = current.items.find((i) => i.id === line.itemId)
      if (!item || line.qty <= 0) continue
      lines.push({
        itemId: item.id,
        name: item.name,
        barcode: item.barcode,
        price: item.price,
        cost: item.cost,
        qty: Math.floor(line.qty),
      })
    }
    if (!lines.length) return null
    const total = round2(lines.reduce((sum, l) => sum + l.price * l.qty, 0))
    const paid = Number.isFinite(received) ? round2(Math.max(0, received as number)) : undefined
    const sale: Sale = {
      id: uid('sale'),
      at: Date.now(),
      lines,
      total,
      ...(paid === undefined ? {} : { received: paid, change: round2(Math.max(0, paid - total)) }),
    }
    setState((prev) => ({
      ...prev,
      sales: [sale, ...prev.sales],
      items: prev.items.map((item) => {
        const sold = lines.filter((l) => l.itemId === item.id).reduce((sum, l) => sum + l.qty, 0)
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
          const sold = sale.lines.filter((l) => l.itemId === item.id).reduce((sum, l) => sum + l.qty, 0)
          return sold ? { ...item, stock: item.stock + sold, updatedAt: Date.now() } : item
        }),
      }
    })
  }, [])

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setState((prev) => {
      const next: Settings = { ...prev.settings, ...patch }
      return {
        ...prev,
        settings: {
          storeName: next.storeName.trim() || prev.settings.storeName,
          currency: next.currency || prev.settings.currency,
          lowStockAt: Math.max(0, Math.floor(next.lowStockAt)),
        },
      }
    })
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
    setState((prev) => ({ settings: prev.settings, items: [], sales: [], seededDemo: false }))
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
      checkout,
      undoSale,
      setSettings,
      removeDemo,
      resetAll,
      replaceAll,
    }),
    [addItem, updateItem, deleteItem, restoreItem, importItems, adjustStock, checkout, undoSale, setSettings, removeDemo, resetAll, replaceAll],
  )

  const value = useMemo<StoreContextValue>(
    () => ({
      state,
      actions,
      money: (v: number) => money(v, state.settings.currency),
    }),
    [state, actions],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore must be used inside StoreProvider')
  return value
}
