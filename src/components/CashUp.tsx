import { useState } from 'react';
import { useShop } from '../store';
import { prettyDate, plural, today } from '../lib/format';
import {
  buildDayClose,
  cashVariance,
  dayCloseOn,
  expectedForDay,
  varianceLabel,
  varianceTone,
} from '../lib/cashUp';
import { Badge, Button, Empty, Field, PageHeader, Stat, TypedConfirm } from './ui';

function closedAtLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function CashUp() {
  const { state, dispatch, money } = useShop();
  const [date, setDate] = useState(today());
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reopening, setReopening] = useState(false);

  const expected = expectedForDay(state.payments, date, state.creditMoves);
  const closed = dayCloseOn(state.dayCloses, date);
  const earlierCounts = state.dayCloses.filter(
    (entry) => entry.date === date && entry.reopenedAt,
  );
  const closes = [...state.dayCloses].sort(
    (a, b) => b.date.localeCompare(a.date) || b.closedAt.localeCompare(a.closedAt),
  );
  const closedDayCount = new Set(state.dayCloses.map((entry) => entry.date)).size;

  const countedValue = counted.trim() === '' ? Number.NaN : Number(counted);
  const countedValid = Number.isFinite(countedValue) && countedValue >= 0;
  const variance = countedValid ? cashVariance(countedValue, expected.cash) : 0;
  const tone = countedValid ? varianceTone(variance) : 'ok';
  const noteNeeded = countedValid && tone !== 'ok';

  function changeDate(next: string) {
    setDate(next || today());
    setCounted('');
    setNote('');
    setError('');
    setNotice('');
  }

  function lockDay() {
    setError('');
    if (!countedValid) {
      setError('Enter the cash you counted in the drawer.');
      return;
    }
    if (noteNeeded && !note.trim()) {
      setError('Add a note explaining the difference before closing the day.');
      return;
    }
    dispatch({
      type: 'day/close',
      close: buildDayClose({
        date,
        countedCash: countedValue,
        note,
        payments: state.payments,
        creditMoves: state.creditMoves,
      }),
    });
    setCounted('');
    setNote('');
    setNotice(`${prettyDate(date)} is closed. Its money is now locked.`);
  }

  return (
    <div className="page">
      <PageHeader
        title="Cash-up"
        subtitle="Count the drawer, compare it with the day's receipts, and close the day."
        actions={
          <>
            <input
              className="search"
              type="date"
              value={date}
              aria-label="Cash-up date"
              onChange={(event) => changeDate(event.target.value)}
            />
            <Button variant="secondary" onClick={() => changeDate(today())}>
              Today
            </Button>
          </>
        }
      />

      {notice ? (
        <p className="page-status" role="status">
          {notice}
        </p>
      ) : null}

      <div className="stats">
        <Stat
          label="Expected cash"
          value={money(expected.cash)}
          hint={`${plural(expected.receiptCount, 'receipt')}${
            expected.refundCount > 0 ? ` · ${plural(expected.refundCount, 'refund')}` : ''
          }`}
        />
        <Stat label="GCash" value={money(expected.gcash)} hint="Expected from GCash receipts" />
        <Stat label="Maya" value={money(expected.maya)} hint="Expected from Maya receipts" />
        <Stat
          label={`Collected ${prettyDate(date)}`}
          value={money(expected.total)}
          hint={
            expected.bank !== 0
              ? `${money(expected.bank)} of it by bank transfer`
              : 'All methods, after refunds'
          }
        />
      </div>

      <div className="grid-2">
        {closed ? (
          <section className="card">
            <div className="card-head">
              <h2>Closed day</h2>
              <Badge tone="green">Locked</Badge>
            </div>
            <div className="cash-detail">
              <div className="cash-figures">
                <div className="cash-figure">
                  <span className="cell-sub">Counted cash</span>
                  <strong>{money(closed.countedCash)}</strong>
                </div>
                <div className="cash-figure">
                  <span className="cell-sub">Expected cash</span>
                  <strong>{money(closed.expectedCash)}</strong>
                </div>
                <div className={`cash-figure ${varianceTone(closed.variance)}`}>
                  <span className="cell-sub">Difference</span>
                  <strong>{varianceLabel(closed.variance, money)}</strong>
                </div>
              </div>
              {closed.note ? (
                <p className="cash-note">{closed.note}</p>
              ) : (
                <p className="muted">The drawer matched. No difference was recorded.</p>
              )}
              {earlierCounts.map((entry) => (
                <p className="muted" key={entry.id}>
                  Earlier count: {money(entry.countedCash)} counted,{' '}
                  {varianceLabel(entry.variance, money).toLowerCase()}, reopened{' '}
                  {closedAtLabel(entry.reopenedAt!)}.
                </p>
              ))}
              <p className="muted">
                Closed {closedAtLabel(closed.closedAt)}. Receipts and refunds dated this day can no
                longer be added, edited or deleted until the day is reopened.
              </p>
              <div className="settings-actions">
                <Button variant="ghost" onClick={() => setReopening(true)}>
                  Reopen day
                </Button>
              </div>
            </div>
          </section>
        ) : (
          <section className="card">
            <div className="card-head">
              <h2>Count the drawer</h2>
              <span className="muted">{prettyDate(date)}</span>
            </div>
            <div className="cash-detail">
              <Field
                label="Cash counted"
                hint="Notes and coins in the drawer, after any cash refunds paid out."
              >
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={counted}
                  onChange={(event) => {
                    setCounted(event.target.value);
                    setError('');
                  }}
                  placeholder="0.00"
                />
              </Field>

              <div className={`cash-figure ${tone}`} role="status">
                <span className="cell-sub">Counted minus expected cash</span>
                <strong>{countedValid ? varianceLabel(variance, money) : '—'}</strong>
                <span className="muted">
                  Expected {money(expected.cash)} · GCash {money(expected.gcash)} · Maya{' '}
                  {money(expected.maya)}
                </span>
              </div>

              <Field
                label="Note"
                hint={
                  noteNeeded
                    ? 'Required — say what explains the difference.'
                    : 'Optional — anything worth remembering about this day.'
                }
              >
                <textarea
                  rows={3}
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value);
                    setError('');
                  }}
                  placeholder={
                    noteNeeded ? 'e.g. Paid the courier from the drawer' : 'Optional'
                  }
                  maxLength={300}
                />
              </Field>

              {error ? (
                <p className="form-error" role="alert">
                  {error}
                </p>
              ) : null}

              <div className="settings-actions">
                <Button onClick={lockDay} disabled={!countedValid}>
                  Lock the day
                </Button>
                <span className="muted">
                  Locking freezes every receipt and refund dated {prettyDate(date)}.
                </span>
              </div>
            </div>
          </section>
        )}

        <section className="card">
          <div className="card-head">
            <h2>Expected by method</h2>
            <span className="muted">{prettyDate(date)}</span>
          </div>
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>Method</th>
                  <th className="right">Expected</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Cash</td>
                  <td className="right amount">{money(expected.cash)}</td>
                </tr>
                <tr>
                  <td>GCash</td>
                  <td className="right amount">{money(expected.gcash)}</td>
                </tr>
                <tr>
                  <td>Maya</td>
                  <td className="right amount">{money(expected.maya)}</td>
                </tr>
                <tr>
                  <td>Bank transfer</td>
                  <td className="right amount">{money(expected.bank)}</td>
                </tr>
                <tr>
                  <td>
                    <strong>Total</strong>
                  </td>
                  <td className="right amount">
                    <strong>{money(expected.total)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted">
            From {plural(expected.receiptCount, 'receipt')} and{' '}
            {plural(expected.refundCount, 'refund')} dated {prettyDate(date)}.
          </p>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Closed days</h2>
          <span className="muted">{plural(closedDayCount, 'day')}</span>
        </div>
        {closes.length === 0 ? (
          <Empty
            title="No days closed yet"
            text="Count the drawer at the end of the day and lock it here."
          />
        ) : (
          <ul className="rows">
            {closes.slice(0, 12).map((entry) => (
              <li key={entry.id}>
                <button
                  className="row row-button"
                  onClick={() => changeDate(entry.date)}
                  aria-label={`Show cash-up for ${prettyDate(entry.date)}`}
                >
                  <span className="row-main">
                    <span className="row-title">{prettyDate(entry.date)}</span>
                    <span className="row-sub">
                      {entry.reopenedAt ? 'Reopened · ' : ''}
                      {entry.note || 'No difference noted'}
                    </span>
                  </span>
                  <span className="row-side">
                    <Badge tone={varianceTone(entry.variance) === 'ok' ? 'green' : 'amber'}>
                      {varianceLabel(entry.variance, money)}
                    </Badge>
                    <span className="amount">{money(entry.countedCash)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {reopening && closed ? (
        <TypedConfirm
          title="Reopen this day?"
          subtitle={`${prettyDate(closed.date)} will accept receipts and refunds again.`}
          phrase="REOPEN"
          confirmLabel="Reopen day"
          onClose={() => setReopening(false)}
          onConfirm={() => {
            dispatch({ type: 'day/reopen', date: closed.date });
            setNotice(`${prettyDate(closed.date)} is open again. Take a fresh count before locking it.`);
            setCounted('');
            setNote('');
            return null;
          }}
        >
          <p className="muted">
            The counted cash and variance stay on record as they were taken. Lock the day again
            once you have recounted.
          </p>
        </TypedConfirm>
      ) : null}
    </div>
  );
}
