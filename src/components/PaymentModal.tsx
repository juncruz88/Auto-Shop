import { useMemo, useState } from 'react';
import { useShop } from '../store';
import type { Job, PaymentMethod } from '../types';
import { prettyDate, today, uid } from '../lib/format';
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABEL,
  jobPaymentTotals,
  paymentsForJob,
} from '../lib/payments';
import { Button, Field, Modal } from './ui';

export default function PaymentModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const { state, dispatch, money } = useShop();
  const totals = useMemo(
    () => jobPaymentTotals(job, state.payments, state.taxRate),
    [job, state.payments, state.taxRate],
  );
  const receipts = paymentsForJob(state.payments, job.id);
  const customer = state.customers.find((entry) => entry.id === job.customerId);

  const [amount, setAmount] = useState(totals.balance > 0 ? totals.balance.toFixed(2) : '');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(today());

  const parsed = Number(amount);
  const valid = Number.isFinite(parsed) && parsed > 0;
  const overpay = valid && parsed - totals.balance > 0.004;

  function save() {
    if (!valid) return;
    dispatch({
      type: 'payment/add',
      payment: {
        id: uid(),
        jobId: job.id,
        amount: Math.round(parsed * 100) / 100,
        method,
        reference: reference.trim().slice(0, 60),
        date: date || today(),
        createdAt: new Date().toISOString(),
      },
    });
    onClose();
  }

  return (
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
            <Button onClick={save} disabled={!valid}>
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

      {overpay ? (
        <p className="muted">
          That is more than the {money(Math.max(0, totals.balance))} balance. The extra is kept as
          a credit on this work order.
        </p>
      ) : null}

      <div className="section-head">
        <h3>Recorded payments</h3>
        <span className="muted">{receipts.length} receipts</span>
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
                onClick={() => {
                  if (window.confirm(`Delete this ${money(payment.amount)} payment?`)) {
                    dispatch({ type: 'payment/delete', id: payment.id });
                  }
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
