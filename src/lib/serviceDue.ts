import type { Job, Vehicle } from '../types';

/** The shop asks the customer back every 5,000 km. */
export const SERVICE_EVERY_KM = 5000;

/** How close to the mark the app starts to say the service is due soon. */
export const DUE_SOON_KM = 500;

export interface ServiceDue {
  /** The odometer reading the next service falls on. */
  at: number;
  /** Kilometres still to go. Never negative. */
  left: number;
  /** A short phrase for the screen. */
  label: string;
}

const km = (value: number) => value.toLocaleString('en-US');

/** The highest mileage the app holds for one car: its own, or a work order's. */
export function odometerOf(vehicle: Vehicle | undefined, jobs: Job[]): number {
  if (!vehicle) return 0;
  const fromJobs = jobs
    .filter((job) => job.vehicleId === vehicle.id)
    .reduce((high, job) => Math.max(high, job.mileageIn || 0), 0);
  return Math.max(fromJobs, vehicle.mileage || 0);
}

/**
 * The next service from the odometer: the next 5,000 km mark, which is the
 * service the shop expects. Returns null when the car has no mileage on record.
 */
export function serviceDue(mileage: number): ServiceDue | null {
  if (!Number.isFinite(mileage) || mileage <= 0) return null;
  const at = Math.ceil(mileage / SERVICE_EVERY_KM) * SERVICE_EVERY_KM;
  const left = at - mileage;
  const label =
    left === 0
      ? `Service due now at ${km(at)} km.`
      : left <= DUE_SOON_KM
        ? `Service due soon at ${km(at)} km — ${km(left)} km to go.`
        : `Next service at ${km(at)} km — ${km(left)} km to go.`;
  return { at, left, label };
}
