import type { ID, Job, Payment, Vehicle } from '../types';
import { jobTotals } from './format';

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface HistoryEntry {
  job: Job;
  /** The day the work was finished, or the day the open job is booked for. */
  date: string;
  /** The work order total with tax. */
  total: number;
  /** The service lines, in the shop's words. */
  services: string;
}

export interface VehicleHistory {
  vehicle: Vehicle;
  entries: HistoryEntry[];
  completed: number;
  total: number;
  lastVisit: string | null;
}

export interface CustomerHistory {
  entries: HistoryEntry[];
  vehicles: VehicleHistory[];
  /** Work orders for this customer whose vehicle is not on file. */
  otherEntries: HistoryEntry[];
  jobCount: number;
  openCount: number;
  completedCount: number;
  total: number;
  lastVisit: string | null;
}

/** The latest day money was taken on one work order, or '' when none was. */
function lastMoneyDay(jobId: ID, payments: Payment[]): string {
  let day = '';
  payments.forEach((payment) => {
    if (payment.jobId !== jobId) return;
    const date = payment.date.slice(0, 10);
    if (date > day) day = date;
  });
  return day;
}

/**
 * The day a work order counts in the history. A finished job falls back to its
 * last receipt, then the day it opened, the same as the profit report.
 */
export function historyDay(job: Job, payments: Payment[]): string {
  if (job.status === 'completed') {
    const stamp = job.completedAt || lastMoneyDay(job.id, payments) || job.createdAt;
    return stamp.slice(0, 10);
  }
  return (job.promisedAt || job.createdAt).slice(0, 10);
}

function serviceText(job: Job): string {
  const names = job.items.map((line) => line.description.trim()).filter(Boolean);
  return names.length > 0 ? names.join(' · ') : 'No lines yet';
}

/** Work orders, totals and last visit for one customer and each vehicle. */
export function buildCustomerHistory(
  customerId: ID,
  vehicles: Vehicle[],
  jobs: Job[],
  payments: Payment[],
  shopTaxRate: number,
): CustomerHistory {
  const entries: HistoryEntry[] = jobs
    .filter((job) => job.customerId === customerId)
    .map((job) => ({
      job,
      date: historyDay(job, payments),
      total: jobTotals(job, shopTaxRate).total,
      services: serviceText(job),
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.job.number - a.job.number);

  const summarize = (list: HistoryEntry[]) => {
    let completed = 0;
    let total = 0;
    let lastVisit: string | null = null;
    list.forEach((entry) => {
      if (entry.job.status !== 'completed') return;
      completed += 1;
      total += entry.total;
      if (!lastVisit || entry.date > lastVisit) lastVisit = entry.date;
    });
    return { completed, total: round2(total), lastVisit };
  };

  const customerVehicles = vehicles.filter((vehicle) => vehicle.customerId === customerId);
  const vehicleIds = new Set(customerVehicles.map((vehicle) => vehicle.id));
  const vehicleHistories: VehicleHistory[] = customerVehicles.map((vehicle) => {
    const own = entries.filter((entry) => entry.job.vehicleId === vehicle.id);
    return { vehicle, entries: own, ...summarize(own) };
  });
  const otherEntries = entries.filter((entry) => !vehicleIds.has(entry.job.vehicleId));
  const overall = summarize(entries);

  return {
    entries,
    vehicles: vehicleHistories,
    otherEntries,
    jobCount: entries.length,
    openCount: entries.length - overall.completed,
    completedCount: overall.completed,
    total: overall.total,
    lastVisit: overall.lastVisit,
  };
}
