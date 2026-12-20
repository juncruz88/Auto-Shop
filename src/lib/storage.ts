import { demoStore } from './demo'
import { cleanCode, isExpenseKind, MAX_ITEMS, monthOf, round2 } from './format'
import type { ActionResult, DayClose, Expense, Item, Payment, Sale, SaleLine, StoreState } from './types'

/*
  Where the shop lives on the phone.

  The shop file (`tally:v1`) holds the settings and the item list, so it stays
  the size of the catalogue however long the shop trades. Each month of sales
  has its own file (`tally:sales:2026-11`), so a sale writes its own month and
  never rewrites the whole history. Every file keeps the text from before its
  newest save as `…:prev`, and a month that no longer holds sales is removed.
*/

export const SHOP_KEY = 'tally:v1'
const SALES_PREFIX = 'tally:sales:'
const PREV = ':prev'
const SALES_KIND = 'tally-sales'
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/

export const CURRENT_SETTINGS_VERSION = 2

const BLOCKED_MESSAGE =
  'Tally cannot reach this phone’s storage, so nothing new is being saved. Keep this page open and check the browser storage settings.'
const FULL_MESSAGE =
  'Tally could not save: the phone storage is full. Sales still count on this screen, but they will be lost when Tally closes. Download a backup now.'
const DAMAGED_MESSAGE =
  'The newest save was damaged, so Tally opened the copy from before it. Changes from the last few minutes may be missing.'
const NO_COPY_MESSAGE =
  'Tally found a damaged save and no good copy behind it. Restore your last backup file in Settings to get the shop back.'
const DAMAGED_SALES_MESSAGE =
  'Some saved sales were damaged, so Tally opened the copy from before them. Reports may be missing the last few minutes of sales.'

/** The part of `localStorage` Tally needs, so a test can stand in for it. */
export type ReadWriteStore = {
  readonly length: number
  key: (index: number) => string | null
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

function deviceStore(): ReadWriteStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ shapes */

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
    packSize: whole(r.packSize),
    packPrice: Math.max(0, round2(num(r.packPrice))),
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
    .map((line): SaleLine | null => {
      if (!line || typeof line !== 'object') return null
      const l = line as Record<string, unknown>
      const qty = Math.max(1, Math.floor(num(l.qty, 1)))
      const name = text(l.name).trim()
      if (!name) return null
      const pack = l.pack === true
      return {
        itemId: text(l.itemId),
        name,
        barcode: cleanCode(text(l.barcode)),
        price: Math.max(0, num(l.price)),
        cost: Math.max(0, num(l.cost)),
        qty,
        ...(pack ? { pack: true as const, packSize: Math.max(1, Math.floor(num(l.packSize, 1))) } : {}),
      }
    })
    .filter((l): l is Sale['lines'][number] => l !== null)
  if (!lines.length) return null
  const total = round2(num(r.total, lines.reduce((sum, l) => sum + l.price * l.qty, 0)))
  const received = r.received === undefined ? NaN : num(r.received, NaN)
  const customer = text(r.customer).trim()
  return {
    id,
    at,
    lines,
    total,
    ...(customer ? { customer } : {}),
    ...(Number.isFinite(received) ? { received: round2(received), change: round2(Math.max(0, received - total)) } : {}),
    ...(r.demo === true ? { demo: true as const } : {}),
  }
}

function toPayment(raw: unknown): Payment | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = text(r.id)
  const customer = text(r.customer).trim()
  const amount = round2(num(r.amount))
  const at = num(r.at)
  if (!id || !customer || !(amount > 0) || !at) return null
  return { id, customer, amount, at }
}

const toPayments = (raw: unknown): Payment[] =>
  Array.isArray(raw) ? raw.map(toPayment).filter((p): p is Payment => p !== null) : []

/** Older expenses had no kind: a stock delivery reads as stock, anything else as other. */
function toExpense(raw: unknown): Expense | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = text(r.id)
  const amount = round2(num(r.amount))
  const at = num(r.at)
  if (!id || !(amount > 0) || !at) return null
  const note = text(r.note).trim().slice(0, 80)
  const kind = isExpenseKind(r.kind) ? r.kind : note.toLowerCase().startsWith('stock:') ? 'stock' : 'other'
  return { id, amount, kind, note, at }
}

const toExpenses = (raw: unknown): Expense[] =>
  Array.isArray(raw) ? raw.map(toExpense).filter((e): e is Expense => e !== null) : []

function toClose(raw: unknown): DayClose | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const day = text(r.day)
  const at = num(r.at)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !at) return null
  return { day, at, counted: round2(Math.max(0, num(r.counted))), expected: round2(Math.max(0, num(r.expected))) }
}

/** One close per day, newest day first; the newer save wins. */
function byDayNewest(closes: DayClose[]): DayClose[] {
  const byDay = new Map<string, DayClose>()
  for (const close of closes) {
    const known = byDay.get(close.day)
    if (!known || close.at > known.at) byDay.set(close.day, close)
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1))
}

const toCloses = (raw: unknown): DayClose[] =>
  byDayNewest((Array.isArray(raw) ? raw : []).map(toClose).filter((close): close is DayClose => close !== null))

/** Month keys like "2026-10", sorted and without duplicates; bad text is dropped. */
const toMonths = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? [...new Set(raw.filter((month): month is string => typeof month === 'string' && MONTH_KEY.test(month)))].sort()
    : []

const toSales = (raw: unknown): Sale[] =>
  Array.isArray(raw) ? raw.map(toSale).filter((s): s is Sale => s !== null) : []

function normalize(raw: Record<string, unknown>): StoreState {
  const settingsRaw = (raw.settings ?? {}) as Record<string, unknown>
  const items = Array.isArray(raw.items) ? raw.items.map(toItem).filter((i): i is Item => i !== null).slice(0, MAX_ITEMS) : []
  return {
    settings: {
      storeName: text(settingsRaw.storeName, 'My store').trim() || 'My store',
      owner: text(settingsRaw.owner).trim().slice(0, 80),
      tin: text(settingsRaw.tin).trim().slice(0, 30),
      address: text(settingsRaw.address).replace(/\s+/g, ' ').trim().slice(0, 120),
      currency: text(settingsRaw.currency, 'PHP'),
      lowStockAt: whole(settingsRaw.lowStockAt, 5),
      startingCash: round2(Math.max(0, num(settingsRaw.startingCash))),
    },
    items,
    sales: toSales(raw.sales),
    payments: toPayments(raw.payments),
    expenses: toExpenses(raw.expenses),
    closes: toCloses(raw.closes),
    archivedMonths: toMonths(raw.archivedMonths),
    seededDemo: raw.seededDemo === true,
    settingsVersion: num(raw.settingsVersion, 0),
  }
}

const emptyState = (): StoreState => ({
  settings: { storeName: 'My store', owner: '', tin: '', address: '', currency: 'PHP', lowStockAt: 5, startingCash: 0 },
  items: [],
  sales: [],
  payments: [],
  expenses: [],
  closes: [],
  archivedMonths: [],
})

/** Saves made before the shop moved to pesos pick up the new default once. */
function migrate(state: StoreState): StoreState {
  if ((state.settingsVersion ?? 0) >= CURRENT_SETTINGS_VERSION) return state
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
  return state
}

/** Sales by their local month, newest sale first inside each month. */
function groupSales(sales: Sale[]) {
  const months = new Map<string, Sale[]>()
  for (const sale of sales) {
    const month = monthOf(sale.at)
    const list = months.get(month)
    if (list) list.push(sale)
    else months.set(month, [sale])
  }
  for (const list of months.values()) list.sort((a, b) => b.at - a.at)
  return months
}

/** One sale listed twice, e.g. a legacy shop file and its month file, comes back once. */
export function mergeSaleLists(...groups: Sale[][]): Sale[] {
  const seen = new Set<string>()
  const out: Sale[] = []
  for (const group of groups) {
    for (const sale of group) {
      if (seen.has(sale.id)) continue
      seen.add(sale.id)
      out.push(sale)
    }
  }
  return out.sort((a, b) => b.at - a.at)
}

/** An entry listed twice, e.g. a merge after a restore, comes back once, newest first. */
function mergeNewest<T extends { id: string; at: number }>(...groups: T[][]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const group of groups) {
    for (const entry of group) {
      if (seen.has(entry.id)) continue
      seen.add(entry.id)
      out.push(entry)
    }
  }
  return out.sort((a, b) => b.at - a.at)
}

/** One payment listed twice, e.g. a merge after a restore, comes back once. */
export const mergePayments = (...groups: Payment[][]) => mergeNewest(...groups)

/** One money-out entry listed twice, e.g. a merge after a restore, comes back once. */
export const mergeExpenses = (...groups: Expense[][]) => mergeNewest(...groups)

/** Closes from a restore and from the phone: the newer save for a day wins. */
export function mergeCloses(...groups: DayClose[][]): DayClose[] {
  return byDayNewest(groups.flat())
}

/* ------------------------------------------------------------------- files */

const salesKey = (month: string) => `${SALES_PREFIX}${month}`

function readPlain(store: ReadWriteStore, key: string): string | null {
  try {
    return store.getItem(key)
  } catch {
    return null
  }
}

function storedMonths(store: ReadWriteStore): string[] {
  const months: string[] = []
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i)
    if (!key || !key.startsWith(SALES_PREFIX) || key.endsWith(PREV)) continue
    months.push(key.slice(SALES_PREFIX.length))
  }
  return months.sort()
}

function readShop(raw: string): StoreState | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    // The item list must be there. A save from before the split also holds `sales`.
    if (!Array.isArray(record.items)) return null
    if (record.sales !== undefined && !Array.isArray(record.sales)) return null
    return migrate(normalize(record))
  } catch {
    return null
  }
}

function readMonth(raw: string | null): Sale[] | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    if (!Array.isArray(record.sales)) return null
    return toSales(record.sales)
  } catch {
    return null
  }
}

/** The shop file as it goes to the phone: settings, items, utang payments, money out and saved closes. */
function shopText(state: StoreState): string {
  return JSON.stringify({
    settings: state.settings,
    items: state.items,
    ...(state.payments?.length ? { payments: state.payments } : {}),
    ...(state.expenses?.length ? { expenses: state.expenses } : {}),
    ...(state.closes?.length ? { closes: state.closes } : {}),
    ...(state.archivedMonths?.length ? { archivedMonths: state.archivedMonths } : {}),
    ...(state.seededDemo ? { seededDemo: true } : {}),
    settingsVersion: CURRENT_SETTINGS_VERSION,
  })
}

function monthText(month: string, sales: Sale[]): string {
  return JSON.stringify({ kind: SALES_KIND, month, sales })
}

/** What came back from the phone, and anything the shop should know about it. */
export type Loaded = {
  state: StoreState
  /** A plain message to show above the app, or null when all is well. */
  notice: string | null
  /** True when a file was damaged and an older copy was opened. */
  damagedSave: boolean
}

export function loadState(store: ReadWriteStore | null = deviceStore()): Loaded {
  if (!store) return { state: emptyState(), notice: BLOCKED_MESSAGE, damagedSave: false }

  let damagedSave = false
  const sales: Sale[] = []

  for (const month of storedMonths(store)) {
    const key = salesKey(month)
    const newest = readMonth(readPlain(store, key))
    if (newest) {
      sales.push(...newest)
      continue
    }
    damagedSave = true
    const earlier = readMonth(readPlain(store, key + PREV))
    if (earlier) sales.push(...earlier)
  }

  const raw = readPlain(store, SHOP_KEY)
  if (!raw) {
    // First run on this phone: start with the sample shop.
    const demo = demoStore()
    return {
      state: { ...demo, sales: mergeSaleLists(demo.sales, sales) },
      notice: damagedSave ? DAMAGED_SALES_MESSAGE : null,
      damagedSave,
    }
  }

  let shop = readShop(raw)
  let notice: string | null = null
  if (!shop) {
    damagedSave = true
    const earlier = readPlain(store, SHOP_KEY + PREV)
    shop = earlier ? readShop(earlier) : null
    notice = shop ? DAMAGED_MESSAGE : NO_COPY_MESSAGE
    if (damagedSave && shop) notice = DAMAGED_MESSAGE
    if (damagedSave && !shop) notice = NO_COPY_MESSAGE
  } else if (damagedSave) {
    notice = DAMAGED_SALES_MESSAGE
  }

  const state = shop ?? emptyState()
  return { state: { ...state, sales: mergeSaleLists(state.sales, sales) }, notice, damagedSave }
}

/** Writes one file, and the text from before it unless this is the first save after damage. */
function writeIfChanged(store: ReadWriteStore, key: string, text: string, keepPrevious: boolean): string | null {
  let old: string | null = null
  try {
    old = store.getItem(key)
  } catch {
    return BLOCKED_MESSAGE
  }
  if (old === text) return null
  if (keepPrevious && old) {
    try {
      store.setItem(key + PREV, old)
    } catch {
      // A full phone may refuse the spare copy. The newest save still matters more.
    }
  }
  try {
    store.setItem(key, text)
    return null
  } catch {
    return FULL_MESSAGE
  }
}

export type Saver = (state: StoreState, keepPrevious: boolean) => string | null

/**
 * Writes only the files that changed: one month for a sale, the shop file when an
 * item or a setting moves. Returns a message when a write did not land.
 */
export function createSaver(store: ReadWriteStore | null = deviceStore()): Saver {
  if (!store) return () => BLOCKED_MESSAGE
  return (state, keepPrevious) => {
    let problem: string | null = null
    const months = groupSales(state.sales)

    // A month with no sales left was archived or replaced by a restore.
    for (const month of storedMonths(store)) {
      if (months.has(month)) continue
      const key = salesKey(month)
      try {
        store.removeItem(key)
        store.removeItem(key + PREV)
      } catch {
        problem ??= BLOCKED_MESSAGE
      }
    }

    for (const [month, sales] of months) {
      problem ??= writeIfChanged(store, salesKey(month), monthText(month, sales), keepPrevious)
    }
    problem ??= writeIfChanged(store, SHOP_KEY, shopText(state), keepPrevious)
    return problem
  }
}

/* ----------------------------------------------------------------- backups */

/** A downloaded file holding everything the shop has. */
export type Backup = {
  state: StoreState
  exportedAt: number | null
  /** True for a daily copy, which keeps the last month of sales only. */
  dayCopy: boolean
}

export function writeBackup(state: StoreState): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), ...state, settingsVersion: CURRENT_SETTINGS_VERSION })
}

/** A daily copy keeps the last month of sales, so seven copies stay small. */
export const DAY_COPY_SALES_DAYS = 31
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The smaller file behind the one-file backup: the whole catalogue and the last
 * month of sales. The mark tells a restore to keep the older sales on the phone.
 */
export function writeDayCopy(state: StoreState): string {
  const since = Date.now() - DAY_COPY_SALES_DAYS * DAY_MS
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    dayCopy: true,
    ...state,
    sales: state.sales.filter((sale) => sale.at >= since),
    settingsVersion: CURRENT_SETTINGS_VERSION,
  })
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
  return {
    ok: true,
    value: { state, exportedAt: Number.isFinite(exportedAt) ? exportedAt : null, dayCopy: raw.dayCopy === true },
  }
}

/** One month of sales on its own, so it can leave the phone and come back. */
export function writeSalesArchive(month: string, sales: Sale[]): string {
  return JSON.stringify({ kind: SALES_KIND, month, exportedAt: new Date().toISOString(), sales }, null, 2)
}

export function readSalesArchive(text: string): ActionResult<Sale[]> {
  let raw: Record<string, unknown> | null = null
  try {
    raw = JSON.parse(text) as Record<string, unknown>
  } catch {
    // The shape check below rejects it.
  }
  if (!raw || raw.kind !== SALES_KIND || !Array.isArray(raw.sales)) {
    return { ok: false, error: 'That file is not a Tally sales file.' }
  }
  const sales = toSales(raw.sales)
  if (!sales.length) return { ok: false, error: 'That sales file holds no sales.' }
  return { ok: true, value: sales }
}

export { uid }
