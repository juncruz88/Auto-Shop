export type ID = string;

export type JobStatus = 'estimate' | 'approved' | 'in-progress' | 'ready' | 'completed';
export type ApptStatus = 'scheduled' | 'done' | 'no-show';
export type PaymentMethod = 'cash' | 'gcash' | 'maya' | 'bank';
export type TabId =
  | 'dashboard'
  | 'jobs'
  | 'payments'
  | 'cashup'
  | 'taxes'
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
  /** What the shop pays for one part. Parts without a cost show profit as incomplete. */
  cost?: number;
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
  /** Part cost frozen on the line, so a later catalog cost change stays off old jobs. */
  unitCost?: number;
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

/** How the shop is registered with the BIR. */
export type TaxRegime = 'non-vat-graduated' | 'non-vat-8' | 'vat';

/** BIR registration details printed at the top of each filing sheet. */
export interface TaxProfile {
  /** Name on the BIR Certificate of Registration. Blank uses the shop name. */
  registeredName: string;
  /** Taxpayer identification number, e.g. `123-456-789-00000`. */
  tin: string;
  /** Revenue District Office code, e.g. `049`. */
  rdo: string;
  /** Registered business address. Blank uses the shop address. */
  address: string;
  regime: TaxRegime;
  /** Has employees, so 1601-C and 1604-C are filed. */
  hasEmployees: boolean;
  /** Withholds expanded tax from rent or professional fees. */
  withholdsExpanded: boolean;
  /** Also earns a salary, so the 8% option gets no ₱250,000 deduction. */
  mixedIncome: boolean;
  /** VAT-registered shops: recorded prices include VAT. */
  vatInclusive: boolean;
}

/** A BIR return the shop marked as filed. */
export interface TaxFilingMark {
  id: ID;
  /** Return code, e.g. `2551Q`. */
  form: string;
  /** Tax year the return covers, e.g. 2026. */
  year: number;
  /** Period key: `Q1`–`Q4`, `01`–`12`, or `year`. */
  period: string;
  /** Day it was filed, `YYYY-MM-DD`. */
  filedOn: string;
  /** BIR confirmation, e-bank or payment reference. */
  reference: string;
  /** Amount paid. */
  amount: number;
  note: string;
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

/** Running costs for one month: rent, wages, utilities and supplies. */
export interface MonthlyShopCost {
  /** Month key, `YYYY-MM`. */
  month: string;
  rent: number;
  wages: number;
  utilities: number;
  supplies: number;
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
  dayCloses: DayClose[];
  appointments: Appointment[];
  settings: ShopSettings;
  nextJobNumber: number;
  taxRate: number;
  /** Money changes, newest first. Older backups have no log. */
  moneyLog?: MoneyLogEntry[];
  /** BIR registration details. Older shops and backups have none. */
  taxProfile?: TaxProfile;
  /** BIR returns marked as filed. */
  taxFilings?: TaxFilingMark[];
  /** Running costs per month. Older shops and backups have none. */
  shopCosts?: MonthlyShopCost[];
}
