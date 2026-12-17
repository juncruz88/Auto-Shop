import { Delete, ScanBarcode } from 'lucide-react'
import { useEffect, useState } from 'react'

import { checkPin, PIN_LENGTH } from '../lib/pin'

/** Full-screen gate shown before the shop when a PIN is set. */
export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [entry, setEntry] = useState('')
  const [error, setError] = useState(false)

  const press = (digit: string) => {
    if (entry.length >= PIN_LENGTH) return
    const next = entry + digit
    setError(false)
    if (next.length < PIN_LENGTH) {
      setEntry(next)
      return
    }
    if (checkPin(next)) {
      onUnlock()
      return
    }
    setEntry('')
    setError(true)
  }

  const back = () => {
    setEntry((prev) => prev.slice(0, -1))
    setError(false)
  }

  // A keyboard also works on a computer: digits to type, Backspace to erase.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) press(event.key)
      else if (event.key === 'Backspace') back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

  return (
    <div className="h-dvh overflow-y-auto bg-rail">
      <div className="mx-auto flex min-h-full w-full max-w-[300px] flex-col items-center justify-center px-1 py-6 text-center text-white">
        <span className="grid size-11 place-items-center rounded-[13px] bg-lime text-rail">
          <ScanBarcode size={21} strokeWidth={2.3} />
        </span>
        <h1 className="mt-4 text-[20px] font-semibold">Tally is locked</h1>
        <p className="mt-1 text-[12.5px] text-white/60">Enter your {PIN_LENGTH}-digit PIN to open the shop.</p>

        <div className="mt-5 flex justify-center gap-3" aria-hidden="true">
          {Array.from({ length: PIN_LENGTH }, (_, index) => (
            <span
              key={index}
              className={`size-3.5 rounded-full border-2 ${index < entry.length ? 'border-lime bg-lime' : 'border-white/35'}`}
            />
          ))}
        </div>
        <p role="alert" className="mt-2 min-h-[18px] text-[12px] font-medium text-[#ffb4ad]">
          {error ? 'Wrong PIN. Try again.' : ''}
        </p>

        <div className="mt-4 grid w-full grid-cols-3 gap-2.5">
          {keys.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => press(digit)}
              className="h-14 rounded-[14px] bg-white/10 text-[22px] font-semibold tabular-nums transition-[background-color,transform] duration-150 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime active:scale-[0.97]"
            >
              {digit}
            </button>
          ))}
          <span aria-hidden="true" />
          <button
            type="button"
            onClick={() => press('0')}
            className="h-14 rounded-[14px] bg-white/10 text-[22px] font-semibold tabular-nums transition-[background-color,transform] duration-150 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime active:scale-[0.97]"
          >
            0
          </button>
          <button
            type="button"
            aria-label="Delete last digit"
            onClick={back}
            className="grid h-14 place-items-center rounded-[14px] text-white/70 transition-colors duration-150 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime active:scale-[0.97]"
          >
            <Delete size={20} />
          </button>
        </div>
      </div>
    </div>
  )
}
