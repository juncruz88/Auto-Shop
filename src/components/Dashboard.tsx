import { useState } from 'react';
import type { TabId } from '../types';
import { useShop } from '../store';
import { saveBackupFile } from '../lib/backup';
import { useBackupHealth } from '../lib/useBackupHealth';
import { JOB_STATUS, jobTotals, prettyTime, today, vehicleName } from '../lib/format';
import { collectionsOn, creditHeld, jobPaymentTotals } from '../lib/payments';
import { profitByMonth } from '../lib/profit';
import { Badge, Button, Empty, PageHeader, Stat } from './ui';
import ShopCostForm from './ShopCostForm';

const SINGLE_FILE = typeof __SINGLE_FILE__ !== 'undefined' && __SINGLE_FILE__;

export default function Dashboard({ navigate }: { navigate: (tab: TabId) => void }) {
  const { state, money } = useShop();
  const offDevice = useBackupHealth();
  const [savingBackup, setSavingBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const active = state.jobs
    .filter((job) => job.status !== 'completed')
    .sort((a, b) => b.number - a.number);
  const inBay = state.jobs.filter((job) => job.status === 'in-progress').length;
  const ready = state.jobs.filter((job) => job.status === 'ready').length;
  const billed = state.jobs.filter((job) => job.status !== 'estimate');
  const balances = billed.map((job) =>
    jobPaymentTotals(job, state.payments, state.taxRate, state.creditMoves),
  );
  const unpaid = balances.reduce((sum, entry) => sum + Math.max(0, entry.balance), 0);
  const owing = balances.filter((entry) => entry.balance > 0).length;
  const collected =
    state.payments.reduce((sum, payment) => sum + payment.amount, 0) -
    state.creditMoves
      .filter((move) => move.kind === 'refund')
      .reduce((sum, move) => sum + move.amount, 0);
  const todayCollections = collectionsOn(state.payments, today(), state.creditMoves);
  const held = creditHeld(state.jobs, state.payments, state.taxRate, state.creditMoves);
  const todays = state.appointments
    .filter((appt) => appt.date === today() && appt.status === 'scheduled')
    .sort((a, b) => a.time.localeCompare(b.time));
  const lowStock = state.items.filter(
    (item) => item.kind === 'part' && (item.stock ?? 0) <= (item.reorderAt ?? 0),
  );
  const profitRows = profitByMonth(state.jobs, today().slice(0, 7), state.shopCosts ?? []);

  async function saveOffDeviceBackup() {
    setSavingBackup(true);
    setBackupNotice('');
    try {
      const result = await saveBackupFile(state);
      if (result === 'android') {
        setBackupNotice('Choose where to keep the file — Drive, an SD card or a computer.');
      } else if (result === 'saved' || result === 'download') {
        setBackupNotice('Backup saved. Keep it somewhere other than this phone.');
      }
    } catch {
      setBackupNotice('Could not save a backup file. Try again from Settings.');
    } finally {
      setSavingBackup(false);
    }
  }

  const customerOf = (id: string) => state.customers.find((customer) => customer.id === id);
  const vehicleOf = (id: string) => state.vehicles.find((vehicle) => vehicle.id === id);

  return (
    <div className="page">
      <PageHeader
        title="Shop overview"
        subtitle={new Date().toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
        actions={
          <>
            {SINGLE_FILE ? null : (
              <a className="btn btn-secondary" href="/sheet-cleaner.html">
                Sheet cleaner
              </a>
            )}
            <Button onClick={() => navigate('jobs')}>Open work orders</Button>
          </>
        }
      />

      {offDevice.state === 'ok' ? null : (
        <section className="backup-alert" role="status">
          <div>
            <strong>This phone holds the only copy of the shop</strong>
            <span>
              {offDevice.summary} Save a copy to Google Drive, iCloud or a computer so a lost or
              wiped phone does not take the records with it.
            </span>
            {backupNotice ? <span className="backup-alert-note">{backupNotice}</span> : null}
          </div>
          <Button onClick={() => void saveOffDeviceBackup()} disabled={savingBackup}>
            {savingBackup ? 'Saving…' : 'Save backup'}
          </Button>
        </section>
      )}

      <div className="stats">
        <Stat
          label="Active work orders"
          value={String(active.length)}
          hint={`${inBay} in the bay · ${ready} ready for pickup`}
        />
        <Stat
          label="Unpaid balance"
          value={money(unpaid)}
          hint={`${owing} work order${owing === 1 ? '' : 's'} with money due`}
        />
        <Stat
          label="Credit held"
          value={money(held.total)}
          hint={`${held.count} work order${held.count === 1 ? '' : 's'} with credit to use or refund`}
        />
        <Stat
          label="Collected today"
          value={money(todayCollections.total)}
          hint={`${todayCollections.count} receipt${todayCollections.count === 1 ? '' : 's'} · ${money(collected)} all time`}
        />
        <Stat
          label="Appointments today"
          value={String(todays.length)}
          hint={
            lowStock.length > 0
              ? `${lowStock.length} part${lowStock.length === 1 ? '' : 's'} at reorder point`
              : 'Stock levels healthy'
          }
        />
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Active work orders</h2>
            <button className="link" onClick={() => navigate('jobs')}>
              View all
            </button>
          </div>
          {active.length === 0 ? (
            <Empty title="No open work orders" text="Create one to start tracking a repair." />
          ) : (
            <ul className="rows wrap-lines stack-rows">
              {active.slice(0, 6).map((job) => {
                const totals = jobTotals(job, state.taxRate);
                const meta = JOB_STATUS[job.status];
                return (
                  <li key={job.id}>
                    <button
                      className="row row-button"
                      onClick={() => navigate('jobs')}
                      aria-label={`Open work order #${job.number} for ${customerOf(job.customerId)?.name ?? 'customer'}`}
                    >
                      <span className="row-main">
                        <span className="row-title">
                          <span className="job-num">#{job.number}</span>{' '}
                          {customerOf(job.customerId)?.name ?? 'Customer'}
                        </span>
                        <span className="row-sub">
                          {vehicleName(vehicleOf(job.vehicleId))}
                          {job.technician ? ` · ${job.technician}` : ''}
                        </span>
                      </span>
                      <span className="row-side">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        <span className="amount">{money(totals.total)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="card-head">
              <h2>Today's schedule</h2>
              <button className="link" onClick={() => navigate('schedule')}>
                Open
              </button>
            </div>
            {todays.length === 0 ? (
              <Empty title="Nothing booked" text="The bays are open all day." />
            ) : (
              <ul className="rows wrap-lines">
                {todays.map((appt) => (
                  <li key={appt.id} className="row">
                    <div className="row-main">
                      <span className="row-title">{appt.service}</span>
                      <span className="row-sub">
                        {customerOf(appt.customerId)?.name ?? 'Customer'} ·{' '}
                        {vehicleName(vehicleOf(appt.vehicleId))}
                      </span>
                    </div>
                    <div className="row-side">
                      <span className="time-pill">{prettyTime(appt.time)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Parts to reorder</h2>
              <button className="link" onClick={() => navigate('inventory')}>
                Inventory
              </button>
            </div>
            {lowStock.length === 0 ? (
              <Empty title="Stock levels fine" text="Nothing at its reorder point." />
            ) : (
              <ul className="rows wrap-lines">
                {lowStock.map((part) => (
                  <li key={part.id} className="row">
                    <div className="row-main">
                      <span className="row-title">{part.name}</span>
                      <span className="row-sub">{part.sku ?? 'No SKU'}</span>
                    </div>
                    <div className="row-side">
                      <Badge tone="red">{part.stock ?? 0} left</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <section className="card profit-card">
        <div className="card-head">
          <h2>Profit by month</h2>
          <span className="muted">Labor and parts sales before tax, minus parts cost and shop costs</span>
        </div>
        <div className="table-wrap">
          <table className="table compact profit-table">
            <thead>
              <tr>
                <th>Month</th>
                <th className="right">Jobs</th>
                <th className="right">Revenue</th>
                <th className="right hide-sm">Parts cost</th>
                <th className="right hide-sm">Shop costs</th>
                <th className="right">Net profit</th>
                <th className="right hide-sm">Margin</th>
              </tr>
            </thead>
            <tbody>
              {profitRows.map((row) => (
                <tr key={row.month}>
                  <td>
                    <span className="cell-title">{row.label}</span>
                    {row.missingCostJobs > 0 ? (
                      <span className="cell-sub">
                        {row.missingCostJobs}{' '}
                        {row.missingCostJobs === 1 ? 'job needs' : 'jobs need'} a part cost
                      </span>
                    ) : null}
                  </td>
                  <td className="right">{row.jobCount}</td>
                  <td className="right amount">{money(row.revenue)}</td>
                  <td className="right amount hide-sm">{money(row.partsCost)}</td>
                  <td className="right amount hide-sm">
                    {row.shopCostsEntered ? (
                      money(row.shopCost)
                    ) : (
                      <span className="muted">Not entered</span>
                    )}
                  </td>
                  <td className="right amount">
                    {row.missingCostJobs > 0 ? (
                      <span className="muted">Cost missing</span>
                    ) : !row.shopCostsEntered ? (
                      <span className="muted">Add shop costs</span>
                    ) : (
                      money(row.netProfit)
                    )}
                  </td>
                  <td className="right hide-sm">
                    {row.missingCostJobs > 0 || !row.shopCostsEntered || row.revenue <= 0
                      ? '—'
                      : `${row.netMargin}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="profit-foot">
          Estimates are left out. Each work order counts in the month it was opened. Net profit is
          labor and parts sales before tax, minus parts cost and shop costs. Add the part cost on a
          work order and the shop costs for a month to see its real net profit.
        </p>
        <ShopCostForm />
      </section>
    </div>
  );
}
