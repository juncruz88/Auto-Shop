import { round2 } from './format'
import type { Item, Sale, StoreState } from './types'

/*
  Sample data for the first run, so the till, the stock list and the reports
  have something to show. Everything is flagged `demo: true` and can be
  removed from Settings in one tap.
*/

type Row = [name: string, category: string, price: number, cost: number, barcode: string, stock: number, lowAt: number]

const CATALOG: Row[] = [
  ['Whole milk 1L', 'Dairy', 95, 68, '5012345678900', 24, 8],
  ['Sourdough loaf', 'Bakery', 165, 105, '5012345678917', 12, 4],
  ['Free-range eggs (12)', 'Dairy', 120, 92, '5012345678924', 18, 6],
  ['Arabica coffee 250g', 'Grocery', 350, 240, '5012345678931', 9, 4],
  ['Sparkling water 500ml', 'Drinks', 45, 28, '5012345678948', 48, 12],
  ['Orange juice 1L', 'Drinks', 120, 82, '5012345678955', 16, 6],
  ['Dark chocolate 100g', 'Snacks', 85, 54, '5012345678962', 30, 10],
  ['Salted crisps 150g', 'Snacks', 65, 42, '5012345678979', 26, 10],
  ['Bananas (per kg)', 'Produce', 75, 48, '5012345678986', 20, 8],
  ['Avocado ×2', 'Produce', 110, 72, '5012345678993', 14, 5],
  ['Chicken breast 500g', 'Fresh', 210, 158, '5012345679009', 8, 4],
  ['Basmati rice 1kg', 'Grocery', 185, 138, '5012345679016', 15, 5],
  ['Olive oil 500ml', 'Grocery', 320, 235, '5012345679023', 7, 4],
  ['Washing-up liquid', 'Household', 95, 62, '5012345679030', 11, 4],
  ['Toilet roll 4-pack', 'Household', 165, 118, '5012345679047', 3, 6],
  ['Ginger tea 20 bags', 'Drinks', 145, 96, '5012345679054', 0, 4],
]

/** Small deterministic PRNG so the sample data is the same on every machine. */
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const uid = (prefix: string, n: number) => `${prefix}-demo-${n.toString(36)}`

export function demoStore(): StoreState {
  const now = Date.now()
  const items: Item[] = CATALOG.map(([name, category, price, cost, barcode, stock, lowAt], i) => ({
    id: uid('item', i),
    name,
    category,
    price,
    cost,
    packSize: 0,
    packPrice: 0,
    barcode,
    stock,
    lowAt,
    createdAt: now - 500 * 86_400_000,
    updatedAt: now - 500 * 86_400_000,
    demo: true,
  }))

  // One sample item also sells by the pack, so the Piece / Pack switch shows on a fresh phone.
  const water = items.find((item) => item.barcode === '5012345678948')
  if (water) {
    water.packSize = 12
    water.packPrice = 480
  }

  const random = mulberry32(20261121)
  const sales: Sale[] = []
  let counter = 0

  // One year and a bit of trading, so the yearly report has two years in it.
  for (let back = 480; back >= 0; back--) {
    const day = new Date(now - back * 86_400_000)
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
    if (random() < 0.12) continue // closed for the day
    const visits = 1 + Math.floor(random() * 4)

    for (let v = 0; v < visits; v++) {
      const hour = 8 + Math.floor(random() * 12)
      const minute = Math.floor(random() * 60)
      const at = dayStart + hour * 3600_000 + minute * 60_000
      if (at > now) continue

      const lineCount = 1 + Math.floor(random() * 3)
      const picked = new Set<number>()
      const lines: Sale['lines'] = []
      for (let l = 0; l < lineCount; l++) {
        // Bias towards the first items, like a real convenience shop.
        let index = Math.floor(random() * random() * CATALOG.length)
        while (picked.has(index)) index = (index + 1) % CATALOG.length
        picked.add(index)
        const item = items[index]
        const qty = random() < 0.22 ? 2 : 1
        lines.push({
          itemId: item.id,
          name: item.name,
          barcode: item.barcode,
          price: item.price,
          cost: item.cost,
          qty,
        })
      }
      const total = round2(lines.reduce((sum, l) => sum + l.price * l.qty, 0))
      sales.push({ id: uid('sale', counter++), at, lines, total, demo: true })
    }
  }

  sales.sort((a, b) => b.at - a.at)

  return {
    settings: { storeName: 'Corner Market', owner: '', tin: '', address: '', currency: 'PHP', lowStockAt: 5, startingCash: 0 },
    items,
    sales,
    seededDemo: true,
    settingsVersion: 2,
  }
}
