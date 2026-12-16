import { Download, FileSpreadsheet, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'

import { Button } from '../components/Button'
import { IconButton } from '../components/IconButton'
import { Modal } from '../components/Modal'
import { ITEM_CSV_TEMPLATE, readItemCsv } from '../lib/csv'
import { MAX_ITEMS } from '../lib/format'
import { saveTextFile } from '../lib/save-file'
import { useStore } from '../lib/store'
import type { Notify } from '../lib/toast'

type Props = { open: boolean; onClose: () => void; notify: Notify }

export function ImportSheet({ open, onClose, notify }: Props) {
  const { state, actions, money } = useStore()
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setText('')
    setFileName('')
  }, [open])

  const preview = useMemo(() => readItemCsv(text, state.settings.lowStockAt), [text, state.settings.lowStockAt])
  const skipped = preview.problems.length + preview.repeated
  const demoCount = state.seededDemo ? state.items.filter((item) => item.demo).length : 0

  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      setText(await file.text())
      setFileName(file.name)
    } catch {
      notify('That file could not be read. Save it as CSV and try again.', undefined, 'error')
    }
  }

  const downloadTemplate = async () => {
    const saved = await saveTextFile('tally-items.csv', ITEM_CSV_TEMPLATE, 'text/csv')
    if (!saved.ok) {
      notify(`Not saved. ${saved.error}`, undefined, 'error')
      return
    }
    notify(`Template saved${saved.where ? ` in the ${saved.where}` : ''} — tally-items.csv`)
  }

  const run = () => {
    const result = actions.importItems(preview.items.map((row) => row.input))
    const left = skipped + result.skipped
    onClose()
    if (!result.added) {
      notify(
        `Nothing imported — ${left} ${left === 1 ? 'row was' : 'rows were'} skipped.`,
        undefined,
        'error',
      )
      return
    }
    notify(`Imported ${result.added} ${result.added === 1 ? 'item' : 'items'}${left ? ` · ${left} skipped` : ''}`)
  }

  return (
    <Modal open={open} onClose={onClose} label="Import items" width={620}>
      <div className="flex min-h-0 flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Bulk load</p>
            <h2 className="mt-0.5 text-[18px] font-semibold">Import items from a CSV</h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={17} />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          <p className="text-[12.5px] leading-relaxed text-muted">
            One row per item. Name the columns in the first row — <span className="font-mono text-[11.5px]">name</span>,{' '}
            <span className="font-mono text-[11.5px]">barcode</span>, price, cost, stock, category, low_stock, pieces per pack, pack
            price — in any order. Only the name is required; a barcode already in your inventory is left out rather than duplicated.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => fileInput.current?.click()}>
              <FileSpreadsheet size={16} /> Choose CSV file
            </Button>
            <Button variant="ghost" onClick={downloadTemplate}>
              <Download size={16} /> Template
            </Button>
            {fileName && <span className="min-w-0 truncate text-[12px] text-muted">{fileName}</span>}
          </div>
          <input ref={fileInput} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={pickFile} />

          <label className="block">
            <span className="mb-1.5 block text-[12px] font-semibold text-ink-2">Or paste the rows here</span>
            <textarea
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setFileName('')
              }}
              rows={5}
              spellCheck={false}
              placeholder={'name,barcode,price,stock\nWhole milk 1L,5012345678900,95,24'}
              className="w-full resize-y rounded-[var(--radius-field)] border border-line-strong bg-[#fbfaf7] px-3 py-2 font-mono text-[12.5px] leading-relaxed outline-none focus:border-accent/60 focus:bg-white focus:shadow-[0_0_0_3px_rgb(15_122_90/0.12)]"
            />
          </label>

          {text.trim() !== '' && (
            <div className="space-y-2 rounded-[12px] bg-shell px-3 py-3">
              <p className="text-[12.5px] font-semibold">
                {preview.items.length} ready to import
                {skipped ? ` · ${skipped} skipped` : ''}
                <span className="font-normal text-muted">
                  {' '}
                  · {state.items.length.toLocaleString()} of {MAX_ITEMS.toLocaleString()} in inventory
                </span>
              </p>

              {preview.items.length > 0 && (
                <ul className="divide-y divide-line overflow-hidden rounded-[10px] bg-paper">
                  {preview.items.slice(0, 5).map((row) => (
                    <li key={row.line} className="flex items-center gap-2 px-2.5 py-1.5 text-[12px]">
                      <span className="min-w-0 flex-1 truncate font-medium">{row.input.name}</span>
                      <span className="hidden shrink-0 font-mono text-[11px] text-muted sm:block">
                        {row.input.barcode || 'no code'}
                      </span>
                      <span className="w-16 shrink-0 text-right font-semibold tabular-nums">{money(row.input.price)}</span>
                      <span className="w-14 shrink-0 text-right text-muted tabular-nums">{row.input.stock} pcs</span>
                    </li>
                  ))}
                </ul>
              )}
              {preview.items.length > 5 && (
                <p className="text-[11.5px] text-muted">and {preview.items.length - 5} more…</p>
              )}

              {preview.problems.length > 0 && (
                <ul className="space-y-0.5 text-[11.5px] text-danger">
                  {preview.problems.slice(0, 5).map((problem) => (
                    <li key={problem.line}>
                      Line {problem.line}: {problem.reason}
                    </li>
                  ))}
                  {preview.problems.length > 5 && <li>and {preview.problems.length - 5} more lines skipped.</li>}
                </ul>
              )}
              {preview.repeated > 0 && (
                <p className="text-[11.5px] text-amber-ink">
                  {preview.repeated} repeated barcode {preview.repeated === 1 ? 'was' : 'were'} left out.
                </p>
              )}
            </div>
          )}

          {demoCount > 0 && (
            <p className="flex flex-wrap items-center gap-2 rounded-[10px] bg-shell px-3 py-2 text-[11.5px] text-muted">
              The {demoCount} sample items are still in your inventory.
              <button
                type="button"
                onClick={() => {
                  actions.removeDemo()
                  notify('Sample items and sales removed.')
                }}
                className="font-semibold text-accent hover:underline"
              >
                Remove sample data
              </button>
            </p>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button variant="ghost" size="sm" className="mr-auto" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={preview.items.length === 0} onClick={run}>
            <Upload size={15} /> Import {preview.items.length || ''} {preview.items.length === 1 ? 'item' : 'items'}
          </Button>
        </footer>
      </div>
    </Modal>
  )
}
