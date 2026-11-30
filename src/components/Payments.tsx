import { useState } from 'react';
import { useShop } from '../store';
import { prettyDate, plural, today } from '../lib/format';
import {
  PAYMENT_METHOD_LABEL,
  collectionDays,
  collectionsOn,
  jobPaymentTotals,
} from '../lib/payments';
import { Button, Empty, PageHeader, Stat } from './ui';

export default function Payments() {
  const { state, dispatch, money } = useShop();
  const [date, setDate] = useState(today());

  const summary = collectionsOn(state.payments, date);
  const days = collectionDays(state.payments).slice(0, 8);
  const allTime = state.payments.reduce((sum, payment) => sum + payment.amount, 0);
  const month = today().slice(0, 7);
  const monthPayments = state.payments.filter((payment) => payment.date.startsWith(month));

  const openJobs = state.jobs.filter((job) => job.status !== 'estimate');
  const balances = openJobs.map((job) => ({
    job,
    totals: jobPaymentTotals(job, state.payments, state.taxRate),
  }));
  const outstanding = balances.reduce(
    (sum, entry) => sum + Math.max(0, entry.totals.balance),
    0,
  );
  const owing = balances.filter((entry) => entry.totals.balance > 0).length;
  const average = summary.count > 0 ? summary.total / summary.count : 0;

  return (
    <div className="page">
      <PageHeader
        title="Collections"
        subtitle={`${plural(state.payments.length, 'receipt')} · ${money(allTime)} collected all time`}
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
          hint={plural(summary.count, 'receipt')}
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
          value={money(monthPayments.reduce((sum, payment) => sum + payment.amount, 0))}
          hint={plural(monthPayments.length, 'receipt')}
        />
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>By payment method</h2>
            <span className="muted">{prettyDate(date)}</span>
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
                      <span className="row-sub">{plural(day.count, 'receipt')}</span>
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
          <h2>Receipts on {prettyDate(date)}</h2>
          <span className="muted">{money(summary.total)}</span>
        </div>
        {summary.receipts.length === 0 ? (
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
                      onClick={() => {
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
          </ul>
        )}
      </section>
    </div>
  );
}
