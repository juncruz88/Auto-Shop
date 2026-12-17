import { useState } from 'react';
import { useShop } from '../store';
import type { ExpenseCategory } from '../types';
import { today, uid } from '../lib/format';
import { EXPENSE_CATEGORIES } from '../lib/expenses';
import { Button, Field, Modal } from './ui';

export default function ExpenseModal({ onClose }: { onClose: () => void }) {
  const { dispatch, money } = useShop();
  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('other');
  const [date, setDate] = useState(today());

  const parsedAmount = Number(amountText);
  const amount =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? Math.round(parsedAmount * 100) / 100
      : null;
  const valid = description.trim() !== '' && amount !== null && date !== '';
  const note = !description.trim()
    ? 'Enter what the shop paid for.'
    : amount === null
      ? 'Enter the amount paid.'
      : !date
        ? 'Pick the day the shop paid.'
        : `Records ${money(amount)} as a shop expense.`;

  function save() {
    if (amount === null || !description.trim() || !date) return;
    dispatch({
      type: 'expense/add',
      expense: {
        id: uid(),
        date,
        category,
        description: description.trim(),
        amount,
        createdAt: new Date().toISOString(),
      },
    });
    onClose();
  }

  return (
    <Modal
      title="Add expense"
      subtitle="Rent, bills and other costs that count in the profit report."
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
              Save expense
            </Button>
          </div>
        </>
      }
    >
      <div className="form-grid cols-2">
        <Field label="Description" hint="What the shop paid for." className="span-2">
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="e.g. Electric bill"
            maxLength={80}
            autoFocus
          />
        </Field>
        <Field label="Amount" hint="Total paid.">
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
        <Field label="Category">
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as ExpenseCategory)}
          >
            {EXPENSE_CATEGORIES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date" hint="The day the shop paid." className="span-2">
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
