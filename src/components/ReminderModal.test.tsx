// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReminderModal from './ReminderModal';
import { today } from '../lib/format';
import type { Customer, Vehicle } from '../types';

const mocks = vi.hoisted(() => ({
  state: {
    customers: [] as Customer[],
    vehicles: [] as Vehicle[],
  },
  dispatch: vi.fn(),
  onClose: vi.fn(),
}));

vi.mock('../store', () => ({
  useShop: () => ({ state: mocks.state, dispatch: mocks.dispatch }),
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

const ben: Customer = { ...ana, id: 'cust-2', name: 'Ben Lim' };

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

const corolla: Vehicle = { ...hilux, id: 'veh-2', customerId: 'cust-2', model: 'Corolla' };

beforeEach(() => {
  mocks.state.customers = [ana, ben];
  mocks.state.vehicles = [hilux, corolla];
  mocks.dispatch.mockReset();
  mocks.onClose.mockReset();
});

afterEach(cleanup);

describe('ReminderModal', () => {
  it('will not save until a note is typed', () => {
    render(<ReminderModal onClose={mocks.onClose} />);

    const save = screen.getByRole('button', { name: 'Save reminder' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect((screen.getByLabelText('Customer') as HTMLSelectElement).value).toBe('cust-1');
    expect((screen.getByLabelText('Vehicle') as HTMLSelectElement).value).toBe('veh-1');
    expect((screen.getByLabelText(/^Due date/) as HTMLInputElement).value).toBe(today());

    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'Call about oil' } });
    expect(save.disabled).toBe(false);
  });

  it('saves the customer, vehicle, day and note', () => {
    render(<ReminderModal onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText(/^Note/), {
      target: { value: '  Call about oil change  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save reminder' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'reminder/add',
      reminder: {
        id: expect.any(String),
        customerId: 'cust-1',
        vehicleId: 'veh-1',
        dueDate: today(),
        note: 'Call about oil change',
        createdAt: expect.any(String),
      },
    });
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });

  it('resets the vehicle when the customer changes and allows all vehicles', () => {
    render(<ReminderModal onClose={mocks.onClose} />);

    fireEvent.change(screen.getByLabelText('Customer'), { target: { value: 'cust-2' } });
    expect((screen.getByLabelText('Vehicle') as HTMLSelectElement).value).toBe('veh-2');

    fireEvent.change(screen.getByLabelText('Vehicle'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/^Due date/), { target: { value: '2026-12-24' } });
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'Fleet invoice' } });

    expect(screen.getByText(/Remind on .*Dec 24\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save reminder' }));

    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'reminder/add',
      reminder: {
        id: expect.any(String),
        customerId: 'cust-2',
        dueDate: '2026-12-24',
        note: 'Fleet invoice',
        createdAt: expect.any(String),
      },
    });
  });
});
