import { useState } from 'react';
import { useShop } from '../store';
import type { CreditMove, Job, PaymentMethod } from '../types';
import { prettyDate, today, uid } from '../lib/format';
import {
  LARGE_REFUND,
  PAYMENT_METHODS,
  fundingMethod,
  jobPaymentTotals,
  pastDaySaveNote,
  refundNeedsReference,
} from '../lib/payments';
import { creditMoveBlock, creditMoveMessage } from '../lib/cashUp';
import { Button, Field, Modal } from './ui';

export type CreditMode = 'transfer' | 'refund';

const round2 = (value: number) => Math.round(value * 100) / 100;

export default function CreditModal({
  job,
  mode,
  onClose,
}: {
  job: Job;
  mode: CreditMode;
  onClose: () => void;
}) {
  const { state, dispatch, money } = useShop();
  const totals = jobPaymentTotals(job, state.payments, state.taxRate, state.creditMoves);
  const targets = state.jobs
    .filter((entry) => entry.id !== job.id && entry.status !== 'estimate')
    .map((entry) => ({
      job: entry,
      totals: jobPaymentTotals(entry, state.payments, state.taxRate, state.creditMoves),
    }))
    .filter((entry) => entry.totals.balance > 0)
    .sort((a, b) => b.job.number - a.job.number);

  const [targetId, setTargetId] = useState(targets[0]?.job.id ?? '');
  const target = targets.find((entry) => entry.job.id === targetId);
  const maxAmount =
    mode === 'transfer' ? Math.min(totals.credit, target?.totals.balance ?? 0) : totals.credit;

  // A refund starts empty, so the full credit is never paid out by one press.
  const [amount, setAmount] = useState(
    mode === 'transfer' ? maxAmount.toFixed(2) : '',
  );
  // Refund back the way the money came in by default, not always in cash.
  const [method, setMethod] = useState<PaymentMethod>(
    mode === 'refund' ? fundingMethod(state.payments, job.id) : 'cash',
  );
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(today());
  // A refused move keeps the modal open with the reason here.
  const [problem, setProblem] = useState<string | null>(null);

  const customer = state.customers.find((entry) => entry.id === job.customerId);
  const parsed = Number(amount);
  // A large payout must carry a reference, so the money can be traced.
  const needsReference = mode === 'refund' && refundNeedsReference(parsed);
  const referenceMissing = needsReference && reference.trim() === '';
  const valid =
    Number.isFinite(parsed) &&
    parsed > 0 &&
    parsed <= maxAmount + 0.004 &&
    (mode === 'refund' || Boolean(target));

  function chooseTarget(id: string) {
    setTargetId(id);
    const next = targets.find((entry) => entry.job.id === id);
    setAmount(Math.min(totals.credit, next?.totals.balance ?? 0).toFixed(2));
    setProblem(null);
  }

  function save() {
    if (!valid) return;
    if (referenceMissing) {
      setProblem(`A refund of ${money(LARGE_REFUND)} or more needs a reference.`);
      return;
    }
    const move: CreditMove = {
      id: uid(),
      fromJobId: job.id,
      ...(mode === 'transfer' ? { toJobId: targetId } : {}),
      amount: round2(parsed),
      kind: mode,
      ...(mode === 'refund' ? { method } : {}),
      reference: reference.trim().slice(0, 60),
      date: date || today(),
      createdAt: new Date().toISOString(),
    };
    // The reducer refuses the same moves. Ask it first, so a refused move keeps
    // this modal open with the reason instead of closing as if it worked.
    const block = creditMoveBlock({
      move,
      jobs: state.jobs,
      payments: state.payments,
      taxRate: state.taxRate,
      creditMoves: state.creditMoves,
      closes: state.dayCloses,
    });
    if (block) {
      setProblem(creditMoveMessage(block, money));
      return;
    }
    // A refund dated in the past rewrites a day the shop has already counted,
    // so it must not happen without a word. The words come from the one rule in
    // `payments.ts`, which also names a count already taken on that day.
    if (mode === 'refund' && move.date < today()) {
      const note = pastDaySaveNote('refund', move.date, today(), {
        money,
        closes: state.dayCloses,
      });
      const confirmed = window.confirm(`${note}Refund ${money(move.amount)} on ${prettyDate(move.date)} anyway?`);
      if (!confirmed) return;
    }
    dispatch({ type: 'credit/move', move });
    onClose();
  }

  return (
    <Modal
      title={`${mode === 'transfer' ? 'Apply credit' : 'Refund credit'} · #${job.number}`}
      subtitle={customer?.name ?? 'Customer'}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <span className="muted">{money(totals.credit)} credit available</span>
          <div className="foot-actions">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} disabled={!valid || referenceMissing}>
              {mode === 'transfer' ? 'Apply credit' : 'Refund credit'}
            </Button>
          </div>
        </>
      }
    >
      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}

      <div className="backup-summary">
        <div>
          <span className="cell-sub">Credit available</span>
          <strong className="credit">{money(totals.credit)}</strong>
        </div>
        {mode === 'transfer' && target ? (
          <div>
            <span className="cell-sub">#{target.job.number} balance</span>
            <strong>{money(target.totals.balance)}</strong>
          </div>
        ) : null}
      </div>

      {mode === 'transfer' ? (
        targets.length === 0 ? (
          <p className="muted">No other open work order has a balance due.</p>
        ) : (
          <>
            <div className="form-grid">
              <Field label="Apply to work order">
                <select value={targetId} onChange={(event) => chooseTarget(event.target.value)}>
                  {targets.map((entry) => {
                    const owner = state.customers.find(
                      (candidate) => candidate.id === entry.job.customerId,
                    );
                    return (
                      <option key={entry.job.id} value={entry.job.id}>
                        #{entry.job.number} · {owner?.name ?? 'Customer'} ·{' '}
                        {money(entry.totals.balance)} due
                      </option>
                    );
                  })}
                </select>
              </Field>
              <Field label="Amount" hint={`Up to ${money(maxAmount)}`}>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setProblem(null);
                  }}
                  autoFocus
                />
              </Field>
            </div>
            <p className="muted">
              No cash changes hands. This job's credit is used up and the target's balance drops.
            </p>
          </>
        )
      ) : (
        <>
          <div className="form-grid cols-2">
            <Field
              label="Amount"
              hint={
                mode === 'refund'
                  ? `Enter the amount to pay out, up to ${money(maxAmount)}.`
                  : `Up to ${money(maxAmount)}`
              }
            >
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setProblem(null);
                }}
                autoFocus
              />
            </Field>
            <Field label="Refund method">
              <select
                value={method}
                onChange={(event) => {
                  setMethod(event.target.value as PaymentMethod);
                  setProblem(null);
                }}
              >
                {PAYMENT_METHODS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Reference"
              hint={
                needsReference
                  ? `Required for refunds of ${money(LARGE_REFUND)} or more.`
                  : 'Payout or receipt reference'
              }
            >
              <input
                value={reference}
                onChange={(event) => {
                  setReference(event.target.value);
                  setProblem(null);
                }}
                placeholder={needsReference ? 'Required' : 'Optional'}
                maxLength={60}
              />
            </Field>
            <Field label="Refund date">
              <input
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  setProblem(null);
                }}
              />
            </Field>
          </div>
          <p className="muted">
            The refund reduces the collections total on the date you choose.
          </p>
        </>
      )}
    </Modal>
  );
}
