import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react';
import type {
  AppState,
  Appointment,
  ApptStatus,
  CatalogItem,
  CreditMove,
  Customer,
  DayClose,
  Expense,
  FollowUpOutcome,
  ID,
  Job,
  JobPhoto,
  JobStatus,
  MoneyLogEntry,
  Payment,
  Reminder,
  ShopSettings,
  Vehicle,
} from './types';
import { seedState } from './seed';
import { formatMoney, today, uid } from './lib/format';
import {
  PAYMENT_METHOD_LABEL,
  editCreditHandback,
  jobHeldMoney,
  migratedMoneyNotice,
  pastMoneyDays,
  paymentDeleteShortfall,
  restoredDayDetail,
} from './lib/payments';
import {
  creditMoveBlock,
  dayCloseOn,
  isDayClosed,
  jobClosedDay,
  jobIncomingCredit,
} from './lib/cashUp';
import {
  AUTO_BACKUP_INTERVAL_MS,
  ensureLocalBackup,
  recoverLatestLocalBackup,
  saveLocalBackup,
} from './lib/localBackups';
import { loadStoredState, type LoadedShopState } from './lib/startup';
import { saveStoredState, type StorageIssue } from './lib/storage';
import { photoLimitReason, photoTotalChars } from './lib/photos';
import { mergeBackup } from './lib/merge';
import { addQuickSale, type QuickSaleInput } from './lib/quickSale';
import { isExpenseCategory } from './lib/expenses';

const STORAGE_KEY = 'ridgeline-autoshop-v1';

export type Action =
  | { type: 'customer/save'; customer: Customer; vehicles: Vehicle[] }
  | { type: 'customer/delete'; id: ID }
  | { type: 'job/save'; job: Job }
  | { type: 'quickSale/save'; sale: QuickSaleInput }
  | { type: 'job/delete'; id: ID }
  | { type: 'job/setStatus'; id: ID; status: JobStatus }
  | { type: 'job/comeback'; id: ID; note: string | null }
  | { type: 'job/followUp'; id: ID; outcome: FollowUpOutcome; date: string }
  | { type: 'job/photoAdd'; id: ID; photo: JobPhoto }
  | { type: 'job/photoRemove'; id: ID; photoId: ID }
  | { type: 'payment/add'; payment: Payment }
  | { type: 'payment/delete'; id: ID }
  | { type: 'credit/move'; move: CreditMove }
  | { type: 'credit/delete'; id: ID }
  | { type: 'expense/add'; expense: Expense }
  | { type: 'expense/delete'; id: ID }
  | { type: 'day/close'; close: DayClose }
  | { type: 'day/reopen'; date: string; reason?: string }
  | { type: 'item/save'; item: CatalogItem }
  | { type: 'item/delete'; id: ID }
  | { type: 'item/adjustStock'; id: ID; delta: number }
  | { type: 'item/receiveStock'; id: ID; qty: number; unitCost?: number; supplier?: string }
  | { type: 'appt/save'; appointment: Appointment }
  | { type: 'appt/delete'; id: ID }
  | { type: 'appt/setStatus'; id: ID; status: ApptStatus }
  | { type: 'reminder/add'; reminder: Reminder }
  | { type: 'reminder/remove'; id: ID }
  | { type: 'settings/save'; settings: ShopSettings; taxRate: number }
  | { type: 'data/import'; state: AppState }
  | { type: 'data/merge'; incoming: AppState }
  | { type: 'reset' };

/** A tax rate as the shop stores it: a fraction from 0 to 50%, 4 decimal places. */
function clampTaxRate(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.min(0.5, Math.max(0, value)) * 10000) / 10000
    : fallback;
}

function partsByItem(job?: Job): Map<ID, number> {
  const map = new Map<ID, number>();
  job?.items.forEach((line) => {
    if (line.kind === 'part' && line.itemId) {
      map.set(line.itemId, (map.get(line.itemId) ?? 0) + line.qty);
    }
  });
  return map;
}

/**
 * Stamps the day a work order was completed, and drops the stamp when it is not
 * completed. A stamp already on the work order is kept, so the profit report
 * always counts the work on the day it was finished.
 */
function withCompletion(job: Job, previous?: Job): Job {
  // Photos and a comeback change only by their own actions, so saving the form
  // cannot erase them or add photos to a new work order.
  const next: Job = { ...job };
  delete next.photos;
  const photos = previous?.photos;
  if (photos?.length) next.photos = photos;
  if (next.status !== 'completed') {
    delete next.completedAt;
    delete next.comeback;
    return next;
  }
  const comeback = previous?.comeback;
  return {
    ...next,
    completedAt: next.completedAt ?? previous?.completedAt ?? new Date().toISOString(),
    ...(comeback ? { comeback } : {}),
  };
}

const MONEY_LOG_LIMIT = 400;

/** Adds one line to the money log, newest first, and caps the list. */
function withLog(state: AppState, entry: Omit<MoneyLogEntry, 'id' | 'at'>): MoneyLogEntry[] {
  const line: MoneyLogEntry = { id: uid(), at: new Date().toISOString(), ...entry };
  return [line, ...(state.moneyLog ?? [])].slice(0, MONEY_LOG_LIMIT);
}

/**
 * A restore replaces every record, so a past day whose money changes would
 * leave no trace. Each such day gets one line at the front of the log, and it
 * says the total the day had before the restore and the total it has after.
 * The log that came with the backup follows those lines. At most the 8 newest
 * such days are written, so a very different backup cannot bury the older
 * history.
 */
function logReplacement(before: AppState, incoming: AppState): AppState {
  const was = new Map(
    pastMoneyDays(before.payments, before.creditMoves).map((day) => [day.date, day]),
  );
  const now = new Map(
    pastMoneyDays(incoming.payments, incoming.creditMoves).map((day) => [day.date, day]),
  );
  const changed = [...new Set([...was.keys(), ...now.keys()])]
    .filter((date) => {
      const old = was.get(date);
      const next = now.get(date);
      return (
        (old?.taken ?? 0) !== (next?.taken ?? 0) ||
        (old?.refunded ?? 0) !== (next?.refunded ?? 0)
      );
    })
    .sort()
    .slice(-8);

  // The restored data brings its own currency, and both totals read in it.
  const money = (value: number) => formatMoney(value, incoming.settings.currency);

  let next = incoming;
  // Added oldest first, so the newest changed day sits at the front.
  changed.forEach((date) => {
    next = {
      ...next,
      moneyLog: withLog(next, {
        kind: 'data-restored',
        date,
        amount: 0,
        detail: restoredDayDetail(was.get(date), now.get(date), money),
      }),
    };
  });
  return next;
}

/** Keeps inventory in sync with the parts used on a work order. */
function applyStock(items: CatalogItem[], before?: Job, after?: Job): CatalogItem[] {
  const previous = partsByItem(before);
  const next = partsByItem(after);
  const ids = new Set([...previous.keys(), ...next.keys()]);
  let result = items;
  ids.forEach((id) => {
    const used = (next.get(id) ?? 0) - (previous.get(id) ?? 0);
    if (used !== 0) {
      result = result.map((item) =>
        item.id === id ? { ...item, stock: Math.max(0, (item.stock ?? 0) - used) } : item,
      );
    }
  });
  return result;
}

export function reducer(state: AppState, action: Action): AppState {
  // A closed day's money is frozen until the day is reopened in Cash-up.
  const closedDay = (date: string) => isDayClosed(state.dayCloses, date);

  switch (action.type) {
    case 'customer/save': {
      const exists = state.customers.some((c) => c.id === action.customer.id);
      const customers = exists
        ? state.customers.map((c) => (c.id === action.customer.id ? action.customer : c))
        : [...state.customers, action.customer];

      const keep = new Set(action.vehicles.map((v) => v.id));
      const inUse = new Set(state.jobs.map((j) => j.vehicleId));
      const existingIds = new Set(state.vehicles.map((v) => v.id));

      let vehicles = state.vehicles.map((vehicle) =>
        vehicle.customerId === action.customer.id && keep.has(vehicle.id)
          ? action.vehicles.find((v) => v.id === vehicle.id) ?? vehicle
          : vehicle,
      );
      vehicles = [
        ...vehicles,
        ...action.vehicles.filter((v) => !existingIds.has(v.id)),
      ];
      vehicles = vehicles.filter(
        (v) => v.customerId !== action.customer.id || keep.has(v.id) || inUse.has(v.id),
      );

      const liveVehicleIds = new Set(vehicles.map((v) => v.id));
      return {
        ...state,
        customers,
        vehicles,
        appointments: state.appointments.filter((a) => liveVehicleIds.has(a.vehicleId)),
        reminders: (state.reminders ?? []).filter(
          (reminder) => !reminder.vehicleId || liveVehicleIds.has(reminder.vehicleId),
        ),
      };
    }

    case 'customer/delete': {
      if (state.jobs.some((j) => j.customerId === action.id)) return state;
      return {
        ...state,
        customers: state.customers.filter((c) => c.id !== action.id),
        vehicles: state.vehicles.filter((v) => v.customerId !== action.id),
        appointments: state.appointments.filter((a) => a.customerId !== action.id),
        reminders: (state.reminders ?? []).filter((r) => r.customerId !== action.id),
      };
    }

    case 'job/save': {
      const previous = state.jobs.find((j) => j.id === action.job.id);
      // Freeze the tax rate on the work order so a later shop rate change cannot
      // re-tax a job that is already quoted, invoiced or paid. A rate passed back
      // with the job is the shop deliberately re-quoting it, so that one wins.
      const saved: Job = withCompletion(
        {
          ...action.job,
          taxRate: clampTaxRate(action.job.taxRate ?? previous?.taxRate, state.taxRate),
        },
        previous,
      );
      // An edit must not hand back money this job already sent to another job or
      // refunded: those receipts were taken against the old total, so a cheaper
      // line drops the total the same way a lower rate does.
      if (
        previous &&
        editCreditHandback(
          previous,
          saved,
          state.payments,
          state.taxRate,
          state.creditMoves,
        ) > 0
      ) {
        return state;
      }
      const jobs = previous
        ? state.jobs.map((j) => (j.id === saved.id ? saved : j))
        : [saved, ...state.jobs];
      return {
        ...state,
        jobs,
        items: applyStock(state.items, previous, saved),
        nextJobNumber: previous
          ? state.nextJobNumber
          : Math.max(state.nextJobNumber, saved.number + 1),
      };
    }

    case 'quickSale/save': {
      const result = addQuickSale(state, action.sale);
      if (!result) return state;
      return {
        ...result.state,
        moneyLog: withLog(state, {
          kind: 'receipt',
          date: result.payment.date,
          amount: result.payment.amount,
          jobId: result.job.id,
          jobNumber: result.job.number,
          detail: `${PAYMENT_METHOD_LABEL[result.payment.method]} receipt`,
        }),
      };
    }

    case 'job/delete': {
      const job = state.jobs.find((j) => j.id === action.id);
      if (!job) return state;
      // The delete also removes receipts, so a closed day cannot lose money to it.
      if (jobClosedDay(job.id, state.payments, state.creditMoves, state.dayCloses)) return state;
      // Credit moved onto this job belongs to another job. Erasing it would
      // change that job's balance, so the move must be undone first.
      if (jobIncomingCredit(job.id, state.creditMoves, state.jobs)) return state;
      const held = jobHeldMoney(job.id, state.payments, state.creditMoves);
      return {
        ...state,
        jobs: state.jobs.filter((j) => j.id !== action.id),
        payments: state.payments.filter((payment) => payment.jobId !== action.id),
        creditMoves: state.creditMoves.filter(
          (move) => move.fromJobId !== action.id && move.toJobId !== action.id,
        ),
        items: applyStock(state.items, job, undefined),
        moneyLog: withLog(state, {
          kind: 'job-deleted',
          date: new Date().toISOString().slice(0, 10),
          amount: held.receipts + held.refunds + held.transfers,
          jobNumber: job.number,
          detail: `Work order #${job.number} deleted`,
        }),
      };
    }

    case 'job/setStatus':
      return {
        ...state,
        jobs: state.jobs.map((j) =>
          j.id === action.id ? withCompletion({ ...j, status: action.status }, j) : j,
        ),
      };

    case 'job/comeback': {
      const job = state.jobs.find((entry) => entry.id === action.id);
      if (!job) return state;
      const note = action.note?.trim().slice(0, 200) ?? '';
      if (!note) {
        if (job.comeback === undefined) return state;
        const cleared = { ...job };
        delete cleared.comeback;
        return {
          ...state,
          jobs: state.jobs.map((entry) => (entry.id === job.id ? cleared : entry)),
        };
      }
      if (job.status !== 'completed') return state;
      const comeback = { note, loggedAt: job.comeback?.loggedAt ?? new Date().toISOString() };
      return {
        ...state,
        jobs: state.jobs.map((entry) => (entry.id === job.id ? { ...entry, comeback } : entry)),
      };
    }

    case 'job/followUp': {
      const job = state.jobs.find((entry) => entry.id === action.id);
      if (!job || job.status !== 'estimate') return state;
      if (
        action.outcome !== 'yes' &&
        action.outcome !== 'no' &&
        action.outcome !== 'no-answer'
      ) {
        return state;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(action.date)) return state;
      if (job.followUp?.outcome === action.outcome && job.followUp.date === action.date) {
        return state;
      }
      return {
        ...state,
        jobs: state.jobs.map((entry) =>
          entry.id === job.id
            ? { ...entry, followUp: { outcome: action.outcome, date: action.date } }
            : entry,
        ),
      };
    }

    case 'job/photoAdd': {
      const job = state.jobs.find((entry) => entry.id === action.id);
      if (!job) return state;
      const photos = job.photos ?? [];
      const reason = photoLimitReason(photos.length, photoTotalChars(state.jobs), action.photo.dataUrl);
      if (reason) return state;
      const id = action.photo.id.trim().slice(0, 64);
      if (!id || photos.some((photo) => photo.id === id)) return state;
      const addedAt = new Date(action.photo.addedAt);
      if (Number.isNaN(addedAt.getTime())) return state;
      const photo: JobPhoto = { id, dataUrl: action.photo.dataUrl, addedAt: addedAt.toISOString() };
      return {
        ...state,
        jobs: state.jobs.map((entry) =>
          entry.id === job.id ? { ...entry, photos: [...photos, photo] } : entry,
        ),
      };
    }

    case 'job/photoRemove': {
      const job = state.jobs.find((entry) => entry.id === action.id);
      if (!job?.photos?.some((photo) => photo.id === action.photoId)) return state;
      const photos = job.photos.filter((photo) => photo.id !== action.photoId);
      const rest = { ...job };
      delete rest.photos;
      if (photos.length) rest.photos = photos;
      return {
        ...state,
        jobs: state.jobs.map((entry) => (entry.id === job.id ? rest : entry)),
      };
    }

    case 'payment/add': {
      if (!state.jobs.some((job) => job.id === action.payment.jobId)) return state;
      if (closedDay(action.payment.date)) return state;
      const payment = action.payment;
      const job = state.jobs.find((entry) => entry.id === payment.jobId);
      return {
        ...state,
        payments: [payment, ...state.payments],
        moneyLog: withLog(state, {
          kind: 'receipt',
          date: payment.date,
          amount: payment.amount,
          jobId: payment.jobId,
          jobNumber: job?.number,
          detail: `${PAYMENT_METHOD_LABEL[payment.method]} receipt`,
        }),
      };
    }

    case 'payment/delete': {
      const payment = state.payments.find((entry) => entry.id === action.id);
      if (!payment) return state;
      if (closedDay(payment.date)) return state;
      const job = state.jobs.find((entry) => entry.id === payment.jobId);
      // A receipt that already paid for credit moved elsewhere has to stay, or
      // the job would end up owing more than its total.
      if (
        job &&
        paymentDeleteShortfall(job, state.payments, payment, state.taxRate, state.creditMoves) > 0
      ) {
        return state;
      }
      const deletedJob = state.jobs.find((entry) => entry.id === payment.jobId);
      return {
        ...state,
        payments: state.payments.filter((entry) => entry.id !== action.id),
        moneyLog: withLog(state, {
          kind: 'receipt-deleted',
          date: payment.date,
          amount: payment.amount,
          jobId: payment.jobId,
          jobNumber: deletedJob?.number,
          detail: `${PAYMENT_METHOD_LABEL[payment.method]} receipt deleted`,
        }),
      };
    }

    case 'credit/move': {
      // One shared rule, so the credit modal shows the same reason this guard
      // would refuse the move for.
      const block = creditMoveBlock({
        move: action.move,
        jobs: state.jobs,
        payments: state.payments,
        taxRate: state.taxRate,
        creditMoves: state.creditMoves,
        closes: state.dayCloses,
      });
      if (block) return state;
      const amount = Math.round(action.move.amount * 100) / 100;
      const move = { ...action.move, amount };
      const fromJob = state.jobs.find((job) => job.id === move.fromJobId);
      const toJob = state.jobs.find((job) => job.id === move.toJobId);
      return {
        ...state,
        creditMoves: [move, ...state.creditMoves],
        moneyLog: withLog(state, {
          kind: move.kind,
          date: move.date,
          amount: move.amount,
          jobId: move.fromJobId,
          jobNumber: fromJob?.number,
          detail:
            move.kind === 'refund'
              ? `Refund by ${PAYMENT_METHOD_LABEL[move.method ?? 'cash']}`
              : `Credit moved to #${toJob?.number ?? '?'}`,
        }),
      };
    }

    case 'credit/delete': {
      const move = state.creditMoves.find((entry) => entry.id === action.id);
      if (!move || closedDay(move.date)) return state;
      const fromJob = state.jobs.find((job) => job.id === move.fromJobId);
      return {
        ...state,
        creditMoves: state.creditMoves.filter((entry) => entry.id !== action.id),
        moneyLog: withLog(state, {
          kind: 'move-undone',
          date: move.date,
          amount: move.amount,
          jobId: move.fromJobId,
          jobNumber: fromJob?.number,
          detail: `${move.kind === 'refund' ? 'Refund' : 'Credit move'} undone`,
        }),
      };
    }

    case 'expense/add': {
      const expense = action.expense;
      const amount = Math.round(expense.amount * 100) / 100;
      const description = expense.description.trim().slice(0, 80);
      if (
        !expense.id ||
        !/^\d{4}-\d{2}-\d{2}$/.test(expense.date) ||
        !isExpenseCategory(expense.category) ||
        !description ||
        !Number.isFinite(amount) ||
        amount <= 0
      ) {
        return state;
      }
      const clean: Expense = {
        id: expense.id,
        date: expense.date,
        category: expense.category,
        description,
        amount,
        createdAt: expense.createdAt,
      };
      return { ...state, expenses: [clean, ...(state.expenses ?? [])] };
    }

    case 'expense/delete': {
      const expenses = state.expenses ?? [];
      if (!expenses.some((expense) => expense.id === action.id)) return state;
      return { ...state, expenses: expenses.filter((expense) => expense.id !== action.id) };
    }

    case 'day/close': {
      const { close } = action;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(close.date)) return state;
      if (dayCloseOn(state.dayCloses, close.date)) return state;
      return {
        ...state,
        dayCloses: [close, ...state.dayCloses],
        moneyLog: withLog(state, {
          kind: 'day-closed',
          date: close.date,
          amount: close.countedCash,
          detail: 'Day closed',
        }),
      };
    }

    case 'day/reopen': {
      const open = dayCloseOn(state.dayCloses, action.date);
      if (!open) return state;
      const reopenedAt = new Date().toISOString();
      const reason = action.reason?.trim().slice(0, 200);
      // The count and variance stay on record; only its lock is released.
      return {
        ...state,
        dayCloses: state.dayCloses.map((close) =>
          close.id === open.id
            ? { ...close, reopenedAt, ...(reason ? { reopenReason: reason } : {}) }
            : close,
        ),
        moneyLog: withLog(state, {
          kind: 'day-reopened',
          date: action.date,
          amount: 0,
          detail: reason ? `Day reopened: ${reason}` : 'Day reopened',
        }),
      };
    }

    case 'item/save': {
      const exists = state.items.some((i) => i.id === action.item.id);
      return {
        ...state,
        items: exists
          ? state.items.map((i) => (i.id === action.item.id ? action.item : i))
          : [...state.items, action.item],
      };
    }

    case 'item/delete':
      return { ...state, items: state.items.filter((i) => i.id !== action.id) };

    case 'item/adjustStock':
      return {
        ...state,
        items: state.items.map((i) =>
          i.id === action.id
            ? { ...i, stock: Math.max(0, (i.stock ?? 0) + action.delta) }
            : i,
        ),
      };

    case 'item/receiveStock': {
      if (!Number.isInteger(action.qty) || action.qty <= 0) return state;
      if (
        action.unitCost !== undefined &&
        (!Number.isFinite(action.unitCost) || action.unitCost < 0)
      ) {
        return state;
      }
      const item = state.items.find((i) => i.id === action.id);
      if (!item || item.kind !== 'part') return state;
      const cost =
        action.unitCost === undefined ? item.cost : Math.round(action.unitCost * 100) / 100;
      const next: CatalogItem = {
        ...item,
        stock: (item.stock ?? 0) + action.qty,
        ...(cost === undefined ? {} : { cost }),
      };
      if (action.supplier !== undefined) {
        const supplier = action.supplier.trim().slice(0, 80);
        if (supplier) next.supplier = supplier;
        else delete next.supplier;
      }
      return {
        ...state,
        items: state.items.map((i) => (i.id === item.id ? next : i)),
      };
    }

    case 'appt/save': {
      const exists = state.appointments.some((a) => a.id === action.appointment.id);
      return {
        ...state,
        appointments: exists
          ? state.appointments.map((a) =>
              a.id === action.appointment.id ? action.appointment : a,
            )
          : [...state.appointments, action.appointment],
      };
    }

    case 'appt/delete':
      return {
        ...state,
        appointments: state.appointments.filter((a) => a.id !== action.id),
      };

    case 'appt/setStatus':
      return {
        ...state,
        appointments: state.appointments.map((a) =>
          a.id === action.id ? { ...a, status: action.status } : a,
        ),
      };

    case 'reminder/add': {
      const reminder = action.reminder;
      const note = reminder.note.trim().slice(0, 200);
      const reminders = state.reminders ?? [];
      if (!reminder.id || !note || !/^\d{4}-\d{2}-\d{2}$/.test(reminder.dueDate)) return state;
      if (reminders.some((entry) => entry.id === reminder.id)) return state;
      if (!state.customers.some((customer) => customer.id === reminder.customerId)) return state;
      const vehicle = reminder.vehicleId
        ? state.vehicles.find(
            (entry) => entry.id === reminder.vehicleId && entry.customerId === reminder.customerId,
          )
        : undefined;
      if (reminder.vehicleId && !vehicle) return state;
      const clean: Reminder = {
        id: reminder.id,
        customerId: reminder.customerId,
        ...(vehicle ? { vehicleId: vehicle.id } : {}),
        dueDate: reminder.dueDate,
        note,
        createdAt: reminder.createdAt,
      };
      return { ...state, reminders: [clean, ...reminders] };
    }

    case 'reminder/remove': {
      const reminders = state.reminders ?? [];
      if (!reminders.some((reminder) => reminder.id === action.id)) return state;
      return {
        ...state,
        reminders: reminders.filter((reminder) => reminder.id !== action.id),
      };
    }

    case 'settings/save': {
      const taxRate = clampTaxRate(action.taxRate, state.taxRate);
      return { ...state, settings: action.settings, taxRate };
    }

    case 'data/import':
      return logReplacement(state, action.state);

    case 'data/merge':
      return mergeBackup(state, action.incoming).state;

    case 'reset': {
      // The shop's own details and tax rate survive a demo reset.
      const next = { ...seedState(), settings: state.settings, taxRate: state.taxRate };
      return {
        ...next,
        moneyLog: withLog(next, {
          kind: 'data-reset',
          date: today(),
          amount: 0,
          detail: 'Demo data reset; the money records were removed',
        }),
      };
    }

    default:
      return state;
  }
}

function initialState(): LoadedShopState {
  try {
    return loadStoredState(localStorage.getItem(STORAGE_KEY));
  } catch {
    return loadStoredState(null);
  }
}

export interface StartupNotice {
  tone: 'success' | 'warning';
  message: string;
}

interface ShopContextValue {
  state: AppState;
  dispatch: Dispatch<Action>;
  money: (value: number) => string;
  startupNotice: StartupNotice | null;
  dismissStartupNotice: () => void;
  storageIssue: StorageIssue | null;
}

const ShopContext = createContext<ShopContextValue | null>(null);

export function ShopProvider({ children }: { children: ReactNode }) {
  const initial = useRef<LoadedShopState | null>(null);
  if (!initial.current) initial.current = initialState();
  const initialLoad = initial.current!;
  const [state, dispatch] = useReducer(reducer, initialLoad.state);
  const [booting, setBooting] = useState(initialLoad.corrupt);
  const [startupNotice, setStartupNotice] = useState<StartupNotice | null>(() => {
    const message = migratedMoneyNotice(initialLoad.migratedMoneyDays);
    return message ? { tone: 'warning', message } : null;
  });
  const [storageIssue, setStorageIssue] = useState<StorageIssue | null>(null);
  const firstRender = useRef(true);
  const lastAutoBackup = useRef(0);

  useEffect(() => {
    if (!initialLoad.corrupt) return;
    let cancelled = false;

    void recoverLatestLocalBackup(initialLoad.state.settings)
      .then((recovered) => {
        if (cancelled) return;
        if (recovered) {
          dispatch({ type: 'data/import', state: recovered.state });
          setStartupNotice({
            tone: 'success',
            message:
              'Saved shop data was unreadable. Recovered the latest local snapshot. Review the data and save a new snapshot.',
          });
        } else {
          setStartupNotice({
            tone: 'warning',
            message:
              'Saved shop data was unreadable, and no valid local snapshot was found. The app started with demo data. Restore a backup before making changes.',
          });
        }
        setBooting(false);
      })
      .catch(() => {
        if (cancelled) return;
        setStartupNotice({
          tone: 'warning',
          message:
            'Saved shop data was unreadable, and local snapshots could not be checked. The app started with demo data. Restore a backup before making changes.',
        });
        setBooting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialLoad]);

  useEffect(() => {
    if (booting) return;

    setStorageIssue(saveStoredState(STORAGE_KEY, JSON.stringify(state)));

    if (firstRender.current) {
      firstRender.current = false;
      lastAutoBackup.current = Date.now();
      void ensureLocalBackup(state).catch(() => {
        // Local snapshots are best-effort; the main state is still saved above.
      });
      return;
    }

    const now = Date.now();
    if (now - lastAutoBackup.current < AUTO_BACKUP_INTERVAL_MS) return;
    lastAutoBackup.current = now;
    void saveLocalBackup(state).catch(() => {
      // Keep the app usable if IndexedDB is unavailable or full.
    });
  }, [state, booting]);

  const money = useCallback(
    (value: number) => formatMoney(value, state.settings.currency),
    [state.settings.currency],
  );
  const dismissStartupNotice = useCallback(() => setStartupNotice(null), []);
  const value = useMemo(
    () => ({ state, dispatch, money, startupNotice, dismissStartupNotice, storageIssue }),
    [state, money, startupNotice, dismissStartupNotice, storageIssue],
  );

  if (booting) {
    return (
      <div className="page">
        <p className="page-status" role="status">
          Saved shop data is unreadable. Checking local snapshots…
        </p>
      </div>
    );
  }

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop(): ShopContextValue {
  const context = useContext(ShopContext);
  if (!context) throw new Error('useShop must be used inside ShopProvider');
  return context;
}
