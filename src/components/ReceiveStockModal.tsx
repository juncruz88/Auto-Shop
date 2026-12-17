import { useState } from 'react';
import { useShop } from '../store';
import type { CatalogItem } from '../types';
import { itemMargin } from '../lib/profit';
import { Button, Field, Modal } from './ui';

export default function ReceiveStockModal({
  part,
  onClose,
}: {
  part: CatalogItem;
  onClose: () => void;
}) {
  const { dispatch, money } = useShop();
  const [qtyText, setQtyText] = useState('');
  const [costText, setCostText] = useState(
    part.cost === undefined ? '' : part.cost.toFixed(2),
  );
  const [supplier, setSupplier] = useState(part.supplier ?? '');

  const qty = Number(qtyText);
  const qtyOk = qtyText.trim() !== '' && Number.isInteger(qty) && qty > 0;
  const trimmedCost = costText.trim();
  const typedCost = Number(trimmedCost);
  const costOk = trimmedCost === '' || (Number.isFinite(typedCost) && typedCost >= 0);
  const unitCost =
    costOk && trimmedCost !== '' ? Math.round(typedCost * 100) / 100 : undefined;
  const newStock = (part.stock ?? 0) + (qtyOk ? qty : 0);
  const newCost = costOk && trimmedCost !== '' ? Math.round(typedCost * 100) / 100 : part.cost;
  const margin = itemMargin(part.price, newCost);
  const percent = margin && margin.percent !== null ? ` (${margin.percent}%)` : '';
  const valid = qtyOk && costOk;

  const costHint = !costOk
    ? 'Enter a cost of 0 or more, or leave it blank.'
    : trimmedCost === '' && part.cost !== undefined
      ? `Leave blank to keep ${money(part.cost)}.`
      : margin
        ? `What you paid for one unit. Margin ${money(margin.amount)}${percent} at the current price.`
        : 'Optional. What you paid for one unit to see the margin.';

  const note = !qtyOk
    ? 'Enter how many units arrived.'
    : !costOk
      ? 'Enter a cost of 0 or more.'
      : `Stock ${part.stock ?? 0} → ${newStock}` +
        (unitCost === undefined
          ? part.cost === undefined
            ? ''
            : ` · cost stays ${money(part.cost)}`
          : ` · cost ${money(unitCost)}`);

  function save() {
    if (!valid) return;
    dispatch({
      type: 'item/receiveStock',
      id: part.id,
      qty,
      ...(unitCost === undefined ? {} : { unitCost }),
      supplier: supplier.trim(),
    });
    onClose();
  }

  return (
    <Modal
      title="Receive stock"
      subtitle={`${part.name} · ${part.sku || 'No SKU'}`}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <span className="muted">{note}</span>
          <div className="foot-actions">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} disabled={!valid}>
              Save stock
            </Button>
          </div>
        </>
      }
    >
      <div className="form-grid cols-2">
        <Field
          label="Quantity"
          hint={
            qtyText.trim() !== '' && !qtyOk
              ? 'Enter a whole number above 0.'
              : 'How many units arrived.'
          }
        >
          <input
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={qtyText}
            onChange={(event) => setQtyText(event.target.value)}
            placeholder="e.g. 6"
            autoFocus
          />
        </Field>
        <Field label="Unit cost" hint={costHint}>
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={costText}
            onChange={(event) => setCostText(event.target.value)}
            placeholder="0.00"
          />
        </Field>
        <Field
          label="Supplier"
          hint="Optional. Saved on this part for the next delivery."
          className="span-2"
        >
          <input
            value={supplier}
            onChange={(event) => setSupplier(event.target.value)}
            placeholder="e.g. ABC Auto Parts"
            maxLength={80}
          />
        </Field>
      </div>
    </Modal>
  );
}
