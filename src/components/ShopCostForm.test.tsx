// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ShopCostForm from './ShopCostForm';
import type { MonthlyShopCost } from '../types';

const mocks = vi.hoisted(() => ({
  shopCosts: [] as MonthlyShopCost[],
  dispatch: vi.fn(),
}));

vi.mock('../store', () => ({
  useShop: () => ({ state: { shopCosts: mocks.shopCosts }, dispatch: mocks.dispatch }),
}));

beforeEach(() => {
  mocks.shopCosts = [];
  mocks.dispatch.mockClear();
});

afterEach(cleanup);

describe('ShopCostForm', () => {
  it('saves the amounts typed for the chosen month', () => {
    render(<ShopCostForm />);

    fireEvent.change(screen.getByLabelText('Shop cost month'), { target: { value: '2026-11' } });
    fireEvent.change(screen.getByLabelText('Rent for November 2026'), {
      target: { value: '1200' },
    });
    fireEvent.change(screen.getByLabelText('Wages for November 2026'), {
      target: { value: '800.5' },
    });
    fireEvent.change(screen.getByLabelText('Utilities for November 2026'), {
      target: { value: '250' },
    });
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
    fireEvent.click(screen.getByRole('button', { name: 'Save shop costs' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'shopCosts/save',
      cost: { month: '2026-11', rent: 1200, wages: 800.5, utilities: 250, supplies: 0 },
    });
    expect((screen.getByLabelText('Supplies for November 2026') as HTMLInputElement).value).toBe(
      '0',
    );
  });

  it('fills the fields when a month with saved costs is chosen', () => {
    mocks.shopCosts = [{ month: '2026-11', rent: 1200, wages: 800, utilities: 250, supplies: 100 }];
    render(<ShopCostForm />);

    fireEvent.change(screen.getByLabelText('Shop cost month'), { target: { value: '2026-11' } });

    expect((screen.getByLabelText('Rent for November 2026') as HTMLInputElement).value).toBe(
      '1200',
    );
    expect((screen.getByLabelText('Supplies for November 2026') as HTMLInputElement).value).toBe(
      '100',
    );
    expect(screen.getByRole('status').textContent).toBe('Saved for November 2026');
  });

  it('asks for a month and blocks save when the month is empty', () => {
    render(<ShopCostForm />);

    fireEvent.change(screen.getByLabelText('Shop cost month'), { target: { value: '' } });

    expect(screen.getByRole('status').textContent).toBe('Choose a month');
    expect(
      (screen.getByRole('button', { name: 'Save shop costs' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
