import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_PIN_ATTEMPTS,
  PIN_LOCKOUT_MS,
  clearPin,
  clearPinFailures,
  hasPin,
  isValidPin,
  pinCooldownMs,
  readAttemptState,
  registerPinFailure,
  setPin,
  verifyPin,
} from './pin';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  } as unknown as Storage;
}

describe('screen lock PIN', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('accepts only four digits', () => {
    expect(isValidPin('1234')).toBe(true);
    expect(isValidPin('0000')).toBe(true);
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('12345')).toBe(false);
    expect(isValidPin('12a4')).toBe(false);
    expect(isValidPin('')).toBe(false);
  });

  it('stores a PIN without keeping it in plain text', () => {
    setPin('4821');
    expect(hasPin()).toBe(true);
    expect(verifyPin('4821')).toBe(true);
    expect(verifyPin('4822')).toBe(false);
    const stored = localStorage.getItem('ridgeline:screen-lock');
    expect(stored).toBeTruthy();
    const record = JSON.parse(stored as string) as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(['hash', 'rounds', 'salt']);
    expect(record).not.toHaveProperty('pin');
    expect(typeof record.salt).toBe('string');
    expect(typeof record.hash).toBe('string');
    expect(typeof record.rounds).toBe('number');
  });

  it('rejects a new PIN that is not four digits', () => {
    expect(() => setPin('12')).toThrow();
    expect(hasPin()).toBe(false);
  });

  it('removes the PIN and its failed attempts', () => {
    setPin('1111');
    registerPinFailure();
    clearPin();
    expect(hasPin()).toBe(false);
    expect(verifyPin('1111')).toBe(false);
    expect(readAttemptState().count).toBe(0);
  });

  it('counts down the tries left before locking out', () => {
    setPin('2468');
    expect(registerPinFailure().remaining).toBe(MAX_PIN_ATTEMPTS - 1);
    expect(registerPinFailure().remaining).toBe(MAX_PIN_ATTEMPTS - 2);
  });

  it('imposes a cooldown after too many wrong PINs', () => {
    const now = 1_000_000;
    for (let attempt = 0; attempt < MAX_PIN_ATTEMPTS - 1; attempt += 1) {
      registerPinFailure(now);
      expect(pinCooldownMs(now)).toBe(0);
    }
    const locked = registerPinFailure(now);
    expect(locked.until).toBe(now + PIN_LOCKOUT_MS);
    expect(pinCooldownMs(now)).toBe(PIN_LOCKOUT_MS);
    expect(pinCooldownMs(now + PIN_LOCKOUT_MS)).toBe(0);
    expect(readAttemptState(now).count).toBe(MAX_PIN_ATTEMPTS);
  });

  it('starts a fresh set of attempts once the cooldown ends', () => {
    const now = 2_000_000;
    for (let attempt = 0; attempt < MAX_PIN_ATTEMPTS; attempt += 1) registerPinFailure(now);
    expect(readAttemptState(now + PIN_LOCKOUT_MS + 1).count).toBe(0);
    expect(registerPinFailure(now + PIN_LOCKOUT_MS + 1).remaining).toBe(
      MAX_PIN_ATTEMPTS - 1,
    );
  });

  it('survives storage that refuses to write', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });

    expect(() => setPin('1234')).toThrow();
    expect(() => clearPinFailures()).not.toThrow();
    expect(hasPin()).toBe(false);
  });
});
