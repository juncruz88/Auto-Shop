// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Customers from './Customers';
import type { Customer, Job, Payment, Vehicle } from '../types';

const mocks = vi.hoisted(() => ({
  state: {
    customers: [] as Customer[],
    vehicles: [] as Vehicle[],
    items: [],
    jobs: [] as Job[],
    payments: [] as Payment[],
    creditMoves: [],
    expenses: [],
    dayCloses: [],
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1045,
    taxRate: 0,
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

const customer: Customer = {
  id: 'cust-1',
  name: 'Ana Cruz',
  phone: '0917 555 0100',
  email: '',
  address: '',
  notes: '',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const vehicle: Vehicle = {
  id: 'veh-1',
  customerId: 'cust-1',
  year: 2020,
  make: 'Toyota',
  model: 'Hilux',
  vin: '',
  plate: 'ABC 123',
  mileage: 45000,
};

const job: Job = {
  id: 'job-1',
  number: 1043,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'completed',
  technician: '',
  promisedAt: '2026-12-12',
  mileageIn: 0,
  notes: '',
  createdAt: '2026-12-12T09:00:00.000Z',
  completedAt: '2026-12-12T15:00:00.000Z',
  items: [{ id: 'l1', kind: 'labor', description: 'Wheel alignment', qty: 1, unitPrice: 100 }],
};

afterEach(cleanup);

describe('customer TIN', () => {
  it('saves a trimmed TIN with the customer', () => {
    mocks.dispatch.mockClear();
    mocks.state.customers = [];
    mocks.state.vehicles = [];

    render(<Customers />);
    fireEvent.click(screen.getByRole('button', { name: 'Add customer' }));
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: ' Ana Cruz ' } });
    fireEvent.change(screen.getByLabelText(/^TIN \(optional\)/), {
      target: { value: ' 123-456-789-00000 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save customer' }));

    expect(mocks.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'customer/save',
        customer: expect.objectContaining({ name: 'Ana Cruz', tin: '123-456-789-00000' }),
      }),
    );
  });

  it('leaves the TIN out when it is blank', () => {
    mocks.dispatch.mockClear();
    mocks.state.customers = [];
    mocks.state.vehicles = [];

    render(<Customers />);
    fireEvent.click(screen.getByRole('button', { name: 'Add customer' }));
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Ben Lim' } });
    fireEvent.change(screen.getByLabelText(/^TIN \(optional\)/), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save customer' }));

    const saved = mocks.dispatch.mock.calls[0][0];
    expect(saved.type).toBe('customer/save');
    expect(saved.customer.tin).toBeUndefined();
  });
});

describe('customer TIN on the list', () => {
  it('shows the TIN only when it is set', () => {
    mocks.state.customers = [
      customer,
      { ...customer, id: 'cust-2', name: 'Ben Lim', tin: '123-456-789-00000' },
    ];
    mocks.state.vehicles = [];
    mocks.state.jobs = [];

    render(<Customers />);

    expect(screen.getAllByText('TIN 123-456-789-00000')).toHaveLength(2);
    const cards = document.querySelectorAll('.customer-card');
    expect(cards[0].textContent).not.toContain('TIN');
    expect(cards[1].textContent).toContain('TIN 123-456-789-00000');
  });
});

describe('customer history', () => {
  it('opens the history from a customer and then opens its work order', () => {
    mocks.state.customers = [customer];
    mocks.state.vehicles = [vehicle];
    mocks.state.jobs = [job];

    render(<Customers />);

    fireEvent.click(screen.getAllByRole('button', { name: 'History' })[0]);

    expect(screen.getByRole('dialog', { name: 'History · Ana Cruz' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2020 Toyota Hilux' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open work order 1043' }));

    expect(screen.getByRole('dialog', { name: 'Work order #1043' })).toBeTruthy();
  });
});
