import { App } from '@capacitor/app'
import { useEffect, useRef } from 'react'

import { isNativeApp, listQuietNames, PICKED_FOLDER, removeQuietFile, saveQuiet, type SavedFile } from './save-file'
import { writeBackup, writeDayCopy } from './storage'
import type { StoreState } from './types'

/** One file, overwritten each time, so the newest shop is easy to find and restore. */
export const AUTO_BACKUP_NAME = 'tally-auto-backup.json'
/** At most one timed save in this long, however busy the shop is. */
export const AUTO_EVERY = 10 * 60 * 1000
/** One daily copy is kept for each of this many days, so a bad state cannot erase a week. */
export const AUTO_DAYS = 7
const KEY = 'tally:auto-backup'

/** Set while the hook is mounted, so a manual backup can wake it up. */
let wake: (() => void) | null = null

/**
 * Both manual backup buttons call this after a save. A save into a folder the
 * user just picked wakes the automatic backup at once, so that folder is used
 * without a ten minute wait. Any other save leaves it alone.
 */
export function manualSaveLanded(saved: SavedFile) {
  if (saved.ok && saved.where === PICKED_FOLDER) wake?.()
}

/** The phone's own date, so a copy belongs to the day the shop traded. */
function dayKey(at = new Date()): string {
  const month = String(at.getMonth() + 1).padStart(2, '0')
  const day = String(at.getDate()).padStart(2, '0')
  return `${at.getFullYear()}-${month}-${day}`
}

/** The daily copy for one day, e.g. `tally-auto-2026-12-12.json`. */
export const autoDayName = (day: string) => `tally-auto-${day}.json`

export type AutoSaved = { at: number; where: string | null }

/** The last automatic save that landed, or null. */
export function lastAutoSave(): AutoSaved | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as AutoSaved
    return typeof value.at === 'number' ? { at: value.at, where: typeof value.where === 'string' ? value.where : null } : null
  } catch {
    return null
  }
}

function remember(saved: AutoSaved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // The status line is a nicety. The file is what matters.
  }
}

/* --------------------------------------------------------------- daily copies */

const DAY_FILE = /^tally-auto-(\d{4}-\d{2}-\d{2})\.json$/

/**
 * Every day whose copy is in these file names, newest first. The folder holds the
 * record, so a reinstalled app finds the copies it wrote before. Nothing is cut:
 * the trim has to see a copy that an earlier trim could not delete.
 */
function allDays(names: string[]): string[] {
  const days = new Set<string>()
  for (const name of names) {
    const day = DAY_FILE.exec(name)?.[1]
    if (day) days.add(day)
  }
  return [...days].sort().reverse()
}

/** The days to offer in Settings: the newest seven, read from the folder each time. */
export async function daysOnPhone(): Promise<string[]> {
  return allDays(await listQuietNames()).slice(0, AUTO_DAYS)
}

/**
 * Keeps one copy per day: the first save of a day writes that day's file, and
 * every file older than the six newest goes. A bad state on one day
 * still leaves the copies from the days before it. A failure here never costs
 * the newest file.
 */
async function keepDay(state: StoreState) {
  const day = dayKey()
  // The folder is the record, so a reinstall keeps the week that is there. Every
  // day file is read, so a copy that would not delete is tried again here.
  const days = allDays(await listQuietNames())
  if (!days.includes(day)) {
    // A day copy holds the last month of sales, not every sale, so seven
    // copies stay small. It is written once a day.
    const saved = await saveQuiet(autoDayName(day), writeDayCopy(state), 'application/json')
    if (!saved.ok) return
    // Today is the newest day, so it goes first in the list.
    days.unshift(day)
  }
  // Every file past the seven newest goes, however long it has been there.
  for (const gone of days.slice(AUTO_DAYS)) await removeQuietFile(autoDayName(gone))
}

/** Writes the whole shop to the one file, with no picker. Null when it did not land. */
export async function autoSave(state: StoreState): Promise<AutoSaved | null> {
  const text = writeBackup(state)
  const saved = await saveQuiet(AUTO_BACKUP_NAME, text, 'application/json')
  if (!saved.ok) return null
  const stamp: AutoSaved = { at: Date.now(), where: saved.where }
  remember(stamp)
  await keepDay(state)
  return stamp
}

/**
 * Saves the shop by itself: when the app opens, within a minute of a change,
 * right after each sale, and when the app leaves the screen. Other changes
 * wait ten minutes between saves. A failed save waits ten minutes before the
 * minute timer tries again, so a blocked folder is not asked every minute. The
 * one file is the newest state, with one copy per day behind it.
 */
export function useAutoBackup(state: StoreState) {
  const latest = useRef(state)
  latest.current = state
  // The state already on the phone. Every change makes a new object, so this
  // test costs nothing, however many items the shop holds.
  const written = useRef<StoreState | null>(null)
  // The newest sale already saved, so a new one is written at once.
  const savedSale = useRef(state.sales[0]?.id ?? null)
  const retryAt = useRef(0)
  const busy = useRef(false)
  // Lets a new sale ask for a save without waiting for the minute timer.
  const kick = useRef<(force?: boolean) => void>(() => {})

  useEffect(() => {
    if (!isNativeApp()) return
    let stopped = false
    let removeApp: (() => void) | undefined

    // A wake that came in during a save is kept, and run when that save ends.
    let again = false

    const tick = async (force = false) => {
      if (stopped) return
      if (busy.current) {
        if (force) again = true
        return
      }
      const now = latest.current
      // A fresh or reset app starts with sample data only. Saving it would
      // overwrite the real backup this feature exists for.
      const real = now.items.some((item) => !item.demo) || now.sales.some((sale) => !sale.demo)
      if (!real) return
      if (now === written.current) return
      // A new sale goes to the file at once, so a close cannot lose it.
      const newest = now.sales[0]?.id ?? null
      if (newest !== null && newest !== savedSale.current) force = true
      if (!force && Date.now() < retryAt.current) return
      const last = lastAutoSave()
      if (!force && last && Date.now() - last.at < AUTO_EVERY) return
      busy.current = true
      const seen = await autoSave(now)
      busy.current = false
      if (seen) {
        written.current = now
        savedSale.current = newest
      } else {
        retryAt.current = Date.now() + AUTO_EVERY
      }
      if (again) {
        again = false
        void tick(true)
      }
    }

    const wakeMe = () => void tick(true)
    wake = wakeMe

    void tick()
    const timer = window.setInterval(() => void tick(), 60_000)
    // The phone's own "left the screen" event. Android sends it when the app
    // pauses, so Home and a close from the recent list both save. The page
    // hides at the same moment, so a second listener would only repeat it.
    void App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) void tick(true)
    })
      .then((handle) => {
        if (stopped) void handle.remove()
        else removeApp = () => void handle.remove()
      })
      .catch(() => {
        // A phone without this plugin still saves on the minute timer.
      })
    kick.current = (force) => void tick(force)
    return () => {
      stopped = true
      kick.current = () => {}
      if (wake === wakeMe) wake = null
      window.clearInterval(timer)
      removeApp?.()
    }
  }, [])

  // A sale is written at once, so a close right after it cannot lose it.
  useEffect(() => {
    const newest = state.sales[0]?.id ?? null
    if (newest === null || newest === savedSale.current) return
    kick.current(true)
  }, [state.sales])
}
