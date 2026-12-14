import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Job } from '../types';
import { useShop } from '../store';
import { taxPercent } from '../lib/format';
import { invoiceData, invoiceHtml, invoiceText, type InvoiceData } from '../lib/invoice';
import { Button, Modal } from './ui';

/** The print and share methods the Android app adds to the web page. */
type AndroidAppBridge = {
  printInvoice?: (html: string) => void;
  shareText?: (title: string, text: string) => void;
};

function androidApp(): AndroidAppBridge | undefined {
  return (window as Window & { AndroidApp?: AndroidAppBridge }).AndroidApp;
}

function Paper({ data, money }: { data: InvoiceData; money: (value: number) => string }) {
  return (
    <div className="invoice-paper">
      <div className="invoice-shop">
        <strong>{data.shopName}</strong>
        {data.shopAddress ? <span>{data.shopAddress}</span> : null}
        {data.shopPhone ? <span>{data.shopPhone}</span> : null}
      </div>

      <div className="invoice-doc-head">
        <span className="invoice-title">{data.title}</span>
        <span className="invoice-doc-meta">
          No. {data.number}
          <br />
          {data.issuedOn}
        </span>
      </div>

      <div className="invoice-party">
        <div className="invoice-field">
          <span className="invoice-label">Customer</span>
          <b>{data.customerName}</b>
          {data.customerPhone ? <span className="invoice-line-meta">{data.customerPhone}</span> : null}
        </div>
        <div className="invoice-field">
          <span className="invoice-label">Vehicle</span>
          <b>{data.vehicle}</b>
          {data.plate ? <span className="invoice-line-meta">{data.plate}</span> : null}
        </div>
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
                  {line.kind === 'labor' ? 'Labor' : 'Part'} · {line.qty} ×{' '}
                  {money(line.unitPrice)}
                </span>
              </span>
              <span className="invoice-line-amount">{money(line.amount)}</span>
            </div>
          ))
        )}
      </div>

      <div className="invoice-totals">
        {data.labor > 0 ? (
          <div className="invoice-total-row">
            <span>Labor</span>
            <b>{money(data.labor)}</b>
          </div>
        ) : null}
        {data.parts > 0 ? (
          <div className="invoice-total-row">
            <span>Parts</span>
            <b>{money(data.parts)}</b>
          </div>
        ) : null}
        <div className="invoice-total-row">
          <span>Subtotal</span>
          <b>{money(data.subtotal)}</b>
        </div>
        {data.discount > 0 ? (
          <div className="invoice-total-row invoice-credit">
            <span>
              {data.discountLabel} ({taxPercent(data.discountRate)})
            </span>
            <b>-{money(data.discount)}</b>
          </div>
        ) : null}
        <div className="invoice-total-row">
          <span>{data.taxExempt ? 'Tax' : `Tax (${taxPercent(data.taxRate)})`}</span>
          <b>{data.taxExempt ? 'Exempt' : money(data.tax)}</b>
        </div>
        <div className="invoice-total-row invoice-grand">
          <span>Total</span>
          <b>{money(data.total)}</b>
        </div>
        <div className="invoice-total-row">
          <span>Paid</span>
          <b>{money(data.paid)}</b>
        </div>
        {data.balance > 0 ? (
          <div className="invoice-total-row invoice-due">
            <span>Balance due</span>
            <b>{money(data.balance)}</b>
          </div>
        ) : null}
        {data.credit > 0 ? (
          <div className="invoice-total-row invoice-credit">
            <span>Credit</span>
            <b>{money(data.credit)}</b>
          </div>
        ) : null}
      </div>

      {data.payments.length > 0 ? (
        <div className="invoice-payments">
          <h4>Payments received</h4>
          {data.payments.map((payment) => (
            <div className="invoice-line" key={payment.id}>
              <span className="invoice-line-main">
                <span className="invoice-line-name">
                  {payment.method}
                  {payment.reference ? ` · ${payment.reference}` : ''}
                </span>
                <span className="invoice-line-meta">{payment.date}</span>
              </span>
              <span className="invoice-line-amount">{money(payment.amount)}</span>
            </div>
          ))}
        </div>
      ) : null}

      <p className="invoice-thanks">Thank you from {data.shopName}.</p>
    </div>
  );
}

export default function InvoiceModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const { state, money } = useShop();
  const data = invoiceData(job, state);
  const text = invoiceText(data, money);
  const [notice, setNotice] = useState('');

  function print() {
    const native = androidApp();
    if (native?.printInvoice) {
      native.printInvoice(invoiceHtml(data, money));
      return;
    }
    window.print();
  }

  async function share() {
    const native = androidApp();
    const title = `${data.title} ${data.number} — ${data.shopName}`;
    if (native?.shareText) {
      native.shareText(title, text);
      return;
    }
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text });
        return;
      } catch (error) {
        // A cancelled share is not a failure, so it says nothing and copies nothing.
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Copied. Paste it into Viber, Messenger or Messages.');
    } catch {
      setNotice('This phone cannot share. Use Print / Save as PDF instead.');
    }
  }

  return (
    <Modal
      title={`${data.title} for the customer`}
      subtitle={`#${data.number} · ${data.customerName}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <div className="invoice-foot-note muted">
            Print the full page, or share a short copy as text.
          </div>
          <div className="foot-actions">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button variant="secondary" onClick={() => void share()}>
              Share
            </Button>
            <Button onClick={print}>Print / Save as PDF</Button>
          </div>
        </>
      }
    >
      <Paper data={data} money={money} />
      {notice ? (
        <p className="field-hint invoice-notice" role="status">
          {notice}
        </p>
      ) : null}
      {/* The same sheet the print dialog prints. It is off screen until then. */}
      {createPortal(
        <div className="print-sheet" aria-hidden="true">
          <Paper data={data} money={money} />
        </div>,
        document.body,
      )}
    </Modal>
  );
}
