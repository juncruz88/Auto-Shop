import { useEffect, useState } from 'react';
import { uid } from '../lib/format';
import { Button } from './ui';

/** One change the user can take back for a short time. */
export interface UndoOffer {
  id: string;
  /** What was removed, in plain words, e.g. `Receipt of ₱200.00 on #1040 deleted.` */
  label: string;
  /** Returns false when the user backed out and the offer must stay visible. */
  run: () => boolean | void;
}

/**
 * Holds one undo offer and drops it after `timeoutMs`, so a stale button can
 * never put back a record the user has since moved on from.
 */
export function useUndo(timeoutMs = 20000) {
  const [offer, setOffer] = useState<UndoOffer | null>(null);

  useEffect(() => {
    if (!offer) return;
    const timer = setTimeout(() => setOffer(null), timeoutMs);
    return () => clearTimeout(timer);
  }, [offer, timeoutMs]);

  return {
    offer,
    /** Shows the offer. A newer offer replaces the old one. */
    offerUndo: (label: string, run: () => void) => setOffer({ id: uid(), label, run }),
    clearUndo: () => setOffer(null),
  };
}

/** A short bar that lets the user take back the last delete. */
export function UndoBar({
  offer,
  onUndo,
  onDismiss,
}: {
  offer: UndoOffer | null;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  if (!offer) return null;
  return (
    <div className="undo-bar" role="status">
      <span className="undo-bar-text">{offer.label}</span>
      <div className="foot-actions">
        <Button size="sm" variant="secondary" onClick={onUndo}>
          Undo
        </Button>
        <button className="icon-btn small" onClick={onDismiss} aria-label="Dismiss undo">
          ×
        </button>
      </div>
    </div>
  );
}
