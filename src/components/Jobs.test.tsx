// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Jobs from './Jobs';
import { addDays, prettyDate } from '../lib/format';
import type { CreditMove, DayClose, Payment } from '../types';

const mocks = vi.hoisted(() => ({
  state: {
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
    vehicles: [
      {
        id: 'veh-1',
        customerId: 'cust-1',
        year: 2020,
        make: 'Toyota',
        model: 'Hilux',
        vin: '',
        plate: 'ABC 123',
        mileage: 45000,
      },
    ],
    items: [],
    jobs: [
      {
        id: 'job-1',
        number: 1043,
        customerId: 'cust-1',
        vehicleId: 'veh-1',
        status: 'completed',
        technician: '',
        promisedAt: '2026-01-01',
        mileageIn: 0,
        notes: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        items: [
          { id: 'line-1', kind: 'labor', description: 'Brake job', qty: 1, unitPrice: 120 },
        ],
      },
    ],
    payments: [] as Payment[],
    creditMoves: [] as CreditMove[],
    dayCloses: [] as DayClose[],
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1044,
    taxRate: 0,
  },
  dispatch: vi.fn(),
  money: (value: number) => `₱${value.toFixed(2)}`,
}));

vi.mock('../store', () => ({
  useShop: () => ({
    state: mocks.state,
    dispatch: mocks.dispatch,
    money: mocks.money,
  }),
}));

const receipt = (amount: number): Payment => ({
  id: 'p1',
  jobId: 'job-1',
  amount,
  method: 'cash',
  reference: '',
  date: '2026-01-02',
  createdAt: '2026-01-02T00:00:00.000Z',
});

const refund = (amount: number): CreditMove => ({
  id: 'm1',
  fromJobId: 'job-1',
  amount,
  kind: 'refund',
  method: 'cash',
  reference: '',
  date: '2026-01-03',
  createdAt: '2026-01-03T00:00:00.000Z',
});

const close = (date: string): DayClose => ({
  id: `close-${date}`,
  date,
  countedCash: 120,
  expectedCash: 120,
  expectedGcash: 0,
  expectedMaya: 0,
  expectedBank: 0,
  expectedTotal: 120,
  variance: 0,
  note: '',
  closedAt: `${date}T20:00:00.000Z`,
});

const deleteButton = () => screen.getAllByRole('button', { name: 'Delete' })[0];

describe('deleting a work order', () => {
  let confirm: ReturnType<typeof vi.spyOn>;
  let alert: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.state.jobs = mocks.state.jobs.slice(0, 1);
    mocks.state.payments = [];
    mocks.state.creditMoves = [];
    mocks.state.dayCloses = [];
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('names the receipts and refunds a delete would erase', () => {
    mocks.state.payments = [receipt(120)];
    mocks.state.creditMoves = [refund(20)];

    render(<Jobs />);
    fireEvent.click(deleteButton());

    expect(confirm).toHaveBeenCalledTimes(1);
    const warning = String(confirm.mock.calls[0][0]);
    expect(warning).toContain('#1043 still holds money');
    expect(warning).toContain('1 receipt: ₱120.00');
    expect(warning).toContain('1 refund: ₱20.00');
    expect(warning).toContain('Cash-up');
    expect(warning).toContain('cannot be undone');
  });

  it('names each past day a delete would rewrite', () => {
    const first = addDays(-4);
    const second = addDays(-2);
    mocks.state.payments = [
      { ...receipt(100), id: 'p1', date: first },
      { ...receipt(50), id: 'p2', date: second },
    ];

    render(<Jobs />);
    fireEvent.click(deleteButton());

    expect(confirm).toHaveBeenCalledTimes(1);
    const question = String(confirm.mock.calls[0][0]);
    expect(question).toContain(`records dated ${prettyDate(first)} and ${prettyDate(second)}`);
    expect(question).toContain('Cash-up totals for those past days');
    expect(question).toContain('Delete work order #1043?');
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('stops the delete when the warning is cancelled', () => {
    mocks.state.payments = [receipt(120)];

    render(<Jobs />);
    fireEvent.click(deleteButton());

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('deletes only after the warning is confirmed', () => {
    mocks.state.payments = [receipt(120)];
    confirm.mockReturnValue(true);

    render(<Jobs />);
    fireEvent.click(deleteButton());

    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'job/delete', id: 'job-1' });
  });

  it('keeps a plain question when the work order holds no money', () => {
    confirm.mockReturnValue(true);

    render(<Jobs />);
    fireEvent.click(deleteButton());

    const question = String(confirm.mock.calls[0][0]);
    expect(question).toBe('Delete work order #1043?');
    expect(question).not.toContain('receipt');
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'job/delete', id: 'job-1' });
  });

  it('stops a delete when another work order moved credit onto this one', () => {
    mocks.state.jobs = [
      ...mocks.state.jobs,
      { ...mocks.state.jobs[0], id: 'job-2', number: 1041, status: 'in-progress' as const },
    ];
    mocks.state.creditMoves = [
      {
        id: 'm1',
        fromJobId: 'job-2',
        toJobId: 'job-1',
        amount: 20,
        kind: 'transfer',
        reference: '',
        date: '2026-01-03',
        createdAt: '2026-01-03T00:00:00.000Z',
      },
    ];

    render(<Jobs />);
    fireEvent.click(deleteButton());

    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(String(alert.mock.calls[0][0])).toContain('from #1041');
  });

  it('blocks a delete from a closed day before it asks', () => {
    mocks.state.payments = [receipt(120)];
    mocks.state.dayCloses = [close('2026-01-02')];

    render(<Jobs />);
    fireEvent.click(deleteButton());

    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(String(alert.mock.calls[0][0])).toContain('closed in Cash-up');
  });
});
