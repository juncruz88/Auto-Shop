import { useState } from 'react';
import type { MonthlyShopCost } from '../types';
import { useShop } from '../store';
import { today } from '../lib/format';
import { monthLabel } from '../lib/profit';
import { MONTH_KEY, SHOP_COST_FIELDS, costAmount, type ShopCostField } from '../lib/shopCosts';
import { Button, Field } from './ui';

type Draft = Record<ShopCostField, string>;

function draftFrom(cost: MonthlyShopCost | undefined): Draft {
  return {
    rent: cost ? String(cost.rent) : '',
    wages: cost ? String(cost.wages) : '',
    utilities: cost ? String(cost.utilities) : '',
    supplies: cost ? String(cost.supplies) : '',
  };
}

/** Enter rent, wages, utilities and supplies for a month. */
export default function ShopCostForm() {
  const { state, dispatch } = useShop();
  const currentMonth = today().slice(0, 7);
  const findCost = (month: string) =>
    (state.shopCosts ?? []).find((entry) => entry.month === month);
  const [month, setMonth] = useState(currentMonth);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(findCost(currentMonth)));
  const [edited, setEdited] = useState(false);
  const monthValid = MONTH_KEY.test(month);
  const saved = monthValid ? findCost(month) : undefined;

  function changeMonth(next: string) {
    setMonth(next);
    setDraft(draftFrom(findCost(next)));
    setEdited(false);
  }

  function save() {
    if (!monthValid) return;
    const cost: MonthlyShopCost = {
      month,
      rent: costAmount(draft.rent),
      wages: costAmount(draft.wages),
      utilities: costAmount(draft.utilities),
      supplies: costAmount(draft.supplies),
    };
    dispatch({ type: 'shopCosts/save', cost });
    setDraft(draftFrom(cost));
    setEdited(false);
  }

  return (
    <div className="shop-costs">
      <div className="section-head">
        <h3>Shop costs</h3>
        <span className="muted" role="status">
          {!monthValid
            ? 'Choose a month'
            : edited
              ? 'Unsaved changes'
              : saved
                ? `Saved for ${monthLabel(month)}`
                : `Not entered for ${monthLabel(month)}`}
        </span>
      </div>
      <div className="shop-cost-grid">
        <Field label="Month">
          <input
            type="month"
            aria-label="Shop cost month"
            value={month}
            onChange={(event) => changeMonth(event.target.value)}
          />
        </Field>
        {SHOP_COST_FIELDS.map((field) => (
          <Field key={field.key} label={field.label}>
            <input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="0"
              aria-label={`${field.label} for ${monthLabel(month)}`}
              value={draft[field.key]}
              onChange={(event) => {
                setDraft({ ...draft, [field.key]: event.target.value });
                setEdited(true);
              }}
            />
          </Field>
        ))}
      </div>
      <div className="shop-cost-foot">
        <p className="profit-foot">
          Leave a field blank if it is zero. Shop costs are taken off profit to give net profit.
        </p>
        <Button onClick={save} disabled={!monthValid}>
          Save shop costs
        </Button>
      </div>
    </div>
  );
}
