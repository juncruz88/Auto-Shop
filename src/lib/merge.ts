import type { AppState, Job, JobPhoto } from '../types';
import { isDayClosed } from './cashUp';
import { MAX_TOTAL_PHOTO_CHARS, photoTotalChars } from './photos';

/** What a merge from another phone's backup adds and leaves out. */
export interface MergeCounts {
  customers: number;
  vehicles: number;
  items: number;
  jobs: number;
  payments: number;
  creditMoves: number;
  expenses: number;
  reminders: number;
  appointments: number;
  /** Records already on this phone. Their copy on this phone stays. */
  kept: number;
  /** New work orders that took the next free number because theirs was in use. */
  renumbered: number;
  /** Receipts dated on a day this phone closed. */
  closedDayPayments: number;
  /** Credit moves from a work order already on this phone, or dated on a closed day. */
  skippedMoves: number;
  /** Photos left out because phone photo storage is full. */
  photosDropped: number;
}

export interface MergeResult {
  state: AppState;
  counts: MergeCounts;
}

/**
 * Adds the records of another phone's backup to this phone's shop. Records
 * already here stay as they are. A new work order whose number is in use gets
 * the next free number. Shop settings, stock of parts already here, closed
 * days and the money log stay as they are on this phone. Receipts dated on a
 * closed day, credit moves off a work order this phone already has, and credit
 * moves dated on a closed day are left out, so this phone's money records stay
 * consistent.
 */
export function mergeBackup(local: AppState, incoming: AppState): MergeResult {
  const counts: MergeCounts = {
    customers: 0,
    vehicles: 0,
    items: 0,
    jobs: 0,
    payments: 0,
    creditMoves: 0,
    expenses: 0,
    reminders: 0,
    appointments: 0,
    kept: 0,
    renumbered: 0,
    closedDayPayments: 0,
    skippedMoves: 0,
    photosDropped: 0,
  };
  const localCloses = local.dayCloses ?? [];
  const localMoves = local.creditMoves ?? [];

  const customerIds = new Set(local.customers.map((customer) => customer.id));
  const customers = [...local.customers];
  for (const customer of incoming.customers) {
    if (customerIds.has(customer.id)) {
      counts.kept += 1;
      continue;
    }
    customerIds.add(customer.id);
    customers.push(customer);
    counts.customers += 1;
  }

  const vehicleIds = new Set(local.vehicles.map((vehicle) => vehicle.id));
  const vehicles = [...local.vehicles];
  for (const vehicle of incoming.vehicles) {
    if (vehicleIds.has(vehicle.id)) {
      counts.kept += 1;
      continue;
    }
    if (!customerIds.has(vehicle.customerId)) continue;
    vehicleIds.add(vehicle.id);
    vehicles.push(vehicle);
    counts.vehicles += 1;
  }

  const itemIds = new Set(local.items.map((item) => item.id));
  const items = [...local.items];
  for (const item of incoming.items) {
    if (itemIds.has(item.id)) {
      counts.kept += 1;
      continue;
    }
    itemIds.add(item.id);
    items.push(item);
    counts.items += 1;
  }

  const jobIds = new Set(local.jobs.map((job) => job.id));
  const jobs = [...local.jobs];
  const usedNumbers = new Set(local.jobs.map((job) => job.number));
  let nextNumber = Math.max(local.nextJobNumber, incoming.nextJobNumber);
  for (const job of [...local.jobs, ...incoming.jobs]) {
    nextNumber = Math.max(nextNumber, job.number + 1);
  }
  const addedJobIds = new Set<string>();
  let photoChars = photoTotalChars(local.jobs);
  for (const job of incoming.jobs) {
    if (jobIds.has(job.id)) {
      counts.kept += 1;
      continue;
    }
    let number = job.number;
    if (usedNumbers.has(number)) {
      number = nextNumber;
      counts.renumbered += 1;
    }
    nextNumber = Math.max(nextNumber, number + 1);
    usedNumbers.add(number);
    jobIds.add(job.id);
    const merged: Job = { ...job, number };
    delete merged.photos;
    const keptPhotos: JobPhoto[] = [];
    for (const photo of job.photos ?? []) {
      if (photoChars + photo.dataUrl.length <= MAX_TOTAL_PHOTO_CHARS) {
        keptPhotos.push(photo);
        photoChars += photo.dataUrl.length;
      } else {
        counts.photosDropped += 1;
      }
    }
    if (keptPhotos.length) merged.photos = keptPhotos;
    jobs.push(merged);
    addedJobIds.add(job.id);
    counts.jobs += 1;
  }

  const paymentIds = new Set(local.payments.map((payment) => payment.id));
  const payments = [...local.payments];
  for (const payment of incoming.payments) {
    if (paymentIds.has(payment.id)) {
      counts.kept += 1;
      continue;
    }
    if (!jobIds.has(payment.jobId)) continue;
    if (isDayClosed(localCloses, payment.date)) {
      counts.closedDayPayments += 1;
      continue;
    }
    paymentIds.add(payment.id);
    payments.push(payment);
    counts.payments += 1;
  }

  const moveIds = new Set(localMoves.map((move) => move.id));
  const creditMoves = [...localMoves];
  for (const move of incoming.creditMoves ?? []) {
    if (moveIds.has(move.id)) {
      counts.kept += 1;
      continue;
    }
    const moveOk =
      addedJobIds.has(move.fromJobId) &&
      (move.kind !== 'transfer' || jobIds.has(move.toJobId ?? '')) &&
      !isDayClosed(localCloses, move.date);
    if (!moveOk) {
      counts.skippedMoves += 1;
      continue;
    }
    moveIds.add(move.id);
    creditMoves.push(move);
    counts.creditMoves += 1;
  }

  const localExpenses = local.expenses ?? [];
  const expenseIds = new Set(localExpenses.map((expense) => expense.id));
  const expenses = [...localExpenses];
  for (const expense of incoming.expenses ?? []) {
    if (expenseIds.has(expense.id)) {
      counts.kept += 1;
      continue;
    }
    expenseIds.add(expense.id);
    expenses.push(expense);
    counts.expenses += 1;
  }

  const localReminders = local.reminders ?? [];
  const reminderIds = new Set(localReminders.map((reminder) => reminder.id));
  const reminders = [...localReminders];
  const vehicleById = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));
  for (const reminder of incoming.reminders ?? []) {
    if (reminderIds.has(reminder.id)) {
      counts.kept += 1;
      continue;
    }
    if (!customerIds.has(reminder.customerId)) continue;
    if (
      reminder.vehicleId &&
      vehicleById.get(reminder.vehicleId)?.customerId !== reminder.customerId
    ) {
      continue;
    }
    reminderIds.add(reminder.id);
    reminders.push(reminder);
    counts.reminders += 1;
  }

  const appointmentIds = new Set(local.appointments.map((appointment) => appointment.id));
  const appointments = [...local.appointments];
  for (const appointment of incoming.appointments) {
    if (appointmentIds.has(appointment.id)) {
      counts.kept += 1;
      continue;
    }
    if (!customerIds.has(appointment.customerId) || !vehicleIds.has(appointment.vehicleId)) {
      continue;
    }
    appointmentIds.add(appointment.id);
    appointments.push(appointment);
    counts.appointments += 1;
  }

  return {
    state: {
      ...local,
      customers,
      vehicles,
      items,
      jobs,
      payments,
      creditMoves,
      expenses,
      reminders,
      appointments,
      nextJobNumber: nextNumber,
    },
    counts,
  };
}

const ADDED_KEYS: (keyof MergeCounts)[] = [
  'customers',
  'vehicles',
  'items',
  'jobs',
  'payments',
  'creditMoves',
  'expenses',
  'reminders',
  'appointments',
];

/** True when the merge adds at least one record. */
export function mergeAdded(counts: MergeCounts): boolean {
  return ADDED_KEYS.some((key) => counts[key] > 0);
}
