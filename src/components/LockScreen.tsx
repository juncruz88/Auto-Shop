import { useEffect, useState } from 'react';
import {
  MAX_PIN_ATTEMPTS,
  PIN_LENGTH,
  pinCooldownMs,
  registerPinFailure,
  verifyPin,
  clearPinFailures,
} from '../lib/pin';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * Full-screen gate shown on launch and after the app has been in the
 * background, for a phone with a PIN set. Unlocking remounts the shop.
 */
export default function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const [entry, setEntry] = useState('');
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(() => pinCooldownMs());

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      const left = pinCooldownMs();
      setCooldown(left);
      if (left <= 0) setError('');
    }, 500);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  function submit(candidate: string) {
    if (verifyPin(candidate)) {
      clearPinFailures();
      onUnlocked();
      return;
    }
    const result = registerPinFailure();
    setEntry('');
    if (result.until > Date.now()) {
      setCooldown(pinCooldownMs());
      setError(`Too many wrong PINs. Try again in ${Math.ceil(pinCooldownMs() / 1000)}s.`);
    } else {
      setError(
        `Wrong PIN. ${result.remaining} ${result.remaining === 1 ? 'try' : 'tries'} left.`,
      );
    }
  }

  function press(digit: string) {
    if (cooldown > 0) return;
    const next = `${entry}${digit}`.slice(0, PIN_LENGTH);
    setEntry(next);
    if (next.length === PIN_LENGTH) submit(next);
  }

  function backspace() {
    setEntry((current) => current.slice(0, -1));
    setError('');
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === 'Backspace') backspace();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entry, cooldown]);

  return (
    <div className="lock-screen">
      <div className="lock-card">
        <div className="lock-brand">
          <span className="lock-mark" aria-hidden="true">
            R
          </span>
          <div>
            <h1>Shop locked</h1>
            <p>Enter the {PIN_LENGTH}-digit PIN for this phone.</p>
          </div>
        </div>

        <div className="pin-dots" role="status" aria-label={`${entry.length} of ${PIN_LENGTH} digits entered`}>
          {Array.from({ length: PIN_LENGTH }, (_, index) => (
            <span key={index} className={index < entry.length ? 'pin-dot filled' : 'pin-dot'} />
          ))}
        </div>

        <p className={`lock-message${error ? ' bad' : ''}`} role={error ? 'alert' : undefined}>
          {error ||
            (cooldown > 0
              ? `Locked for ${Math.ceil(cooldown / 1000)}s after ${MAX_PIN_ATTEMPTS} wrong tries.`
              : 'The shop stays on this phone, behind the PIN.')}
        </p>

        <div className="pin-pad">
          {KEYS.map((digit) => (
            <button
              key={digit}
              type="button"
              className="pin-key"
              onClick={() => press(digit)}
              disabled={cooldown > 0}
            >
              {digit}
            </button>
          ))}
          <span aria-hidden="true" />
          <button
            type="button"
            className="pin-key"
            onClick={() => press('0')}
            disabled={cooldown > 0}
          >
            0
          </button>
          <button
            type="button"
            className="pin-key pin-key-soft"
            onClick={backspace}
            disabled={cooldown > 0 || entry.length === 0}
            aria-label="Delete last digit"
          >
            ⌫
          </button>
        </div>

        <p className="lock-note">
          Forgot it? The PIN cannot be recovered. Clearing this app's data on the phone removes
          the lock and the shop data here, so restore your latest backup afterwards.
        </p>
      </div>
    </div>
  );
}
