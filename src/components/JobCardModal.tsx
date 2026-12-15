import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Job } from '../types';
import { useShop } from '../store';
import { jobCardData, jobCardHtml, jobCardText, type JobCardData } from '../lib/jobCard';
import { printHtml, shareText } from '../lib/share';
import { Button, Modal } from './ui';

/** The paper the technician reads. It shows no price, cost, tax or total. */
function Paper({ data }: { data: JobCardData }) {
  return (
    <div className="invoice-paper">
      <div className="invoice-shop">
        <strong>{data.shopName}</strong>
      </div>

      <div className="invoice-doc-head">
        <span className="invoice-title">Technician job card</span>
        <span className="invoice-doc-meta">No. {data.number}</span>
      </div>

      <div className="invoice-party">
        <div className="invoice-field">
          <span className="invoice-label">Customer</span>
          <b>{data.customerName}</b>
        </div>
        <div className="invoice-field">
          <span className="invoice-label">Vehicle</span>
          <b>{data.vehicle}</b>
          {data.plate ? <span className="invoice-line-meta">{data.plate}</span> : null}
        </div>
        <div className="invoice-field">
          <span className="invoice-label">Status</span>
          <b>{data.status}</b>
        </div>
        {data.promisedOn ? (
          <div className="invoice-field">
            <span className="invoice-label">Promised</span>
            <b>{data.promisedOn}</b>
          </div>
        ) : null}
        {data.mileage > 0 ? (
          <div className="invoice-field">
            <span className="invoice-label">Mileage in</span>
            <b>{data.mileage.toLocaleString('en-US')} km</b>
          </div>
        ) : null}
        {data.technician ? (
          <div className="invoice-field">
            <span className="invoice-label">Technician</span>
            <b>{data.technician}</b>
          </div>
        ) : null}
      </div>

      <div className="invoice-lines">
        {data.lines.length === 0 ? (
          <p className="muted">No labor or parts listed yet.</p>
        ) : (
          data.lines.map((line) => (
            <div className="invoice-line" key={line.id}>
              <span className="invoice-line-main">
                <span className="invoice-line-name">{line.description}</span>
                <span className="invoice-line-meta">
                  {line.kind === 'labor' ? 'Labor' : 'Part'} · Qty {line.qty}
                </span>
              </span>
            </div>
          ))
        )}
      </div>

      {data.notes ? (
        <div className="invoice-payments">
          <h4>Notes</h4>
          <p className="job-card-notes">{data.notes}</p>
        </div>
      ) : null}
    </div>
  );
}

export default function JobCardModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const { state } = useShop();
  const data = jobCardData(job, state);
  const [notice, setNotice] = useState('');

  async function share() {
    const title = `Technician job card #${data.number} — ${data.shopName}`;
    const note = await shareText(
      title,
      jobCardText(data),
      'This phone cannot share. Use Print / Save as PDF instead.',
    );
    setNotice(note);
  }

  return (
    <Modal
      title="Technician job card"
      subtitle={`#${data.number} · ${data.customerName}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <div className="invoice-foot-note muted">
            No prices or totals. Print it, or share it as text.
          </div>
          <div className="foot-actions">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button variant="secondary" onClick={() => void share()}>
              Share
            </Button>
            <Button onClick={() => printHtml(jobCardHtml(data))}>Print / Save as PDF</Button>
          </div>
        </>
      }
    >
      <Paper data={data} />
      {notice ? (
        <p className="field-hint invoice-notice" role="status">
          {notice}
        </p>
      ) : null}
      {/* The same card the print dialog prints. It is off screen until then. */}
      {createPortal(
        <div className="print-sheet" aria-hidden="true">
          <Paper data={data} />
        </div>,
        document.body,
      )}
    </Modal>
  );
}
