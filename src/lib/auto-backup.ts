import { App } from '@capacitor/app'
import { useEffect, useRef } from 'react'

import { isNativeApp, saveQuiet } from './save-file'
import { writeBackup } from './storage'
import type { StoreState } from './types'

/** One file, overwritten each time, so the newest shop is easy to find and restore. */
export const AUTO_BACKUP_NAME = 'tally-auto-backup.json'
/** At most one timed save in this long, however busy the shop is. */
export const AUTO_EVERY = 10 * 60 * 1000
const KEY = 'tally:auto-backup'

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

/** Writes the whole shop to the one file, with no picker. True when it landed. */
export async function autoSave(state: StoreState): Promise<boolean> {
  const saved = await saveQuiet(AUTO_BACKUP_NAME, writeBackup(state), 'application/json')
  if (!saved.ok) return false
  remember({ at: Date.now(), where: saved.where })
  return true
}

/**
 * Saves the shop by itself: when the app opens, within a minute of a change,
 * but never twice inside ten minutes. Hiding the app or closing it saves at
 * once, so the last sales are not missed. A failed save waits ten minutes
 * before it tries again, so a blocked folder is not asked on every minute.
 */
export function useAutoBackup(state: StoreState) {
  const latest = useRef(state)
  latest.current = state
  // The shop already on the phone, so a second save waits for a real change.
  const written = useRef<string | null>(null)
  const retryAt = useRef(0)
  const busy = useRef(false)

  useEffect(() => {
    if (!isNativeApp()) return
    let stopped = false
    let removeApp: (() => void) | undefined

    const tick = async (force = false) => {
      if (stopped || busy.current || Date.now() < retryAt.current) return
      const now = latest.current
      // A fresh or reset app starts with sample data only. Saving it would
      // overwrite the real backup this feature exists for.
      const real = now.items.some((item) => !item.demo) || now.sales.some((sale) => !sale.demo)
      if (!real) return
      // The backup carries a time stamp, so the shop alone tells whether it moved.
      const shop = JSON.stringify(now)
      if (shop === written.current) return
      const last = lastAutoSave()
      if (!force && last && Date.now() - last.at < AUTO_EVERY) return
      busy.current = true
      const ok = await autoSave(now)
      busy.current = false
      if (stopped) return
      if (ok) written.current = shop
      else retryAt.current = Date.now() + AUTO_EVERY
    }

    const hidden = () => {
      if (document.visibilityState === 'hidden') void tick(true)
    }
    const closed = () => void tick(true)

    void tick()
    const timer = window.setInterval(() => void tick(), 60_000)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', closed)
    // The phone's own "left the screen" event. Android sends it when the app
    // pauses, so Home and a close from the recent list both save.
    void App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) void tick(true)
    })
      .then((handle) => {
        if (stopped) void handle.remove()
        else removeApp = () => void handle.remove()
      })
      .catch(() => {
        // A phone without this plugin falls back to the page events above.
      })
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', closed)
      removeApp?.()
    }
  }, [])
}
