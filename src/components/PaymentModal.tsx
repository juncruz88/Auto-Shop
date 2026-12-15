import { useMemo, useState } from 'react';
import { useShop } from '../store';
import type { Job, PaymentMethod } from '../types';
import { plural, prettyDate, today, uid } from '../lib/format';
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABEL,
  creditMovesForJob,
  jobPaymentTotals,
  pastDayDeleteNote,
  pastDaySaveNote,
  paymentDeleteShortfall,
  paymentsForJob,
} from '../lib/payments';
import { isDayClosed } from '../lib/cashUp';
import { Button, Field, Modal } from './ui';
import { UndoBar, useUndo } from './UndoBar';
import CreditModal, { type CreditMode } from './CreditModal';

export default function PaymentModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const { state, dispatch, money } = useShop();
  const totals = useMemo(
    () => jobPaymentTotals(job, state.payments, state.taxRate, state.creditMoves),
    [job, state.payments, state.taxRate, state.creditMoves],
  );
  const receipts = paymentsForJob(state.payments, job.id);
  const moves = creditMovesForJob(state.creditMoves, job.id);
  const customer = state.customers.find((entry) => entry.id === job.customerId);
  const numberOf = (id?: string) =>
    state.jobs.find((entry) => entry.id === id)?.number ?? '?';

  const [amount, setAmount] = useState(totals.balance > 0 ? totals.balance.toFixed(2) : '');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(today());
  const [moving, setMoving] = useState<CreditMode | null>(null);
  const { offer, offerUndo, clearUndo } = useUndo();

  const closedDay = isDayClosed(state.dayCloses, date);

  const parsed = Number(amount);
  const valid = Number.isFinite(parsed) && parsed > 0;
  const overpay = valid && parsed - totals.balance > 0.004;

  function save() {
    if (!valid || closedDay) return;
    const paidOn = date || today();
    // A receipt dated in the past rewrites a day the shop has already counted,
    // so it must not happen without a word. The words come from the one rule in
    // `payments.ts`, which also names a count already taken on that day.
    if (paidOn < today()) {
      const note = pastDaySaveNote('receipt', paidOn, today(), {
        money,
        closes: state.dayCloses,
      });
      const confirmed = window.confirm(
        `${note}Record this ${money(Math.round(parsed * 100) / 100)} payment anyway?`,
      );
      if (!confirmed) return;
    }
    dispatch({
      type: 'payment/add',
      payment: {
        id: uid(),
        jobId: job.id,
        amount: Math.round(parsed * 100) / 100,
        method,
        reference: reference.trim().slice(0, 60),
        date: paidOn,
        createdAt: new Date().toISOString(),
      },
    });
    onClose();
  }

  return (
    <>
      <Modal
        title={`${totals.balance > 0 ? 'Payment' : 'Payments'} · #${job.number}`}
        subtitle={customer?.name ?? 'Customer'}
        onClose={onClose}
        size="md"
        footer={
          <>
            <span className="muted">
              {totals.balance > 0
                ? `${money(totals.balance)} still due`
                : totals.credit > 0
                  ? `Balance settled · ${money(totals.credit)} credit`
                  : 'Balance settled'}
            </span>
            <div className="foot-actions">
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={save} disabled={!valid || closedDay}>
                Record payment
              </Button>
            </div>
          </>
        }
      >
        <div className="backup-summary">
          <div>
            <span className="cell-sub">Job total</span>
            <strong>{money(totals.total)}</strong>
          </div>
          <div>
            <span className="cell-sub">Paid</span>
            <strong>{money(totals.paid)}</strong>
          </div>
          <div>
            <span className="cell-sub">{totals.credit > 0 ? 'Credit' : 'Balance'}</span>
            <strong className={totals.credit > 0 ? 'credit' : undefined}>
              {money(Math.abs(totals.balance))}
            </strong>
          </div>
        </div>

        {totals.credit > 0 ? (
          <div className="credit-callout">
            <div>
              <span className="cell-sub">Credit from overpayment</span>
              <strong className="credit">{money(totals.credit)}</strong>
              <span className="muted"> ready to apply or refund</span>
            </div>
            <div className="foot-actions">
              <Button variant="secondary" size="sm" onClick={() => setMoving('transfer')}>
                Apply to job
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setMoving('refund')}>
                Refund
              </Button>
            </div>
          </div>
        ) : null}

        <div className="form-grid cols-2">
          <Field label="Amount">
            <input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
              autoFocus
            />
          </Field>
          <Field label="Method">
            <select
              value={method}
              onChange={(event) => setMethod(event.target.value as PaymentMethod)}
            >
              {PAYMENT_METHODS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reference" hint="Receipt number, GCash or bank reference">
            <input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder={method === 'cash' ? 'Optional' : 'e.g. GC-8841203'}
              maxLength={60}
            />
          </Field>
          <Field label="Payment date">
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
        </div>

        {closedDay ? (
          <p className="form-error" role="alert">
            {prettyDate(date)} is closed in Cash-up. Reopen the day there to record a payment on
            it, or pick another date.
          </p>
        ) : null}

        {overpay ? (
          <p className="muted">
            That is more than the {money(Math.max(0, totals.balance))} balance. The extra is kept as
            a credit on this work order.
          </p>
        ) : null}

        <div className="section-head">
          <h3>Recorded payments</h3>
          <span className="muted">{plural(receipts.length, 'receipt')}</span>
        </div>

        {receipts.length === 0 ? (
          <p className="muted">Nothing recorded yet. This will be the first payment on the job.</p>
        ) : (
          <div className="line-items">
            {receipts.map((payment) => (
              <div className="line-item" key={payment.id}>
                <div className="line-main">
                  <span className="line-name">
                    {PAYMENT_METHOD_LABEL[payment.method]}
                    {payment.reference ? ` · ${payment.reference}` : ''}
                  </span>
                  <span className="line-meta">{prettyDate(payment.date)}</span>
                </div>
                <span className="line-total">{money(payment.amount)}</span>
                <button
                  className="icon-btn small"
                  aria-label={`Delete payment of ${money(payment.amount)}`}
                  disabled={isDayClosed(state.dayCloses, payment.date)}
                  title={
                    isDayClosed(state.dayCloses, payment.date)
                      ? 'This day is closed. Reopen it in Cash-up to change receipts.'
                      : undefined
                  }
                  onClick={() => {
                    const uncovered = paymentDeleteShortfall(
                      job,
                      state.payments,
                      payment,
                      state.taxRate,
                      state.creditMoves,
                    );
                    if (uncovered > 0) {
                      window.alert(
                        `This payment covers ${money(uncovered)} of credit that already moved off this work order. Undo that credit move before deleting the payment.`,
                      );
                      return;
                    }
                    const note = pastDayDeleteNote('receipt', payment.date);
                    if (
                      window.confirm(`${note}Delete this ${money(payment.amount)} payment?`)
                    ) {
                      dispatch({ type: 'payment/delete', id: payment.id });
                      offerUndo(
                        `Receipt of ${money(payment.amount)} on #${job.number} deleted.`,
                        () => {
                          if (isDayClosed(state.dayCloses, payment.date)) {
                            window.alert(
                              `The receipt is dated ${prettyDate(payment.date)}, and that day is closed. Reopen it in Cash-up to put the receipt back.`,
                            );
                            return false;
                          }
                          const back = pastDayDeleteNote('receipt', payment.date);
                          if (
                            back &&
                            !window.confirm(
                              `${back}Put this ${money(payment.amount)} receipt back?`,
                            )
                          ) {
                            return false;
                          }
                          dispatch({ type: 'payment/add', payment });
                        },
                      );
                    }
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        {moves.length > 0 ? (
          <>
            <div className="section-head">
              <h3>Credit activity</h3>
              <span className="muted">
                {totals.credit > 0 ? `${money(totals.credit)} left` : 'Fully used'}
              </span>
            </div>
            <div className="line-items">
              {moves.map((move) => {
                const incoming = move.toJobId === job.id;
                const label =
                  move.kind === 'refund'
                    ? `Refund · ${PAYMENT_METHOD_LABEL[move.method ?? 'cash']}`
                    : incoming
                      ? `Credit from #${numberOf(move.fromJobId)}`
                      : `Credit applied to #${numberOf(move.toJobId)}`;
                return (
                  <div className="line-item" key={move.id}>
                    <div className="line-main">
                      <span className="line-name">{label}</span>
                      <span className="line-meta">
                        {prettyDate(move.date)}
                        {move.reference ? ` · ${move.reference}` : ''}
                      </span>
                    </div>
                    <span className={incoming ? 'line-total credit' : 'line-total'}>
                      {incoming ? '+' : '-'}
                      {money(move.amount)}
                    </span>
                    {move.fromJobId === job.id ? (
                      <button
                        className="icon-btn small"
                        aria-label={`Undo credit move of ${money(move.amount)}`}
                        disabled={isDayClosed(state.dayCloses, move.date)}
                        title={
                          isDayClosed(state.dayCloses, move.date)
                            ? 'This day is closed. Reopen it in Cash-up to change refunds.'
                            : undefined
                        }
                        onClick={() => {
                          const question =
                            move.kind === 'refund'
                              ? `${pastDayDeleteNote('refund', move.date)}Undo this ${money(move.amount)} refund? The credit returns to this work order, and the Cash-up total for ${prettyDate(move.date)} will change. This cannot be undone.`
                              : `Undo this ${money(move.amount)} credit move? The credit returns to this work order.`;
                          if (window.confirm(question)) {
                            dispatch({ type: 'credit/delete', id: move.id });
                            offerUndo(
                              `${move.kind === 'refund' ? 'Refund' : 'Credit move'} of ${money(move.amount)} undone.`,
                              () => {
                                if (isDayClosed(state.dayCloses, move.date)) {
                                  window.alert(
                                    `The ${move.kind === 'refund' ? 'refund' : 'credit move'} is dated ${prettyDate(move.date)}, and that day is closed. Reopen it in Cash-up to put it back.`,
                                  );
                                  return false;
                                }
                                // Only a refund is cash on a day's Cash-up. A
                                // credit move between jobs is not.
                                const back =
                                  move.kind === 'refund'
                                    ? pastDayDeleteNote('refund', move.date)
                                    : '';
                                if (
                                  back &&
                                  !window.confirm(
                                    `${back}Put this ${money(move.amount)} ${move.kind === 'refund' ? 'refund' : 'credit move'} back?`,
                                  )
                                ) {
                                  return false;
                                }
                                dispatch({ type: 'credit/move', move });
                              },
                            );
                          }
                        }}
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </>
        ) : null}
      </Modal>

      {moving ? (
        <CreditModal job={job} mode={moving} onClose={() => setMoving(null)} />
      ) : null}

      <UndoBar
        offer={offer}
        onUndo={() => {
          if (offer?.run() === false) return;
          clearUndo();
        }}
        onDismiss={clearUndo}
      />
    </>
  );
}
