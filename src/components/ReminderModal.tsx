import { useState } from 'react';
import { useShop } from '../store';
import { prettyDate, today, uid } from '../lib/format';
import { Button, Field, Modal } from './ui';

export default function ReminderModal({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useShop();
  const firstCustomer = state.customers[0];
  const firstVehicle = state.vehicles.find((vehicle) => vehicle.customerId === firstCustomer?.id);
  const [customerId, setCustomerId] = useState(firstCustomer?.id ?? '');
  const [vehicleId, setVehicleId] = useState(firstVehicle?.id ?? '');
  const [dueDate, setDueDate] = useState(today());
  const [note, setNote] = useState('');
  const vehicles = state.vehicles.filter((vehicle) => vehicle.customerId === customerId);
  const valid = Boolean(customerId && note.trim() && dueDate);
  const footerNote = !customerId
    ? 'Pick a customer.'
    : !note.trim()
      ? 'Type what to remind you about.'
      : !dueDate
        ? 'Pick a day to be reminded.'
        : `Remind on ${prettyDate(dueDate)}.`;

  function chooseCustomer(nextCustomerId: string) {
    const first = state.vehicles.find((vehicle) => vehicle.customerId === nextCustomerId);
    setCustomerId(nextCustomerId);
    setVehicleId(first?.id ?? '');
  }

  function save() {
    if (!customerId || !note.trim() || !dueDate) return;
    dispatch({
      type: 'reminder/add',
      reminder: {
        id: uid(),
        customerId,
        ...(vehicleId ? { vehicleId } : {}),
        dueDate,
        note: note.trim(),
        createdAt: new Date().toISOString(),
      },
    });
    onClose();
  }

  return (
    <Modal
      title="Add reminder"
      subtitle="Call a customer about service, a quote or anything due."
      onClose={onClose}
      size="sm"
      footer={
        <>
          <span className="muted">{footerNote}</span>
          <div className="foot-actions">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} disabled={!valid}>
              Save reminder
            </Button>
          </div>
        </>
      }
    >
      <div className="form-grid cols-2">
        <Field label="Customer">
          <select value={customerId} onChange={(event) => chooseCustomer(event.target.value)}>
            <option value="">Select a customer…</option>
            {state.customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Vehicle">
          <select
            value={vehicleId}
            onChange={(event) => setVehicleId(event.target.value)}
            disabled={vehicles.length === 0}
          >
            <option value="">{vehicles.length ? 'All vehicles' : 'No vehicles on file'}</option>
            {vehicles.map((vehicle) => (
              <option key={vehicle.id} value={vehicle.id}>
                {vehicle.year} {vehicle.make} {vehicle.model} · {vehicle.plate}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Due date" hint="The day to call or follow up." className="span-2">
          <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        </Field>
        <Field label="Note" hint="What to do on that day." className="span-2">
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="e.g. Call about next oil change"
            maxLength={200}
            autoFocus
          />
        </Field>
      </div>
    </Modal>
  );
}
