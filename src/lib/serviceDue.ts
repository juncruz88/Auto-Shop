import type { Job, Vehicle } from '../types';

/** The shop asks the customer back every 5,000 km. */
const SERVICE_EVERY_KM = 5000;

/** How close to the mark the app starts to say the service is due soon. */
const DUE_SOON_KM = 500;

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
 * A short phrase for the screen that says when the next service falls due: the
 * next 5,000 km mark above the odometer. Returns null when the car has no
 * mileage on record.
 */
export function serviceDueText(mileage: number): string | null {
  if (!Number.isFinite(mileage) || mileage <= 0) return null;
  const at = Math.ceil(mileage / SERVICE_EVERY_KM) * SERVICE_EVERY_KM;
  const left = at - mileage;
  if (left === 0) return `Service due now at ${km(at)} km.`;
  const when = left <= DUE_SOON_KM ? 'Service due soon' : 'Next service';
  return `${when} at ${km(at)} km — ${km(left)} km to go.`;
}
