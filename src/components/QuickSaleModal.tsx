import { useState } from 'react';
import { useShop } from '../store';
import type { PaymentMethod } from '../types';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from '../lib/payments';
import { parseQuickSaleAmount, quickSaleTotals } from '../lib/quickSale';
import { isDayClosed } from '../lib/cashUp';
import { taxPercent, today } from '../lib/format';
import { Button, Field, Modal } from './ui';

export default function QuickSaleModal({ onClose }: { onClose: () => void }) {
  const { state, dispatch, money } = useShop();
  const [service, setService] = useState('');
  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [taxExempt, setTaxExempt] = useState(false);

  const day = today();
  const closed = isDayClosed(state.dayCloses, day);
  const amount = parseQuickSaleAmount(amountText);
  const totals = quickSaleTotals(amount ?? 0, taxExempt, state.taxRate);
  const valid = service.trim() !== '' && amount !== null && !closed;

  function save() {
    if (!valid || amount === null) return;
    dispatch({
      type: 'quickSale/save',
      sale: {
        service: service.trim(),
        amount,
        method,
        reference: reference.trim(),
        taxExempt,
      },
    });
    onClose();
  }

  return (
    <Modal
      title="Quick sale"
      subtitle="For a walk-in customer. Saves a paid work order under Walk-in."
      onClose={onClose}
      size="sm"
      footer={
        <>
          <span className="muted">
            {closed
              ? 'Today is closed in Cash-up.'
              : !valid
                ? 'Enter a service and an amount.'
                : `Paid in full by ${PAYMENT_METHOD_LABEL[method]}`}
          </span>
          <div className="foot-actions">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} disabled={!valid}>
              Save quick sale
            </Button>
          </div>
        </>
      }
    >
      {closed ? (
        <p className="form-error" role="alert">
          Today is closed in Cash-up. Reopen today in Cash-up to record a quick sale.
        </p>
      ) : null}

      <div className="backup-summary" role="group" aria-label="Quick sale total">
        <div>
          <span className="cell-sub">Service</span>
          <strong>{money(totals.subtotal)}</strong>
        </div>
        <div>
          <span className="cell-sub">
            Tax{taxExempt ? '' : ` (${taxPercent(state.taxRate)})`}
          </span>
          <strong>{taxExempt ? 'Exempt' : money(totals.tax)}</strong>
        </div>
        <div>
          <span className="cell-sub">Total to collect</span>
          <strong>{money(totals.total)}</strong>
        </div>
      </div>

      <div className="form-grid cols-2 quick-sale-form">
        <Field label="Service" hint="What you did for the customer." className="span-2">
          <input
            value={service}
            onChange={(event) => setService(event.target.value)}
            placeholder="e.g. Tire patch or oil change"
            maxLength={120}
            autoFocus
          />
        </Field>
        <Field label="Amount" hint="Price before tax.">
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            placeholder="0.00"
          />
        </Field>
        <Field label="Payment method">
          <select
            value={method}
            onChange={(event) => setMethod(event.target.value as PaymentMethod)}
          >
            {PAYMENT_METHODS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Reference"
          hint="Receipt number, GCash or bank reference."
          className="span-2"
        >
          <input
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder={method === 'cash' ? 'Optional' : 'e.g. GC-8841203'}
            maxLength={60}
          />
        </Field>
        <div className="field span-2">
          <span className="field-label">Tax</span>
          <label className="check-row">
            <input
              type="checkbox"
              checked={taxExempt}
              onChange={(event) => setTaxExempt(event.target.checked)}
            />
            <span>Tax exempt</span>
          </label>
          <span className="field-hint">
            {taxExempt
              ? 'No tax is added. The amount is the total.'
              : `Tax at ${taxPercent(state.taxRate)} is added to the amount.`}
          </span>
        </div>
      </div>
    </Modal>
  );
}
