import { useState } from 'react';
import { useShop } from '../store';
import { prettyDate, plural, today } from '../lib/format';
import {
  PAYMENT_METHOD_LABEL,
  collectionDays,
  collectionsOn,
  jobPaymentTotals,
  paymentDeleteShortfall,
} from '../lib/payments';
import { isDayClosed } from '../lib/cashUp';
import { Badge, Button, Empty, PageHeader, Stat } from './ui';

export default function Payments() {
  const { state, dispatch, money } = useShop();
  const [date, setDate] = useState(today());

  const closed = isDayClosed(state.dayCloses, date);
  const summary = collectionsOn(state.payments, date, state.creditMoves);
  const days = collectionDays(state.payments, state.creditMoves).slice(0, 8);
  const refunds = state.creditMoves.filter((move) => move.kind === 'refund');
  const refundTotal = refunds.reduce((sum, move) => sum + move.amount, 0);
  const allTime = state.payments.reduce((sum, payment) => sum + payment.amount, 0) - refundTotal;
  const month = today().slice(0, 7);
  const monthPayments = state.payments.filter((payment) => payment.date.startsWith(month));
  const monthRefunds = refunds.filter((move) => move.date.startsWith(month));
  const monthTotal =
    monthPayments.reduce((sum, payment) => sum + payment.amount, 0) -
    monthRefunds.reduce((sum, move) => sum + move.amount, 0);

  const openJobs = state.jobs.filter((job) => job.status !== 'estimate');
  const balances = openJobs.map((job) => ({
    job,
    totals: jobPaymentTotals(job, state.payments, state.taxRate, state.creditMoves),
  }));
  const outstanding = balances.reduce(
    (sum, entry) => sum + Math.max(0, entry.totals.balance),
    0,
  );
  const owing = balances.filter((entry) => entry.totals.balance > 0).length;
  const average = summary.count > 0 ? summary.receiptTotal / summary.count : 0;

  return (
    <div className="page">
      <PageHeader
        title="Collections"
        subtitle={`${plural(state.payments.length, 'receipt')}${
          refunds.length > 0 ? ` · ${plural(refunds.length, 'refund')}` : ''
        } · ${money(allTime)} collected all time`}
        actions={
          <>
            <input
              className="search"
              type="date"
              value={date}
              aria-label="Collections date"
              onChange={(event) => setDate(event.target.value || today())}
            />
            <Button variant="secondary" onClick={() => setDate(today())}>
              Today
            </Button>
          </>
        }
      />

      <div className="stats">
        <Stat
          label={`Collected ${prettyDate(date)}`}
          value={money(summary.total)}
          hint={
            summary.refundCount > 0
              ? `${plural(summary.count, 'receipt')} · ${plural(summary.refundCount, 'refund')}`
              : plural(summary.count, 'receipt')
          }
        />
        <Stat
          label="Average receipt"
          value={money(average)}
          hint={summary.count > 0 ? 'On the selected day' : 'No receipts that day'}
        />
        <Stat
          label="Outstanding balance"
          value={money(outstanding)}
          hint={`${owing} work order${owing === 1 ? '' : 's'} with money due`}
        />
        <Stat
          label="This month"
          value={money(monthTotal)}
          hint={plural(monthPayments.length, 'receipt')}
        />
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>By payment method</h2>
            <span className="section-actions">
              <span className="muted">
                {prettyDate(date)}
                {summary.refundCount > 0 ? ` · ${money(summary.refundTotal)} refunded` : ''}
              </span>
              {closed ? <Badge tone="green">Day closed</Badge> : null}
            </span>
          </div>
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>Method</th>
                  <th className="right">Receipts</th>
                  <th className="right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {summary.byMethod.map((method) => (
                  <tr key={method.id}>
                    <td>{method.label}</td>
                    <td className="right">{method.count || <span className="muted">—</span>}</td>
                    <td className="right amount">{money(method.amount)}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Total</strong>
                  </td>
                  <td className="right">
                    <strong>{summary.count}</strong>
                  </td>
                  <td className="right amount">
                    <strong>{money(summary.total)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Recent days</h2>
            <span className="muted">Tap a day to review</span>
          </div>
          {days.length === 0 ? (
            <Empty title="No collections yet" text="Record a payment on a work order to start the ledger." />
          ) : (
            <ul className="rows">
              {days.map((day) => (
                <li key={day.date}>
                  <button
                    className="row row-button"
                    onClick={() => setDate(day.date)}
                    aria-label={`Show collections for ${prettyDate(day.date)}`}
                  >
                    <span className="row-main">
                      <span className="row-title">{prettyDate(day.date)}</span>
                      <span className="row-sub">
                        {plural(day.count, 'receipt')}
                        {day.refunds > 0 ? ` · ${plural(day.refunds, 'refund')}` : ''}
                        {isDayClosed(state.dayCloses, day.date) ? ' · closed' : ''}
                      </span>
                    </span>
                    <span className="row-side">
                      <span className="amount">{money(day.total)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Receipts and refunds on {prettyDate(date)}</h2>
          <span className="muted">{money(summary.total)}</span>
        </div>
        {closed ? (
          <p className="muted cash-locked-note">
            This day is closed in Cash-up. Reopen it there to add, edit or delete receipts.
          </p>
        ) : null}
        {summary.receipts.length === 0 && summary.refunds.length === 0 ? (
          <Empty
            title="No payments on this date"
            text="Pick another day, or record a payment from a work order."
          />
        ) : (
          <ul className="rows">
            {summary.receipts.map((payment) => {
              const job = state.jobs.find((entry) => entry.id === payment.jobId);
              const customer = job
                ? state.customers.find((entry) => entry.id === job.customerId)
                : undefined;
              return (
                <li key={payment.id} className="row">
                  <div className="row-main">
                    <span className="row-title">
                      {job ? `#${job.number} · ${customer?.name ?? 'Customer'}` : 'Deleted work order'}
                    </span>
                    <span className="row-sub">
                      {PAYMENT_METHOD_LABEL[payment.method]}
                      {payment.reference ? ` · ${payment.reference}` : ''}
                    </span>
                  </div>
                  <div className="row-side">
                    <span className="amount">{money(payment.amount)}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={closed}
                      title={
                        closed
                          ? 'This day is closed. Reopen it in Cash-up to change receipts.'
                          : undefined
                      }
                      onClick={() => {
                        if (job) {
                          const uncovered = paymentDeleteShortfall(
                            job,
                            state.payments,
                            payment,
                            state.taxRate,
                            state.creditMoves,
                          );
                          if (uncovered > 0) {
                            window.alert(
                              `This payment covers ${money(uncovered)} of credit that already moved off #${job.number}. Undo that credit move before deleting the payment.`,
                            );
                            return;
                          }
                        }
                        if (window.confirm(`Delete this ${money(payment.amount)} payment?`)) {
                          dispatch({ type: 'payment/delete', id: payment.id });
                        }
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              );
            })}
            {summary.refunds.map((move) => {
              const job = state.jobs.find((entry) => entry.id === move.fromJobId);
              const customer = job
                ? state.customers.find((entry) => entry.id === job.customerId)
                : undefined;
              return (
                <li key={move.id} className="row">
                  <div className="row-main">
                    <span className="row-title">
                      Refund ·{' '}
                      {job ? `#${job.number} · ${customer?.name ?? 'Customer'}` : 'Deleted work order'}
                    </span>
                    <span className="row-sub">
                      {PAYMENT_METHOD_LABEL[move.method ?? 'cash']}
                      {move.reference ? ` · ${move.reference}` : ''} · overpayment credit
                    </span>
                  </div>
                  <div className="row-side">
                    <span className="amount">-{money(move.amount)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
