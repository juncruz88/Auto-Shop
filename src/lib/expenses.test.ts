import { describe, expect, it } from 'vitest';
import type { Expense } from '../types';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABEL,
  expensesInPeriod,
  expensesNewestFirst,
  isExpenseCategory,
  profitAfterExpenses,
} from './expenses';

const expense = (
  id: string,
  date: string,
  amount: number,
  createdAt = `${date}T09:00:00.000Z`,
): Expense => ({
  id,
  date,
  category: 'other',
  description: 'Test expense',
  amount,
  createdAt,
});

describe('shop expenses', () => {
  it('names each category', () => {
    expect(EXPENSE_CATEGORIES.map((id) => EXPENSE_CATEGORY_LABEL[id])).toEqual([
      'Rent',
      'Utilities',
      'Wages',
      'Shop supplies',
      'Other',
    ]);
    expect(isExpenseCategory('rent')).toBe(true);
    expect(isExpenseCategory('tax')).toBe(false);
  });

  it('adds up expenses inside the range, both ends included', () => {
    const list = [
      expense('a', '2026-12-07', 100),
      expense('b', '2026-12-08', 50),
      expense('c', '2026-12-14', 25.5),
      expense('d', '2026-12-15', 200),
    ];

    expect(expensesInPeriod(list, '2026-12-08', '2026-12-14')).toEqual({
      count: 2,
      total: 75.5,
    });
    expect(expensesInPeriod(list)).toEqual({ count: 4, total: 375.5 });
    expect(expensesInPeriod([], '2026-12-08', '2026-12-14')).toEqual({ count: 0, total: 0 });
  });

  it('takes expenses off the profit, and goes negative when expenses are higher', () => {
    expect(profitAfterExpenses(1000, 250.5)).toBe(749.5);
    expect(profitAfterExpenses(100, 150)).toBe(-50);
  });

  it('sorts expenses newest first', () => {
    const list = [
      expense('a', '2026-12-01', 10),
      expense('b', '2026-12-03', 10),
      expense('c', '2026-12-03', 10, '2026-12-03T12:00:00.000Z'),
    ];

    expect(expensesNewestFirst(list).map((entry) => entry.id)).toEqual(['c', 'b', 'a']);
  });
});
