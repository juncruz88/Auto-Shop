import type { Expense, ExpenseCategory } from '../types';

const round2 = (value: number) => Math.round(value * 100) / 100;

export const EXPENSE_CATEGORIES: { id: ExpenseCategory; label: string }[] = [
  { id: 'rent', label: 'Rent' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'wages', label: 'Wages' },
  { id: 'supplies', label: 'Shop supplies' },
  { id: 'other', label: 'Other' },
];

export const EXPENSE_CATEGORY_LABEL = Object.fromEntries(
  EXPENSE_CATEGORIES.map((category) => [category.id, category.label]),
) as Record<ExpenseCategory, string>;

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return typeof value === 'string' && EXPENSE_CATEGORIES.some((category) => category.id === value);
}

export interface ExpenseTotal {
  count: number;
  total: number;
}

/** Shop expenses dated between two days, both ends included. Leave the range out for all of them. */
export function expensesInPeriod(expenses: Expense[], from?: string, to?: string): ExpenseTotal {
  let count = 0;
  let total = 0;
  expenses.forEach((expense) => {
    if (from && to && (expense.date < from || expense.date > to)) return;
    count += 1;
    total += expense.amount;
  });
  return { count, total: round2(total) };
}

/** Profit after shop expenses. Negative when the expenses are more than the profit. */
export function profitAfterExpenses(profit: number, expenses: number): number {
  return round2(profit - expenses);
}

/** Expenses newest first, by the day the shop paid. */
export function expensesNewestFirst(expenses: Expense[]): Expense[] {
  return [...expenses].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
}
