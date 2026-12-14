import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Tone } from '../types';
import { initials } from '../lib/format';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  variant = 'primary',
  size,
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm';
}) {
  return (
    <button
      type={type}
      className={`btn btn-${variant}${size === 'sm' ? ' btn-sm' : ''} ${className}`.trim()}
      {...rest}
    />
  );
}

export function Badge({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Field({
  label,
  hint,
  className = '',
  children,
}: {
  label: string;
  hint?: string | null;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`field ${className}`.trim()}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </div>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty">
      <span className="empty-mark" aria-hidden="true">
        ⚙
      </span>
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {initials(name) || '?'}
    </span>
  );
}

const modalStack: symbol[] = [];

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = 'md',
  descriptionId,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Element that holds the words read with the title when the modal opens. */
  descriptionId?: string;
}) {
  const scope = useRef(Symbol('modal'));

  useEffect(() => {
    modalStack.push(scope.current);
    document.body.classList.add('modal-open');
    return () => {
      const index = modalStack.indexOf(scope.current);
      if (index >= 0) modalStack.splice(index, 1);
      if (modalStack.length === 0) document.body.classList.remove('modal-open');
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modalStack[modalStack.length - 1] !== scope.current) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal modal-${size}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={descriptionId}
      >
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-foot">{footer}</footer> : null}
      </div>
    </div>
  );
}

/**
 * The past-day money warning, in the one shape every screen uses. The words
 * come from `src/lib/payments.ts`; screens only pass them in.
 */
export function MoneyNote({
  children,
  id,
}: {
  children?: ReactNode;
  /** Lets a dialog read the warning with its title. */
  id?: string;
}) {
  if (!children) return null;
  // A note used as a dialog's description is read with the title already, so it
  // is not a live region too, or a screen reader would say it twice.
  return (
    <div className="backup-notes" id={id} role={id ? undefined : 'status'}>
      {children}
    </div>
  );
}

/**
 * A modal for actions that replace or erase the shop. The confirm button stays
 * disabled until the word is typed exactly, so a stray tap cannot fire it.
 */
export function TypedConfirm({
  title,
  subtitle,
  phrase,
  confirmLabel,
  onConfirm,
  onClose,
  children,
  descriptionId,
}: {
  title: string;
  subtitle?: string;
  phrase: string;
  confirmLabel: string;
  /** Returns an error message to show, or null when the action succeeded. */
  onConfirm: () => Promise<string | null> | string | null;
  onClose: () => void;
  children?: ReactNode;
  /**
   * Id of the warning already shown in the dialog, so a screen reader reads it
   * with the title and it is never said twice.
   */
  descriptionId?: string;
}) {
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = typed.trim().toUpperCase() === phrase.toUpperCase();

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    setFailure('');
    try {
      const error = await onConfirm();
      if (error) setFailure(error);
      else onClose();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'That could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      size="sm"
      descriptionId={descriptionId}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void submit()} disabled={!ready || busy}>
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      {children}
      <div className="typed-confirm">
        <label className="field-label" htmlFor="typed-confirm">
          Type <strong>{phrase}</strong> to confirm
        </label>
        <input
          id="typed-confirm"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit();
          }}
          placeholder={phrase}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
        {failure ? (
          <p className="form-error" role="alert">
            {failure}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
