// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Payments from './Payments';
import { addDays, today } from '../lib/format';
import type { CreditMove, Payment } from '../types';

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
    dayCloses: [],
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1044,
    taxRate: 0,
  };
  return { job, state, dispatch: vi.fn(), money: (value: number) => `₱${value.toFixed(2)}` };
});

vi.mock('../store', () => ({
  useShop: () => ({
    state: mocks.state,
    dispatch: mocks.dispatch,
    money: mocks.money,
  }),
}));

const receipt = (
  id: string,
  amount: number,
  date = today(),
  method: Payment['method'] = 'cash',
): Payment => ({
  id,
  jobId: 'job-1',
  amount,
  method,
  reference: '',
  date,
  createdAt: `${date}T00:00:00.000Z`,
});

const refund = (id: string, amount: number, date = today()): CreditMove => ({
  id,
  fromJobId: 'job-1',
  amount,
  kind: 'refund',
  method: 'cash',
  reference: '',
  date,
  createdAt: `${date}T00:00:00.000Z`,
});

describe('collections page money safety', () => {
  let confirm: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.state.jobs = [mocks.job];
    mocks.state.payments = [];
    mocks.state.creditMoves = [];
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows each work order number and opens it', () => {
    mocks.state.jobs = [
      mocks.job,
      { ...mocks.job, id: 'job-2', number: 1047 },
    ];
    render(<Payments />);

    expect(screen.getByRole('button', { name: 'Open work order 1047 for Ana Cruz' })).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Open work order 1043 for Ana Cruz' }),
    );

    expect(screen.getByRole('dialog', { name: 'Work order #1043' })).toBeTruthy();
  });

  it('shows the credit the shop owes customers', () => {
    mocks.state.payments = [receipt('p1', 150)];

    render(<Payments />);

    const stat = screen.getByText('Credit held').closest('.stat');
    expect(stat?.textContent).toContain('₱50.00');
    expect(stat?.textContent).toContain('1 work order with credit');
  });

  it('lists credit to use or refund and opens the work order', () => {
    mocks.state.payments = [receipt('p1', 150)];

    render(<Payments />);

    const open = screen.getByRole('button', {
      name: 'Open work order 1043 for Ana Cruz',
    });
    const row = open.closest('.row');
    expect(row?.textContent).toContain('Ana Cruz');
    expect(row?.textContent).toContain('₱50.00');

    fireEvent.click(open);

    expect(screen.getByRole('dialog', { name: 'Work order #1043' })).toBeTruthy();
  });

  it('lists each refund with its work order number and opens the work order', () => {
    mocks.state.payments = [receipt('p1', 150)];
    mocks.state.creditMoves = [refund('m1', 50)];

    render(<Payments />);

    const card = screen
      .getByRole('heading', { name: 'Refunds paid out' })
      .closest('.card') as HTMLElement;
    const open = within(card).getByRole('button', {
      name: 'Open work order 1043 for Ana Cruz',
    });
    expect(open.closest('.row')?.textContent).toContain('Ana Cruz');
    expect(open.closest('.row')?.textContent).toContain('-₱50.00');
    expect(card.textContent).toContain('₱50.00 paid in total');

    fireEvent.click(open);

    expect(screen.getByRole('dialog', { name: 'Work order #1043' })).toBeTruthy();
  });

  it('shows the week and month nets after refunds', () => {
    mocks.state.payments = [receipt('p1', 100), receipt('p2', 40, today(), 'gcash')];
    mocks.state.creditMoves = [refund('m1', 20)];

    render(<Payments />);

    const week = within(screen.getByRole('group', { name: 'This week' }));
    const weekTotal = week.getByText('₱120.00').closest('tr');
    expect(weekTotal?.textContent).toContain('₱140.00');
    expect(weekTotal?.textContent).toContain('-₱20.00');
    expect(week.getByText('GCash').closest('tr')?.textContent).toContain('₱40.00');

    const month = within(screen.getByRole('group', { name: 'This month' }));
    expect(month.getByText('₱120.00').closest('tr')?.textContent).toContain('₱140.00');
  });

  it('asks before it deletes a receipt dated in the past', () => {
    const past = addDays(-4);
    mocks.state.payments = [receipt('p1', 150, past)];
    confirm.mockReturnValue(false);

    render(<Payments />);
    // The page shows one day, so open the day the receipt sits on.
    fireEvent.change(screen.getByLabelText('Collections date'), { target: { value: past } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    const question = String(confirm.mock.calls[0][0]);
    expect(question).toContain('This receipt is dated');
    expect(question).toContain('Cash-up total for that past day');
    expect(question).toContain('₱150.00');
    expect(mocks.dispatch).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'payment/delete', id: 'p1' });
  });

  it('does not warn about the day for a receipt dated today', () => {
    mocks.state.payments = [receipt('p1', 150)];

    render(<Payments />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    const question = String(confirm.mock.calls[0][0]);
    expect(question).not.toContain('past day');
    expect(question).toContain('Delete this ₱150.00 payment?');
  });

  it('asks before the undo bar puts a past receipt back', () => {
    const past = addDays(-4);
    mocks.state.payments = [receipt('p1', 150, past)];

    render(<Payments />);
    fireEvent.change(screen.getByLabelText('Collections date'), { target: { value: past } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    const question = String(confirm.mock.calls[1][0]);
    expect(question).toContain('This receipt is dated');
    expect(question).toContain('Put this ₱150.00 receipt back?');
    expect(mocks.dispatch).toHaveBeenLastCalledWith({
      type: 'payment/add',
      payment: expect.objectContaining({ id: 'p1' }),
    });
  });

  it('offers an undo that puts back a deleted receipt', () => {
    const payment = receipt('p1', 150);
    mocks.state.payments = [payment];

    render(<Payments />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'payment/delete', id: 'p1' });
    expect(screen.getByText('Receipt of ₱150.00 on #1043 deleted.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(mocks.dispatch).toHaveBeenLastCalledWith({ type: 'payment/add', payment });
  });
});
