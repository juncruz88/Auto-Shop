import type {
  Appointment,
  ApptStatus,
  AppState,
  CatalogItem,
  Comeback,
  CreditMove,
  Customer,
  DayClose,
  Expense,
  Job,
  JobPhoto,
  JobStatus,
  LineItem,
  MoneyLogEntry,
  JobFollowUp,
  Payment,
  PaymentMethod,
  Reminder,
  ShopSettings,
  Vehicle,
} from '../types';
import { CURRENCIES, addDays, jobTotals, plural, today, uid } from './format';
import { markOffDeviceSave } from './backupHealth';
import { MAX_JOB_PHOTOS, MAX_TOTAL_PHOTO_CHARS, photoDataOk } from './photos';
import { isExpenseCategory } from './expenses';

declare global {
  interface Window {
    AndroidBackup?: { save: (filename: string, content: string) => void };
  }
}

const APP_ID = 'ridgeline-autoshop';
const MAX_ENTRIES = 20_000;
const MAX_PRICE = 10_000_000;
const JOB_STATUSES: readonly JobStatus[] = [
  'estimate',
  'approved',
  'in-progress',
  'ready',
  'completed',
];
const APPT_STATUSES: readonly ApptStatus[] = ['scheduled', 'done', 'no-show'];
const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'gcash', 'maya', 'bank'];
const CURRENCY_CODES = CURRENCIES.map((option) => option.code);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

type Raw = Record<string, unknown>;

function isObject(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown, maxLength: number, fallback = ''): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback;
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function wholeNumber(value: unknown, fallback: number, min: number, max: number): number {
  return Math.round(clampNumber(value, fallback, min, max));
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** An optional money value: absent, empty or broken means the cost is not set. */
function optionalMoney(value: unknown): number | undefined {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.round(Math.min(MAX_PRICE, parsed) * 100) / 100;
}

function isoOr(value: unknown): string {
  if (typeof value === 'string') {
    const time = Date.parse(value);
    if (!Number.isNaN(time)) return new Date(time).toISOString();
  }
  return new Date().toISOString();
}

/** A timestamp that is kept only when the file holds a readable one. */
function isoOrNull(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function dateOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && DATE.test(value) ? value : fallback;
}

function timeOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && TIME.test(value) ? value : fallback;
}

function customersFrom(input: unknown[]): { items: Customer[]; skipped: number } {
  const seen = new Set<string>();
  const items: Customer[] = [];
  let skipped = 0;
  for (const entry of input) {
    const id = isObject(entry) ? cleanText(entry.id, 64) : '';
    const name = isObject(entry) ? cleanText(entry.name, 80) : '';
    if (!isObject(entry) || !id || !name || seen.has(id)) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    const tin = cleanText(entry.tin, 24);
    items.push({
      id,
      name,
      phone: cleanText(entry.phone, 40),
      email: cleanText(entry.email, 120),
      address: cleanText(entry.address, 160),
      ...(tin ? { tin } : {}),
      notes: cleanText(entry.notes, 2000),
      createdAt: isoOr(entry.createdAt),
    });
  }
  return { items, skipped };
}

function vehiclesFrom(
  input: unknown[],
  customerIds: Set<string>,
): { items: Vehicle[]; skipped: number } {
  const seen = new Set<string>();
  const items: Vehicle[] = [];
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const id = cleanText(entry.id, 64);
    const customerId = cleanText(entry.customerId, 64);
    const make = cleanText(entry.make, 40);
    const model = cleanText(entry.model, 60);
    if (!id || seen.has(id) || !customerIds.has(customerId) || (!make && !model)) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    items.push({
      id,
      customerId,
      year: wholeNumber(entry.year, new Date().getFullYear(), 1900, 2100),
      make,
      model,
      vin: cleanText(entry.vin, 32),
      plate: cleanText(entry.plate, 16),
      mileage: wholeNumber(entry.mileage, 0, 0, 2_000_000),
    });
  }
  return { items, skipped };
}

function itemsFrom(input: unknown[]): { items: CatalogItem[]; skipped: number } {
  const seen = new Set<string>();
  const items: CatalogItem[] = [];
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const id = cleanText(entry.id, 64);
    const name = cleanText(entry.name, 80);
    if (!id || !name || seen.has(id)) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    const kind = entry.kind === 'part' ? 'part' : 'labor';
    const cost = optionalMoney(entry.cost);
    const supplier = kind === 'part' ? cleanText(entry.supplier, 80) : '';
    items.push({
      id,
      kind,
      name,
      price: clampNumber(entry.price, 0, 0, MAX_PRICE),
      ...(cost === undefined ? {} : { cost }),
      ...(kind === 'part'
        ? {
            sku: cleanText(entry.sku, 40),
            stock: wholeNumber(entry.stock, 0, 0, 1_000_000),
            reorderAt: wholeNumber(entry.reorderAt, 0, 0, 1_000_000),
            ...(supplier ? { supplier } : {}),
          }
        : {}),
    });
  }
  return { items, skipped };
}

function linesFrom(input: unknown, itemIds: Set<string>): LineItem[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const lines: LineItem[] = [];
  for (const entry of input) {
    if (!isObject(entry)) continue;
    const description = cleanText(entry.description, 120);
    if (!description) continue;
    const id = cleanText(entry.id, 64) || uid();
    if (seen.has(id)) continue;
    seen.add(id);
    const itemId = cleanText(entry.itemId, 64);
    const cost = optionalMoney(entry.cost);
    lines.push({
      id,
      ...(itemId && itemIds.has(itemId) ? { itemId } : {}),
      kind: entry.kind === 'part' ? 'part' : 'labor',
      description,
      qty: wholeNumber(entry.qty, 1, 1, 999),
      unitPrice: clampNumber(entry.unitPrice, 0, 0, MAX_PRICE),
      ...(cost === undefined ? {} : { cost }),
    });
    if (lines.length >= 200) break;
  }
  return lines;
}

/**
 * A discount needs a kind and a rate. A backup with only one of them is half a
 * discount, so both are dropped and the work order reads as it did on paper.
 */
function discountFrom(
  entry: Record<string, unknown>,
): Pick<Job, 'discountKind' | 'discountRate'> | Record<string, never> {
  const kind = entry.discountKind === 'senior' || entry.discountKind === 'pwd' ? entry.discountKind : undefined;
  const rate =
    typeof entry.discountRate === 'number'
      ? clampNumber(entry.discountRate, 0, 0, 1)
      : undefined;
  if (!kind || rate === undefined) return {};
  return { discountKind: kind, discountRate: rate };
}

/** A comeback needs a note and a readable time, and only finished work holds one. */
function comebackFrom(entry: Record<string, unknown>, status: JobStatus): Comeback | undefined {
  if (status !== 'completed' || !isObject(entry.comeback)) return undefined;
  const note = cleanText(entry.comeback.note, 200);
  const loggedAt = isoOrNull(entry.comeback.loggedAt);
  return note && loggedAt ? { note, loggedAt } : undefined;
}

/** A follow-up needs a known answer and a real day, or it is dropped. */
function followUpFrom(entry: Record<string, unknown>): JobFollowUp | undefined {
  if (!isObject(entry.followUp)) return undefined;
  const { outcome, date } = entry.followUp;
  if (outcome !== 'yes' && outcome !== 'no' && outcome !== 'no-answer') return undefined;
  const day = dateOr(date, '');
  return day ? { outcome, date: day } : undefined;
}

/**
 * Keeps only readable photos, up to the limit one work order can hold and the
 * photo storage left for the whole backup.
 */
function photosFrom(input: unknown, budget: { chars: number }): JobPhoto[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const photos: JobPhoto[] = [];
  for (const entry of input) {
    if (!isObject(entry)) continue;
    const dataUrl = entry.dataUrl;
    if (!photoDataOk(dataUrl) || dataUrl.length > budget.chars) continue;
    const addedAt = isoOrNull(entry.addedAt);
    if (!addedAt) continue;
    const id = cleanText(entry.id, 64) || uid();
    if (seen.has(id)) continue;
    seen.add(id);
    budget.chars -= dataUrl.length;
    photos.push({ id, dataUrl, addedAt });
    if (photos.length >= MAX_JOB_PHOTOS) break;
  }
  return photos;
}

function jobsFrom(
  input: unknown[],
  customerIds: Set<string>,
  vehicles: Map<string, Vehicle>,
  itemIds: Set<string>,
  taxRate: number,
): { items: Job[]; skipped: number } {
  const seen = new Set<string>();
  const items: Job[] = [];
  const photoBudget = { chars: MAX_TOTAL_PHOTO_CHARS };
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const id = cleanText(entry.id, 64);
    const customerId = cleanText(entry.customerId, 64);
    const vehicle = vehicles.get(cleanText(entry.vehicleId, 64));
    if (!id || seen.has(id) || !customerIds.has(customerId) || !vehicle) {
      skipped += 1;
      continue;
    }
    if (vehicle.customerId !== customerId) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    const status = oneOf(entry.status, JOB_STATUSES, 'estimate');
    const completedAt = isoOrNull(entry.completedAt);
    const comeback = comebackFrom(entry, status);
    const followUp = followUpFrom(entry);
    const photos = photosFrom(entry.photos, photoBudget);
    items.push({
      id,
      number: wholeNumber(entry.number, 0, 0, 999_999),
      customerId,
      vehicleId: vehicle.id,
      status,
      technician: cleanText(entry.technician, 80),
      promisedAt: dateOr(entry.promisedAt, addDays(1)),
      mileageIn: wholeNumber(entry.mileageIn, vehicle.mileage, 0, 2_000_000),
      notes: cleanText(entry.notes, 2000),
      createdAt: isoOr(entry.createdAt),
      ...(completedAt ? { completedAt } : {}),
      ...(comeback ? { comeback } : {}),
      ...(followUp ? { followUp } : {}),
      ...(photos.length ? { photos } : {}),
      items: linesFrom(entry.items, itemIds),
      ...(entry.taxExempt === true ? { taxExempt: true } : {}),
      // Jobs restored from a backup keep the rate they were written with.
      taxRate: clampNumber(entry.taxRate, taxRate, 0, 0.5),
      ...discountFrom(entry),
    });
  }

  const usedNumbers = new Set<number>();
  let highest = 1000;
  for (const job of items) highest = Math.max(highest, job.number);
  for (const job of items) {
    if (job.number === 0 || usedNumbers.has(job.number)) {
      highest += 1;
      job.number = highest;
    }
    usedNumbers.add(job.number);
  }

  return { items, skipped };
}

function paymentsFrom(
  input: unknown[],
  jobIds: Set<string>,
): { items: Payment[]; skipped: number } {
  const seen = new Set<string>();
  const items: Payment[] = [];
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const id = cleanText(entry.id, 64) || uid();
    const jobId = cleanText(entry.jobId, 64);
    const amount = clampNumber(entry.amount, 0, 0, MAX_PRICE);
    if (seen.has(id) || !jobIds.has(jobId) || amount <= 0) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    items.push({
      id,
      jobId,
      amount: Math.round(amount * 100) / 100,
      method: oneOf(entry.method, PAYMENT_METHODS, 'cash'),
      reference: cleanText(entry.reference, 60),
      date: dateOr(entry.date, today()),
      createdAt: isoOr(entry.createdAt),
    });
  }
  return { items, skipped };
}

function creditMovesFrom(
  input: unknown[],
  jobIds: Set<string>,
): { items: CreditMove[]; skipped: number } {
  const seen = new Set<string>();
  const items: CreditMove[] = [];
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const id = cleanText(entry.id, 64) || uid();
    const fromJobId = cleanText(entry.fromJobId, 64);
    const amount = clampNumber(entry.amount, 0, 0, MAX_PRICE);
    const kind: 'transfer' | 'refund' | '' =
      entry.kind === 'transfer' ? 'transfer' : entry.kind === 'refund' ? 'refund' : '';
    const toJobId = cleanText(entry.toJobId, 64);
    if (
      seen.has(id) ||
      !jobIds.has(fromJobId) ||
      amount <= 0 ||
      !kind ||
      (kind === 'transfer' && (!toJobId || !jobIds.has(toJobId) || toJobId === fromJobId))
    ) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    items.push({
      id,
      fromJobId,
      ...(kind === 'transfer' ? { toJobId } : {}),
      amount: Math.round(amount * 100) / 100,
      kind,
      ...(kind === 'refund' ? { method: oneOf(entry.method, PAYMENT_METHODS, 'cash') } : {}),
      reference: cleanText(entry.reference, 60),
      date: dateOr(entry.date, today()),
      createdAt: isoOr(entry.createdAt),
    });
  }
  return { items, skipped };
}

/** Older backups only had a paid/unpaid switch; keep that history as one payment. */
function legacyPayments(rawJobs: unknown[], jobs: Job[], taxRate: number): Payment[] {
  const flagged = new Set<string>();
  for (const entry of rawJobs) {
    if (!isObject(entry) || entry.paid !== true) continue;
    const id = cleanText(entry.id, 64);
    if (id) flagged.add(id);
  }
  if (flagged.size === 0) return [];

  return jobs.flatMap((job) => {
    if (!flagged.has(job.id)) return [];
    const { total } = jobTotals(job, taxRate);
    if (total <= 0) return [];
    const created = job.createdAt.slice(0, 10);
    return [
      {
        id: `legacy-${job.id}`,
        jobId: job.id,
        amount: total,
        method: 'cash' as const,
        reference: 'Migrated from paid flag',
        date: DATE.test(created) ? created : today(),
        createdAt: job.createdAt,
      },
    ];
  });
}

function appointmentsFrom(
  input: unknown[],
  customerIds: Set<string>,
  vehicles: Map<string, Vehicle>,
): { items: Appointment[]; skipped: number } {
  const seen = new Set<string>();
  const items: Appointment[] = [];
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const id = cleanText(entry.id, 64);
    const customerId = cleanText(entry.customerId, 64);
    const vehicle = vehicles.get(cleanText(entry.vehicleId, 64));
    const service = cleanText(entry.service, 100);
    if (!id || seen.has(id) || !customerIds.has(customerId) || !vehicle || !service) {
      skipped += 1;
      continue;
    }
    if (vehicle.customerId !== customerId) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    items.push({
      id,
      customerId,
      vehicleId: vehicle.id,
      service,
      date: dateOr(entry.date, today()),
      time: timeOr(entry.time, '09:00'),
      durationMin: wholeNumber(entry.durationMin, 30, 15, 480),
      status: oneOf(entry.status, APPT_STATUSES, 'scheduled'),
      notes: cleanText(entry.notes, 500),
    });
  }
  return { items, skipped };
}

function expensesFrom(input: unknown[]): { items: Expense[]; skipped: number } {
  const seen = new Set<string>();
  const items: Expense[] = [];
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const id = cleanText(entry.id, 64) || uid();
    const description = cleanText(entry.description, 80);
    const amount = Math.round(clampNumber(entry.amount, 0, 0, MAX_PRICE) * 100) / 100;
    const date = dateOr(entry.date, '');
    if (seen.has(id) || !description || amount <= 0 || !date) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    items.push({
      id,
      date,
      category: isExpenseCategory(entry.category) ? entry.category : 'other',
      description,
      amount,
      createdAt: isoOr(entry.createdAt),
    });
  }
  return { items, skipped };
}

function remindersFrom(
  input: unknown[],
  customerIds: Set<string>,
  vehicles: Map<string, Vehicle>,
): { items: Reminder[]; skipped: number } {
  const seen = new Set<string>();
  const items: Reminder[] = [];
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const id = cleanText(entry.id, 64) || uid();
    const customerId = cleanText(entry.customerId, 64);
    const note = cleanText(entry.note, 200);
    const dueDate = dateOr(entry.dueDate, '');
    if (seen.has(id) || !customerIds.has(customerId) || !note || !dueDate) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    const vehicle = vehicles.get(cleanText(entry.vehicleId, 64));
    const vehicleId = vehicle && vehicle.customerId === customerId ? vehicle.id : undefined;
    items.push({
      id,
      customerId,
      ...(vehicleId ? { vehicleId } : {}),
      dueDate,
      note,
      createdAt: isoOr(entry.createdAt),
    });
  }
  return { items, skipped };
}

function dayClosesFrom(input: unknown[]): { items: DayClose[]; skipped: number } {
  const seen = new Set<string>();
  const items: DayClose[] = [];
  let skipped = 0;
  for (const entry of input) {
    if (!isObject(entry)) {
      skipped += 1;
      continue;
    }
    const date = dateOr(entry.date, '');
    const id = cleanText(entry.id, 64) || uid();
    // A reopened day keeps every count it has had, so only ids are unique.
    if (!date || seen.has(id)) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    const countedCash = Math.round(clampNumber(entry.countedCash, 0, 0, MAX_PRICE) * 100) / 100;
    const expectedCash = Math.round(clampNumber(entry.expectedCash, 0, 0, MAX_PRICE) * 100) / 100;
    items.push({
      id,
      date,
      countedCash,
      expectedCash,
      expectedGcash:
        Math.round(clampNumber(entry.expectedGcash, 0, 0, MAX_PRICE) * 100) / 100,
      expectedMaya:
        Math.round(clampNumber(entry.expectedMaya, 0, 0, MAX_PRICE) * 100) / 100,
      expectedBank:
        Math.round(clampNumber(entry.expectedBank, 0, 0, MAX_PRICE) * 100) / 100,
      expectedTotal:
        Math.round(clampNumber(entry.expectedTotal, 0, -MAX_PRICE, MAX_PRICE) * 100) / 100,
      // Recompute the difference so a restored file cannot carry a false one.
      variance: Math.round((countedCash - expectedCash) * 100) / 100,
      note: cleanText(entry.note, 300),
      closedAt: isoOr(entry.closedAt),
      ...(typeof entry.reopenedAt === 'string'
        ? { reopenedAt: isoOr(entry.reopenedAt) }
        : {}),
    });
  }
  return { items, skipped };
}

function settingsFrom(value: unknown, fallback: ShopSettings): ShopSettings {
  const entry = isObject(value) ? value : {};
  // A backup made before the invoice header existed has no address or phone,
  // so the open shop keeps its own rather than losing it in a restore.
  const address = cleanText(entry.address, 200) || fallback.address || '';
  const phone = cleanText(entry.phone, 40) || fallback.phone || '';
  return {
    shopName: cleanText(entry.shopName, 60) || fallback.shopName,
    currency: oneOf(entry.currency, CURRENCY_CODES, fallback.currency),
    ...(address ? { address } : {}),
    ...(phone ? { phone } : {}),
  };
}

export interface RestorePreview {
  state: AppState;
  notes: string[];
}

/**
 * Parses a backup file into a safe, fully-populated state.
 * Anything malformed is repaired or skipped rather than trusted.
 */
export function readBackup(text: string, fallback: ShopSettings): RestorePreview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }

  const wrapper = isObject(parsed) ? parsed : {};
  if (typeof wrapper.app === 'string' && wrapper.app !== APP_ID) {
    throw new Error('That JSON belongs to a different app.');
  }

  const candidate = isObject(wrapper.state) ? wrapper.state : parsed;
  if (!isObject(candidate)) {
    throw new Error('This file is not a shop backup.');
  }

  for (const key of ['customers', 'vehicles', 'items', 'jobs', 'appointments'] as const) {
    if (!Array.isArray(candidate[key])) {
      throw new Error('This file is not a shop backup.');
    }
    if (candidate[key].length > MAX_ENTRIES) {
      throw new Error('This backup has too many records to restore.');
    }
  }

  const customers = customersFrom(candidate.customers as unknown[]);
  const customerIds = new Set(customers.items.map((customer) => customer.id));
  const vehicles = vehiclesFrom(candidate.vehicles as unknown[], customerIds);
  const vehicleMap = new Map(vehicles.items.map((vehicle) => [vehicle.id, vehicle]));
  const catalog = itemsFrom(candidate.items as unknown[]);
  const itemIds = new Set(catalog.items.map((item) => item.id));
  const taxRate = clampNumber(candidate.taxRate, 0.0825, 0, 0.5);
  const jobs = jobsFrom(
    candidate.jobs as unknown[],
    customerIds,
    vehicleMap,
    itemIds,
    taxRate,
  );
  const jobIds = new Set(jobs.items.map((job) => job.id));
  const payments = paymentsFrom(
    Array.isArray(candidate.payments) ? (candidate.payments as unknown[]) : [],
    jobIds,
  );
  const recordedJobIds = new Set(payments.items.map((payment) => payment.jobId));
  const migrated = legacyPayments(candidate.jobs as unknown[], jobs.items, taxRate).filter(
    (payment) => !recordedJobIds.has(payment.jobId),
  );
  const moves = creditMovesFrom(
    Array.isArray(candidate.creditMoves) ? (candidate.creditMoves as unknown[]) : [],
    jobIds,
  );
  const appointments = appointmentsFrom(
    candidate.appointments as unknown[],
    customerIds,
    vehicleMap,
  );
  const expenses = expensesFrom(
    Array.isArray(candidate.expenses) ? (candidate.expenses as unknown[]) : [],
  );
  const reminders = remindersFrom(
    Array.isArray(candidate.reminders) ? (candidate.reminders as unknown[]) : [],
    customerIds,
    vehicleMap,
  );
  const dayCloses = dayClosesFrom(
    Array.isArray(candidate.dayCloses) ? (candidate.dayCloses as unknown[]) : [],
  );

  const notes: string[] = [];
  if (customers.skipped) notes.push(`${plural(customers.skipped, 'customer')} skipped`);
  if (vehicles.skipped) notes.push(`${plural(vehicles.skipped, 'vehicle')} skipped`);
  if (catalog.skipped) notes.push(`${plural(catalog.skipped, 'catalog item')} skipped`);
  if (jobs.skipped) notes.push(`${plural(jobs.skipped, 'work order')} skipped`);
  if (payments.skipped) notes.push(`${plural(payments.skipped, 'payment')} skipped`);
  if (moves.skipped) notes.push(`${plural(moves.skipped, 'credit movement')} skipped`);
  if (appointments.skipped) notes.push(`${plural(appointments.skipped, 'appointment')} skipped`);
  if (expenses.skipped) notes.push(`${plural(expenses.skipped, 'expense')} skipped`);
  if (reminders.skipped) notes.push(`${plural(reminders.skipped, 'reminder')} skipped`);
  if (dayCloses.skipped) notes.push(`${plural(dayCloses.skipped, 'closed day')} skipped`);

  const jobsList = jobs.items;
  const highestJob = jobsList.reduce((highest, job) => Math.max(highest, job.number), 1000);

  return {
    notes,
    state: {
      customers: customers.items,
      vehicles: vehicles.items,
      items: catalog.items,
      jobs: jobsList,
      payments: [...migrated, ...payments.items],
      creditMoves: moves.items,
      expenses: expenses.items,
      dayCloses: dayCloses.items,
      appointments: appointments.items,
      reminders: reminders.items,
      moneyLog: moneyLogFrom(
        Array.isArray(candidate.moneyLog) ? (candidate.moneyLog as unknown[]) : [],
      ),
      settings: settingsFrom(candidate.settings, fallback),
      taxRate,
      nextJobNumber: Math.max(
        wholeNumber(candidate.nextJobNumber, 1001, 1, 999_999_999),
        highestJob + 1,
      ),
    },
  };
}

const MONEY_LOG_KINDS: readonly MoneyLogEntry['kind'][] = [
  'receipt',
  'refund',
  'transfer',
  'receipt-deleted',
  'move-undone',
  'job-deleted',
  'day-closed',
  'day-reopened',
];

/** Keeps the money changes a backup carries, newest first, skips broken rows. */
function moneyLogFrom(input: unknown[]): MoneyLogEntry[] {
  const items: MoneyLogEntry[] = [];
  for (const value of input) {
    if (!isObject(value)) continue;
    const kind = (MONEY_LOG_KINDS as readonly string[]).includes(String(value.kind))
      ? (value.kind as MoneyLogEntry['kind'])
      : null;
    const date = dateOr(value.date, '');
    const at = cleanText(value.at, 40);
    if (!kind || !date || Number.isNaN(Date.parse(at))) continue;
    const jobNumber = wholeNumber(value.jobNumber, 0, 0, 999_999_999);
    items.push({
      id: cleanText(value.id, 64) || uid(),
      at,
      kind,
      date,
      amount: wholeNumber(value.amount, 0, 0, MAX_PRICE),
      jobId: cleanText(value.jobId, 64) || undefined,
      jobNumber: jobNumber || undefined,
      detail: cleanText(value.detail, 120),
    });
  }
  return items.slice(0, 400);
}

interface SaveHandle {
  createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
}

type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<SaveHandle>;

export type SaveResult = 'android' | 'saved' | 'cancelled' | 'download';

export function backupFilename(shopName: string): string {
  const slug = shopName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'shop'}-backup-${today()}.json`;
}

function createBackupJson(state: AppState): string {
  return JSON.stringify(
    {
      app: APP_ID,
      exportedAt: new Date().toISOString(),
      state,
    },
    null,
    2,
  );
}

/** Saves a backup where the platform lets the user choose: SD card, Downloads, cloud or Files. */
export async function saveBackupFile(state: AppState): Promise<SaveResult> {
  const filename = backupFilename(state.settings.shopName);
  const json = createBackupJson(state);

  if (window.AndroidBackup?.save) {
    window.AndroidBackup.save(filename, json);
    return 'android';
  }

  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker({
        suggestedName: filename,
        types: [{ description: 'Shop backup', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(json);
      await writable.close();
      markOffDeviceSave();
      return 'saved';
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'AbortError') return 'cancelled';
      // Any other picker failure falls back to a normal download.
    }
  }

  const href =
    location.protocol === 'file:'
      ? `data:application/json;charset=utf-8,${encodeURIComponent(json)}`
      : URL.createObjectURL(new Blob([json], { type: 'application/json' }));

  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  if (href.startsWith('blob:')) {
    window.setTimeout(() => URL.revokeObjectURL(href), 2000);
  }
  markOffDeviceSave();
  return 'download';
}
