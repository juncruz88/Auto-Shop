// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CustomerHistoryModal from './CustomerHistoryModal';
import type { Customer, Job, Payment, Vehicle } from '../types';

const mocks = vi.hoisted(() => ({
  state: {
    customers: [],
    vehicles: [] as Vehicle[],
    items: [],
    jobs: [] as Job[],
    payments: [] as Payment[],
    creditMoves: [],
    dayCloses: [],
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1045,
    taxRate: 0.1,
  },
  money: (value: number) => `₱${value.toFixed(2)}`,
  onOpenJob: vi.fn(),
  onClose: vi.fn(),
}));

vi.mock('../store', () => ({
  useShop: () => ({ state: mocks.state, money: mocks.money }),
}));

const customer: Customer = {
  id: 'cust-1',
  name: 'Ana Cruz',
  phone: '0917 555 0100',
  email: 'ana@example.com',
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
  mileage: 45000,
};

const corolla: Vehicle = {
  id: 'veh-2',
  customerId: 'cust-1',
  year: 2018,
  make: 'Toyota',
  model: 'Corolla',
  vin: '',
  plate: 'XYZ 789',
  mileage: 60000,
};

const job: Job = {
  id: 'job-1',
  number: 1043,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status: 'completed',
  technician: 'Nia Patel',
  promisedAt: '2026-12-12',
  mileageIn: 0,
  notes: '',
  createdAt: '2026-12-12T09:00:00.000Z',
  completedAt: '2026-12-12T15:00:00.000Z',
  items: [
    { id: 'l1', kind: 'labor', description: 'Wheel alignment', qty: 1, unitPrice: 100 },
    { id: 'l2', kind: 'part', description: 'Wheel weights', qty: 1, unitPrice: 20 },
  ],
};

beforeEach(() => {
  mocks.state.vehicles = [hilux, corolla];
  mocks.state.jobs = [job];
  mocks.state.payments = [];
  mocks.onOpenJob.mockReset();
  mocks.onClose.mockReset();
});

afterEach(cleanup);

describe('CustomerHistoryModal', () => {
  it('shows the customer totals and each vehicle with its work orders', () => {
    render(
      <CustomerHistoryModal
        customer={customer}
        onOpenJob={mocks.onOpenJob}
        onClose={mocks.onClose}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'History · Ana Cruz' })).toBeTruthy();
    expect(screen.getByText('0917 555 0100 · ana@example.com')).toBeTruthy();
    const billed = screen.getByText('Total billed').closest('.cash-figure');
    expect(billed?.textContent).toContain('₱132.00');
    expect(screen.getByText('0 open · 1 completed')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2020 Toyota Hilux' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2018 Toyota Corolla' })).toBeTruthy();
    expect(screen.getByText('No work orders on file for this vehicle.')).toBeTruthy();

    const open = screen.getByRole('button', { name: 'Open work order 1043' });
    expect(open.textContent).toContain('Wheel alignment · Wheel weights');
    expect(open.textContent).toContain('Nia Patel');
    expect(open.textContent).toContain('Completed');
    expect(open.textContent).toContain('₱132.00');

    fireEvent.click(open);
    expect(mocks.onOpenJob).toHaveBeenCalledWith(job);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(mocks.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows work orders whose vehicle is not on file', () => {
    mocks.state.jobs = [{ ...job, id: 'job-2', number: 1044, vehicleId: 'veh-gone' }];

    render(
      <CustomerHistoryModal
        customer={customer}
        onOpenJob={mocks.onOpenJob}
        onClose={mocks.onClose}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Other work orders' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open work order 1044' })).toBeTruthy();
  });

  it('shows a plain message when the customer has no history', () => {
    mocks.state.vehicles = [];
    mocks.state.jobs = [];

    render(
      <CustomerHistoryModal
        customer={customer}
        onOpenJob={mocks.onOpenJob}
        onClose={mocks.onClose}
      />,
    );

    expect(screen.getByText('No history yet')).toBeTruthy();
    expect(screen.getByText('No visits yet')).toBeTruthy();
  });
});
