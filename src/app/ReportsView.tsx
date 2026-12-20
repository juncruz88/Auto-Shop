import { Banknote, Check, ChevronLeft, ChevronRight, ClipboardCheck, Clock, Download, FileSpreadsheet, ReceiptText, RotateCcw, Share2, TrendingUp, TriangleAlert, Wallet } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { BarChart } from '../components/BarChart'
import { Button } from '../components/Button'
import { Field, TextInput } from '../components/Field'
import { IconButton } from '../components/IconButton'
import { SegmentedControl } from '../components/SegmentedControl'
import { copyText } from '../lib/clipboard'
import { parseMoney } from '../lib/csv'
import {
  cashExpected,
  currentBucketIndex,
  dayLabel,
  EXPENSE_KINDS,
  expenseKindLabel,
  isCurrentPeriod,
  buckets,
  figureFit,
  figureWide,
  moneyOutByKind,
  percentChange,
  periodFor,
  previousPeriod,
  round2,
  saleLineText,
  shiftPeriod,
  summarize,
  timeLabel,
  type Mode,
  type Period,
} from '../lib/format'
import { isNativeApp, listQuietNames, saveTextFile } from '../lib/save-file'
import { useStore } from '../lib/store'
import { missingCosts, monthsOffPhone, taxCsv, taxYear, type TaxQuarter } from '../lib/tax'
import type { Notify } from '../lib/toast'
import type { Expense, ExpenseKind, Sale } from '../lib/types'
import { PageHeading } from './SellView'

const MODES = [
  { id: 'day' as const, label: 'Daily' },
  { id: 'month' as const, label: 'Monthly' },
  { id: 'year' as const, label: 'Yearly' },
]

const CHART_TITLE: Record<Mode, string> = {
  day: 'Revenue by hour',
  month: 'Revenue by day',
  year: 'Revenue by month',
}

const COMPARED_WITH: Record<Mode, string> = {
  day: 'previous day',
  month: 'previous month',
  year: 'previous year',
}

export function ReportsView({ notify }: { notify: Notify }) {
  const { state, actions, money } = useStore()
  const [mode, setMode] = useState<Mode>('day')
  const [anchor, setAnchor] = useState<Date>(() => new Date())
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null)

  const period = useMemo(() => periodFor(mode, anchor), [mode, anchor])
  const summary = useMemo(() => summarize(state.sales, period), [state.sales, period])
  const previous = useMemo(() => summarize(state.sales, previousPeriod(period)), [state.sales, period])
  const delta = percentChange(summary.revenue, previous.revenue)
  const atNow = isCurrentPeriod(period)
  const highlight = currentBucketIndex(period)
  const bins = useMemo(() => buckets(period), [period])
  const maxTop = summary.top[0]?.revenue ?? 0
  const margin = summary.revenue > 0 ? Math.round((summary.profit / summary.revenue) * 100) : 0

  /** Copies the period report as plain text for a partner or a helper. */
  const shareReport = async () => {
    const top = summary.top.slice(0, 5)
    const lines = [
      `Sales report — ${state.settings.storeName}`,
      period.label,
      '',
      `Revenue: ${money(summary.revenue)}`,
      `Sales: ${summary.count}`,
      `Items sold: ${summary.units}`,
      ...(summary.cost > 0 ? [`Profit: ${money(summary.profit)} (${margin}% margin)`] : []),
      `Average sale: ${money(summary.avg)}`,
      `Compared with ${COMPARED_WITH[mode]}: ${money(previous.revenue)}`,
    ]
    if (top.length) {
      lines.push(
        '',
        'Best sellers:',
        ...top.map((entry, index) => `${index + 1}. ${entry.name}: ${money(entry.revenue)} (${entry.qty} sold)`),
      )
    }
    const ok = await copyText(lines.join('\n'))
    if (ok) notify('Report copied')
    else notify('Could not copy the report', undefined, 'error')
  }

  /** Restoring a sale puts its units back on the shelf, so it takes two taps. */
  const restore = (sale: Sale) => {
    if (confirmRestore !== sale.id) {
      setConfirmRestore(sale.id)
      window.setTimeout(() => setConfirmRestore((id) => (id === sale.id ? null : id)), 4000)
      return
    }
    setConfirmRestore(null)
    actions.undoSale(sale.id)
    const units = sale.lines.reduce((sum, line) => sum + line.qty, 0)
    notify(`Sale restored — ${units} ${units === 1 ? 'item' : 'items'} back in stock`)
  }

  return (
    <div className="rise">
      <PageHeading
        title="Reports"
        subtitle="Every sale on this device, by day, month and year."
        action={
          <Button variant="secondary" onClick={shareReport}>
            <Share2 size={15} /> Share report
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          label="Report period"
          value={mode}
          options={MODES}
          onChange={(next) => {
            setMode(next)
            setAnchor(new Date())
          }}
        />
        <div className="flex items-center gap-1">
          <IconButton label="Previous period" onClick={() => setAnchor((d) => shiftPeriod(mode, d, -1))}>
            <ChevronLeft size={18} />
          </IconButton>
          <span className="min-w-0 flex-1 text-center text-[13.5px] font-semibold sm:flex-none sm:min-w-[190px]">{period.label}</span>
          <IconButton label="Next period" disabled={atNow} onClick={() => setAnchor((d) => shiftPeriod(mode, d, 1))}>
            <ChevronRight size={18} />
          </IconButton>
          <Button size="sm" variant="secondary" className="ml-1" onClick={() => setAnchor(new Date())} disabled={atNow}>
            {mode === 'day' ? 'Today' : mode === 'month' ? 'This month' : 'This year'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <Kpi label="Revenue" value={money(summary.revenue)} delta={delta} compared={COMPARED_WITH[mode]} strong />
        <Kpi label="Sales" value={String(summary.count)} hint={`avg ${money(summary.avg)}`} />
        <Kpi
          label="Items sold"
          value={String(summary.units)}
          hint={`${summary.count ? Math.round((summary.units / summary.count) * 10) / 10 : 0} per sale`}
        />
        <Kpi
          label="Profit"
          value={summary.cost > 0 ? money(summary.profit) : '—'}
          hint={summary.cost > 0 ? `${margin}% margin` : 'add cost prices'}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0 space-y-4">
          <section className="card p-4">
            <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2 className="text-[13px] font-semibold text-ink-2">{CHART_TITLE[mode]}</h2>
              <span className="whitespace-nowrap text-[11.5px] text-muted">
                peak {money(Math.max(0, ...summary.series))}
              </span>
            </header>
            <BarChart
              values={summary.series}
              labels={bins.map((bin) => bin.label)}
              format={money}
              highlight={highlight}
            />
            {summary.count === 0 && (
              <p className="mt-3 rounded-[10px] bg-shell px-3 py-2 text-[12px] text-muted">
                No sales recorded for {mode === 'day' ? 'this day' : mode === 'month' ? 'this month' : 'this year'} yet.
              </p>
            )}
          </section>

          {mode === 'day' && <CashCount period={period} salesCount={summary.count} notify={notify} />}

          {mode === 'day' && <MoneyOut period={period} notify={notify} />}

          {mode === 'day' && <SavedCloses />}

          {mode === 'day' && (
            <section className="card overflow-hidden">
              <header className="flex items-center justify-between border-b border-line px-4 py-3">
                <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
                  <ReceiptText size={15} /> Sales on this day
                </h2>
                <span className="text-[11.5px] text-muted tabular-nums">{summary.count} total</span>
              </header>
              {summary.sales.length === 0 ? (
                <p className="px-4 py-8 text-center text-[12.5px] text-muted">Nothing rang up on {period.short}.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {summary.sales.slice(0, 12).map((sale) => (
                    <li key={sale.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                      <span className="inline-flex w-[64px] shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] text-muted tabular-nums">
                        <Clock size={11} /> {timeLabel(sale.at)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-2">
                        {sale.lines.map(saleLineText).join(', ')}
                      </span>
                      <span className="ml-auto flex shrink-0 items-center gap-3">
                        <span className="text-[13px] font-semibold tabular-nums">{money(sale.total)}</span>
                        <button
                          type="button"
                          onClick={() => restore(sale)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-[8px] px-2 py-1 text-[11.5px] font-medium transition-colors ${
                            confirmRestore === sale.id
                              ? 'bg-danger-tint text-danger'
                              : 'text-muted hover:bg-shell-2 hover:text-ink-2'
                          }`}
                        >
                          <RotateCcw size={12} />
                          {confirmRestore === sale.id ? 'Restore?' : 'Restore'}
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {summary.sales.length > 12 && (
                <p className="border-t border-line px-4 py-2 text-[11.5px] text-muted">
                  Showing 12 of {summary.sales.length} sales.
                </p>
              )}
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <section className="card overflow-hidden">
            <header className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
                <TrendingUp size={15} /> Best sellers
              </h2>
              <span className="text-[11.5px] text-muted">by revenue</span>
            </header>
            {summary.top.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12.5px] text-muted">No items sold in this period.</p>
            ) : (
              <ol className="divide-y divide-line">
                {summary.top.map((entry, index) => (
                  <li key={entry.name} className="relative px-4 py-2.5">
                    <span
                      className="absolute inset-y-1 left-0 rounded-r-[4px] bg-accent-tint"
                      style={{ width: `${maxTop > 0 ? Math.max(6, (entry.revenue / maxTop) * 100) : 0}%` }}
                    />
                    <div className="relative flex items-baseline gap-2">
                      <span className="w-4 shrink-0 text-[11px] text-faint tabular-nums">{index + 1}</span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{entry.name}</span>
                      <span className="shrink-0 text-[12.5px] font-semibold tabular-nums">{money(entry.revenue)}</span>
                    </div>
                    <p className="relative mt-0.5 pl-6 text-[11px] text-muted tabular-nums">{entry.qty} sold</p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="card p-4">
            <h2 className="text-[13px] font-semibold text-ink-2">Period totals</h2>
            <dl className="mt-2 space-y-1.5 text-[12.5px]">
              <Row label="Revenue" value={money(summary.revenue)} />
              <Row label="Cost of goods" value={summary.cost > 0 ? money(summary.cost) : '—'} />
              <Row label="Profit" value={summary.cost > 0 ? money(summary.profit) : '—'} />
              <Row label="Average sale" value={money(summary.avg)} />
              <Row label={COMPARED_WITH[mode]} value={money(previous.revenue)} />
            </dl>
            <p className="mt-3 border-t border-line pt-2.5 text-[11px] leading-snug text-muted">
              Figures cover {period.mode === 'day' ? 'this day' : period.mode === 'month' ? 'this month' : 'this year'} only, from
              sales saved on this device.
            </p>
          </section>
        </div>
      </div>

      <TaxSummary key={period.start} year={new Date(period.start).getFullYear()} notify={notify} />
    </div>
  )
}

function Kpi({
  label,
  value,
  hint,
  delta,
  compared,
  strong,
}: {
  label: string
  value: string
  hint?: string
  delta?: number | null
  compared?: string
  strong?: boolean
}) {
  /** A long figure takes the whole row and steps down, so no digit is lost. */
  const size = figureFit(value)
  const wide = figureWide(value)

  return (
    <div className={`card px-3 py-3 sm:px-4 ${wide ? 'col-span-2 sm:col-span-1' : ''} ${strong ? 'bg-rail text-white outline-rail' : ''}`}>
      <p className={`text-[10.5px] font-semibold uppercase tracking-[0.08em] ${strong ? 'text-white/62' : 'text-muted'}`}>{label}</p>
      <p className={`mt-1 leading-tight font-semibold break-all tabular-nums ${size} ${strong ? 'text-lime' : ''}`}>
        {value}
      </p>
      {typeof delta === 'number' && compared ? (
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px]">
          <span
            className={`inline-flex items-center rounded-full px-1.5 py-0.5 font-semibold tabular-nums ${
              delta >= 0 ? 'bg-lime/15 text-lime' : 'bg-danger/20 text-[#ffb3ad]'
            }`}
          >
            {delta >= 0 ? '↑' : '↓'} {Math.abs(delta)}%
          </span>
          <span className={strong ? 'text-white/60' : 'text-muted'}>vs {compared}</span>
        </p>
      ) : (
        <p className={`mt-0.5 text-[11px] leading-tight break-words ${strong ? 'text-white/60' : 'text-muted'}`}>{hint ?? 'no earlier data'}</p>
      )}
    </div>
  )
}

/** Words and tone for the gap line. The class names stay literal so the stylesheet keeps them. */
const GAP_KIND = {
  none: { label: 'Money counted', tone: 'bg-shell-2 text-ink-2' },
  even: { label: 'No gap', tone: 'bg-accent-tint text-accent' },
  over: { label: 'Over by', tone: 'bg-amber-tint text-amber-ink' },
  short: { label: 'Short by', tone: 'bg-danger-tint text-danger' },
} as const

/** Which gap tone a counted amount gets. A gap of zero is even. */
const gapKind = (gap: number) => (gap === 0 ? 'even' : gap > 0 ? 'over' : 'short')

/** Day close: what the drawer should hold, the money the cashier counts, and the gap. */
function CashCount({ period, salesCount, notify }: { period: Period; salesCount: number; notify: Notify }) {
  const { state, actions, money } = useStore()
  const saved = (state.closes ?? []).find((close) => close.day === period.key)
  // The typed count belongs to one day. Another day starts from that day's saved close.
  const [draft, setDraft] = useState({ day: period.key, text: saved ? String(saved.counted) : '' })
  const counted = draft.day === period.key ? draft.text : saved ? String(saved.counted) : ''
  const cash = useMemo(
    () => cashExpected(state.sales, state.payments ?? [], state.expenses ?? [], period, state.settings.startingCash),
    [state.sales, state.payments, state.expenses, period, state.settings.startingCash],
  )

  const typed = parseMoney(counted)
  const countedValue = Number.isFinite(typed) ? round2(Math.max(0, typed)) : null
  const gap = countedValue === null ? null : round2(countedValue - cash.expected)
  const kind = gap === null ? 'none' : gapKind(gap)
  const expectedText = money(cash.expected)
  const gapText = gap === null ? '—' : money(Math.abs(gap))
  const unsaved = countedValue !== null && (!saved || saved.counted !== countedValue || saved.expected !== cash.expected)

  const saveClose = () => {
    if (countedValue === null) return
    actions.saveDayClose(period.key, countedValue, cash.expected)
    notify('Day close saved')
  }

  const shareClose = async () => {
    if (countedValue === null) return
    const text = [
      `Day close — ${period.short}`,
      ...(cash.starting > 0 ? [`Starting cash: ${money(cash.starting)}`] : []),
      ...(cash.out > 0 ? [`Money out: ${money(cash.out)}`] : []),
      `Cash expected: ${expectedText}`,
      `Cash counted: ${money(countedValue)}`,
      kind === 'even' ? 'No gap' : `${GAP_KIND[kind].label}: ${gapText}`,
      `Sales: ${salesCount}`,
    ].join('\n')
    const ok = await copyText(text)
    if (ok) notify('Day close copied')
    else notify('Could not copy the day close', undefined, 'error')
  }

  return (
    <section className="card p-4">
      <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
        <Wallet size={15} /> Cash count
      </h2>

      <dl className="mt-2 space-y-1.5 text-[12.5px]">
        {cash.starting > 0 && <Row label="Starting cash" value={money(cash.starting)} />}
        <Row label="Cash sales" value={money(cash.sales)} />
        {cash.payments > 0 && <Row label="Paid on utang" value={money(cash.payments)} />}
        {cash.out > 0 && <Row label="Money out" value={`−${money(cash.out)}`} />}
      </dl>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line pt-2">
        <span className="text-[12.5px] font-semibold text-ink-2">Cash expected</span>
        {/* A long figure steps down instead of running past the card edge. */}
        <span className={`min-w-0 font-semibold break-all tabular-nums ${figureFit(expectedText, 'kpi')}`}>{expectedText}</span>
      </div>

      <Field label="Cash counted" htmlFor="cash-counted" className="mt-3">
        <TextInput
          id="cash-counted"
          value={counted}
          onChange={(event) => setDraft({ day: period.key, text: event.target.value })}
          inputMode="decimal"
          autoComplete="off"
          className="text-[18px] font-semibold tabular-nums"
        />
      </Field>

      <div className={`mt-3 rounded-[12px] px-3 py-2.5 ${GAP_KIND[kind].tone}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-[12.5px] font-medium">{GAP_KIND[kind].label}</span>
          <span className={`min-w-0 font-semibold break-all tabular-nums ${figureFit(gapText, 'kpi')}`}>{gapText}</span>
        </div>
      </div>

      {cash.utang > 0 && (
        <p className="mt-2 text-[11px] leading-snug text-muted">Utang of {money(cash.utang)} on this day took no cash.</p>
      )}
      {saved && <p className="mt-2 text-[11px] leading-snug text-muted">Close saved at {timeLabel(saved.at)}.</p>}

      <Button variant="primary" className="mt-3 w-full" disabled={!unsaved} onClick={saveClose}>
        <Check size={15} /> Save the close
      </Button>
      <Button variant="secondary" className="mt-2 w-full" disabled={countedValue === null} onClick={shareClose}>
        <Share2 size={15} /> Share the close
      </Button>
    </section>
  )
}

/** Cash taken out of the drawer for one day, e.g. to buy stock. It lowers the cash expected at close. */
function MoneyOut({ period, notify }: { period: Period; notify: Notify }) {
  const { state, actions, money } = useStore()
  // The typed form belongs to one day. Another day starts with a blank form and Stock picked.
  const [draft, setDraft] = useState({ day: period.key, amount: '', kind: 'stock' as ExpenseKind, note: '' })
  const form = draft.day === period.key ? draft : { day: period.key, amount: '', kind: 'stock' as ExpenseKind, note: '' }
  const { amount, kind, note } = form
  /** The entry the cashier tapped Remove on once; a second tap takes it off. */
  const [removeId, setRemoveId] = useState<string | null>(null)

  const dayOut = useMemo(
    () =>
      (state.expenses ?? [])
        .filter((expense) => expense.at >= period.start && expense.at < period.end)
        .sort((a, b) => b.at - a.at),
    [state.expenses, period],
  )
  const byKind = moneyOutByKind(dayOut)
  const dayTotal = round2(byKind.reduce((sum, entry) => sum + entry.total, 0))
  const onToday = isCurrentPeriod(period)
  const example = EXPENSE_KINDS.find((entry) => entry.id === kind)?.example ?? ''
  const typed = parseMoney(amount)
  const value = Number.isFinite(typed) ? round2(typed) : 0
  const valid = value > 0

  /** The viewed day with the current clock time, so an entry lands on the day on screen. */
  const viewedStamp = () => {
    const day = new Date(period.start)
    const now = new Date()
    day.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds())
    return day.getTime()
  }

  const submit = () => {
    if (!valid) return
    actions.recordExpense(value, kind, note, viewedStamp())
    setDraft({ ...form, amount: '', note: '' })
    notify(onToday ? `Money out recorded · ${money(value)}` : `Money out recorded on ${period.short} · ${money(value)}`)
  }

  const remove = (expense: Expense) => {
    actions.removeExpense(expense.id)
    setRemoveId(null)
    notify(`Money out of ${money(expense.amount)} removed`)
  }

  return (
    <section className="card p-4">
      <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
        <Banknote size={15} /> Money out
      </h2>
      <p className="mt-1 text-[11px] leading-snug text-muted">
        Cash taken from the drawer, e.g. to buy stock. It lowers the cash expected at close and goes on the day shown above.
      </p>

      <Field label="Kind" className="mt-3">
        <div role="radiogroup" aria-label="Kind of money out" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {EXPENSE_KINDS.map((entry) => {
            const active = entry.id === kind
            return (
              <button
                key={entry.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setDraft({ ...form, kind: entry.id })}
                className={`h-9 rounded-full px-2 text-[12.5px] font-medium ring-1 ring-inset transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                  active ? 'bg-accent-tint text-accent ring-accent/40' : 'bg-shell text-muted ring-line hover:bg-shell-2 hover:text-ink'
                }`}
              >
                {entry.label}
              </button>
            )
          })}
        </div>
      </Field>

      <form
        className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Field label="Amount" htmlFor="money-out-amount" className="sm:w-[130px]">
          <TextInput
            id="money-out-amount"
            value={amount}
            onChange={(event) => setDraft({ ...form, amount: event.target.value })}
            placeholder="0"
            inputMode="decimal"
            autoComplete="off"
            className="tabular-nums"
          />
        </Field>
        <Field label="What for" htmlFor="money-out-note" className="min-w-0 flex-1">
          <TextInput
            id="money-out-note"
            value={note}
            onChange={(event) => setDraft({ ...form, note: event.target.value })}
            placeholder={example}
            maxLength={80}
            autoComplete="off"
          />
        </Field>
        <Button type="submit" variant="primary" disabled={!valid} className="sm:h-11">
          Add money out
        </Button>
      </form>

      {byKind.length > 0 && (
        <dl className="mt-3 space-y-1 rounded-[10px] bg-shell px-3 py-2 text-[12.5px]">
          {byKind.map((entry) => (
            <div key={entry.kind} className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-muted">{expenseKindLabel(entry.kind)}</dt>
              <dd className="min-w-0 text-right font-semibold break-all tabular-nums">−{money(entry.total)}</dd>
            </div>
          ))}
          {byKind.length > 1 && (
            <div className="flex items-baseline justify-between gap-3 border-t border-line pt-1">
              <dt className="shrink-0 font-medium text-ink-2">Total</dt>
              <dd className="min-w-0 text-right font-semibold break-all tabular-nums">−{money(dayTotal)}</dd>
            </div>
          )}
        </dl>
      )}

      {dayOut.length > 0 && (
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[10px] ring-1 ring-line">
          {dayOut.map((expense) => {
            const asking = removeId === expense.id
            return (
              <li key={expense.id} className="flex items-center gap-2 px-3 py-2 text-[12.5px]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ink-2">
                    <span className="font-semibold">{expenseKindLabel(expense.kind)}</span>
                    {expense.note ? <span className="text-muted"> · {expense.note}</span> : null}
                  </span>
                  <span className="block text-[11px] text-muted tabular-nums">{timeLabel(expense.at)}</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">−{money(expense.amount)}</span>
                <button
                  type="button"
                  onClick={() => (asking ? remove(expense) : setRemoveId(expense.id))}
                  aria-label={`Remove the ${money(expense.amount)} money out`}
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
      )}
    </section>
  )
}

/** Saved day closes, newest day first, so a past count can be checked later. */
function SavedCloses() {
  const { state, money } = useStore()
  const closes = state.closes ?? []
  if (!closes.length) return null
  return (
    <section className="card overflow-hidden">
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
          <ClipboardCheck size={15} /> Saved closes
        </h2>
        <span className="text-[11.5px] text-muted tabular-nums">{closes.length} total</span>
      </header>
      <ul className="divide-y divide-line">
        {closes.slice(0, 12).map((close) => {
          const gap = round2(close.counted - close.expected)
          const kind = gapKind(gap)
          return (
            <li key={close.day} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5">
              <span className="min-w-0">
                <span className="block text-[12.5px] font-medium text-ink-2">{dayLabel(close.day)}</span>
                <span className="block break-words text-[11px] text-muted tabular-nums">Counted {money(close.counted)}</span>
              </span>
              <span
                className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold tabular-nums ${GAP_KIND[kind].tone}`}
              >
                {kind === 'even' ? 'No gap' : `${GAP_KIND[kind].label} ${money(Math.abs(gap))}`}
              </span>
            </li>
          )
        })}
      </ul>
      {closes.length > 12 && (
        <p className="border-t border-line px-4 py-2 text-[11.5px] text-muted">Showing 12 of {closes.length} closes.</p>
      )}
    </section>
  )
}

/** A month kept as a file is named `tally-sales-2026-10.json`; the name holds the month key. */
const SALES_FILE = /^tally-sales-(\d{4}-(?:0[1-9]|1[0-2]))\.json$/

/** Short month name for a month key, e.g. "2026-10" → "Oct". */
function shortMonth(key: string) {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: 'short' })
}

/** Year quarters for BIR filing, from the sales saved on this device. */
function TaxSummary({ year, notify }: { year: number; notify: Notify }) {
  const { state, actions, money } = useStore()
  const [saving, setSaving] = useState(false)
  const [fileMonths, setFileMonths] = useState<string[]>([])
  const [fixing, setFixing] = useState(false)
  const [prices, setPrices] = useState<Record<string, string>>({})
  const tax = useMemo(() => taxYear(year, state.sales, state.expenses ?? []), [year, state.sales, state.expenses])
  const missing = useMemo(
    () => monthsOffPhone(year, state.sales, state.archivedMonths ?? [], fileMonths),
    [year, state.sales, state.archivedMonths, fileMonths],
  )
  const noCost = useMemo(() => missingCosts(year, state.sales, state.items), [year, state.sales, state.items])
  const noCostList = noCost.slice(0, 3).map((entry) => entry.name).join(', ') + (noCost.length > 3 ? ` and ${noCost.length - 3} more` : '')
  const typedPrices = noCost.flatMap((entry) => {
    const typed = parseMoney(prices[entry.name] ?? '')
    const cost = Number.isFinite(typed) ? round2(Math.max(0, typed)) : 0
    return cost > 0 ? [{ name: entry.name, cost }] : []
  })

  const openFix = () => {
    setPrices(Object.fromEntries(noCost.map((entry) => [entry.name, entry.cost > 0 ? String(entry.cost) : ''])))
    setFixing(true)
  }

  const closeFix = () => {
    setFixing(false)
    setPrices({})
  }

  const saveCosts = () => {
    if (!typedPrices.length) return
    const result = actions.fixCostPrices(year, typedPrices)
    closeFix()
    if (!result.lines) return
    notify(`Cost prices saved — ${result.lines} sold ${result.lines === 1 ? 'item' : 'items'} now count in cost and profit`, {
      label: 'Undo',
      run: () => {
        result.undo()
        notify('Cost prices undone — sales and Inventory are back as they were.')
      },
    })
  }

  // In the Android app, a month kept as a file may still sit in the phone's folder.
  useEffect(() => {
    if (!isNativeApp()) return
    let live = true
    void listQuietNames().then((names) => {
      if (live) setFileMonths(names.flatMap((name) => SALES_FILE.exec(name)?.[1] ?? []))
    })
    return () => {
      live = false
    }
  }, [])

  const exportCsv = async () => {
    const name = `tally-tax-${year}.csv`
    setSaving(true)
    const saved = await saveTextFile(
      name,
      taxCsv(tax, state.settings.currency, {
        name: state.settings.storeName,
        owner: state.settings.owner,
        tin: state.settings.tin,
        address: state.settings.address,
      }),
      'text/csv',
    )
    setSaving(false)
    if (!saved.ok) {
      notify(`Not saved. ${saved.error}`, undefined, 'error')
      return
    }
    notify(`Tax summary saved${saved.where ? ` in the ${saved.where}` : ''} — ${name}`)
  }

  return (
    <section className="card mt-4 overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
            <FileSpreadsheet size={15} /> Tax summary — {year}
          </h2>
          <p className="mt-0.5 text-[11px] leading-snug text-muted">For BIR filing. From the sales saved on this device.</p>
        </div>
        <Button size="sm" variant="secondary" disabled={saving} onClick={exportCsv}>
          <Download size={14} /> {saving ? 'Saving…' : 'Export CSV'}
        </Button>
      </header>

      {missing.length > 0 && (
        <TaxWarning
          title={`Not in these figures: ${missing.map(shortMonth).join(', ')} ${year}`}
          text={
            missing.length === 1
              ? 'This month is kept as a file and is not on this phone. Load it in Settings, under Sales by month, to count it.'
              : 'These months are kept as files and are not on this phone. Load them in Settings, under Sales by month, to count them.'
          }
        />
      )}

      {noCost.length > 0 && (
        <TaxWarning
          title={`Cost may be too low: ${noCost.length} sold ${noCost.length === 1 ? 'item had' : 'items had'} no cost price`}
          text={`${noCostList} ${noCost.length === 1 ? 'was' : 'were'} sold with no cost price, so cost of goods and gross profit leave ${noCost.length === 1 ? 'it' : 'them'} out. Tap Fix cost prices to add the missing cost to those sales and to Inventory.`}
        >
          {!fixing && (
            <Button size="sm" variant="secondary" className="mt-2" onClick={openFix}>
              Fix cost prices
            </Button>
          )}
        </TaxWarning>
      )}

      {fixing && noCost.length > 0 && (
        <form
          className="border-b border-line bg-paper px-4 py-3"
          onSubmit={(event) => {
            event.preventDefault()
            saveCosts()
          }}
        >
          <p className="text-[11.5px] leading-snug text-muted">
            Type the cost price for one piece. Save fills it into the {year} sales that had none and into Inventory. Changing Inventory
            alone only counts on the next sale.
          </p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {noCost.map((entry, index) => (
              <li key={entry.name} className="min-w-0">
                <label htmlFor={`fix-cost-${index}`} className="block truncate text-[12px] font-semibold text-ink-2">
                  {entry.name}
                </label>
                <TextInput
                  id={`fix-cost-${index}`}
                  value={prices[entry.name] ?? ''}
                  onChange={(event) => setPrices((prev) => ({ ...prev, [entry.name]: event.target.value }))}
                  placeholder="Cost per piece"
                  inputMode="decimal"
                  autoComplete="off"
                  className="mt-1 tabular-nums"
                />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="sm" disabled={!typedPrices.length}>
              <Check size={14} /> Save cost prices
            </Button>
            <Button size="sm" variant="ghost" onClick={closeFix}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      <div className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-4">
        {tax.quarters.map((q) => (
          <div key={q.label} className="min-w-0 bg-paper px-4 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-[12px] font-semibold text-ink-2">
                {q.label} · {q.months}
              </h3>
              <span className="shrink-0 text-[11px] text-muted tabular-nums">
                {q.count} {q.count === 1 ? 'sale' : 'sales'}
              </span>
            </div>
            <TaxFigures figures={q} money={money} />
          </div>
        ))}
      </div>

      <div className="border-t border-line px-4 py-3">
        <h3 className="text-[12px] font-semibold text-ink-2">Whole year</h3>
        <TaxFigures figures={tax} money={money} />
        <p className="mt-2.5 border-t border-line pt-2 text-[11px] leading-snug text-muted">
          Gross sales count utang sales when they are recorded. Money out is cash paid from the drawer, e.g. for stock. Ask your
          accountant which BIR forms you file and which figures go on them.
        </p>
      </div>
    </section>
  )
}

/** An amber note at the top of the tax card, e.g. for months or cost prices missing from the figures. */
function TaxWarning({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-2 border-b border-line bg-amber-tint px-4 py-3 text-amber-ink">
      <TriangleAlert size={14} className="mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="text-[12px] font-semibold break-words">{title}</p>
        <p className="mt-1 text-[11.5px] leading-snug">{text}</p>
        {children}
      </div>
    </div>
  )
}

/** The four tax rows for one quarter or the whole year. Cost and profit hide until a cost is known. */
function TaxFigures({
  figures,
  money,
}: {
  figures: Pick<TaxQuarter, 'sales' | 'cost' | 'profit' | 'out'>
  money: (value: number) => string
}) {
  return (
    <dl className="mt-1.5 space-y-1 text-[12.5px]">
      <TaxRow label="Gross sales" value={money(figures.sales)} />
      <TaxRow label="Cost of goods" value={figures.cost > 0 ? money(figures.cost) : '—'} />
      <TaxRow label="Gross profit" value={figures.cost > 0 ? money(figures.profit) : '—'} />
      <TaxRow label="Money out" value={money(figures.out)} />
    </dl>
  )
}

function TaxRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right font-semibold break-all tabular-nums">{value}</dd>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  )
}
