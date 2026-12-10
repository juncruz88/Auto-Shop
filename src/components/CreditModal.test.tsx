// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CreditModal from './CreditModal';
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

const overpaid = (amount: number): Payment => ({
  id: 'p1',
  jobId: 'job-1',
  amount,
  method: 'cash',
  reference: '',
  date: '2026-01-02',
  createdAt: '2026-01-02T00:00:00.000Z',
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
const refundButton = () => screen.getByRole('button', { name: 'Refund credit' });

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
    fireEvent.change(refundDate(), { target: { value: '2026-01-06' } });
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
    fireEvent.change(refundDate(), { target: { value: '2026-01-05' } });
    fireEvent.click(refundButton());
    expect(screen.getByRole('alert')).toBeTruthy();

    fireEvent.change(refundDate(), { target: { value: '2026-01-06' } });
    fireEvent.click(refundButton());

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });
});
