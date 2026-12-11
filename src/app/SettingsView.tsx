import { Check, Database, Download, RotateCcw, Store, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'

import { Button } from '../components/Button'
import { Field, TextInput } from '../components/Field'
import { downloadFile } from '../lib/download'
import { CURRENCIES, dateLabel, MAX_ITEMS } from '../lib/format'
import { readBackup, useStore, writeBackup, type Backup } from '../lib/store'
import type { Notify } from '../lib/toast'
import { PageHeading } from './SellView'

export function SettingsView({ notify }: { notify: Notify }) {
  const { state, actions, money } = useStore()
  const [name, setName] = useState(state.settings.storeName)
  const [confirmReset, setConfirmReset] = useState(false)
  const [pending, setPending] = useState<Backup | null>(null)
  const restoreInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setName(state.settings.storeName)
  }, [state.settings.storeName])

  const dirty = name.trim() !== state.settings.storeName && name.trim().length > 0
  const demoItems = state.items.filter((item) => item.demo).length
  const demoSales = state.sales.filter((sale) => sale.demo).length
  const oldest = state.sales.length ? state.sales[state.sales.length - 1].at : null

  const saveName = () => {
    if (!name.trim()) return
    actions.setSettings({ storeName: name })
    notify(`Store name saved as “${name.trim()}”`)
  }

  const downloadBackup = () => {
    const stamp = new Date().toISOString().slice(0, 10)
    downloadFile(`tally-backup-${stamp}.json`, writeBackup(state), 'application/json')
    notify(`Backup saved — ${state.items.length.toLocaleString()} items and ${state.sales.length.toLocaleString()} sales`)
  }

  const pickBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const result = readBackup(await file.text())
      if (!result.ok) {
        notify(result.error, undefined, 'error')
        return
      }
      setPending(result.value)
    } catch {
      notify('That file could not be read. Pick the .json backup again.', undefined, 'error')
    }
  }

  const applyBackup = () => {
    if (!pending) return
    actions.replaceAll(pending.state)
    notify(
      `Backup restored — ${pending.state.items.length.toLocaleString()} items and ${pending.state.sales.length.toLocaleString()} sales`,
    )
    setPending(null)
  }

  return (
    <div className="rise mx-auto max-w-[720px]">
      <PageHeading title="Settings" subtitle="Your shop's details and the data on this device." />

      <div className="space-y-4">
        <section className="card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold">
            <Store size={16} /> Store
          </h2>
          <p className="mt-1 text-[12.5px] text-muted">The name shows in the sidebar, in the phone header and on your reports.</p>
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault()
              saveName()
            }}
          >
            <Field label="Store name" htmlFor="store-name" className="flex-1">
              <TextInput
                id="store-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Corner Market"
                autoComplete="organization"
                maxLength={60}
              />
            </Field>
            <Button type="submit" variant="primary" className="h-11" disabled={!dirty}>
              {dirty ? <Check size={16} /> : null}
              {dirty ? 'Save name' : 'Saved'}
            </Button>
          </form>
        </section>

        <section className="card p-4 sm:p-5">
          <h2 className="text-[14px] font-semibold">Money &amp; stock</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Currency" htmlFor="currency" hint={money(1234.5)}>
              <select
                id="currency"
                value={state.settings.currency}
                onChange={(event) => actions.setSettings({ currency: event.target.value })}
                className="h-11 w-full rounded-[var(--radius-field)] border border-line-strong bg-[#fbfaf7] px-3 text-[15px] outline-none focus:border-accent/60 focus:bg-white focus:shadow-[0_0_0_3px_rgb(15_122_90/0.12)]"
              >
                {CURRENCIES.map(([code, label]) => (
                  <option key={code} value={code}>
                    {code} — {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Default low-stock alert" htmlFor="low-default" hint="used for new items">
              <TextInput
                id="low-default"
                value={String(state.settings.lowStockAt)}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  if (Number.isFinite(next)) actions.setSettings({ lowStockAt: next })
                }}
                inputMode="numeric"
                className="tabular-nums"
              />
            </Field>
          </div>
        </section>

        <section className="card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold">
            <Database size={16} /> Data on this device
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-[12.5px] sm:grid-cols-4">
            <div>
              <dt className="text-muted">Items</dt>
              <dd className="font-semibold tabular-nums">
                {state.items.length.toLocaleString()} / {MAX_ITEMS.toLocaleString()}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Sales saved</dt>
              <dd className="font-semibold tabular-nums">{state.sales.length.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-muted">Oldest sale</dt>
              <dd className="font-semibold">{oldest ? dateLabel(oldest) : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Storage</dt>
              <dd className="font-semibold">This browser</dd>
            </div>
          </dl>

          <p className="mt-3 rounded-[10px] bg-shell px-3 py-2 text-[11.5px] leading-snug text-muted">
            Everything is saved in this browser on this device. Clearing site data, or using a different phone, starts from an empty
            shop. No account is needed.
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {state.seededDemo && (demoItems > 0 || demoSales > 0) && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  actions.removeDemo()
                  notify('Sample data removed — your own items and sales are untouched.')
                }}
              >
                <Trash2 size={14} /> Remove sample data ({demoItems + demoSales})
              </Button>
            )}
            <Button
              size="sm"
              variant={confirmReset ? 'danger' : 'ghost'}
              onClick={() => {
                if (!confirmReset) {
                  setConfirmReset(true)
                  window.setTimeout(() => setConfirmReset(false), 5000)
                  return
                }
                actions.resetAll()
                setConfirmReset(false)
                notify('All items and sales deleted. Your store name and settings were kept.')
              }}
            >
              <RotateCcw size={14} /> {confirmReset ? 'Tap again to delete everything' : 'Reset items & sales'}
            </Button>
          </div>

          <div className="mt-4 border-t border-line pt-3">
            <p className="text-[12px] font-semibold text-ink-2">Backup</p>
            <p className="mt-0.5 text-[11.5px] leading-snug text-muted">
              One file with your items, barcodes, sales and settings. Restore it here, or on another phone, to pick up exactly where
              this one left off.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={downloadBackup}>
                <Download size={14} /> Download backup
              </Button>
              <Button size="sm" variant="ghost" onClick={() => restoreInput.current?.click()}>
                <Upload size={14} /> Restore from backup
              </Button>
            </div>
            <input
              ref={restoreInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={pickBackup}
            />

            {pending && (
              <div className="mt-3 rounded-[12px] bg-danger-tint px-3 py-3">
                <p className="text-[12.5px] font-semibold text-danger">Replace everything on this device?</p>
                <p className="mt-0.5 text-[11.5px] leading-snug text-danger">
                  This backup holds {pending.state.items.length.toLocaleString()} items and{' '}
                  {pending.state.sales.length.toLocaleString()} sales
                  {pending.exportedAt ? ` from ${dateLabel(pending.exportedAt)}` : ''}. Your current items, sales, store name and
                  currency will be replaced.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="danger" onClick={applyBackup}>
                    Replace my data
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
