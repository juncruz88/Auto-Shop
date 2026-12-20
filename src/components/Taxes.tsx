import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TaxFilingMark, TaxProfile, TaxRegime } from '../types';
import { useShop } from '../store';
import { today, uid } from '../lib/format';
import {
  buildTaxReturns,
  buildTaxSheet,
  longDate,
  peso,
  taxProfileOf,
  taxSheetHtml,
  type TaxReturnEntry,
  type TaxSheet,
} from '../lib/tax';
import { Badge, Button, Empty, Field, Modal, PageHeader, Stat } from './ui';

const REGIME_OPTIONS: { id: TaxRegime; label: string }[] = [
  { id: 'non-vat-graduated', label: 'Non-VAT — graduated income tax + 3% percentage tax' },
  { id: 'non-vat-8', label: 'Non-VAT — 8% income tax (replaces percentage tax)' },
  { id: 'vat', label: 'VAT-registered — 12% VAT + income tax' },
];

function androidPrint(html: string): boolean {
  const bridge = (window as Window & { AndroidApp?: { printInvoice?: (html: string) => void } })
    .AndroidApp;
  if (!bridge?.printInvoice) return false;
  bridge.printInvoice(html);
  return true;
}

function statusBadge(entry: TaxReturnEntry) {
  if (entry.status === 'filed') return <Badge tone="green">Filed</Badge>;
  if (entry.status === 'overdue') return <Badge tone="red">Overdue</Badge>;
  if (entry.status === 'due') {
    return (
      <Badge tone="amber">
        {entry.daysLeft === 0
          ? 'Due today'
          : `Due in ${entry.daysLeft} day${entry.daysLeft === 1 ? '' : 's'}`}
      </Badge>
    );
  }
  return <Badge tone="slate">Upcoming</Badge>;
}

/** The filing sheet, on screen and on paper. The same sheet a print dialog prints. */
function TaxPaper({ sheet, money }: { sheet: TaxSheet; money: (value: number) => string }) {
  return (
    <div className="tax-paper">
      <div className="tax-head">
        <div>
          <span className="tax-kicker">BIR filing worksheet</span>
          <h3>BIR Form {sheet.form}</h3>
          <p>{sheet.title}</p>
        </div>
        <div className="tax-meta">
          <span>Tax period</span>
          <b>{sheet.periodLabel}</b>
          <em>{sheet.rangeLabel}</em>
          <span>Due date</span>
          <b>{sheet.dueLabel}</b>
        </div>
      </div>

      <p className="tax-notice">
        Filing worksheet only. This is not an official BIR form. Copy the figures into eBIRForms
        or give this sheet to your bookkeeper.
      </p>

      <div className="tax-party">
        <div>
          <span>Registered name</span>
          <b>{sheet.taxpayerName}</b>
        </div>
        <div>
          <span>TIN</span>
          <b>{sheet.tin || '—'}</b>
        </div>
        <div>
          <span>RDO</span>
          <b>{sheet.rdo || '—'}</b>
        </div>
        <div>
          <span>Registered address</span>
          <b>{sheet.address || '—'}</b>
        </div>
      </div>

      <div className="tax-lines">
        {sheet.lines.map((line, index) => (
          <div className={`tax-line${line.strong ? ' strong' : ''}`} key={index}>
            <span className="tax-line-main">
              <span>{line.label}</span>
              {line.detail ? <em>{line.detail}</em> : null}
            </span>
            {line.amount === null ? (
              <span className="tax-fill" aria-label="Blank line to fill in by hand" />
            ) : (
              <b>{money(line.amount)}</b>
            )}
          </div>
        ))}
      </div>

      {sheet.warning ? <p className="tax-warning">{sheet.warning}</p> : null}

      {sheet.filed ? (
        <p className="tax-filed">
          Marked filed {longDate(sheet.filed.filedOn)}
          {sheet.filed.reference ? ` · Ref. ${sheet.filed.reference}` : ''} · Paid{' '}
          {money(sheet.filed.amount)}
          {sheet.filed.note ? ` · ${sheet.filed.note}` : ''}
        </p>
      ) : null}

      <div className="tax-notes">
        <h4>Before you file</h4>
        <ul>
          {sheet.notes.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ProfileModal({
  initial,
  onSave,
  onClose,
}: {
  initial: TaxProfile;
  onSave: (profile: TaxProfile) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<TaxProfile>(initial);
  const patch = (value: Partial<TaxProfile>) => setForm((prev) => ({ ...prev, ...value }));

  return (
    <Modal
      title="BIR details"
      subtitle="Printed at the top of each filing sheet. Saved on this device."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(form)}>Save BIR details</Button>
        </>
      }
    >
      <div className="form-grid cols-2">
        <Field
          label="Registered name"
          className="span-2"
          hint="Use the name on your BIR Certificate of Registration."
        >
          <input
            value={form.registeredName}
            maxLength={80}
            onChange={(event) => patch({ registeredName: event.target.value })}
            placeholder="Shop name"
          />
        </Field>
        <Field label="TIN">
          <input
            value={form.tin}
            maxLength={20}
            onChange={(event) => patch({ tin: event.target.value })}
            placeholder="000-000-000-00000"
          />
        </Field>
        <Field label="RDO code">
          <input
            value={form.rdo}
            maxLength={8}
            onChange={(event) => patch({ rdo: event.target.value })}
            placeholder="049"
          />
        </Field>
        <Field label="Registered address" className="span-2">
          <input
            value={form.address}
            maxLength={200}
            onChange={(event) => patch({ address: event.target.value })}
            placeholder="Street, barangay, city"
          />
        </Field>
        <Field
          label="Tax type"
          className="span-2"
          hint="Choose what your BIR Certificate of Registration (Form 2303) shows."
        >
          <select
            value={form.regime}
            onChange={(event) => patch({ regime: event.target.value as TaxRegime })}
          >
            {REGIME_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="field span-2">
          <span className="field-label">Other filings</span>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.hasEmployees}
              onChange={(event) => patch({ hasEmployees: event.target.checked })}
            />
            <span>I have employees (file 1601-C each month and 1604-C each year)</span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.withholdsExpanded}
              onChange={(event) => patch({ withholdsExpanded: event.target.checked })}
            />
            <span>
              I pay rent or professional fees and withhold expanded tax (0619-E, 1601-EQ, 1604-E)
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.mixedIncome}
              onChange={(event) => patch({ mixedIncome: event.target.checked })}
            />
            <span>I also earn a salary from another job (mixed income)</span>
          </label>
          {form.regime === 'vat' ? (
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.vatInclusive}
                onChange={(event) => patch({ vatInclusive: event.target.checked })}
              />
              <span>Prices recorded in the app include 12% VAT</span>
            </label>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

function FiledModal({
  entry,
  onSave,
  onClose,
}: {
  entry: TaxReturnEntry;
  onSave: (mark: TaxFilingMark) => void;
  onClose: () => void;
}) {
  const [filedOn, setFiledOn] = useState(today());
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState(entry.amount === null ? '' : String(entry.amount));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  function save() {
    if (!filedOn) {
      setError('Enter the day you filed.');
      return;
    }
    const value = amount.trim() === '' ? 0 : Number(amount);
    if (!Number.isFinite(value) || value < 0) {
      setError('Enter the amount you paid, or leave it blank for 0.');
      return;
    }
    onSave({
      id: uid(),
      form: entry.form,
      year: entry.year,
      period: entry.period,
      filedOn,
      reference: reference.trim(),
      amount: Math.round(value * 100) / 100,
      note: note.trim(),
    });
  }

  return (
    <Modal
      title={`Mark ${entry.form} as filed`}
      subtitle={`${entry.title} · ${entry.periodLabel}`}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save filing</Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Filed on">
          <input type="date" value={filedOn} onChange={(event) => setFiledOn(event.target.value)} />
        </Field>
        <Field
          label="Reference no."
          hint="eBIRForms confirmation or payment reference. Leave it blank if you do not have one."
        >
          <input
            value={reference}
            maxLength={60}
            onChange={(event) => setReference(event.target.value)}
            placeholder="e.g. EB-2026-000123"
          />
        </Field>
        <Field
          label="Amount paid (PHP)"
          hint={
            entry.amount === null
              ? 'The app has no amount for this return. Enter what you paid, or 0.'
              : `The estimate on the sheet is ${peso(entry.amount)}.`
          }
        >
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>
        <Field label="Note (optional)">
          <input
            value={note}
            maxLength={240}
            onChange={(event) => setNote(event.target.value)}
            placeholder="e.g. Paid at Landbank"
          />
        </Field>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}

export default function Taxes() {
  const { state, dispatch } = useShop();
  const profile = taxProfileOf(state);
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [filter, setFilter] = useState<'open' | 'filed' | 'all'>('open');
  const [notice, setNotice] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);

  const years = useMemo(() => {
    const set = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
    (state.payments ?? []).forEach((payment) => {
      const value = Number(payment.date.slice(0, 4));
      if (value >= 2000 && value <= 2200) set.add(value);
    });
    (state.taxFilings ?? []).forEach((mark) => set.add(mark.year));
    return [...set].sort((a, b) => b - a);
  }, [state.payments, state.taxFilings, currentYear]);

  const entries = useMemo(() => buildTaxReturns(state, year), [state, year]);
  const filedList = entries.filter((entry) => entry.filed);
  const openList = entries.filter((entry) => !entry.filed);
  const shown = filter === 'open' ? openList : filter === 'filed' ? filedList : entries;
  const next = openList[0];
  const estimated = entries.reduce((sum, entry) => sum + (entry.amount ?? 0), 0);
  const warning = entries.find((entry) => entry.warning)?.warning ?? '';
  const active = entries.find((entry) => entry.key === openKey) ?? null;
  const sheet = active ? buildTaxSheet(state, year, active.key) : null;

  function closeSheet() {
    setOpenKey(null);
    setMarking(false);
  }

  function saveFiling(mark: TaxFilingMark) {
    dispatch({ type: 'tax/file', mark });
    setMarking(false);
    setNotice(`BIR Form ${mark.form} for ${active?.periodLabel ?? mark.year} marked as filed.`);
  }

  function removeFiling() {
    if (!active?.filed) return;
    const ok = window.confirm(
      `Remove the filed mark for BIR Form ${active.form} (${active.periodLabel})?`,
    );
    if (!ok) return;
    dispatch({ type: 'tax/unfile', id: active.filed.id });
    setNotice(`Filed mark removed for BIR Form ${active.form}.`);
  }

  function printSheet(sheet: TaxSheet) {
    if (androidPrint(taxSheetHtml(sheet, peso))) return;
    window.print();
  }

  const emptyText =
    filter === 'filed'
      ? { title: 'No returns marked filed yet', text: 'Open a return and mark it filed after you file it.' }
      : { title: `Every return for ${year} is filed`, text: 'Check the Filed tab to see them.' };

  const nextHint = next
    ? `${next.periodLabel} · due ${longDate(next.due)}${
        next.status === 'overdue' ? ' · overdue' : next.daysLeft === 0 ? ' · due today' : ''
      }`
    : 'No open returns';

  return (
    <div className="page">
      <PageHeader
        title="BIR taxes"
        subtitle={`Returns to file for ${year} and a filing sheet for each one.`}
        actions={
          <>
            <select
              className="tax-year"
              aria-label="Tax year"
              value={year}
              onChange={(event) => {
                setYear(Number(event.target.value));
                closeSheet();
              }}
            >
              {years.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
            <Button onClick={() => setEditingProfile(true)}>BIR details</Button>
          </>
        }
      />

      {notice ? (
        <p className="page-status" role="status">
          {notice}
        </p>
      ) : null}

      {profile.tin.trim() === '' || profile.rdo.trim() === '' ? (
        <div className="banner tax-setup">
          <span>Add your TIN and RDO once. They print at the top of every filing sheet.</span>
          <Button variant="secondary" size="sm" onClick={() => setEditingProfile(true)}>
            Add BIR details
          </Button>
        </div>
      ) : null}

      {warning ? (
        <div className="banner tax-alert" role="status">
          {warning}
        </div>
      ) : null}

      <div className="stats">
        <Stat label="Next due" value={next ? next.form : 'None'} hint={nextHint} />
        <Stat
          label={`Estimated tax for ${year}`}
          value={peso(estimated)}
          hint={
            profile.regime === 'vat'
              ? 'Income tax and output VAT, before input VAT'
              : 'From receipts recorded in the app'
          }
        />
        <Stat
          label="Returns marked filed"
          value={`${filedList.length} of ${entries.length}`}
          hint={`BIR returns for ${year}`}
        />
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Returns for {year}</h2>
          <span className="muted">Regular BIR deadlines</span>
        </div>
        <div className="chips tax-chips" role="group" aria-label="Filter returns">
          <button
            type="button"
            className={`chip${filter === 'open' ? ' active' : ''}`}
            onClick={() => setFilter('open')}
          >
            To file <span className="count">{openList.length}</span>
          </button>
          <button
            type="button"
            className={`chip${filter === 'filed' ? ' active' : ''}`}
            onClick={() => setFilter('filed')}
          >
            Filed <span className="count">{filedList.length}</span>
          </button>
          <button
            type="button"
            className={`chip${filter === 'all' ? ' active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All <span className="count">{entries.length}</span>
          </button>
        </div>

        {shown.length === 0 ? (
          <Empty title={emptyText.title} text={emptyText.text} />
        ) : (
          <ul className="rows wrap-lines stack-rows">
            {shown.map((entry) => (
              <li key={entry.key}>
                <button
                  type="button"
                  className="row row-button"
                  onClick={() => setOpenKey(entry.key)}
                  aria-label={`Prepare BIR Form ${entry.form} for ${entry.periodLabel}`}
                >
                  <span className="row-main">
                    <span className="row-title">
                      <span className="job-num">{entry.form}</span> {entry.title}
                    </span>
                    <span className="row-sub">
                      {entry.periodLabel} · Due {longDate(entry.due)}
                      {entry.filed ? ` · Filed ${longDate(entry.filed.filedOn)}` : ''}
                    </span>
                  </span>
                  <span className="row-side">
                    <span className="tax-amount">
                      <b>{entry.amount === null ? 'To fill in' : peso(entry.amount)}</b>
                      <em>{entry.amountHint}</em>
                    </span>
                    {statusBadge(entry)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Before you file</h2>
          <span className="muted">Filing aid</span>
        </div>
        <ul className="tax-help">
          <li>
            These sheets help you file. They are not official BIR forms and not tax advice. File the
            real return in eBIRForms or through your accountant.
          </li>
          <li>
            Amounts come from the payments and refunds recorded in this app. Graduated income tax
            uses the lower of two estimates: the 40% optional standard deduction, or actual
            expenses from parts cost and shop costs. The 8% option does not deduct expenses. The
            app does not keep payroll or supplier records, so those sheets have blank amounts.
          </li>
          <li>
            A due date on a weekend moves to Monday on the sheet. BIR can also move a date for a
            holiday; follow the BIR advisory.
          </li>
          <li>
            When a customer gives you BIR Form 2307 for tax withheld, keep it and enter the amount
            as a tax credit in your 1701Q.
          </li>
          <li>
            If you withhold tax from a landlord or supplier, give them BIR Form 2307 within 20 days
            after the quarter.
          </li>
        </ul>
      </section>

      {editingProfile ? (
        <ProfileModal
          initial={profile}
          onClose={() => setEditingProfile(false)}
          onSave={(nextProfile) => {
            dispatch({ type: 'tax/profile/save', profile: nextProfile });
            setEditingProfile(false);
            setNotice('BIR details saved.');
          }}
        />
      ) : null}

      {active && sheet ? (
        <Modal
          title={`BIR Form ${active.form} · ${active.periodLabel}`}
          subtitle={`${active.title} · due ${longDate(active.due)}`}
          onClose={closeSheet}
          size="lg"
          footer={
            <>
              <div className="invoice-foot-note muted">
                Filing worksheet, not an official BIR form.
              </div>
              <div className="foot-actions">
                <Button variant="ghost" onClick={closeSheet}>
                  Close
                </Button>
                {active.filed ? (
                  <Button variant="ghost" onClick={removeFiling}>
                    Mark as not filed
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={() => setMarking(true)}>
                    Mark as filed
                  </Button>
                )}
                <Button variant={active.filed ? 'primary' : 'secondary'} onClick={() => printSheet(sheet)}>
                  Print / Save as PDF
                </Button>
              </div>
            </>
          }
        >
          <TaxPaper sheet={sheet} money={peso} />
          {createPortal(
            <div className="print-sheet" aria-hidden="true">
              <TaxPaper sheet={sheet} money={peso} />
            </div>,
            document.body,
          )}
        </Modal>
      ) : null}

      {active && marking ? (
        <FiledModal entry={active} onSave={saveFiling} onClose={() => setMarking(false)} />
      ) : null}
    </div>
  );
}
