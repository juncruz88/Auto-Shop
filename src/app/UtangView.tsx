import { ChevronRight, CircleCheck, Share2, Wallet, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '../components/Button'
import { Field, TextInput } from '../components/Field'
import { IconButton } from '../components/IconButton'
import { Modal } from '../components/Modal'
import { copyText } from '../lib/clipboard'
import { parseMoney } from '../lib/csv'
import { dateLabel, figureFit, round2 } from '../lib/format'
import { useStore } from '../lib/store'
import type { Notify } from '../lib/toast'
import { stillOwing, utangAccounts, utangAge, type Account } from '../lib/utang'
import { PageHeading } from './SellView'

/** Days before an unpaid utang stands out. */
const OLD_UTANG_DAYS = 30

const ageText = (days: number) => (days === 0 ? 'today' : days === 1 ? '1 day' : `${days} days`)

/** Who owes money, and the place to record a payment. */
export function UtangView({ notify }: { notify: Notify }) {
  const { state, money } = useStore()
  const owing = useMemo(
    () => utangAccounts(state.sales, state.payments ?? []).filter(stillOwing),
    [state.sales, state.payments],
  )
  const totalOwed = round2(owing.reduce((sum, account) => sum + account.owed, 0))
  const oldest = owing.reduce<Account | null>((best, account) => {
    const at = account.oldestAt ?? Infinity
    return at < (best?.oldestAt ?? Infinity) ? account : best
  }, null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const active = openKey ? (owing.find((account) => account.key === openKey) ?? null) : null

  return (
    <div className="rise">
      <PageHeading title="Utang" subtitle="Who owes you, and what they have paid." />

      <section className="card p-4 sm:p-5">
        <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
          <Wallet size={14} /> Owed to you
        </p>
        <p className={`mt-1 leading-tight font-semibold break-all tabular-nums ${figureFit(money(totalOwed), 'total')}`}>
          {money(totalOwed)}
        </p>
        <p className="text-[12px] text-muted tabular-nums">
          {owing.length} {owing.length === 1 ? 'person owes' : 'people owe'}
        </p>
        {oldest && (
          <p className="mt-1 text-[11.5px] break-words text-muted tabular-nums">
            Oldest utang: <b className="font-semibold text-ink-2">{oldest.name}</b> · {ageText(utangAge(oldest))}
          </p>
        )}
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
            {owing.map((account) => {
              const age = utangAge(account)
              return (
                <li key={account.key}>
                  <button
                    type="button"
                    onClick={() => setOpenKey(account.key)}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-shell-2/60 sm:gap-3 sm:px-4"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{account.name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-muted tabular-nums">
                        {account.sales.length} {account.sales.length === 1 ? 'sale' : 'sales'}
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
                            age >= OLD_UTANG_DAYS ? 'bg-amber-tint text-amber-ink' : 'bg-shell-2 text-muted'
                          }`}
                        >
                          {ageText(age)}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 text-[14px] font-semibold tabular-nums sm:text-[15px]">{money(account.owed)}</span>
                    <ChevronRight size={16} className="shrink-0 text-faint" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <p className="mt-2 px-1 text-[11.5px] leading-snug text-muted">
        Utang goes into the automatic backup, like the rest of the shop.
      </p>

      <PaySheet account={active} open={active !== null} onClose={() => setOpenKey(null)} notify={notify} />
    </div>
  )
}

/**
 * One person: what they took, what they paid, and the box to record a payment.
 * The amount starts at the whole balance, so a full payment is one tap; typing
 * over the selected number records a part payment.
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
  const { state, actions, money } = useStore()
  const [typed, setTyped] = useState<string | null>(null)
  /** The payment the cashier tapped Remove on once; a second tap takes it off. */
  const [removeId, setRemoveId] = useState<string | null>(null)

  if (!account) return null

  const amount = typed ?? String(account.owed)
  const value = parseMoney(amount)
  const valid = Number.isFinite(value) && value > 0
  const over = valid && round2(value) > account.owed
  const after = valid && !over ? round2(account.owed - round2(value)) : account.owed

  const close = () => {
    setTyped(null)
    setRemoveId(null)
    onClose()
  }

  const remove = (payment: { id: string; amount: number }) => {
    actions.removePayment(payment.id)
    setRemoveId(null)
    notify(`Payment of ${money(payment.amount)} removed from the list.`)
  }

  const shareReminder = async () => {
    const text = `Hi ${account.name}, this is a reminder from ${state.settings.storeName}.\nYou still owe ${money(account.owed)} for utang. Thank you.`
    const ok = await copyText(text)
    if (ok) notify('Utang reminder copied')
    else notify('Could not copy the utang reminder', undefined, 'error')
  }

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
    close()
  }

  return (
    <Modal open={open} onClose={close} label={`Utang for ${account.name}`} width={460}>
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
          <IconButton label="Close" onClick={close}>
            <X size={17} />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          <div className="rounded-[14px] bg-rail px-4 py-3 text-white">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/60">Still owed</p>
            <p className={`mt-0.5 leading-tight font-semibold break-all tabular-nums text-lime ${figureFit(money(account.owed), 'total')}`}>
              {money(account.owed)}
            </p>
            <p className="text-[11px] text-white/60 tabular-nums">
              {money(account.charged)} taken · {money(account.paid)} paid
            </p>
            {account.oldestAt !== null && (
              <p className="mt-1 text-[11px] text-white/70 tabular-nums">
                Oldest unpaid: {dateLabel(account.oldestAt)} · {ageText(utangAge(account))}
              </p>
            )}
          </div>

          <Button variant="secondary" className="w-full" onClick={shareReminder}>
            <Share2 size={15} /> Share reminder
          </Button>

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
              onChange={(event) => setTyped(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              placeholder={money(account.owed)}
              inputMode="decimal"
              autoComplete="off"
              invalid={over}
              className="text-[18px] font-semibold tabular-nums"
            />
          </Field>

          <div className="flex items-baseline justify-between gap-3 rounded-[12px] bg-shell-2 px-3 py-2.5 text-ink-2">
            <span className="text-[12.5px] font-medium">Left to pay</span>
            <span className="shrink-0 text-[19px] leading-none font-semibold tabular-nums sm:text-[21px]">{money(after)}</span>
          </div>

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
                {account.payments.map((payment) => {
                  const asking = removeId === payment.id
                  return (
                    <li key={payment.id} className="flex items-center gap-1.5 px-3 py-2 text-[12.5px]">
                      <span className="min-w-0 flex-1 truncate text-muted">{dateLabel(payment.at)}</span>
                      <span className="shrink-0 font-medium tabular-nums text-accent">{money(payment.amount)}</span>
                      <button
                        type="button"
                        onClick={() => (asking ? remove(payment) : setRemoveId(payment.id))}
                        aria-label={`Remove the ${money(payment.amount)} payment of ${dateLabel(payment.at)}`}
                        className={`shrink-0 rounded-[7px] px-1.5 py-1 text-[11.5px] font-semibold transition-colors ${
                          asking ? 'bg-danger-tint text-danger' : 'text-muted hover:bg-shell-2 hover:text-ink'
                        }`}
                      >
                        {asking ? 'Tap again' : 'Remove'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button variant="ghost" size="sm" className="mr-auto" onClick={close}>
            Close
          </Button>
          <Button type="submit" variant="primary" disabled={!valid || over}>
            Record payment
          </Button>
        </footer>
      </form>
    </Modal>
  )
}
