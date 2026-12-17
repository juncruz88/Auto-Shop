import { Barcode, Boxes, Minus, Package, PackagePlus, Plus, Share2, TriangleAlert, Upload } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { Button } from '../components/Button'
import { IconButton } from '../components/IconButton'
import { SearchField } from '../components/SearchField'
import { SegmentedControl } from '../components/SegmentedControl'
import { copyText } from '../lib/clipboard'
import { dailyUse, daysLeft } from '../lib/days'
import { MAX_ITEMS, dateLabel, figureFit, round2, stockLevel } from '../lib/format'
import { useStore } from '../lib/store'
import type { Notify } from '../lib/toast'
import type { Item } from '../lib/types'
import { ImportSheet } from './ImportSheet'
import { ReceiveSheet } from './ReceiveSheet'
import { PageHeading } from './SellView'

type Filter = 'all' | 'low' | 'out'
const PAGE = 120

type Props = {
  onEdit: (item: Item) => void
  onNew: () => void
  notify: Notify
}

export function InventoryView({ onEdit, onNew, notify }: Props) {
  const { state, actions, money } = useStore()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [limit, setLimit] = useState(PAGE)
  const [importOpen, setImportOpen] = useState(false)
  const [receiveOpen, setReceiveOpen] = useState(false)

  const lowCount = state.items.filter((item) => stockLevel(item.stock, item.lowAt) !== 'ok').length
  const outCount = state.items.filter((item) => item.stock <= 0).length
  const stockValue = round2(state.items.reduce((sum, item) => sum + item.cost * item.stock, 0))
  const perDay = useMemo(() => dailyUse(state.sales), [state.sales])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return state.items
      .filter((item) => {
        if (filter === 'low' && stockLevel(item.stock, item.lowAt) === 'ok') return false
        if (filter === 'out' && item.stock > 0) return false
        if (!needle) return true
        return (
          item.name.toLowerCase().includes(needle) ||
          item.barcode.includes(needle.replace(/\s+/g, '')) ||
          item.category.toLowerCase().includes(needle)
        )
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [state.items, query, filter])

  useEffect(() => {
    setLimit(PAGE)
  }, [query, filter])

  const shown = filtered.slice(0, limit)

  /** Copies the low and out-of-stock items as plain text for a supplier or a helper. */
  const shareRestock = async () => {
    const need = state.items
      .filter((item) => stockLevel(item.stock, item.lowAt) !== 'ok')
      .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name))
    if (!need.length) return
    const out = need.filter((item) => item.stock <= 0)
    const low = need.filter((item) => item.stock > 0)
    const text = [
      `Restock list — ${state.settings.storeName}`,
      dateLabel(Date.now()),
      '',
      ...(out.length ? ['Out of stock:', ...out.map((item) => `- ${item.name}`), ''] : []),
      ...(low.length ? ['Low stock:', ...low.map((item) => `- ${item.name}: ${item.stock} left (alert at ${item.lowAt})`)] : []),
    ]
      .join('\n')
      .trim()
    const ok = await copyText(text)
    if (ok) notify('Restock list copied')
    else notify('Could not copy the restock list', undefined, 'error')
  }

  return (
    <div className="rise">
      <PageHeading
        title="Inventory"
        subtitle={`${state.items.length.toLocaleString()} of ${MAX_ITEMS.toLocaleString()} items · tap a row to edit it.`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setReceiveOpen(true)}>
              <PackagePlus size={16} /> Receive stock
            </Button>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload size={16} /> Import CSV
            </Button>
            <Button variant="primary" onClick={onNew} disabled={state.items.length >= MAX_ITEMS}>
              <Plus size={16} /> Add item
            </Button>
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <Stat label="Items" value={state.items.length.toLocaleString()} hint={`limit ${MAX_ITEMS.toLocaleString()}`} icon={<Boxes size={15} />} />
        <Stat
          label="Needs restock"
          value={String(lowCount)}
          hint={`${outCount} out of stock`}
          icon={<TriangleAlert size={15} />}
          tone={lowCount > 0 ? 'warn' : 'plain'}
        />
        <Stat
          label="Stock value"
          value={money(stockValue)}
          hint="at cost price"
          icon={<Package size={15} />}
          className="col-span-2 sm:col-span-1"
        />
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="Search name, barcode or category"
            label="Search inventory"
            className="w-full sm:max-w-[340px]"
          />
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <SegmentedControl
              label="Filter items"
              value={filter}
              onChange={setFilter}
              options={[
                { id: 'all', label: 'All', count: state.items.length },
                { id: 'low', label: 'Low' },
                { id: 'out', label: 'Out' },
              ]}
            />
            {lowCount > 0 && (
              <Button size="sm" variant="secondary" onClick={shareRestock}>
                <Share2 size={14} /> Share restock list
              </Button>
            )}
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full bg-shell-2 text-faint">
              <Package size={20} />
            </span>
            <p className="mt-3 text-[14px] font-medium">
              {state.items.length === 0 ? 'No items yet' : filter === 'all' && query ? 'Nothing matches that search' : 'Nothing in this filter'}
            </p>
            <p className="mx-auto mt-1 max-w-[36ch] text-[12.5px] leading-snug text-muted">
              {state.items.length === 0
                ? 'Add your first item — give it a name, a price and a barcode so the camera can find it.'
                : 'Try a different search, or clear the filter.'}
            </p>
            {state.items.length === 0 && (
              <Button variant="primary" size="sm" className="mt-3" onClick={onNew}>
                <Plus size={14} /> Add your first item
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                money={money}
                perDay={perDay.get(item.id)}
                onEdit={() => onEdit(item)}
                onStock={(delta) => actions.adjustStock(item.id, delta)}
              />
            ))}
          </ul>
        )}

        {filtered.length > shown.length && (
          <div className="border-t border-line p-3 text-center">
            <Button size="sm" variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>
              Show more · {filtered.length - shown.length} left
            </Button>
          </div>
        )}
      </div>

      <ReceiveSheet open={receiveOpen} onClose={() => setReceiveOpen(false)} notify={notify} />
      <ImportSheet open={importOpen} onClose={() => setImportOpen(false)} notify={notify} />
    </div>
  )
}

function Stat({
  label,
  value,
  hint,
  icon,
  tone = 'plain',
  className = '',
}: {
  label: string
  value: string
  hint: string
  icon: ReactNode
  tone?: 'plain' | 'warn'
  className?: string
}) {
  return (
    <div className={`card px-3 py-2.5 sm:px-4 sm:py-3 ${className}`}>
      <p className={`flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] ${tone === 'warn' ? 'text-amber-ink' : 'text-muted'}`}>
        {icon}
        <span className="min-w-0 leading-tight">{label}</span>
      </p>
      <p className={`mt-1 leading-tight font-semibold break-all tabular-nums ${figureFit(value)}`}>{value}</p>
      <p className="truncate text-[11px] text-muted">{hint}</p>
    </div>
  )
}

function ItemRow({
  item,
  money,
  perDay,
  onEdit,
  onStock,
}: {
  item: Item
  money: (value: number) => string
  /** Pieces sold per day over the last two weeks, when the item sold. */
  perDay?: number
  onEdit: () => void
  onStock: (delta: number) => void
}) {
  const level = stockLevel(item.stock, item.lowAt)
  const left = daysLeft(item.stock, perDay)
  const badge =
    level === 'out'
      ? 'bg-danger-tint text-danger'
      : level === 'low'
        ? 'bg-amber-tint text-amber-ink'
        : 'bg-shell-2 text-muted'

  return (
    <li className="flex items-center gap-2 px-3 py-2.5 transition-colors hover:bg-shell/60 sm:gap-3 sm:px-4">
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left">
        <p className="truncate text-[14px] font-medium">{item.name}</p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] text-muted">
          {item.category && <span className="truncate">{item.category}</span>}
          {item.category && item.barcode && <span className="text-faint">·</span>}
          {item.barcode ? (
            <span className="inline-flex items-center gap-1 font-mono text-[11px]">
              <Barcode size={11} className="shrink-0" />
              {item.barcode}
            </span>
          ) : (
            <span className="text-faint">no barcode</span>
          )}
        </p>
      </button>

      <span className="hidden w-[84px] shrink-0 text-right text-[13.5px] font-semibold tabular-nums sm:block">{money(item.price)}</span>

      <div className="flex shrink-0 flex-col items-end gap-0.5">
        <span className={`inline-flex h-7 items-center rounded-full px-2 text-[11.5px] font-semibold tabular-nums ${badge}`}>
          {item.stock <= 0 ? 'Out' : `${item.stock} in stock`}
        </span>
        {left && (
          <span className={`text-[10.5px] leading-none font-medium whitespace-nowrap ${left.low ? 'text-amber-ink' : 'text-muted'}`}>
            {left.label}
          </span>
        )}
      </div>

      <span className="flex shrink-0 items-center gap-0.5">
        <IconButton
          size="sm"
          label={`Take one ${item.name} out of stock`}
          onClick={() => onStock(-1)}
          disabled={item.stock <= 0}
        >
          <Minus size={14} />
        </IconButton>
        <IconButton size="sm" label={`Add one ${item.name} to stock`} onClick={() => onStock(1)}>
          <Plus size={14} />
        </IconButton>
      </span>
    </li>
  )
}
