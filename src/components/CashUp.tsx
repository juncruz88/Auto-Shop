import { useState } from 'react';
import { useShop } from '../store';
import { prettyDate, plural, today } from '../lib/format';
import {
  buildDayClose,
  cashVariance,
  closeOutText,
  dayCloseOn,
  expectedForDay,
  varianceLabel,
  varianceTone,
} from '../lib/cashUp';
import { shareText } from '../lib/share';
import { longDate } from '../lib/invoice';
import {
  OFF_DEVICE_DUE_DAYS,
  offDeviceHealth,
  readLastOffDeviceSave,
} from '../lib/backupHealth';
import type { DayClose, MoneyLogEntry } from '../types';
import { Badge, Button, Empty, Field, PageHeader, Stat, TypedConfirm } from './ui';

function closedAtLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

/** What the count on record says, in the words the reopen dialog reads out. */
function countedSentence(closed: DayClose, money: (value: number) => string): string {
  const counted = `This day was closed with ${money(closed.countedCash)} counted`;
  if (closed.variance === 0) return `${counted}, matching the expected cash.`;
  if (closed.variance > 0) return `${counted}, ${money(closed.variance)} over the expected cash.`;
  return `${counted}, ${money(-closed.variance)} short of the expected cash.`;
}

function logTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * How a money change reads on the day's list. A receipt adds money, a refund
 * takes it out, and a delete or an undo shows it the other way.
 */
function logAmount(entry: MoneyLogEntry, money: (value: number) => string): string | null {
  if (
    entry.kind === 'day-reopened' ||
    entry.kind === 'data-restored' ||
    entry.kind === 'data-reset'
  ) {
    return null;
  }
  if (entry.kind === 'day-closed') return `Counted ${money(entry.amount)}`;
  if (entry.kind === 'receipt') return `+${money(entry.amount)}`;
  return `-${money(entry.amount)}`;
}

export default function CashUp() {
  const { state, dispatch, money } = useShop();
  const [date, setDate] = useState(today());
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reopening, setReopening] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const expected = expectedForDay(state.payments, date, state.creditMoves);
  const closed = dayCloseOn(state.dayCloses, date);
  const earlierCounts = state.dayCloses.filter(
    (entry) => entry.date === date && entry.reopenedAt,
  );
  const closes = [...state.dayCloses].sort(
    (a, b) => b.date.localeCompare(a.date) || b.closedAt.localeCompare(a.closedAt),
  );
  const closedDayCount = new Set(state.dayCloses.map((entry) => entry.date)).size;
  const logEntries = (state.moneyLog ?? []).filter((entry) => entry.date === date).slice(0, 20);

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

  /**
   * A locked day is the shop's own record, so the lock also asks whether the
   * records have left the phone. A lost phone then cannot take the day with it.
   */
  function confirmBackup(): boolean {
    const health = offDeviceHealth(readLastOffDeviceSave());
    if (health.state === 'ok') return true;
    const question =
      health.state === 'never'
        ? `No copy of the shop records has been saved off this phone yet. Lock ${prettyDate(date)} anyway?`
        : `No copy of the shop records has been saved off this phone in the last ${OFF_DEVICE_DUE_DAYS} days. Lock ${prettyDate(date)} anyway?`;
    return window.confirm(question);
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
    if (!confirmBackup()) return;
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

  async function shareCloseOut(close: DayClose) {
    const result = await shareText(
      `Day close — ${longDate(close.date)} — ${state.settings.shopName}`,
      closeOutText(close, state.settings.shopName, money),
      'This phone cannot share. Copy the figures by hand.',
    );
    setNotice(result);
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
              {closed.reopenReason ? (
                <p className="cash-note">Reopened: {closed.reopenReason}</p>
              ) : null}
              {earlierCounts.map((entry) => (
                <p className="muted" key={entry.id}>
                  Earlier count: {money(entry.countedCash)} counted,{' '}
                  {varianceLabel(entry.variance, money).toLowerCase()}, reopened{' '}
                  {closedAtLabel(entry.reopenedAt!)}
                  {entry.reopenReason ? ` — ${entry.reopenReason}` : ''}.
                </p>
              ))}
              <p className="muted">
                Closed {closedAtLabel(closed.closedAt)}. Receipts and refunds dated this day can no
                longer be added, edited or deleted until the day is reopened.
              </p>
              <div className="settings-actions">
                <Button variant="secondary" onClick={() => void shareCloseOut(closed)}>
                  Share close-out
                </Button>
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
          <h2>Money changes on {prettyDate(date)}</h2>
          <span className="muted">{plural(logEntries.length, 'change')}</span>
        </div>
        {logEntries.length === 0 ? (
          <Empty
            title="No money changes recorded for this day yet"
            text="Each receipt, refund, credit move and day close is listed here as it happens."
          />
        ) : (
          <ul className="rows wrap-lines">
            {logEntries.map((entry) => {
              const amount = logAmount(entry, money);
              return (
                <li key={entry.id} className="row">
                  <div className="row-main">
                    <span className="row-title">{entry.detail}</span>
                    <span className="row-sub">
                      {logTime(entry.at)}
                      {entry.jobNumber ? ` · #${entry.jobNumber}` : ''}
                    </span>
                  </div>
                  {amount ? (
                    <div className="row-side">
                      <span className="amount">{amount}</span>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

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
          <ul className="rows wrap-lines">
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
                      {entry.reopenedAt
                        ? `Reopened${entry.reopenReason ? ` · ${entry.reopenReason}` : ''} · `
                        : ''}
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
          descriptionId="reopen-counted"
          onClose={() => setReopening(false)}
          onConfirm={() => {
            const reason = reopenReason.trim();
            if (!reason) return 'Say why you are reopening this day.';
            dispatch({ type: 'day/reopen', date: closed.date, reason });
            setNotice(`${prettyDate(closed.date)} is open again. Take a fresh count before locking it.`);
            setCounted('');
            setNote('');
            setReopenReason('');
            return null;
          }}
        >
          <div className="reopen-notes">
            <p className="muted" id="reopen-counted">
              {countedSentence(closed, money)}
            </p>
            <p className="muted">
              The counted cash and variance stay on record as they were taken. Lock the day again
              once you have recounted.
            </p>
          </div>
          <Field
            label="Why are you reopening this day?"
            hint="Required — the reason stays on the day's record."
          >
            <textarea
              rows={2}
              value={reopenReason}
              onChange={(event) => setReopenReason(event.target.value)}
              placeholder="e.g. A bank deposit was counted on the wrong day"
              maxLength={200}
            />
          </Field>
        </TypedConfirm>
      ) : null}
    </div>
  );
}
