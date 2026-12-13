import { X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../components/Button'
import { Field, TextInput } from '../components/Field'
import { IconButton } from '../components/IconButton'
import { Modal } from '../components/Modal'
import { SegmentedControl } from '../components/SegmentedControl'
import { parseMoney } from '../lib/csv'
import { round2 } from '../lib/format'
import { useStore } from '../lib/store'

type How = 'cash' | 'utang'

type Props = {
  open: boolean
  total: number
  units: number
  /** People on the utang book who still owe, most owed first. */
  customers: string[]
  onClose: () => void
  /** A cash sale passes what was handed over; an utang sale passes the name. */
  onConfirm: (received?: number, customer?: string) => void
}

/** Notes a customer is likely to hand over, smallest first. */
function quickCash(total: number) {
  const rounded = [50, 100, 500, 1000].map((step) => Math.ceil(total / step) * step)
  return [...new Set(rounded.map(round2))].slice(0, 4)
}

export function ChargeSheet({ open, total, units, customers, onClose, onConfirm }: Props) {
  const { money } = useStore()
  const [how, setHow] = useState<How>('cash')
  const [received, setReceived] = useState('')
  const [who, setWho] = useState('')

  useEffect(() => {
    if (!open) return
    setHow('cash')
    setReceived('')
    setWho('')
  }, [open])

  const cash = received.trim() === '' ? NaN : parseMoney(received)
  const hasCash = Number.isFinite(cash)
  const change = hasCash ? round2(cash - total) : null
  const shortBy = change !== null && change < 0 ? round2(-change) : 0
  const name = who.trim()
  const blocked = how === 'cash' ? shortBy > 0 : !name

  const close = () => {
    setReceived('')
    setWho('')
    onClose()
  }

  const submit = () => {
    if (blocked) return
    if (how === 'utang') {
      const utangName = name
      setWho('')
      onConfirm(undefined, utangName)
      return
    }
    const value = hasCash ? round2(cash) : undefined
    setReceived('')
    onConfirm(value)
  }

  return (
    <Modal open={open} onClose={close} label="Take payment" width={440}>
      <form
        className="flex min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Take payment</p>
            <h2 className="mt-0.5 text-[18px] font-semibold">
              {units} {units === 1 ? 'item' : 'items'} to pay for
            </h2>
          </div>
          <IconButton label="Close" onClick={close}>
            <X size={17} />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          <div className="rounded-[14px] bg-rail px-4 py-3 text-white">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/60">Amount due</p>
            <p className="mt-0.5 text-[30px] leading-tight font-semibold tabular-nums text-lime">{money(total)}</p>
          </div>

          <SegmentedControl
            label="How this sale is paid"
            value={how}
            onChange={setHow}
            options={[
              { id: 'cash', label: 'Cash' },
              { id: 'utang', label: 'Utang' },
            ]}
          />

          {how === 'cash' ? (
            <>
              <Field
                label="Amount received"
                htmlFor="amount-received"
                hint="cash handed over"
                error={shortBy > 0 ? `Short by ${money(shortBy)}` : undefined}
              >
                <TextInput
                  id="amount-received"
                  data-autofocus
                  value={received}
                  onChange={(event) => setReceived(event.target.value)}
                  placeholder={money(total)}
                  inputMode="decimal"
                  autoComplete="off"
                  invalid={shortBy > 0}
                  className="text-[18px] font-semibold tabular-nums"
                />
              </Field>

              <div className="flex flex-wrap gap-1.5">
                {quickCash(total).map((amount) => (
                  <button
                    key={amount}
                    type="button"
                    onClick={() => setReceived(String(amount))}
                    className="rounded-full bg-shell-2 px-3 py-1.5 text-[12.5px] font-semibold tabular-nums text-ink-2 transition-colors hover:bg-shell hover:text-ink"
                  >
                    {money(amount)}
                  </button>
                ))}
              </div>

              <div
                className={`flex items-baseline justify-between gap-3 rounded-[12px] px-3 py-2.5 ${
                  shortBy > 0 ? 'bg-danger-tint text-danger' : 'bg-shell-2 text-ink-2'
                }`}
              >
                <span className="text-[12.5px] font-medium">{shortBy > 0 ? 'Still to pay' : 'Change'}</span>
                <span className="text-[21px] leading-none font-semibold tabular-nums">
                  {shortBy > 0 ? money(shortBy) : change === null ? '—' : money(change)}
                </span>
              </div>

              <p className="text-[11.5px] leading-snug text-muted">
                Leave the amount empty when the customer pays exactly {money(total)} — the sale is still recorded.
              </p>
            </>
          ) : (
            <>
              <Field label="Who owes it?" htmlFor="utang-who" hint="goes on the utang list" error={name ? undefined : 'Type a name.'}>
                <TextInput
                  id="utang-who"
                  data-autofocus
                  value={who}
                  onChange={(event) => setWho(event.target.value)}
                  placeholder="e.g. Aling Nena"
                  autoComplete="off"
                  maxLength={60}
                />
              </Field>

              {customers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {customers.slice(0, 4).map((one) => (
                    <button
                      key={one}
                      type="button"
                      onClick={() => setWho(one)}
                      className="rounded-full bg-shell-2 px-3 py-1.5 text-[12.5px] font-semibold text-ink-2 transition-colors hover:bg-shell hover:text-ink"
                    >
                      {one}
                    </button>
                  ))}
                </div>
              )}

              <p className="text-[11.5px] leading-snug text-muted">
                No cash comes in now. The sale is recorded and the units leave stock. The name goes on the <b>Utang</b> list, and you
                record the payment there when it comes.
              </p>
            </>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button variant="ghost" size="sm" className="mr-auto" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={blocked}>
            {how === 'cash' ? 'Complete sale' : 'Record utang'}
          </Button>
        </footer>
      </form>
    </Modal>
  )
}
