/*
 * Coopbook — an offline farm record book for piggeries, poultry, cattle and goats.
 * Static app: no build step and no dependencies. Records live in this browser's
 * localStorage, and Settings exports or restores them as a JSON backup file.
 */

const STORAGE_KEY = 'coopbook.records.v1';

const SPECIES_KEYS = ['pig', 'poultry', 'cattle', 'goat'];

const SPECIES = {
  pig: {
    farm: 'Piggery',
    label: 'Pig',
    unit: 'head',
    young: 'piglet',
    pen: 'Pen',
    offers: ['live', 'meat'],
    breeds: ['Large White', 'Landrace', 'Duroc', 'Berkshire', 'Native pig'],
  },
  poultry: {
    farm: 'Poultry',
    label: 'Poultry',
    unit: 'bird',
    young: 'chick',
    pen: 'House',
    offers: ['live', 'meat', 'eggs'],
    breeds: ['Layer', 'Broiler', 'Native chicken', 'Duck'],
  },
  cattle: {
    farm: 'Cattle',
    label: 'Cattle',
    unit: 'head',
    young: 'calf',
    pen: 'Herd',
    offers: ['live', 'meat', 'milk'],
    breeds: ['Brahman', 'Native cattle', 'Angus cross', 'Holstein'],
  },
  goat: {
    farm: 'Goats',
    label: 'Goat',
    unit: 'head',
    young: 'kid',
    pen: 'Herd',
    offers: ['live', 'meat', 'milk'],
    breeds: ['Boer', 'Native goat', 'Kalahari Red', 'Anglo-Nubian'],
  },
};

const OFFERS = { live: 'Live animal', meat: 'Meat', eggs: 'Eggs', milk: 'Milk' };
const UNITS = ['head', 'kg', 'piece', 'tray', 'litre'];
const HEALTH_KINDS = [
  ['vaccination', 'Vaccination'],
  ['treatment', 'Treatment'],
  ['mortality', 'Mortality'],
];
const HEALTH_LABEL = Object.fromEntries(HEALTH_KINDS);
const STOCK_TAKE_REASONS = [
  ['mortality', 'Mortality'],
  ['loss', 'Loss (theft, predator, escape)'],
  ['adjustment', 'Adjustment'],
];
const STOCK_TAKE_LABEL = Object.fromEntries(STOCK_TAKE_REASONS);

let state = loadState();
let batchFilter = 'all';
let reportRange = 'month';

/* ------------------------------------------------------------------ state */

function emptyState() {
  return {
    version: 1,
    farm: { name: '', currency: '₱' },
    batches: [],
    feedDeliveries: [],
    feedUsage: [],
    weights: [],
    health: [],
    sales: [],
    stockTakes: [],
  };
}

function loadState() {
  const base = emptyState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return base;
    const batches = normalizeBatches(Array.isArray(saved.batches) ? saved.batches : []);
    const sales = Array.isArray(saved.sales) ? saved.sales : [];
    const book = {
      ...base,
      ...saved,
      farm: { ...base.farm, ...(saved.farm || {}) },
      batches,
      feedDeliveries: Array.isArray(saved.feedDeliveries) ? saved.feedDeliveries : [],
      feedUsage: Array.isArray(saved.feedUsage) ? saved.feedUsage : [],
      weights: Array.isArray(saved.weights) ? saved.weights : [],
      health: Array.isArray(saved.health) ? saved.health : [],
      sales: normalizeSales(sales),
      stockTakes: Array.isArray(saved.stockTakes) ? saved.stockTakes : [],
    };
    // A record that names a batch this device no longer has is dropped, the
    // same rows deleting the batch would have removed, and the repaired book is
    // written back quietly. A book that only needed row numbers is not saved.
    if (repairBatchNames(book)) saveState(book, true);
    return book;
  } catch {
    return base;
  }
}

/**
 * Save the book, or the one passed in while it is still being opened. A
 * repair written then is quiet, so a farmer who only opened the app is not
 * greeted with an error; a save they asked for still reports a failure.
 */
function saveState(book = state, quiet = false) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(book));
  } catch (error) {
    if (quiet) return;
    window.alert(`Records could not be saved on this device: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/* -------------------------------------------------------------- formatting */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function num(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '0';
  return number.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function money(value) {
  const number = Number(value) || 0;
  const sign = number < 0 ? '-' : '';
  const amount = Math.abs(number).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${state.farm.currency}${amount}`;
}

function today() {
  return isoDaysAgo(0);
}

function isoDaysAgo(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseDay(iso) {
  const [year, month, day] = String(iso || '').split('-').map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1);
}

function daysSince(iso) {
  if (!iso) return 0;
  return Math.max(0, Math.round((parseDay(today()) - parseDay(iso)) / 86400000));
}

function daysBetween(from, to) {
  return Math.round((parseDay(to) - parseDay(from)) / 86400000);
}

function shortDate(iso) {
  if (!iso) return '—';
  return parseDay(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function sum(rows, key) {
  return rows.reduce((total, row) => total + Number(row[key] || 0), 0);
}

function speciesOf(key) {
  return SPECIES[key] || SPECIES.pig;
}

/* ----------------------------------------------------------------- selectors */

function batchById(id) {
  return state.batches.find((batch) => batch.id === id);
}

function batchName(id) {
  const batch = batchById(id);
  return batch ? batch.label : 'Whole farm';
}

function mortalityCount(batchId) {
  return state.health
    .filter((event) => event.batchId === batchId && event.kind === 'mortality')
    .reduce((total, event) => total + Number(event.count || 0), 0);
}

/** Head a live sale took off the farm; kilograms become head through the weigh-in. */
function saleHead(sale) {
  if (!sale || sale.kind !== 'live') return 0;
  if (sale.unit === 'head') return Number(sale.qty || 0);
  if (sale.unit !== 'kg') return 0;
  const average = averageWeightOn(sale.batchId || '', sale.species, sale.date);
  return average > 0 ? Math.ceil(Number(sale.qty || 0) / average) : 0;
}

function liveHeadSold(batchId) {
  return state.sales
    .filter((sale) => sale.batchId === batchId && sale.kind === 'live')
    .reduce((total, sale) => total + saleHead(sale), 0);
}

/** Corrections from stock takes up to `date`, split by the reason recorded. */
function stockTakeTotals(batchId, date) {
  const upTo = (row) => !date || String(row.date || '') <= String(date);
  const totals = { mortality: 0, loss: 0, adjustment: 0 };
  for (const take of state.stockTakes) {
    if (take.batchId !== batchId || !upTo(take)) continue;
    const delta = Number(take.delta || 0);
    if (take.reason === 'mortality') totals.mortality += Math.max(0, -delta);
    else if (take.reason === 'loss') totals.loss += Math.max(0, -delta);
    else totals.adjustment += delta;
  }
  return totals;
}

// Head the book expects on a date, before clamping at zero. Deaths, losses,
// named live sales and stock takes dated after it do not come off, so a record
// written later cannot take animals away from a sale that predates it.
function bookHeadAt(batch, date) {
  const upTo = (row) => !date || String(row.date || '') <= String(date);
  const deaths = state.health
    .filter((event) => event.batchId === batch.id && event.kind === 'mortality' && upTo(event))
    .reduce((total, event) => total + Number(event.count || 0), 0);
  const sold = state.sales
    .filter((sale) => sale.batchId === batch.id && sale.kind === 'live' && upTo(sale))
    .reduce((total, sale) => total + saleHead(sale), 0);
  const takes = stockTakeTotals(batch.id, date);
  return Number(batch.count || 0) - deaths - takes.mortality - takes.loss - sold + takes.adjustment;
}

function stockHeadAt(batch, date) {
  return Math.max(0, bookHeadAt(batch, date));
}

/**
 * Head the book expects on `date`, before clamping at zero: the named sales,
 * deaths and stock takes up to that date, less the whole-farm head charged to
 * the batch by then. A stock take compares the count against this figure.
 */
function expectedHeadAt(batch, date) {
  const upTo = (row) => !date || String(row.date || '') <= String(date);
  const charged = allocateWholeFarmSales(state.sales.filter(upTo)).byBatch.get(batch.id) || 0;
  return bookHeadAt(batch, date) - charged;
}

/** Head a batch can give a sale dated `date`, after whole-farm head charged by then. */
function headForSale(batch, date) {
  return Math.max(0, expectedHeadAt(batch, date));
}

/** Latest average weight on or before `date` for a batch, or a species' batches. */
function averageWeightOn(batchId, species, date) {
  const ids = batchId ? [batchId] : speciesBatches(species).map((batch) => batch.id);
  const rows = state.weights
    .filter((row) => ids.includes(row.batchId) && (!date || String(row.date || '') <= String(date)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return rows.length ? Number(rows[0].avgKg || 0) : 0;
}

/** Head a live sale takes; kilograms become head through the weigh-in on its date. */
function liveSaleHead(values) {
  if (values.unit === 'head') return Number(values.qty || 0);
  const average = averageWeightOn(values.batchId || '', values.species, values.date);
  if (!(average > 0)) return null;
  return Math.ceil(Number(values.qty || 0) / average);
}

function speciesBatches(key) {
  return state.batches
    .filter((batch) => (SPECIES[batch.species] ? batch.species : 'pig') === key)
    .sort((a, b) => {
      const startedA = String(a.startedAt || '');
      const startedB = String(b.startedAt || '');
      if (startedA !== startedB) return startedA < startedB ? -1 : 1;
      // Batches started on the same day are ordered by the number they were
      // added in, not by name or by the random id each device gave them. A
      // rename therefore cannot move a past whole-farm sale to another batch.
      const seqA = Number(a.seq || 0);
      const seqB = Number(b.seq || 0);
      if (seqA !== seqB) return seqA - seqB;
      return String(a.id) < String(b.id) ? -1 : 1;
    });
}

/** Next number to stamp on a new sale, so the book keeps its own order. */
function nextSaleSeq() {
  return state.sales.reduce((max, row) => Math.max(max, Number(row.seq || 0)), 0) + 1;
}

/** Next number to stamp on a new batch, so the book keeps its own order. */
function nextBatchSeq() {
  return state.batches.reduce((max, row) => Math.max(max, Number(row.seq || 0)), 0) + 1;
}

/** Number rows saved before this field existed, in the order they are stored. */
function numberRows(rows) {
  let next = rows.reduce((max, row) => Math.max(max, Number(row.seq || 0)), 0);
  for (const row of rows) {
    if (!Number(row.seq)) row.seq = ++next;
  }
  return rows;
}

function normalizeBatches(batches) {
  return numberRows(batches);
}

/**
 * Repair the book where it names a batch that is not in it, as a backup
 * edited by hand or saved by an older version can: the weigh-ins, health
 * records, feed use and stock takes deleting that batch would have removed go,
 * and a sale that named it becomes a whole-farm sale, with any Supplied by
 * pick that named it falling back to the oldest-first split. Says whether
 * anything was repaired.
 */
function repairBatchNames(book) {
  const ids = new Set(book.batches.map((batch) => batch.id));
  let repaired = false;
  for (const rows of [book.weights, book.health, book.feedUsage, book.stockTakes]) {
    const kept = rows.filter((row) => ids.has(row.batchId));
    if (kept.length === rows.length) continue;
    rows.splice(0, rows.length, ...kept);
    repaired = true;
  }
  for (const sale of book.sales) {
    if (sale.batchId && !ids.has(sale.batchId)) {
      sale.batchId = '';
      repaired = true;
    }
    if (!sale.suppliedBy || ids.has(sale.suppliedBy)) continue;
    sale.suppliedBy = '';
    repaired = true;
  }
  return repaired;
}

function normalizeSales(sales) {
  return numberRows(sales);
}

/**
 * A live head sale with no batch still takes animals off the farm, so it is
 * charged to the oldest batches of the species it was sold as, and the head
 * those batches report goes down. A batch cannot supply a sale dated before it
 * started, and only the head it had on the sale date counts, so a death or a
 * sale written later cannot take from a sale that predates it; anything that
 * fits nowhere is left over and reported in `uncharged`. The batch the farmer
 * picked supplies its sale first and the rest comes from the oldest batches,
 * which is the default when nothing is picked. Each sale keeps the batches
 * that supplied it in `suppliers`, in that order.
 */
function allocateWholeFarmSales(sales) {
  const byBatch = new Map();
  const uncharged = new Map();
  const bySale = new Map();
  const suppliers = new Map();
  for (const key of SPECIES_KEYS) {
    const batches = speciesBatches(key);
    const used = new Map();
    const pending = sales
      .filter(
        (sale) =>
          !sale.batchId &&
          sale.kind === 'live' &&
          (sale.unit === 'head' || sale.unit === 'kg') &&
          (SPECIES[sale.species] ? sale.species : 'pig') === key,
      )
      .sort((a, b) => {
        const dateA = String(a.date || '');
        const dateB = String(b.date || '');
        if (dateA !== dateB) return dateA < dateB ? -1 : 1;
        // Sales recorded on the same date are charged in the order they were
        // added, so which one is left uncharged cannot depend on the ids.
        const seqA = Number(a.seq || 0);
        const seqB = Number(b.seq || 0);
        if (seqA !== seqB) return seqA - seqB;
        return String(a.id) < String(b.id) ? -1 : 1;
      });
    let left = 0;
    for (const sale of pending) {
      const date = String(sale.date || '');
      let need = saleHead(sale);
      const supplied = [];
      const preferred = batches.find((batch) => batch.id === sale.suppliedBy);
      const order = preferred ? [preferred, ...batches.filter((batch) => batch.id !== preferred.id)] : batches;
      for (const batch of order) {
        if (need <= 0) break;
        if (String(batch.startedAt || '') > date) continue;
        const free = Math.max(0, stockHeadAt(batch, date) - (used.get(batch.id) || 0));
        if (free <= 0) continue;
        const take = Math.min(need, free);
        used.set(batch.id, (used.get(batch.id) || 0) + take);
        byBatch.set(batch.id, (byBatch.get(batch.id) || 0) + take);
        supplied.push({ batchId: batch.id, head: take });
        need -= take;
      }
      if (supplied.length) suppliers.set(sale.id, supplied);
      left += need;
      if (need > 0) bySale.set(sale.id, need);
    }
    if (left > 0) uncharged.set(key, left);
  }
  return { byBatch, uncharged, bySale, suppliers };
}

/** Head of a whole-farm live sale that no batch had on its sale date. */
function saleUnchargedHead(sale) {
  if (!sale || sale.batchId || sale.kind !== 'live') return 0;
  if (sale.unit !== 'head' && sale.unit !== 'kg') return 0;
  return allocateWholeFarmSales(state.sales).bySale.get(sale.id) || 0;
}

function wholeFarmAllocation() {
  return allocateWholeFarmSales(state.sales).byBatch;
}

/**
 * Batches that gave the animals for a whole-farm live sale, the picked batch
 * first and the rest oldest first, so the sale can name them instead of the
 * oldest batch quietly absorbing it.
 */
function saleSuppliers(sale) {
  if (!sale || sale.batchId || sale.kind !== 'live') return [];
  if (sale.unit !== 'head' && sale.unit !== 'kg') return [];
  return allocateWholeFarmSales(state.sales).suppliers.get(sale.id) || [];
}

/** A whole-farm live sale row for `values`, so its split can be worked out before it is saved. */
function wholeFarmSaleRow(values, id, head) {
  return {
    id: id || '__new__',
    batchId: '',
    species: values.species,
    kind: 'live',
    unit: 'head',
    qty: head == null ? values.qty : head,
    date: values.date,
    suppliedBy: values.suppliedBy || '',
  };
}

/** Batches that would supply this whole-farm live sale, the picked one first. */
function saleSuppliersFor(values, id, head) {
  const others = state.sales.filter((sale) => sale.id !== id);
  const candidate = wholeFarmSaleRow(values, id, head);
  return allocateWholeFarmSales([...others, candidate]).suppliers.get(candidate.id) || [];
}

/**
 * Head of a live head sale that the species cannot cover on that date, worked
 * out by allocating every whole-farm sale again with this one included.
 */
function uncoveredWholeFarmHead(values, id, head) {
  const others = state.sales.filter((sale) => sale.id !== id);
  const before = allocateWholeFarmSales(others).uncharged.get(values.species) || 0;
  const after = allocateWholeFarmSales([...others, wholeFarmSaleRow(values, id, head)]).uncharged.get(values.species) || 0;
  return after - before;
}

/**
 * Shown under the Supplied by field: when the picked batch cannot give all the
 * head, the head that still comes from the oldest batches, so the farmer sees
 * the whole split before saving. A pick that covers the sale says nothing.
 */
function saleSupplyHint(values, id) {
  if (!suppliedByShown(values) || !values.suppliedBy) return '';
  const head = liveSaleHead(values);
  if (head == null) return '';
  const suppliers = saleSuppliersFor(values, id, head);
  const picked = suppliers.find((row) => row.batchId === values.suppliedBy);
  const rest = suppliers.reduce(
    (total, row) => total + (row.batchId === values.suppliedBy ? 0 : row.head),
    0,
  );
  if (rest <= 0) return '';
  return `${batchName(values.suppliedBy)} gives ${num(picked ? picked.head : 0, 0)} head, and ${num(rest, 0)} head still come${rest === 1 ? 's' : ''} from the oldest batches.`;
}

function batchStats(batch) {
  const takes = stockTakeTotals(batch.id);
  const deaths = mortalityCount(batch.id) + takes.mortality;
  const usage = state.feedUsage.filter((row) => row.batchId === batch.id);
  const feedKg = sum(usage, 'qty');
  const feedCost = usage.reduce((total, row) => total + Number(row.qty || 0) * feedCostOf(row.feedName), 0);
  const healthCost = state.health
    .filter((event) => event.batchId === batch.id)
    .reduce((total, event) => total + Number(event.cost || 0), 0);
  const weights = state.weights
    .filter((row) => row.batchId === batch.id)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const latest = weights[weights.length - 1];
  const first = weights[0];
  const adg =
    first && latest && weights.length > 1
      ? (Number(latest.avgKg) - Number(first.avgKg)) / Math.max(1, daysBetween(first.date, latest.date))
      : null;
  const sales = state.sales.filter((sale) => sale.batchId === batch.id);
  const income = sales.reduce((total, sale) => total + saleTotal(sale), 0);
  // Animals sold alive leave the batch, so they come off the head count too,
  // including the share of whole-farm sales charged to this batch.
  const sold = liveHeadSold(batch.id) + (wholeFarmAllocation().get(batch.id) || 0);
  const started = Number(batch.count || 0);
  const bookHead = started - deaths - takes.loss - sold + takes.adjustment;
  return {
    deaths,
    losses: takes.loss,
    sold,
    head: Math.max(0, bookHead),
    // A death written after the animals were sold can take a batch past zero.
    // The head still clamps at zero, so the shortfall is reported here instead
    // of disappearing, until a stock take adjusts the book.
    overSold: Math.max(0, -bookHead),
    feedKg,
    feedCost,
    healthCost,
    weights,
    latest,
    adg,
    income,
    paid: sum(sales, 'paid'),
    margin: income - feedCost - healthCost,
    age: daysSince(batch.startedAt),
  };
}

function totalsBySpecies() {
  const totals = {};
  for (const key of SPECIES_KEYS) totals[key] = { batches: 0, head: 0, deaths: 0, feedKg: 0, income: 0 };
  for (const batch of state.batches) {
    const key = SPECIES[batch.species] ? batch.species : 'pig';
    const stats = batchStats(batch);
    totals[key].batches += 1;
    totals[key].head += stats.head;
    totals[key].deaths += stats.deaths;
    totals[key].feedKg += stats.feedKg;
    totals[key].income += stats.income;
  }
  return totals;
}

function feedRows() {
  const map = new Map();
  for (const delivery of state.feedDeliveries) {
    const key = String(delivery.feedName || '').trim().toLowerCase();
    if (!key) continue;
    const row = map.get(key) || { name: String(delivery.feedName).trim(), delivered: 0, used: 0, cost: 0 };
    row.delivered += Number(delivery.qty || 0);
    row.cost += Number(delivery.cost || 0);
    map.set(key, row);
  }
  for (const usage of state.feedUsage) {
    const key = String(usage.feedName || '').trim().toLowerCase();
    if (!key) continue;
    const row = map.get(key) || { name: String(usage.feedName).trim(), delivered: 0, used: 0, cost: 0 };
    row.used += Number(usage.qty || 0);
    map.set(key, row);
  }
  return [...map.values()]
    .map((row) => {
      const onHand = row.delivered - row.used;
      const costPerKg = row.delivered > 0 ? row.cost / row.delivered : 0;
      return { ...row, onHand, costPerKg, value: onHand > 0 ? onHand * costPerKg : 0 };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function feedCostOf(name) {
  const key = String(name || '').trim().toLowerCase();
  const deliveries = state.feedDeliveries.filter((row) => String(row.feedName || '').trim().toLowerCase() === key);
  const qty = sum(deliveries, 'qty');
  return qty > 0 ? sum(deliveries, 'cost') / qty : 0;
}

function feedNames() {
  const names = new Set();
  for (const row of state.feedDeliveries) if (row.feedName) names.add(row.feedName);
  for (const row of state.feedUsage) if (row.feedName) names.add(row.feedName);
  return [...names].sort();
}

function saleTotal(sale) {
  return Number(sale.qty || 0) * Number(sale.unitPrice || 0);
}

function clientBalances() {
  const map = new Map();
  for (const sale of state.sales) {
    const client = String(sale.client || '').trim() || 'Walk-in';
    const row = map.get(client) || { client, total: 0, paid: 0, balance: 0 };
    row.total += saleTotal(sale);
    row.paid += Number(sale.paid || 0);
    row.balance = row.total - row.paid;
    map.set(client, row);
  }
  return [...map.values()]
    .filter((row) => row.balance > 0.004)
    .sort((a, b) => b.balance - a.balance);
}

function rangeStart(range) {
  if (range === 'all') return null;
  const date = new Date();
  if (range === '30') date.setDate(date.getDate() - 30);
  else if (range === 'year') date.setMonth(0, 1);
  else date.setDate(1);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function rangeTotals(range) {
  const from = rangeStart(range);
  const within = (iso) => !from || String(iso || '') >= from;
  const sales = state.sales.filter((sale) => within(sale.date));
  const income = sales.reduce((total, sale) => total + saleTotal(sale), 0);
  const paid = sum(sales, 'paid');
  const feedCost = state.feedDeliveries
    .filter((row) => within(row.date))
    .reduce((total, row) => total + Number(row.cost || 0), 0);
  const healthCost = state.health
    .filter((row) => within(row.date))
    .reduce((total, row) => total + Number(row.cost || 0), 0);
  const deaths = state.health
    .filter((row) => row.kind === 'mortality' && within(row.date))
    .reduce((total, row) => total + Number(row.count || 0), 0);
  return { income, paid, unpaid: income - paid, feedCost, healthCost, deaths, salesCount: sales.length, margin: income - feedCost - healthCost };
}

function recentActivity(limit) {
  const rows = [];
  for (const sale of state.sales) {
    rows.push({
      date: sale.date,
      html: `Sold ${num(sale.qty)} ${esc(sale.unit)} ${esc((OFFERS[sale.kind] || sale.kind).toLowerCase())} for ${money(saleTotal(sale))}${sale.client ? ` to ${esc(sale.client)}` : ''}`,
    });
  }
  for (const event of state.health) {
    rows.push({
      date: event.date,
      html: `${esc(HEALTH_LABEL[event.kind] || event.kind)} — ${esc(batchName(event.batchId))}${
        event.kind === 'mortality' ? ` (${num(event.count, 0)} died)` : ''
      }`,
    });
  }
  for (const row of state.weights) {
    rows.push({
      date: row.date,
      html: `Weigh-in — ${esc(batchName(row.batchId))} averaged ${num(row.avgKg, 2)} kg`,
    });
  }
  for (const row of state.feedDeliveries) {
    rows.push({ date: row.date, html: `${num(row.qty)} kg of ${esc(row.feedName)} delivered` });
  }
  for (const row of state.feedUsage) {
    rows.push({ date: row.date, html: `${num(row.qty)} kg of ${esc(row.feedName)} fed to ${esc(batchName(row.batchId))}` });
  }
  for (const batch of state.batches) {
    rows.push({
      date: batch.startedAt,
      html: `Batch ${esc(batch.label)} started with ${num(batch.count, 0)} ${esc(speciesOf(batch.species).unit === 'bird' ? 'birds' : 'head')}`,
    });
  }
  return rows
    .filter((row) => row.date)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, limit);
}

/* ---------------------------------------------------------------- html bits */

function kpi(label, value, note, tone = '') {
  return `<dl class="kpi"><dt>${esc(label)}</dt><dd class="${tone}">${value}</dd>${
    note ? `<p class="note">${note}</p>` : ''
  }</dl>`;
}

function emptyFarm() {
  return `<h2>Start your farm book</h2>
    <p class="muted">
      Add your first batch of pigs, poultry, cattle or goats. A batch holds the animals, feed, weigh-ins,
      health records and sales that follow it.
    </p>
    <div class="actions">
      <button data-action="add-batch">Add a batch</button>
      <button class="ghost" data-action="seed-sample">Load a sample farm (demo records)</button>
    </div>`;
}

function rowActions(kind, id) {
  return `<span class="row-actions"><button class="link" data-action="edit-record" data-kind="${kind}" data-id="${id}">Edit</button><button class="link danger" data-action="delete-record" data-kind="${kind}" data-id="${id}">Delete</button></span>`;
}

function recordList(rows, rowMarkup, emptyText) {
  if (!rows.length) return `<p class="muted">${esc(emptyText)}</p>`;
  return `<ul class="records">${rows.map(rowMarkup).join('')}</ul>`;
}

function batchCard(batch) {
  const stats = batchStats(batch);
  const species = speciesOf(batch.species);
  const latest = stats.latest ? `${num(stats.latest.avgKg, 2)} kg` : '—';
  const gain = stats.adg == null ? '—' : `${num(stats.adg, 3)} kg/day`;
  return `<article class="card batch">
    <header class="card-head">
      <div>
        <h3>${esc(batch.label)}</h3>
        <p>${esc(species.farm)} · ${esc(batch.breed || 'Breed not set')} · ${esc(species.pen)} ${esc(batch.enclosure || '—')}</p>
      </div>
      <span class="tag tag-${batch.species}">${esc(species.label)}</span>
    </header>
    <dl class="stats">
      <div><dt>Age</dt><dd>${num(stats.age, 0)} days</dd></div>
      <div><dt>${esc(species.unit === 'bird' ? 'Birds' : 'Head')}</dt><dd class="${stats.overSold ? 'neg' : ''}">${num(stats.head, 0)} of ${num(batch.count, 0)}</dd></div>
      <div><dt>Deaths</dt><dd>${num(stats.deaths, 0)}</dd></div>
      ${stats.losses ? `<div><dt>Losses</dt><dd>${num(stats.losses, 0)}</dd></div>` : ''}
      <div><dt>Sold live</dt><dd>${num(stats.sold, 0)}</dd></div>
      <div><dt>Feed used</dt><dd>${num(stats.feedKg)} kg</dd></div>
      <div><dt>Latest weight</dt><dd>${latest}</dd></div>
      <div><dt>Gain</dt><dd>${gain}</dd></div>
      <div><dt>Sales</dt><dd>${money(stats.income)}</dd></div>
      <div><dt>Margin</dt><dd class="${stats.margin >= 0 ? 'pos' : 'neg'}">${money(stats.margin)}</dd></div>
    </dl>
    ${stats.overSold
      ? `<p class="neg">Over by ${num(stats.overSold, 0)} ${esc(species.unit === 'bird' ? 'birds' : 'head')}: ${num(stats.deaths, 0)} died and ${num(stats.sold, 0)} were sold from a batch of ${num(batch.count, 0)}.</p>`
      : ''}
    <div class="actions">
      <button data-action="add-weight" data-batch="${batch.id}">Weigh-in</button>
      <button data-action="add-feed-usage" data-batch="${batch.id}">Feed used</button>
      <button data-action="add-health" data-batch="${batch.id}">Health</button>
      <button data-action="add-stock-take" data-batch="${batch.id}">Stock take</button>
      <button data-action="add-sale" data-batch="${batch.id}">Sale</button>
      <button class="ghost" data-action="edit-batch" data-id="${batch.id}">Edit</button>
      <button class="danger" data-action="delete-record" data-kind="batch" data-id="${batch.id}">Delete</button>
    </div>
  </article>`;
}

/* -------------------------------------------------------------------- views */

function viewDashboard() {
  if (state.batches.length === 0) {
    return `<section class="panel intro">${emptyFarm()}</section>`;
  }
  const totals = totalsBySpecies();
  const animals = SPECIES_KEYS.reduce((count, key) => count + totals[key].head, 0);
  const feed = feedRows();
  const feedStock = feed.reduce((total, row) => total + row.onHand, 0);
  const recent = rangeTotals('30');
  const outstanding = recent.unpaid;
  const activity = recentActivity(8);
  // The panel uses the same 30-day window as the totals above it, so a problem
  // fixed months ago stops asking for attention.
  const from = rangeStart('30');
  const within = (iso) => !from || String(iso || '') >= from;
  const attention = [];
  for (const batch of state.batches) {
    const stats = batchStats(batch);
    if (stats.overSold <= 0) continue;
    const moved = [
      ...state.health.filter((event) => event.batchId === batch.id),
      ...state.sales.filter((sale) => sale.batchId === batch.id),
    ].some((record) => within(record.date));
    if (!moved) continue;
    const unit = speciesOf(batch.species).unit === 'bird' ? 'birds' : 'head';
    attention.push(`<li><div><strong>${esc(batch.label)}</strong> is over by ${num(stats.overSold, 0)} ${unit}: ${num(stats.deaths, 0)} died and ${num(stats.sold, 0)} were sold from ${num(batch.count, 0)}.</div><div>${rowActions('batch', batch.id)}</div></li>`);
  }
  for (const sale of state.sales) {
    const head = saleUnchargedHead(sale);
    if (head <= 0 || !within(sale.date)) continue;
    attention.push(`<li><div><span class="tag tag-${sale.species}">${esc(speciesOf(sale.species).farm)}</span> ${num(head, 0)} head uncharged on a ${num(sale.qty)} ${esc(sale.unit)} sale <span class="muted">${esc(shortDate(sale.date))}</span></div><div>${rowActions('sale', sale.id)}</div></li>`);
  }
  const owing = new Map();
  for (const sale of state.sales.filter((row) => within(row.date))) {
    const client = String(sale.client || '').trim() || 'Walk-in';
    const row = owing.get(client) || { client, balance: 0 };
    row.balance += saleTotal(sale) - Number(sale.paid || 0);
    owing.set(client, row);
  }
  for (const row of [...owing.values()].filter((entry) => entry.balance > 0.004)) {
    attention.push(`<li><div>${esc(row.client)} still owes <span class="neg">${money(row.balance)}</span></div></li>`);
  }
  return `
    <section class="grid kpis">
      ${kpi('Animals on hand', num(animals, 0), `${state.batches.length} batch${state.batches.length === 1 ? '' : 'es'} in the book`)}
      ${kpi('Feed on hand', `${num(feedStock)} kg`, feed.length ? `${feed.length} kind${feed.length === 1 ? '' : 's'} of feed` : 'No feed stock')}
      ${kpi('Deaths (30 days)', num(recent.deaths, 0), 'All livestock groups')}
      ${kpi('Sales (30 days)', money(recent.income), `${recent.salesCount} sale${recent.salesCount === 1 ? '' : 's'}`)}
      ${kpi('Margin (30 days)', money(recent.margin), 'Sales less feed bought and health', recent.margin >= 0 ? 'pos' : 'neg')}
      ${kpi('Unpaid by clients', money(outstanding), 'Across sales in the last 30 days')}
    </section>
    <section class="panel">
      <h2>Needs attention (last 30 days)</h2>
      ${attention.length
        ? `<ul class="records">${attention.join('')}</ul>`
        : `<p class="muted">Nothing needs attention in the last 30 days: no over-sold batches, no sales with uncharged animals and no unpaid clients.</p>`}
    </section>
    <section class="panel">
      <h2>Livestock</h2>
      <table class="table">
        <thead><tr><th>Group</th><th class="num">Batches</th><th class="num">On hand</th><th class="num">Deaths</th><th class="num">Feed used</th><th class="num">Sales</th></tr></thead>
        <tbody>${SPECIES_KEYS.map((key) => {
          const row = totals[key];
          return `<tr><th class="species-${key}">${esc(SPECIES[key].farm)}</th><td class="num">${num(row.batches, 0)}</td><td class="num">${num(row.head, 0)}</td><td class="num">${num(row.deaths, 0)}</td><td class="num">${num(row.feedKg)} kg</td><td class="num">${money(row.income)}</td></tr>`;
        }).join('')}</tbody>
      </table>
      ${feed.length ? `<p class="muted">Feed stock: ${feed.map((row) => `${esc(row.name)} ${num(row.onHand)} kg`).join(' · ')}</p>` : ''}
    </section>
    <section class="panel">
      <h2>Recent activity</h2>
      ${activity.length
        ? `<ul class="activity">${activity.map((row) => `<li><time>${esc(shortDate(row.date))}</time><span>${row.html}</span></li>`).join('')}</ul>`
        : `<p class="muted">Nothing recorded yet.</p>`}
    </section>`;
}

function viewBatches() {
  const chips = ['all', ...SPECIES_KEYS]
    .map((key) => `<button class="chip${batchFilter === key ? ' is-active' : ''}" data-action="filter-batches" data-species="${key}">${key === 'all' ? 'All livestock' : esc(SPECIES[key].farm)}</button>`)
    .join('');
  const list = state.batches
    .filter((batch) => batchFilter === 'all' || batch.species === batchFilter)
    .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  return `<section class="panel">
    <div class="panel-head"><h2>Batches</h2><button data-action="add-batch">Add batch</button></div>
    <div class="chips">${chips}</div>
    ${state.batches.length === 0
      ? `<div class="intro">${emptyFarm()}</div>`
      : list.length
        ? `<div class="cards">${list.map(batchCard).join('')}</div>`
        : `<p class="muted">No batches in this group yet.</p>`}
  </section>`;
}

function viewFeed() {
  const rows = feedRows();
  const deliveries = [...state.feedDeliveries].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const usage = [...state.feedUsage].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return `
    <section class="panel">
      <div class="panel-head">
        <h2>Feed</h2>
        <div class="actions-inline">
          <button data-action="add-feed-delivery">Add delivery</button>
          <button class="ghost" data-action="add-feed-usage">Record use</button>
        </div>
      </div>
      ${rows.length
        ? `<table class="table">
            <thead><tr><th>Feed</th><th class="num">Delivered</th><th class="num">Used</th><th class="num">On hand</th><th class="num">Cost per kg</th><th class="num">Stock value</th></tr></thead>
            <tbody>${rows.map((row) => `<tr><th>${esc(row.name)}</th><td class="num">${num(row.delivered)} kg</td><td class="num">${num(row.used)} kg</td><td class="num ${row.onHand <= 0 ? 'neg' : ''}">${num(row.onHand)} kg</td><td class="num">${money(row.costPerKg)}</td><td class="num">${money(row.value)}</td></tr>`).join('')}</tbody>
          </table>`
        : `<p class="muted">No feed yet. Record a delivery when feed arrives, then record the daily use per batch.</p>`}
    </section>
    <section class="panel">
      <h2>Deliveries</h2>
      ${recordList(deliveries, (row) => `<li><div><strong>${esc(row.feedName)}</strong> · ${num(row.qty)} kg <span class="muted">${esc(shortDate(row.date))}</span></div><div>${money(row.cost)}${rowActions('delivery', row.id)}</div></li>`, 'No deliveries recorded yet.')}
    </section>
    <section class="panel">
      <h2>Use per batch</h2>
      ${recordList(usage, (row) => `<li><div><strong>${esc(row.feedName)}</strong> · ${num(row.qty)} kg → ${esc(batchName(row.batchId))} <span class="muted">${esc(shortDate(row.date))}</span></div><div>${money(Number(row.qty || 0) * feedCostOf(row.feedName))}${rowActions('usage', row.id)}</div></li>`, 'No feed use recorded yet.')}
    </section>`;
}

function viewGrowth() {
  const weighIns = [...state.weights].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const rows = state.batches.map((batch) => ({ batch, stats: batchStats(batch) }));
  return `
    <section class="panel">
      <div class="panel-head"><h2>Growth</h2><button data-action="add-weight">Add weigh-in</button></div>
      ${state.batches.length === 0
        ? `<p class="muted">Add a batch before weighing animals.</p>`
        : `<table class="table">
            <thead><tr><th>Batch</th><th class="num">Weigh-ins</th><th class="num">First average</th><th class="num">Latest average</th><th class="num">Per day</th></tr></thead>
            <tbody>${rows.map(({ batch, stats }) => {
              const first = stats.weights[0];
              return `<tr><th>${esc(batch.label)}</th><td class="num">${num(stats.weights.length, 0)}</td><td class="num">${first ? `${num(first.avgKg, 2)} kg` : '—'}</td><td class="num">${stats.latest ? `${num(stats.latest.avgKg, 2)} kg` : '—'}</td><td class="num">${stats.adg == null ? '—' : `${num(stats.adg, 3)} kg`}</td></tr>`;
            }).join('')}</tbody>
          </table>`}
    </section>
    <section class="panel">
      <h2>Weigh-ins</h2>
      ${recordList(weighIns, (row) => `<li><div><strong>${esc(batchName(row.batchId))}</strong> · ${num(row.count, 0)} animals at ${num(row.avgKg, 2)} kg average <span class="muted">${esc(shortDate(row.date))}</span></div><div>${rowActions('weight', row.id)}</div></li>`, 'No weigh-ins yet. Weigh a sample every week or two to see growth.')}
    </section>`;
}

function viewHealth() {
  const events = [...state.health].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const takes = [...state.stockTakes].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return `
    <section class="panel">
      <div class="panel-head"><h2>Health</h2><button data-action="add-health">Add health record</button></div>
      ${state.batches.length === 0
        ? `<p class="muted">Add a batch before recording vaccinations, treatments or deaths.</p>`
        : `<table class="table">
            <thead><tr><th>Batch</th><th class="num">Started with</th><th class="num">Deaths</th><th class="num">Mortality</th><th class="num">Health cost</th></tr></thead>
            <tbody>${state.batches.map((batch) => {
              const stats = batchStats(batch);
              const rate = Number(batch.count || 0) > 0 ? (stats.deaths / Number(batch.count)) * 100 : 0;
              return `<tr><th>${esc(batch.label)}</th><td class="num">${num(batch.count, 0)}</td><td class="num">${num(stats.deaths, 0)}</td><td class="num">${num(rate, 1)}%</td><td class="num">${money(stats.healthCost)}</td></tr>`;
            }).join('')}</tbody>
          </table>`}
    </section>
    <section class="panel">
      <h2>Records</h2>
      ${recordList(events, (row) => `<li><div><strong>${esc(HEALTH_LABEL[row.kind] || row.kind)}</strong> · ${esc(batchName(row.batchId))}${row.detail ? ` · ${esc(row.detail)}` : ''} <span class="muted">${esc(shortDate(row.date))}</span></div><div>${row.kind === 'mortality' ? `${num(row.count, 0)} died` : `${num(row.count, 0)} animals · ${money(row.cost)}`}${rowActions('health', row.id)}</div></li>`, 'No health records yet.')}
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Stock takes</h2><button data-action="add-stock-take">Count animals</button></div>
      ${recordList(takes, (row) => `<li><div><strong>${esc(batchName(row.batchId))}</strong> · counted ${num(row.counted, 0)}, book said ${num(row.bookHead, 0)} · ${esc(STOCK_TAKE_LABEL[row.reason] || row.reason)} <span class="muted">${esc(shortDate(row.date))}</span></div><div class="${row.delta < 0 ? 'neg' : 'pos'}">${row.delta > 0 ? '+' : ''}${num(row.delta, 0)}<span class="row-actions"><button class="link danger" data-action="delete-record" data-kind="stock-take" data-id="${row.id}">Delete</button></span></div></li>`, 'No stock takes yet. Count a batch to correct the book when the numbers drift.')}
    </section>`;
}

function viewSales() {
  const sales = [...state.sales].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const balances = clientBalances();
  return `
    <section class="panel">
      <div class="panel-head"><h2>Sales</h2><button data-action="add-sale">Add sale</button></div>
      ${recordList(sales, (sale) => {
        const total = saleTotal(sale);
        const balance = total - Number(sale.paid || 0);
        const uncharged = saleUnchargedHead(sale);
        const supplied = saleSuppliers(sale);
        return `<li><div><span class="tag tag-${sale.species}">${esc(speciesOf(sale.species).farm)}</span> ${esc(OFFERS[sale.kind] || sale.kind)} · ${num(sale.qty)} ${esc(sale.unit)} at ${money(sale.unitPrice)} <span class="muted">${esc(shortDate(sale.date))}${sale.client ? ` · ${esc(sale.client)}` : ''}</span>${uncharged ? ` <span class="neg">${num(uncharged, 0)} head uncharged</span>` : ''}${supplied.length ? ` <span class="muted">from ${supplied.map((row) => `${esc(batchName(row.batchId))} ${num(row.head, 0)} head`).join(', ')}</span>` : ''}</div><div>${money(total)} <span class="${balance > 0.004 ? 'neg' : 'muted'}">${balance > 0.004 ? `${money(balance)} unpaid` : 'paid'}</span>${rowActions('sale', sale.id)}</div></li>`;
      }, 'No sales yet.')}
    </section>
    <section class="panel">
      <h2>Clients still to pay</h2>
      ${balances.length
        ? `<table class="table"><thead><tr><th>Client</th><th class="num">Sales</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead><tbody>${balances.map((row) => `<tr><th>${esc(row.client)}</th><td class="num">${money(row.total)}</td><td class="num">${money(row.paid)}</td><td class="num neg">${money(row.balance)}</td></tr>`).join('')}</tbody></table>`
        : `<p class="muted">Every sale is fully paid.</p>`}
    </section>`;
}

function viewReports() {
  const ranged = rangeTotals(reportRange);
  const chips = [['month', 'This month'], ['30', 'Last 30 days'], ['year', 'This year'], ['all', 'All time']]
    .map(([value, label]) => `<button class="chip${reportRange === value ? ' is-active' : ''}" data-action="report-range" data-range="${value}">${label}</button>`)
    .join('');
  const rows = state.batches.map((batch) => ({ batch, stats: batchStats(batch) }));
  return `
    <section class="panel">
      <div class="panel-head"><h2>Reports</h2></div>
      <div class="chips">${chips}</div>
      <div class="grid kpis">
        ${kpi('Sales', money(ranged.income), `${ranged.salesCount} sale${ranged.salesCount === 1 ? '' : 's'}`)}
        ${kpi('Collected', money(ranged.paid), `${money(ranged.unpaid)} still unpaid`)}
        ${kpi('Feed bought', money(ranged.feedCost), 'Cash spent on feed')}
        ${kpi('Health cost', money(ranged.healthCost), 'Vaccinations and treatments')}
        ${kpi('Margin', money(ranged.margin), 'Sales less feed and health', ranged.margin >= 0 ? 'pos' : 'neg')}
        ${kpi('Deaths', num(ranged.deaths, 0), 'In this period')}
      </div>
    </section>
    <section class="panel">
      <h2>Each batch, all records</h2>
      ${rows.length
        ? `<table class="table"><thead><tr><th>Batch</th><th class="num">On hand</th><th class="num">Feed cost</th><th class="num">Health cost</th><th class="num">Sales</th><th class="num">Margin</th></tr></thead><tbody>${rows.map(({ batch, stats }) => `<tr><th>${esc(batch.label)}</th><td class="num">${num(stats.head, 0)}</td><td class="num">${money(stats.feedCost)}</td><td class="num">${money(stats.healthCost)}</td><td class="num">${money(stats.income)}</td><td class="num ${stats.margin >= 0 ? 'pos' : 'neg'}">${money(stats.margin)}</td></tr>`).join('')}</tbody></table>`
        : `<p class="muted">Add a batch to see per-batch figures.</p>`}
    </section>`;
}

function viewSettings() {
  const counts = [
    ['Batches', state.batches.length],
    ['Feed deliveries', state.feedDeliveries.length],
    ['Feed use records', state.feedUsage.length],
    ['Weigh-ins', state.weights.length],
    ['Health records', state.health.length],
    ['Sales', state.sales.length],
  ];
  return `
    <section class="panel">
      <h2>Farm</h2>
      <form id="farm-form" class="inline-form">
        <label>Farm name<input name="name" value="${esc(state.farm.name)}" placeholder="e.g. Cruz Piggery" maxlength="60" /></label>
        <label>Currency<input name="currency" value="${esc(state.farm.currency)}" maxlength="4" /></label>
        <button type="submit">Save</button>
      </form>
    </section>
    <section class="panel">
      <h2>Backups</h2>
      <p class="muted">Records stay in this browser until you keep a backup somewhere else. A backup is a plain JSON file, so it can live in Google Drive, iCloud Drive or any folder you choose. Restoring a backup replaces what is on this device.</p>
      <div class="actions">
        <button data-action="export-backup">Download backup</button>
        ${canExportBackupToCloud() ? '<button class="ghost" data-action="export-backup-cloud">Save to cloud drive</button>' : ''}
        <button class="ghost" data-action="import-backup">Restore from file or drive</button>
        <button class="danger" data-action="reset">Erase all records</button>
      </div>
      <p class="muted">
        ${canExportBackupToCloud()
          ? 'Saving to a cloud drive opens the phone share sheet or the computer save dialog, where Google Drive, iCloud Drive and other file providers appear. Restore opens the same picker, so a backup saved there comes straight back.'
          : 'Restore opens this device file picker, so a backup kept in Google Drive or iCloud Drive can still be read back.'}
      </p>
    </section>
    <section class="panel">
      <h2>About</h2>
      <div class="actions">
        <button class="ghost" data-action="release-notes">Release notes</button>
      </div>
      <p class="muted">What changed in each Coopbook version. It opens in this app, so it reads offline too.</p>
    </section>
    <section class="panel">
      <h2>In this book</h2>
      <table class="table"><tbody>${counts.map(([label, count]) => `<tr><th>${esc(label)}</th><td class="num">${num(count, 0)}</td></tr>`).join('')}</tbody></table>
    </section>`;
}

function viewFor(name) {
  switch (name) {
    case 'batches':
      return viewBatches();
    case 'feed':
      return viewFeed();
    case 'growth':
      return viewGrowth();
    case 'health':
      return viewHealth();
    case 'sales':
      return viewSales();
    case 'reports':
      return viewReports();
    case 'settings':
      return viewSettings();
    default:
      return viewDashboard();
  }
}

/* ------------------------------------------------------------------ modals */

/**
 * Fields that belong to only some choices, such as the batch that supplied a
 * whole-farm sale, show and hide with them; the same rule renders the form and
 * keeps it in step while the farmer changes a choice.
 */
function fieldShown(field, values) {
  return !field.when || Boolean(field.when(values));
}

/** A select can build its list from the choices made so far, e.g. the species. */
function optionsOf(field, values) {
  return typeof field.options === 'function' ? field.options(values) : field.options || [];
}

/**
 * Options of a select, with the saved choice kept when it is still offered and
 * the first option, such as the automatic split, chosen when it is not.
 */
function optionsHtml(field, values, current = '') {
  const options = optionsOf(field, values);
  const offered = options.some((option) => String(option.value) === String(current));
  const chosen = String(offered ? current : options[0] ? options[0].value : '');
  return options
    .map((option) => `<option value="${esc(option.value)}"${String(option.value) === chosen ? ' selected' : ''}>${esc(option.label)}</option>`)
    .join('');
}

function fieldHtml(field, value, values) {
  const id = `field-${field.name}`;
  const current = value ?? field.value ?? '';
  values = values || {};
  const required = field.required ? ' required' : '';
  const hidden = fieldShown(field, values) ? '' : ' hidden';
  if (field.type === 'select') {
    // A field can carry a note under its control, such as the head a picked
    // batch leaves to the oldest batches. It sits under the field but outside
    // its label, so reading it does not open the picker.
    const note = typeof field.hint === 'function' ? field.hint(values) || '' : '';
    const hint = typeof field.hint === 'function'
      ? `<span class="field-hint"${note ? '' : ' hidden'}>${esc(note)}</span>`
      : '';
    return `<label for="${id}"${hidden}>${esc(field.label)}<select id="${id}" name="${field.name}"${required}>${optionsHtml(field, values, current)}</select></label>${hint}`;
  }
  if (field.type === 'textarea') {
    return `<label for="${id}"${hidden}>${esc(field.label)}<textarea id="${id}" name="${field.name}" rows="2">${esc(current)}</textarea></label>`;
  }
  const list = field.suggestions && field.suggestions.length ? ` list="${id}-options"` : '';
  const datalist =
    field.suggestions && field.suggestions.length
      ? `<datalist id="${id}-options">${field.suggestions.map((item) => `<option value="${esc(item)}"></option>`).join('')}</datalist>`
      : '';
  const attributes = [
    field.min != null ? `min="${field.min}"` : '',
    field.step ? `step="${field.step}"` : '',
    field.placeholder ? `placeholder="${esc(field.placeholder)}"` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return `<label for="${id}"${hidden}>${esc(field.label)}<input id="${id}" name="${field.name}" type="${field.type || 'text'}" value="${esc(current)}"${attributes ? ` ${attributes}` : ''}${list}${required} />${datalist}</label>`;
}

function openForm({ title, fields, values = {}, submitLabel = 'Save', onSubmit, hint }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-backdrop">
    <form class="modal" id="record-form">
      <h2>${esc(title)}</h2>
      <div class="fields">${fields.map((field) => fieldHtml(field, values[field.name], values)).join('')}</div>
      ${hint ? '<p class="form-hint" hidden></p>' : ''}
      <p class="form-error" hidden></p>
      <div class="modal-actions">
        <button type="button" class="ghost" data-action="close-form">Cancel</button>
        <button type="submit">${esc(submitLabel)}</button>
      </div>
    </form>
  </div>`;
  const form = root.querySelector('#record-form');
  const backdrop = root.querySelector('.modal-backdrop');
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) closeForm();
  });
  const readValues = () => {
    const data = {};
    for (const field of fields) {
      const input = form.elements.namedItem(field.name);
      const raw = input ? input.value : '';
      data[field.name] = field.type === 'number' ? Number(raw || 0) : String(raw).trim();
    }
    return data;
  };
  // A field can belong to only some choices, such as the batch that supplied
  // a whole-farm live sale, so it appears and disappears with the rest, and a
  // list that depends on a choice, such as the batches in the livestock group
  // being sold, is rebuilt around the pick already made.
  const syncFields = () => {
    const data = readValues();
    for (const field of fields) {
      const input = form.elements.namedItem(field.name);
      const label = input && input.closest('label');
      if (field.when && label) label.hidden = !fieldShown(field, data);
      if (input && input.tagName === 'SELECT' && typeof field.options === 'function') {
        input.innerHTML = optionsHtml(field, data, input.value);
      }
      if (label && typeof field.hint === 'function') {
        const next = label.nextElementSibling;
        const note = next && next.classList.contains('field-hint') ? next : null;
        if (note) {
          const text = field.hint(data) || '';
          note.textContent = text;
          note.hidden = !text;
        }
      }
    }
  };
  form.addEventListener('input', syncFields);
  form.addEventListener('change', syncFields);
  // Forms that pass a hint show it under the fields and keep it in step with
  // the batch and date being chosen, so the numbers are known before saving.
  const refreshHint = () => {
    const note = form.querySelector('.form-hint');
    if (!note) return;
    const text = hint(readValues());
    note.textContent = text || '';
    note.hidden = !text;
  };
  if (hint) {
    form.addEventListener('input', refreshHint);
    form.addEventListener('change', refreshHint);
    refreshHint();
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = readValues();
    const error = onSubmit(data);
    if (error) {
      const note = form.querySelector('.form-error');
      note.textContent = error;
      note.hidden = false;
      return;
    }
    closeForm();
  });
  const first = form.querySelector('input, select, textarea');
  if (first) first.focus();
}

function closeForm() {
  document.getElementById('modal-root').innerHTML = '';
}

/**
 * The release notes as text: the bundled copy when the single file runs inside
 * the APK, otherwise the RELEASE-NOTES.md the site serves next to the app.
 */
async function releaseNotesText() {
  const bundled = document.getElementById('release-notes-source');
  if (bundled && bundled.textContent.trim()) return bundled.textContent;
  const response = await fetch('RELEASE-NOTES.md', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

/** The headings and paragraphs of the release notes, escaped for the modal. */
function releaseNotesHtml(text) {
  return text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const heading = /^(#{1,6})\s+(.+)$/.exec(block);
      if (!heading) return `<p>${esc(block.replace(/\s*\n\s*/g, ' '))}</p>`;
      // The dialog already says "Release notes", so the document title is skipped.
      if (heading[1].length === 1) return '';
      const level = Math.min(heading[1].length + 1, 4);
      return `<h${level}>${esc(heading[2])}</h${level}>`;
    })
    .join('');
}

/** Shows the release notes over the app, so a farmer can read them on the phone. */
async function openReleaseNotes() {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-backdrop">
    <div class="modal">
      <h2>Release notes</h2>
      <div id="release-notes-body"><p class="muted">Loading…</p></div>
      <div class="modal-actions"><button data-action="close-form">Close</button></div>
    </div>
  </div>`;
  const backdrop = root.querySelector('.modal-backdrop');
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) closeForm();
  });
  const body = document.getElementById('release-notes-body');
  try {
    body.innerHTML = releaseNotesHtml(await releaseNotesText());
  } catch (error) {
    body.innerHTML =
      '<p class="muted">Could not load the release notes. Open Coopbook once with internet, then try again.</p>';
  }
}

/* ---------------------------------------------------------------- handlers */

function addOrUpdate(listName, id, values) {
  const list = state[listName];
  const existing = id ? list.find((row) => row.id === id) : null;
  if (existing) Object.assign(existing, values);
  else list.push({ id: uid(), ...values });
  saveState();
  render();
}

function batchOptions(includeEmpty = true) {
  const options = state.batches.map((batch) => ({ value: batch.id, label: `${batch.label} — ${speciesOf(batch.species).farm}` }));
  return includeEmpty ? [{ value: '', label: 'No batch (whole farm)' }, ...options] : options;
}

/**
 * Batches a whole-farm live sale can name as the ones that supplied it. Only
 * the livestock group being sold is offered, oldest first, so a batch from
 * another group is never picked and then refused when the sale is saved. Each
 * name carries the head it can give on the sale date, after the whole-farm head
 * already charged to it, so the farmer can pick a batch that has enough
 * animals; a batch started after that date shows none, as it cannot supply it,
 * and the sale being edited does not count against itself.
 */
function supplierOptions(species = '', date = '', id = '') {
  const on = date || today();
  // The whole-farm head already charged is worked out once for every label,
  // not reallocated per batch, and the sale being edited is left out so its
  // own animals still count as free, the way the split note reads it.
  const upTo = (sale) => String(sale.date || '') <= String(on);
  const charged = allocateWholeFarmSales(
    state.sales.filter((sale) => upTo(sale) && sale.id !== id),
  ).byBatch;
  return [
    { value: '', label: 'Oldest batches first (automatic)' },
    ...speciesBatches(SPECIES[species] ? species : 'pig').map((batch) => {
      const unit = speciesOf(batch.species).unit === 'bird' ? 'birds' : 'head';
      const free =
        String(batch.startedAt || '') > on
          ? 0
          : Math.max(0, bookHeadAt(batch, on) - (charged.get(batch.id) || 0));
      return { value: batch.id, label: `${batch.label} — ${num(free, 0)} ${unit}` };
    }),
  ];
}

/**
 * Only a whole-farm live sale is charged across batches, so only it can name
 * the batch that supplied the animals; a named batch, eggs, meat or milk sold
 * whole-farm come off the book another way, so the field hides.
 */
function suppliedByShown(values) {
  return values.kind === 'live' && !values.batchId && (values.unit === 'head' || values.unit === 'kg');
}

/**
 * Fields of the sale form. The supplying batch lists only the batches in the
 * livestock group being sold, so the list follows the species picked.
 */
function saleFormFields(id = '') {
  return [
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'batchId', label: 'Batch', type: 'select', options: batchOptions() },
    {
      name: 'suppliedBy',
      label: 'Supplied by',
      type: 'select',
      options: (values) => supplierOptions(values.species, values.date, id),
      when: suppliedByShown,
      hint: (values) => saleSupplyHint(values, id),
    },
    { name: 'species', label: 'Livestock group', type: 'select', options: SPECIES_KEYS.map((key) => ({ value: key, label: SPECIES[key].farm })) },
    { name: 'kind', label: 'Sold as', type: 'select', options: Object.entries(OFFERS).map(([value, label]) => ({ value, label })) },
    { name: 'qty', label: 'Quantity', type: 'number', min: 0, step: '0.01', required: true },
    { name: 'unit', label: 'Unit', type: 'select', options: UNITS.map((unit) => ({ value: unit, label: unit })) },
    { name: 'unitPrice', label: 'Price per unit', type: 'number', min: 0, step: '0.01', required: true },
    { name: 'client', label: 'Client', type: 'text', placeholder: 'Leave empty for a walk-in sale' },
    { name: 'paid', label: 'Amount paid now', type: 'number', min: 0, step: '0.01' },
  ];
}

function openBatchForm(batch) {
  openForm({
    title: batch ? 'Edit batch' : 'Add a batch',
    submitLabel: batch ? 'Save batch' : 'Add batch',
    values: batch || { species: 'pig', label: '', breed: '', count: '', enclosure: '', startedAt: today(), notes: '' },
    fields: [
      { name: 'species', label: 'Livestock group', type: 'select', options: SPECIES_KEYS.map((key) => ({ value: key, label: SPECIES[key].farm })) },
      { name: 'label', label: 'Batch name', type: 'text', required: true, placeholder: 'e.g. Piglets June' },
      { name: 'breed', label: 'Breed', type: 'text', suggestions: SPECIES_KEYS.flatMap((key) => SPECIES[key].breeds) },
      { name: 'count', label: 'Animals in the batch', type: 'number', min: 1, step: '1', required: true },
      { name: 'enclosure', label: 'Pen / house / herd', type: 'text', placeholder: 'e.g. Pen 2' },
      { name: 'startedAt', label: 'Started', type: 'date', required: true },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: (values) => submitBatch(values, batch ? batch.id : ''),
  });
}

function openFeedDeliveryForm(record) {
  openForm({
    title: record ? 'Edit feed delivery' : 'Add feed delivery',
    submitLabel: record ? 'Save delivery' : 'Add delivery',
    values: record || { date: today(), feedName: '', qty: '', cost: '' },
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'feedName', label: 'Feed', type: 'text', required: true, placeholder: 'e.g. Hog grower', suggestions: feedNames() },
      { name: 'qty', label: 'Quantity (kg)', type: 'number', min: 0, step: '0.1', required: true },
      { name: 'cost', label: 'Total cost', type: 'number', min: 0, step: '0.01' },
    ],
    onSubmit: (values) => submitDelivery(values, record ? record.id : ''),
  });
}

function openFeedUsageForm(batchId, record) {
  openForm({
    title: record ? 'Edit feed use' : 'Record feed use',
    submitLabel: record ? 'Save use' : 'Record use',
    values: record || { date: today(), batchId: batchId || '', feedName: '', qty: '' },
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'batchId', label: 'Fed to', type: 'select', options: batchOptions(), required: true },
      { name: 'feedName', label: 'Feed', type: 'text', required: true, suggestions: feedNames() },
      { name: 'qty', label: 'Quantity (kg)', type: 'number', min: 0, step: '0.1', required: true },
    ],
    onSubmit: (values) => submitUsage(values, record ? record.id : ''),
  });
}

function openWeightForm(batchId, record) {
  openForm({
    title: record ? 'Edit weigh-in' : 'Add weigh-in',
    submitLabel: record ? 'Save weigh-in' : 'Add weigh-in',
    values: record || { date: today(), batchId: batchId || '', count: '', avgKg: '' },
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'batchId', label: 'Batch', type: 'select', options: batchOptions(false), required: true },
      { name: 'count', label: 'Animals weighed', type: 'number', min: 1, step: '1', required: true },
      { name: 'avgKg', label: 'Average weight (kg)', type: 'number', min: 0, step: '0.01', required: true },
    ],
    onSubmit: (values) => submitWeight(values, record ? record.id : ''),
  });
}

function openHealthForm(batchId, record) {
  openForm({
    title: record ? 'Edit health record' : 'Add health record',
    submitLabel: record ? 'Save record' : 'Add record',
    values: record || { date: today(), batchId: batchId || '', kind: 'vaccination', detail: '', count: 1, cost: '' },
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'batchId', label: 'Batch', type: 'select', options: batchOptions(false), required: true },
      { name: 'kind', label: 'Record', type: 'select', options: HEALTH_KINDS.map(([value, label]) => ({ value, label })) },
      { name: 'detail', label: 'What happened', type: 'text', placeholder: 'e.g. Hog cholera vaccine' },
      { name: 'count', label: 'Animals (deaths for mortality)', type: 'number', min: 0, step: '1' },
      { name: 'cost', label: 'Cost', type: 'number', min: 0, step: '0.01' },
    ],
    onSubmit: (values) => submitHealth(values, record ? record.id : ''),
  });
}

/** What the book expects on the chosen batch and date, shown above the count. */
function stockTakeHint(values) {
  const batch = batchById(values.batchId);
  if (!batch || !values.date) return 'Choose a batch and a date to see the head the book expects.';
  const head = expectedHeadAt(batch, values.date);
  const date = shortDate(values.date);
  if (head < 0) {
    return `The book expects ${num(head, 0)} head on ${date}: more animals are sold than the batch has.`;
  }
  return `The book expects ${num(head, 0)} head on ${date}.`;
}

function openStockTakeForm(batchId) {
  openForm({
    title: 'Stock take',
    submitLabel: 'Record count',
    hint: stockTakeHint,
    values: { date: today(), batchId: batchId || '', counted: '', reason: 'mortality' },
    fields: [
      { name: 'date', label: 'Counted on', type: 'date', required: true },
      { name: 'batchId', label: 'Batch', type: 'select', options: batchOptions(false), required: true },
      { name: 'counted', label: 'Animals counted', type: 'number', min: 0, step: '1', required: true },
      {
        name: 'reason',
        label: 'Record a shortfall as',
        type: 'select',
        options: STOCK_TAKE_REASONS.map(([value, label]) => ({ value, label })),
      },
    ],
    onSubmit: (values) => submitStockTake(values),
  });
}

function openSaleForm(batchId, record) {
  const batch = batchId ? batchById(batchId) : null;
  openForm({
    title: record ? 'Edit sale' : 'Add sale',
    submitLabel: record ? 'Save sale' : 'Add sale',
    values: record || { date: today(), batchId: batchId || '', species: batch ? batch.species : 'pig', kind: 'live', qty: '', unit: 'head', unitPrice: '', client: '', paid: '' },
    fields: saleFormFields(record ? record.id : ''),
    onSubmit: (values) => submitSale(values, record ? record.id : ''),
  });
}

function submitBatch(values, id) {
  if (!SPECIES[values.species]) return 'Choose the livestock group.';
  if (!values.label) return 'Give the batch a name so you can tell it apart later.';
  if (!(values.count >= 1)) return 'The batch needs at least one animal.';
  if (!values.startedAt) return 'Pick the date the batch started.';
  const existing = id ? batchById(id) : null;
  addOrUpdate('batches', id, {
    species: values.species,
    label: values.label,
    breed: values.breed,
    enclosure: values.enclosure,
    count: Math.round(values.count),
    seq: existing && existing.seq ? existing.seq : nextBatchSeq(),
    startedAt: values.startedAt,
    notes: values.notes,
  });
  return null;
}

function submitDelivery(values, id) {
  if (!values.feedName) return 'Name the feed, e.g. "Hog grower".';
  if (!(values.qty > 0)) return 'Quantity must be more than 0 kg.';
  if (!values.date) return 'Pick the delivery date.';
  addOrUpdate('feedDeliveries', id, {
    date: values.date,
    feedName: values.feedName,
    qty: values.qty,
    cost: Math.max(0, values.cost),
  });
  return null;
}

function submitUsage(values, id) {
  if (!values.batchId) return 'Choose which batch the feed went to.';
  if (!values.feedName) return 'Name the feed that was used.';
  if (!(values.qty > 0)) return 'Quantity must be more than 0 kg.';
  if (!values.date) return 'Pick the date the feed was used.';
  addOrUpdate('feedUsage', id, {
    date: values.date,
    batchId: values.batchId,
    feedName: values.feedName,
    qty: values.qty,
  });
  return null;
}

function submitWeight(values, id) {
  if (!values.batchId) return 'Choose the batch you weighed.';
  if (!(values.count >= 1)) return 'How many animals were weighed?';
  if (!(values.avgKg > 0)) return 'The average weight must be more than 0 kg.';
  if (!values.date) return 'Pick the weigh-in date.';
  addOrUpdate('weights', id, {
    date: values.date,
    batchId: values.batchId,
    count: Math.round(values.count),
    avgKg: values.avgKg,
  });
  return null;
}

function submitHealth(values, id) {
  if (!values.batchId) return 'Choose the batch this health record belongs to.';
  if (!HEALTH_LABEL[values.kind]) return 'Pick the record type.';
  if (values.kind === 'mortality' && !(values.count >= 1)) return 'How many animals died?';
  if (!values.date) return 'Pick the date.';
  addOrUpdate('health', id, {
    date: values.date,
    batchId: values.batchId,
    kind: values.kind,
    detail: values.detail,
    count: Math.max(0, Math.round(values.count)),
    cost: Math.max(0, values.cost),
  });
  return null;
}

function submitStockTake(values) {
  const batch = batchById(values.batchId);
  if (!batch) return 'Choose the batch you counted.';
  if (!values.date) return 'Pick the date you counted.';
  if (!(values.counted >= 0)) return 'How many animals did you count?';
  const counted = Math.round(values.counted);
  const reason = STOCK_TAKE_LABEL[values.reason] ? values.reason : 'mortality';
  const bookHead = expectedHeadAt(batch, values.date);
  const delta = counted - bookHead;
  if (delta > 0 && reason !== 'adjustment') {
    return `The book expects ${num(bookHead, 0)} animals on ${shortDate(values.date)}, so ${num(counted, 0)} can only be recorded as an adjustment.`;
  }
  addOrUpdate('stockTakes', '', { date: values.date, batchId: batch.id, counted, reason, bookHead, delta });
  return null;
}

function submitSale(values, id) {
  const species = SPECIES[values.species];
  if (!species) return 'Choose the livestock group that was sold.';
  if (!species.offers.includes(values.kind)) {
    return `${species.farm} sales can be ${species.offers.map((key) => OFFERS[key].toLowerCase()).join(', ')}.`;
  }
  if (!(values.qty > 0)) return 'Quantity sold must be more than 0.';
  if (!UNITS.includes(values.unit)) return 'Choose the unit sold.';
  if (!(values.unitPrice >= 0)) return 'The price cannot be negative.';
  if (values.paid > values.qty * values.unitPrice + 0.004) return 'The amount paid is more than the sale total.';
  if (!values.date) return 'Pick the sale date.';
  const batch = values.batchId ? batchById(values.batchId) : null;
  if (values.batchId && !batch) return 'That batch no longer exists.';
  if (batch && batch.startedAt && values.date < batch.startedAt) {
    return `${batch.label} started on ${shortDate(batch.startedAt)}, so a sale dated ${shortDate(values.date)} comes before it.`;
  }
  // A whole-farm live sale can name the batch that supplied the animals. That
  // batch goes first; any head it cannot cover still comes from the oldest.
  const suppliedBy = !values.batchId && values.kind === 'live' ? String(values.suppliedBy || '') : '';
  const supplier = suppliedBy ? batchById(suppliedBy) : null;
  if (suppliedBy && !supplier) return 'The batch you picked to supply this sale no longer exists.';
  if (supplier && (SPECIES[supplier.species] ? supplier.species : 'pig') !== values.species) {
    return `${supplier.label} is in ${speciesOf(supplier.species).farm}, so it cannot supply a ${species.farm} sale.`;
  }
  if (supplier && supplier.startedAt && values.date < supplier.startedAt) {
    return `${supplier.label} started on ${shortDate(supplier.startedAt)}, so it cannot have supplied a sale dated ${shortDate(values.date)}.`;
  }
  // Live animals cannot be sold if they are not on the farm, whether the sale
  // names a batch or counts against the whole species, and whether the animals
  // are recorded by head or by kilograms.
  if (values.kind === 'live') {
    const head = liveSaleHead(values);
    if (head == null) {
      return 'Record a weigh-in first, so a live sale in kilograms can be checked against the animals on hand.';
    }
    const wanted = values.unit === 'head' ? `${head}` : `${head} head (${num(values.qty)} kg)`;
    if (batch) {
      const editing = id ? state.sales.find((sale) => sale.id === id) : null;
      const editingStock =
        editing &&
        editing.kind === 'live' &&
        String(editing.batchId || '') === String(batch.id) &&
        editing.species === values.species
          ? liveSaleHead({ unit: editing.unit, qty: editing.qty, batchId: batch.id, species: editing.species }) || 0
          : 0;
      const onHand = headForSale(batch, values.date) + editingStock;
      if (head > onHand) {
        return `${batch.label} has ${onHand} animal${onHand === 1 ? '' : 's'} on hand, so ${wanted} cannot be sold live.`;
      }
    } else {
      const uncovered = uncoveredWholeFarmHead(values, id, head);
      if (uncovered > 0) {
        const onHand = Math.max(0, head - uncovered);
        return `${speciesOf(values.species).farm} has ${onHand} animal${onHand === 1 ? '' : 's'} on hand for a sale dated ${shortDate(values.date)}, so ${wanted} cannot be sold live.`;
      }
    }
  }
  const existing = id ? state.sales.find((row) => row.id === id) : null;
  addOrUpdate('sales', id, {
    date: values.date,
    batchId: values.batchId,
    species: values.species,
    kind: values.kind,
    qty: values.qty,
    unit: values.unit,
    unitPrice: values.unitPrice,
    client: values.client,
    paid: Math.max(0, values.paid),
    suppliedBy,
    seq: existing && existing.seq ? existing.seq : nextSaleSeq(),
  });
  return null;
}

function deleteRecord(kind, id) {
  if (kind === 'batch') {
    const batch = batchById(id);
    if (!batch) return;
    // The farmer sees what the delete does to the sales before confirming: the
    // sales that name it stay as whole-farm sales, and the sales it supplied
    // go back to the oldest batches.
    const named = state.sales.filter((sale) => sale.batchId === id).length;
    const supplied = state.sales.filter((sale) => sale.suppliedBy === id).length;
    const consequence = [];
    if (named) {
      consequence.push(
        `${named} sale${named === 1 ? '' : 's'} naming it stay${named === 1 ? 's' : ''} on the book as ${named === 1 ? 'a whole-farm sale' : 'whole-farm sales'}`,
      );
    }
    if (supplied) {
      consequence.push(
        `${supplied} sale${supplied === 1 ? ' it supplied goes' : 's it supplied go'} back to the oldest batches`,
      );
    }
    const salesNote = consequence.length ? ` ${consequence.join(', and ')}.` : '';
    if (!window.confirm(`Delete ${batch.label}? Its weigh-ins, health records and feed use are removed.${salesNote}`)) return;
    state.batches = state.batches.filter((row) => row.id !== id);
    state.weights = state.weights.filter((row) => row.batchId !== id);
    state.health = state.health.filter((row) => row.batchId !== id);
    state.feedUsage = state.feedUsage.filter((row) => row.batchId !== id);
    // A sale that named the batch, or picked it to supply a whole-farm sale,
    // cannot keep pointing at a batch that no longer exists, so the pick goes
    // back to the oldest-first split.
    state.sales = state.sales.map((row) => {
      if (row.batchId !== id && row.suppliedBy !== id) return row;
      const next = { ...row };
      if (next.batchId === id) next.batchId = '';
      if (next.suppliedBy === id) next.suppliedBy = '';
      return next;
    });
  } else {
    const listName = { delivery: 'feedDeliveries', usage: 'feedUsage', weight: 'weights', health: 'health', sale: 'sales', 'stock-take': 'stockTakes' }[kind];
    if (!listName) return;
    if (!window.confirm('Delete this record?')) return;
    state[listName] = state[listName].filter((row) => row.id !== id);
  }
  saveState();
  render();
}

function editRecord(kind, id) {
  if (kind === 'batch') {
    const batch = batchById(id);
    if (batch) openBatchForm(batch);
  } else if (kind === 'delivery') {
    const record = state.feedDeliveries.find((row) => row.id === id);
    if (record) openFeedDeliveryForm(record);
  } else if (kind === 'usage') {
    const record = state.feedUsage.find((row) => row.id === id);
    if (record) openFeedUsageForm(record.batchId, record);
  } else if (kind === 'weight') {
    const record = state.weights.find((row) => row.id === id);
    if (record) openWeightForm(record.batchId, record);
  } else if (kind === 'health') {
    const record = state.health.find((row) => row.id === id);
    if (record) openHealthForm(record.batchId, record);
  } else if (kind === 'sale') {
    const record = state.sales.find((row) => row.id === id);
    if (record) openSaleForm(record.batchId, record);
  }
}

/* ------------------------------------------------------------------ backups */

function backupFile() {
  const payload = JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
  return new File([payload], `coopbook-backup-${today()}.json`, { type: 'application/json' });
}

function exportBackup() {
  const file = backupFile();
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Phones share the backup file to wherever it should live (Files, iCloud Drive,
// Google Drive); desktop browsers save it through a dialog where a synced drive
// folder can be picked. The file goes through the device's own storage
// providers, so the app itself never needs an account or a network call.
function canExportBackupToCloud() {
  if (typeof window.showSaveFilePicker === 'function') return true;
  if (typeof navigator.canShare !== 'function' || typeof File !== 'function') return false;
  try {
    return navigator.canShare({ files: [backupFile()] });
  } catch {
    return false;
  }
}

async function exportBackupToCloud() {
  const file = backupFile();
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Coopbook backup' });
      return;
    } catch (error) {
      if (error && error.name === 'AbortError') return;
    }
  }
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: file.name,
        types: [{ description: 'Coopbook backup', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(file);
      await writable.close();
      return;
    } catch (error) {
      if (error && error.name === 'AbortError') return;
    }
  }
  window.alert(
    'This browser cannot write straight to a cloud drive. Use "Download backup" and upload the file to Google Drive or iCloud Drive, or open Coopbook on a phone and share it from there.',
  );
}

async function restoreBackup(file) {
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.batches)) {
      throw new Error('this is not a Coopbook backup');
    }
    if (!window.confirm(`Restore ${parsed.batches.length} batch(es) from this backup? It replaces the records on this device.`)) return;
    const base = emptyState();
    const batches = normalizeBatches(Array.isArray(parsed.batches) ? parsed.batches : []);
    const sales = Array.isArray(parsed.sales) ? parsed.sales : [];
    state = {
      ...base,
      ...parsed,
      farm: { ...base.farm, ...(parsed.farm || {}) },
      batches,
      feedDeliveries: Array.isArray(parsed.feedDeliveries) ? parsed.feedDeliveries : [],
      feedUsage: Array.isArray(parsed.feedUsage) ? parsed.feedUsage : [],
      weights: Array.isArray(parsed.weights) ? parsed.weights : [],
      health: Array.isArray(parsed.health) ? parsed.health : [],
      sales: normalizeSales(sales),
      stockTakes: Array.isArray(parsed.stockTakes) ? parsed.stockTakes : [],
    };
    repairBatchNames(state);
    saveState();
    render();
  } catch (error) {
    window.alert(`That file could not be restored: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function resetAll() {
  if (!window.confirm('Erase every record on this device? Download a backup first if you need one.')) return;
  state = emptyState();
  saveState();
  render();
}

function seedSample() {
  if (!window.confirm('Load a sample farm? This replaces the records on this device.')) return;
  const pig = { id: uid(), species: 'pig', label: 'Piglets June', breed: 'Large White', enclosure: 'Pen 2', count: 12, startedAt: isoDaysAgo(98), notes: 'Sample batch' };
  const poultry = { id: uid(), species: 'poultry', label: 'Layers House A', breed: 'Layer', enclosure: 'House A', count: 60, startedAt: isoDaysAgo(140), notes: 'Sample batch' };
  const cattle = { id: uid(), species: 'cattle', label: 'Calves lower pasture', breed: 'Brahman', enclosure: 'Herd 1', count: 5, startedAt: isoDaysAgo(210), notes: 'Sample batch' };
  const goat = { id: uid(), species: 'goat', label: 'Does hillside', breed: 'Boer', enclosure: 'Herd 1', count: 8, startedAt: isoDaysAgo(180), notes: 'Sample batch' };
  const deliveries = [
    ['Hog grower', 200, 9600, isoDaysAgo(60)],
    ['Layer mash', 300, 13500, isoDaysAgo(70)],
    ['Cattle finisher', 150, 7500, isoDaysAgo(50)],
    ['Goat pellets', 100, 4200, isoDaysAgo(55)],
  ].map(([feedName, qty, cost, date]) => ({ id: uid(), feedName, qty, cost, date }));
  const usage = [
    [pig.id, 'Hog grower', 170, isoDaysAgo(2)],
    [poultry.id, 'Layer mash', 240, isoDaysAgo(1)],
    [cattle.id, 'Cattle finisher', 120, isoDaysAgo(3)],
    [goat.id, 'Goat pellets', 55, isoDaysAgo(2)],
  ].map(([batchId, feedName, qty, date]) => ({ id: uid(), batchId, feedName, qty, date }));
  const weights = [
    [pig.id, isoDaysAgo(35), 8, 26],
    [pig.id, isoDaysAgo(3), 8, 43],
    [poultry.id, isoDaysAgo(90), 20, 1.1],
    [poultry.id, isoDaysAgo(4), 20, 1.9],
    [cattle.id, isoDaysAgo(60), 5, 165],
    [cattle.id, isoDaysAgo(5), 5, 214],
    [goat.id, isoDaysAgo(60), 8, 28],
    [goat.id, isoDaysAgo(6), 8, 36],
  ].map(([batchId, date, count, avgKg]) => ({ id: uid(), batchId, date, count, avgKg }));
  const health = [
    [pig.id, 'vaccination', 'Hog cholera vaccine', 12, 600, isoDaysAgo(80)],
    [pig.id, 'mortality', 'One piglet, weak', 1, 0, isoDaysAgo(40)],
    [poultry.id, 'vaccination', 'Newcastle disease vaccine', 60, 900, isoDaysAgo(100)],
    [poultry.id, 'mortality', 'Two birds, heat', 2, 0, isoDaysAgo(20)],
    [cattle.id, 'treatment', 'Deworming', 5, 750, isoDaysAgo(30)],
    [goat.id, 'treatment', 'Hoof trim', 3, 450, isoDaysAgo(25)],
  ].map(([batchId, kind, detail, count, cost, date]) => ({ id: uid(), batchId, kind, detail, count, cost, date }));
  const sales = [
    [pig.id, 'pig', 'live', 2, 'head', 8500, 'Aling Nena', 12000, isoDaysAgo(10)],
    [poultry.id, 'poultry', 'eggs', 30, 'tray', 220, 'Mang Ben', 6600, isoDaysAgo(14)],
    [poultry.id, 'poultry', 'eggs', 30, 'tray', 220, 'Mang Ben', 6600, isoDaysAgo(7)],
    [poultry.id, 'poultry', 'eggs', 12, 'tray', 220, 'Sari-sari store', 2640, isoDaysAgo(3)],
    [cattle.id, 'cattle', 'milk', 40, 'litre', 90, 'Neighbor', 2850, isoDaysAgo(6)],
    [goat.id, 'goat', 'live', 1, 'head', 7200, 'Jun', 5000, isoDaysAgo(4)],
  ].map(([batchId, species, kind, qty, unit, unitPrice, client, paid, date]) => ({ id: uid(), batchId, species, kind, qty, unit, unitPrice, client, paid, date }));

  state = {
    version: 1,
    farm: { name: 'Sample farm', currency: '₱' },
    batches: [pig, poultry, cattle, goat],
    feedDeliveries: deliveries,
    feedUsage: usage,
    weights,
    health,
    sales,
  };
  saveState();
  render();
}

/* ------------------------------------------------------------------ render */

function route() {
  return location.hash.replace(/^#\/?/, '') || 'dashboard';
}

function render() {
  const current = route();
  for (const link of document.querySelectorAll('[data-tab]')) {
    link.classList.toggle('is-active', link.dataset.tab === current);
  }
  document.getElementById('farm-name').textContent = state.farm.name || 'Your farm';
  document.getElementById('view').innerHTML = viewFor(current);
}

/* ------------------------------------------------------------------ events */

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger) return;
  const { action } = trigger.dataset;
  const { kind, id, batch, species, range } = trigger.dataset;

  if (action === 'add-batch') openBatchForm();
  else if (action === 'edit-batch') {
    const record = batchById(id);
    if (record) openBatchForm(record);
  } else if (action === 'delete-record') deleteRecord(kind, id);
  else if (action === 'edit-record') editRecord(kind, id);
  else if (action === 'filter-batches') {
    batchFilter = species;
    render();
  } else if (action === 'report-range') {
    reportRange = range;
    render();
  } else if (action === 'add-feed-delivery') openFeedDeliveryForm();
  else if (action === 'add-feed-usage') openFeedUsageForm(batch);
  else if (action === 'add-weight') openWeightForm(batch);
  else if (action === 'add-health') openHealthForm(batch);
  else if (action === 'add-stock-take') openStockTakeForm(batch);
  else if (action === 'add-sale') openSaleForm(batch);
  else if (action === 'close-form') closeForm();
  else if (action === 'release-notes') openReleaseNotes();
  else if (action === 'export-backup') exportBackup();
  else if (action === 'export-backup-cloud') exportBackupToCloud();
  else if (action === 'import-backup') document.getElementById('restore-file').click();
  else if (action === 'reset') resetAll();
  else if (action === 'seed-sample') seedSample();
});

document.addEventListener('submit', (event) => {
  if (event.target.id !== 'farm-form') return;
  event.preventDefault();
  const form = event.target;
  const name = String(form.elements.namedItem('name').value || '').trim();
  const currency = String(form.elements.namedItem('currency').value || '').trim() || '₱';
  state.farm = { name, currency: currency.slice(0, 4) };
  saveState();
  render();
});

document.getElementById('restore-file').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (file) restoreBackup(file);
});

window.addEventListener('hashchange', render);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    // Check sw.js itself on every load, so a deploy is noticed without a long
    // wait, then the new worker drops the old cache and claims this page. The
    // worker revalidates app.js on every load, so its URL needs no version.
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {
      // Offline support is an extra; the app still works without the service worker.
    });
  });
}

render();
