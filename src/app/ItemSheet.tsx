import { Barcode, Minus, Plus, ScanBarcode, Trash2, X } from 'lucide-react'
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'

import { Button } from '../components/Button'
import { Field, TextInput } from '../components/Field'
import { IconButton } from '../components/IconButton'
import { Modal } from '../components/Modal'
import { useStore } from '../lib/store'
import type { Notify } from '../lib/toast'
import type { Item, ItemInput } from '../lib/types'
import { Scanner } from './Scanner'

type Draft = {
  name: string
  barcode: string
  category: string
  price: string
  cost: string
  packSize: string
  packPrice: string
  stock: string
  lowAt: string
}

type Errors = Partial<Record<'name' | 'price' | 'cost' | 'packSize' | 'packPrice' | 'stock' | 'lowAt', string>>

type Props = {
  open: boolean
  item: Item | null
  initialBarcode?: string
  onClose: () => void
  notify: Notify
}

const toNumber = (value: string) => {
  const n = Number(value.replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}

export function ItemSheet({ open, item, initialBarcode, onClose, notify }: Props) {
  const { state, actions } = useStore()
  const [draft, setDraft] = useState<Draft>({
    name: '',
    barcode: '',
    category: '',
    price: '',
    cost: '',
    packSize: '',
    packPrice: '',
    stock: '0',
    lowAt: '5',
  })
  const [errors, setErrors] = useState<Errors>({})
  const [banner, setBanner] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    setErrors({})
    setBanner(null)
    setConfirmDelete(false)
    if (item) {
      setDraft({
        name: item.name,
        barcode: item.barcode,
        category: item.category,
        price: String(item.price),
        cost: item.cost ? String(item.cost) : '',
        packSize: item.packSize >= 2 && item.packPrice > 0 ? String(item.packSize) : '',
        packPrice: item.packSize >= 2 && item.packPrice > 0 ? String(item.packPrice) : '',
        stock: String(item.stock),
        lowAt: String(item.lowAt),
      })
    } else {
      setDraft({
        name: '',
        barcode: initialBarcode ?? '',
        category: '',
        price: '',
        cost: '',
        packSize: '',
        packPrice: '',
        stock: '0',
        lowAt: String(state.settings.lowStockAt),
      })
    }
  }, [open, item, initialBarcode, state.settings.lowStockAt])

  const set = (key: keyof Draft) => (event: ChangeEvent<HTMLInputElement>) =>
    setDraft((prev) => ({ ...prev, [key]: event.target.value }))

  const stepStock = (delta: number) =>
    setDraft((prev) => ({ ...prev, stock: String(Math.max(0, Math.floor(Number(prev.stock) || 0) + delta)) }))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const next: Errors = {}
    const price = toNumber(draft.price)
    const cost = draft.cost.trim() ? toNumber(draft.cost) : 0
    const stock = toNumber(draft.stock)
    const lowAt = toNumber(draft.lowAt)
    const packSizeRaw = draft.packSize.trim()
    const packPriceRaw = draft.packPrice.trim()
    const packSizeTyped = toNumber(packSizeRaw)
    const packPriceTyped = toNumber(packPriceRaw)
    let packSize = 0
    let packPrice = 0

    if (!draft.name.trim()) next.name = 'A name is needed.'
    if (!Number.isFinite(price) || price < 0) next.price = 'Enter a price, e.g. 2.50.'
    if (!Number.isFinite(cost) || cost < 0) next.cost = 'Enter a cost, or leave it empty.'
    if (packSizeRaw || packPriceRaw) {
      if (!packSizeRaw) next.packSize = 'Enter how many pieces are in a pack.'
      else if (!Number.isInteger(packSizeTyped) || packSizeTyped < 2) next.packSize = 'Enter 2 or more whole pieces.'
      if (!packPriceRaw) next.packPrice = 'Enter the price for one pack.'
      else if (!Number.isFinite(packPriceTyped) || packPriceTyped <= 0) next.packPrice = 'Enter a price, e.g. 75.00.'
      if (!next.packSize && !next.packPrice) {
        packSize = packSizeTyped
        packPrice = packPriceTyped
      }
    }
    if (!Number.isFinite(stock) || stock < 0) next.stock = 'Stock must be 0 or more.'
    if (!Number.isFinite(lowAt) || lowAt < 0) next.lowAt = 'Enter a number, e.g. 5.'
    setErrors(next)
    if (Object.keys(next).length) return

    const input: ItemInput = {
      name: draft.name,
      barcode: draft.barcode,
      category: draft.category,
      price,
      cost,
      packSize,
      packPrice,
      stock: Math.floor(stock),
      lowAt: Math.floor(lowAt),
    }
    const result = item ? actions.updateItem(item.id, input) : actions.addItem(input)
    if (!result.ok) {
      setBanner(result.error)
      return
    }
    onClose()
    notify(item ? 'Item updated' : `“${result.value.name}” added to the inventory`)
  }

  const remove = () => {
    if (!item) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    const removed = item
    actions.deleteItem(removed.id)
    onClose()
    notify(<>Deleted “{removed.name}”</>, {
      label: 'Restore',
      run: () => {
        const result = actions.restoreItem(removed)
        notify(result.ok ? `“${removed.name}” is back in the inventory` : result.error, undefined, result.ok ? undefined : 'error')
      },
    })
  }

  const categories = [...new Set(state.items.map((i) => i.category).filter(Boolean))].sort()
  const sellingPacks = draft.packSize.trim() !== '' || draft.packPrice.trim() !== ''

  return (
    <Modal open={open} onClose={onClose} label={item ? 'Edit item' : 'New item'} width={560}>
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">{item ? 'Edit item' : 'New item'}</p>
            <h2 className="mt-0.5 truncate text-[18px] font-semibold">{item ? item.name : 'Add to the inventory'}</h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={17} />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {banner && <p className="rounded-[10px] bg-danger-tint px-3 py-2 text-[12.5px] text-danger">{banner}</p>}

          <Field label="Item name" htmlFor="item-name" error={errors.name}>
            <TextInput
              id="item-name"
              data-autofocus
              value={draft.name}
              onChange={set('name')}
              placeholder="e.g. Whole milk 1L"
              invalid={Boolean(errors.name)}
              autoComplete="off"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Barcode" htmlFor="item-barcode" hint="EAN, UPC or QR">
              <div className="flex gap-1.5">
                <TextInput
                  id="item-barcode"
                  value={draft.barcode}
                  onChange={set('barcode')}
                  placeholder="Scan or type"
                  className="font-mono text-[13.5px]"
                  inputMode="numeric"
                  autoComplete="off"
                />
                <IconButton
                  label="Scan the barcode with the camera"
                  className="!h-11 !w-11 shrink-0 !rounded-[var(--radius-field)] bg-accent-tint text-accent hover:bg-accent/15"
                  onClick={() => setScanOpen(true)}
                >
                  <ScanBarcode size={18} />
                </IconButton>
              </div>
            </Field>

            <Field label="Category" htmlFor="item-category" hint="optional">
              <TextInput
                id="item-category"
                value={draft.category}
                onChange={set('category')}
                placeholder="e.g. Dairy"
                list="item-categories"
                autoComplete="off"
              />
              <datalist id="item-categories">
                {categories.map((category) => (
                  <option key={category} value={category} />
                ))}
              </datalist>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Selling price" htmlFor="item-price" error={errors.price}>
              <TextInput
                id="item-price"
                value={draft.price}
                onChange={set('price')}
                placeholder="0.00"
                inputMode="decimal"
                invalid={Boolean(errors.price)}
                autoComplete="off"
              />
            </Field>
            <Field label="Cost price" htmlFor="item-cost" hint="for profit" error={errors.cost}>
              <TextInput
                id="item-cost"
                value={draft.cost}
                onChange={set('cost')}
                placeholder="0.00"
                inputMode="decimal"
                invalid={Boolean(errors.cost)}
                autoComplete="off"
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Pieces in a pack" htmlFor="item-pack-size" hint="optional" error={errors.packSize}>
              <TextInput
                id="item-pack-size"
                value={draft.packSize}
                onChange={set('packSize')}
                placeholder="e.g. 10"
                inputMode="numeric"
                invalid={Boolean(errors.packSize)}
                autoComplete="off"
              />
            </Field>
            <Field label="Pack price" htmlFor="item-pack-price" error={errors.packPrice}>
              <TextInput
                id="item-pack-price"
                value={draft.packPrice}
                onChange={set('packPrice')}
                placeholder="0.00"
                inputMode="decimal"
                invalid={Boolean(errors.packPrice)}
                autoComplete="off"
              />
            </Field>
          </div>
          <p className="text-[11.5px] leading-snug text-muted">
            Leave both empty to sell only by the piece. With both filled, the basket shows a Piece / Pack switch for this item.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Stock on hand" htmlFor="item-stock" hint={sellingPacks ? 'in pieces' : undefined} error={errors.stock}>
              <div className="flex items-center gap-1.5">
                <IconButton
                  label="One fewer in stock"
                  className="!size-11 shrink-0 !rounded-[var(--radius-field)] bg-shell-2 ring-1 ring-line"
                  onClick={() => stepStock(-1)}
                >
                  <Minus size={16} />
                </IconButton>
                <TextInput
                  id="item-stock"
                  value={draft.stock}
                  onChange={set('stock')}
                  inputMode="numeric"
                  className="text-center tabular-nums"
                  invalid={Boolean(errors.stock)}
                />
                <IconButton
                  label="One more in stock"
                  className="!size-11 shrink-0 !rounded-[var(--radius-field)] bg-shell-2 ring-1 ring-line"
                  onClick={() => stepStock(1)}
                >
                  <Plus size={16} />
                </IconButton>
              </div>
            </Field>
            <Field label="Low-stock alert at" htmlFor="item-low" hint="badge on the list" error={errors.lowAt}>
              <TextInput
                id="item-low"
                value={draft.lowAt}
                onChange={set('lowAt')}
                inputMode="numeric"
                className="tabular-nums"
                invalid={Boolean(errors.lowAt)}
              />
            </Field>
          </div>

          <p className="flex items-start gap-2 rounded-[10px] bg-shell px-3 py-2 text-[11.5px] leading-snug text-muted">
            <Barcode size={14} className="mt-0.5 shrink-0" />
            A unique barcode per item lets the phone camera add it to the basket in one tap. Items without a code can still be sold
            by searching their name.
          </p>
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {item && (
            <Button variant="danger" size="sm" onClick={remove} className="mr-auto">
              <Trash2 size={14} /> {confirmDelete ? 'Tap again to delete' : 'Delete'}
            </Button>
          )}
          <Button variant="ghost" size="sm" className={item ? '' : 'mr-auto'} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            {item ? 'Save changes' : 'Add item'}
          </Button>
        </footer>
      </form>

      <Scanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        autoClose
        title="Scan the item's barcode"
        onDetect={(code) => {
          setDraft((prev) => ({ ...prev, barcode: code }))
          return { kind: 'ok', label: code }
        }}
      />
    </Modal>
  )
}
