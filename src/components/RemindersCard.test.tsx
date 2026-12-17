// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RemindersCard from './RemindersCard';
import { addDays, today } from '../lib/format';
import type { Customer, Reminder, Vehicle } from '../types';

const mocks = vi.hoisted(() => ({
  state: {
    customers: [] as Customer[],
    vehicles: [] as Vehicle[],
    reminders: [] as Reminder[],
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

const ana: Customer = {
  id: 'cust-1',
  name: 'Ana Cruz',
  phone: '',
  email: '',
  address: '',
  notes: '',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const hilux: Vehicle = {
  id: 'veh-1',
  customerId: 'cust-1',
  year: 2020,
  make: 'Toyota',
  model: 'Hilux',
  vin: '',
  plate: 'ABC 123',
  mileage: 0,
};

beforeEach(() => {
  mocks.state.customers = [ana];
  mocks.state.vehicles = [hilux];
  mocks.state.reminders = [
    {
      id: 'rem-overdue',
      customerId: 'cust-1',
      vehicleId: 'veh-1',
      dueDate: addDays(-2),
      note: 'Call about brakes',
      createdAt: '2026-12-01T09:00:00.000Z',
    },
    {
      id: 'rem-today',
      customerId: 'cust-1',
      dueDate: today(),
      note: 'Ask for fleet invoice',
      createdAt: '2026-12-02T09:00:00.000Z',
    },
    {
      id: 'rem-done',
      customerId: 'cust-1',
      dueDate: addDays(-5),
      note: 'Old reminder',
      createdAt: '2026-11-01T09:00:00.000Z',
      doneAt: '2026-11-02T09:00:00.000Z',
    },
  ];
  mocks.dispatch.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('RemindersCard', () => {
  it('lists open reminders with the most overdue first', () => {
    render(<RemindersCard />);

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Call about brakes');
    expect(items[0].textContent).toContain('Ana Cruz · 2020 Toyota Hilux');
    expect(items[0].textContent).toContain('Overdue by 2 days');
    expect(items[1].textContent).toContain('Ask for fleet invoice');
    expect(items[1].textContent).toContain('Today');
    expect(screen.queryByText('Old reminder')).toBeNull();
  });

  it('marks a reminder done', () => {
    render(<RemindersCard />);

    const first = screen.getAllByRole('listitem')[0];
    fireEvent.click(within(first).getByRole('button', { name: 'Done' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'reminder/done', id: 'rem-overdue' });
  });

  it('asks before deleting a reminder', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<RemindersCard />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete reminder Call about brakes' }));

    expect(confirm).toHaveBeenCalledWith('Delete this reminder?');
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'reminder/delete', id: 'rem-overdue' });
  });

  it('does not delete when the question is declined', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<RemindersCard />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete reminder Call about brakes' }));

    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('opens the add reminder dialog and shows a plain empty state', () => {
    mocks.state.reminders = [];
    render(<RemindersCard />);

    expect(screen.getByText('No reminders')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(screen.getByRole('dialog', { name: 'Add reminder' })).toBeTruthy();
  });
});
