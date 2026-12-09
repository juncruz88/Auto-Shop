export type ID = string;

export type JobStatus = 'estimate' | 'approved' | 'in-progress' | 'ready' | 'completed';
export type ApptStatus = 'scheduled' | 'done' | 'no-show';
export type PaymentMethod = 'cash' | 'gcash' | 'maya' | 'bank';
export type TabId =
  | 'dashboard'
  | 'jobs'
  | 'payments'
  | 'cashup'
  | 'customers'
  | 'inventory'
  | 'schedule'
  | 'settings';
export type Tone = 'slate' | 'blue' | 'amber' | 'green' | 'red' | 'orange';

export interface ShopSettings {
  shopName: string;
  currency: string;
}

export interface Customer {
  id: ID;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  createdAt: string;
}

export interface Vehicle {
  id: ID;
  customerId: ID;
  year: number;
  make: string;
  model: string;
  vin: string;
  plate: string;
  mileage: number;
}

export interface CatalogItem {
  id: ID;
  kind: 'labor' | 'part';
  name: string;
  price: number;
  sku?: string;
  stock?: number;
  reorderAt?: number;
}

export interface LineItem {
  id: ID;
  itemId?: ID;
  kind: 'labor' | 'part';
  description: string;
  qty: number;
  unitPrice: number;
}

export interface Job {
  id: ID;
  number: number;
  customerId: ID;
  vehicleId: ID;
  status: JobStatus;
  technician: string;
  promisedAt: string;
  mileageIn: number;
  notes: string;
  createdAt: string;
  items: LineItem[];
  /** No tax is added to this work order, e.g. a resale or government job. */
  taxExempt?: boolean;
  /**
   * Tax rate frozen when the work order was saved, as a fraction. A later shop
   * rate change applies to new work orders only, never to this one.
   */
  taxRate?: number;
}

/** Money received against a work order. Jobs can be paid in several instalments. */
export interface Payment {
  id: ID;
  jobId: ID;
  amount: number;
  method: PaymentMethod;
  reference: string;
  /** Calendar day the money was taken, `YYYY-MM-DD`. */
  date: string;
  createdAt: string;
}

/** Credit from an overpayment moved to another job, or refunded to the customer. */
export interface CreditMove {
  id: ID;
  /** Work order whose overpayment funded this move. */
  fromJobId: ID;
  /** Work order that received the credit. Absent for a refund. */
  toJobId?: ID;
  amount: number;
  kind: 'transfer' | 'refund';
  /** How a refund was paid out. */
  method?: PaymentMethod;
  reference: string;
  /** Calendar day the move happened, `YYYY-MM-DD`. */
  date: string;
  createdAt: string;
}

export interface Appointment {
  id: ID;
  customerId: ID;
  vehicleId: ID;
  service: string;
  date: string;
  time: string;
  durationMin: number;
  status: ApptStatus;
  notes: string;
}

/**
 * A trading day counted and locked. The expected totals are kept as they were at
 * closing time, so later corrections elsewhere cannot rewrite the cash-up.
 */
export interface DayClose {
  id: ID;
  /** Trading day closed, `YYYY-MM-DD`. */
  date: string;
  /** Cash counted in the drawer. */
  countedCash: number;
  expectedCash: number;
  expectedGcash: number;
  expectedMaya: number;
  expectedBank: number;
  expectedTotal: number;
  /** Counted cash minus expected cash. Positive is over, negative is short. */
  variance: number;
  note: string;
  closedAt: string;
  /** Set when the day was reopened. The count stays on record as it was taken. */
  reopenedAt?: string;
}

export interface AppState {
  customers: Customer[];
  vehicles: Vehicle[];
  items: CatalogItem[];
  jobs: Job[];
  payments: Payment[];
  creditMoves: CreditMove[];
  dayCloses: DayClose[];
  appointments: Appointment[];
  settings: ShopSettings;
  nextJobNumber: number;
  taxRate: number;
}
