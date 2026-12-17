import { useState } from 'react';
import type { Job } from '../types';
import { useShop } from '../store';
import { longDate } from '../lib/invoice';
import { Button, Field, Modal } from './ui';

/** Logs what a customer came back about, or edits the note already on record. */
export default function ComebackModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const { state, dispatch } = useShop();
  const [note, setNote] = useState(job.comeback?.note ?? '');
  const customer = state.customers.find((entry) => entry.id === job.customerId);
  const finished = job.completedAt ? longDate(job.completedAt) : '';
  const ready = note.trim() !== '';

  return (
    <Modal
      title={job.comeback ? 'Edit comeback' : 'Log comeback'}
      subtitle={`#${job.number} · ${customer?.name ?? 'Customer'}`}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!ready}
            onClick={() => {
              dispatch({ type: 'job/comeback', id: job.id, note: note.trim() });
              onClose();
            }}
          >
            Save comeback
          </Button>
        </>
      }
    >
      <Field
        label="What came back?"
        hint={
          finished
            ? `Completed ${finished}. Required — the note stays on the work order.`
            : 'Required — the note stays on the work order.'
        }
      >
        <textarea
          rows={3}
          value={note}
          maxLength={200}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. Brake noise came back after a week"
        />
      </Field>
    </Modal>
  );
}
