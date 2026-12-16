import { Minus, Plus, ScanBarcode, ShoppingCart, Star, Trash2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'

import { Button } from '../components/Button'
import { IconButton } from '../components/IconButton'
import { SearchField } from '../components/SearchField'
import { SegmentedControl } from '../components/SegmentedControl'
import { barWide, cleanCode, figureFit, hasPack, periodFor, previousPeriod, summarize, unitPrice, type Period } from '../lib/format'
import { useStore } from '../lib/store'
import type { Notify } from '../lib/toast'
import type { CartLine, Item } from '../lib/types'
import { Scanner, type ScanOutcome } from './Scanner'

type Props = {
  cart: CartLine[]
  onAdd: (item: Item) => void
  onQty: (itemId: string, pack: boolean, qty: number) => void
  onPack: (itemId: string, pack: boolean) => void
  onClear: () => void
  onCharge: () => void
  onNewItem: (barcode: string) => void
  notify: Notify
}

export function SellView({ cart, onAdd, onQty, onPack, onClear, onCharge, onNewItem, notify }: Props) {
  const { state, money } = useStore()
  const [query, setQuery] = useState('')
  const [scanOpen, setScanOpen] = useState(false)

  const today = useMemo(() => summarize(state.sales, periodFor('day', new Date())), [state.sales])
  const todayMoney = money(today.revenue)

  const lines = useMemo(
    () =>
      cart
        .map((line) => {
          const item = state.items.find((i) => i.id === line.itemId)
          return item ? { line, item, pack: Boolean(line.pack) && hasPack(item) } : null
        })
        .filter((entry): entry is { line: CartLine; item: Item; pack: boolean } => entry !== null),
    [cart, state.items],
  )
  /**
   * The month's best sellers, ranked like Reports, but only items still on the shelf.
   * Early in a month there may be no sales yet, so last month's sellers stand in.
   */
  const usuals = useMemo(() => {
    // Ask for more than the 8 Reports shows: deleted and sold-out items hold places in the list.
    const pick = (period: Period) =>
      summarize(state.sales, period, 24)
        .top.map((entry) => state.items.find((i) => i.id === entry.id))
        .filter((item): item is Item => item !== undefined && item.stock > 0)
        .slice(0, 4)
    const month = periodFor('month', new Date())
    const thisMonth = pick(month)
    if (thisMonth.length) return { items: thisMonth, lastMonth: false }
    return { items: pick(previousPeriod(month)), lastMonth: true }
  }, [state.items, state.sales])

  const units = lines.reduce((sum, entry) => sum + entry.line.qty, 0)
  const total = lines.reduce((sum, entry) => sum + unitPrice(entry.item, entry.pack) * entry.line.qty, 0)

  const trimmed = query.trim()
  const matches = useMemo(() => {
    if (!trimmed) return []
    const needle = trimmed.toLowerCase()
    const code = cleanCode(trimmed)
    return state.items
      .filter(
        (item) =>
          item.name.toLowerCase().includes(needle) ||
          item.category.toLowerCase().includes(needle) ||
          (code.length > 1 && item.barcode.includes(code)),
      )
      .slice(0, 8)
  }, [state.items, trimmed])

  const submitSearch = () => {
    const code = cleanCode(trimmed)
    if (!code) return
    const exact = state.items.find((item) => item.barcode === code)
    if (exact) {
      onAdd(exact)
      setQuery('')
      return
    }
    if (matches.length === 1) {
      onAdd(matches[0])
      setQuery('')
      return
    }
    if (/^\d{6,}$/.test(code)) onNewItem(code)
  }

  const scan = (code: string): ScanOutcome => {
    const item = state.items.find((i) => i.barcode === code)
    if (!item) return { kind: 'unknown' }
    onAdd(item)
    return { kind: 'ok', label: item.stock <= 0 ? `${item.name} · out of stock` : `${item.name} · ${money(item.price)}` }
  }

  return (
    <div className="rise">
      <PageHeading
        title="Sell"
        subtitle="Scan with your phone camera, or search the catalogue."
        action={
          <span className="hidden rounded-full bg-paper px-3 py-1.5 text-[12px] font-medium text-muted ring-1 ring-line sm:inline-flex">
            {today.count} sales today · {todayMoney}
          </span>
        }
      />

      {/* Two columns only from lg: the side card left the basket too narrow for a long price at 768–1023 px. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <div className="min-w-0 space-y-4">
          <section className="relative overflow-hidden rounded-[18px] bg-rail p-5 text-white">
            <div className="pointer-events-none absolute -top-16 -right-10 size-48 rounded-full bg-lime/10 blur-2xl" />
            <div className="relative flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-lime/75">Point of sale</p>
                <h2 className="mt-1 text-[19px] leading-tight font-semibold">Scan. Tap. Sold.</h2>
                <p className="mt-1 max-w-[38ch] text-[12.5px] leading-snug text-white/65">
                  Point the camera at any product barcode or QR code — items land in the basket with one beep.
                </p>
              </div>
              <Button
                variant="primary"
                size="lg"
                className="!bg-lime !text-rail hover:!bg-lime-deep"
                onClick={() => {
                  if (!state.items.length) {
                    notify('Add an item to your inventory before selling.', undefined, 'error')
                    return
                  }
                  setScanOpen(true)
                }}
              >
                <ScanBarcode size={19} strokeWidth={2.2} />
                Scan item
              </Button>
            </div>
            <dl className="relative mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t border-white/10 pt-3 text-[12px]">
              <div>
                <dt className="text-white/60">Today</dt>
                <dd className={`font-semibold tabular-nums ${figureFit(todayMoney, 'stat')}`}>{todayMoney}</dd>
              </div>
              <div>
                <dt className="text-white/60">Sales</dt>
                <dd className="font-semibold tabular-nums">{today.count}</dd>
              </div>
              <div>
                <dt className="text-white/60">Items sold</dt>
                <dd className="font-semibold tabular-nums">{today.units}</dd>
              </div>
            </dl>
          </section>

          {usuals.items.length > 0 && (
            <section className="card overflow-hidden">
              <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-line px-4 py-2.5">
                <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
                  <Star size={15} /> Usual items
                </h2>
                <span className="text-[11.5px] text-muted">
                  tap to add · {usuals.lastMonth ? "last month's" : "this month's"} top sellers
                </span>
              </header>
              <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
                {usuals.items.map((item) => {
                  const price = money(item.price)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onAdd(item)}
                      className="flex min-w-0 flex-col rounded-[12px] bg-shell px-2.5 py-2 text-left ring-1 ring-line transition-colors hover:bg-shell-2 hover:ring-accent/40"
                    >
                      <span className="line-clamp-2 text-[13px] leading-snug font-medium">{item.name}</span>
                      {/* A long price shrinks a step instead of running into the next tile. */}
                      <span className={`mt-1 shrink-0 whitespace-nowrap font-semibold tabular-nums ${figureFit(price, 'tile')}`}>
                        {price}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          <section className="card p-4">
            <SearchField
              value={query}
              onChange={setQuery}
              onSubmit={submitSearch}
              placeholder="Search by name, or type a barcode and press Enter"
              label="Search items or enter a barcode"
            />

            {trimmed && (
              <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[12px] ring-1 ring-line">
                {matches.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onAdd(item)
                        setQuery('')
                      }}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-shell"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium">{item.name}</span>
                        <span className="block truncate text-[11.5px] text-muted">
                          {item.category || 'Uncategorised'}
                          {item.barcode ? ` · ${item.barcode}` : ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[13.5px] font-semibold tabular-nums">{money(item.price)}</span>
                        <span className={`block text-[11px] ${item.stock <= 0 ? 'text-danger' : item.stock <= item.lowAt ? 'text-amber-ink' : 'text-muted'}`}>
                          {item.stock <= 0 ? 'out of stock' : `${item.stock} left`}
                        </span>
                      </span>
                      <Plus size={16} className="shrink-0 text-accent" />
                    </button>
                  </li>
                ))}
                {matches.length === 0 && (
                  <li className="px-3 py-3">
                    <p className="text-[13px] text-muted">Nothing matches “{trimmed}”.</p>
                    {/^\d{6,}$/.test(cleanCode(trimmed)) && (
                      <Button size="sm" variant="secondary" className="mt-2" onClick={() => onNewItem(cleanCode(trimmed))}>
                        <Plus size={14} /> Add “{cleanCode(trimmed)}” as a new item
                      </Button>
                    )}
                  </li>
                )}
              </ul>
            )}
          </section>

          <section className="card overflow-hidden">
            <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
                <ShoppingCart size={15} /> Basket
                <span className="rounded-full bg-shell-2 px-1.5 text-[11px] font-medium text-muted tabular-nums">{units}</span>
              </h2>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={onClear}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-muted transition-colors hover:text-danger"
                >
                  <Trash2 size={13} /> Clear
                </button>
              )}
            </header>

            {lines.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <span className="mx-auto grid size-11 place-items-center rounded-full bg-shell-2 text-faint">
                  <ScanBarcode size={20} />
                </span>
                <p className="mt-3 text-[14px] font-medium">The basket is empty</p>
                <p className="mx-auto mt-1 max-w-[34ch] text-[12.5px] leading-snug text-muted">
                  Scan a barcode or tap a search result to start a sale.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {lines.map(({ line, item, pack }) => {
                  const each = money(unitPrice(item, pack))
                  const lineTotal = money(unitPrice(item, pack) * line.qty)
                  return (
                    <li key={`${item.id}:${line.pack ? 'pack' : 'piece'}`} className="px-3 py-2.5 sm:px-4">
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-medium">{item.name}</p>
                          <p className="truncate text-[11.5px] text-muted tabular-nums">
                            {pack ? `Pack of ${item.packSize} · ${each} each` : `${each} each`} · {item.stock} in stock
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-shell p-0.5 ring-1 ring-line">
                          <IconButton size="sm" label={`Fewer ${item.name}`} onClick={() => onQty(item.id, pack, line.qty - 1)}>
                            <Minus size={14} />
                          </IconButton>
                          <span className="w-6 text-center text-[13px] font-semibold tabular-nums">{line.qty}</span>
                          <IconButton size="sm" label={`More ${item.name}`} onClick={() => onQty(item.id, pack, line.qty + 1)}>
                            <Plus size={14} />
                          </IconButton>
                        </div>
                        {/* A long figure drops to its own full-width line, so no digit is cut and the buttons stay clear. */}
                        <span
                          className={`shrink-0 whitespace-nowrap text-right text-[13.5px] font-semibold tabular-nums sm:text-[14px] ${
                            lineTotal.trim().length > 9 ? 'w-full sm:w-auto' : 'min-w-[62px] sm:min-w-[74px]'
                          }`}
                        >
                          {lineTotal}
                        </span>
                      </div>
                      {hasPack(item) && (
                        <SegmentedControl
                          label={`Sell ${item.name} by the piece or by the pack`}
                          className="mt-2"
                          value={pack ? 'pack' : 'piece'}
                          onChange={(next) => {
                            if ((next === 'pack') !== pack) onPack(item.id, next === 'pack')
                          }}
                          options={[
                            { id: 'piece' as const, label: 'Piece' },
                            { id: 'pack' as const, label: `Pack of ${item.packSize}` },
                          ]}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="hidden lg:block">
          <div className="card sticky top-6 p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Amount due</p>
            <p className={`mt-1 leading-none font-semibold break-all tabular-nums ${figureFit(money(total), 'hero')}`}>
              {money(total)}
            </p>
            <p className="mt-1 text-[12px] text-muted">
              {units} {units === 1 ? 'item' : 'items'} · {lines.length} {lines.length === 1 ? 'line' : 'lines'}
            </p>
            <Button variant="primary" size="lg" className="mt-4 w-full" onClick={onCharge} disabled={!lines.length}>
              Charge {money(total)}
            </Button>
            <Button variant="ghost" size="sm" className="mt-1.5 w-full" onClick={onClear} disabled={!lines.length}>
              Clear basket
            </Button>
            <p className="mt-3 border-t border-line pt-3 text-[11px] leading-snug text-muted">
              Completing a sale takes the units out of stock and files it under today's report.
            </p>
          </div>
        </aside>
      </div>

      {lines.length > 0 && (
        <div className="sticky bottom-0 z-20 -mx-4 mt-3 border-t border-line bg-shell/95 px-4 py-3 backdrop-blur lg:hidden">
          <div className="flex flex-wrap items-center gap-3">
            <div className={`min-w-0 flex-1 ${barWide(money(total)) ? 'basis-full' : ''}`}>
              <p className="text-[11px] text-muted">
                {units} {units === 1 ? 'item' : 'items'}
              </p>
              <p className="text-[19px] leading-tight font-semibold break-all tabular-nums">
                {money(total)}
              </p>
            </div>
            <Button variant="primary" size="lg" onClick={onCharge}>
              Charge
            </Button>
          </div>
        </div>
      )}

      <Scanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onDetect={scan}
        onAddUnknown={onNewItem}
        title="Sell · scan an item"
      />
    </div>
  )
}

export function PageHeading({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[24px] leading-tight font-semibold tracking-[-0.01em] md:text-[27px]">{title}</h1>
        <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>
      </div>
      {action}
    </div>
  )
}
