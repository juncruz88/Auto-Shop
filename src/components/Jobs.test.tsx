// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Jobs from './Jobs';
import { addDays, prettyDate, today } from '../lib/format';
import type { CreditMove, DayClose, Job, Payment } from '../types';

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
    ] as Job[],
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

// The one saved job the mock starts with, kept so a test can put it back.
const savedJob = mocks.state.jobs[0];

describe('estimates to follow up', () => {
  afterEach(() => {
    cleanup();
    mocks.state.jobs = [savedJob];
  });

  it('lists a waiting quote with its age, the longest wait first', () => {
    const twoDaysAgo = new Date();
    twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
    mocks.state.jobs = [
      {
        ...savedJob,
        id: 'job-new',
        number: 1045,
        status: 'estimate',
        createdAt: twoDaysAgo.toISOString(),
      },
      {
        ...savedJob,
        id: 'job-old',
        number: 1042,
        status: 'estimate',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    render(<Jobs />);

    expect(screen.getByRole('heading', { name: 'Estimates to follow up' })).toBeTruthy();
    expect(screen.getByText('2 quotes still open')).toBeTruthy();
    const rows = screen.getAllByRole('button', { name: /Open estimate #/ });
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Open estimate #1042 for Ana Cruz',
      'Open estimate #1045 for Ana Cruz',
    ]);
    expect(screen.getAllByText('₱120.00').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('2 days')).toBeTruthy();
  });

  it('opens the quote from its row', () => {
    mocks.state.jobs = [{ ...savedJob, id: 'job-quote', number: 1042, status: 'estimate' }];

    render(<Jobs />);
    fireEvent.click(screen.getByRole('button', { name: 'Open estimate #1042 for Ana Cruz' }));

    expect(screen.getByText('Work order #1042')).toBeTruthy();
  });

  it('caps the card at five quotes and shows all estimates from the link', () => {
    mocks.state.jobs = Array.from({ length: 6 }, (_, index) => ({
      ...savedJob,
      id: `job-quote-${index}`,
      number: 1040 + index,
      status: 'estimate' as const,
      createdAt: new Date(Date.now() - index * 86_400_000).toISOString(),
    }));

    render(<Jobs />);

    expect(screen.getAllByRole('button', { name: /Open estimate #/ })).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'See all estimates' }));
    expect(screen.getByRole('button', { name: 'Estimate 6' }).className).toContain('active');
  });

  it('logs the customer answer with one tap', () => {
    mocks.dispatch.mockClear();
    mocks.state.jobs = [{ ...savedJob, id: 'job-quote', number: 1042, status: 'estimate' }];

    render(<Jobs />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Mark estimate #1042 as asked: No answer' }),
    );

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/followUp',
      id: 'job-quote',
      outcome: 'no-answer',
      date: today(),
    });
  });

  it('shows the last ask and why quotes are lost', () => {
    mocks.state.jobs = [
      {
        ...savedJob,
        id: 'job-no',
        number: 1042,
        status: 'estimate',
        followUp: { outcome: 'no', date: today() },
      },
      {
        ...savedJob,
        id: 'job-missed',
        number: 1045,
        status: 'estimate',
        followUp: { outcome: 'no-answer', date: '2026-01-03' },
      },
    ];

    render(<Jobs />);

    expect(screen.getByText('Asked today: No')).toBeTruthy();
    expect(screen.getByText('Asked Sat, Jan 3: No answer')).toBeTruthy();
    const summary = screen.getByText(/Last answers:/);
    expect(summary.textContent).toContain('1 no · 1 no answer');
    expect(summary.textContent).toContain('Lost: 2 quotes (no or no answer).');
  });
});

describe('comebacks', () => {
  afterEach(() => {
    cleanup();
    mocks.state.jobs = [savedJob];
  });

  it('lists each comeback with its note and days since completion, newest first', () => {
    mocks.state.jobs = [
      {
        ...savedJob,
        id: 'job-old',
        number: 1040,
        completedAt: '2026-01-05T10:00:00.000Z',
        comeback: { note: 'Brake noise came back', loggedAt: '2026-01-18T09:00:00.000Z' },
      },
      {
        ...savedJob,
        id: 'job-new',
        number: 1042,
        completedAt: '2026-02-01T10:00:00.000Z',
        comeback: { note: 'Oil leak returned', loggedAt: '2026-02-03T09:00:00.000Z' },
      },
      savedJob,
    ] as unknown as typeof mocks.state.jobs;

    render(<Jobs />);

    expect(screen.getByRole('heading', { name: 'Comebacks' })).toBeTruthy();
    expect(screen.getByText('2 comebacks logged')).toBeTruthy();
    const rows = screen.getAllByRole('button', { name: /Open comeback #/ });
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Open comeback #1042 for Ana Cruz',
      'Open comeback #1040 for Ana Cruz',
    ]);
    expect(screen.getByText('Oil leak returned')).toBeTruthy();
    expect(screen.getByText('Brake noise came back')).toBeTruthy();
    expect(screen.getByText('Returned 13 days after completion')).toBeTruthy();
    expect(screen.getByText('Returned 2 days after completion')).toBeTruthy();
  });

  it('opens the work order from its row', () => {
    mocks.state.jobs = [
      {
        ...savedJob,
        completedAt: '2026-01-05T10:00:00.000Z',
        comeback: { note: 'Brake noise came back', loggedAt: '2026-01-18T09:00:00.000Z' },
      },
    ] as unknown as typeof mocks.state.jobs;

    render(<Jobs />);
    fireEvent.click(screen.getByRole('button', { name: 'Open comeback #1043 for Ana Cruz' }));

    expect(screen.getByText('Work order #1043')).toBeTruthy();
  });

  it('shows no card when nothing came back', () => {
    render(<Jobs />);

    expect(screen.queryByRole('heading', { name: 'Comebacks' })).toBeNull();
  });
});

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

describe('repeating a work order', () => {
  afterEach(() => {
    cleanup();
    mocks.state.jobs = [savedJob];
    mocks.dispatch.mockClear();
  });

  it('opens a new work order with the past lines and saves it as a new job', () => {
    mocks.state.jobs = [
      {
        ...savedJob,
        status: 'completed',
        completedAt: '2026-01-05T10:00:00.000Z',
        taxRate: 0.12,
        items: [{ ...savedJob.items[0], qty: 2, cost: 40 }],
      },
    ] as unknown as typeof mocks.state.jobs;

    render(<Jobs />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    expect(screen.getByText('Work order #1043')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Repeat work order' }));

    expect(screen.getByText('Repeat work order #1043')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create work order' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    const saved = (mocks.dispatch.mock.calls[0][0] as { job: Job }).job;
    expect(saved.id).not.toBe('job-1');
    expect(saved.number).toBe(1044);
    expect(saved.status).toBe('estimate');
    expect(saved.taxRate).toBe(0);
    expect(saved.items).toEqual([
      expect.objectContaining({ description: 'Brake job', qty: 2, unitPrice: 120, cost: 40 }),
    ]);
    expect(mocks.state.jobs).toHaveLength(1);
  });
});

describe('quick sale', () => {
  afterEach(() => {
    cleanup();
    mocks.state.dayCloses = [];
  });

  it('opens the quick sale screen from the Work orders header', () => {
    render(<Jobs />);

    fireEvent.click(screen.getByRole('button', { name: 'Quick sale' }));

    expect(screen.getByRole('dialog', { name: 'Quick sale' })).toBeTruthy();
    expect(
      screen.getByText('For a walk-in customer. Saves a paid work order under Walk-in.'),
    ).toBeTruthy();
  });
});

describe('photos on work orders', () => {
  afterEach(() => {
    cleanup();
    mocks.state.jobs = [savedJob];
  });

  it('shows how many photos the work order holds', () => {
    mocks.state.jobs = [
      {
        ...savedJob,
        photos: [
          { id: 'p1', dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', addedAt: '2026-01-10T09:00:00.000Z' },
          { id: 'p2', dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', addedAt: '2026-01-11T09:00:00.000Z' },
        ],
      },
    ] as unknown as typeof mocks.state.jobs;

    render(<Jobs />);

    expect(screen.getAllByText(/2 photos/).length).toBeGreaterThan(0);
  });
});
