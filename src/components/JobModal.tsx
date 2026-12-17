import { useRef, useState } from 'react';
import { useShop } from '../store';
import type { CatalogItem, Job, LineItem } from '../types';
import {
  JOB_STATUS,
  JOB_STATUS_ORDER,
  addDays,
  discountName,
  jobTotals,
  plural,
  prettyDate,
  taxPercent,
  uid,
} from '../lib/format';
import { jobProfit } from '../lib/profit';
import { customerText, invoiceData } from '../lib/invoice';
import { comebackLagText } from '../lib/comeback';
import { lastFollowUpText } from '../lib/estimate';
import { shareText } from '../lib/share';
import { odometerOf, serviceDueText } from '../lib/serviceDue';
import {
  MAX_JOB_PHOTOS,
  photoFromFile,
  photoLimitReason,
  photoTotalChars,
} from '../lib/photos';
import {
  PAYMENT_METHOD_LABEL,
  creditMovesForJob,
  editCreditHandback,
  jobPaymentTotals,
  pastDayDeleteNote,
  paymentDeleteShortfall,
  paymentsForJob,
} from '../lib/payments';
import { Button, Field, Modal } from './ui';
import ScanModal from './ScanModal';
import PaymentModal from './PaymentModal';
import InvoiceModal from './InvoiceModal';
import JobCardModal from './JobCardModal';
import ComebackModal from './ComebackModal';
import FollowUpButtons from './FollowUpButtons';

/** A tax rate as a percentage typed into the field: 0.0825 → "8.25". */
function rateText(rate: number): string {
  return Number.isFinite(rate) ? String(Number((rate * 100).toFixed(2))) : '0';
}

function blankJob(defaultNumber: number, customerId: string, vehicleId: string, mileage: number): Job {
  return {
    id: uid(),
    number: defaultNumber,
    customerId,
    vehicleId,
    status: 'estimate',
    technician: '',
    promisedAt: addDays(1),
    mileageIn: mileage,
    notes: '',
    createdAt: new Date().toISOString(),
    items: [],
  };
}

export default function JobModal({
  job,
  repeatOf = null,
  onRepeat,
  onClose,
}: {
  job: Job | null;
  /** A past work order to copy into a new one. */
  repeatOf?: Job | null;
  /** Shown on a saved work order when the page can open a repeated copy. */
  onRepeat?: (job: Job) => void;
  onClose: () => void;
}) {
  const { state, dispatch, money } = useShop();
  const [form, setForm] = useState<Job>(() => {
    if (job) return { ...job, items: job.items.map((item) => ({ ...item })) };
    if (repeatOf) {
      const vehicle = state.vehicles.find((v) => v.id === repeatOf.vehicleId);
      return {
        ...blankJob(
          state.nextJobNumber,
          repeatOf.customerId,
          repeatOf.vehicleId,
          vehicle?.mileage ?? 0,
        ),
        items: repeatOf.items.map((item) => ({ ...item, id: uid() })),
      };
    }
    const customer = state.customers[0];
    const vehicle = state.vehicles.find((v) => v.customerId === customer?.id);
    return blankJob(
      state.nextJobNumber,
      customer?.id ?? '',
      vehicle?.id ?? '',
      vehicle?.mileage ?? 0,
    );
  });
  const [taxInput, setTaxInput] = useState(() => rateText(job?.taxRate ?? state.taxRate));
  // A saved work order shows the discount it was written with, even when that
  // is zero. A new one starts at 20%, ready for the kind the shop picks.
  const [discountInput, setDiscountInput] = useState(() => rateText(job ? job.discountRate ?? 0 : 0.2));
  // Text typed into a line's quantity, price or cost, kept while the field is
  // edited so a half-typed number does not jump back to the saved one.
  const [lineText, setLineText] = useState<
    Record<string, { qty?: string; price?: string; cost?: string }>
  >({});
  const [scanning, setScanning] = useState(false);
  const [paying, setPaying] = useState(false);
  const [invoicing, setInvoicing] = useState(false);
  const [carding, setCarding] = useState(false);
  const [loggingComeback, setLoggingComeback] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoNotice, setPhotoNotice] = useState('');
  const [viewingId, setViewingId] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const [shareNotice, setShareNotice] = useState('');
  const [custom, setCustom] = useState({
    kind: 'labor' as 'labor' | 'part',
    description: '',
    qty: '1',
    price: '',
  });

  const vehicles = state.vehicles.filter((vehicle) => vehicle.customerId === form.customerId);
  // The next service comes from the highest mileage the app holds for this car,
  // counting the reading typed above.
  const car = state.vehicles.find((vehicle) => vehicle.id === form.vehicleId);
  const serviceHint = serviceDueText(Math.max(form.mileageIn || 0, odometerOf(car, state.jobs)));
  const typedTax = Number(taxInput);
  const taxValid =
    taxInput.trim() !== '' && Number.isFinite(typedTax) && typedTax >= 0 && typedTax <= 50;
  // A saved work order keeps the rate it was written with until the shop types a
  // new one in the Tax row to re-quote it; a new one starts on the shop rate.
  const jobTaxRate = taxValid
    ? Math.round(typedTax * 100) / 10000
    : form.taxRate ?? state.taxRate;
  const typedDiscount = Number(discountInput);
  const discountValid =
    discountInput.trim() !== '' &&
    Number.isFinite(typedDiscount) &&
    typedDiscount >= 0 &&
    typedDiscount <= 100;
  // A discount belongs to this work order only while a kind is chosen, so
  // clearing the kind clears the money off the bill too.
  const jobDiscountRate = form.discountKind
    ? discountValid
      ? Math.round(typedDiscount * 100) / 10000
      : (form.discountRate ?? 0)
    : 0;
  const totals = jobTotals(
    { ...form, taxRate: jobTaxRate, discountRate: jobDiscountRate },
    state.taxRate,
  );
  // What the shop keeps on this work order, from the lines as they stand now.
  const earned = jobProfit({ ...form, discountRate: jobDiscountRate });
  const discountHint = !form.discountKind
    ? 'Choose Senior citizen or PWD to take a discount off labor and parts.'
    : !discountValid
      ? 'Enter a discount between 0 and 100.'
      : jobDiscountRate === 0
        ? 'Type a percent above 0 to take money off labor and parts.'
        : `${discountName(form.discountKind)} of ${taxPercent(jobDiscountRate)} takes ${money(totals.discount)} off labor and parts. Tax is added after the discount. For a VAT-exempt sale, tick Tax exempt too.`;
  // Offer the shop rate whenever this work order is not already quoted at it.
  const offerShopRate = !taxValid || jobTaxRate !== state.taxRate;
  // Payments always attach to the saved work order, not to unsaved edits above.
  const savedJob = job ? state.jobs.find((entry) => entry.id === job.id) ?? null : null;
  const jobPayments = savedJob ? paymentsForJob(state.payments, savedJob.id) : [];
  const jobMoves = savedJob ? creditMovesForJob(state.creditMoves, savedJob.id) : [];
  const comebackLag = savedJob ? comebackLagText(savedJob) : '';
  const savedPhotos = savedJob?.photos ?? [];
  const viewingIndex = viewingId
    ? savedPhotos.findIndex((photo) => photo.id === viewingId)
    : -1;
  const viewingPhoto = viewingIndex >= 0 ? savedPhotos[viewingIndex] : null;
  const jobNumber = (id?: string) =>
    state.jobs.find((entry) => entry.id === id)?.number ?? '?';
  const paymentTotals = savedJob
    ? jobPaymentTotals(savedJob, state.payments, state.taxRate, state.creditMoves)
    : null;
  // What the money on this work order looks like once the staged rate and lines
  // are saved, so a re-quote shows its effect on paid and due before saving.
  const stagedJob = savedJob
    ? {
        ...savedJob,
        taxExempt: form.taxExempt === true,
        taxRate: jobTaxRate,
        items: form.items,
        discountKind: form.discountKind,
        discountRate: jobDiscountRate,
      }
    : null;
  const stagedTotals = stagedJob
    ? jobPaymentTotals(stagedJob, state.payments, state.taxRate, state.creditMoves)
    : null;
  const hasSettledMoney = jobPayments.length > 0 || jobMoves.length > 0;
  // Any edit that moves the total — a re-quote or changed lines — is measured
  // against the money already on the work order.
  const pricingChanged = Boolean(
    paymentTotals && stagedTotals && Math.abs(stagedTotals.total - paymentTotals.total) > 0.004,
  );
  // Credit already moved off this work order must not become refundable again,
  // whether a cheaper line or a lower rate dropped the total.
  const unfundedCredit =
    savedJob && stagedJob && pricingChanged
      ? editCreditHandback(savedJob, stagedJob, state.payments, state.taxRate, state.creditMoves)
      : 0;
  // A settled work order must not quietly start owing money again.
  const leavesOwing = Boolean(
    paymentTotals?.status === 'paid' && stagedTotals && stagedTotals.balance > 0,
  );

  async function messageCustomer(target: Job) {
    const data = invoiceData(target, state);
    const title = `Work order #${data.number} — ${data.shopName}`;
    const note = await shareText(title, customerText(data, money));
    setShareNotice(note);
  }
  const requoteNote =
    !stagedTotals || !pricingChanged || !hasSettledMoney
      ? null
      : unfundedCredit > 0
        ? `Saving would hand back ${money(unfundedCredit)} of credit this work order already sent to another job or refunded. Raise the total back, or undo that move first.`
        : stagedTotals.balance > 0
          ? `After saving: ${money(stagedTotals.paid)} paid, ${money(stagedTotals.balance)} due.`
          : stagedTotals.credit > 0
            ? `After saving: ${money(stagedTotals.paid)} paid, ${money(stagedTotals.credit)} credit to refund or move.`
            : `After saving: ${money(stagedTotals.paid)} paid — settled.`;
  const labor = state.items.filter((item) => item.kind === 'labor');
  const parts = state.items.filter((item) => item.kind === 'part');
  const technicians = Array.from(
    new Set(state.jobs.map((entry) => entry.technician).filter(Boolean)),
  );
  const source = job ?? repeatOf;
  const sourceCustomer = state.customers.find((c) => c.id === source?.customerId);
  const sourceVehicle = state.vehicles.find((v) => v.id === source?.vehicleId);

  const patch = (next: Partial<Job>) => setForm((current) => ({ ...current, ...next }));

  function chooseCustomer(customerId: string) {
    const firstVehicle = state.vehicles.find((vehicle) => vehicle.customerId === customerId);
    setForm((current) => ({
      ...current,
      customerId,
      vehicleId: firstVehicle?.id ?? '',
      mileageIn: firstVehicle?.mileage ?? current.mileageIn,
    }));
  }

  /** Re-price a saved line from its quantity or price field. */
  function editLine(line: LineItem, field: 'qty' | 'price', text: string) {
    setLineText((current) => ({
      ...current,
      [line.id]: { ...current[line.id], [field]: text },
    }));
    const value = Number(text);
    if (text.trim() === '' || !Number.isFinite(value)) return;
    const qty = field === 'qty' ? value : line.qty;
    const price = field === 'price' ? value : line.unitPrice;
    if (qty <= 0 || price < 0) return;
    patch({
      items: form.items.map((entry) =>
        entry.id === line.id
          ? {
              ...entry,
              qty: field === 'qty' ? value : entry.qty,
              unitPrice: field === 'price' ? value : entry.unitPrice,
            }
          : entry,
      ),
    });
  }

  /** Set or clear a line's unit cost. Blank means no cost is recorded. */
  function editLineCost(line: LineItem, text: string) {
    setLineText((current) => ({
      ...current,
      [line.id]: { ...current[line.id], cost: text },
    }));
    const trimmed = text.trim();
    const value = Number(trimmed);
    patch({
      items: form.items.map((entry) => {
        if (entry.id !== line.id) return entry;
        if (trimmed === '') {
          const cleared = { ...entry };
          delete cleared.cost;
          return cleared;
        }
        return Number.isFinite(value) && value >= 0 ? { ...entry, cost: value } : entry;
      }),
    });
  }

  /** Put a line's field back on its saved number when the edit ends. */
  function clearLineText(id: string) {
    setLineText((current) => {
      if (!current[id]) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function addItemLine(item: CatalogItem) {
    const line: LineItem = {
      id: uid(),
      itemId: item.id,
      kind: item.kind,
      description: item.name,
      qty: 1,
      unitPrice: item.price,
      ...(item.cost === undefined ? {} : { cost: item.cost }),
    };
    patch({ items: [...form.items, line] });
  }

  function addCatalogLine(id: string) {
    const item = state.items.find((entry) => entry.id === id);
    if (!item) return;
    if (item.kind === 'part' && (item.stock ?? 0) <= 0) return;
    addItemLine(item);
  }

  function addCustomLine() {
    const price = Number(custom.price);
    const qty = Number(custom.qty);
    if (!custom.description.trim() || !Number.isFinite(price) || price < 0) return;
    if (!Number.isFinite(qty) || qty <= 0) return;
    const line: LineItem = {
      id: uid(),
      kind: custom.kind,
      description: custom.description.trim(),
      qty,
      unitPrice: price,
    };
    patch({ items: [...form.items, line] });
    setCustom({ kind: custom.kind, description: '', qty: '1', price: '' });
  }

  async function addPhotos(files: File[]) {
    if (!savedJob || files.length === 0) return;
    setPhotoNotice('');
    setPhotoBusy(true);
    let count = savedJob.photos?.length ?? 0;
    let totalChars = photoTotalChars(state.jobs);
    try {
      for (const file of files) {
        if (count >= MAX_JOB_PHOTOS) {
          setPhotoNotice(photoLimitReason(count, totalChars));
          break;
        }
        const dataUrl = await photoFromFile(file);
        const reason = photoLimitReason(count, totalChars, dataUrl);
        if (reason) {
          setPhotoNotice(reason);
          break;
        }
        dispatch({
          type: 'job/photoAdd',
          id: savedJob.id,
          photo: { id: uid(), dataUrl, addedAt: new Date().toISOString() },
        });
        count += 1;
        totalChars += dataUrl.length;
      }
    } catch (error) {
      setPhotoNotice(error instanceof Error ? error.message : 'Could not add that photo.');
    } finally {
      setPhotoBusy(false);
    }
  }

  const valid = Boolean(form.customerId && form.vehicleId);

  return (
    <Modal
      title={
        job
          ? `Work order #${job.number}`
          : repeatOf
            ? `Repeat work order #${repeatOf.number}`
            : 'New work order'
      }
      subtitle={
        source
          ? `${sourceCustomer?.name ?? 'Customer'} · ${sourceVehicle?.plate ?? 'No plate'}`
          : 'Write up the job, add labor and parts, then send it for approval.'
      }
      onClose={onClose}
      size="lg"
      footer={
        <>
          <div className="totals-inline">
            <span>
              Labor <strong>{money(totals.labor)}</strong>
            </span>
            <span>
              Parts <strong>{money(totals.parts)}</strong>
            </span>
            <span>
              Tax <strong>{form.taxExempt ? 'Exempt' : money(totals.tax)}</strong>
            </span>
            {totals.discount > 0 ? (
              <span>
                Discount <strong>-{money(totals.discount)}</strong>
              </span>
            ) : null}
            <span className="grand">
              Total <strong>{money(totals.total)}</strong>
            </span>
          </div>
          <div className="foot-actions">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={!valid || !taxValid || !discountValid || unfundedCredit > 0}
              onClick={() => {
                if (leavesOwing && stagedTotals) {
                  const confirmed = window.confirm(
                    `This work order is already paid in full. Saving leaves ${money(stagedTotals.balance)} due. Save anyway?`,
                  );
                  if (!confirmed) return;
                }
                const discount = form.discountKind
                  ? { discountKind: form.discountKind, discountRate: jobDiscountRate }
                  : { discountKind: undefined, discountRate: undefined };
                dispatch({ type: 'job/save', job: { ...form, taxRate: jobTaxRate, ...discount } });
                onClose();
              }}
            >
              {job ? 'Save changes' : 'Create work order'}
            </Button>
          </div>
        </>
      }
    >
      {savedJob ? (
        <>
          {savedJob.status === 'estimate' ? (
            <div className="invoice-open-row">
              <span className="muted">
                {lastFollowUpText(savedJob) || 'Follow up with the customer.'}
              </span>
              <FollowUpButtons job={savedJob} />
            </div>
          ) : null}
          <div className="invoice-open-row">
            <span className="muted">Send the customer a copy, or a short message.</span>
            <div className="invoice-open-actions">
              <Button variant="secondary" size="sm" onClick={() => void messageCustomer(savedJob)}>
                Message customer
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setInvoicing(true)}>
                Invoice / receipt
              </Button>
            </div>
          </div>
          {shareNotice ? (
            <p className="field-hint invoice-notice" role="status">
              {shareNotice}
            </p>
          ) : null}
          <div className="invoice-open-row">
            <span className="muted">Print a job card for the technician without prices.</span>
            <div className="invoice-open-actions">
              <Button variant="secondary" size="sm" onClick={() => setCarding(true)}>
                Technician card
              </Button>
            </div>
          </div>
          {onRepeat ? (
            <div className="invoice-open-row">
              <span className="muted">
                Start a new work order for the same customer, vehicle and lines.
              </span>
              <div className="invoice-open-actions">
                <Button variant="secondary" size="sm" onClick={() => onRepeat(savedJob)}>
                  Repeat work order
                </Button>
              </div>
            </div>
          ) : null}
          {savedJob.status === 'completed' ? (
            <div className="invoice-open-row">
              <span className="muted">
                {savedJob.comeback
                  ? `Comeback: ${savedJob.comeback.note}${comebackLag ? ` · ${comebackLag}` : ''}`
                  : 'Customer came back about this finished work? Log the comeback.'}
              </span>
              <div className="invoice-open-actions">
                {savedJob.comeback ? (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setLoggingComeback(true)}
                    >
                      Edit comeback
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => dispatch({ type: 'job/comeback', id: savedJob.id, note: null })}
                    >
                      Remove comeback
                    </Button>
                  </>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => setLoggingComeback(true)}>
                    Log comeback
                  </Button>
                )}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      <div className="form-grid cols-2">
        <Field label="Customer">
          <select value={form.customerId} onChange={(event) => chooseCustomer(event.target.value)}>
            <option value="">Select a customer…</option>
            {state.customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name} · {customer.phone}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Vehicle">
          <select
            value={form.vehicleId}
            onChange={(event) => {
              const vehicle = state.vehicles.find((v) => v.id === event.target.value);
              patch({ vehicleId: event.target.value, mileageIn: vehicle?.mileage ?? form.mileageIn });
            }}
            disabled={vehicles.length === 0}
          >
            <option value="">{vehicles.length ? 'Select a vehicle…' : 'No vehicles on file'}</option>
            {vehicles.map((vehicle) => (
              <option key={vehicle.id} value={vehicle.id}>
                {vehicle.year} {vehicle.make} {vehicle.model} · {vehicle.plate}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select
            value={form.status}
            onChange={(event) => patch({ status: event.target.value as Job['status'] })}
          >
            {JOB_STATUS_ORDER.map((status) => (
              <option key={status} value={status}>
                {JOB_STATUS[status].label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Technician">
          <input
            value={form.technician}
            list="technicians"
            onChange={(event) => patch({ technician: event.target.value })}
            placeholder="Assign to…"
          />
          <datalist id="technicians">
            {technicians.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </Field>
        <Field label="Promised date">
          <input
            type="date"
            value={form.promisedAt}
            onChange={(event) => patch({ promisedAt: event.target.value })}
          />
        </Field>
        <Field label="Mileage in" hint={serviceHint}>
          <input
            type="number"
            value={form.mileageIn || ''}
            onChange={(event) => patch({ mileageIn: Number(event.target.value) || 0 })}
          />
        </Field>
        <div className="field">
          <span className="field-label">Tax</span>
          <div className="tax-row">
            <span className="check-row">
              <input
                type="checkbox"
                aria-label="Tax exempt"
                checked={form.taxExempt === true}
                onChange={(event) => patch({ taxExempt: event.target.checked })}
              />
              <span>Tax exempt</span>
            </span>
            <span className="tax-rate">
              <input
                type="number"
                min="0"
                max="50"
                step="0.01"
                inputMode="decimal"
                aria-label="Work order tax rate (%)"
                value={taxInput}
                onChange={(event) => setTaxInput(event.target.value)}
              />
              <span>%</span>
            </span>
            {offerShopRate ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setTaxInput(rateText(state.taxRate))}
              >
                Use shop rate ({taxPercent(state.taxRate)})
              </Button>
            ) : null}
          </div>
          <span className="field-hint">
            {form.taxExempt
              ? 'No tax is added to this work order.'
              : !taxValid
                ? 'Enter a rate between 0 and 50.'
                : jobTaxRate !== state.taxRate
                  ? `Quoted at ${taxPercent(jobTaxRate)}. New work orders use ${taxPercent(state.taxRate)} — tap Use shop rate to re-quote this one.`
                  : `Tax ${taxPercent(jobTaxRate)} is added to labor and parts.`}
          </span>
          {requoteNote ? (
            <span
              className={
                unfundedCredit > 0 ? 'field-hint tax-preview blocked' : 'field-hint tax-preview'
              }
            >
              {requoteNote}
            </span>
          ) : null}
        </div>
        <div className="field">
          <span className="field-label">Discount</span>
          <div className="tax-row">
            <select
              className="discount-type"
              aria-label="Discount type"
              value={form.discountKind ?? ''}
              onChange={(event) => {
                const kind = event.target.value as Job['discountKind'] | '';
                setDiscountInput('20');
                patch(
                  kind
                    ? { discountKind: kind, discountRate: 0.2 }
                    : { discountKind: undefined, discountRate: undefined },
                );
              }}
            >
              <option value="">No discount</option>
              <option value="senior">Senior citizen</option>
              <option value="pwd">PWD</option>
            </select>
            {form.discountKind ? (
              <span className="tax-rate">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  inputMode="decimal"
                  aria-label="Work order discount (%)"
                  value={discountInput}
                  onChange={(event) => setDiscountInput(event.target.value)}
                />
                <span>%</span>
              </span>
            ) : null}
          </div>
          <span className="field-hint">{discountHint}</span>
        </div>
        <Field label="Notes" className="span-2">
          <textarea
            rows={2}
            value={form.notes}
            onChange={(event) => patch({ notes: event.target.value })}
            placeholder="Customer concern, inspection findings, approvals…"
          />
        </Field>
      </div>

      <div className="section-head">
        <h3>Photos</h3>
        {savedJob ? (
          <div className="section-actions">
            <span className="muted">
              {savedPhotos.length} of {MAX_JOB_PHOTOS}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={photoBusy || savedPhotos.length >= MAX_JOB_PHOTOS}
              onClick={() => photoInput.current?.click()}
            >
              {photoBusy ? 'Adding…' : 'Add photo'}
            </Button>
          </div>
        ) : null}
      </div>
      {savedJob ? (
        <>
          {savedPhotos.length === 0 ? (
            <p className="muted">
              Add a photo of the car, the damage or the repair. Up to {MAX_JOB_PHOTOS} photos stay
              on this work order.
            </p>
          ) : (
            <ul className="photo-grid">
              {savedPhotos.map((photo, index) => (
                <li className="photo-tile" key={photo.id}>
                  <button
                    type="button"
                    className="photo-open"
                    aria-label={`View photo ${index + 1}`}
                    onClick={() => setViewingId(photo.id)}
                  >
                    <img
                      src={photo.dataUrl}
                      alt={`Work order #${savedJob.number} photo ${index + 1}`}
                    />
                  </button>
                  <button
                    type="button"
                    className="icon-btn small photo-remove"
                    aria-label={`Remove photo ${index + 1}`}
                    onClick={() =>
                      dispatch({ type: 'job/photoRemove', id: savedJob.id, photoId: photo.id })
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {photoNotice ? (
            <p className="field-hint invoice-notice" role="status">
              {photoNotice}
            </p>
          ) : null}
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              const files = event.target.files ? Array.from(event.target.files) : [];
              event.target.value = '';
              void addPhotos(files);
            }}
          />
        </>
      ) : (
        <p className="muted">Save this work order to add photos.</p>
      )}

      <div className="section-head">
        <h3>Labor & parts</h3>
        <div className="section-actions">
          <span className="muted">{form.items.length} line items</span>
          <Button variant="secondary" size="sm" onClick={() => setScanning(true)}>
            Scan part
          </Button>
        </div>
      </div>

      <div className="line-items">
        {form.items.length === 0 ? (
          <p className="muted">No lines yet. Add a service or part from the catalog below.</p>
        ) : (
          form.items.map((line) => (
            <div className="line-item line-item-edit" key={line.id}>
              <div className="line-main">
                <span className="line-name">{line.description}</span>
                <span className="line-meta">{line.kind === 'labor' ? 'Labor' : 'Part'}</span>
              </div>
              <div className="line-edit">
                <label className="line-edit-field qty">
                  <span>Qty</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    aria-label={`Quantity for ${line.description}`}
                    value={lineText[line.id]?.qty ?? String(line.qty)}
                    onChange={(event) => editLine(line, 'qty', event.target.value)}
                    onBlur={() => clearLineText(line.id)}
                  />
                </label>
                <label className="line-edit-field">
                  <span>Price</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    aria-label={`Unit price for ${line.description}`}
                    value={lineText[line.id]?.price ?? line.unitPrice.toFixed(2)}
                    onChange={(event) => editLine(line, 'price', event.target.value)}
                    onBlur={() => clearLineText(line.id)}
                  />
                </label>
                <label className="line-edit-field cost">
                  <span>Cost</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="None"
                    aria-label={`Unit cost for ${line.description}`}
                    value={
                      lineText[line.id]?.cost ??
                      (line.cost === undefined ? '' : line.cost.toFixed(2))
                    }
                    onChange={(event) => editLineCost(line, event.target.value)}
                    onBlur={() => clearLineText(line.id)}
                  />
                </label>
              </div>
              <span className="line-total">{money(line.qty * line.unitPrice)}</span>
              <button
                className="icon-btn small"
                aria-label={`Remove ${line.description}`}
                onClick={() =>
                  patch({ items: form.items.filter((entry) => entry.id !== line.id) })
                }
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>

      <div className="add-line">
        <select
          className="catalog-select"
          value=""
          onChange={(event) => addCatalogLine(event.target.value)}
        >
          <option value="">Add from catalog…</option>
          <optgroup label="Services">
            {labor.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} — {money(item.price)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Parts">
            {parts.map((item) => (
              <option key={item.id} value={item.id} disabled={(item.stock ?? 0) <= 0}>
                {item.name} — {money(item.price)} ({item.stock ?? 0} in stock)
              </option>
            ))}
          </optgroup>
        </select>
      </div>

      <div className="custom-line">
        <select
          value={custom.kind}
          onChange={(event) =>
            setCustom({ ...custom, kind: event.target.value as 'labor' | 'part' })
          }
          aria-label="Line type"
        >
          <option value="labor">Labor</option>
          <option value="part">Part</option>
        </select>
        <input
          placeholder="Custom description"
          value={custom.description}
          onChange={(event) => setCustom({ ...custom, description: event.target.value })}
        />
        <input
          className="narrow"
          type="number"
          min="1"
          value={custom.qty}
          onChange={(event) => setCustom({ ...custom, qty: event.target.value })}
          aria-label="Quantity"
        />
        <input
          className="narrow"
          type="number"
          min="0"
          step="0.01"
          placeholder="Price"
          value={custom.price}
          onChange={(event) => setCustom({ ...custom, price: event.target.value })}
          aria-label="Unit price"
        />
        <Button variant="secondary" onClick={addCustomLine}>
          Add line
        </Button>
      </div>

      {form.items.length > 0 ? (
        <div className="job-profit" role="group" aria-label="What this work order earns">
          <span className="cell-sub">What this work order earns</span>
          <strong>{money(earned.profit)}</strong>
          <span className="muted">
            {money(earned.billed)} billed without tax · {money(earned.cost)} cost
          </span>
          {earned.costMissing > 0 ? (
            <span className="muted">
              Add a cost to {plural(earned.costMissing, 'line')} for the exact figure.
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="section-head">
        <h3>Payments</h3>
        {stagedTotals ? (
          <div className="section-actions section-actions-note">
            <span className="muted">
              {money(stagedTotals.paid)} paid ·{' '}
              {stagedTotals.balance > 0
                ? `${money(stagedTotals.balance)} due`
                : stagedTotals.credit > 0
                  ? `${money(stagedTotals.credit)} credit`
                  : 'settled'}
            </span>
            {stagedTotals.balance > 0 ? (
              <Button variant="secondary" size="sm" onClick={() => setPaying(true)}>
                Record payment
              </Button>
            ) : stagedTotals.paid > 0 ? (
              <Button variant="ghost" size="sm" onClick={() => setPaying(true)}>
                Payments
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {!savedJob ? (
        <p className="muted">Save this work order to start recording payments against it.</p>
      ) : jobPayments.length === 0 ? (
        <p className="muted">No payments recorded yet.</p>
      ) : (
        <div className="line-items">
          {jobPayments.map((payment) => (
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
                  if (savedJob) {
                    const uncovered = paymentDeleteShortfall(
                      savedJob,
                      state.payments,
                      payment,
                      state.taxRate,
                      state.creditMoves,
                    );
                    if (uncovered > 0) {
                      window.alert(
                        `This payment covers ${money(uncovered)} of credit that already moved off this work order. Undo that credit move before deleting the payment.`,
                      );
                      return;
                    }
                  }
                  const note = pastDayDeleteNote('receipt', payment.date);
                  if (window.confirm(`${note}Delete this ${money(payment.amount)} payment?`)) {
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

      {jobMoves.length > 0 ? (
        <>
          <div className="section-head">
            <h3>Credit activity</h3>
          </div>
          <div className="line-items">
            {jobMoves.map((move) => {
              const incoming = move.toJobId === savedJob?.id;
              const label =
                move.kind === 'refund'
                  ? `Refund · ${PAYMENT_METHOD_LABEL[move.method ?? 'cash']}`
                  : incoming
                    ? `Credit from #${jobNumber(move.fromJobId)}`
                    : `Credit applied to #${jobNumber(move.toJobId)}`;
              return (
                <div className="line-item" key={move.id}>
                  <div className="line-main">
                    <span className="line-name">{label}</span>
                    <span className="line-meta">
                      {prettyDate(move.date)}
                      {move.reference ? ` · ${move.reference}` : ''}
                    </span>
                  </div>
                  <span className={incoming ? 'line-total credit' : 'line-total'}>
                    {incoming ? '+' : '-'}
                    {money(move.amount)}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      {scanning ? <ScanModal onClose={() => setScanning(false)} onPick={addItemLine} /> : null}
      {paying && savedJob ? (
        <PaymentModal job={savedJob} onClose={() => setPaying(false)} />
      ) : null}
      {invoicing && savedJob ? (
        <InvoiceModal job={savedJob} onClose={() => setInvoicing(false)} />
      ) : null}
      {carding && savedJob ? (
        <JobCardModal job={savedJob} onClose={() => setCarding(false)} />
      ) : null}
      {loggingComeback && savedJob ? (
        <ComebackModal job={savedJob} onClose={() => setLoggingComeback(false)} />
      ) : null}
      {viewingPhoto && savedJob ? (
        <Modal
          title={`Photo ${viewingIndex + 1} of ${savedPhotos.length}`}
          subtitle={`Work order #${savedJob.number}`}
          onClose={() => setViewingId(null)}
          size="lg"
          footer={
            <>
              <Button variant="ghost" onClick={() => setViewingId(null)}>
                Done
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  dispatch({ type: 'job/photoRemove', id: savedJob.id, photoId: viewingPhoto.id });
                  setViewingId(null);
                }}
              >
                Remove photo
              </Button>
            </>
          }
        >
          <img
            className="photo-full"
            src={viewingPhoto.dataUrl}
            alt={`Work order #${savedJob.number} photo ${viewingIndex + 1}`}
          />
        </Modal>
      ) : null}
    </Modal>
  );
}
