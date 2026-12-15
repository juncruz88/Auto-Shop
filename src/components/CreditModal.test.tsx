// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CreditModal from './CreditModal';
import { addDays } from '../lib/format';
import type { CreditMove, DayClose, Payment } from '../types';

const mocks = vi.hoisted(() => {
  const job = {
    id: 'job-1',
    number: 1043,
    customerId: 'cust-1',
    vehicleId: 'veh-1',
    status: 'completed' as const,
    technician: '',
    promisedAt: '2026-01-01',
    mileageIn: 0,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    items: [
      { id: 'line-1', kind: 'labor' as const, description: 'Brake job', qty: 1, unitPrice: 100 },
    ],
  };
  const state = {
    customers: [
      {
        id: 'cust-1',
        name: 'Ana Cruz',
        phone: '',
        email: '',
        address: '',
        notes: '',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    vehicles: [],
    items: [],
    jobs: [job],
    payments: [] as Payment[],
    creditMoves: [] as CreditMove[],
    dayCloses: [] as DayClose[],
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1044,
    taxRate: 0,
  };
  return { job, state, dispatch: vi.fn(), onClose: vi.fn() };
});

vi.mock('../store', () => ({
  useShop: () => ({
    state: mocks.state,
    dispatch: mocks.dispatch,
    money: (value: number) => `₱${value.toFixed(2)}`,
  }),
}));

const overpaid = (amount: number, extra: Partial<Payment> = {}): Payment => ({
  id: 'p1',
  jobId: 'job-1',
  amount,
  method: 'cash',
  reference: '',
  date: '2026-01-02',
  createdAt: '2026-01-02T00:00:00.000Z',
  ...extra,
});

const close = (date: string): DayClose => ({
  id: `close-${date}`,
  date,
  countedCash: 150,
  expectedCash: 150,
  expectedGcash: 0,
  expectedMaya: 0,
  expectedBank: 0,
  expectedTotal: 150,
  variance: 0,
  note: '',
  closedAt: `${date}T20:00:00.000Z`,
});

const refundDate = () => screen.getByLabelText('Refund date');
const refundButton = () => screen.getByRole('button', { name: 'Refund credit' }) as HTMLButtonElement;
const amountField = () => screen.getByLabelText(/Amount/) as HTMLInputElement;
const referenceField = () => screen.getByLabelText(/Reference/) as HTMLInputElement;

describe('a refund dated in the past', () => {
  let confirm: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.onClose.mockClear();
    mocks.state.payments = [overpaid(150)];
    mocks.state.creditMoves = [];
    mocks.state.dayCloses = [];
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('asks before it changes an old day, and stops when cancelled', () => {
    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '20' } });
    fireEvent.change(refundDate(), { target: { value: addDays(-3) } });
    fireEvent.click(refundButton());

    expect(confirm).toHaveBeenCalledTimes(1);
    const question = String(confirm.mock.calls[0][0]);
    expect(question).toContain('This refund is dated');
    expect(question).toContain('Cash-up total for that past day');
    expect(question).toContain('₱20.00');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(mocks.onClose).not.toHaveBeenCalled();
  });

  it('refuses a refund on a closed past day before any question', () => {
    const past = addDays(-3);
    mocks.state.dayCloses = [{ ...close(past), countedCash: 3200 }];

    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '20' } });
    fireEvent.change(refundDate(), { target: { value: past } });
    fireEvent.click(refundButton());

    // The count on that day stays as it was taken, so no question is needed.
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Cash-up is already closed');
  });

  it('saves the refund once the warning is confirmed', () => {
    confirm.mockReturnValue(true);

    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '20' } });
    fireEvent.change(refundDate(), { target: { value: addDays(-3) } });
    fireEvent.click(refundButton());

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'credit/move',
      move: expect.objectContaining({ fromJobId: 'job-1', amount: 20, kind: 'refund' }),
    });
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });

  it('says nothing for a refund dated today', () => {
    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '20' } });
    fireEvent.click(refundButton());

    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
  });

  it('never asks for a transfer, which leaves Cash-up alone', () => {
    mocks.state.jobs = [
      mocks.job,
      {
        ...mocks.job,
        id: 'job-2',
        number: 1041,
        items: [
          { id: 'line-2', kind: 'labor' as const, description: 'Service', qty: 1, unitPrice: 80 },
        ],
      },
    ];

    render(<CreditModal job={mocks.job} mode="transfer" onClose={mocks.onClose} />);
    fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply credit' }));

    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'credit/move',
      move: expect.objectContaining({ kind: 'transfer', toJobId: 'job-2' }),
    });
  });
});

describe('a refused credit move', () => {
  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.onClose.mockClear();
    mocks.state.payments = [overpaid(150)];
    mocks.state.creditMoves = [];
    mocks.state.dayCloses = [];
  });

  afterEach(() => {
    cleanup();
  });

  it('stays open and names the closed day instead of closing as if it worked', () => {
    mocks.state.dayCloses = [close('2026-01-05')];

    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '20' } });
    fireEvent.change(refundDate(), { target: { value: '2026-01-05' } });
    fireEvent.click(refundButton());

    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(mocks.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain(
      'Cash-up is already closed for 2026-01-05',
    );
  });

  it('saves a refund on an open day and closes', () => {
    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '50' } });
    fireEvent.change(refundDate(), { target: { value: addDays(1) } });
    fireEvent.click(refundButton());

    expect(screen.queryByRole('alert')).toBeNull();
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'credit/move',
      move: expect.objectContaining({ fromJobId: 'job-1', amount: 50, kind: 'refund' }),
    });
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });

  it('clears the reason once the refund date changes to an open day', () => {
    mocks.state.dayCloses = [close('2026-01-05')];

    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '20' } });
    fireEvent.change(refundDate(), { target: { value: '2026-01-05' } });
    fireEvent.click(refundButton());
    expect(screen.getByRole('alert')).toBeTruthy();

    fireEvent.change(refundDate(), { target: { value: addDays(1) } });
    fireEvent.click(refundButton());

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('starting a refund', () => {
  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.onClose.mockClear();
    mocks.state.payments = [overpaid(150)];
    mocks.state.creditMoves = [];
    mocks.state.dayCloses = [];
  });

  afterEach(() => {
    cleanup();
  });

  it('opens with an empty amount so the whole credit is never paid out by one press', () => {
    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);

    expect(amountField().value).toBe('');
    expect(refundButton().disabled).toBe(true);
    expect(screen.getByText(/Enter the amount to pay out/)).toBeTruthy();
  });

  it('follows the method of the newest receipt on the work order', () => {
    mocks.state.payments = [
      overpaid(80, { id: 'p1', method: 'cash', date: '2026-01-02' }),
      overpaid(70, { id: 'p2', method: 'gcash', date: '2026-01-05' }),
    ];

    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);

    expect((screen.getByLabelText('Refund method') as HTMLSelectElement).value).toBe('gcash');
  });

  it('asks for a reference before a large refund is paid out', () => {
    mocks.state.payments = [overpaid(1200)];

    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '1000' } });

    expect(screen.getByText(/Required for refunds of ₱1000.00 or more/)).toBeTruthy();
    expect(refundButton().disabled).toBe(true);

    fireEvent.change(referenceField(), { target: { value: 'PAY-1' } });
    fireEvent.click(refundButton());

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'credit/move',
      move: expect.objectContaining({ amount: 1000, kind: 'refund', reference: 'PAY-1' }),
    });
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });

  it('still saves a small refund without a reference', () => {
    render(<CreditModal job={mocks.job} mode="refund" onClose={mocks.onClose} />);
    fireEvent.change(amountField(), { target: { value: '20' } });

    expect(refundButton().disabled).toBe(false);
    fireEvent.click(refundButton());

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'credit/move',
      move: expect.objectContaining({ amount: 20, reference: '' }),
    });
  });
});
