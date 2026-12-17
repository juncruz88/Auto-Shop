// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JobModal from './JobModal';
import { addDays, prettyDate, today } from '../lib/format';
import type { CreditMove, Job, Payment } from '../types';

const mocks = vi.hoisted(() => {
  const job = {
    id: 'job-1',
    number: 1043,
    customerId: 'cust-1',
    vehicleId: 'veh-1',
    status: 'approved',
    technician: '',
    promisedAt: '2026-01-01',
    mileageIn: 0,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    items: [
      { id: 'line-1', kind: 'labor', description: 'Brake job', qty: 1, unitPrice: 100 },
    ],
    taxRate: 0.0825,
  };
  const state = {
    customers: [
      {
        id: 'cust-1',
        name: 'Ana Cruz',
        phone: '0917 000 0000',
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
    jobs: [job],
    payments: [] as Payment[],
    creditMoves: [] as CreditMove[],
    dayCloses: [],
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1044,
    taxRate: 0.1,
  };
  return {
    job,
    state,
    dispatch: vi.fn(),
    onRepeat: vi.fn(),
    onClose: vi.fn(),
  };
});

vi.mock('../store', () => ({
  useShop: () => ({
    state: mocks.state,
    dispatch: mocks.dispatch,
    money: (value: number) => value.toFixed(2),
  }),
}));

const settledPayment = (amount: number): Payment => ({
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

const lineTotal = (description: string) =>
  screen.getByText(description).closest('.line-item')?.querySelector('.line-total')?.textContent;

beforeEach(() => {
  mocks.dispatch.mockReset();
  mocks.onRepeat.mockReset();
  mocks.onClose.mockReset();
  mocks.state.payments = [];
  mocks.state.creditMoves = [];
});

afterEach(() => {
  cleanup();
  delete (navigator as { share?: unknown }).share;
});

describe('JobModal customer message', () => {
  it('shares the shop name, work order, vehicle and amount due', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Message customer' }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const shared = share.mock.calls[0][0] as { title: string; text: string };
    expect(shared.text).toContain('Ridgeline Auto Service');
    expect(shared.text).toContain('Work order #1043: 2020 Toyota Hilux (ABC 123)');
    expect(shared.text).toContain('Amount due: 108.25');
  });

  it('copies the message and says so when the phone cannot share', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Message customer' }));

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain(
        'Copied. Paste it into Viber, Messenger or Messages.',
      ),
    );
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});

describe('JobModal service due', () => {
  it('shows when the next service is due from the mileage on the work order', () => {
    const job = { ...mocks.job, mileageIn: 46000 } as unknown as Job;

    render(<JobModal job={job} onClose={mocks.onClose} />);

    expect(screen.getByText('Next service at 50,000 km — 4,000 km to go.')).toBeTruthy();
  });
});

describe('JobModal tax rate', () => {
  it('shows the frozen rate and saves a re-quoted one from the Tax row', () => {
    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    const rate = screen.getByLabelText(/work order tax rate/i) as HTMLInputElement;
    expect(rate.value).toBe('8.25');

    fireEvent.change(rate, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/save',
      job: expect.objectContaining({ id: 'job-1', taxRate: 0.1 }),
    });
  });

  it('re-quotes at the shop rate with one tap', () => {
    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    const rate = screen.getByLabelText(/work order tax rate/i) as HTMLInputElement;
    fireEvent.change(rate, { target: { value: '12' } });
    expect(screen.getByText(/quoted at 12%/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /use shop rate/i }));

    expect(rate.value).toBe('10');
    expect(screen.getByText(/tax 10% is added/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/save',
      job: expect.objectContaining({ id: 'job-1', taxRate: 0.1 }),
    });
  });

  it('will not save a rate outside 0 to 50', () => {
    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/work order tax rate/i), {
      target: { value: '60' },
    });

    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it('refuses a rate change that would hand back credit already refunded', () => {
    mocks.state.payments = [settledPayment(120)];
    mocks.state.creditMoves = [refund(11.75)];

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/work order tax rate/i), {
      target: { value: '5' },
    });

    expect(screen.getByText(/already sent to another job or refunded/i)).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it('shows the paid and due figure a rate change would leave', () => {
    mocks.state.payments = [settledPayment(108.25)];

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/work order tax rate/i), {
      target: { value: '10' },
    });

    expect(screen.getByText(/after saving: 108\.25 paid, 1\.75 due/i)).toBeTruthy();
  });

  it('asks before a settled work order is left owing money', () => {
    mocks.state.payments = [settledPayment(108.25)];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/work order tax rate/i), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/save',
      job: expect.objectContaining({ id: 'job-1', taxRate: 0.1 }),
    });
    confirm.mockRestore();
  });

  it('asks before edited lines leave a settled work order owing money', () => {
    mocks.state.payments = [settledPayment(108.25)];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByPlaceholderText('Custom description'), {
      target: { value: 'Extra part' },
    });
    fireEvent.change(screen.getByLabelText('Unit price'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));

    expect(screen.getByText(/after saving: 108\.25 paid, 54\.13 due/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/save',
      job: expect.objectContaining({ taxRate: 0.0825 }),
    });
    const saved = mocks.dispatch.mock.calls[0][0] as { job: Job };
    expect(saved.job.items).toHaveLength(2);
    confirm.mockRestore();
  });

  it('asks before it deletes a receipt dated in the past', () => {
    const past = addDays(-4);
    mocks.state.payments = [{ ...settledPayment(108.25), date: past }];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete payment of 108.25' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    const question = String(confirm.mock.calls[0][0]);
    expect(question).toContain('This receipt is dated');
    expect(question).toContain(prettyDate(past));
    expect(question).toContain('Cash-up total for that past day');
    expect(mocks.dispatch).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete payment of 108.25' }));
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'payment/delete', id: 'p1' });
    confirm.mockRestore();
  });

  it('refuses a line edit that would hand back credit already refunded', () => {
    mocks.state.payments = [settledPayment(120)];
    mocks.state.creditMoves = [refund(11.75)];

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Brake job' }));

    expect(screen.getByText(/saving would hand back 108\.25 of credit/i)).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.click(save);

    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('refuses a line edit that would hand back credit already moved to another job', () => {
    mocks.state.payments = [settledPayment(120)];
    mocks.state.creditMoves = [{ ...refund(11.75), kind: 'transfer', toJobId: 'job-2' }];

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Brake job' }));

    expect(screen.getByText(/saving would hand back 108\.25 of credit/i)).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it('re-prices a saved line from its price field', () => {
    mocks.state.payments = [settledPayment(108.25)];

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    const price = screen.getByLabelText('Unit price for Brake job') as HTMLInputElement;
    expect(price.value).toBe('100.00');

    fireEvent.change(price, { target: { value: '50' } });

    expect(lineTotal('Brake job')).toBe('50.00');
    expect(screen.getByText(/after saving: 108\.25 paid, 54\.12 credit/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/save',
      job: expect.objectContaining({
        id: 'job-1',
        items: [expect.objectContaining({ id: 'line-1', unitPrice: 50, qty: 1 })],
      }),
    });
  });

  it('changes a saved line quantity and asks before it leaves the job owing', () => {
    mocks.state.payments = [settledPayment(108.25)];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText('Quantity for Brake job'), {
      target: { value: '2' },
    });

    expect(lineTotal('Brake job')).toBe('200.00');
    expect(screen.getByText(/after saving: 108\.25 paid, 108\.25 due/i)).toBeTruthy();

    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;

    expect(save.disabled).toBe(false);
    fireEvent.click(save);

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(String(confirm.mock.calls[0][0])).toMatch(/108\.25 due/);
    confirm.mockRestore();

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/save',
      job: expect.objectContaining({
        id: 'job-1',
        items: [expect.objectContaining({ id: 'line-1', qty: 2, unitPrice: 100 })],
      }),
    });
  });

  it('refuses a re-price that would hand back credit already refunded', () => {
    mocks.state.payments = [settledPayment(120)];
    mocks.state.creditMoves = [refund(11.75)];

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText('Unit price for Brake job'), {
      target: { value: '90' },
    });

    expect(screen.getByText(/saving would hand back 10\.82 of credit/i)).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.click(save);

    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('keeps the saved price when the price field is emptied', () => {
    mocks.state.payments = [settledPayment(108.25)];

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    const price = screen.getByLabelText('Unit price for Brake job') as HTMLInputElement;

    fireEvent.change(price, { target: { value: '' } });
    fireEvent.blur(price);

    expect(price.value).toBe('100.00');
    expect(screen.queryByText(/saving would hand back/i)).toBeNull();
    expect(lineTotal('Brake job')).toBe('100.00');
  });

  it('does not ask when edited lines leave a credit instead of a balance', () => {
    mocks.state.payments = [settledPayment(108.25)];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Brake job' }));

    expect(screen.getByText(/after saving: 108\.25 paid, 108\.25 credit/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/save',
      job: expect.objectContaining({ taxRate: 0.0825, items: [] }),
    });
    confirm.mockRestore();
  });
});

describe('JobModal repeat work order', () => {
  it('asks the page to repeat the saved work order', () => {
    render(
      <JobModal
        job={mocks.job as unknown as Job}
        onRepeat={mocks.onRepeat}
        onClose={mocks.onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Repeat work order' }));

    expect(mocks.onRepeat).toHaveBeenCalledWith(expect.objectContaining({ id: 'job-1' }));
  });

  it('starts a new estimate with the same lines and the shop rate', () => {
    const past = {
      ...mocks.job,
      status: 'completed',
      completedAt: '2026-01-05T10:00:00.000Z',
      technician: 'Rex',
      mileageIn: 12345,
      notes: 'Old note',
      taxRate: 0.05,
      taxExempt: true,
      discountKind: 'senior',
      discountRate: 0.2,
      items: [
        {
          id: 'line-1',
          itemId: 'svc-brakes',
          kind: 'labor' as const,
          description: 'Brake job',
          qty: 2,
          unitPrice: 100,
          cost: 30,
        },
        {
          id: 'line-2',
          kind: 'part' as const,
          description: 'Front pads',
          qty: 1,
          unitPrice: 50,
        },
      ],
    } as unknown as Job;

    render(<JobModal job={null} repeatOf={past} onClose={mocks.onClose} />);

    expect(screen.getByText('Repeat work order #1043')).toBeTruthy();
    expect((screen.getByLabelText('Customer') as HTMLSelectElement).value).toBe('cust-1');
    expect((screen.getByLabelText('Vehicle') as HTMLSelectElement).value).toBe('veh-1');
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('estimate');
    expect((screen.getByLabelText(/Mileage in/) as HTMLInputElement).value).toBe('45000');
    expect((screen.getByLabelText('Technician') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Notes') as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText(/work order tax rate/i) as HTMLInputElement).value).toBe('10');
    expect((screen.getByLabelText('Discount type') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Tax exempt') as HTMLInputElement).checked).toBe(false);
    expect(lineTotal('Brake job')).toBe('200.00');
    expect(lineTotal('Front pads')).toBe('50.00');

    fireEvent.click(screen.getByRole('button', { name: 'Create work order' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    const saved = (mocks.dispatch.mock.calls[0][0] as { job: Job }).job;
    expect(saved.id).not.toBe('job-1');
    expect(saved.number).toBe(1044);
    expect(saved.customerId).toBe('cust-1');
    expect(saved.vehicleId).toBe('veh-1');
    expect(saved.status).toBe('estimate');
    expect(saved.promisedAt).toBe(addDays(1));
    expect(saved.taxRate).toBe(0.1);
    expect(saved.completedAt).toBeUndefined();
    expect(saved.taxExempt).toBeUndefined();
    expect(saved.discountKind).toBeUndefined();
    expect(saved.notes).toBe('');
    expect(saved.technician).toBe('');
    expect(saved.items.map((item) => item.description)).toEqual(['Brake job', 'Front pads']);
    expect(saved.items[0].id).not.toBe('line-1');
    expect(saved.items[0]).toMatchObject({ itemId: 'svc-brakes', qty: 2, unitPrice: 100, cost: 30 });
    expect(saved.items[1].id).not.toBe('line-2');
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('JobModal technician card', () => {
  it('opens a job card with the lines and no prices', () => {
    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Technician card' }));

    const dialog = screen.getByRole('dialog', { name: 'Technician job card' });
    expect(dialog.textContent).toContain('No. 1043');
    expect(dialog.textContent).toContain('Ana Cruz');
    expect(dialog.textContent).toContain('2020 Toyota Hilux');
    expect(dialog.textContent).toContain('Brake job');
    expect(dialog.textContent).toContain('Labor · Qty 1');
    expect(dialog.textContent).not.toContain('100.00');
    expect(dialog.textContent).not.toContain('8.25');
    expect(dialog.textContent).not.toContain('108.25');
    expect(dialog.textContent).not.toContain('₱');

    const printSheet = document.querySelector('.print-sheet');
    expect(printSheet?.textContent).toContain('Brake job');
    expect(printSheet?.textContent).not.toContain('100.00');
  });

  it('shares the job card without any prices', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Technician card' }));
    const dialog = screen.getByRole('dialog', { name: 'Technician job card' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Share' }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const shared = share.mock.calls[0][0] as { title: string; text: string };
    expect(shared.text).toContain('Technician job card #1043');
    expect(shared.text).toContain('1. Brake job · Labor · qty 1');
    expect(shared.text).not.toContain('100.00');
    expect(shared.text).not.toContain('108.25');
  });

  it('sends the job card to the print dialog', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});

    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Technician card' }));
    const dialog = screen.getByRole('dialog', { name: 'Technician job card' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print / Save as PDF' }));

    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });
});

describe('JobModal discount', () => {
  it('saves the senior discount chosen in the Discount row', () => {
    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText('Discount type'), { target: { value: 'senior' } });
    const rate = screen.getByLabelText(/work order discount/i) as HTMLInputElement;
    expect(rate.value).toBe('20');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/save',
      job: expect.objectContaining({ id: 'job-1', discountKind: 'senior', discountRate: 0.2 }),
    });
  });

  it('clears the discount when No discount is chosen', () => {
    const discounted = {
      ...mocks.job,
      discountKind: 'pwd',
      discountRate: 0.2,
    } as unknown as Job;
    render(<JobModal job={discounted} onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText('Discount type'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    const saved = mocks.dispatch.mock.calls[0][0] as { job: Job };
    expect(saved.job.discountKind).toBeUndefined();
    expect(saved.job.discountRate).toBeUndefined();
  });
});

describe('JobModal comeback', () => {
  const completed = {
    ...mocks.job,
    status: 'completed',
    completedAt: '2026-01-05T10:00:00.000Z',
  };

  beforeEach(() => {
    mocks.state.jobs = [completed];
  });

  afterEach(() => {
    cleanup();
    mocks.state.jobs = [mocks.job];
  });

  it('shows a logged comeback and removes it', () => {
    const marked = {
      ...completed,
      comeback: { note: 'Brake noise came back', loggedAt: '2026-01-18T09:00:00.000Z' },
    };
    mocks.state.jobs = [marked];

    render(<JobModal job={marked as unknown as Job} onClose={mocks.onClose} />);

    expect(
      screen.getByText('Comeback: Brake noise came back · Returned 13 days after completion'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove comeback' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/comeback',
      id: 'job-1',
      note: null,
    });
  });

  it('logs a comeback from the work order', () => {
    render(<JobModal job={completed as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Log comeback' }));
    const dialog = screen.getByRole('dialog', { name: 'Log comeback' });
    fireEvent.change(within(dialog).getByLabelText(/what came back/i), {
      target: { value: '  Brake noise came back  ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save comeback' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/comeback',
      id: 'job-1',
      note: 'Brake noise came back',
    });
  });

  it('keeps the save button off until a note is typed', () => {
    render(<JobModal job={completed as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Log comeback' }));
    const dialog = screen.getByRole('dialog', { name: 'Log comeback' });

    expect(
      (within(dialog).getByRole('button', { name: 'Save comeback' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('shows no comeback row on a work order that is not finished', () => {
    mocks.state.jobs = [mocks.job];
    render(<JobModal job={mocks.job as unknown as Job} onClose={mocks.onClose} />);

    expect(screen.queryByRole('button', { name: /comeback/i })).toBeNull();
  });
});

describe('JobModal photos', () => {
  const photo = (id: string, addedAt: string) => ({
    id,
    dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    addedAt,
  });
  const withPhotos = {
    ...mocks.job,
    photos: [photo('ph-1', '2026-01-10T09:00:00.000Z'), photo('ph-2', '2026-01-11T09:00:00.000Z')],
  };

  beforeEach(() => {
    mocks.dispatch.mockReset();
    mocks.state.jobs = [withPhotos];
  });

  afterEach(() => {
    mocks.state.jobs = [mocks.job];
  });

  it('shows the photos and opens one full size', () => {
    render(<JobModal job={withPhotos as unknown as Job} onClose={mocks.onClose} />);

    expect(screen.getByText('2 of 6')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View photo 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View photo 2' }));

    const dialog = screen.getByRole('dialog', { name: 'Photo 2 of 2' });
    expect(dialog.textContent).toContain('Work order #1043');
    expect(within(dialog).getByRole('img').getAttribute('src')).toContain('data:image/jpeg');
  });

  it('removes a photo from the work order', () => {
    render(<JobModal job={withPhotos as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 1' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/photoRemove',
      id: 'job-1',
      photoId: 'ph-1',
    });
  });

  it('removes a photo from the full-size view', () => {
    render(<JobModal job={withPhotos as unknown as Job} onClose={mocks.onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'View photo 1' }));
    const dialog = screen.getByRole('dialog', { name: 'Photo 1 of 2' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove photo' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/photoRemove',
      id: 'job-1',
      photoId: 'ph-1',
    });
  });

  it('stops adding once the work order holds six photos', () => {
    const six = {
      ...mocks.job,
      photos: Array.from({ length: 6 }, (_, index) =>
        photo(`ph-${index}`, '2026-01-10T09:00:00.000Z'),
      ),
    };
    mocks.state.jobs = [six];

    render(<JobModal job={six as unknown as Job} onClose={mocks.onClose} />);

    expect(screen.getByText('6 of 6')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add photo' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('asks for a saved work order before adding photos', () => {
    render(<JobModal job={null} onClose={mocks.onClose} />);

    expect(screen.getByText('Save this work order to add photos.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add photo' })).toBeNull();
  });
});

describe('estimate follow-up', () => {
  afterEach(() => {
    cleanup();
    mocks.state.jobs = [mocks.job];
  });

  it('shows the last ask and logs a new answer', () => {
    const estimate = {
      ...mocks.job,
      status: 'estimate',
      followUp: { outcome: 'no-answer', date: '2026-01-03' },
    };
    mocks.state.jobs = [estimate];

    render(<JobModal job={estimate as unknown as Job} onClose={mocks.onClose} />);

    expect(screen.getByText('Asked Sat, Jan 3: No answer')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mark estimate #1043 as asked: Yes' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'job/followUp',
      id: 'job-1',
      outcome: 'yes',
      date: today(),
    });
  });
});
