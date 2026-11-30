import { useState } from 'react';
import { PIN_LENGTH, clearPin, setPin, verifyPin } from '../lib/pin';
import { Button, Field, Modal } from './ui';

export type PinMode = 'set' | 'change' | 'remove';

const TITLES: Record<PinMode, string> = {
  set: 'Add a PIN',
  change: 'Change the PIN',
  remove: 'Remove the PIN',
};

const SUBTITLES: Record<PinMode, string> = {
  set: 'Asked when the app opens and after two minutes in the background.',
  change: 'Enter the current PIN, then choose a new one.',
  remove: 'The app will open without asking for a PIN.',
};

export default function PinModal({
  mode,
  onClose,
  onDone,
}: {
  mode: PinMode;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');

  const needsCurrent = mode !== 'set';
  const needsNew = mode !== 'remove';

  function digits(setter: (value: string) => void) {
    return (event: { target: { value: string } }) => {
      setError('');
      setter(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
    };
  }

  function submit() {
    setError('');
    if (needsCurrent && !verifyPin(current)) {
      setError('That is not the current PIN.');
      return;
    }
    if (needsNew) {
      if (next.length !== PIN_LENGTH) {
        setError(`Choose ${PIN_LENGTH} digits.`);
        return;
      }
      if (next !== again) {
        setError('The two PINs do not match.');
        return;
      }
      if (needsCurrent && next === current) {
        setError('Choose a PIN different from the current one.');
        return;
      }
      try {
        setPin(next);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save the PIN.');
        return;
      }
      onDone(mode === 'set' ? 'PIN added. The app now asks for it when it opens.' : 'PIN changed.');
      return;
    }
    clearPin();
    onDone('PIN removed. Anyone holding this phone can open the shop.');
  }

  const ready =
    (!needsCurrent || current.length === PIN_LENGTH) &&
    (!needsNew || (next.length === PIN_LENGTH && again.length === PIN_LENGTH));

  return (
    <Modal
      title={TITLES[mode]}
      subtitle={SUBTITLES[mode]}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={mode === 'remove' ? 'danger' : 'primary'}
            onClick={submit}
            disabled={!ready}
          >
            {mode === 'set' ? 'Save PIN' : mode === 'change' ? 'Change PIN' : 'Remove PIN'}
          </Button>
        </>
      }
    >
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="form-grid cols-2">
        {needsCurrent ? (
          <Field label="Current PIN" className="span-2">
            <input
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              maxLength={PIN_LENGTH}
              value={current}
              onChange={digits(setCurrent)}
              placeholder={`${PIN_LENGTH} digits`}
              autoFocus
            />
          </Field>
        ) : null}
        {needsNew ? (
          <>
            <Field label="New PIN">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={PIN_LENGTH}
                value={next}
                onChange={digits(setNext)}
                placeholder={`${PIN_LENGTH} digits`}
                autoFocus={!needsCurrent}
              />
            </Field>
            <Field label="Repeat new PIN">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={PIN_LENGTH}
                value={again}
                onChange={digits(setAgain)}
                placeholder={`${PIN_LENGTH} digits`}
              />
            </Field>
          </>
        ) : null}
      </div>
      {needsNew ? (
        <p className="muted">
          The PIN is stored on this phone only. There is no account and no way to look it up, so
          write it somewhere you can find if you forget it.
        </p>
      ) : null}
    </Modal>
  );
}
