/*
  A short PIN that keeps the shop closed when the phone is set down.

  The lock lives in its own key, not in the shop data, so a backup never
  carries it and a restore never turns it on or off. Only a salted hash is
  kept, so the digits are not readable in storage. This is a simple lock for
  a shop phone, not strong security: anyone who clears the app's data can
  open Tally, and that also clears the shop.
*/

const KEY = 'tally:pin'

export const PIN_LENGTH = 4
/** How long Tally may sit in the background before it asks for the PIN again. */
export const LOCK_AFTER_MS = 60_000

type StoredPin = { salt: string; hash: string }

function read(): StoredPin | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<StoredPin> | null
    if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return { salt: parsed.salt, hash: parsed.hash }
    }
  } catch {
    // Missing, blocked or damaged: Tally opens without a lock.
  }
  return null
}

/** FNV-1a over the salt and PIN, as a short string. */
function hash(pin: string, salt: string) {
  let h = 2166136261
  for (const ch of `${salt}:${pin}`) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export function hasPin() {
  return read() !== null
}

/** Saves the PIN's salted hash. False when the phone storage refuses the write. */
export function setPin(pin: string) {
  const salt = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  try {
    localStorage.setItem(KEY, JSON.stringify({ salt, hash: hash(pin, salt) }))
    return true
  } catch {
    return false
  }
}

export function clearPin() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing to remove when storage is blocked.
  }
}

export function checkPin(pin: string) {
  const stored = read()
  return stored === null || hash(pin, stored.salt) === stored.hash
}
