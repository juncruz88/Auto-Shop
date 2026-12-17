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
  /** Shown under the name at the top of an invoice or receipt. */
  address?: string;
  phone?: string;
}

export interface Customer {
  id: ID;
  name: string;
  phone: string;
  email: string;
  address: string;
  /** Taxpayer Identification Number, used in the BIR sales journal. Optional. */
  tin?: string;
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
  /** What the shop paid for one unit. The profit report uses it. */
  cost?: number;
  /** Who sold the last stock received for this part. */
  supplier?: string;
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
  /** What one unit cost the shop, copied from the catalog item. Optional. */
  cost?: number;
}

/** A customer's return visit about a work order that was already finished. */
export interface Comeback {
  /** What the customer came back about, in the shop's words. */
  note: string;
  /** When the shop logged it, as an ISO timestamp. */
  loggedAt: string;
}

/** What the customer said the last time the shop asked about an estimate. */
export type FollowUpOutcome = 'yes' | 'no' | 'no-answer';

/** The last follow-up ask on an estimate. */
export interface JobFollowUp {
  outcome: FollowUpOutcome;
  /** Calendar day of the ask, `YYYY-MM-DD`. */
  date: string;
}

/** One photo attached to a work order, kept as a small JPEG data URL. */
export interface JobPhoto {
  id: ID;
  /** The image itself, a JPEG data URL made small before it is saved. */
  dataUrl: string;
  /** When the photo was added, as an ISO timestamp. */
  addedAt: string;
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
  /** When the work order was marked completed, as an ISO timestamp. */
  completedAt?: string;
  /** Set while a finished work order is marked as a comeback. */
  comeback?: Comeback;
  /** The last time the shop asked an estimate customer for a yes or no. */
  followUp?: JobFollowUp;
  /** Photos of the car, the damage or the repair. */
  photos?: JobPhoto[];
  items: LineItem[];
  /** No tax is added to this work order, e.g. a resale or government job. */
  taxExempt?: boolean;
  /**
   * Tax rate frozen when the work order was saved, as a fraction. A later shop
   * rate change applies to new work orders only, never to this one.
   */
  taxRate?: number;
  /** Who the discount is for, as the customer sees it on the invoice. */
  discountKind?: 'senior' | 'pwd';
  /**
   * Money off labor and parts, as a fraction of the subtotal. Frozen when the
   * work order is saved, the same way as its tax rate.
   */
  discountRate?: number;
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

export type ExpenseCategory = 'rent' | 'utilities' | 'wages' | 'supplies' | 'other';

/** Money the shop paid to run, such as rent or an electric bill. */
export interface Expense {
  id: ID;
  /** Calendar day the shop paid, `YYYY-MM-DD`. */
  date: string;
  category: ExpenseCategory;
  /** What the shop paid for, in the shop's words. */
  description: string;
  amount: number;
  createdAt: string;
}

/** A date-based note to call or follow up with a customer. */
export interface Reminder {
  id: ID;
  customerId: ID;
  /** The vehicle to talk about, or absent for the whole customer. */
  vehicleId?: ID;
  /** Calendar day to act on, `YYYY-MM-DD`. */
  dueDate: string;
  note: string;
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
  /** Why the day was reopened, in the user's words. */
  reopenReason?: string;
}

/**
 * One change to the shop's money records, kept so the shop can explain later
 * why a day's total or a work order's balance changed.
 */
export interface MoneyLogEntry {
  id: ID;
  /** When the change was saved, as an ISO timestamp. */
  at: string;
  kind:
    | 'receipt'
    | 'refund'
    | 'transfer'
    | 'receipt-deleted'
    | 'move-undone'
    | 'job-deleted'
    | 'day-closed'
    | 'day-reopened'
    | 'data-restored'
    | 'data-reset';
  /** Trading day the change belongs to, `YYYY-MM-DD`. */
  date: string;
  amount: number;
  jobId?: ID;
  jobNumber?: number;
  /** A short plain phrase for the row, e.g. `Cash receipt`. */
  detail: string;
}

export interface AppState {
  customers: Customer[];
  vehicles: Vehicle[];
  items: CatalogItem[];
  jobs: Job[];
  payments: Payment[];
  creditMoves: CreditMove[];
  /** Shop expenses, newest first. Older backups have none. */
  expenses?: Expense[];
  dayCloses: DayClose[];
  appointments: Appointment[];
  /** Reminders to follow up, newest first. Older backups have none. */
  reminders?: Reminder[];
  settings: ShopSettings;
  nextJobNumber: number;
  taxRate: number;
  /** Money changes, newest first. Older backups have no log. */
  moneyLog?: MoneyLogEntry[];
}
