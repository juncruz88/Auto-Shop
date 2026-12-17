// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Taxes from './Taxes';
import type { AppState, Payment } from '../types';

const mocks = vi.hoisted(() => ({
  state: {} as AppState,
  dispatch: vi.fn(),
  money: (value: number) => `₱${value.toFixed(2)}`,
}));

vi.mock('../store', () => ({
  useShop: () => ({ state: mocks.state, dispatch: mocks.dispatch, money: mocks.money }),
}));

const YEAR = new Date().getFullYear();
const payment: Payment = {
  id: 'p1',
  jobId: 'job-1',
  amount: 100_000,
  method: 'cash',
  reference: '',
  date: `${YEAR}-02-10`,
  createdAt: `${YEAR}-02-10T09:00:00.000Z`,
};

const openForQ1 = () =>
  screen.getByRole('button', { name: `Prepare BIR Form 2551Q for Q1 ${YEAR}` });

describe('Taxes', () => {
  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.state = {
      customers: [],
      vehicles: [],
      items: [],
      jobs: [],
      payments: [payment],
      creditMoves: [],
      dayCloses: [],
      appointments: [],
      settings: {
        shopName: 'Ridgeline Auto Service',
        currency: 'PHP',
        address: '12 Rizal St, Cebu',
      },
      nextJobNumber: 1001,
      taxRate: 0,
    };
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists the returns to file and opens a printable filing sheet', async () => {
    render(<Taxes />);

    expect(screen.getByRole('heading', { name: 'BIR taxes' })).toBeTruthy();
    expect(openForQ1()).toBeTruthy();
    expect(screen.queryByRole('button', { name: `Prepare BIR Form 1601-C for January ${YEAR}` })).toBeNull();

    fireEvent.click(openForQ1());
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByRole('heading', { name: 'BIR Form 2551Q' })).toBeTruthy();
    expect(within(dialog).getByText(/Filing worksheet only/)).toBeTruthy();
    expect(within(dialog).getByText(/3,000\.00/)).toBeTruthy();
    expect(within(dialog).getByText('Ridgeline Auto Service')).toBeTruthy();
  });

  it('marks a return as filed with its reference and the estimate as the amount paid', async () => {
    render(<Taxes />);

    fireEvent.click(openForQ1());
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Mark as filed' }));

    const mark = await screen.findByRole('dialog', { name: 'Mark 2551Q as filed' });
    const amount = within(mark).getByLabelText(/Amount paid/) as HTMLInputElement;
    expect(amount.value).toBe('3000');

    fireEvent.change(within(mark).getByLabelText(/Reference no\./), {
      target: { value: 'EB-123' },
    });
    fireEvent.click(within(mark).getByRole('button', { name: 'Save filing' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'tax/file',
      mark: expect.objectContaining({
        form: '2551Q',
        year: YEAR,
        period: 'Q1',
        reference: 'EB-123',
        amount: 3000,
      }),
    });
  });

  it('saves the BIR details from the details dialog', async () => {
    render(<Taxes />);

    fireEvent.click(screen.getByRole('button', { name: 'BIR details' }));
    const dialog = await screen.findByRole('dialog', { name: 'BIR details' });

    fireEvent.change(within(dialog).getByLabelText('TIN'), {
      target: { value: '123-456-789-00000' },
    });
    fireEvent.change(within(dialog).getByLabelText('RDO code'), { target: { value: '049' } });
    fireEvent.change(within(dialog).getByLabelText(/Tax type/), { target: { value: 'vat' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save BIR details' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'tax/profile/save',
      profile: expect.objectContaining({
        tin: '123-456-789-00000',
        rdo: '049',
        regime: 'vat',
        hasEmployees: false,
      }),
    });
  });

  it('shows a filed return under the Filed filter', () => {
    mocks.state.taxFilings = [
      {
        id: 'f1',
        form: '2551Q',
        year: YEAR,
        period: 'Q1',
        filedOn: `${YEAR}-04-20`,
        reference: 'EB-1',
        amount: 3000,
        note: '',
      },
    ];
    render(<Taxes />);

    expect(screen.queryByRole('button', { name: `Prepare BIR Form 2551Q for Q1 ${YEAR}` })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Filed/ }));
    expect(openForQ1()).toBeTruthy();
    expect(screen.getByText(/Filed Apr 20/)).toBeTruthy();
  });
});
