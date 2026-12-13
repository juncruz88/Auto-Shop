import { Banknote, CircleCheck, Wallet, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Button } from '../components/Button'
import { Field, TextInput } from '../components/Field'
import { IconButton } from '../components/IconButton'
import { Modal } from '../components/Modal'
import { parseMoney } from '../lib/csv'
import { dateLabel, round2, timeLabel } from '../lib/format'
import { useStore } from '../lib/store'
import type { Notify } from '../lib/toast'
import { stillOwing, utangAccounts, type Account } from '../lib/utang'
import { PageHeading } from './SellView'

/** Who owes money, and the place to record a payment. */
export function UtangView({ notify }: { notify: Notify }) {
  const { state, money } = useStore()
  const accounts = useMemo(() => utangAccounts(state.sales, state.payments ?? []), [state.sales, state.payments])
  const owing = accounts.filter(stillOwing)
  const paidUp = accounts.length - owing.length
  const totalOwed = round2(owing.reduce((sum, account) => sum + account.owed, 0))
  const [openKey, setOpenKey] = useState<string | null>(null)
  const active = openKey ? (accounts.find((account) => account.key === openKey) ?? null) : null

  return (
    <div className="rise">
      <PageHeading title="Utang" subtitle="Who owes you, and what they have paid." />

      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
              <Wallet size={14} /> Owed to you
            </p>
            <p className="mt-1 text-[30px] leading-tight font-semibold tabular-nums">{money(totalOwed)}</p>
            <p className="text-[12px] text-muted tabular-nums">
              {owing.length} {owing.length === 1 ? 'person owes' : 'people owe'} · {paidUp} paid up
            </p>
          </div>
          <p className="max-w-[34ch] text-[11.5px] leading-snug text-muted">
            Tap a name to see what they took, then record the money when it comes in.
          </p>
        </div>
      </section>

      <section className="card mt-4 overflow-hidden">
        {owing.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full bg-shell-2 text-faint">
              <CircleCheck size={20} />
            </span>
            <p className="mt-3 text-[14px] font-medium">No one owes you</p>
            <p className="mx-auto mt-1 max-w-[38ch] text-[12.5px] leading-snug text-muted">
              At payment, tap <b>Utang</b> and type a name. The sale goes on this list until that person pays.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {owing.map((account) => (
              <li key={account.key} className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4">
                <button type="button" onClick={() => setOpenKey(account.key)} className="min-w-0 flex-1 text-left">
                  <p className="truncate text-[14px] font-medium">{account.name}</p>
                  <p className="mt-0.5 truncate text-[11.5px] text-muted">
                    {account.sales.length} {account.sales.length === 1 ? 'sale' : 'sales'} · last {dateLabel(account.lastAt)}
                  </p>
                </button>
                <span className="text-right text-[15px] font-semibold tabular-nums">{money(account.owed)}</span>
                <Button size="sm" variant="primary" onClick={() => setOpenKey(account.key)}>
                  <Banknote size={14} /> Pay
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="mt-2 px-1 text-[11.5px] leading-snug text-muted">
        Utang is kept on this phone, like the rest of the shop. It goes into the automatic backup, and a day copy keeps the payments
        you made after that day.
      </p>

      <PaySheet account={active} open={active !== null} onClose={() => setOpenKey(null)} notify={notify} />
    </div>
  )
}

/**
 * One person: what they took, what they paid, and the box to record a payment.
 * The amount starts at the whole balance, so a full payment is one tap.
 */
function PaySheet({
  account,
  open,
  onClose,
  notify,
}: {
  account: Account | null
  open: boolean
  onClose: () => void
  notify: Notify
}) {
  const { actions, money } = useStore()
  const [amount, setAmount] = useState('')

  useEffect(() => {
    if (open && account) setAmount(account.owed > 0 ? String(account.owed) : '')
  }, [open, account?.key, account?.owed])

  if (!account) return null

  const value = parseMoney(amount)
  const valid = Number.isFinite(value) && value > 0
  const over = valid && value > account.owed + 0.004
  const after = valid ? round2(Math.max(0, account.owed - value)) : account.owed

  const submit = () => {
    if (!valid || over) return
    const result = actions.recordPayment(account.name, value)
    if (!result.ok) {
      notify(result.error, undefined, 'error')
      return
    }
    const payment = result.value
    notify(
      <>
        <b>{account.name}</b> paid {money(payment.amount)}
        {after > 0 ? <> · {money(after)} still owed</> : ' · fully paid'}
      </>,
      {
        label: 'Undo',
        run: () => {
          actions.removePayment(payment.id)
          notify('Payment removed.')
        },
      },
    )
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} label={`Utang for ${account.name}`} width={460}>
      <form
        className="flex min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Utang</p>
            <h2 className="truncate text-[18px] font-semibold">{account.name}</h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={17} />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          <div className="rounded-[14px] bg-rail px-4 py-3 text-white">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/60">Still owed</p>
            <p className="mt-0.5 text-[30px] leading-tight font-semibold tabular-nums text-lime">{money(account.owed)}</p>
            <p className="text-[11px] text-white/60 tabular-nums">
              {money(account.charged)} taken · {money(account.paid)} paid
            </p>
          </div>

          {account.owed > 0 && (
            <>
              <Field
                label="Amount paid now"
                htmlFor="utang-pay"
                hint="cash handed over"
                error={over ? `More than they owe. ${money(account.owed)} is the whole balance.` : undefined}
              >
                <TextInput
                  id="utang-pay"
                  data-autofocus
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder={money(account.owed)}
                  inputMode="decimal"
                  autoComplete="off"
                  invalid={over}
                  className="text-[18px] font-semibold tabular-nums"
                />
              </Field>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setAmount(String(account.owed))}
                  className="rounded-full bg-shell-2 px-3 py-1.5 text-[12.5px] font-semibold tabular-nums text-ink-2 transition-colors hover:bg-shell hover:text-ink"
                >
                  Full {money(account.owed)}
                </button>
                <button
                  type="button"
                  onClick={() => setAmount(String(round2(account.owed / 2)))}
                  className="rounded-full bg-shell-2 px-3 py-1.5 text-[12.5px] font-semibold tabular-nums text-ink-2 transition-colors hover:bg-shell hover:text-ink"
                >
                  Half {money(round2(account.owed / 2))}
                </button>
              </div>

              <div className="flex items-baseline justify-between gap-3 rounded-[12px] bg-shell-2 px-3 py-2.5 text-ink-2">
                <span className="text-[12.5px] font-medium">Still owed after this</span>
                <span className="text-[21px] leading-none font-semibold tabular-nums">{money(after)}</span>
              </div>
            </>
          )}

          {account.owed <= 0 && (
            <p className="rounded-[12px] bg-shell-2 px-3 py-2.5 text-[12.5px] text-ink-2">
              This person has paid everything. Nothing more to record.
            </p>
          )}

          <div>
            <p className="text-[11.5px] font-semibold text-ink-2">What they took</p>
            <ul className="mt-1 divide-y divide-line overflow-hidden rounded-[10px] ring-1 ring-line">
              {account.sales.slice(0, 12).map((sale) => {
                const units = sale.lines.reduce((sum, line) => sum + line.qty, 0)
                return (
                  <li key={sale.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]">
                    <span className="min-w-0 truncate text-muted">
                      {dateLabel(sale.at)} · {units} {units === 1 ? 'item' : 'items'}
                    </span>
                    <span className="shrink-0 font-medium tabular-nums">{money(sale.total)}</span>
                  </li>
                )
              })}
            </ul>
          </div>

          {account.payments.length > 0 && (
            <div>
              <p className="text-[11.5px] font-semibold text-ink-2">What they paid</p>
              <ul className="mt-1 divide-y divide-line overflow-hidden rounded-[10px] ring-1 ring-line">
                {account.payments.slice(0, 12).map((payment) => (
                  <li key={payment.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]">
                    <span className="min-w-0 truncate text-muted">
                      {dateLabel(payment.at)} · {timeLabel(payment.at)}
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-accent">{money(payment.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button variant="ghost" size="sm" className="mr-auto" onClick={onClose}>
            Close
          </Button>
          {account.owed > 0 && (
            <Button type="submit" variant="primary" disabled={!valid || over}>
              Record payment
            </Button>
          )}
        </footer>
      </form>
    </Modal>
  )
}
