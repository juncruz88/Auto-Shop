import type { MonthlyShopCost } from '../types';

/** Running-cost fields, in the order the form and table use them. */
export const SHOP_COST_FIELDS = [
  { key: 'rent', label: 'Rent' },
  { key: 'wages', label: 'Wages' },
  { key: 'utilities', label: 'Utilities' },
  { key: 'supplies', label: 'Supplies' },
] as const;

export type ShopCostField = (typeof SHOP_COST_FIELDS)[number]['key'];

/** Month key, `YYYY-MM`, with a real month number. */
export const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

const MAX_COST = 10_000_000;

/** A cost amount: finite, zero or more, rounded to two decimals. Bad input becomes 0. */
export function costAmount(value: unknown): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(Math.min(MAX_COST, parsed) * 100) / 100;
}

/** Sum of the four running costs for one month. */
export function shopCostTotal(cost: Pick<MonthlyShopCost, ShopCostField>): number {
  return (
    Math.round(
      SHOP_COST_FIELDS.reduce((sum, field) => sum + costAmount(cost[field.key]), 0) * 100,
    ) / 100
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads saved shop costs, keeping one record per month and skipping broken rows. */
export function shopCostsFrom(input: unknown): { items: MonthlyShopCost[]; skipped: number } {
  if (!Array.isArray(input)) return { items: [], skipped: 0 };
  const seen = new Set<string>();
  const items: MonthlyShopCost[] = [];
  let skipped = 0;
  for (const entry of input) {
    const month =
      isObject(entry) && typeof entry.month === 'string' && MONTH_KEY.test(entry.month)
        ? entry.month
        : '';
    if (!isObject(entry) || !month || seen.has(month)) {
      skipped += 1;
      continue;
    }
    seen.add(month);
    items.push({
      month,
      rent: costAmount(entry.rent),
      wages: costAmount(entry.wages),
      utilities: costAmount(entry.utilities),
      supplies: costAmount(entry.supplies),
    });
  }
  return { items, skipped };
}
