import { Check, X } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'

import { Button } from '../components/Button'
import { Field, TextInput } from '../components/Field'
import { IconButton } from '../components/IconButton'
import { Modal } from '../components/Modal'
import { SearchField } from '../components/SearchField'
import { parseMoney } from '../lib/csv'
import { cleanCode, figureFit, hasPack, round2, stockLevel } from '../lib/format'
import { useStore } from '../lib/store'
import type { Notify } from '../lib/toast'
import type { Item } from '../lib/types'

type Line = {
  itemId: string
  pieces: string
  totalCost: string
}

type Props = {
  open: boolean
  onClose: () => void
  notify: Notify
}

/** Whole pieces typed into a field, or NaN when it is not a whole number above zero. */
function parsePieces(raw: string) {
  const value = Number(raw.replace(',', '.'))
  return raw.trim() !== '' && Number.isInteger(value) && value > 0 ? value : NaN
}

/** Cost paid for a line; 0 when left empty, NaN when it is not an amount. */
function parseCost(raw: string) {
  if (raw.trim() === '') return 0
  const value = parseMoney(raw)
  return Number.isFinite(value) && value >= 0 ? value : NaN
}

export function ReceiveSheet({ open, onClose, notify }: Props) {
  const { state, actions, money } = useStore()
  const [lines, setLines] = useState<Line[]>([])
  const [query, setQuery] = useState('')
  const [paid, setPaid] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setLines([])
    setQuery('')
    setPaid(true)
    setErrors({})
    setBanner(null)
  }, [open])

  /** Items to pick from: low and out-of-stock items first, or the search matches. */
  const picking = useMemo(() => {
    const chosen = new Set(lines.map((line) => line.itemId))
    const rest = state.items.filter((item) => !chosen.has(item.id))
    const needle = query.trim().toLowerCase()
    if (!needle) {
      return rest
        .filter((item) => stockLevel(item.stock, item.lowAt) !== 'ok')
        .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name))
        .slice(0, 8)
    }
    const code = cleanCode(query)
    return rest
      .filter(
        (item) =>
          item.name.toLowerCase().includes(needle) ||
          item.category.toLowerCase().includes(needle) ||
          (code.length > 1 && item.barcode.includes(code)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 30)
  }, [state.items, lines, query])

  const total = round2(
    lines.reduce((sum, line) => {
      const cost = parseCost(line.totalCost)
      return sum + (Number.isFinite(cost) ? cost : 0)
    }, 0),
  )

  const clearError = (itemId: string) =>
    setErrors((prev) => {
      if (!prev[itemId]) return prev
      const next = { ...prev }
      delete next[itemId]
      return next
    })

  const addLine = (item: Item) => {
    setLines((prev) => [...prev, { itemId: item.id, pieces: '', totalCost: '' }])
    setQuery('')
    setBanner(null)
  }

  const setLine = (itemId: string, patch: Partial<Line>) => {
    setLines((prev) => prev.map((line) => (line.itemId === itemId ? { ...line, ...patch } : line)))
    clearError(itemId)
  }

  const removeLine = (itemId: string) => {
    setLines((prev) => prev.filter((line) => line.itemId !== itemId))
    clearError(itemId)
  }

  const close = () => {
    onClose()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const next: Record<string, string> = {}
    const valid: { itemId: string; pieces: number; totalCost: number }[] = []
    for (const line of lines) {
      const pieces = parsePieces(line.pieces)
      const cost = parseCost(line.totalCost)
      let message = ''
      if (!Number.isFinite(pieces)) message = 'Enter whole pieces, 1 or more.'
      else if (!Number.isFinite(cost)) message = 'Enter the cost paid, or leave it empty.'
      if (message) {
        next[line.itemId] = message
        continue
      }
      valid.push({ itemId: line.itemId, pieces, totalCost: cost })
    }
    setErrors(next)
    if (Object.keys(next).length) return

    const receipt = actions.receiveStock(valid, paid)
    if (!receipt) {
      setBanner('Nothing to receive. Pick an item and type the pieces that arrived.')
      return
    }
    const pieces = receipt.lines.reduce((sum, line) => sum + line.pieces, 0)
    const out = receipt.paid > 0 ? ` · ${money(receipt.paid)} out` : ''
    const message =
      receipt.lines.length === 1
        ? `Received ${receipt.lines[0].pieces} ${receipt.lines[0].name}${out}`
        : `Received ${pieces} pieces for ${receipt.lines.length} items${out}`
    onClose()
    notify(message, { label: 'Undo', run: () => actions.undoReceive(receipt) })
  }

  return (
    <Modal open={open} onClose={close} label="Receive stock" width={520}>
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Stock in</p>
            <h2 className="mt-0.5 text-[18px] font-semibold">Receive stock</h2>
          </div>
          <IconButton label="Close" onClick={close}>
            <X size={17} />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {banner && <p className="rounded-[10px] bg-danger-tint px-3 py-2 text-[12.5px] text-danger">{banner}</p>}

          {state.items.length === 0 ? (
            <p className="rounded-[10px] bg-shell px-3 py-2 text-[12px] leading-snug text-muted">
              Add an item to the inventory first. Then you can receive its stock here.
            </p>
          ) : (
            <>
              {lines.length > 0 && (
                <ul className="space-y-2.5">
                  {lines.map((line, index) => {
                    const item = state.items.find((one) => one.id === line.itemId)
                    if (!item) return null
                    const pieces = parsePieces(line.pieces)
                    const cost = parseCost(line.totalCost)
                    const error = errors[item.id]
                    return (
                      <li key={item.id} className="rounded-[12px] bg-shell p-2.5 ring-1 ring-line">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-medium">{item.name}</p>
                            <p className="mt-0.5 text-[11px] leading-snug text-muted tabular-nums">
                              {item.stock} in stock{item.cost > 0 ? ` · cost ${money(item.cost)} each` : ' · no cost yet'}
                            </p>
                          </div>
                          <IconButton size="sm" label={`Remove ${item.name} from this delivery`} onClick={() => removeLine(item.id)}>
                            <X size={14} />
                          </IconButton>
                        </div>

                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <Field
                            label="Pieces"
                            htmlFor={`receive-pieces-${index}`}
                            hint={hasPack(item) ? 'in pieces' : undefined}
                          >
                            <TextInput
                              id={`receive-pieces-${index}`}
                              value={line.pieces}
                              onChange={(event) => setLine(item.id, { pieces: event.target.value })}
                              placeholder="0"
                              inputMode="numeric"
                              autoComplete="off"
                              className="tabular-nums"
                            />
                          </Field>
                          <Field label="Cost paid" htmlFor={`receive-cost-${index}`} hint="total">
                            <TextInput
                              id={`receive-cost-${index}`}
                              value={line.totalCost}
                              onChange={(event) => setLine(item.id, { totalCost: event.target.value })}
                              placeholder="0.00"
                              inputMode="decimal"
                              autoComplete="off"
                              className="tabular-nums"
                            />
                          </Field>
                        </div>

                        {error && <p className="mt-1.5 text-[11.5px] leading-snug text-danger">{error}</p>}
                        {Number.isFinite(pieces) && (
                          <p className="mt-1.5 text-[11px] leading-snug text-muted tabular-nums">
                            New stock {item.stock + pieces}
                            {Number.isFinite(cost) && cost > 0 ? ` · cost ${money(round2(cost / pieces))} each` : ''}
                          </p>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}

              <div>
                <p className="text-[11.5px] font-semibold text-ink-2">
                  {lines.length > 0 ? 'Add another item' : 'Pick the items that arrived'}
                </p>
                {/* Enter in the search box should not receive the stock by accident. */}
                <div
                  className="mt-1.5"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault()
                  }}
                >
                  <SearchField
                    value={query}
                    onChange={setQuery}
                    placeholder="Search name or barcode"
                    label="Search items to receive"
                  />
                </div>
                {!query.trim() && picking.length > 0 && (
                  <p className="mt-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">Needs restock</p>
                )}
                {picking.length > 0 ? (
                  <ul className="mt-1.5 max-h-[190px] divide-y divide-line overflow-y-auto overscroll-contain rounded-[10px] ring-1 ring-line">
                    {picking.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => addLine(item)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] text-ink-2 transition-colors hover:bg-shell"
                        >
                          <span className="min-w-0 truncate">{item.name}</span>
                          <span className={`shrink-0 text-[11.5px] whitespace-nowrap tabular-nums ${item.stock <= 0 ? 'text-danger' : 'text-muted'}`}>
                            {item.stock <= 0 ? 'Out of stock' : `${item.stock} in stock`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 rounded-[10px] bg-shell px-3 py-2 text-[11.5px] leading-snug text-muted">
                    {query.trim() ? 'Nothing matches that search.' : 'Type an item name or barcode to find it.'}
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <footer className="border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {lines.length > 0 && (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-[12.5px] font-medium text-ink-2">Total cost</span>
                <span className={`min-w-0 font-semibold break-all tabular-nums ${figureFit(money(total), 'kpi')}`}>{money(total)}</span>
              </div>
              {total > 0 && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={paid}
                  onClick={() => setPaid((on) => !on)}
                  className="mt-2 flex w-full items-start gap-2 rounded-[10px] bg-shell px-2.5 py-2 text-left transition-colors hover:bg-shell-2"
                >
                  <span
                    className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] transition-colors ${
                      paid ? 'bg-accent text-white' : 'bg-paper ring-1 ring-line-strong'
                    }`}
                  >
                    {paid && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 text-[12px] leading-snug">
                    <span className="block font-semibold text-ink-2">Money out of the drawer</span>
                    <span className="block text-[11px] text-muted">Records the cash paid and lowers the cash expected at close.</span>
                  </span>
                </button>
              )}
            </>
          )}
          <div className="mt-3 flex items-center gap-2">
            <Button variant="ghost" size="sm" className="mr-auto" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!lines.length}>
              Receive stock
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  )
}
