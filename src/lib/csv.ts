import { cleanCode } from './format'
import type { ItemInput } from './types'

/*
  Reading a shop's own catalogue out of a spreadsheet. Every column is found by
  its header, so the order does not matter and extra columns are ignored.
*/

export type CsvItem = { line: number; input: ItemInput }
export type CsvProblem = { line: number; reason: string }
export type CsvPreview = {
  items: CsvItem[]
  problems: CsvProblem[]
  /** Rows left out because their barcode already appeared higher in the file. */
  repeated: number
}

const ALIASES: Record<keyof ItemInput, string[]> = {
  name: ['name', 'item', 'itemname', 'product', 'productname', 'description', 'particulars'],
  barcode: ['barcode', 'code', 'sku', 'ean', 'upc', 'qr', 'barcodenumber'],
  category: ['category', 'type', 'group', 'department', 'section'],
  price: ['price', 'sellingprice', 'srp', 'retail', 'retailprice', 'unitprice', 'amount'],
  cost: ['cost', 'costprice', 'buyingprice', 'purchaseprice', 'capital'],
  packSize: ['packsize', 'piecesperpack', 'packqty', 'perpack', 'packpieces'],
  packPrice: ['packprice', 'priceperpack', 'packsellingprice'],
  stock: ['stock', 'stocks', 'qty', 'quantity', 'onhand', 'stockonhand', 'inventory'],
  lowAt: ['low', 'lowstock', 'lowstockalert', 'reorder', 'reorderlevel', 'min', 'minimum', 'alertat'],
}

/** Header cells compare without case, spaces or punctuation: "Selling Price" → "sellingprice". */
const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')

function pickDelimiter(text: string) {
  const firstLine = text.split('\n', 1)[0] ?? ''
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let quoted = false
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && ch in counts) counts[ch] += 1
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return best[1] > 0 ? best[0] : ','
}

/** RFC 4180-ish: quoted fields, doubled quotes, commas, semicolons or tabs, CRLF. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const delimiter = pickDelimiter(src)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"' && field === '') {
      quoted = true
      continue
    }
    if (ch === delimiter) {
      row.push(field)
      field = ''
      continue
    }
    if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      continue
    }
    if (ch !== '\r') field += ch
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''))
}

/** ₱1,299.00 / 1.299,00 / "120" → 1299 / 1299 / 120. NaN when there are no digits. */
export function parseMoney(raw: string): number {
  const cleaned = raw.replace(/[^\d.,-]/g, '')
  if (!/\d/.test(cleaned)) return NaN
  let value = cleaned
  const dot = value.lastIndexOf('.')
  const comma = value.lastIndexOf(',')
  if (dot >= 0 && comma >= 0) {
    // Whichever separator comes last is the decimal point.
    value = dot > comma ? value.replace(/,/g, '') : value.replace(/\./g, '').replace(',', '.')
  } else if (comma >= 0) {
    value = /,\d{1,2}$/.test(value) ? value.replace(',', '.') : value.replace(/,/g, '')
  }
  return Number(value)
}

function headerIndexes(header: string[]) {
  const keys = header.map(key)
  const index: Partial<Record<keyof ItemInput, number>> = {}
  const fields = Object.keys(ALIASES) as (keyof ItemInput)[]

  for (const field of fields) {
    const at = keys.findIndex((cell) => ALIASES[field].includes(cell))
    if (at >= 0) index[field] = at
  }
  // Loose pass for "Item Description" / "Buying Price"; cost is claimed before
  // price so that a "costprice" column is not read as the selling price.
  const loose: (keyof ItemInput)[] = ['name', 'barcode', 'cost', 'packPrice', 'packSize', 'price', 'stock', 'lowAt', 'category']
  for (const field of loose) {
    if (index[field] !== undefined) continue
    const taken = new Set(Object.values(index))
    const at = keys.findIndex((cell, i) => !taken.has(i) && cell !== '' && ALIASES[field].some((alias) => cell.includes(alias)))
    if (at >= 0) index[field] = at
  }
  return index
}

export function readItemCsv(text: string, defaultLowAt = 5): CsvPreview {
  const empty: CsvPreview = { items: [], problems: [], repeated: 0 }
  const rows = parseCsv(text)
  if (rows.length < 2) return { ...empty, problems: [{ line: 1, reason: 'needs a header row and at least one item' }] }

  const [header, ...data] = rows
  const index = headerIndexes(header)
  if (index.name === undefined) {
    return { ...empty, problems: [{ line: 1, reason: 'the header row needs a name column (name, item or product)' }] }
  }

  const items: CsvItem[] = []
  const problems: CsvProblem[] = []
  const seen = new Set<string>()
  let repeated = 0

  data.forEach((cells, offset) => {
    const line = offset + 2
    const cell = (field: keyof ItemInput) => {
      const at = index[field]
      return at === undefined ? '' : (cells[at] ?? '').trim()
    }

    const name = cell('name')
    if (!name) {
      problems.push({ line, reason: 'no item name' })
      return
    }

    const barcode = cleanCode(cell('barcode'))
    if (barcode && seen.has(barcode)) {
      repeated += 1
      return
    }

    const read = (field: keyof ItemInput, fallback: number) => {
      const raw = cell(field)
      return raw === '' ? fallback : parseMoney(raw)
    }
    const price = read('price', 0)
    const cost = read('cost', 0)
    const packSize = read('packSize', 0)
    const packPrice = read('packPrice', 0)
    const stock = read('stock', 0)
    const lowAt = read('lowAt', defaultLowAt)

    const bad = [
      Number.isFinite(price) ? '' : 'price',
      Number.isFinite(cost) ? '' : 'cost',
      Number.isFinite(packSize) ? '' : 'pieces per pack',
      Number.isFinite(packPrice) ? '' : 'pack price',
      Number.isFinite(stock) ? '' : 'stock',
      Number.isFinite(lowAt) ? '' : 'low stock',
    ].filter(Boolean)
    if (bad.length) {
      problems.push({ line, reason: `not a number in ${bad.join(', ')}` })
      return
    }

    if (barcode) seen.add(barcode)
    const pack = packSize >= 2 && packPrice > 0
    items.push({
      line,
      input: {
        name,
        barcode,
        category: cell('category'),
        price: Math.max(0, price),
        cost: Math.max(0, cost),
        packSize: pack ? Math.floor(packSize) : 0,
        packPrice: pack ? Math.max(0, packPrice) : 0,
        stock: Math.max(0, Math.floor(stock)),
        lowAt: Math.max(0, Math.floor(lowAt)),
      },
    })
  })

  return { items, problems, repeated }
}

export const ITEM_CSV_TEMPLATE = [
  'name,barcode,category,price,cost,stock,low_stock',
  'Whole milk 1L,5012345678900,Dairy,95.00,68.00,24,8',
  'Sourdough loaf,5012345678917,Bakery,165.00,105.00,12,4',
].join('\n')
