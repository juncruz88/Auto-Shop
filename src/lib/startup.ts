import { seedState } from '../seed';
import type {
  AppState,
  CreditMove,
  DayClose,
  Expense,
  Payment,
  Reminder,
  ShopSettings,
} from '../types';
import { today } from './format';
import { migrateLegacyPayments } from './payments';

export interface LoadedShopState {
  state: AppState;
  corrupt: boolean;
  /** Past days that older paid flags turned into cash receipts, oldest first. */
  migratedMoneyDays: string[];
}

function isStateObject(value: unknown): value is Partial<AppState> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Partial<AppState>;
  return (
    Array.isArray(candidate.customers) &&
    Array.isArray(candidate.vehicles) &&
    Array.isArray(candidate.items) &&
    Array.isArray(candidate.jobs) &&
    Array.isArray(candidate.appointments)
  );
}

function isSettings(value: unknown): value is ShopSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const settings = value as Partial<ShopSettings>;
  return typeof settings.shopName === 'string' && typeof settings.currency === 'string';
}

/**
 * Reads the primary shop state. Missing data is a new install; saved data that
 * cannot be parsed or has the wrong shape is reported so the caller can recover
 * a snapshot instead of silently presenting the demo shop.
 */
export function loadStoredState(raw: string | null): LoadedShopState {
  const seeded = seedState();
  if (!raw) return { state: seeded, corrupt: false, migratedMoneyDays: [] };

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !isStateObject(parsed) ||
      (parsed.settings !== undefined && !isSettings(parsed.settings))
    ) {
      return { state: seeded, corrupt: true, migratedMoneyDays: [] };
    }
    const state = {
      ...seeded,
      ...parsed,
      settings: parsed.settings ?? seeded.settings,
      taxRate:
        typeof parsed.taxRate === 'number' && Number.isFinite(parsed.taxRate)
          ? parsed.taxRate
          : seeded.taxRate,
      nextJobNumber:
        typeof parsed.nextJobNumber === 'number' && Number.isFinite(parsed.nextJobNumber)
          ? parsed.nextJobNumber
          : seeded.nextJobNumber,
    } as AppState;

    // A work order keeps the tax rate it was written with. Shops saved before
    // per-job rates existed freeze at the rate in force when they load.
    const jobs = state.jobs.map((job) =>
      typeof job?.taxRate === 'number' && Number.isFinite(job.taxRate)
        ? job
        : { ...job, taxRate: state.taxRate },
    );

    // Shops saved before payments existed only had a paid flag per job.
    const payments: Payment[] = Array.isArray(parsed.payments)
      ? parsed.payments
      : migrateLegacyPayments(state.jobs, state.taxRate);
    // Name the past days the upgrade writes receipts on, so the shop can check
    // Cash-up totals it has already counted.
    const migratedMoneyDays = Array.isArray(parsed.payments)
      ? []
      : [...new Set(payments.filter((payment) => payment.date < today()).map((payment) => payment.date))]
          .sort();
    // Saved shops from before credit moves simply have none.
    const creditMoves: CreditMove[] = Array.isArray(parsed.creditMoves)
      ? parsed.creditMoves
      : [];
    // Cash-up closes only exist in shops saved after that feature shipped.
    // Saved shops from before expenses simply have none.
    const expenses: Expense[] = Array.isArray(parsed.expenses)
      ? (parsed.expenses as Expense[])
      : [];
    // Saved shops from before reminders simply have none.
    const reminders: Reminder[] = Array.isArray(parsed.reminders)
      ? (parsed.reminders as Reminder[])
      : [];
    const dayCloses: DayClose[] = Array.isArray(parsed.dayCloses)
      ? (parsed.dayCloses as DayClose[]).filter(
          (close) =>
            typeof close === 'object' &&
            close !== null &&
            typeof close.date === 'string' &&
            typeof close.countedCash === 'number' &&
            typeof close.expectedCash === 'number',
        )
      : [];

    return {
      corrupt: false,
      state: { ...state, jobs, payments, creditMoves, expenses, reminders, dayCloses },
      migratedMoneyDays,
    };
  } catch {
    return { state: seeded, corrupt: true, migratedMoneyDays: [] };
  }
}
