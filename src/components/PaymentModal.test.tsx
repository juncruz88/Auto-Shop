// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PaymentModal from './PaymentModal';
import { addDays, today } from '../lib/format';
import type { CreditMove, DayClose, Job, Payment } from '../types';

const mocks = vi.hoisted(() => {
  const job = {
    id: 'job-1',
    number: 1043,
    customerId: 'cust-1',
    vehicleId: 'veh-1',
    status: 'in-progress' as const,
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

const receipt = (amount: number, date = today()): Payment => ({
  id: 'p1',
  jobId: 'job-1',
  amount,
  method: 'cash',
  reference: '',
  date,
  createdAt: `${date}T09:00:00.000Z`,
});

const closeOf = (date: string): DayClose => ({
  id: `close-${date}`,
  date,
  countedCash: 3200,
  expectedCash: 3200,
  expectedGcash: 0,
  expectedMaya: 0,
  expectedBank: 0,
  expectedTotal: 3200,
  variance: 0,
  note: '',
  closedAt: `${date}T20:00:00.000Z`,
});

const dateField = () => screen.getByLabelText('Payment date');
const recordButton = () => screen.getByRole('button', { name: 'Record payment' });

describe('PaymentModal receipt date', () => {
  let confirm: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.onClose.mockClear();
    mocks.state.payments = [];
    mocks.state.creditMoves = [];
    mocks.state.dayCloses = [];
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('asks before a receipt dated in the past changes an old Cash-up day', () => {
    const past = addDays(-5);

    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.change(dateField(), { target: { value: past } });
    fireEvent.click(recordButton());

    expect(confirm).toHaveBeenCalledTimes(1);
    const question = String(confirm.mock.calls[0][0]);
    expect(question).toContain('dated');
    expect(question).toContain('Cash-up total for that past day');
    expect(question).toContain('₱100.00');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(mocks.onClose).not.toHaveBeenCalled();
  });

  it('refuses a receipt on a closed past day before any question', () => {
    const past = addDays(-5);
    mocks.state.dayCloses = [closeOf(past)];

    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.change(dateField(), { target: { value: past } });
    fireEvent.click(recordButton());

    // The count on that day stays as it was taken, so no question is needed.
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('is closed in Cash-up');
  });

  it('records the past receipt once the warning is confirmed', () => {
    const past = addDays(-5);
    confirm.mockReturnValue(true);

    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.change(dateField(), { target: { value: past } });
    fireEvent.click(recordButton());

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'payment/add',
      payment: expect.objectContaining({ jobId: 'job-1', amount: 100, date: past }),
    });
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });

  it('asks nothing for a receipt dated today', () => {
    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(recordButton());

    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'payment/add',
      payment: expect.objectContaining({ amount: 100, date: today() }),
    });
  });
});

describe('PaymentModal undo', () => {
  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.onClose.mockClear();
    mocks.state.payments = [receipt(100)];
    mocks.state.creditMoves = [];
    mocks.state.dayCloses = [];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('asks before it deletes a receipt dated in the past', () => {
    mocks.state.payments = [receipt(100, addDays(-4))];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete payment of ₱100.00' }));

    const question = String(confirm.mock.calls[0][0]);
    expect(question).toContain('This receipt is dated');
    expect(question).toContain('Cash-up total for that past day');
    expect(mocks.dispatch).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete payment of ₱100.00' }));
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'payment/delete', id: 'p1' });
  });

  it('asks the same way before it undoes a refund dated in the past', () => {
    mocks.state.payments = [receipt(150, today())];
    mocks.state.creditMoves = [
      {
        id: 'm1',
        fromJobId: 'job-1',
        amount: 20,
        kind: 'refund',
        method: 'cash',
        reference: '',
        date: addDays(-3),
        createdAt: `${addDays(-3)}T09:00:00.000Z`,
      },
    ];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo credit move of ₱20.00' }));

    const question = String(confirm.mock.calls[0][0]);
    expect(question).toContain('This refund is dated');
    expect(question).toContain('Cash-up total for that past day');
    expect(question).toContain('₱20.00');
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('asks before the undo bar puts a past receipt back', () => {
    const past = addDays(-4);
    mocks.state.payments = [receipt(100, past)];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete payment of ₱100.00' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    const question = String(confirm.mock.calls[1][0]);
    expect(question).toContain('This receipt is dated');
    expect(question).toContain('Put this ₱100.00 receipt back?');
    expect(mocks.dispatch).toHaveBeenLastCalledWith({
      type: 'payment/add',
      payment: expect.objectContaining({ id: 'p1', amount: 100 }),
    });
  });

  it('keeps the undo offer when the user backs out of the warning', () => {
    const past = addDays(-4);
    mocks.state.payments = [receipt(100, past)];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete payment of ₱100.00' }));
    confirm.mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(mocks.dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'payment/add' }),
    );
    expect(screen.getByText(/Receipt of ₱100.00 on #1043 deleted/i)).toBeTruthy();
  });

  it('lets a deleted receipt come back with one press', () => {
    render(<PaymentModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete payment of ₱100.00' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'payment/delete', id: 'p1' });
    expect(screen.getByText(/Receipt of ₱100.00 on #1043 deleted/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'payment/add',
      payment: expect.objectContaining({ id: 'p1', amount: 100 }),
    });
  });
});
