import { useState } from 'react';
import type { ID } from '../types';
import { useShop } from '../store';
import { monthRange, prettyDate, prettyMonth, plural, today, weekRange } from '../lib/format';
import {
  PAYMENT_METHOD_LABEL,
  collectionDays,
  collectionsBetween,
  collectionsOn,
  creditHeld,
  creditJobs,
  jobPaymentTotals,
  pastDayDeleteNote,
  paymentDeleteShortfall,
  refundRows,
} from '../lib/payments';
import { isDayClosed } from '../lib/cashUp';
import { balanceText, customerDebts, type CustomerDebt } from '../lib/aging';
import { shareText } from '../lib/share';
import { periodProfit } from '../lib/profit';
import { periodSalesTax } from '../lib/salesTax';
import { saveCsvFile, salesCsv, salesCsvFilename, salesRows } from '../lib/salesCsv';
import {
  BIR_TAX_TYPES,
  birFilings,
  birQuarter,
  birSalesJournalCsv,
  birSalesJournalFilename,
  birSalesJournalRows,
  type BirTaxType,
} from '../lib/bir';
import {
  EXPENSE_CATEGORY_LABEL,
  expensesInPeriod,
  expensesNewestFirst,
  profitAfterExpenses,
} from '../lib/expenses';
import { Badge, Button, Empty, PageHeader, Stat } from './ui';
import { UndoBar, useUndo } from './UndoBar';
import JobModal from './JobModal';
import ExpenseModal from './ExpenseModal';

/** One period's receipts and refunds, by method, with a total row. */
function PeriodTable({
  title,
  totals,
  money,
}: {
  title: string;
  totals: ReturnType<typeof collectionsBetween>;
  money: (value: number) => string;
}) {
  return (
    <div role="group" aria-label={title} className="period-block">
      <div className="card-head head-stack">
        <h3>{title}</h3>
        <span className="muted">
          {prettyDate(totals.from)} – {prettyDate(totals.to)}
        </span>
      </div>
      <div className="table-wrap">
        <table className="table compact">
          <thead>
            <tr>
              <th>Method</th>
              <th className="right">Receipts</th>
              <th className="right refund-col">Refunds</th>
              <th className="right">Net</th>
            </tr>
          </thead>
          <tbody>
            {totals.byMethod.map((method) => (
              <tr key={method.id}>
                <td>
                  {method.label}
                  {method.refunds > 0 && (
                    <span className="phone-note">Refunds -{money(method.refunds)}</span>
                  )}
                </td>
                <td className="right amount">{money(method.receipts)}</td>
                <td className="right amount refund-col">
                  {method.refunds > 0 ? `-${money(method.refunds)}` : <span className="muted">—</span>}
                </td>
                <td className="right amount">{money(method.net)}</td>
              </tr>
            ))}
            <tr>
              <td>
                <strong>Total</strong>
                {totals.refunds > 0 && (
                  <span className="phone-note">Refunds -{money(totals.refunds)}</span>
                )}
              </td>
              <td className="right amount">
                <strong>{money(totals.receipts)}</strong>
              </td>
              <td className="right amount refund-col">
                <strong>
                  {totals.refunds > 0 ? `-${money(totals.refunds)}` : money(0)}
                </strong>
              </td>
              <td className="right amount">
                <strong>{money(totals.net)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Payments() {
  const { state, dispatch, money } = useShop();
  const [date, setDate] = useState(today());
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [openJobId, setOpenJobId] = useState<ID | null>(null);
  const [addingExpense, setAddingExpense] = useState(false);
  const [messageNote, setMessageNote] = useState('');
  const [salesNote, setSalesNote] = useState('');
  const [birMonth, setBirMonth] = useState(thisMonth);
  const [birTaxType, setBirTaxType] = useState<BirTaxType>('vat');
  const [birNote, setBirNote] = useState('');
  const { offer, offerUndo, clearUndo } = useUndo();

  const closed = isDayClosed(state.dayCloses, date);
  const held = creditHeld(state.jobs, state.payments, state.taxRate, state.creditMoves);
  const week = weekRange(today());
  const monthDays = monthRange(today());
  const weekTotals = collectionsBetween(
    state.payments,
    week.from,
    week.to,
    state.creditMoves,
  );
  const monthTotals = collectionsBetween(
    state.payments,
    monthDays.from,
    monthDays.to,
    state.creditMoves,
  );
  const summary = collectionsOn(state.payments, date, state.creditMoves);
  const weekProfit = periodProfit(state.jobs, state.payments, week.from, week.to);
  const monthProfit = periodProfit(state.jobs, state.payments, monthDays.from, monthDays.to);
  const allProfit = periodProfit(state.jobs, state.payments);
  const expenses = state.expenses ?? [];
  const expenseList = expensesNewestFirst(expenses);
  const weekExpenses = expensesInPeriod(expenses, week.from, week.to);
  const monthExpenses = expensesInPeriod(expenses, monthDays.from, monthDays.to);
  const allExpenses = expensesInPeriod(expenses);
  const taxDays = monthRange(`${month}-01`);
  const salesTax = periodSalesTax(
    state.jobs,
    state.payments,
    state.taxRate,
    taxDays.from,
    taxDays.to,
  );
  const birQ = birQuarter(birMonth);
  const birSalesTax = periodSalesTax(
    state.jobs,
    state.payments,
    state.taxRate,
    birQ.from,
    birQ.to,
  );
  const birForms = birFilings(birQ, birTaxType);
  const vatableSales = Math.round((birSalesTax.sales - birSalesTax.exemptSales) * 100) / 100;
  const percentageTax = Math.round(birSalesTax.sales * 0.03 * 100) / 100;
  // Older completed work orders have no completion day, so the report says how
  // their profit was dated.
  const undatedNote =
    allProfit.undated === 0
      ? null
      : allProfit.undated === 1
        ? '1 completed work order has no completion date. Its profit counts from the last day it took money, or the day it opened.'
        : `${allProfit.undated} completed work orders have no completion date. Their profit counts from the last day they took money, or the day they opened.`;
  const days = collectionDays(state.payments, state.creditMoves).slice(0, 8);
  const refunds = state.creditMoves.filter((move) => move.kind === 'refund');
  const refundTotal = refunds.reduce((sum, move) => sum + move.amount, 0);
  const allTime = state.payments.reduce((sum, payment) => sum + payment.amount, 0) - refundTotal;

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
  const debts = customerDebts(
    state.jobs,
    state.customers,
    state.payments,
    state.taxRate,
    state.creditMoves,
  );
  const owedTotal = debts.reduce((sum, debt) => sum + debt.due, 0);
  const credits = creditJobs(
    state.jobs,
    state.customers,
    state.payments,
    state.taxRate,
    state.creditMoves,
  );
  const refundList = refundRows(state.jobs, state.customers, state.creditMoves);
  const openJob = openJobId
    ? state.jobs.find((job) => job.id === openJobId) ?? null
    : null;
  const average = summary.count > 0 ? summary.receiptTotal / summary.count : 0;

  async function messageCustomer(debt: CustomerDebt) {
    const title = `Balance due — ${state.settings.shopName}`;
    const note = await shareText(title, balanceText(debt, state.settings.shopName, money));
    setMessageNote(note);
  }

  function downloadSales() {
    const rows = salesRows(
      state.jobs,
      state.customers,
      state.payments,
      state.taxRate,
      taxDays.from,
      taxDays.to,
    );
    const result = saveCsvFile(salesCsvFilename(state.settings.shopName, month), salesCsv(rows));
    setSalesNote(
      result === 'android'
        ? 'Choose a location — Downloads, Drive or an SD card.'
        : 'Sales file downloaded. Check your Downloads folder.',
    );
  }

  function downloadBirJournal() {
    const rows = birSalesJournalRows(
      state.jobs,
      state.customers,
      state.payments,
      state.taxRate,
      birQ.from,
      birQ.to,
      birTaxType,
    );
    const result = saveCsvFile(
      birSalesJournalFilename(state.settings.shopName, birQ),
      birSalesJournalCsv(rows),
    );
    setBirNote(
      result === 'android'
        ? 'Choose a location — Downloads, Drive or an SD card.'
        : 'BIR sales journal downloaded. Check your Downloads folder.',
    );
  }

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
          label="Credit held"
          value={money(held.total)}
          hint={`${held.count} work order${held.count === 1 ? '' : 's'} with credit to use or refund`}
        />
        <Stat
          label="This month"
          value={money(monthTotals.net)}
          hint={plural(monthTotals.receiptCount, 'receipt')}
        />
      </div>

      <section className="card">
        <div className="card-head head-stack">
          <h2>Who owes money</h2>
          <span className="muted">
            {debts.length > 0 ? `${money(owedTotal)} due in total` : 'No money due'} · oldest
            first
          </span>
        </div>
        {debts.length === 0 ? (
          <Empty
            title="No money owed"
            text="Every work order that is not an estimate is paid in full."
          />
        ) : (
          <>
            <ul className="rows wrap-lines">
              {debts.map((debt) => (
                <li key={debt.customerId} className="row debt-row">
                  <div className="row-main">
                    <span className="row-title">{debt.name}</span>
                    <span className="row-sub job-links">
                      {debt.jobs.map((job) => (
                        <button
                          key={job.id}
                          type="button"
                          className="job-link"
                          aria-label={`Open work order ${job.number} for ${debt.name}`}
                          onClick={() => setOpenJobId(job.id)}
                        >
                          #{job.number}
                        </button>
                      ))}
                    </span>
                    <span className="row-sub">since {prettyDate(debt.oldest)}</span>
                  </div>
                  <span className="row-side">
                    <Badge tone={debt.days >= 30 ? 'red' : 'amber'}>
                      {debt.days === 0
                        ? 'Today'
                        : `${debt.days} ${debt.days === 1 ? 'day' : 'days'}`}
                    </Badge>
                    <span className="amount">{money(debt.due)}</span>
                  </span>
                  <div className="debt-actions">
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`Message customer about ${debt.name}'s balance`}
                      onClick={() => void messageCustomer(debt)}
                    >
                      Message customer
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {messageNote ? (
              <p className="field-hint invoice-notice" role="status">
                {messageNote}
              </p>
            ) : null}
            <p className="muted profit-note">
              Each age counts from the day the work order was finished, or from the day it opened
              when it is still open. A part payment does not reset it.
            </p>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head head-stack">
          <h2>Credit to use or refund</h2>
          <span className="muted">
            {credits.length > 0 ? `${money(held.total)} held in total` : 'Nothing to refund'}
          </span>
        </div>
        {credits.length === 0 ? (
          <Empty
            title="No credit held"
            text="No customer has paid more than the work order total."
          />
        ) : (
          <>
            <ul className="rows wrap-lines">
              {credits.map((credit) => (
                <li key={credit.jobId} className="row">
                  <div className="row-main">
                    <span className="row-title">{credit.name}</span>
                    <span className="row-sub job-links">
                      <button
                        type="button"
                        className="job-link"
                        aria-label={`Open work order ${credit.number} for ${credit.name}`}
                        onClick={() => setOpenJobId(credit.jobId)}
                      >
                        #{credit.number}
                      </button>
                    </span>
                  </div>
                  <span className="row-side">
                    <span className="amount">{money(credit.credit)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted profit-note">
              Credit is money a customer paid over the work order total. Open the work order to use
              the credit on another work order, or to refund it.
            </p>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head head-stack">
          <h2>Refunds paid out</h2>
          <span className="muted">
            {refundList.length > 0 ? `${money(refundTotal)} paid in total` : 'Nothing paid back'}
          </span>
        </div>
        {refundList.length === 0 ? (
          <Empty
            title="No refunds yet"
            text="Open a work order that holds credit to refund it."
          />
        ) : (
          <>
            <ul className="rows wrap-lines">
              {refundList.map((refund) => (
                <li key={refund.moveId} className="row">
                  <div className="row-main">
                    <span className="row-title">{refund.name}</span>
                    <span className="row-sub job-links">
                      {refund.number === null ? (
                        <span className="muted">Work order deleted</span>
                      ) : (
                        <button
                          type="button"
                          className="job-link"
                          aria-label={`Open work order ${refund.number} for ${refund.name}`}
                          onClick={() => setOpenJobId(refund.jobId)}
                        >
                          #{refund.number}
                        </button>
                      )}
                    </span>
                    <span className="row-sub">
                      {prettyDate(refund.date)} · {PAYMENT_METHOD_LABEL[refund.method]}
                      {refund.reference ? ` · ${refund.reference}` : ''}
                    </span>
                  </div>
                  <span className="row-side">
                    <span className="amount">-{money(refund.amount)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted profit-note">
              A refund pays credit back to the customer. It comes off the Cash-up total for its
              day.
            </p>
          </>
        )}
      </section>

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
            <ul className="rows wrap-lines">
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
        <div className="card-head head-stack">
          <h2>Receipts by period</h2>
          <span className="muted">Check against bank and GCash records</span>
        </div>
        <div className="grid-2">
          <PeriodTable title="This week" totals={weekTotals} money={money} />
          <PeriodTable title="This month" totals={monthTotals} money={money} />
        </div>
      </section>

      <section className="card">
        <div className="card-head head-stack">
          <h2>Shop expenses</h2>
          <Button variant="secondary" size="sm" onClick={() => setAddingExpense(true)}>
            Add expense
          </Button>
        </div>
        {expenseList.length === 0 ? (
          <Empty
            title="No expenses yet"
            text="Add rent, bills or supplies to see profit after costs."
          />
        ) : (
          <>
            <ul className="rows wrap-lines">
              {expenseList.map((expense) => (
                <li key={expense.id} className="row">
                  <div className="row-main">
                    <span className="row-title">{expense.description}</span>
                    <span className="row-sub">
                      {prettyDate(expense.date)} · {EXPENSE_CATEGORY_LABEL[expense.category]}
                    </span>
                  </div>
                  <div className="row-side">
                    <span className="amount">{money(expense.amount)}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete expense ${expense.description}`}
                      onClick={() => {
                        if (window.confirm(`Delete this ${money(expense.amount)} expense?`)) {
                          dispatch({ type: 'expense/delete', id: expense.id });
                        }
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="muted profit-note">
              {money(allExpenses.total)} in total · {plural(allExpenses.count, 'expense')}.
              Expenses count only in the profit report. Cash-up totals use the day's receipts and
              refunds.
            </p>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head head-stack">
          <h2>Profit after expenses</h2>
          <span className="muted">Completed work orders, without tax, less shop expenses</span>
        </div>
        {allProfit.jobCount === 0 && allExpenses.count === 0 ? (
          <Empty
            title="No completed work orders yet"
            text="Mark a work order completed to count its profit here."
          />
        ) : (
          <>
            <div className="cash-figures profit-figures">
              {[
                { label: 'This week', profit: weekProfit, spent: weekExpenses },
                { label: 'This month', profit: monthProfit, spent: monthExpenses },
                { label: 'All time', profit: allProfit, spent: allExpenses },
              ].map((entry) => (
                <div className="cash-figure" key={entry.label}>
                  <span className="cell-sub">{entry.label}</span>
                  <strong>
                    {money(profitAfterExpenses(entry.profit.profit, entry.spent.total))}
                  </strong>
                  <span className="muted">
                    Billed {money(entry.profit.billed)} · cost {money(entry.profit.cost)}
                  </span>
                  <span className="muted">
                    Expenses {money(entry.spent.total)}
                    {entry.spent.count > 0 ? ` · ${plural(entry.spent.count, 'expense')}` : ''}
                  </span>
                </div>
              ))}
            </div>
            <p className="muted profit-note">
              Profit after expenses is what you billed without tax and after any senior or PWD
              discount, minus the cost on each line and shop expenses.{' '}
              {allProfit.jobCount === 0
                ? 'No work order is completed yet, so this is only the shop expenses.'
                : allProfit.costMissing > 0
                  ? `Add a cost to ${plural(allProfit.costMissing, 'line')} to make this figure exact.`
                  : 'Every line on a completed work order has a cost.'}
              {undatedNote ? ` ${undatedNote}` : ''}
            </p>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head head-stack">
          <h2>Sales and tax</h2>
          <span className="muted">Completed work orders</span>
        </div>
        <div className="month-pick">
          <input
            className="search"
            type="month"
            value={month}
            aria-label="Sales and tax month"
            onChange={(event) => {
              setMonth(event.target.value || thisMonth);
              setSalesNote('');
            }}
          />
          <Button
            variant="secondary"
            onClick={() => {
              setMonth(thisMonth);
              setSalesNote('');
            }}
          >
            This month
          </Button>
          {salesTax.jobCount > 0 ? (
            <Button variant="secondary" onClick={downloadSales}>
              Download CSV
            </Button>
          ) : null}
        </div>
        {salesNote ? (
          <p className="field-hint invoice-notice" role="status">
            {salesNote}
          </p>
        ) : null}
        {salesTax.jobCount === 0 ? (
          <Empty
            title="No completed work orders"
            text={`No work order was marked completed in ${prettyMonth(month)}.`}
          />
        ) : (
          <>
            <div className="cash-figures">
              <div className="cash-figure">
                <span className="cell-sub">Sales before tax</span>
                <strong>{money(salesTax.sales)}</strong>
                <span className="muted">
                  {salesTax.discounts > 0
                    ? `After ${money(salesTax.discounts)} discount`
                    : 'No discount given'}
                </span>
              </div>
              <div className="cash-figure">
                <span className="cell-sub">Tax collected</span>
                <strong>{money(salesTax.tax)}</strong>
                <span className="muted">
                  {salesTax.exemptSales > 0
                    ? `${money(salesTax.exemptSales)} sales exempt`
                    : "At each work order's rate"}
                </span>
              </div>
              <div className="cash-figure">
                <span className="cell-sub">Total with tax</span>
                <strong>{money(salesTax.total)}</strong>
                <span className="muted">{plural(salesTax.jobCount, 'work order')}</span>
              </div>
            </div>
            <p className="muted profit-note">
              Sales are labor and parts after any discount, without tax. Tax uses each work
              order's own rate. Work orders count by the day they were completed.
              {salesTax.undated > 0
                ? ' A work order with no completion date counts from the last day it took money, or from the day it opened.'
                : ''}
            </p>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head head-stack">
          <h2>BIR tax filing</h2>
          <span className="muted">Quarterly figures, forms and sales journal</span>
        </div>
        <div className="month-pick">
          <input
            className="search"
            type="month"
            value={birMonth}
            aria-label="BIR quarter month"
            onChange={(event) => {
              setBirMonth(event.target.value || thisMonth);
              setBirNote('');
            }}
          />
          <Button
            variant="secondary"
            onClick={() => {
              setBirMonth(thisMonth);
              setBirNote('');
            }}
          >
            This quarter
          </Button>
          <select
            className="search bir-tax-type"
            aria-label="BIR tax type"
            value={birTaxType}
            onChange={(event) => {
              setBirTaxType(event.target.value as BirTaxType);
              setBirNote('');
            }}
          >
            {BIR_TAX_TYPES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        {birNote ? (
          <p className="field-hint invoice-notice" role="status">
            {birNote}
          </p>
        ) : null}
        {birSalesTax.jobCount === 0 ? (
          <p className="muted">
            No completed work orders in {birQ.label}. A quarter with no sales still needs a return.
          </p>
        ) : (
          <div className="cash-figures">
            {birTaxType === 'vat' ? (
              <>
                <div className="cash-figure">
                  <span className="cell-sub">VATable sales</span>
                  <strong>{money(vatableSales)}</strong>
                  <span className="muted">After discounts, without VAT</span>
                </div>
                <div className="cash-figure">
                  <span className="cell-sub">Exempt sales</span>
                  <strong>{money(birSalesTax.exemptSales)}</strong>
                  <span className="muted">Work orders marked tax exempt</span>
                </div>
                <div className="cash-figure">
                  <span className="cell-sub">Output tax</span>
                  <strong>{money(birSalesTax.tax)}</strong>
                  <span className="muted">Before input tax and credits</span>
                </div>
              </>
            ) : birTaxType === 'percentage' ? (
              <>
                <div className="cash-figure">
                  <span className="cell-sub">Sales after discounts</span>
                  <strong>{money(birSalesTax.sales)}</strong>
                  <span className="muted">{money(birSalesTax.discounts)} discount given</span>
                </div>
                <div className="cash-figure">
                  <span className="cell-sub">Discounts</span>
                  <strong>{money(birSalesTax.discounts)}</strong>
                  <span className="muted">Senior and PWD discounts</span>
                </div>
                <div className="cash-figure">
                  <span className="cell-sub">3% percentage tax</span>
                  <strong>{money(percentageTax)}</strong>
                  <span className="muted">Estimate before credits</span>
                </div>
              </>
            ) : (
              <>
                <div className="cash-figure">
                  <span className="cell-sub">Gross sales</span>
                  <strong>{money(birSalesTax.sales + birSalesTax.discounts)}</strong>
                  <span className="muted">Before discounts</span>
                </div>
                <div className="cash-figure">
                  <span className="cell-sub">Discounts</span>
                  <strong>{money(birSalesTax.discounts)}</strong>
                  <span className="muted">Senior and PWD discounts</span>
                </div>
                <div className="cash-figure">
                  <span className="cell-sub">Sales after discounts</span>
                  <strong>{money(birSalesTax.sales)}</strong>
                  <span className="muted">8% income tax uses yearly sales</span>
                </div>
              </>
            )}
          </div>
        )}
        {birSalesTax.jobCount > 0 ? (
          <div className="settings-actions">
            <Button variant="secondary" onClick={downloadBirJournal}>
              Download BIR sales journal
            </Button>
          </div>
        ) : null}
        <p className="muted profit-note">
          Sales are labor and parts after any discount, without tax. Work orders count by the day
          they were completed, the same as the Sales and tax card. The sales journal uses the BIR
          columns: Date, Customer's TIN, Customer's Name, Address, Description,
          Reference/Document No., Amount, Discount, VAT Amount (Output Tax) and Net Sales.
        </p>
        <div className="section-head">
          <h3>Forms to file for {birQ.label}</h3>
        </div>
        <ul className="rows wrap-lines">
          {birForms.map((item) => (
            <li key={`${item.form}-${item.title}`} className="row">
              <div className="row-main">
                <span className="row-title">
                  {item.form} · {item.title}
                </span>
                <span className="row-sub">{item.due}</span>
                <span className="row-sub">{item.detail}</span>
              </div>
            </li>
          ))}
        </ul>
        <p className="muted profit-note">
          These figures help you and your accountant prepare BIR filings. They are not an official
          BIR e-filing or DAT file. Customer TIN is blank in the sales journal; add it for business
          buyers. For VAT, set the shop tax rate to 12%. For non-VAT, set it to 0% if invoices add
          no tax. Check the figures with your accountant before you file.
        </p>
      </section>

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
          <ul className="rows wrap-lines">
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
                        const note = pastDayDeleteNote('receipt', payment.date);
                        if (
                          window.confirm(`${note}Delete this ${money(payment.amount)} payment?`)
                        ) {
                          dispatch({ type: 'payment/delete', id: payment.id });
                          offerUndo(
                            `Receipt of ${money(payment.amount)}${job ? ` on #${job.number}` : ''} deleted.`,
                            () => {
                              if (isDayClosed(state.dayCloses, payment.date)) {
                                window.alert(
                                  `The receipt is dated ${prettyDate(payment.date)}, and that day is closed. Reopen it in Cash-up to put the receipt back.`,
                                );
                                return false;
                              }
                              const note = pastDayDeleteNote('receipt', payment.date);
                              if (
                                note &&
                                !window.confirm(
                                  `${note}Put this ${money(payment.amount)} receipt back?`,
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

      {openJob ? <JobModal job={openJob} onClose={() => setOpenJobId(null)} /> : null}

      {addingExpense ? <ExpenseModal onClose={() => setAddingExpense(false)} /> : null}

      <UndoBar
        offer={offer}
        onUndo={() => {
          if (offer?.run() === false) return;
          clearUndo();
        }}
        onDismiss={clearUndo}
      />
    </div>
  );
}
