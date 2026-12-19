import { Check, Database, Download, FileDown, FileUp, Lock, ReceiptText, RotateCcw, Share2, Store, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'

import { Button } from '../components/Button'
import { Field, TextInput } from '../components/Field'
import { AUTO_BACKUP_NAME, AUTO_DAYS, autoDayName, daysOnPhone, lastAutoSave, manualSaveLanded } from '../lib/auto-backup'
import { parseMoney } from '../lib/csv'
import { clearPin, hasPin, PIN_LENGTH, setPin } from '../lib/pin'
import { isNativeApp, readQuietFile, saveTextFile, shareTextFile, testFolderSave } from '../lib/save-file'
import { CURRENCIES, dateLabel, MAX_ITEMS, monthOf, round2, salesByMonth, timeLabel, type SalesMonth } from '../lib/format'
import { mergeCloses, mergeExpenses, mergePayments, mergeSaleLists, readBackup, readSalesArchive, useStore, writeBackup, writeSalesArchive, type Backup } from '../lib/store'
import type { Notify } from '../lib/toast'
import { PageHeading } from './SellView'

/** A month whose file was just saved, still on the phone until the user takes it off. */
type KeptFile = { key: string; label: string; count: number; name: string; where: string | null }

/** Text for the starting cash box; zero shows as empty so the placeholder shows. */
const cashText = (value: number) => (value > 0 ? String(value) : '')

/** Stored number for typed starting cash text; empty or bad text counts as zero. */
const cashValue = (raw: string) => {
  const typed = parseMoney(raw)
  return Number.isFinite(typed) ? round2(Math.max(0, typed)) : 0
}

/** Keeps only digits, up to the PIN length. */
const pinDigits = (value: string) => value.replace(/\D/g, '').slice(0, PIN_LENGTH)

export function SettingsView({ notify, onLock }: { notify: Notify; onLock: () => void }) {
  const { state, actions, money } = useStore()
  const [name, setName] = useState(state.settings.storeName)
  const [owner, setOwner] = useState(state.settings.owner)
  const [tin, setTin] = useState(state.settings.tin)
  const [address, setAddress] = useState(state.settings.address)
  const [startingCash, setStartingCash] = useState(cashText(state.settings.startingCash))
  const [confirmReset, setConfirmReset] = useState(false)
  const [pending, setPending] = useState<Backup | null>(null)
  const [kept, setKept] = useState<KeptFile | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [savingBackup, setSavingBackup] = useState(false)
  const [sendingBackup, setSendingBackup] = useState(false)
  const [readingAuto, setReadingAuto] = useState(false)
  const [pinOn, setPinOn] = useState(hasPin)
  const [pin, setPinValue] = useState('')
  const [pinRepeat, setPinRepeat] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [confirmRemovePin, setConfirmRemovePin] = useState(false)
  // One copy per day, newest first: read from the folder each time this page opens.
  const [days, setDays] = useState<string[]>([])
  const restoreInput = useRef<HTMLInputElement>(null)
  const salesInput = useRef<HTMLInputElement>(null)
  const months = useMemo(() => salesByMonth(state.sales), [state.sales])
  // Undefined in a browser, where there is no automatic phone backup.
  const auto = isNativeApp() ? lastAutoSave() : undefined

  useEffect(() => {
    setName(state.settings.storeName)
  }, [state.settings.storeName])

  useEffect(() => {
    setOwner(state.settings.owner)
  }, [state.settings.owner])

  useEffect(() => {
    setTin(state.settings.tin)
  }, [state.settings.tin])

  useEffect(() => {
    setAddress(state.settings.address)
  }, [state.settings.address])

  // Follow a restore or reset, but keep the text as typed while the shop saves it.
  useEffect(() => {
    if (cashValue(startingCash) !== state.settings.startingCash) setStartingCash(cashText(state.settings.startingCash))
  }, [state.settings.startingCash, startingCash])

  // The folder is the record, so the days show up again after a reinstall.
  useEffect(() => {
    if (!isNativeApp()) return
    let live = true
    void daysOnPhone().then((found) => {
      if (live) setDays(found)
    })
    return () => {
      live = false
    }
  }, [])

  // The flag comes first, so a normal build drops this block and its buttons.
  const testBuild = __TALLY_TEST__ && isNativeApp()
  const details = {
    storeName: name.trim(),
    owner: owner.trim(),
    tin: tin.trim(),
    address: address.replace(/\s+/g, ' ').trim(),
  }
  const dirty =
    details.storeName.length > 0 &&
    (details.storeName !== state.settings.storeName ||
      details.owner !== state.settings.owner ||
      details.tin !== state.settings.tin ||
      details.address !== state.settings.address)
  const demoItems = state.items.filter((item) => item.demo).length
  const demoSales = state.sales.filter((sale) => sale.demo).length
  const oldest = state.sales.length ? state.sales[state.sales.length - 1].at : null

  const saveDetails = () => {
    if (!details.storeName) return
    actions.setSettings(details)
    notify(`Store details saved — “${details.storeName}”`)
  }

  const changePin = (setter: (value: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    setter(pinDigits(event.target.value))
    setPinError(null)
  }

  const savePin = () => {
    if (pin.length !== PIN_LENGTH) {
      setPinError(`Type ${PIN_LENGTH} numbers for the PIN.`)
      return
    }
    if (pin !== pinRepeat) {
      setPinError('The two PINs do not match.')
      return
    }
    if (!setPin(pin)) {
      setPinError('Could not save the PIN. Check the phone’s storage settings.')
      return
    }
    setPinValue('')
    setPinRepeat('')
    setPinError(null)
    setPinOn(true)
    notify('PIN lock is on')
  }

  const removePin = () => {
    if (!confirmRemovePin) {
      setConfirmRemovePin(true)
      window.setTimeout(() => setConfirmRemovePin(false), 5000)
      return
    }
    setConfirmRemovePin(false)
    if (!clearPin()) {
      notify('Could not remove the PIN. Check the phone’s storage settings.', undefined, 'error')
      return
    }
    setPinError(null)
    setPinOn(false)
    notify('PIN lock is off')
  }

  const downloadBackup = async () => {
    const stamp = new Date().toISOString().slice(0, 10)
    setSavingBackup(true)
    const saved = await saveTextFile(`tally-backup-${stamp}.json`, writeBackup(state), 'application/json')
    setSavingBackup(false)
    if (!saved.ok) {
      notify(`Not saved. ${saved.error}`, undefined, 'error')
      return
    }
    manualSaveLanded(saved)
    notify(
      `Backup saved${saved.where ? ` in the ${saved.where}` : ''} — ${state.items.length.toLocaleString()} items and ${state.sales.length.toLocaleString()} sales`,
    )
  }

  /**
   * Hands the backup file to the phone's share sheet, so it can go to Drive,
   * email or a chat and leave the phone.
   */
  const sendBackup = async () => {
    const stamp = new Date().toISOString().slice(0, 10)
    const name = `tally-backup-${stamp}.json`
    const items = state.items.length.toLocaleString()
    const sales = state.sales.length.toLocaleString()
    setSendingBackup(true)
    const result = await shareTextFile(name, writeBackup(state), 'application/json', {
      title: 'Send backup',
      subject: `Tally backup — ${state.settings.storeName}`,
      text: `Tally backup for ${state.settings.storeName}: ${items} items and ${sales} sales. Restore it in Settings → Restore from backup.`,
    })
    setSendingBackup(false)
    if (result.ok) {
      notify(
        result.how === 'share'
          ? `Pick Drive, email or chat to send the backup — ${items} items and ${sales} sales`
          : `${name} is downloading. Send that file to Drive, email or chat.`,
      )
    } else if (!result.cancelled) {
      notify(`Could not send the backup. ${result.error ?? 'Try Download backup instead.'}`, undefined, 'error')
    }
  }

  /**
   * Test build only. Saves tally-test.json twice into the picked folder: once to
   * make the old file, then once with a step forced to fail.
   */
  const runSaveTest = async (failAt: 'empty' | 'swap') => {
    const seed = await testFolderSave()
    if (!seed.ok) {
      notify(`Not saved. ${seed.error}`, undefined, 'error')
      return
    }
    const second = await testFolderSave(failAt)
    if (second.ok) {
      notify('That save should have failed, but it went through.', undefined, 'error')
      return
    }
    notify('Failed on purpose. tally-test.json is still there — no .part and no .old file.')
  }

  /**
   * One tap for a file Tally writes by itself, so a reset phone needs no folder
   * hunt. It shows the same confirm panel as a picked file, so nothing is
   * replaced until the user says so.
   */
  const restoreAutoBackup = async (name: string) => {
    setReadingAuto(true)
    const read = await readQuietFile(name)
    setReadingAuto(false)
    if (!read.ok) {
      notify(`Tally found no ${name} on this phone. Tap Download backup once, then try again.`, undefined, 'error')
      return
    }
    const result = readBackup(read.text)
    if (!result.ok) {
      notify(result.error, undefined, 'error')
      return
    }
    setPending(result.value)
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
    // A day copy holds one month of sales. The older sales on this phone stay,
    // and so do the utang payments and closes saved after that day.
    const sales = pending.dayCopy ? mergeSaleLists(state.sales, pending.state.sales) : pending.state.sales
    const payments = pending.dayCopy
      ? mergePayments(state.payments ?? [], pending.state.payments ?? [])
      : pending.state.payments
    const closes = pending.dayCopy ? mergeCloses(state.closes ?? [], pending.state.closes ?? []) : pending.state.closes
    const expenses = pending.dayCopy ? mergeExpenses(state.expenses ?? [], pending.state.expenses ?? []) : pending.state.expenses
    const archivedMonths = pending.dayCopy
      ? [...new Set([...(state.archivedMonths ?? []), ...(pending.state.archivedMonths ?? [])])].sort()
      : pending.state.archivedMonths
    actions.replaceAll({ ...pending.state, sales, payments, closes, expenses, archivedMonths })
    notify(`Backup restored — ${pending.state.items.length.toLocaleString()} items and ${sales.length.toLocaleString()} sales`)
    setPending(null)
  }

  /**
   * Saves the month as a file and nothing more. Inside the Android app the file
   * goes to the phone's own storage and the app waits for that to report
   * success; a browser gets a download. Only a second tap takes the month off,
   * so a save that did not land loses nothing.
   */
  const keepMonthFile = async (month: SalesMonth) => {
    const sales = state.sales.filter((sale) => monthOf(sale.at) === month.key)
    const name = `tally-sales-${month.key}.json`
    setSaving(month.key)
    const saved = await saveTextFile(name, writeSalesArchive(month.key, sales), 'application/json')
    setSaving(null)
    if (!saved.ok) {
      notify(`Not saved, so ${month.label} stays on this phone. ${saved.error}`, undefined, 'error')
      return
    }
    setKept({ key: month.key, label: month.label, count: sales.length, name, where: saved.where })
    notify(
      saved.where
        ? `${name} is in the ${saved.where}. Check the file, then take the month off.`
        : `${name} is downloading. Find the file, then take the month off.`,
    )
  }

  const removeKeptMonth = () => {
    if (!kept) return
    const gone = actions.archiveSales(kept.key)
    notify(`${kept.label} is off this phone — ${gone} sales. Load ${kept.name} to see them again.`)
    setKept(null)
  }

  const pickSalesFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const result = readSalesArchive(await file.text())
      if (!result.ok) {
        notify(result.error, undefined, 'error')
        return
      }
      const added = actions.mergeSales(result.value)
      notify(added ? `${added} sales loaded back into the reports.` : 'Those sales are already on this phone.')
    } catch {
      notify('That file could not be read. Pick the .json sales file again.', undefined, 'error')
    }
  }

  return (
    <div className="rise mx-auto max-w-[720px]">
      <PageHeading title="Settings" subtitle="Your shop's details and the data on this device." />

      <div className="space-y-4">
        <section className="card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold">
            <Store size={16} /> Store
          </h2>
          <p className="mt-1 text-[12.5px] leading-snug text-muted">
            The name shows in the sidebar, in the phone header and on your reports. The owner, TIN and address go on the tax export.
          </p>
          <form
            className="mt-3 grid gap-2 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault()
              saveDetails()
            }}
          >
            <Field label="Store name" htmlFor="store-name">
              <TextInput
                id="store-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Corner Market"
                autoComplete="organization"
                maxLength={60}
              />
            </Field>
            <Field label="Owner name" htmlFor="store-owner">
              <TextInput
                id="store-owner"
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
                placeholder="e.g. Nena Cruz"
                autoComplete="name"
                maxLength={80}
              />
            </Field>
            <Field label="TIN" htmlFor="store-tin" hint="tax number">
              <TextInput
                id="store-tin"
                value={tin}
                onChange={(event) => setTin(event.target.value)}
                placeholder="000-000-000-00000"
                inputMode="numeric"
                autoComplete="off"
                maxLength={30}
                className="tabular-nums"
              />
            </Field>
            <Field label="Address" htmlFor="store-address">
              <TextInput
                id="store-address"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="e.g. 12 Mabini St, Cebu City"
                autoComplete="street-address"
                maxLength={120}
              />
            </Field>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" variant="primary" className="h-11" disabled={!dirty}>
                {dirty ? <Check size={16} /> : null}
                {dirty ? 'Save details' : 'Saved'}
              </Button>
            </div>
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
            <Field label="Starting cash" htmlFor="starting-cash" hint="change in the drawer at open">
              <TextInput
                id="starting-cash"
                value={startingCash}
                onChange={(event) => {
                  const raw = event.target.value
                  setStartingCash(raw)
                  const typed = raw.trim() === '' ? 0 : parseMoney(raw)
                  if (Number.isFinite(typed)) actions.setSettings({ startingCash: typed })
                }}
                inputMode="decimal"
                placeholder="0"
                className="tabular-nums"
              />
            </Field>
          </div>
        </section>

        <section className="card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold">
            <Lock size={16} /> PIN lock
          </h2>
          <p className="mt-1 text-[12.5px] leading-snug text-muted">
            {pinOn
              ? 'PIN lock is on. Tally asks for the PIN when it opens, and after it sits in the background for a minute.'
              : 'PIN lock is off. Set a 4-digit PIN to stop others from seeing sales or changing your shop.'}{' '}
            The PIN stays on this phone and does not go into backups.
          </p>
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault()
              savePin()
            }}
          >
            <Field label={pinOn ? 'New PIN' : 'PIN'} htmlFor="pin-new" className="flex-1">
              <TextInput
                id="pin-new"
                type="password"
                value={pin}
                onChange={changePin(setPinValue)}
                placeholder={`${PIN_LENGTH} digits`}
                inputMode="numeric"
                autoComplete="off"
                maxLength={PIN_LENGTH}
                className="tabular-nums tracking-[0.3em]"
              />
            </Field>
            <Field label="Repeat PIN" htmlFor="pin-repeat" className="flex-1">
              <TextInput
                id="pin-repeat"
                type="password"
                value={pinRepeat}
                onChange={changePin(setPinRepeat)}
                placeholder="Same PIN again"
                inputMode="numeric"
                autoComplete="off"
                maxLength={PIN_LENGTH}
                className="tabular-nums tracking-[0.3em]"
              />
            </Field>
            <Button type="submit" variant="primary" className="h-11" disabled={!pin || !pinRepeat}>
              <Check size={16} />
              {pinOn ? 'Change PIN' : 'Set PIN'}
            </Button>
          </form>
          {pinError && <p className="mt-1.5 text-[12px] text-danger">{pinError}</p>}
          {pinOn && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={onLock}>
                <Lock size={14} /> Lock now
              </Button>
              <Button size="sm" variant={confirmRemovePin ? 'danger' : 'ghost'} onClick={removePin}>
                {confirmRemovePin ? 'Tap again to remove PIN' : 'Remove PIN'}
              </Button>
            </div>
          )}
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
              <dd className="font-semibold">{isNativeApp() ? 'This phone' : 'This browser'}</dd>
            </div>
          </dl>

          <p className="mt-3 rounded-[10px] bg-shell px-3 py-2 text-[11.5px] leading-snug text-muted">
            Everything is saved on this device only. Clearing its data, or using a different phone, starts from an empty shop. No account
            is needed.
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
                notify('All items, sales and utang deleted. Your store name and settings were kept.')
              }}
            >
              <RotateCcw size={14} /> {confirmReset ? 'Tap again to delete everything' : 'Reset items, sales & utang'}
            </Button>
          </div>

          <div className="mt-4 border-t border-line pt-3">
            <p className="text-[12px] font-semibold text-ink-2">Backup</p>
            <p className="mt-0.5 text-[11.5px] leading-snug text-muted">
              One file with your items, barcodes, sales and settings. Restore it here, or on another phone, to pick up exactly where
              this one left off. Send it to Drive, email or a chat, so the backup leaves this phone.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" disabled={savingBackup} onClick={downloadBackup}>
                <Download size={14} /> {savingBackup ? 'Saving…' : 'Download backup'}
              </Button>
              <Button size="sm" variant="secondary" disabled={sendingBackup} onClick={sendBackup}>
                <Share2 size={14} /> {sendingBackup ? 'Opening…' : 'Send backup'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => restoreInput.current?.click()}>
                <Upload size={14} /> Restore from backup
              </Button>
              {auto !== undefined && (
                <Button size="sm" variant="ghost" disabled={readingAuto} onClick={() => restoreAutoBackup(AUTO_BACKUP_NAME)}>
                  <RotateCcw size={14} /> {readingAuto ? 'Looking…' : 'Restore automatic backup'}
                </Button>
              )}
            </div>
            <input
              ref={restoreInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={pickBackup}
            />

            {auto !== undefined && (
              <p className="mt-2 text-[11.5px] leading-snug text-muted">
                Tally also saves the whole shop by itself to <b>{AUTO_BACKUP_NAME}</b>: right after each sale, when you leave the app,
                and at least every 10 minutes. If the app is reset, tap <b>Restore automatic backup</b> above.{' '}
                {auto ? (
                  `Last saved ${dateLabel(auto.at)} at ${timeLabel(auto.at)}.`
                ) : (
                  <>
                    Not saved yet. If your phone blocks the Documents folder, tap <b>Download backup</b> once and pick a folder. Tally
                    uses that folder at once.
                  </>
                )}
              </p>
            )}

            {days.length > 0 && (
              <div className="mt-2">
                <p className="text-[11.5px] leading-snug text-muted">
                  Tally also keeps one copy from each of the last {AUTO_DAYS} days, taken at the first save of that day. Each copy
                  holds your items and the last month of sales. Tap a day to restore that copy. The list comes from the folder, so it
                  shows up again after a reinstall.
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {days.map((day) => (
                    <Button
                      key={day}
                      size="sm"
                      variant="ghost"
                      disabled={readingAuto}
                      onClick={() => restoreAutoBackup(autoDayName(day))}
                    >
                      {dateLabel(new Date(`${day}T12:00:00`).getTime())}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {testBuild && (
              <div className="mt-3 rounded-[12px] bg-shell px-3 py-3">
                <p className="text-[12px] font-semibold">Test build: the picked-folder save</p>
                <p className="mt-0.5 text-[11.5px] leading-snug text-muted">
                  Each button writes tally-test.json twice into the folder you picked, and keeps the folder, so you pick it once. The
                  second save fails on purpose. Check the folder, then tap the other button.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => runSaveTest('swap')}>
                    Test a failed swap
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => runSaveTest('empty')}>
                    Test an empty write
                  </Button>
                </div>
              </div>
            )}

            {pending && (
              <div className="mt-3 rounded-[12px] bg-danger-tint px-3 py-3">
                <p className="text-[12.5px] font-semibold text-danger">
                  {pending.dayCopy ? 'Restore this day copy?' : 'Replace everything on this device?'}
                </p>
                {pending.dayCopy ? (
                  <p className="mt-0.5 text-[11.5px] leading-snug text-danger">
                    This day copy holds {pending.state.items.length.toLocaleString()} items and{' '}
                    {pending.state.sales.length.toLocaleString()} sales
                    {pending.exportedAt ? ` from ${dateLabel(pending.exportedAt)}` : ''}. Your items, store name and currency will be
                    replaced. The sales on this phone stay, and the sales in this copy are added to them.
                  </p>
                ) : (
                  <p className="mt-0.5 text-[11.5px] leading-snug text-danger">
                    This backup holds {pending.state.items.length.toLocaleString()} items and{' '}
                    {pending.state.sales.length.toLocaleString()} sales
                    {pending.exportedAt ? ` from ${dateLabel(pending.exportedAt)}` : ''}. Your current items, sales, store name and
                    currency will be replaced.
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="danger" onClick={applyBackup}>
                    {pending.dayCopy ? 'Restore this copy' : 'Replace my data'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold">
            <ReceiptText size={16} /> Sales by month
          </h2>
          <p className="mt-1 text-[12.5px] leading-snug text-muted">
            Each month keeps its own file on this phone, so a sale only rewrites its own month. Keep a month as a file and take it
            off the phone when space runs low.
          </p>

          {months.length === 0 ? (
            <p className="mt-3 rounded-[10px] bg-shell px-3 py-2 text-[12px] text-muted">No sales on this phone yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[12px] ring-1 ring-line">
              {months.map((month) => (
                <li key={month.key} className="flex flex-col items-start gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{month.label}</p>
                    <p className="text-[11.5px] text-muted tabular-nums">
                      {month.count} sales · {month.units} items · {money(month.revenue)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={saving === month.key}
                    onClick={() => keepMonthFile(month)}
                  >
                    <FileDown size={14} /> {saving === month.key ? 'Saving…' : 'Keep as file'}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {kept && (
            <div className="mt-3 rounded-[12px] bg-shell px-3 py-3 ring-1 ring-line">
              <p className="break-all text-[12.5px] font-semibold">
                {kept.where ? `${kept.name} is saved` : `Find ${kept.name} on this phone`}
              </p>
              <p className="mt-0.5 text-[11.5px] leading-snug text-muted">
                {kept.where
                  ? `Open the Files app and check the file in the ${kept.where}. ${kept.label} stays until you take it off.`
                  : `Look for the file in Files or Downloads. ${kept.label} stays until you find it.`}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="danger" onClick={removeKeptMonth}>
                  <FileDown size={14} /> File is there — remove {kept.count} sales
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setKept(null)}>
                  Keep the month
                </Button>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => salesInput.current?.click()}>
              <FileUp size={14} /> Load a sales file
            </Button>
            <input ref={salesInput} type="file" accept="application/json,.json" className="hidden" onChange={pickSalesFile} />
          </div>
          <p className="mt-2 text-[11.5px] leading-snug text-muted">
            A sales file holds sales only, so loading one never replaces your items or settings.
          </p>
        </section>
      </div>
    </div>
  )
}
