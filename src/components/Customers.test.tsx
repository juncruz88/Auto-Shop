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
