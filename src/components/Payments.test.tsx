// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Payments from './Payments';
import { addDays, today } from '../lib/format';
import { birQuarter } from '../lib/bir';
import type { CreditMove, Expense, Job, Payment } from '../types';

const mocks = vi.hoisted(() => {
  const job: Job = {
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
        tin: '123-456-789-00000',
        notes: '',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    vehicles: [],
    items: [],
    jobs: [job],
    payments: [] as Payment[],
    creditMoves: [] as CreditMove[],
    expenses: [] as Expense[],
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
    mocks.state.expenses = [];
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (navigator as { share?: unknown }).share;
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it('messages a customer every unpaid work order and the total due', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    mocks.state.jobs = [
      mocks.job,
      { ...mocks.job, id: 'job-2', number: 1047 },
    ];

    render(<Payments />);
    const card = screen
      .getByRole('heading', { name: 'Who owes money' })
      .closest('.card') as HTMLElement;
    const row = within(card).getByText('Ana Cruz').closest('.row') as HTMLElement;
    fireEvent.click(
      within(row).getByRole('button', { name: "Message customer about Ana Cruz's balance" }),
    );

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const shared = share.mock.calls[0][0] as { title: string; text: string };
    expect(shared.title).toContain('Ridgeline Auto Service');
    expect(shared.text).toContain('Hi Ana Cruz,');
    expect(shared.text).toContain('Unpaid work orders: #1043, #1047');
    expect(shared.text).toContain('Total due: ₱200.00');
  });

  it('copies the balance message and says so when the phone cannot share', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<Payments />);
    fireEvent.click(
      screen.getByRole('button', { name: "Message customer about Ana Cruz's balance" }),
    );

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain(
        'Copied. Paste it into Viber, Messenger or Messages.',
      ),
    );
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain('Total due: ₱100.00');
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

describe('sales and tax by month', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (URL as { createObjectURL?: unknown }).createObjectURL;
    delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
    mocks.state.jobs = [mocks.job];
  });

  it('shows the sales, tax and total for this month', () => {
    const thisMonth = `${today().slice(0, 7)}-10T10:00:00.000Z`;
    mocks.state.jobs = [
      {
        ...mocks.job,
        id: 'job-a',
        completedAt: thisMonth,
        taxRate: 0.12,
        items: [{ ...mocks.job.items[0], kind: 'labor', unitPrice: 1000 }],
      },
      {
        ...mocks.job,
        id: 'job-b',
        number: 1044,
        completedAt: thisMonth,
        taxRate: 0.12,
        discountRate: 0.2,
        items: [{ ...mocks.job.items[0], kind: 'part', unitPrice: 500 }],
      },
      {
        ...mocks.job,
        id: 'job-c',
        number: 1045,
        completedAt: thisMonth,
        taxRate: 0.12,
        taxExempt: true,
        items: [{ ...mocks.job.items[0], kind: 'part', unitPrice: 200 }],
      },
      {
        ...mocks.job,
        id: 'job-d',
        number: 1046,
        status: 'in-progress',
        completedAt: thisMonth,
        items: [{ ...mocks.job.items[0], unitPrice: 900 }],
      },
    ];

    render(<Payments />);

    const card = screen
      .getByRole('heading', { name: 'Sales and tax' })
      .closest('.card') as HTMLElement;
    // 1000 at 12% is 1120. 500 less a 20% discount is 400, at 12% is 448.
    // 200 exempt adds 200. Sales before tax: 1000 + 400 + 200 = 1600.
    expect(card.textContent).toContain('₱1600.00');
    expect(card.textContent).toContain('₱168.00');
    expect(card.textContent).toContain('₱1768.00');
    expect(card.textContent).toContain('₱100.00 discount');
    expect(card.textContent).toContain('₱200.00 sales exempt');
    expect(card.textContent).toContain('3 work orders');
    expect(card.textContent).not.toContain('₱900.00');
  });

  it('counts a job by another month when that month is picked', () => {
    mocks.state.jobs = [
      {
        ...mocks.job,
        completedAt: '2020-01-15T10:00:00.000Z',
        taxRate: 0.1,
        items: [{ ...mocks.job.items[0], unitPrice: 250 }],
      },
    ];

    render(<Payments />);

    const card = screen
      .getByRole('heading', { name: 'Sales and tax' })
      .closest('.card') as HTMLElement;
    expect(card.textContent).toContain('No completed work orders');

    fireEvent.change(screen.getByLabelText('Sales and tax month'), {
      target: { value: '2020-01' },
    });

    expect((screen.getByLabelText('Sales and tax month') as HTMLInputElement).value).toBe(
      '2020-01',
    );
    expect(card.textContent).toContain('₱250.00');
    expect(card.textContent).toContain('₱25.00');
    expect(card.textContent).toContain('₱275.00');
    expect(card.textContent).toContain('1 work order');
  });

  it('downloads the month sales as a CSV file', async () => {
    const month = today().slice(0, 7);
    mocks.state.jobs = [
      {
        ...mocks.job,
        completedAt: `${month}-10T10:00:00.000Z`,
        taxRate: 0.12,
        items: [{ ...mocks.job.items[0], kind: 'labor', unitPrice: 100 }],
      },
    ];
    mocks.state.payments = [];
    mocks.state.creditMoves = [];
    const create = vi.fn((_blob: Blob) => 'blob:sales');
    Object.defineProperty(URL, 'createObjectURL', { value: create, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    let filename = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });

    render(<Payments />);
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));

    expect(filename).toBe(`ridgeline-auto-service-sales-${month}.csv`);
    const text = await create.mock.calls[0][0].text();
    expect(text).toContain('Work order,Date,Customer,Sales before tax,Discount,Tax,Total');
    expect(text).toContain(`1043,${month}-10,Ana Cruz,100.00,0.00,12.00,112.00`);
    expect(screen.getByRole('status').textContent).toContain('Sales file downloaded');
  });
});

describe('BIR tax filing', () => {
  const thisQuarterJobs = () => {
    const month = today().slice(0, 7);
    return [
      {
        ...mocks.job,
        id: 'job-a',
        completedAt: `${month}-10T10:00:00.000Z`,
        taxRate: 0.12,
        items: [{ ...mocks.job.items[0], kind: 'labor' as const, unitPrice: 1000 }],
      },
      {
        ...mocks.job,
        id: 'job-b',
        number: 1044,
        completedAt: `${month}-11T10:00:00.000Z`,
        taxRate: 0.12,
        discountKind: 'senior' as const,
        discountRate: 0.2,
        items: [{ ...mocks.job.items[0], kind: 'part' as const, unitPrice: 500 }],
      },
      {
        ...mocks.job,
        id: 'job-c',
        number: 1045,
        completedAt: `${month}-12T10:00:00.000Z`,
        taxRate: 0.12,
        taxExempt: true,
        items: [{ ...mocks.job.items[0], kind: 'part' as const, unitPrice: 200 }],
      },
    ];
  };

  beforeEach(() => {
    mocks.state.payments = [];
    mocks.state.creditMoves = [];
    mocks.state.expenses = [];
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (URL as { createObjectURL?: unknown }).createObjectURL;
    delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
    mocks.state.jobs = [mocks.job];
  });

  it('shows the quarter figures and forms for the chosen tax type', () => {
    mocks.state.jobs = thisQuarterJobs();

    render(<Payments />);

    const card = screen
      .getByRole('heading', { name: 'BIR tax filing' })
      .closest('.card') as HTMLElement;
    // 1000 at 12% is 120. 500 less 20% is 400, at 12% is 48. 200 is exempt.
    expect(card.textContent).toContain('VATable sales');
    expect(card.textContent).toContain('₱1400.00');
    expect(card.textContent).toContain('₱200.00');
    expect(card.textContent).toContain('₱168.00');
    expect(card.textContent).toContain('2550Q');
    const quarter = birQuarter(today().slice(0, 7));
    expect(card.textContent).toContain(quarter.quarter === 4 ? 'Annual ITR' : '1701Q / 1702Q');

    fireEvent.change(within(card).getByLabelText('BIR tax type'), {
      target: { value: 'percentage' },
    });

    expect(card.textContent).toContain('2551Q');
    expect(card.textContent).not.toContain('2550Q');
    expect(card.textContent).toContain('₱1600.00');
    expect(card.textContent).toContain('₱48.00');

    fireEvent.change(within(card).getByLabelText('BIR tax type'), {
      target: { value: 'income8' },
    });

    expect(card.textContent).toContain('8% income tax uses yearly sales');
    expect(card.textContent).not.toContain('2551Q');
  });

  it('downloads the BIR sales journal for the quarter', async () => {
    const month = today().slice(0, 7);
    const quarter = birQuarter(month);
    mocks.state.jobs = [
      {
        ...mocks.job,
        completedAt: `${month}-10T10:00:00.000Z`,
        taxRate: 0.12,
        items: [{ ...mocks.job.items[0], kind: 'labor', unitPrice: 100 }],
      },
    ];
    const create = vi.fn((_blob: Blob) => 'blob:bir-sales');
    Object.defineProperty(URL, 'createObjectURL', { value: create, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    let filename = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });

    render(<Payments />);
    fireEvent.click(screen.getByRole('button', { name: 'Download BIR sales journal' }));

    expect(filename).toBe(
      `ridgeline-auto-service-bir-sales-journal-${quarter.year}-Q${quarter.quarter}.csv`,
    );
    const text = await create.mock.calls[0][0].text();
    expect(text).toContain(
      "Date,Customer's TIN,Customer's Name,Address,Description,Reference/Document No.,Amount,Discount,VAT Amount (Output Tax),Net Sales",
    );
    expect(text).toContain(
      `${month}-10,123-456-789-00000,Ana Cruz,,Brake job,1043,100.00,0.00,12.00,100.00`,
    );
    expect(screen.getByRole('status').textContent).toContain('BIR sales journal downloaded');
  });
});

describe('shop expenses and profit after costs', () => {
  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.state.jobs = [mocks.job];
    mocks.state.payments = [];
    mocks.state.creditMoves = [];
    mocks.state.expenses = [];
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mocks.state.expenses = [];
  });

  it('opens the add expense dialog from the Shop expenses card', () => {
    render(<Payments />);

    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(screen.getByRole('dialog', { name: 'Add expense' })).toBeTruthy();
  });

  it('shows profit after line costs and shop expenses', () => {
    const day = today();
    mocks.state.jobs = [
      {
        ...mocks.job,
        completedAt: `${day}T10:00:00.000Z`,
        items: [{ ...mocks.job.items[0], unitPrice: 100, cost: 40 }],
      },
    ];
    mocks.state.expenses = [
      {
        id: 'exp-1',
        date: day,
        category: 'utilities',
        description: 'Electric bill',
        amount: 25,
        createdAt: `${day}T09:00:00.000Z`,
      },
    ];

    render(<Payments />);

    const card = screen
      .getByRole('heading', { name: 'Profit after expenses' })
      .closest('.card') as HTMLElement;
    const allTime = within(card).getByText('All time').closest('.cash-figure') as HTMLElement;
    expect(allTime.textContent).toContain('₱35.00');
    expect(allTime.textContent).toContain('Billed ₱100.00 · cost ₱40.00');
    expect(allTime.textContent).toContain('Expenses ₱25.00 · 1 expense');
  });

  it('lists an expense and asks before deleting it', () => {
    const expense: Expense = {
      id: 'exp-1',
      date: today(),
      category: 'rent',
      description: 'Shop rent',
      amount: 800,
      createdAt: `${today()}T08:00:00.000Z`,
    };
    mocks.state.expenses = [expense];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<Payments />);

    const card = screen
      .getByRole('heading', { name: 'Shop expenses' })
      .closest('.card') as HTMLElement;
    expect(card.textContent).toContain('Shop rent');
    expect(card.textContent).toContain('Rent');
    expect(card.textContent).toContain('₱800.00 in total');

    fireEvent.click(within(card).getByRole('button', { name: 'Delete expense Shop rent' }));

    expect(confirm).toHaveBeenCalledWith('Delete this ₱800.00 expense?');
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'expense/delete', id: 'exp-1' });
  });
});
