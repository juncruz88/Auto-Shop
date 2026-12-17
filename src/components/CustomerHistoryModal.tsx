import { useShop } from '../store';
import type { Customer, Job } from '../types';
import { JOB_STATUS, plural, prettyDate, vehicleName } from '../lib/format';
import { buildCustomerHistory, type HistoryEntry } from '../lib/history';
import { Badge, Button, Empty, Modal } from './ui';

function JobRows({
  entries,
  money,
  onOpenJob,
}: {
  entries: HistoryEntry[];
  money: (value: number) => string;
  onOpenJob: (job: Job) => void;
}) {
  return (
    <ul className="rows wrap-lines stack-rows">
      {entries.map((entry) => {
        const meta = JOB_STATUS[entry.job.status];
        return (
          <li key={entry.job.id}>
            <button
              type="button"
              className="row row-button"
              aria-label={`Open work order ${entry.job.number}`}
              onClick={() => onOpenJob(entry.job)}
            >
              <span className="row-main">
                <span className="row-title">
                  <span className="job-num">#{entry.job.number}</span> · {entry.services}
                </span>
                <span className="row-sub">
                  {prettyDate(entry.date)}
                  {entry.job.technician ? ` · ${entry.job.technician}` : ''}
                </span>
              </span>
              <span className="row-side">
                <Badge tone={meta.tone}>{meta.label}</Badge>
                <span className="amount">{money(entry.total)}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function CustomerHistoryModal({
  customer,
  onOpenJob,
  onClose,
}: {
  customer: Customer;
  onOpenJob: (job: Job) => void;
  onClose: () => void;
}) {
  const { state, money } = useShop();
  const history = buildCustomerHistory(
    customer.id,
    state.vehicles,
    state.jobs,
    state.payments,
    state.taxRate,
  );
  const contact =
    [customer.phone, customer.email].filter(Boolean).join(' · ') || 'No contact details';

  return (
    <Modal
      title={`History · ${customer.name}`}
      subtitle={contact}
      onClose={onClose}
      size="lg"
      footer={
        <div className="foot-actions">
          <Button variant="ghost" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="cash-figures profit-figures">
        <div className="cash-figure">
          <span className="cell-sub">Work orders</span>
          <strong>{history.jobCount}</strong>
          <span className="muted">
            {history.openCount} open · {history.completedCount} completed
          </span>
        </div>
        <div className="cash-figure">
          <span className="cell-sub">Total billed</span>
          <strong>{money(history.total)}</strong>
          <span className="muted">Completed work orders, with tax</span>
        </div>
        <div className="cash-figure">
          <span className="cell-sub">Last visit</span>
          <strong>{history.lastVisit ? prettyDate(history.lastVisit) : 'No visits yet'}</strong>
          <span className="muted">Day the last work was finished</span>
        </div>
      </div>

      {history.vehicles.length === 0 && history.otherEntries.length === 0 ? (
        <Empty title="No history yet" text="Add a vehicle and a work order to start its history." />
      ) : null}

      {history.vehicles.map((entry) => (
        <section key={entry.vehicle.id}>
          <div className="section-head">
            <h3>{vehicleName(entry.vehicle)}</h3>
            <span className="muted">
              {entry.entries.length === 0
                ? 'No work orders yet'
                : `${plural(entry.entries.length, 'work order')} · ${entry.completed} completed · ${money(entry.total)} billed${
                    entry.lastVisit ? ` · last ${prettyDate(entry.lastVisit)}` : ''
                  }`}
            </span>
          </div>
          {entry.entries.length === 0 ? (
            <p className="muted">No work orders on file for this vehicle.</p>
          ) : (
            <JobRows entries={entry.entries} money={money} onOpenJob={onOpenJob} />
          )}
        </section>
      ))}

      {history.otherEntries.length > 0 ? (
        <section>
          <div className="section-head">
            <h3>Other work orders</h3>
            <span className="muted">Vehicle not on file</span>
          </div>
          <JobRows entries={history.otherEntries} money={money} onOpenJob={onOpenJob} />
        </section>
      ) : null}
    </Modal>
  );
}
