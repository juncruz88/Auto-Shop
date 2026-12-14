import { describe, expect, it } from 'vitest';
import type { Job, Vehicle } from '../types';
import { DUE_SOON_KM, SERVICE_EVERY_KM, odometerOf, serviceDue } from './serviceDue';

const vehicle = (mileage: number): Vehicle => ({
  id: 'v1',
  customerId: 'c1',
  year: 2020,
  make: 'Toyota',
  model: 'Hilux',
  vin: '',
  plate: 'ABC 123',
  mileage,
});

const job = (id: string, vehicleId: string, mileageIn: number): Job => ({
  id,
  number: 1040,
  customerId: 'c1',
  vehicleId,
  status: 'completed',
  technician: '',
  promisedAt: '2026-01-01',
  mileageIn,
  notes: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  items: [],
});

describe('serviceDue', () => {
  it('says nothing when the car has no mileage', () => {
    expect(serviceDue(0)).toBeNull();
    expect(serviceDue(Number.NaN)).toBeNull();
  });

  it('counts to the next 5,000 km mark', () => {
    expect(serviceDue(78_420)).toEqual({
      at: 80_000,
      left: 1_580,
      label: 'Next service at 80,000 km — 1,580 km to go.',
    });
  });

  it('warns inside the last 500 km', () => {
    const due = serviceDue(SERVICE_EVERY_KM - DUE_SOON_KM);
    expect(due?.left).toBe(DUE_SOON_KM);
    expect(due?.label).toBe('Service due soon at 5,000 km — 500 km to go.');
  });

  it('is due on the mark', () => {
    expect(serviceDue(SERVICE_EVERY_KM * 2)?.label).toBe('Service due now at 10,000 km.');
  });
});

describe('odometerOf', () => {
  it('takes the highest reading of the car and its work orders', () => {
    expect(
      odometerOf(vehicle(78_420), [job('j1', 'v1', 83_500), job('j2', 'v2', 99_000)]),
    ).toBe(83_500);
  });

  it('keeps the car mileage when it is the newer reading', () => {
    expect(odometerOf(vehicle(84_000), [job('j1', 'v1', 83_500)])).toBe(84_000);
  });

  it('has no reading for a car that is not on file', () => {
    expect(odometerOf(undefined, [job('j1', 'v1', 83_500)])).toBe(0);
  });
});
