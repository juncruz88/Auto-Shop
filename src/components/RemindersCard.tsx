import { useState } from 'react';
import { useShop } from '../store';
import { prettyDate, vehicleName } from '../lib/format';
import { remindersByDue, reminderWhen } from '../lib/reminders';
import { Badge, Button, Empty } from './ui';
import ReminderModal from './ReminderModal';

export default function RemindersCard() {
  const { state, dispatch } = useShop();
  const [adding, setAdding] = useState(false);
  const reminders = remindersByDue(state.reminders);
  const customerOf = (id: string) => state.customers.find((customer) => customer.id === id);
  const vehicleOf = (id?: string) => state.vehicles.find((vehicle) => vehicle.id === id);

  return (
    <section className="card">
      <div className="card-head head-stack">
        <h2>Reminders</h2>
        <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
          Add reminder
        </Button>
      </div>
      {reminders.length === 0 ? (
        <Empty
          title="No reminders"
          text="Add a reminder to call a customer about service or a quote."
        />
      ) : (
        <ul className="rows wrap-lines stack-rows">
          {reminders.map((reminder) => {
            const when = reminderWhen(reminder.dueDate);
            const vehicle = vehicleOf(reminder.vehicleId);
            return (
              <li key={reminder.id} className="row">
                <div className="row-main">
                  <span className="row-title">{reminder.note}</span>
                  <span className="row-sub">
                    {customerOf(reminder.customerId)?.name ?? 'Customer'}
                    {vehicle ? ` · ${vehicleName(vehicle)}` : ''} · Due{' '}
                    {prettyDate(reminder.dueDate)}
                  </span>
                </div>
                <div className="row-side">
                  <Badge tone={when.tone}>{when.label}</Badge>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => dispatch({ type: 'reminder/remove', id: reminder.id })}
                  >
                    Done
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete reminder ${reminder.note}`}
                    onClick={() => {
                      if (window.confirm('Delete this reminder?')) {
                        dispatch({ type: 'reminder/remove', id: reminder.id });
                      }
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {adding ? <ReminderModal onClose={() => setAdding(false)} /> : null}
    </section>
  );
}
