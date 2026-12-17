// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Inventory from './Inventory';
import type { CatalogItem } from '../types';

const mocks = vi.hoisted(() => {
  const items: CatalogItem[] = [
    {
      id: 'part-oilfilter',
      kind: 'part',
      name: 'Oil filter',
      sku: 'OF-114',
      price: 250,
      cost: 80,
      supplier: 'ABC Parts',
      stock: 18,
      reorderAt: 6,
    },
    {
      id: 'part-belt',
      kind: 'part',
      name: 'Serpentine belt',
      sku: 'SB-776',
      price: 40,
      stock: 1,
      reorderAt: 2,
    },
    { id: 'svc-oil', kind: 'labor', name: 'Oil change', price: 500 },
  ];
  return {
    state: {
      customers: [],
      vehicles: [],
      items,
      jobs: [],
      payments: [],
      creditMoves: [],
      dayCloses: [],
      appointments: [],
      settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
      nextJobNumber: 1045,
      taxRate: 0.12,
    },
    dispatch: vi.fn(),
    money: (value: number) => `₱${value.toFixed(2)}`,
  };
});

vi.mock('../store', () => ({
  useShop: () => ({
    state: mocks.state,
    dispatch: mocks.dispatch,
    money: mocks.money,
  }),
}));

describe('parts cost and margin', () => {
  afterEach(() => {
    cleanup();
    mocks.dispatch.mockClear();
  });

  it('shows the cost and margin of each part', () => {
    render(<Inventory />);

    expect(screen.getAllByText('Cost ₱80.00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Margin ₱170.00 (68%)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No cost recorded').length).toBeGreaterThan(0);
  });

  function openPart(name: string) {
    const card = screen.getByRole('heading', { name: 'Parts' }).closest('.card') as HTMLElement;
    const table = card.querySelector('.desktop-only') as HTMLElement;
    const row = within(table).getByText(name).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    return screen.getByRole('dialog', { name: 'Edit catalog item' });
  }

  it('updates the margin in the part dialog as the price and cost change', () => {
    render(<Inventory />);

    const dialog = openPart('Oil filter');
    expect(dialog.textContent).toContain('Margin ₱170.00 (68%)');

    fireEvent.change(within(dialog).getByLabelText(/^Cost/), { target: { value: '100' } });
    expect(dialog.textContent).toContain('Margin ₱150.00 (60%)');

    fireEvent.change(within(dialog).getByLabelText(/^Price/), { target: { value: '300' } });
    expect(dialog.textContent).toContain('Margin ₱200.00 (67%)');
  });

  it('asks for a cost when the part has none in the dialog', () => {
    render(<Inventory />);

    const dialog = openPart('Serpentine belt');
    expect(dialog.textContent).toContain('Type what you paid for one unit to see the margin.');

    fireEvent.change(within(dialog).getByLabelText(/^Cost/), { target: { value: '25' } });
    expect(dialog.textContent).toContain('Margin ₱15.00 (38%)');
  });

  it('opens Receive stock for a part with its supplier filled in', () => {
    render(<Inventory />);

    const card = screen.getByRole('heading', { name: 'Parts' }).closest('.card') as HTMLElement;
    const table = card.querySelector('.desktop-only') as HTMLElement;
    const row = within(table).getByText('Oil filter').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Receive stock' }));

    const dialog = screen.getByRole('dialog', { name: 'Receive stock' });
    expect(dialog.textContent).toContain('Oil filter');
    expect((within(dialog).getByLabelText(/^Supplier/) as HTMLInputElement).value).toBe('ABC Parts');
  });
});
