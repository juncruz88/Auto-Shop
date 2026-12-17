// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReceiveStockModal from './ReceiveStockModal';
import type { CatalogItem } from '../types';

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(),
  money: (value: number) => `₱${value.toFixed(2)}`,
}));

vi.mock('../store', () => ({
  useShop: () => ({
    dispatch: mocks.dispatch,
    money: mocks.money,
  }),
}));

const part: CatalogItem = {
  id: 'part-oilfilter',
  kind: 'part',
  name: 'Oil filter',
  sku: 'OF-114',
  price: 250,
  cost: 80,
  stock: 18,
  reorderAt: 6,
  supplier: 'ABC Parts',
};

const onClose = vi.fn();

afterEach(() => {
  cleanup();
  mocks.dispatch.mockClear();
  onClose.mockReset();
});

describe('ReceiveStockModal', () => {
  it('adds stock, updates the cost and saves the supplier', () => {
    render(<ReceiveStockModal part={part} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Receive stock' });
    expect(dialog.textContent).toContain('Oil filter');

    fireEvent.change(within(dialog).getByLabelText(/^Quantity/), { target: { value: '6' } });
    expect(dialog.textContent).toContain('Stock 18 → 24');

    fireEvent.change(within(dialog).getByLabelText(/^Unit cost/), {
      target: { value: '92.50' },
    });
    expect(dialog.textContent).toContain('Margin ₱157.50 (63%)');

    fireEvent.change(within(dialog).getByLabelText(/^Supplier/), {
      target: { value: ' ABC Parts ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save stock' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'item/receiveStock',
      id: 'part-oilfilter',
      qty: 6,
      unitCost: 92.5,
      supplier: 'ABC Parts',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the current cost when the unit cost is blank', () => {
    render(<ReceiveStockModal part={part} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Receive stock' });
    fireEvent.change(within(dialog).getByLabelText(/^Quantity/), { target: { value: '2' } });
    fireEvent.change(within(dialog).getByLabelText(/^Unit cost/), { target: { value: '' } });

    expect(dialog.textContent).toContain('cost stays ₱80.00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save stock' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'item/receiveStock',
      id: 'part-oilfilter',
      qty: 2,
      supplier: 'ABC Parts',
    });
  });

  it('will not save a bad quantity or cost', () => {
    render(<ReceiveStockModal part={part} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Receive stock' });
    const save = within(dialog).getByRole('button', { name: 'Save stock' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText(/^Quantity/), { target: { value: '1.5' } });
    expect(save.disabled).toBe(true);
    expect(dialog.textContent).toContain('Enter a whole number above 0.');

    fireEvent.change(within(dialog).getByLabelText(/^Quantity/), { target: { value: '2' } });
    expect(save.disabled).toBe(false);

    fireEvent.change(within(dialog).getByLabelText(/^Unit cost/), { target: { value: '-1' } });
    expect(save.disabled).toBe(true);
    expect(dialog.textContent).toContain('Enter a cost of 0 or more');

    fireEvent.click(save);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
});
