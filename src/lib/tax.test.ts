import { describe, expect, it } from 'vitest';
import type { CreditMove, Job, MonthlyShopCost, Payment, TaxFilingMark, TaxProfile } from '../types';
import { formatMoney } from './format';
import {
  DEFAULT_TAX_PROFILE,
  buildTaxReturns,
  buildTaxSheet,
  daysUntil,
  graduatedIncomeTax,
  percentageTax,
  taxFilingsFrom,
  taxProfileFrom,
  taxProfileOf,
  taxSheetHtml,
  vatOn,
  type TaxShopState,
} from './tax';

const money = (value: number) => formatMoney(value, 'PHP');

const payment = (id: string, amount: number, date: string): Payment => ({
  id,
  jobId: 'job-1',
  amount,
  method: 'cash',
  reference: '',
  date,
  createdAt: `${date}T09:00:00.000Z`,
});

const refund = (id: string, amount: number, date: string): CreditMove => ({
  id,
  fromJobId: 'job-1',
  amount,
  kind: 'refund',
  method: 'cash',
  reference: '',
  date,
  createdAt: `${date}T18:00:00.000Z`,
});

const profile = (extra: Partial<TaxProfile> = {}): TaxProfile => ({
  ...DEFAULT_TAX_PROFILE,
  ...extra,
});

function shop({
  payments = [],
  creditMoves = [],
  taxProfile,
  taxFilings = [],
  jobs = [],
  shopCosts = [],
}: {
  payments?: Payment[];
  creditMoves?: CreditMove[];
  taxProfile?: TaxProfile;
  taxFilings?: TaxFilingMark[];
  jobs?: Job[];
  shopCosts?: MonthlyShopCost[];
} = {}): TaxShopState {
  return {
    payments,
    creditMoves,
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP', address: '12 Rizal St, Cebu' },
    taxProfile,
    taxFilings,
    jobs,
    shopCosts,
  };
}

const job = (
  id: string,
  date: string,
  items: Job['items'],
  status: Job['status'] = 'completed',
): Job => ({
  id,
  number: 1001,
  customerId: 'cust-1',
  vehicleId: 'veh-1',
  status,
  technician: '',
  promisedAt: date,
  mileageIn: 0,
  notes: '',
  createdAt: `${date}T09:00:00.000Z`,
  items,
});

const partLine = (qty: number, unitCost?: number): Job['items'][number] => ({
  id: 'line-1',
  kind: 'part',
  description: 'Brake pads',
  qty,
  unitPrice: 1000,
  ...(unitCost === undefined ? {} : { unitCost }),
});

const find = (entries: ReturnType<typeof buildTaxReturns>, form: string, period: string) =>
  entries.find((entry) => entry.form === form && entry.period === period);

describe('tax deadlines', () => {
  it('moves a due date on a weekend to the next Monday', () => {
    const entries = buildTaxReturns(shop(), 2026, '2026-01-15');

    expect(find(entries, '2551Q', 'Q1')?.due).toBe('2026-04-27');
    expect(find(entries, '2551Q', 'Q2')?.due).toBe('2026-07-27');
    expect(find(entries, '2551Q', 'Q3')?.due).toBe('2026-10-26');
    expect(find(entries, '2551Q', 'Q4')?.due).toBe('2027-01-25');
    expect(find(entries, '1701Q', 'Q1')?.due).toBe('2026-05-15');
    expect(find(entries, '1701Q', 'Q2')?.due).toBe('2026-08-17');
    expect(find(entries, '1701Q', 'Q3')?.due).toBe('2026-11-16');
    expect(find(entries, '1701A', 'year')?.due).toBe('2027-04-15');
    expect(entries).toHaveLength(8);
  });

  it('counts days to the due date', () => {
    expect(daysUntil('2026-04-27', '2026-04-20')).toBe(7);
    expect(daysUntil('2026-04-10', '2026-04-20')).toBe(-10);
    expect(daysUntil('2026-04-20', '2026-04-20')).toBe(0);
  });
});

describe('business tax', () => {
  it('works out the 3% percentage tax from net receipts', () => {
    const entries = buildTaxReturns(
      shop({ payments: [payment('p1', 100_000, '2026-02-10')] }),
      2026,
      '2026-04-20',
    );

    expect(find(entries, '2551Q', 'Q1')?.amount).toBe(3_000);
    expect(find(entries, '2551Q', 'Q1')?.amountHint).toBe('Estimated tax (3%)');
  });

  it('takes refunds off the period receipts', () => {
    const entries = buildTaxReturns(
      shop({
        payments: [payment('p1', 100_000, '2026-02-10')],
        creditMoves: [refund('r1', 10_000, '2026-03-01')],
      }),
      2026,
      '2026-04-20',
    );

    expect(find(entries, '2551Q', 'Q1')?.amount).toBe(2_700);
    expect(find(entries, '1701Q', 'Q1')?.amount).toBe(0);
  });

  it('splits VAT-inclusive and VAT-exclusive receipts', () => {
    expect(vatOn(112_000, true)).toEqual({ vatableSales: 100_000, outputVat: 12_000 });
    expect(vatOn(100_000, false)).toEqual({ vatableSales: 100_000, outputVat: 12_000 });
    expect(percentageTax(100_000)).toBe(3_000);
  });

  it('lists 2550Q for a VAT-registered shop and keeps input VAT blank', () => {
    const state = shop({
      payments: [payment('p1', 112_000, '2026-02-10')],
      taxProfile: profile({ regime: 'vat', tin: '123-456-789-00000', rdo: '049' }),
    });
    const entries = buildTaxReturns(state, 2026, '2026-04-20');

    expect(entries.some((entry) => entry.form === '2551Q')).toBe(false);
    expect(find(entries, '2550Q', 'Q1')).toMatchObject({
      amount: 12_000,
      amountHint: 'Output VAT before input VAT',
    });

    const sheet = buildTaxSheet(state, 2026, '2550Q:2026:Q1', '2026-04-20');
    expect(sheet?.lines.find((line) => line.label === 'VATable sales')?.amount).toBe(100_000);
    expect(sheet?.lines.find((line) => line.label === 'Output VAT')?.amount).toBe(12_000);
    expect(sheet?.lines.find((line) => line.label === 'Less: input VAT')?.amount).toBeNull();
    expect(sheet?.lines.find((line) => line.label === 'VAT payable')?.amount).toBeNull();
  });

  it('adds 12% VAT when recorded prices exclude VAT', () => {
    const state = shop({
      payments: [payment('p1', 100_000, '2026-02-10')],
      taxProfile: profile({ regime: 'vat', vatInclusive: false }),
    });
    const sheet = buildTaxSheet(state, 2026, '2550Q:2026:Q1', '2026-04-20');

    expect(sheet?.lines.find((line) => line.label === 'VATable sales')?.amount).toBe(100_000);
    expect(sheet?.lines.find((line) => line.label === 'Output VAT')?.amount).toBe(12_000);
    expect(sheet?.lines.find((line) => line.label === 'Net receipts')?.detail).toBe(
      'Prices recorded exclude VAT',
    );
  });
});

describe('income tax', () => {
  it('uses the graduated table from 2023 onward', () => {
    expect(graduatedIncomeTax(250_000)).toBe(0);
    expect(graduatedIncomeTax(300_000)).toBe(7_500);
    expect(graduatedIncomeTax(600_000)).toBe(62_500);
    expect(graduatedIncomeTax(800_000)).toBe(102_500);
    expect(graduatedIncomeTax(2_000_000)).toBe(402_500);
    expect(graduatedIncomeTax(8_000_000)).toBe(2_202_500);
    expect(graduatedIncomeTax(9_000_000)).toBe(2_552_500);
  });

  it('estimates quarterly and annual tax with the 40% optional standard deduction', () => {
    const entries = buildTaxReturns(
      shop({
        payments: [
          payment('p1', 500_000, '2026-02-10'),
          payment('p2', 500_000, '2026-05-10'),
        ],
        taxProfile: profile({ regime: 'non-vat-graduated' }),
      }),
      2026,
      '2026-12-17',
    );

    expect(find(entries, '1701Q', 'Q1')?.amount).toBe(7_500);
    expect(find(entries, '1701Q', 'Q2')?.amount).toBe(55_000);
    expect(find(entries, '1701Q', 'Q3')?.amount).toBe(0);
    expect(find(entries, '1701A', 'year')?.amount).toBe(0);

    const sheet = buildTaxSheet(
      shop({
        payments: [
          payment('p1', 500_000, '2026-02-10'),
          payment('p2', 500_000, '2026-05-10'),
        ],
        taxProfile: profile({ regime: 'non-vat-graduated' }),
      }),
      2026,
      '1701Q:2026:Q2',
      '2026-12-17',
    );
    expect(sheet?.lines.find((line) => line.label === 'Cumulative net receipts')?.amount).toBe(
      1_000_000,
    );
    expect(
      sheet?.lines.find((line) => line.label === 'Less: 40% optional standard deduction')?.amount,
    ).toBe(400_000);
    expect(
      sheet?.lines.find((line) => line.label === 'Estimated income tax payable for this quarter')
        ?.amount,
    ).toBe(55_000);
  });

  it('uses actual expenses when they give a lower tax than the 40% deduction', () => {
    const state = shop({
      payments: [payment('p1', 500_000, '2026-02-10')],
      jobs: [job('j1', '2026-02-05', [partLine(100, 3_000)])],
      shopCosts: [
        { month: '2026-02', rent: 50_000, wages: 40_000, utilities: 5_000, supplies: 5_000 },
      ],
      taxProfile: profile({ regime: 'non-vat-graduated' }),
    });
    const entries = buildTaxReturns(state, 2026, '2026-12-17');

    expect(find(entries, '1701Q', 'Q1')).toMatchObject({
      amount: 0,
      amountHint: 'Estimated tax (graduated, actual expenses)',
    });
    expect(find(entries, '1701', 'year')?.amount).toBe(0);
    expect(entries.some((entry) => entry.form === '1701A')).toBe(false);

    const sheet = buildTaxSheet(state, 2026, '1701Q:2026:Q1', '2026-12-17')!;
    const amount = (label: string) => sheet.lines.find((line) => line.label === label)?.amount;
    expect(amount('Cumulative net receipts')).toBe(500_000);
    expect(amount('Less: 40% optional standard deduction')).toBe(200_000);
    expect(amount('Estimated taxable income with the 40% deduction')).toBe(300_000);
    expect(amount('Graduated income tax with the 40% deduction')).toBe(7_500);
    expect(amount('Less: parts cost of work orders')).toBe(300_000);
    expect(amount('Less: shop costs')).toBe(100_000);
    expect(amount('Estimated taxable income with actual expenses')).toBe(100_000);
    expect(amount('Graduated income tax with actual expenses')).toBe(0);
    expect(
      sheet.lines.find((line) => line.label === 'Estimated income tax due to date')?.detail,
    ).toContain('actual expenses from shop records');
    expect(amount('Estimated income tax payable for this quarter')).toBe(0);
  });

  it('keeps the 40% deduction when actual expenses give a higher tax', () => {
    const state = shop({
      payments: [payment('p1', 500_000, '2026-02-10')],
      jobs: [job('j1', '2026-02-05', [partLine(10, 100)])],
      shopCosts: [{ month: '2026-02', rent: 1_000, wages: 0, utilities: 0, supplies: 0 }],
      taxProfile: profile({ regime: 'non-vat-graduated' }),
    });
    const entries = buildTaxReturns(state, 2026, '2026-12-17');

    expect(find(entries, '1701Q', 'Q1')).toMatchObject({
      amount: 7_500,
      amountHint: 'Estimated tax (graduated, 40% deduction)',
    });
    expect(find(entries, '1701A', 'year')).toBeTruthy();

    const sheet = buildTaxSheet(state, 2026, '1701Q:2026:Q1', '2026-12-17')!;
    expect(
      sheet.lines.find((line) => line.label === 'Estimated income tax due to date')?.detail,
    ).toContain('40% optional standard deduction');
    expect(
      sheet.lines.find((line) => line.label === 'Estimated income tax payable for this quarter')
        ?.amount,
    ).toBe(7_500);
  });

  it('does not deduct expenses under the 8% option', () => {
    const state = shop({
      payments: [payment('p1', 300_000, '2026-02-10')],
      jobs: [job('j1', '2026-02-05', [partLine(100, 2_000)])],
      shopCosts: [{ month: '2026-02', rent: 50_000, wages: 0, utilities: 0, supplies: 0 }],
      taxProfile: profile({ regime: 'non-vat-8' }),
    });
    const entries = buildTaxReturns(state, 2026, '2026-12-17');

    expect(find(entries, '1701Q', 'Q1')?.amount).toBe(4_000);
    expect(find(entries, '1701A', 'year')).toBeTruthy();

    const sheet = buildTaxSheet(state, 2026, '1701Q:2026:Q1', '2026-12-17')!;
    expect(sheet.notes.some((note) => note.includes('8% option does not allow expenses'))).toBe(true);
  });

  it('notes missing shop costs and part costs on the income tax sheet', () => {
    const state = shop({
      payments: [payment('p1', 600_000, '2026-02-10')],
      jobs: [
        job('j1', '2026-02-05', [partLine(10)]),
        job('j2', '2026-02-06', [partLine(100, 2_000)], 'estimate'),
      ],
      shopCosts: [{ month: '2025-12', rent: 99_000, wages: 0, utilities: 0, supplies: 0 }],
      taxProfile: profile({ regime: 'non-vat-graduated' }),
    });
    const sheet = buildTaxSheet(state, 2026, '1701Q:2026:Q1', '2026-12-17')!;

    expect(
      sheet.lines.find((line) => line.label === 'Less: parts cost of work orders')?.amount,
    ).toBe(0);
    expect(sheet.lines.find((line) => line.label === 'Less: shop costs')?.amount).toBe(0);
    expect(sheet.notes.some((note) => note.includes('No shop costs are entered for Q1 2026'))).toBe(
      true,
    );
    expect(
      sheet.notes.some((note) => note.includes('1 work order in Q1 2026 has no part cost')),
    ).toBe(true);
  });

  it('uses the 8% option with no percentage tax and no ₱250,000 deduction above it', () => {
    const state = shop({
      payments: [
        payment('p1', 300_000, '2026-02-10'),
        payment('p2', 300_000, '2026-05-10'),
        payment('p3', 300_000, '2026-08-10'),
        payment('p4', 300_000, '2026-11-10'),
      ],
      taxProfile: profile({ regime: 'non-vat-8' }),
    });
    const entries = buildTaxReturns(state, 2026, '2026-12-17');

    expect(entries.some((entry) => entry.form === '2551Q')).toBe(false);
    expect(find(entries, '1701Q', 'Q1')?.amount).toBe(4_000);
    expect(find(entries, '1701Q', 'Q2')?.amount).toBe(24_000);
    expect(find(entries, '1701Q', 'Q3')?.amount).toBe(24_000);
    expect(find(entries, '1701A', 'year')?.amount).toBe(24_000);
    expect(find(entries, '1701Q', 'Q1')?.amountHint).toBe('Estimated tax (8%)');

    const mixed = buildTaxReturns(
      shop({
        payments: [payment('p1', 300_000, '2026-02-10')],
        taxProfile: profile({ regime: 'non-vat-8', mixedIncome: true }),
      }),
      2026,
      '2026-12-17',
    );
    expect(find(mixed, '1701Q', 'Q1')?.amount).toBe(24_000);
    expect(mixed.some((entry) => entry.form === '1701')).toBe(true);
  });

  it('warns when non-VAT receipts pass the ₱3,000,000 threshold', () => {
    const eight = buildTaxReturns(
      shop({
        payments: [payment('p1', 3_200_000, '2026-03-15')],
        taxProfile: profile({ regime: 'non-vat-8' }),
      }),
      2026,
      '2026-12-17',
    );
    expect(find(eight, '1701Q', 'Q1')?.warning).toContain('8% option is not allowed');
    expect(find(eight, '1701Q', 'Q1')?.warning).toContain('₱3,000,000');

    const graduated = buildTaxReturns(
      shop({
        payments: [payment('p1', 3_200_000, '2026-03-15')],
        taxProfile: profile({ regime: 'non-vat-graduated' }),
      }),
      2026,
      '2026-12-17',
    );
    expect(find(graduated, '2551Q', 'Q1')?.warning).toContain('VAT registration');

    const vat = buildTaxReturns(
      shop({
        payments: [payment('p1', 3_200_000, '2026-03-15')],
        taxProfile: profile({ regime: 'vat' }),
      }),
      2026,
      '2026-12-17',
    );
    expect(vat.every((entry) => entry.warning === '')).toBe(true);
  });
});

describe('withholding returns', () => {
  it('adds the monthly and yearly returns only when the shop has employees', () => {
    const plain = buildTaxReturns(shop(), 2026, '2026-01-15');
    expect(plain.some((entry) => entry.form === '1601-C')).toBe(false);
    expect(plain.some((entry) => entry.form === '1604-C')).toBe(false);

    const entries = buildTaxReturns(
      shop({ taxProfile: profile({ hasEmployees: true, withholdsExpanded: true }) }),
      2026,
      '2026-01-15',
    );
    expect(entries.filter((entry) => entry.form === '1601-C')).toHaveLength(12);
    expect(find(entries, '1601-C', '01')?.due).toBe('2026-02-10');
    expect(find(entries, '1601-C', '12')?.due).toBe('2027-01-15');
    expect(find(entries, '1604-C', 'year')?.due).toBe('2027-02-01');
    expect(entries.filter((entry) => entry.form === '0619-E').map((entry) => entry.period)).toEqual([
      '01',
      '02',
      '04',
      '05',
      '07',
      '08',
      '10',
      '11',
    ]);
    expect(find(entries, '1601-EQ', 'Q1')?.due).toBe('2026-04-30');
    expect(find(entries, '1601-EQ', 'Q4')?.due).toBe('2027-02-01');
    expect(find(entries, '1604-E', 'year')?.due).toBe('2027-03-01');
    expect(find(entries, '1601-C', '01')?.amount).toBeNull();
  });

  it('leaves payroll and withholding amounts blank on their sheets', () => {
    const state = shop({ taxProfile: profile({ hasEmployees: true }) });
    const sheet = buildTaxSheet(state, 2026, '1601-C:2026:01', '2026-02-01');

    expect(sheet?.form).toBe('1601-C');
    expect(sheet?.lines.every((line) => line.amount === null)).toBe(true);
    expect(taxSheetHtml(sheet!, money)).toContain('class="blank"');
  });
});

describe('filing status', () => {
  it('marks overdue, due soon, upcoming and filed returns', () => {
    const mark: TaxFilingMark = {
      id: 'f1',
      form: '1701A',
      year: 2026,
      period: 'year',
      filedOn: '2026-04-14',
      reference: 'EB-1',
      amount: 0,
      note: '',
    };
    const entries = buildTaxReturns(
      shop({ taxProfile: profile({ hasEmployees: true }), taxFilings: [mark] }),
      2026,
      '2026-04-14',
    );

    expect(find(entries, '1601-C', '03')).toMatchObject({ status: 'overdue', daysLeft: -4 });
    expect(find(entries, '2551Q', 'Q1')).toMatchObject({ status: 'due', daysLeft: 13 });
    expect(find(entries, '1701Q', 'Q1')).toMatchObject({ status: 'upcoming', daysLeft: 31 });
    expect(find(entries, '1701A', 'year')).toMatchObject({ status: 'filed' });
    expect(find(entries, '1701A', 'year')?.filed?.reference).toBe('EB-1');
  });
});

describe('filing sheet', () => {
  it('builds the sheet with the shop details and the stated due date', () => {
    const state = shop({
      payments: [payment('p1', 100_000, '2026-02-10')],
      taxProfile: profile({
        registeredName: 'Cruz Auto',
        tin: '123-456-789-00000',
        rdo: '049',
        address: '12 Rizal St, Cebu',
      }),
    });
    const sheet = buildTaxSheet(state, 2026, '2551Q:2026:Q1', '2026-04-20');

    expect(sheet).toMatchObject({
      form: '2551Q',
      periodLabel: 'Q1 2026',
      dueLabel: 'Apr 27, 2026',
      taxpayerName: 'Cruz Auto',
      tin: '123-456-789-00000',
      rdo: '049',
      address: '12 Rizal St, Cebu',
    });
    expect(sheet?.lines.find((line) => line.label === 'Net gross sales/receipts')?.amount).toBe(
      100_000,
    );
    expect(sheet?.lines.find((line) => line.label === 'Percentage tax due')?.amount).toBe(3_000);
    expect(buildTaxSheet(state, 2026, '1601-C:2026:01', '2026-04-20')).toBeNull();
  });

  it('escapes typed text in the printable page and shows a filed mark', () => {
    const state = shop({
      payments: [payment('p1', 100_000, '2026-02-10')],
      taxProfile: profile({
        registeredName: 'Cruz <Auto> & Co',
        address: '12 Rizal St & Co',
      }),
      taxFilings: [
        {
          id: 'f1',
          form: '2551Q',
          year: 2026,
          period: 'Q1',
          filedOn: '2026-04-20',
          reference: 'EB-1',
          amount: 3_000,
          note: 'Paid at Landbank',
        },
      ],
    });
    const sheet = buildTaxSheet(state, 2026, '2551Q:2026:Q1', '2026-04-20')!;
    const html = taxSheetHtml(sheet, money);

    expect(html).toContain('BIR Form 2551Q');
    expect(html).toContain('Filing worksheet only');
    expect(html).toContain('not an official BIR form');
    expect(html).toContain('Cruz &lt;Auto&gt; &amp; Co');
    expect(html).not.toContain('Cruz <Auto>');
    expect(html).toContain('12 Rizal St &amp; Co');
    expect(html).toContain('₱3,000.00');
    expect(html).toContain('Marked filed Apr 20, 2026');
    expect(html).toContain('Ref. EB-1');
    expect(html).toContain('Paid at Landbank');
  });
});

describe('saved tax details', () => {
  it('repairs a saved BIR profile and falls back to the shop name and address', () => {
    const parsed = taxProfileFrom({
      tin: ' 123-456 ',
      regime: 'bogus',
      hasEmployees: 'yes',
      vatInclusive: false,
    });
    expect(parsed).toMatchObject({
      tin: '123-456',
      regime: 'non-vat-graduated',
      hasEmployees: false,
      withholdsExpanded: false,
      vatInclusive: false,
    });

    const effective = taxProfileOf({
      settings: { shopName: 'Shop A', currency: 'PHP', address: 'Cebu' },
      taxProfile: parsed,
    });
    expect(effective.registeredName).toBe('Shop A');
    expect(effective.address).toBe('Cebu');
  });

  it('reads filed marks, keeps one per return and skips broken rows', () => {
    const marks = taxFilingsFrom([
      { form: '2551q', year: 2026, period: 'Q1', filedOn: '2026-04-27', amount: '1500.5' },
      { form: '2551Q', year: 2026, period: 'Q1', filedOn: '2026-04-28', amount: 9 },
      { form: '2550Q', year: 2026, period: 'Q1', filedOn: 'bad', amount: 1 },
      { form: '2550Q', year: '2026', period: 'Q1', filedOn: '2026-04-27', amount: 1 },
      null,
    ]);

    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({
      form: '2551Q',
      year: 2026,
      period: 'Q1',
      filedOn: '2026-04-27',
      amount: 1500.5,
    });
  });
});
