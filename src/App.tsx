import { ChartColumn, Package, ScanBarcode, Settings as SettingsIcon, Wallet } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ChargeSheet } from './app/ChargeSheet'
import { InventoryView } from './app/InventoryView'
import { ItemSheet } from './app/ItemSheet'
import { LockScreen } from './app/LockScreen'
import { ReportsView } from './app/ReportsView'
import { SellView } from './app/SellView'
import { SettingsView } from './app/SettingsView'
import { UtangView } from './app/UtangView'
import { SaveBanner } from './components/SaveBanner'
import { Toast, type ToastData } from './components/Toast'
import { useAutoBackup } from './lib/auto-backup'
import { MAX_ITEMS, figureFit, hasPack, periodFor, piecesPer, round2, stockLevel, summarize, unitPrice } from './lib/format'
import { hasPin, LOCK_AFTER_MS } from './lib/pin'
import { useStore } from './lib/store'
import type { CartLine, Item } from './lib/types'
import { stillOwing, utangAccounts } from './lib/utang'

const TABS = [
  { id: 'sell', label: 'Sell', icon: ScanBarcode },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'reports', label: 'Reports', icon: ChartColumn },
  { id: 'utang', label: 'Utang', icon: Wallet },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
] as const

type Tab = (typeof TABS)[number]['id']

type Editing = { id?: string; barcode?: string } | null

/** One basket line is one item in pieces or one item in packs. */
const lineKey = (itemId: string, pack: boolean) => `${itemId}:${pack ? 'pack' : 'piece'}`

/** Why one more of an item cannot go into the basket. */
const stockMessage = (item: Item, pack: boolean) => {
  if (!pack) return `Only ${item.stock} of ${item.name} in stock.`
  const packs = Math.floor(item.stock / item.packSize)
  return packs > 0
    ? `Only ${packs} ${packs === 1 ? 'pack' : 'packs'} of ${item.name} fit in stock.`
    : `Not enough stock for a pack of ${item.name}.`
}

export function App() {
  const { state, actions, money } = useStore()
  useAutoBackup(state)
  const [tab, setTab] = useState<Tab>('sell')
  const [cart, setCart] = useState<CartLine[]>([])
  const [toast, setToast] = useState<ToastData | null>(null)
  const [editing, setEditing] = useState<Editing>(null)
  const [chargeOpen, setChargeOpen] = useState(false)
  const [locked, setLocked] = useState(() => hasPin())
  const scroller = useRef<HTMLElement>(null)

  // Closes any open sheet too, so nothing waits on the screen after unlocking.
  const lockNow = useCallback(() => {
    setChargeOpen(false)
    setEditing(null)
    setLocked(true)
  }, [])

  const notify = useCallback((message: ToastData['message'], action?: ToastData['action'], tone?: ToastData['tone']) => {
    setToast({ key: Date.now(), message, action, tone })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 6000)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 })
  }, [tab])

  // Coming back after a minute in the background asks for the PIN again.
  useEffect(() => {
    let hiddenAt: number | null = null
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= LOCK_AFTER_MS && hasPin()) lockNow()
      hiddenAt = null
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [lockNow])

  const today = useMemo(() => summarize(state.sales, periodFor('day', new Date())), [state.sales])
  const todayFigure = money(today.revenue)
  const lowCount = useMemo(
    () => state.items.filter((item) => stockLevel(item.stock, item.lowAt) !== 'ok').length,
    [state.items],
  )
  const accounts = useMemo(() => utangAccounts(state.sales, state.payments ?? []), [state.sales, state.payments])
  const owing = useMemo(() => accounts.filter(stillOwing), [accounts])
  const cartUnits = cart.reduce((sum, line) => sum + line.qty, 0)
  const cartTotal = round2(
    cart.reduce((sum, line) => {
      const item = state.items.find((i) => i.id === line.itemId)
      return item ? sum + unitPrice(item, Boolean(line.pack)) * line.qty : sum
    }, 0),
  )

  // An item can lose its pack fields while it sits in the basket; fold those lines back into pieces.
  useEffect(() => {
    setCart((prev) => {
      let changed = false
      const next: CartLine[] = []
      for (const line of prev) {
        const item = state.items.find((i) => i.id === line.itemId)
        if (!item) {
          changed = true
          continue
        }
        const pack = Boolean(line.pack) && hasPack(item)
        if (pack !== Boolean(line.pack)) changed = true
        const found = next.find((l) => l.itemId === item.id && Boolean(l.pack) === pack)
        if (found) {
          changed = true
          found.qty += line.qty
        } else {
          next.push({ ...line, pack })
        }
      }
      return changed ? next : prev
    })
  }, [state.items])

  const addToCart = useCallback(
    (item: Item) => {
      const used = cart
        .filter((line) => line.itemId === item.id)
        .reduce((sum, line) => sum + line.qty * piecesPer(item, Boolean(line.pack)), 0)
      if (item.stock <= 0) {
        notify(
          <>
            <b>{item.name}</b> is out of stock.
          </>,
          undefined,
          'error',
        )
        return
      }
      if (used + 1 > item.stock) {
        notify(`Only ${item.stock} of ${item.name} in stock.`, undefined, 'error')
        return
      }
      setCart((prev) => {
        const found = prev.find((line) => line.itemId === item.id && !line.pack)
        return found
          ? prev.map((line) => (line === found ? { ...line, qty: line.qty + 1 } : line))
          : [...prev, { itemId: item.id, qty: 1 }]
      })
    },
    [cart, notify],
  )

  const setQty = useCallback(
    (itemId: string, pack: boolean, qty: number) => {
      const item = state.items.find((i) => i.id === itemId)
      if (!item) return
      const key = lineKey(itemId, pack)
      if (qty > 0) {
        const others = cart
          .filter((line) => line.itemId === itemId && lineKey(itemId, Boolean(line.pack)) !== key)
          .reduce((sum, line) => sum + line.qty * piecesPer(item, Boolean(line.pack)), 0)
        if (others + qty * piecesPer(item, pack) > item.stock) {
          notify(stockMessage(item, pack), undefined, 'error')
          return
        }
      }
      setCart((prev) =>
        qty <= 0
          ? prev.filter((line) => lineKey(line.itemId, Boolean(line.pack)) !== key)
          : prev.map((line) => (lineKey(line.itemId, Boolean(line.pack)) === key ? { ...line, qty } : line)),
      )
    },
    [cart, state.items, notify],
  )

  /** Switches one basket line from pieces to packs, or back, keeping its count. */
  const setPack = useCallback(
    (itemId: string, toPack: boolean) => {
      const item = state.items.find((i) => i.id === itemId)
      if (!item || !hasPack(item)) return
      const source = cart.find((line) => line.itemId === itemId && Boolean(line.pack) === !toPack)
      if (!source) return
      const target = cart.find((line) => line.itemId === itemId && Boolean(line.pack) === toPack)
      const qty = source.qty + (target?.qty ?? 0)
      if (qty * piecesPer(item, toPack) > item.stock) {
        notify(stockMessage(item, toPack), undefined, 'error')
        return
      }
      setCart((prev) =>
        prev.flatMap((line): CartLine[] => {
          if (line.itemId !== itemId) return [line]
          if (Boolean(line.pack) === toPack) return []
          return [toPack ? { itemId, qty, pack: true } : { itemId, qty }]
        }),
      )
    },
    [cart, state.items, notify],
  )

  const charge = useCallback(
    (received?: number, customer?: string) => {
      const sale = actions.checkout(cart, received, customer)
      if (!sale) return
      setCart([])
      setChargeOpen(false)
      const units = sale.lines.reduce((sum, line) => sum + line.qty, 0)
      notify(
        sale.customer ? (
          <>
            Utang recorded · <b>{money(sale.total)}</b> for {units} {units === 1 ? 'item' : 'items'} — <b>{sale.customer}</b>
          </>
        ) : (
          <>
            Sale recorded · <b>{money(sale.total)}</b> for {units} {units === 1 ? 'item' : 'items'}
            {sale.change ? (
              <>
                {' '}
                · change <b>{money(sale.change)}</b>
              </>
            ) : null}
          </>
        ),
        {
          label: 'Undo',
          run: () => {
            actions.undoSale(sale.id)
            notify(sale.customer ? 'Utang undone — stock put back.' : 'Sale undone — stock put back.')
          },
        },
      )
    },
    [actions, cart, money, notify],
  )

  const newItem = useCallback((barcode?: string) => setEditing({ barcode }), [])
  const editItem = useCallback((item: Item) => setEditing({ id: item.id }), [])

  const editingItem = editing?.id ? (state.items.find((item) => item.id === editing.id) ?? null) : null

  if (locked) return <LockScreen onUnlock={() => setLocked(false)} />

  return (
    <div className="flex h-dvh overflow-hidden bg-shell text-ink">
      {/* Desktop rail */}
      <aside className="hidden w-[236px] shrink-0 flex-col bg-rail px-3 py-4 md:flex">
        <div className="flex items-center gap-2.5 px-2 pb-5">
          <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-lime text-rail">
            <ScanBarcode size={18} strokeWidth={2.3} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13.5px] leading-tight font-semibold text-white">{state.settings.storeName}</p>
            <p className="text-[10.5px] text-white/55">Tally · store ops</p>
          </div>
        </div>

        <nav className="space-y-0.5">
          {TABS.map((entry) => {
            const active = tab === entry.id
            const badge = entry.id === 'sell' ? cartUnits : entry.id === 'inventory' ? lowCount : entry.id === 'utang' ? owing.length : 0
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setTab(entry.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13px] font-medium transition-colors ${
                  active ? 'bg-white/10 text-white' : 'text-white/70 hover:bg-white/5 hover:text-white'
                }`}
              >
                <entry.icon size={17} strokeWidth={2} className={active ? 'text-lime' : ''} />
                <span>{entry.label}</span>
                {badge > 0 && (
                  <span
                    className={`ml-auto min-w-[20px] rounded-full px-1.5 text-center text-[10.5px] font-semibold tabular-nums ${
                      entry.id === 'sell' ? 'bg-lime text-rail' : 'bg-white/10 text-white/70'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="mt-auto space-y-2 px-1">
          <div className="rounded-[12px] bg-white/5 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/55">Today</p>
            <p className={`mt-0.5 leading-tight font-semibold break-all tabular-nums text-white ${figureFit(todayFigure, 'rail')}`}>
              {todayFigure}
            </p>
            <p className="text-[10.5px] text-white/55">
              {today.count} sales · {today.units} items
            </p>
          </div>
          <p className="px-1 text-[10.5px] text-white/45">
            {state.items.length.toLocaleString()} of {MAX_ITEMS.toLocaleString()} items used
          </p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone header */}
        <header className="flex items-center justify-between gap-3 bg-rail px-4 pt-[max(0.6rem,env(safe-area-inset-top))] pb-2.5 md:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-lime text-rail">
              <ScanBarcode size={15} strokeWidth={2.4} />
            </span>
            <span className="truncate text-[13px] font-semibold text-white">{state.settings.storeName}</span>
          </div>
          <span className="shrink-0 text-[11px] text-white/62 tabular-nums">
            {todayFigure} today
          </span>
        </header>

        <SaveBanner />

        <main ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="mx-auto w-full max-w-[1080px] px-4 pt-4 pb-6 md:px-8 md:pt-7 md:pb-10">
            {tab === 'sell' && (
              <SellView
                cart={cart}
                onAdd={addToCart}
                onQty={setQty}
                onPack={setPack}
                onClear={() => setCart([])}
                onCharge={() => setChargeOpen(true)}
                onNewItem={newItem}
                notify={notify}
              />
            )}
            {tab === 'inventory' && <InventoryView onEdit={editItem} onNew={() => newItem()} notify={notify} />}
            {tab === 'reports' && <ReportsView notify={notify} />}
            {tab === 'utang' && <UtangView notify={notify} />}
            {tab === 'settings' && <SettingsView notify={notify} onLock={lockNow} />}
          </div>
        </main>

        {/* Phone tab bar */}
        <nav className="grid grid-cols-5 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:hidden">
          {TABS.map((entry) => {
            const active = tab === entry.id
            const badge = entry.id === 'sell' ? cartUnits : entry.id === 'inventory' ? lowCount : entry.id === 'utang' ? owing.length : 0
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setTab(entry.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center gap-0.5 py-2 text-[10.5px] font-medium transition-colors ${
                  active ? 'text-accent' : 'text-muted'
                }`}
              >
                <entry.icon size={19} strokeWidth={active ? 2.3 : 1.9} />
                {entry.label}
                {badge > 0 && (
                  <span className="absolute top-1 right-[22%] min-w-[15px] rounded-full bg-accent px-1 text-[9.5px] leading-[15px] font-semibold text-white tabular-nums">
                    {badge}
                  </span>
                )}
              </button>
            )
          })}
        </nav>
      </div>

      <ChargeSheet
        open={chargeOpen}
        total={cartTotal}
        units={cartUnits}
        customers={accounts.map((account) => account.name)}
        onClose={() => setChargeOpen(false)}
        onConfirm={charge}
      />

      <ItemSheet
        open={editing !== null}
        item={editingItem}
        initialBarcode={editing?.barcode}
        onClose={() => setEditing(null)}
        notify={notify}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  )
}
