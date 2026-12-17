// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ExpenseModal from './ExpenseModal';
import { today } from '../lib/format';

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(),
  money: (value: number) => `₱${value.toFixed(2)}`,
  onClose: vi.fn(),
}));

vi.mock('../store', () => ({
  useShop: () => ({ state: {}, dispatch: mocks.dispatch, money: mocks.money }),
}));

beforeEach(() => {
  mocks.dispatch.mockReset();
  mocks.onClose.mockReset();
});

afterEach(cleanup);

describe('ExpenseModal', () => {
  it('will not save until a description and a positive amount are typed', () => {
    render(<ExpenseModal onClose={mocks.onClose} />);

    const save = screen.getByRole('button', { name: 'Save expense' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/^Description/), {
      target: { value: 'Electric bill' },
    });
    expect(save.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '0' } });
    expect(save.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1250.5' } });
    expect(save.disabled).toBe(false);
  });

  it('saves the description, amount, category and date', () => {
    render(<ExpenseModal onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/^Description/), {
      target: { value: '  Electric bill  ' },
    });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1250.5' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'utilities' } });
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-12-10' } });

    expect(screen.getByText('Records ₱1250.50 as a shop expense.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'expense/add',
      expense: {
        id: expect.any(String),
        date: '2026-12-10',
        category: 'utilities',
        description: 'Electric bill',
        amount: 1250.5,
        createdAt: expect.any(String),
      },
    });
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });

  it('starts with today, Other and the save button off', () => {
    render(<ExpenseModal onClose={mocks.onClose} />);

    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('other');
    expect((screen.getByLabelText(/^Date/) as HTMLInputElement).value).toBe(today());
    expect(screen.getByText('Enter what the shop paid for.')).toBeTruthy();
  });
});
