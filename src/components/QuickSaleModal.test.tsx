// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import QuickSaleModal from './QuickSaleModal';
import type { DayClose } from '../types';

const mocks = vi.hoisted(() => ({
  state: {
    customers: [],
    vehicles: [],
    items: [],
    jobs: [],
    payments: [],
    creditMoves: [],
    dayCloses: [] as DayClose[],
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1045,
    taxRate: 0.1,
  },
  dispatch: vi.fn(),
  money: (value: number) => `₱${value.toFixed(2)}`,
  onClose: vi.fn(),
}));

vi.mock('../store', () => ({
  useShop: () => ({
    state: mocks.state,
    dispatch: mocks.dispatch,
    money: mocks.money,
  }),
}));

beforeEach(() => {
  mocks.dispatch.mockReset();
  mocks.onClose.mockReset();
  mocks.state.dayCloses = [];
});

afterEach(cleanup);

describe('QuickSaleModal', () => {
  it('shows the tax and total for the typed amount', () => {
    render(<QuickSaleModal onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '100' } });

    const total = screen.getByRole('group', { name: 'Quick sale total' });
    expect(total.textContent).toContain('₱100.00');
    expect(total.textContent).toContain('₱10.00');
    expect(total.textContent).toContain('₱110.00');
  });

  it('saves the service, amount, method and reference as one quick sale', () => {
    render(<QuickSaleModal onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/^Service/), {
      target: { value: '  Tire patch  ' },
    });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Payment method'), {
      target: { value: 'gcash' },
    });
    fireEvent.change(screen.getByLabelText(/^Reference/), {
      target: { value: ' GC-8841203 ' },
    });

    expect(screen.getByText('Paid in full by GCash')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save quick sale' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'quickSale/save',
      sale: {
        service: 'Tire patch',
        amount: 120,
        method: 'gcash',
        reference: 'GC-8841203',
        taxExempt: false,
      },
    });
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });

  it('will not save until a service and a positive amount are typed', () => {
    render(<QuickSaleModal onClose={mocks.onClose} />);

    const save = screen.getByRole('button', { name: 'Save quick sale' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/^Service/), {
      target: { value: 'Tire patch' },
    });
    expect(save.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '0' } });
    expect(save.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '50' } });
    expect(save.disabled).toBe(false);
  });

  it('makes the amount the total when Tax exempt is ticked', () => {
    render(<QuickSaleModal onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/^Service/), {
      target: { value: 'Tire patch' },
    });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '100' } });
    fireEvent.click(screen.getByLabelText('Tax exempt'));

    const total = screen.getByRole('group', { name: 'Quick sale total' });
    expect(total.textContent).toContain('Exempt');
    expect(total.textContent).toContain('₱100.00');
    expect(screen.getByText('No tax is added. The amount is the total.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save quick sale' }));
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'quickSale/save',
      sale: expect.objectContaining({ amount: 100, taxExempt: true }),
    });
  });

  it('blocks the sale when today is closed in Cash-up', () => {
    mocks.state.dayCloses = [
      {
        id: 'close-today',
        date: new Date().toLocaleDateString('en-CA'),
        countedCash: 0,
        expectedCash: 0,
        expectedGcash: 0,
        expectedMaya: 0,
        expectedBank: 0,
        expectedTotal: 0,
        variance: 0,
        note: '',
        closedAt: new Date().toISOString(),
      },
    ];

    render(<QuickSaleModal onClose={mocks.onClose} />);

    expect(screen.getByRole('alert').textContent).toContain(
      'Today is closed in Cash-up. Reopen today in Cash-up to record a quick sale.',
    );
    fireEvent.change(screen.getByLabelText(/^Service/), {
      target: { value: 'Tire patch' },
    });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '100' } });
    expect(screen.getByText('Today is closed in Cash-up.')).toBeTruthy();

    const save = screen.getByRole('button', { name: 'Save quick sale' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
});
