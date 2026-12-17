import { useState } from 'react';
import { useShop } from '../store';
import type { Job, JobStatus } from '../types';
import {
  JOB_STATUS,
  JOB_STATUS_ORDER,
  jobTotals,
  plural,
  prettyDate,
  today,
  vehicleName,
} from '../lib/format';
import {
  jobDeletePastDaysNote,
  jobHeldMoney,
  jobPaymentTotals,
  type PaymentStatus,
} from '../lib/payments';
import { jobClosedDay, jobIncomingCredit } from '../lib/cashUp';
import {
  estimatesToFollowUp,
  followUpCounts,
  lastFollowUpText,
  waitingText,
} from '../lib/estimate';
import { comebackJobs, comebackLagText } from '../lib/comeback';
import { Badge, Button, Empty, PageHeader } from './ui';
import JobModal from './JobModal';
import PaymentModal from './PaymentModal';
import QuickSaleModal from './QuickSaleModal';
import FollowUpButtons from './FollowUpButtons';

const PAY_FLAG: Record<PaymentStatus, string> = {
  paid: 'Paid',
  partial: 'Partial',
  unpaid: 'Unpaid',
};

/** How many quotes the follow-up card shows before the chip filter takes over. */
const FOLLOW_UPS_SHOWN = 5;

function payFlagClass(status: PaymentStatus): string {
  return `paid-flag ${status}`;
}

export default function Jobs() {
  const { state, dispatch, money } = useShop();
  const [filter, setFilter] = useState<'all' | JobStatus>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Job | null>(null);
  const [repeating, setRepeating] = useState<Job | null>(null);
  const [creating, setCreating] = useState(false);
  const [quickSelling, setQuickSelling] = useState(false);
  const [paying, setPaying] = useState<Job | null>(null);

  /**
   * The delete erases receipts, refunds and credit moves, so Cash-up loses
   * them. The warning names each amount, and the delete only runs after the
   * user confirms it.
   */
  function deleteWarning(job: Job, held: ReturnType<typeof jobHeldMoney>): string {
    const lines = [
      `Work order #${job.number} still holds money.`,
      '',
      'Deleting it also erases these records from Cash-up:',
    ];
    if (held.receiptCount > 0) {
      lines.push(`• ${plural(held.receiptCount, 'receipt')}: ${money(held.receipts)}`);
    }
    if (held.refundCount > 0) {
      lines.push(`• ${plural(held.refundCount, 'refund')}: ${money(held.refunds)}`);
    }
    if (held.transferCount > 0) {
      lines.push(`• ${plural(held.transferCount, 'credit transfer')}: ${money(held.transfers)}`);
    }
    lines.push(
      '',
      'The Cash-up totals for those days will change. This cannot be undone.',
      '',
      `Delete work order #${job.number}?`,
    );
    return lines.join('\n');
  }

  function deleteJob(job: Job) {
    const closed = jobClosedDay(job.id, state.payments, state.creditMoves, state.dayCloses);
    if (closed) {
      window.alert(
        `Work order #${job.number} has money recorded on ${prettyDate(closed)}, which is closed in Cash-up. Reopen that day before deleting the work order.`,
      );
      return;
    }
    // Credit moved onto this job belongs to another job. Erasing it would
    // change that job's balance, so the move has to be undone first.
    const incoming = jobIncomingCredit(job.id, state.creditMoves, state.jobs);
    if (incoming) {
      window.alert(
        `Credit of ${money(incoming.move.amount)} from #${incoming.fromJobNumber} is on this work order. Undo that credit move in Payments before deleting it.`,
      );
      return;
    }
    const held = jobHeldMoney(job.id, state.payments, state.creditMoves);
    // Erasing a receipt dated in the past moves a Cash-up total the shop has
    // already counted, so the question names every such day first.
    const pastDays = jobDeletePastDaysNote(job.id, state.payments, state.creditMoves);
    const question = held.held
      ? `${pastDays}${deleteWarning(job, held)}`
      : `Delete work order #${job.number}?`;
    if (window.confirm(question)) {
      dispatch({ type: 'job/delete', id: job.id });
    }
  }

  const search = query.trim().toLowerCase();
  const jobs = [...state.jobs]
    .sort((a, b) => b.number - a.number)
    .filter((job) => (filter === 'all' ? true : job.status === filter))
    .filter((job) => {
      if (!search) return true;
      const customer = state.customers.find((c) => c.id === job.customerId)?.name ?? '';
      const vehicle = vehicleName(state.vehicles.find((v) => v.id === job.vehicleId));
      return `${job.number} ${customer} ${vehicle} ${job.technician}`.toLowerCase().includes(search);
    });

  const countFor = (status: JobStatus) =>
    state.jobs.filter((job) => job.status === status).length;

  // A quote the customer has not answered goes to the top of the page, so no
  // estimate is forgotten.
  const followUps = estimatesToFollowUp(state.jobs);
  const answers = followUpCounts(followUps);
  const answered = answers.yes + answers.no + answers.noAnswer;
  const lostQuotes = answers.no + answers.noAnswer;
  const answerParts = [
    answers.yes > 0 ? `${answers.yes} yes` : '',
    answers.no > 0 ? `${answers.no} no` : '',
    answers.noAnswer > 0 ? plural(answers.noAnswer, 'no answer') : '',
  ].filter(Boolean);
  const comebacks = comebackJobs(state.jobs);

  const openJobs = state.jobs.filter((job) => job.status !== 'completed');
  const outstanding = state.jobs
    .filter((job) => job.status !== 'estimate')
    .reduce(
      (sum, job) =>
        sum + Math.max(0, jobPaymentTotals(job, state.payments, state.taxRate, state.creditMoves).balance),
      0,
    );

  return (
    <div className="page">
      <PageHeader
        title="Work orders"
        subtitle={`${state.jobs.length} total · ${openJobs.length} open · ${money(outstanding)} outstanding`}
        actions={
          <>
            <input
              className="search"
              placeholder="Search job, customer or vehicle…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button variant="secondary" onClick={() => setQuickSelling(true)}>
              Quick sale
            </Button>
            <Button onClick={() => setCreating(true)}>New work order</Button>
          </>
        }
      />

      {comebacks.length > 0 ? (
        <section className="card">
          <div className="card-head head-stack">
            <h2>Comebacks</h2>
            <span className="muted">{plural(comebacks.length, 'comeback')} logged</span>
          </div>
          <ul className="rows wrap-lines stack-rows">
            {comebacks.map((job) => {
              const customer = state.customers.find((c) => c.id === job.customerId);
              const vehicle = state.vehicles.find((v) => v.id === job.vehicleId);
              const lag = comebackLagText(job);
              return (
                <li key={job.id}>
                  <button
                    className="row row-button"
                    onClick={() => setEditing(job)}
                    aria-label={`Open comeback #${job.number} for ${customer?.name ?? 'customer'}`}
                  >
                    <span className="row-main">
                      <span className="row-title">
                        <span className="job-num">#{job.number}</span>{' '}
                        {customer?.name ?? 'Customer'}
                      </span>
                      <span className="row-sub">
                        {vehicleName(vehicle)}
                        {vehicle?.plate ? ` · ${vehicle.plate}` : ''}
                      </span>
                      <span className="row-sub">{job.comeback?.note}</span>
                      {lag ? <span className="row-sub">{lag}</span> : null}
                    </span>
                    <span className="row-side">
                      <Badge tone="amber">Comeback</Badge>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {followUps.length > 0 ? (
        <section className="card">
          <div className="card-head head-stack">
            <h2>Estimates to follow up</h2>
            <span className="muted">{plural(followUps.length, 'quote')} still open</span>
          </div>
          <ul className="rows wrap-lines stack-rows">
            {followUps.slice(0, FOLLOW_UPS_SHOWN).map((job) => {
              const customer = state.customers.find((c) => c.id === job.customerId);
              const vehicle = state.vehicles.find((v) => v.id === job.vehicleId);
              const waiting = waitingText(job.createdAt);
              const lastAsked = lastFollowUpText(job);
              return (
                <li key={job.id} className="follow-up-row">
                  <button
                    className="row row-button"
                    onClick={() => setEditing(job)}
                    aria-label={`Open estimate #${job.number} for ${customer?.name ?? 'customer'}`}
                  >
                    <span className="row-main">
                      <span className="row-title">
                        <span className="job-num">#{job.number}</span>{' '}
                        {customer?.name ?? 'Customer'}
                      </span>
                      <span className="row-sub">
                        {vehicleName(vehicle)}
                        {vehicle?.plate ? ` · ${vehicle.plate}` : ''}
                      </span>
                      {lastAsked ? <span className="row-sub">{lastAsked}</span> : null}
                    </span>
                    <span className="row-side">
                      <span className="amount">{money(jobTotals(job, state.taxRate).total)}</span>
                      {waiting ? <Badge tone="slate">{waiting}</Badge> : null}
                    </span>
                  </button>
                  <FollowUpButtons job={job} />
                </li>
              );
            })}
          </ul>
          {answered > 0 ? (
            <p className="muted follow-up-summary">
              Last answers: {answerParts.join(' · ')}.{' '}
              {lostQuotes > 0
                ? `Lost: ${plural(lostQuotes, 'quote')} (no or no answer).`
                : 'Every answer was yes.'}
            </p>
          ) : null}
          {followUps.length > FOLLOW_UPS_SHOWN ? (
            <button className="link" onClick={() => setFilter('estimate')}>
              See all estimates
            </button>
          ) : null}
        </section>
      ) : null}

      <div className="chips">
        <button
          className={`chip${filter === 'all' ? ' active' : ''}`}
          onClick={() => setFilter('all')}
        >
          All <span className="count">{state.jobs.length}</span>
        </button>
        {JOB_STATUS_ORDER.map((status) => (
          <button
            key={status}
            className={`chip${filter === status ? ' active' : ''}`}
            onClick={() => setFilter(status)}
          >
            {JOB_STATUS[status].label} <span className="count">{countFor(status)}</span>
          </button>
        ))}
      </div>

      <section className="card">
        {jobs.length === 0 ? (
          <Empty
            title="No work orders here"
            text="Change the filter or start a new work order for a customer."
          />
        ) : (
          <>
            <div className="table-wrap desktop-only">
            <table className="table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Customer & vehicle</th>
                  <th>Status</th>
                  <th className="hide-sm">Technician</th>
                  <th>Promised</th>
                  <th className="right hide-sm">Total</th>
                  <th className="right">Balance</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => {
                  const meta = JOB_STATUS[job.status];
                  const totals = jobTotals(job, state.taxRate);
                  const pay = jobPaymentTotals(job, state.payments, state.taxRate, state.creditMoves);
                  const customer = state.customers.find((c) => c.id === job.customerId);
                  const vehicle = state.vehicles.find((v) => v.id === job.vehicleId);
                  const overdue = job.status !== 'completed' && job.promisedAt < today();
                  return (
                    <tr key={job.id}>
                      <td>
                        <span className="cell-title job-num">#{job.number}</span>
                        <span className="cell-sub">
                          {job.items.length} line items
                          {job.photos?.length ? ` · ${plural(job.photos.length, 'photo')}` : ''}
                        </span>
                      </td>
                      <td>
                        <span className="cell-title">{customer?.name ?? 'Customer'}</span>
                        <span className="cell-sub">
                          {vehicleName(vehicle)}
                          {vehicle?.plate ? ` · ${vehicle.plate}` : ''}
                        </span>
                      </td>
                      <td>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {pay.status !== 'unpaid' || job.status === 'completed' ? (
                          <span className={payFlagClass(pay.status)}>
                            {PAY_FLAG[pay.status]}
                            {pay.status === 'partial' ? ` · ${money(pay.balance)} due` : ''}
                          </span>
                        ) : null}
                      </td>
                      <td className="hide-sm">
                        {job.technician || <span className="muted">Unassigned</span>}
                      </td>
                      <td>
                        <span className={overdue ? 'overdue' : undefined}>
                          {prettyDate(job.promisedAt)}
                        </span>
                      </td>
                      <td className="right amount hide-sm">{money(totals.total)}</td>
                      <td className="right amount">
                        {pay.balance > 0 ? (
                          money(pay.balance)
                        ) : pay.credit > 0 ? (
                          <span className="credit">{money(pay.credit)} credit</span>
                        ) : (
                          <span className="muted">Settled</span>
                        )}
                      </td>
                      <td className="right">
                        <div className="actions">
                          {meta.next ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                dispatch({
                                  type: 'job/setStatus',
                                  id: job.id,
                                  status: meta.next as JobStatus,
                                })
                              }
                            >
                              {meta.action}
                            </Button>
                          ) : null}
                          {pay.balance > 0 ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setPaying(job)}
                            >
                              Record payment
                            </Button>
                          ) : pay.paid > 0 ? (
                            <Button variant="ghost" size="sm" onClick={() => setPaying(job)}>
                              Payments
                            </Button>
                          ) : null}
                          <Button variant="ghost" size="sm" onClick={() => setEditing(job)}>
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deleteJob(job)}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>

            <div className="mobile-cards wrap-lines">
              {jobs.map((job) => {
                const meta = JOB_STATUS[job.status];
                const totals = jobTotals(job, state.taxRate);
                const pay = jobPaymentTotals(job, state.payments, state.taxRate, state.creditMoves);
                const customer = state.customers.find((c) => c.id === job.customerId);
                const vehicle = state.vehicles.find((v) => v.id === job.vehicleId);
                const overdue = job.status !== 'completed' && job.promisedAt < today();
                return (
                  <article className="job-card" key={job.id}>
                    <div className="job-card-top">
                      <span className="job-num">#{job.number}</span>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      {pay.status !== 'unpaid' || job.status === 'completed' ? (
                        <span className={payFlagClass(pay.status)}>
                          {PAY_FLAG[pay.status]}
                        </span>
                      ) : null}
                      <span className="amount">{money(totals.total)}</span>
                    </div>
                    <div className="job-card-main">
                      <span className="row-title">{customer?.name ?? 'Customer'}</span>
                      <span className="row-sub">
                        {vehicleName(vehicle)}
                        {vehicle?.plate ? ` · ${vehicle.plate}` : ''}
                        {job.technician ? ` · ${job.technician}` : ''}
                      </span>
                      <span className={`row-sub${overdue ? ' overdue' : ''}`}>
                        Promised {prettyDate(job.promisedAt)}
                      </span>
                      {job.photos?.length ? (
                        <span className="row-sub">{plural(job.photos.length, 'photo')}</span>
                      ) : null}
                      <span className="row-sub">
                        {pay.balance > 0
                          ? `Balance ${money(pay.balance)} · paid ${money(pay.paid)}`
                          : pay.credit > 0
                            ? `Paid in full · ${money(pay.paid)} · ${money(pay.credit)} credit`
                            : `Paid in full · ${money(pay.paid)}`}
                      </span>
                    </div>
                    <div className="job-card-actions">
                      {meta.next ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            dispatch({
                              type: 'job/setStatus',
                              id: job.id,
                              status: meta.next as JobStatus,
                            })
                          }
                        >
                          {meta.action}
                        </Button>
                      ) : null}
                      {pay.balance > 0 ? (
                        <Button variant="secondary" size="sm" onClick={() => setPaying(job)}>
                          Record payment
                        </Button>
                      ) : pay.paid > 0 ? (
                        <Button variant="ghost" size="sm" onClick={() => setPaying(job)}>
                          Payments
                        </Button>
                      ) : null}
                      <Button variant="ghost" size="sm" onClick={() => setEditing(job)}>
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => deleteJob(job)}
                      >
                        Delete
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {creating || editing || repeating ? (
        <JobModal
          key={editing ? `edit-${editing.id}` : repeating ? `repeat-${repeating.id}` : 'new'}
          job={editing}
          repeatOf={repeating}
          onRepeat={(job) => {
            setCreating(false);
            setEditing(null);
            setRepeating(job);
          }}
          onClose={() => {
            setCreating(false);
            setEditing(null);
            setRepeating(null);
          }}
        />
      ) : null}

      {quickSelling ? <QuickSaleModal onClose={() => setQuickSelling(false)} /> : null}

      {paying ? <PaymentModal job={paying} onClose={() => setPaying(null)} /> : null}
    </div>
  );
}
