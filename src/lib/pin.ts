/**
 * On-device screen lock. A 4-digit PIN is kept as a salted, repeatedly-mixed
 * hash so it is never stored in plain text. The shop data itself stays in
 * localStorage and is not encrypted: this is a lock for a shared shop phone,
 * not protection against someone with the device's files.
 */

export const PIN_LENGTH = 4;
export const MAX_PIN_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 30_000;
/** How long the app may be in the background before it asks for the PIN again. */
export const RELOCK_AFTER_MS = 2 * 60 * 1000;
export const SCREEN_LOCK_EVENT = 'screen-lock-requested';

const PIN_KEY = 'ridgeline:screen-lock';
const ATTEMPTS_KEY = 'ridgeline:screen-lock-attempts';
const HASH_ROUNDS = 20_000;

interface PinRecord {
  salt: string;
  hash: string;
  rounds: number;
}

interface AttemptState {
  count: number;
  until: number;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function mix(pin: string, salt: string, rounds: number): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  const input = `${salt}\u0000${pin}`;
  for (let round = 0; round < rounds; round += 1) {
    for (let index = 0; index < input.length; index += 1) {
      const code = input.charCodeAt(index) ^ (round & 0xff);
      a = Math.imul(a ^ code, 16777619) >>> 0;
      b = Math.imul(b + code + round, 2246822519) >>> 0;
    }
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

function randomSalt(): string {
  try {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  }
}

export function isValidPin(value: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(value);
}

function readPinRecord(): PinRecord | null {
  try {
    const raw = storage()?.getItem(PIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PinRecord>;
    if (
      typeof parsed.salt !== 'string' ||
      typeof parsed.hash !== 'string' ||
      typeof parsed.rounds !== 'number' ||
      parsed.rounds <= 0
    ) {
      return null;
    }
    return { salt: parsed.salt, hash: parsed.hash, rounds: parsed.rounds };
  } catch {
    return null;
  }
}

export function hasPin(): boolean {
  return readPinRecord() !== null;
}

/** Stores a new PIN. Throws when the PIN is not four digits. */
export function setPin(pin: string): void {
  if (!isValidPin(pin)) {
    throw new Error(`A PIN must be ${PIN_LENGTH} digits.`);
  }
  const store = storage();
  if (!store) throw new Error('This device cannot store a PIN.');
  const salt = randomSalt();
  const record: PinRecord = { salt, hash: mix(pin, salt, HASH_ROUNDS), rounds: HASH_ROUNDS };
  store.setItem(PIN_KEY, JSON.stringify(record));
  clearPinFailures();
}

export function verifyPin(pin: string): boolean {
  const record = readPinRecord();
  if (!record) return false;
  return mix(pin, record.salt, record.rounds) === record.hash;
}

export function clearPin(): void {
  try {
    storage()?.removeItem(PIN_KEY);
  } catch {
    // Nothing more can be done if storage refuses the write.
  }
  clearPinFailures();
}

function writeAttempts(state: AttemptState): void {
  try {
    storage()?.setItem(ATTEMPTS_KEY, JSON.stringify(state));
  } catch {
    // A failed write only means the cooldown is not remembered.
  }
}

/** Failures counted so far, treating an elapsed lockout as a clean slate. */
export function readAttemptState(now = Date.now()): AttemptState {
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(ATTEMPTS_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (!raw) return { count: 0, until: 0 };
  try {
    const parsed = JSON.parse(raw) as Partial<AttemptState>;
    const count = typeof parsed.count === 'number' && parsed.count > 0 ? parsed.count : 0;
    const until = typeof parsed.until === 'number' && parsed.until > 0 ? parsed.until : 0;
    if (until > 0) {
      if (until <= now) return { count: 0, until: 0 };
      return { count: Math.min(count, MAX_PIN_ATTEMPTS), until };
    }
    return { count, until: 0 };
  } catch {
    return { count: 0, until: 0 };
  }
}

export function pinCooldownMs(now = Date.now()): number {
  return Math.max(0, readAttemptState(now).until - now);
}

/** Records a wrong PIN and reports what the lock screen should say. */
export function registerPinFailure(now = Date.now()): {
  count: number;
  until: number;
  remaining: number;
} {
  const count = readAttemptState(now).count + 1;
  if (count >= MAX_PIN_ATTEMPTS) {
    const state = { count: MAX_PIN_ATTEMPTS, until: now + PIN_LOCKOUT_MS };
    writeAttempts(state);
    return { ...state, remaining: 0 };
  }
  writeAttempts({ count, until: 0 });
  return { count, until: 0, remaining: MAX_PIN_ATTEMPTS - count };
}

export function clearPinFailures(): void {
  try {
    storage()?.removeItem(ATTEMPTS_KEY);
  } catch {
    // Ignore: the cooldown simply stays until it expires.
  }
}

/** Asks the running app to show the lock screen immediately. */
export function requestLock(): void {
  try {
    window.dispatchEvent(new Event(SCREEN_LOCK_EVENT));
  } catch {
    // No window (tests): nothing to lock.
  }
}
