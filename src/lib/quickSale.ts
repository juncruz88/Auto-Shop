import type {
  AppState,
  Customer,
  Job,
  Payment,
  PaymentMethod,
  Vehicle,
} from '../types';
import { isoDate, jobTotals, uid } from './format';
import { PAYMENT_METHODS } from './payments';
import { isDayClosed } from './cashUp';

/** The customer name every quick sale is saved under. */
export const WALK_IN_NAME = 'Walk-in';
/** The one vehicle kept on the Walk-in customer. */
export const WALK_IN_VEHICLE = 'Walk-in vehicle';

export interface QuickSaleInput {
  service: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  taxExempt?: boolean;
}

export interface QuickSaleTotals {
  subtotal: number;
  tax: number;
  total: number;
  taxExempt: boolean;
  /** Rate charged on the sale. Zero when it is tax exempt. */
  taxRate: number;
}

/** A money amount from a typed field, rounded to cents. Null when it is not above zero. */
export function parseQuickSaleAmount(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents / 100;
}

/** The amount and tax a quick sale will carry. */
export function quickSaleTotals(
  amount: number,
  taxExempt: boolean,
  shopTaxRate: number,
): QuickSaleTotals {
  const safe = Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0;
  const totals = jobTotals(
    {
      items: [{ id: 'quick-sale', kind: 'labor', description: '', qty: 1, unitPrice: safe }],
      ...(taxExempt ? { taxExempt: true } : {}),
    },
    shopTaxRate,
  );
  return {
    subtotal: totals.subtotal,
    tax: totals.tax,
    total: totals.total,
    taxExempt,
    taxRate: taxExempt ? 0 : shopTaxRate,
  };
}

export interface QuickSaleResult {
  state: AppState;
  job: Job;
  payment: Payment;
  customer: Customer;
  vehicle: Vehicle;
  totals: QuickSaleTotals;
}

/**
 * Builds a paid, completed work order for a walk-in customer. Every walk-in
 * sale shares one Walk-in customer and one vehicle, so the customer list stays
 * short and the work order still has a real customer and vehicle to open.
 */
export function addQuickSale(
  state: AppState,
  input: QuickSaleInput,
  now: Date = new Date(),
): QuickSaleResult | null {
  const service = input.service.trim().slice(0, 120);
  const amount = parseQuickSaleAmount(String(input.amount));
  if (!service || amount === null) return null;
  if (!PAYMENT_METHODS.some((option) => option.id === input.method)) return null;

  const date = isoDate(now);
  if (isDayClosed(state.dayCloses, date)) return null;
  const createdAt = now.toISOString();
  const taxExempt = input.taxExempt === true;
  const totals = quickSaleTotals(amount, taxExempt, state.taxRate);

  const existingCustomer = state.customers.find(
    (customer) => customer.name.trim().toLowerCase() === WALK_IN_NAME.toLowerCase(),
  );
  const customer: Customer =
    existingCustomer ?? {
      id: uid(),
      name: WALK_IN_NAME,
      phone: '',
      email: '',
      address: '',
      notes: '',
      createdAt,
    };
  const customers = existingCustomer ? state.customers : [...state.customers, customer];

  const existingVehicle = state.vehicles.find(
    (vehicle) => vehicle.customerId === customer.id,
  );
  const vehicle: Vehicle =
    existingVehicle ?? {
      id: uid(),
      customerId: customer.id,
      year: 0,
      make: '',
      model: WALK_IN_VEHICLE,
      vin: '',
      plate: '',
      mileage: 0,
    };
  const vehicles = existingVehicle ? state.vehicles : [...state.vehicles, vehicle];

  const job: Job = {
    id: uid(),
    number: state.nextJobNumber,
    customerId: customer.id,
    vehicleId: vehicle.id,
    status: 'completed',
    technician: '',
    promisedAt: date,
    mileageIn: 0,
    notes: '',
    createdAt,
    completedAt: createdAt,
    ...(taxExempt ? { taxExempt: true } : {}),
    taxRate: state.taxRate,
    items: [
      {
        id: uid(),
        kind: 'labor',
        description: service,
        qty: 1,
        unitPrice: amount,
      },
    ],
  };

  const payment: Payment = {
    id: uid(),
    jobId: job.id,
    amount: totals.total,
    method: input.method,
    reference: (input.reference ?? '').trim().slice(0, 60),
    date,
    createdAt,
  };

  return {
    state: {
      ...state,
      customers,
      vehicles,
      jobs: [job, ...state.jobs],
      payments: [payment, ...state.payments],
      nextJobNumber: Math.max(state.nextJobNumber, job.number + 1),
    },
    job,
    payment,
    customer,
    vehicle,
    totals,
  };
}
