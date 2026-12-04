/*
 * Coopbook's date guards: a sale cannot be charged to animals that were not on
 * the farm yet. A sale dated exactly on a batch's start date is allowed; one day
 * earlier is not, whether the sale names that batch or counts against the whole
 * farm. These tests lift the real guard functions out of apps/coopbook/app.js and
 * run them against an in-memory book, so a back-dated sale cannot start saving
 * again without a failing test.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appSource = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'coopbook', 'app.js'),
  'utf8',
);

/** Cut one top-level declaration out of the app source, body and all. */
function lift(name) {
  const start = appSource.search(new RegExp(`^(?:async function ${name}\\(|function ${name}\\(|const ${name} =)`, 'm'));
  if (start < 0) throw new Error(`apps/coopbook/app.js no longer declares ${name}`);

  let depth = 0;
  let braced = false;
  for (let index = start; index < appSource.length; index += 1) {
    const character = appSource[index];
    if (character === '{') {
      depth += 1;
      braced = true;
    } else if (character === '}' && braced) {
      if ((depth -= 1) === 0) return appSource.slice(start, index + 1);
    } else if (character === ';' && !braced) {
      return appSource.slice(start, index + 1);
    }
  }
  throw new Error(`apps/coopbook/app.js declares ${name} without an end`);
}

const guardCode = [
  'uid',
  'sum',
  'esc',
  'num',
  'money',
  'speciesOf',
  'batchById',
  'parseDay',
  'isoDaysAgo',
  'daysSince',
  'daysBetween',
  'today',
  'shortDate',
  'batchName',
  'rangeStart',
  'rangeTotals',
  'kpi',
  'emptyFarm',
  'recentActivity',
  'totalsBySpecies',
  'feedRows',
  'viewDashboard',
  'viewHealth',
  'mortalityCount',
  'liveHeadSold',
  'stockHeadAt',
  'stockTakeTotals',
  'bookHeadAt',
  'expectedHeadAt',
  'numberRows',
  'nextSaleSeq',
  'nextBatchSeq',
  'normalizeBatches',
  'normalizeSales',
  'repairBatchNames',
  'wholeFarmSaleRow',
  'saleSuppliersFor',
  'saleSupplyHint',
  'saveState',
  'stockTakeHint',
  'headForSale',
  'averageWeightOn',
  'liveSaleHead',
  'saleHead',
  'speciesBatches',
  'allocateWholeFarmSales',
  'wholeFarmAllocation',
  'uncoveredWholeFarmHead',
  'feedCostOf',
  'saleTotal',
  'batchStats',
  'batchCard',
  'clientBalances',
  'rowActions',
  'recordList',
  'viewSales',
  'saleUnchargedHead',
  'addOrUpdate',
  'submitBatch',
  'submitStockTake',
  'submitSale',
  'emptyState',
  'loadState',
  'restoreBackup',
  'saleSuppliers',
  'fieldShown',
  'optionsOf',
  'optionsHtml',
  'fieldHtml',
  'supplierOptions',
  'suppliedByShown',
  'saleFormFields',
  'batchOptions',
  'deleteRecord',
];

/*
 * The load and restore paths read the book back from this device's storage and
 * from a backup file, and a restore asks before it replaces the records. These
 * stubs stand in for the browser so the numbering can be tested without a page.
 */
const legacyStorage = { text: null };
globalThis.coopbookWrites = [];
globalThis.coopbookAlerts = [];
globalThis.coopbookConfirms = [];
globalThis.coopbookStorageFull = false;
globalThis.coopbookLegacyStorage = {
  getItem: () => legacyStorage.text,
  setItem: (key, text) => {
    if (globalThis.coopbookStorageFull) throw new Error('storage is full');
    globalThis.coopbookWrites.push(text);
  },
};
globalThis.coopbookWindow = {
  confirm: (message) => {
    globalThis.coopbookConfirms.push(message);
    return true;
  },
  alert: (message) => globalThis.coopbookAlerts.push(message),
};

const openBook = new Function(
  [
    'let state = null;',
    'function render() {}',
    'const localStorage = globalThis.coopbookLegacyStorage;',
    'const window = globalThis.coopbookWindow;',
    ...['STORAGE_KEY', 'SPECIES_KEYS', 'SPECIES', 'OFFERS', 'UNITS', 'HEALTH_KINDS', 'HEALTH_LABEL', 'STOCK_TAKE_REASONS', 'STOCK_TAKE_LABEL'].map(lift),
    ...guardCode.map(lift),
    [
      'return {',
      '  load(records) { state = records; },',
      '  records() { return state; },',
      '  submitSale,',
      '  submitStockTake,',
      '  stockTakeHint,',
      '  expectedHeadAt,',
      '  normalizeBatches,',
      '  normalizeSales,',
      '  batchStats,',
      '  batchCard,',
      '  viewSales,',
      '  viewDashboard,',
      '  viewHealth,',
      '  saleUnchargedHead,',
      '  saleSuppliers,',
      '  fieldShown,',
      '  fieldHtml,',
      '  optionsOf,',
      '  optionsHtml,',
      '  supplierOptions,',
      '  suppliedByShown,',
      '  saleFormFields,',
      '  deleteRecord,',
      '  saleSuppliersFor,',
      '  saleSupplyHint,',
      '  wholeFarmAllocation,',
      '  submitBatch,',
      '  loadState,',
      '  restoreBackup,',
      '};',
    ].join('\n'),
  ].join('\n\n'),
);

function bookWith(batches = [], sales = [], health = [], weights = []) {
  const book = openBook();
  book.load({
    version: 1,
    farm: { name: '', currency: '₱' },
    batches,
    feedDeliveries: [],
    feedUsage: [],
    weights,
    health,
    sales,
    stockTakes: [],
  });
  return book;
}

const batch = {
  id: 'batch-1',
  species: 'pig',
  label: 'Guard test batch',
  breed: '',
  enclosure: '',
  count: 5,
  startedAt: '2026-06-01',
  notes: '',
};

function sale(overrides) {
  return {
    date: '2026-06-01',
    batchId: '',
    species: 'pig',
    kind: 'live',
    qty: 5,
    unit: 'head',
    unitPrice: 180,
    client: '',
    paid: 0,
    ...overrides,
  };
}

describe('coopbook date guards', () => {
  it('rejects a sale named against a batch dated before it started', () => {
    const book = bookWith([batch]);
    const error = book.submitSale(sale({ batchId: batch.id, date: '2026-05-31' }), '');

    expect(error).toBeTypeOf('string');
    expect(error).toMatch(
      /^Guard test batch started on .+2026, so a sale dated .+2026 comes before it\.$/,
    );
    expect(book.records().sales).toHaveLength(0);
  });

  it('accepts a sale named against a batch dated on its start date', () => {
    const book = bookWith([batch]);
    const error = book.submitSale(sale({ batchId: batch.id, date: batch.startedAt }), '');

    expect(error).toBeNull();
    expect(book.records().sales).toHaveLength(1);
  });

  it('rejects a whole-farm live sale dated before every batch started', () => {
    const book = bookWith([batch]);
    const error = book.submitSale(sale({ batchId: '', date: '2026-05-31' }), '');

    expect(error).toBeTypeOf('string');
    expect(error).toMatch(/^Piggery has 0 animals on hand for a sale dated .+, so 5 cannot be sold live\.$/);
    expect(book.records().sales).toHaveLength(0);
  });

  it('accepts a whole-farm live sale dated on the batch start date', () => {
    const book = bookWith([batch]);
    const error = book.submitSale(sale({ batchId: '', date: batch.startedAt }), '');

    expect(error).toBeNull();
    expect(book.records().sales).toHaveLength(1);
    // The whole-farm sale is charged to the batch, so its head comes down and
    // its sold count goes up by the animals it supplied.
    const stats = book.batchStats(book.records().batches[0]);
    expect(stats.head).toBe(0);
    expect(stats.sold).toBe(5);
    expect(stats.deaths).toBe(0);
  });

  it('rejects a named-batch sale larger than the head on hand', () => {
    const book = bookWith([batch]);
    const error = book.submitSale(sale({ batchId: batch.id, date: batch.startedAt, qty: 6 }), '');

    expect(error).toBe('Guard test batch has 5 animals on hand, so 6 cannot be sold live.');
    expect(book.records().sales).toHaveLength(0);
  });

  it('rejects a whole-farm sale that would sell the same animals twice', () => {
    const book = bookWith([batch]);
    expect(book.submitSale(sale({ date: batch.startedAt, qty: 5 }), '')).toBeNull();

    const error = book.submitSale(sale({ date: batch.startedAt, qty: 5 }), '');

    expect(error).toBeTypeOf('string');
    expect(error).toMatch(/^Piggery has 0 animals on hand for a sale dated .+, so 5 cannot be sold live\.$/);
    expect(book.records().sales).toHaveLength(1);
  });

  it('rejects moving an existing sale to a date before its batch started', () => {
    const book = bookWith([batch]);
    expect(book.submitSale(sale({ batchId: batch.id, date: batch.startedAt }), '')).toBeNull();
    const [existing] = book.records().sales;

    const error = book.submitSale(sale({ batchId: batch.id, date: '2026-05-31' }), existing.id);

    expect(error).toBeTypeOf('string');
    expect(error).toMatch(
      /^Guard test batch started on .+2026, so a sale dated .+2026 comes before it\.$/,
    );
    // The rejected edit changes nothing: the sale stays where it was and the head
    // it already sold still comes off the batch.
    expect(book.records().sales).toHaveLength(1);
    const [kept] = book.records().sales;
    expect(kept.id).toBe(existing.id);
    expect(kept.date).toBe(batch.startedAt);
    expect(book.batchStats(book.records().batches[0])).toMatchObject({ head: 0, sold: 5 });
  });

  it('lowers the head a named-batch sale can take when animals died', () => {
    const death = {
      id: 'death-1',
      date: '2026-06-02',
      batchId: batch.id,
      kind: 'mortality',
      detail: '',
      count: 2,
      cost: 0,
    };
    const book = bookWith([batch], [], [death]);

    expect(book.batchStats(book.records().batches[0])).toMatchObject({ head: 3, deaths: 2, sold: 0 });

    const error = book.submitSale(sale({ batchId: batch.id, date: '2026-06-05', qty: 4 }), '');
    expect(error).toBe('Guard test batch has 3 animals on hand, so 4 cannot be sold live.');
    expect(book.records().sales).toHaveLength(0);

    expect(book.submitSale(sale({ batchId: batch.id, date: '2026-06-05', qty: 3 }), '')).toBeNull();
    expect(book.batchStats(book.records().batches[0])).toMatchObject({ head: 0, sold: 3, deaths: 2 });
  });

  it('lets a named-batch sale take the head that died after it', () => {
    const death = {
      id: 'death-2',
      date: '2026-06-10',
      batchId: batch.id,
      kind: 'mortality',
      detail: '',
      count: 2,
      cost: 0,
    };
    const book = bookWith([batch], [], [death]);

    // The two deaths are dated nine days after the sale, so at the sale date the
    // batch still had all five head and the sale takes them.
    expect(book.submitSale(sale({ batchId: batch.id, date: batch.startedAt, qty: 5 }), '')).toBeNull();
    expect(book.records().sales).toHaveLength(1);
    expect(book.batchStats(book.records().batches[0])).toMatchObject({
      sold: 5,
      deaths: 2,
      head: 0,
      overSold: 2,
    });
  });

  it('shows a batch that a late death pushed past zero head', () => {
    const saved = {
      id: 'sale-1',
      date: batch.startedAt,
      batchId: batch.id,
      species: 'pig',
      kind: 'live',
      qty: 5,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const death = {
      id: 'death-3',
      date: '2026-06-10',
      batchId: batch.id,
      kind: 'mortality',
      detail: '',
      count: 2,
      cost: 0,
    };
    const book = bookWith([batch], [saved], [death]);

    // All five head were sold before the two deaths were written down, so the
    // head clamps at zero and the two animals the batch never had stay visible.
    const stats = book.batchStats(book.records().batches[0]);
    expect(stats).toMatchObject({ head: 0, sold: 5, deaths: 2, overSold: 2 });
    expect(book.batchCard(book.records().batches[0])).toContain('Over by 2 head');
  });

  it('shows the head a whole-farm sale could not get when the deaths came first', () => {
    const saved = {
      id: 'sale-2',
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 5,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const death = {
      id: 'death-4',
      date: '2026-06-01',
      batchId: batch.id,
      kind: 'mortality',
      detail: '',
      count: 2,
      cost: 0,
    };
    const book = bookWith([batch], [saved], [death]);

    // The deaths predate the sale, so only three head were left for it and two of
    // the five sold on the whole farm are not charged to the batch.
    expect(book.batchStats(book.records().batches[0])).toMatchObject({ head: 0, sold: 3, deaths: 2 });
    expect(book.saleUnchargedHead(book.records().sales[0])).toBe(2);
    expect(book.viewSales()).toContain('2 head uncharged');
  });

  it('charges a whole-farm sale in full when the deaths came after it', () => {
    const saved = {
      id: 'sale-3',
      date: batch.startedAt,
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 5,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const death = {
      id: 'death-5',
      date: '2026-06-10',
      batchId: batch.id,
      kind: 'mortality',
      detail: '',
      count: 2,
      cost: 0,
    };
    const book = bookWith([batch], [saved], [death]);

    // The batch had all five head on the sale date, so the sale is charged in full
    // and nothing is left uncharged; the later deaths show up as over-sold instead.
    expect(book.saleUnchargedHead(book.records().sales[0])).toBe(0);
    expect(book.batchStats(book.records().batches[0])).toMatchObject({ sold: 5, head: 0, overSold: 2 });
    expect(book.viewSales()).not.toContain('uncharged');
  });

  it('lists the over-sold batch, uncharged sale and unpaid client on the dashboard', () => {
    const daysAgo = (days) => {
      const date = new Date();
      date.setDate(date.getDate() - days);
      return date.toISOString().slice(0, 10);
    };
    const started = daysAgo(20);
    const soldOn = daysAgo(10);
    const diedOn = daysAgo(15);
    const oversold = { ...batch, id: 'batch-over', label: 'Over-sold batch', startedAt: started };
    const lateDeath = { ...batch, id: 'batch-late', label: 'Late death batch', startedAt: started };
    const namedSale = {
      id: 'sale-named',
      date: soldOn,
      batchId: oversold.id,
      species: 'pig',
      kind: 'live',
      qty: 5,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const wholeSale = { ...namedSale, id: 'sale-whole', batchId: '' };
    const deaths = [
      { id: 'death-a', date: diedOn, batchId: oversold.id, kind: 'mortality', detail: '', count: 2, cost: 0 },
      { id: 'death-b', date: diedOn, batchId: lateDeath.id, kind: 'mortality', detail: '', count: 2, cost: 0 },
    ];
    const book = bookWith([oversold, lateDeath], [namedSale, wholeSale], deaths);

    const dashboard = book.viewDashboard();
    expect(dashboard).toContain('Over-sold batch');
    expect(dashboard).toContain('is over by 2 head: 2 died and 5 were sold from 5.');
    expect(dashboard).toContain('2 head uncharged on a 5 head sale');
    expect(dashboard).toContain('Walk-in still owes');
  });

  it('leaves out a problem older than the 30-day totals', () => {
    const oldBatch = { ...batch, id: 'batch-old', label: 'Old over-sold', startedAt: '2026-06-01' };
    const oldSale = {
      id: 'sale-old',
      date: '2026-06-01',
      batchId: oldBatch.id,
      species: 'pig',
      kind: 'live',
      qty: 5,
      unit: 'head',
      unitPrice: 180,
      client: 'Old buyer',
      paid: 0,
    };
    const oldDeath = {
      id: 'death-old',
      date: '2026-06-10',
      batchId: oldBatch.id,
      kind: 'mortality',
      detail: '',
      count: 2,
      cost: 0,
    };
    const book = bookWith([oldBatch], [oldSale], [oldDeath]);

    const dashboard = book.viewDashboard();
    // The batch still shows in Recent activity, but its old problem stays out of
    // the panel that matches the 30-day totals.
    expect(dashboard).toContain('Nothing needs attention in the last 30 days');
    expect(dashboard).not.toContain('Old over-sold</strong> is over by');
    expect(dashboard).not.toContain('Old buyer still owes');
    expect(dashboard).toContain('Unpaid by clients</dt><dd class="">₱0.00');
  });

  it('counts only the last 30 days of unpaid sales in the total', () => {
    const daysAgo = (days) => {
      const date = new Date();
      date.setDate(date.getDate() - days);
      return date.toISOString().slice(0, 10);
    };
    const started = daysAgo(40);
    const batch40 = { ...batch, startedAt: started };
    const meatSale = {
      id: 'sale-meat',
      date: daysAgo(5),
      batchId: '',
      species: 'pig',
      kind: 'meat',
      qty: 5,
      unit: 'kg',
      unitPrice: 100,
      client: 'Walk-in',
      paid: 0,
    };
    const book = bookWith([batch40], [meatSale]);

    const dashboard = book.viewDashboard();
    expect(dashboard).toContain('Unpaid by clients</dt><dd class="">₱500.00');
    expect(dashboard).toContain('Across sales in the last 30 days');
  });

  it('resolves an over-sold batch with a stock take adjustment', () => {
    const saved = {
      id: 'sale-over',
      date: batch.startedAt,
      batchId: batch.id,
      species: 'pig',
      kind: 'live',
      qty: 5,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const death = { id: 'death-6', date: '2026-06-10', batchId: batch.id, kind: 'mortality', detail: '', count: 2, cost: 0 };
    const book = bookWith([batch], [saved], [death]);
    expect(book.batchStats(book.records().batches[0])).toMatchObject({ head: 0, overSold: 2 });

    // The book had two animals fewer than the pen actually holds; counting them
    // puts the two back and clears the over-sold warning.
    expect(book.submitStockTake({ date: '2026-06-15', batchId: batch.id, counted: 2, reason: 'adjustment' })).toBeNull();
    expect(book.batchStats(book.records().batches[0])).toMatchObject({ head: 2, overSold: 0 });
    expect(book.records().stockTakes[0]).toMatchObject({ counted: 2, bookHead: -2, delta: 4, reason: 'adjustment' });
    expect(book.viewHealth()).toContain('counted 2, book said -2');
    expect(book.viewHealth()).toContain('Adjustment');
  });

  it('resolves an uncharged whole-farm sale with a stock take', () => {
    const saved = {
      id: 'sale-short',
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 5,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const death = { id: 'death-7', date: '2026-06-01', batchId: batch.id, kind: 'mortality', detail: '', count: 2, cost: 0 };
    const book = bookWith([batch], [saved], [death]);
    expect(book.saleUnchargedHead(book.records().sales[0])).toBe(2);

    // Counting five on the day of the deaths puts the two missing animals back,
    // so the whole-farm sale is charged in full.
    expect(book.submitStockTake({ date: '2026-06-01', batchId: batch.id, counted: 5, reason: 'adjustment' })).toBeNull();
    expect(book.saleUnchargedHead(book.records().sales[0])).toBe(0);
  });

  it('records a shortage as a loss and refuses a surplus as mortality', () => {
    const book = bookWith([batch]);

    expect(book.submitStockTake({ date: '2026-06-05', batchId: batch.id, counted: 3, reason: 'loss' })).toBeNull();
    expect(book.batchStats(book.records().batches[0])).toMatchObject({ head: 3, losses: 2, deaths: 0 });

    const error = book.submitStockTake({ date: '2026-06-06', batchId: batch.id, counted: 8, reason: 'mortality' });
    expect(error).toMatch(/can only be recorded as an adjustment/);
    expect(book.records().stockTakes).toHaveLength(1);
  });

  it('checks a live sale in kilograms against the head on hand', () => {
    const weighIn = { id: 'weigh-1', date: '2026-06-01', batchId: batch.id, count: 5, avgKg: 60 };

    // 240 kg at 60 kg a head is four animals, which the batch has.
    const sold = bookWith([batch], [], [], [weighIn]);
    expect(
      sold.submitSale(sale({ batchId: batch.id, date: batch.startedAt, unit: 'kg', qty: 240, unitPrice: 30 }), ''),
    ).toBeNull();
    expect(sold.records().sales).toHaveLength(1);
    expect(sold.batchStats(sold.records().batches[0])).toMatchObject({ sold: 4, head: 1 });

    // 360 kg is six animals, one more than the five on hand.
    const book = bookWith([batch], [], [], [weighIn]);
    const error = book.submitSale(
      sale({ batchId: batch.id, date: batch.startedAt, unit: 'kg', qty: 360, unitPrice: 30 }),
      '',
    );
    expect(error).toBe('Guard test batch has 5 animals on hand, so 6 head (360 kg) cannot be sold live.');
    expect(book.records().sales).toHaveLength(0);
  });

  it('charges a whole-farm sale to the same batch on any device', () => {
    // Alpha was added first, and the ids sort Zeta first, so ordering by id
    // would charge whichever batch the device happened to create first.
    const zeta = { ...batch, id: 'batch-a', seq: 2, label: 'Zeta', startedAt: '2026-06-01', count: 5 };
    const alpha = { ...batch, id: 'batch-b', seq: 1, label: 'Alpha', startedAt: '2026-06-01', count: 5 };
    const wholeSale = {
      id: 'sale-order',
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 2,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const book = bookWith([zeta, alpha], [wholeSale]);
    const [zetaStats, alphaStats] = book.records().batches.map((row) => book.batchStats(row));

    expect(alphaStats).toMatchObject({ sold: 2, head: 3 });
    expect(zetaStats).toMatchObject({ sold: 0, head: 5 });
    expect(book.expectedHeadAt(alpha, '2026-06-06')).toBe(3);
    expect(book.expectedHeadAt(zeta, '2026-06-06')).toBe(5);
  });

  it('keeps a whole-farm charge in place when a batch is renamed', () => {
    const alpha = { ...batch, id: 'batch-b', seq: 1, label: 'Alpha', startedAt: '2026-06-01', count: 5 };
    const zeta = { ...batch, id: 'batch-a', seq: 2, label: 'Zeta', startedAt: '2026-06-01', count: 5 };
    const wholeSale = {
      id: 'sale-order',
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 2,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const book = bookWith([alpha, zeta], [wholeSale]);

    // Renaming Alpha to sort after Zeta must not move the sale to Zeta.
    book.records().batches[0].label = 'Zulu';
    const [alphaStats, zetaStats] = book.records().batches.map((row) => book.batchStats(row));
    expect(alphaStats).toMatchObject({ sold: 2, head: 3 });
    expect(zetaStats).toMatchObject({ sold: 0, head: 5 });
  });

  it('charges two same-date whole-farm sales in the order they were added', () => {
    const small = { ...batch, count: 3 };
    const first = {
      id: 'sale-z',
      seq: 1,
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 2,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const second = { ...first, id: 'sale-a', seq: 2 };
    const book = bookWith([small], [first, second]);

    // The ids sort the second sale first, but the sale added first must take
    // the two head the batch had and the later one the head that is left.
    expect(book.saleUnchargedHead(first)).toBe(0);
    expect(book.saleUnchargedHead(second)).toBe(1);
  });

  it('numbers sales saved before the order field existed', () => {
    const older = {
      id: 'sale-b',
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 2,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const newer = { ...older, id: 'sale-a' };
    const book = bookWith([], [older, newer]);

    expect(book.normalizeSales(book.records().sales)).toBe(book.records().sales);
    expect(book.records().sales.map((row) => row.seq)).toEqual([1, 2]);
  });

  it('numbers batches saved before the order field existed', () => {
    const zeta = { ...batch, id: 'batch-z', label: 'Zeta', startedAt: '2026-06-01', count: 5 };
    const alpha = { ...batch, id: 'batch-a', label: 'Alpha', startedAt: '2026-06-01', count: 5 };
    const book = bookWith([zeta, alpha]);

    expect(book.normalizeBatches(book.records().batches)).toBe(book.records().batches);
    expect(book.records().batches.map((row) => row.seq)).toEqual([1, 2]);
  });

  it('charges two same-day batches the same way when the names tie', () => {
    const first = { ...batch, id: 'batch-2', seq: 1, label: 'Weaners', startedAt: '2026-06-01', count: 5 };
    const second = { ...batch, id: 'batch-1', seq: 2, label: 'Weaners', startedAt: '2026-06-01', count: 5 };
    const wholeSale = {
      id: 'sale-order',
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 2,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const book = bookWith([first, second], [wholeSale]);
    const [firstStats, secondStats] = book.records().batches.map((row) => book.batchStats(row));

    expect(firstStats).toMatchObject({ sold: 2, head: 3 });
    expect(secondStats).toMatchObject({ sold: 0, head: 5 });
  });

  it('shows the head the book expects before the count is saved', () => {
    const wholeSale = {
      id: 'sale-wf2',
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 2,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const book = bookWith([batch], [wholeSale]);

    expect(book.stockTakeHint({ batchId: batch.id, date: '2026-06-06', counted: 2 })).toMatch(/^The book expects 3 head on /);
    expect(book.stockTakeHint({ batchId: batch.id, date: '2026-06-04' })).toMatch(/^The book expects 5 head on /);
    expect(book.stockTakeHint({ batchId: '', date: '2026-06-06' })).toMatch(/^Choose a batch and a date/);
  });

  it('expects the head left after whole-farm sales when counting', () => {
    const wholeSale = {
      id: 'sale-wf',
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 2,
      unit: 'head',
      unitPrice: 180,
      client: '',
      paid: 0,
    };
    const book = bookWith([batch], [wholeSale]);

    // Two of the five head were sold on the whole farm, so the book expects three
    // on the day of the count; counting two records the one animal as lost.
    expect(book.submitStockTake({ date: '2026-06-06', batchId: batch.id, counted: 2, reason: 'loss' })).toBeNull();
    expect(book.records().stockTakes[0]).toMatchObject({ bookHead: 3, delta: -1, reason: 'loss' });
    expect(book.batchStats(book.records().batches[0])).toMatchObject({ losses: 1, sold: 2, head: 2 });
  });

  it('uses the weigh-in on or before the sale date for kilograms', () => {
    const weights = [
      { id: 'weigh-early', date: '2026-06-01', batchId: batch.id, count: 5, avgKg: 60 },
      { id: 'weigh-late', date: '2026-06-11', batchId: batch.id, count: 5, avgKg: 100 },
    ];

    const early = bookWith([batch], [], [], weights);
    expect(
      early.submitSale(sale({ batchId: batch.id, date: '2026-06-05', unit: 'kg', qty: 240, unitPrice: 30 }), ''),
    ).toBeNull();
    expect(early.batchStats(early.records().batches[0])).toMatchObject({ sold: 4 });

    // The later sale sees the 100 kg weigh-in, so 240 kg is three animals.
    const late = bookWith([batch], [], [], weights);
    expect(
      late.submitSale(sale({ batchId: batch.id, date: '2026-06-12', unit: 'kg', qty: 240, unitPrice: 30 }), ''),
    ).toBeNull();
    expect(late.batchStats(late.records().batches[0])).toMatchObject({ sold: 3 });
  });

  it('refuses a live sale in kilograms until the batch has a weigh-in', () => {
    const book = bookWith([batch]);
    const error = book.submitSale(sale({ batchId: batch.id, date: batch.startedAt, unit: 'kg', qty: 100, unitPrice: 30 }), '');

    expect(error).toBe(
      'Record a weigh-in first, so a live sale in kilograms can be checked against the animals on hand.',
    );
    expect(book.records().sales).toHaveLength(0);
  });
});

/*
 * Only a whole-farm live sale is charged across batches, so only it can name
 * the batch that supplied the animals. The field appears and hides with the
 * choices, and its list offers just the batches in the livestock group being
 * sold, oldest first, so a batch from another group is never picked and then
 * refused when the sale is saved.
 */
describe('coopbook sale supplying batch field', () => {
  const layers = { ...batch, id: 'batch-layers', species: 'poultry', label: 'Layers' };
  const wholeFarm = { batchId: '', species: 'pig', kind: 'live', unit: 'head' };
  const suppliedByField = (book) => book.saleFormFields().find((row) => row.name === 'suppliedBy');

  it('shows Supplied by only for a whole-farm live sale', () => {
    const book = bookWith([batch]);
    const field = suppliedByField(book);

    expect(field).toBeTruthy();
    expect(book.fieldShown(field, wholeFarm)).toBe(true);
    expect(book.fieldShown(field, { ...wholeFarm, unit: 'kg' })).toBe(true);
    // A named batch already says where the animals came from.
    expect(book.fieldShown(field, { ...wholeFarm, batchId: batch.id })).toBe(false);
    // Eggs and milk sold whole-farm are not live animals, and meat is not a
    // head sale the book can split across batches.
    expect(book.fieldShown(field, { ...wholeFarm, kind: 'meat' })).toBe(false);
    expect(book.fieldShown(field, { ...wholeFarm, kind: 'eggs', species: 'poultry' })).toBe(false);
    // The rendered field hides and shows with the same rule.
    expect(book.fieldHtml(field, '', wholeFarm)).toContain('<label for="field-suppliedBy">');
    expect(book.fieldHtml(field, '', { ...wholeFarm, batchId: batch.id })).toMatch(
      /<label for="field-suppliedBy" hidden>/,
    );
  });

  it('offers only the batches in the livestock group being sold', () => {
    const book = bookWith([batch, layers]);
    const field = suppliedByField(book);

    expect(book.supplierOptions('pig', '2026-06-05').map((row) => row.value)).toEqual(['', 'batch-1']);
    expect(book.supplierOptions('poultry', '2026-06-05').map((row) => row.value)).toEqual([
      '',
      'batch-layers',
    ]);
    expect(book.supplierOptions('poultry', '2026-06-05')[0].label).toBe(
      'Oldest batches first (automatic)',
    );
    // The form's list follows the group picked, so the poultry batch is never
    // offered on a pig sale and then refused on save.
    expect(book.optionsOf(field, { species: 'poultry' }).map((row) => row.value)).toEqual([
      '',
      'batch-layers',
    ]);
    // Changing the group drops a pick from the other group and leaves the
    // oldest-first split selected, so the saved sale is not refused.
    const rebuilt = book.optionsHtml(field, { species: 'poultry' }, 'batch-1');
    expect(rebuilt).not.toContain('batch-1');
    expect(rebuilt).toContain('<option value="" selected>Oldest batches first (automatic)</option>');
    expect(book.optionsHtml(field, { species: 'pig' }, 'batch-1')).toContain(
      '<option value="batch-1" selected>',
    );
  });

  it('shows the head each batch can give on the sale date', () => {
    const second = { ...batch, id: 'batch-2', label: 'Second batch' };
    const layers = { ...batch, id: 'batch-layers', species: 'poultry', label: 'Layers' };
    const earlier = sale({ id: 'sale-earlier', batchId: '', date: '2026-06-02', qty: 3 });
    const book = bookWith([batch, second, layers], [earlier]);
    const labels = (species, date) => book.supplierOptions(species, date).map((row) => row.label);

    // The earlier whole-farm sale already charged three head to the oldest
    // batch, so it can give the other two on the sale date; the second batch
    // has given nothing. The bird count is named as birds.
    expect(labels('pig', '2026-06-05')).toEqual([
      'Oldest batches first (automatic)',
      'Guard test batch — 2 head',
      'Second batch — 5 head',
    ]);
    expect(labels('poultry', '2026-06-05')).toEqual([
      'Oldest batches first (automatic)',
      'Layers — 5 birds',
    ]);
    // A batch started after the sale cannot supply it, so it shows no head.
    expect(labels('pig', '2026-05-31')).toEqual([
      'Oldest batches first (automatic)',
      'Guard test batch — 0 head',
      'Second batch — 0 head',
    ]);
  });

  it('shows the head that still comes from the oldest batches before saving', () => {
    const second = { ...batch, id: 'batch-2', label: 'Second batch' };
    const book = bookWith([batch, second]);
    const values = {
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 7,
      unit: 'head',
      unitPrice: 100,
      suppliedBy: 'batch-2',
    };

    // Seven head from two batches of five: the pick gives what it has and the
    // oldest batch covers the rest.
    expect(book.saleSuppliersFor(values, '', 7)).toEqual([
      { batchId: 'batch-2', head: 5 },
      { batchId: 'batch-1', head: 2 },
    ]);
    expect(book.saleSupplyHint(values, '')).toBe(
      'Second batch gives 5 head, and 2 head still come from the oldest batches.',
    );
    // A pick that covers the sale needs no oldest batch, and automatic has
    // nothing to warn about.
    expect(book.saleSuppliersFor({ ...values, qty: 3 }, '', 3)).toEqual([{ batchId: 'batch-2', head: 3 }]);
    expect(book.saleSupplyHint({ ...values, qty: 3 }, '')).toBe('');
    expect(book.saleSupplyHint({ ...values, suppliedBy: '' }, '')).toBe('');
    // A short head still names the numbers, singular when one is left.
    expect(book.saleSupplyHint({ ...values, qty: 6 }, '')).toBe(
      'Second batch gives 5 head, and 1 head still comes from the oldest batches.',
    );
    // The note sits right under the Supplied by field but outside its label,
    // so reading it does not open the picker.
    const field = book.saleFormFields().find((row) => row.name === 'suppliedBy');
    expect(field.hint(values)).toBe('Second batch gives 5 head, and 2 head still come from the oldest batches.');
    expect(book.fieldHtml(field, '', values)).toMatch(
      /<\/select><\/label><span class="field-hint">Second batch gives 5 head, and 2 head still come from the oldest batches\.<\/span>/,
    );
    expect(book.fieldHtml(field, '', { ...values, qty: 3 })).toContain(
      '<span class="field-hint" hidden></span>',
    );
  });

  it('counts the sale being edited as free beside each batch', () => {
    const second = { ...batch, id: 'batch-2', label: 'Second batch' };
    const picked = sale({ id: 'sale-picked', batchId: '', suppliedBy: 'batch-2', date: '2026-06-05', qty: 2 });
    const book = bookWith([batch, second], [picked]);
    const labels = (id) =>
      book.supplierOptions('pig', '2026-06-05', id).map((row) => row.label);

    // A new sale sees the saved pick already short by the two head it took;
    // the sale being edited leaves its own animals with the picked batch.
    expect(labels('')).toEqual([
      'Oldest batches first (automatic)',
      'Guard test batch — 5 head',
      'Second batch — 3 head',
    ]);
    expect(labels('sale-picked')).toEqual([
      'Oldest batches first (automatic)',
      'Guard test batch — 5 head',
      'Second batch — 5 head',
    ]);
    // The split note already treats the sale being edited as free, so it
    // agrees with the labels: five from the pick and one oldest head.
    const values = {
      date: '2026-06-05',
      batchId: '',
      species: 'pig',
      kind: 'live',
      qty: 6,
      unit: 'head',
      unitPrice: 100,
      suppliedBy: 'batch-2',
    };
    expect(book.saleSupplyHint(values, 'sale-picked')).toBe(
      'Second batch gives 5 head, and 1 head still comes from the oldest batches.',
    );
  });

  it('clears the pick when the batch that supplied a whole-farm sale is deleted', () => {
    const second = { ...batch, id: 'batch-2', label: 'Second batch' };
    const pickedSale = sale({ id: 'sale-picked', batchId: '', suppliedBy: batch.id, date: '2026-06-05', qty: 2 });
    const otherSale = sale({ id: 'sale-other', batchId: '', suppliedBy: second.id, date: '2026-06-05', qty: 2 });
    const book = bookWith([batch, second], [pickedSale, otherSale]);

    book.deleteRecord('batch', batch.id);

    const sales = book.records().sales;
    expect(sales.find((row) => row.id === 'sale-picked').suppliedBy).toBe('');
    expect(sales.find((row) => row.id === 'sale-other').suppliedBy).toBe('batch-2');
    // The sale itself stays, so the animals it took are still on the book and
    // its pick falls back to the oldest-first split.
    expect(sales).toHaveLength(2);
    expect(book.supplierOptions('pig').map((row) => row.value)).toEqual(['', 'batch-2']);
  });

  it('clears the batch a sale names when that batch is deleted', () => {
    const namedSale = sale({ id: 'sale-named', batchId: batch.id, date: '2026-06-05', qty: 2 });
    const wholeFarmSale = sale({ id: 'sale-whole', batchId: '', date: '2026-06-05', qty: 2 });
    const book = bookWith([batch], [namedSale, wholeFarmSale]);

    book.deleteRecord('batch', batch.id);

    const sales = book.records().sales;
    expect(sales.find((row) => row.id === 'sale-named').batchId).toBe('');
    expect(sales.find((row) => row.id === 'sale-whole').batchId).toBe('');
    // The sale stays as a whole-farm sale, so the animals it took are still
    // recorded instead of vanishing with the batch.
    expect(sales).toHaveLength(2);
    expect(book.records().batches).toHaveLength(0);
    expect(book.saleUnchargedHead(sales.find((row) => row.id === 'sale-named'))).toBe(2);
  });

  it('warns which sales a deleted batch names or supplied before confirming', () => {
    const named = sale({ id: 'sale-named', batchId: batch.id, date: '2026-06-05', qty: 1 });
    const supplied = [
      sale({ id: 'sale-supplied-1', batchId: '', suppliedBy: batch.id, date: '2026-06-05', qty: 1 }),
      sale({ id: 'sale-supplied-2', batchId: '', suppliedBy: batch.id, date: '2026-06-05', qty: 1 }),
    ];
    globalThis.coopbookConfirms = [];
    bookWith([batch], [named, ...supplied]).deleteRecord('batch', batch.id);

    expect(globalThis.coopbookConfirms).toEqual([
      'Delete Guard test batch? Its weigh-ins, health records and feed use are removed. 1 sale naming it stays on the book as a whole-farm sale, and 2 sales it supplied go back to the oldest batches.',
    ]);
    // A batch no sale touches says nothing about sales.
    globalThis.coopbookConfirms = [];
    bookWith([batch], []).deleteRecord('batch', batch.id);
    expect(globalThis.coopbookConfirms).toEqual([
      'Delete Guard test batch? Its weigh-ins, health records and feed use are removed.',
    ]);
  });
});

/*
 * A backup file can be edited by hand or saved by an older version, so it can
 * name a batch that is gone. Opening the book or restoring that backup drops
 * the records that name it (weigh-ins, health, feed use and stock takes, which
 * deleting the batch would have removed), turns a sale that named it into a
 * whole-farm sale, and clears the Supplied by pick that named it, so the sale
 * falls back to the oldest-first split instead of pointing at a batch that no
 * longer exists on this device.
 */
describe('coopbook saved batch names', () => {
  // Each list holds a row naming the missing batch first and one naming the
  // batch in the book, so dropping the wrong row or the whole list is caught;
  // `batchIds` narrows the book to the batches still in it.
  const savedFor = (sales, batchIds = ['batch-gone', batch.id]) => ({
    version: 1,
    farm: { name: 'Saved farm', currency: '₱' },
    batches: [batch],
    feedDeliveries: [],
    feedUsage: batchIds.map((batchId) => ({ id: 'usage-1', batchId, date: '2026-06-02', feedName: 'Hog grower', qty: 10 })),
    weights: batchIds.map((batchId) => ({ id: 'weight-1', batchId, date: '2026-06-02', count: 5, avgKg: 40 })),
    health: batchIds.map((batchId) => ({ id: 'health-1', batchId, date: '2026-06-02', kind: 'vaccination', detail: '', count: 5, cost: 100 })),
    sales,
    stockTakes: batchIds.map((batchId) => ({ id: 'take-1', batchId, date: '2026-06-02', counted: 4, reason: 'loss', bookHead: 4, delta: 0 })),
  });
  const sales = () => [
    sale({ id: 'sale-dangling', batchId: '', suppliedBy: 'batch-gone', date: '2026-06-05', qty: 2 }),
    sale({ id: 'sale-named-gone', batchId: 'batch-gone', suppliedBy: '', date: '2026-06-05', qty: 2 }),
    sale({ id: 'sale-kept', batchId: '', suppliedBy: batch.id, date: '2026-06-05', qty: 1 }),
  ];
  const checkPicks = (book) => {
    const rows = book.records().sales;
    expect(rows.find((row) => row.id === 'sale-dangling').suppliedBy).toBe('');
    // A sale that named the missing batch becomes a whole-farm sale, the same
    // way deleting that batch would have left it.
    expect(rows.find((row) => row.id === 'sale-named-gone').batchId).toBe('');
    expect(rows.find((row) => row.id === 'sale-kept').suppliedBy).toBe('batch-1');
    // Every sale stays on the book; only the names that cannot be honoured go.
    expect(rows).toHaveLength(3);
  };
  const checkRows = (book) => {
    const records = book.records();
    for (const list of ['weights', 'health', 'feedUsage', 'stockTakes']) {
      expect(records[list].map((row) => row.batchId)).toEqual([batch.id]);
    }
  };

  it('repairs records and sales that name a batch missing from this device', () => {
    legacyStorage.text = JSON.stringify(savedFor(sales()));
    const book = openBook();
    book.load(book.loadState());
    checkRows(book);
    checkPicks(book);
  });

  it('charges a sale that lost its batch to the oldest batches instead of dropping it', () => {
    const second = { ...batch, id: 'batch-2', label: 'Second batch' };
    const named = sale({ id: 'sale-named-gone', batchId: 'batch-gone', date: '2026-06-05', qty: 6 });
    legacyStorage.text = JSON.stringify({ ...savedFor([named]), batches: [batch, second] });
    const book = openBook();
    book.load(book.loadState());

    const rows = book.records().sales;
    expect(rows).toHaveLength(1);
    // The sale keeps the animals it took, so opening the book cannot quietly
    // lose six head from it; they come from the oldest batches instead.
    expect(rows[0].batchId).toBe('');
    expect(rows[0].qty).toBe(6);
    expect(book.saleSuppliers(rows[0])).toEqual([
      { batchId: batch.id, head: 5 },
      { batchId: 'batch-2', head: 1 },
    ]);
    expect([...book.wholeFarmAllocation()]).toEqual([
      [batch.id, 5],
      ['batch-2', 1],
    ]);
    expect(book.saleUnchargedHead(rows[0])).toBe(0);
    const first = book.batchStats(book.records().batches[0]);
    const older = book.batchStats(book.records().batches[1]);
    expect([first.sold, first.head, first.overSold]).toEqual([5, 0, 0]);
    expect([older.sold, older.head, older.overSold]).toEqual([1, 4, 0]);
  });

  it('writes the repaired book back only when something was repaired', () => {
    globalThis.coopbookWrites = [];
    legacyStorage.text = JSON.stringify(savedFor(sales()));
    const repaired = openBook();
    repaired.load(repaired.loadState());
    expect(globalThis.coopbookWrites).toHaveLength(1);
    const written = JSON.parse(globalThis.coopbookWrites[0]);
    expect(written.sales.find((row) => row.id === 'sale-dangling').suppliedBy).toBe('');
    expect(written.sales.find((row) => row.id === 'sale-named-gone').batchId).toBe('');

    // A book whose records all name batches in the book keeps its old save,
    // even though its rows still need numbering.
    globalThis.coopbookWrites = [];
    legacyStorage.text = JSON.stringify(
      savedFor([sale({ id: 'sale-kept', batchId: '', suppliedBy: batch.id, date: '2026-06-05' })], [
        batch.id,
      ]),
    );
    const clean = openBook();
    clean.load(clean.loadState());
    expect(clean.records().sales[0].suppliedBy).toBe('batch-1');
    expect(globalThis.coopbookWrites).toHaveLength(0);
  });

  it('repairs a book quietly when this device cannot write, and still warns on a real save', () => {
    globalThis.coopbookWrites = [];
    globalThis.coopbookAlerts = [];
    globalThis.coopbookStorageFull = true;
    // The full device is put back even when an expectation fails, so the next
    // test is not left opening a book on a device that cannot save.
    try {
      legacyStorage.text = JSON.stringify(savedFor(sales()));
      const book = openBook();
      book.load(book.loadState());

      // This device refused the repair, which the farmer never asked for, so
      // opening the book says nothing about it.
      expect(globalThis.coopbookWrites).toHaveLength(0);
      expect(globalThis.coopbookAlerts).toEqual([]);

      // Saving a batch is what the farmer asked for, so its failure is reported.
      expect(
        book.submitBatch(
          { species: 'pig', label: 'Later batch', breed: '', enclosure: '', count: 2, startedAt: '2026-06-02', notes: '' },
          '',
        ),
      ).toBeNull();
      expect(globalThis.coopbookAlerts).toHaveLength(1);
      expect(globalThis.coopbookAlerts[0]).toMatch(
        /^Records could not be saved on this device: storage is full$/,
      );
    } finally {
      globalThis.coopbookStorageFull = false;
    }
  });

  it('repairs records and sales that name a batch missing from a restored backup', async () => {
    const book = openBook();
    await book.restoreBackup({ text: async () => JSON.stringify(savedFor(sales())) });
    checkRows(book);
    checkPicks(book);
  });
});

/*
 * Books saved before the order field existed have no seq on their batches or
 * sales. Opening one, or restoring its backup, must number the rows in the
 * order they are stored, keep that order through a rename, and continue the
 * numbering with the next batch or sale added.
 */
describe('coopbook legacy records', () => {
  const legacySaved = () => ({
    version: 1,
    farm: { name: 'Old farm', currency: '₱' },
    batches: [
      {
        id: 'batch-zeta',
        species: 'pig',
        label: 'Zeta batch',
        breed: '',
        enclosure: '',
        count: 5,
        startedAt: '2026-06-01',
        notes: '',
      },
      {
        id: 'batch-alpha',
        species: 'pig',
        label: 'Alpha batch',
        breed: '',
        enclosure: '',
        count: 5,
        startedAt: '2026-06-01',
        notes: '',
      },
    ],
    feedDeliveries: [],
    feedUsage: [],
    weights: [],
    health: [],
    sales: [
      { id: 'sale-first', date: '2026-06-05', batchId: '', species: 'pig', kind: 'live', qty: 3, unit: 'head', unitPrice: 100, client: '', paid: 0 },
      { id: 'sale-second', date: '2026-06-05', batchId: '', species: 'pig', kind: 'live', qty: 3, unit: 'head', unitPrice: 100, client: '', paid: 0 },
    ],
    stockTakes: [],
  });

  function checkNumberedBook(book) {
    const records = book.records();
    // Stored order, not names: Zeta is saved first although Alpha sorts first.
    expect(records.batches.map((row) => [row.label, row.seq])).toEqual([
      ['Zeta batch', 1],
      ['Alpha batch', 2],
    ]);
    expect(records.sales.map((row) => [row.id, row.seq])).toEqual([
      ['sale-first', 1],
      ['sale-second', 2],
    ]);
    // The whole-farm sales are charged oldest batch first: the first takes
    // three head, the second the rest of that batch and one of the next.
    expect([...book.wholeFarmAllocation()]).toEqual([
      ['batch-zeta', 5],
      ['batch-alpha', 1],
    ]);
    // A rename cannot move the past sales: the order is the stored one.
    expect(
      book.submitBatch(
        { species: 'pig', label: 'Aardvark batch', breed: '', enclosure: '', count: 5, startedAt: '2026-06-01', notes: '' },
        'batch-alpha',
      ),
    ).toBeNull();
    expect([...book.wholeFarmAllocation()]).toEqual([
      ['batch-zeta', 5],
      ['batch-alpha', 1],
    ]);
    // The next records added continue the numbering these rows were given.
    expect(
      book.submitBatch({ species: 'pig', label: 'Later batch', breed: '', enclosure: '', count: 4, startedAt: '2026-06-02', notes: '' }, ''),
    ).toBeNull();
    expect(book.records().batches.find((row) => row.label === 'Later batch').seq).toBe(3);
    expect(book.submitSale(sale({ date: '2026-06-07', qty: 1, unit: 'head' }), '')).toBeNull();
    expect(book.records().sales.find((row) => row.date === '2026-06-07').seq).toBe(3);
  }

  it('numbers a book saved before the order field when it is opened', () => {
    legacyStorage.text = JSON.stringify(legacySaved());
    const book = openBook();
    book.load(book.loadState());
    checkNumberedBook(book);
  });

  it('numbers a backup saved before the order field when it is restored', async () => {
    const book = openBook();
    await book.restoreBackup({ text: async () => JSON.stringify(legacySaved()) });
    checkNumberedBook(book);
  });

  it('names the batches that supplied a whole-farm sale', () => {
    const second = { ...batch, id: 'batch-2', label: 'Second batch' };
    const wholeSale = sale({ id: 'sale-wf', batchId: '', date: '2026-06-05', qty: 7 });
    const book = bookWith([batch, second], [wholeSale]);

    expect(book.saleSuppliers(wholeSale)).toEqual([
      { batchId: 'batch-1', head: 5 },
      { batchId: 'batch-2', head: 2 },
    ]);
    expect(book.viewSales()).toContain('from Guard test batch 5 head, Second batch 2 head');
    // A sale that names its batch is not shared out, so it names no supplier.
    const named = sale({ id: 'sale-named', batchId: 'batch-1', date: '2026-06-02', qty: 1 });
    expect(bookWith([batch], [named]).saleSuppliers(named)).toEqual([]);
  });
});

/*
 * A whole-farm live sale takes its animals from the oldest batches by default,
 * but the farmer can name the batch that supplied them. That batch goes first
 * and the oldest ones make up any head it cannot cover.
 */
describe('coopbook whole-farm sale supplier', () => {
  const second = { ...batch, id: 'batch-2', label: 'Second batch' };

  it('charges a whole-farm sale to the batch the farmer picked first', () => {
    const picked = sale({ id: 'sale-picked', batchId: '', suppliedBy: 'batch-2', date: '2026-06-05', qty: 4 });
    const book = bookWith([batch, second], [picked]);

    expect(book.saleSuppliers(picked)).toEqual([{ batchId: 'batch-2', head: 4 }]);
    expect([...book.wholeFarmAllocation()]).toEqual([['batch-2', 4]]);
  });

  it('falls back to the oldest batch when the picked one is short', () => {
    const picked = sale({ id: 'sale-short', batchId: '', suppliedBy: 'batch-2', date: '2026-06-05', qty: 7 });
    const book = bookWith([batch, second], [picked]);

    expect(book.saleSuppliers(picked)).toEqual([
      { batchId: 'batch-2', head: 5 },
      { batchId: 'batch-1', head: 2 },
    ]);
  });

  it('keeps the oldest-first split when no batch is picked', () => {
    const plain = sale({ id: 'sale-plain', batchId: '', date: '2026-06-05', qty: 4 });
    const book = bookWith([batch, second], [plain]);

    expect(book.saleSuppliers(plain)).toEqual([{ batchId: 'batch-1', head: 4 }]);
    expect([...book.wholeFarmAllocation()]).toEqual([['batch-1', 4]]);
  });

  it('checks the picked supplying batch before saving', () => {
    const book = bookWith([batch]);
    const base = { date: '2026-06-05', batchId: '', species: 'pig', kind: 'live', qty: 2, unit: 'head', unitPrice: 100, client: '', paid: 0 };

    expect(book.submitSale({ ...base, suppliedBy: 'missing' }, '')).toBe(
      'The batch you picked to supply this sale no longer exists.',
    );
    const poultry = { ...batch, id: 'batch-poultry', species: 'poultry', label: 'Layers' };
    expect(bookWith([batch, poultry]).submitSale({ ...base, suppliedBy: 'batch-poultry' }, '')).toBe(
      'Layers is in Poultry, so it cannot supply a Piggery sale.',
    );
    expect(book.submitSale({ ...base, date: '2026-05-31', suppliedBy: batch.id }, '')).toMatch(
      /^Guard test batch started on .+2026, so it cannot have supplied a sale dated .+2026\.$/,
    );
    // A sale saved without a pick stores no supplier, so the oldest-first
    // default stays; one saved with a pick keeps it on the row.
    expect(book.submitSale({ ...base, suppliedBy: '' }, '')).toBeNull();
    expect(book.records().sales[0].suppliedBy).toBe('');
    expect(book.submitSale({ ...base, suppliedBy: batch.id }, '')).toBeNull();
    expect(book.records().sales[1].suppliedBy).toBe('batch-1');
  });
});
