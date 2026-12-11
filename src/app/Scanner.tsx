import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'
import { Keyboard, ScanLine, X, Zap, ZapOff } from 'lucide-react'
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { createPortal } from 'react-dom'

import { Button } from '../components/Button'
import { useOverlay } from '../components/useOverlay'
import { cleanCode } from '../lib/format'

/** What the screen that opened the scanner wants to do with a code. */
export type ScanOutcome = { kind: 'ok'; label: string } | { kind: 'unknown' }

type Props = {
  open: boolean
  onClose: () => void
  onDetect: (code: string) => ScanOutcome
  /** Shown on the unknown-code panel when the caller can create items. */
  onAddUnknown?: (code: string) => void
  /** Close as soon as a code is read (used when filling a barcode field). */
  autoClose?: boolean
  title?: string
}

const FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
]

function cameraError(error: unknown) {
  const name = (error as { name?: string } | null)?.name ?? ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access was blocked. Allow the camera for this site in your browser settings, or type the code below.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found on this device. Type the code below instead.'
  }
  if (name === 'NotReadableError') {
    return 'The camera is being used by another app. Close it and try again, or type the code below.'
  }
  return 'The camera could not start. Type the code below instead.'
}

/**
 * Full-screen camera scanner. Uses the browser's native BarcodeDetector where
 * it exists (fast on Android) and ZXing everywhere else (iOS Safari).
 */
export function Scanner({ open, onClose, onDetect, onAddUnknown, autoClose = false, title = 'Scan an item' }: Props) {
  const elementId = `scanner-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const rootRef = useRef<HTMLDivElement>(null)
  const qrRef = useRef<Html5Qrcode | null>(null)
  const lastRef = useRef<{ code: string; at: number }>({ code: '', at: 0 })
  const blockedRef = useRef(false)

  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ key: number; label: string } | null>(null)
  const [unknown, setUnknown] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const [running, setRunning] = useState(false)
  const [torch, setTorch] = useState<'off' | 'on' | 'unsupported'>('unsupported')

  // Sits on the shared overlay stack so Escape and Tab belong to the camera,
  // even when the scanner was opened from inside the item sheet.
  useOverlay(rootRef, { open, onClose })

  // The effect below lives for the whole time the camera is open, so callbacks
  // are read through refs rather than re-starting the camera on every render.
  const detectRef = useRef(onDetect)
  detectRef.current = onDetect
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const autoCloseRef = useRef(autoClose)
  autoCloseRef.current = autoClose

  useEffect(() => {
    if (!open) return

    setError(null)
    setNotice(null)
    setUnknown(null)
    setManual('')
    setTorch('unsupported')
    blockedRef.current = false
    lastRef.current = { code: '', at: 0 }

    if (!window.isSecureContext) {
      setError('Camera scanning needs an https connection. Type the code below instead.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot open the camera. Type the code below instead.')
      return
    }

    let disposed = false
    const scanner = new Html5Qrcode(elementId, {
      verbose: false,
      formatsToSupport: FORMATS,
      useBarCodeDetectorIfSupported: true,
    })
    qrRef.current = scanner

    const handle = (raw: string) => {
      const code = cleanCode(raw)
      if (!code || blockedRef.current) return
      const now = Date.now()
      if (lastRef.current.code === code && now - lastRef.current.at < 2200) return
      lastRef.current = { code, at: now }
      const outcome = detectRef.current(code)
      navigator.vibrate?.(35)
      if (outcome.kind === 'ok') {
        setNotice({ key: now, label: outcome.label })
        if (autoCloseRef.current) window.setTimeout(() => closeRef.current(), 200)
        return
      }
      blockedRef.current = true
      setUnknown(code)
    }

    scanner
      .start(
        { facingMode: 'environment' },
        {
          fps: 12,
          qrbox: (width) => {
            const w = Math.min(width * 0.82, 320)
            return { width: Math.round(w), height: Math.round(w * 0.62) }
          },
          disableFlip: false,
        },
        handle,
        () => {},
      )
      .then(() => {
        if (disposed) {
          scanner.stop().then(() => scanner.clear()).catch(() => {})
          return
        }
        setRunning(true)
        try {
          const caps = scanner.getRunningTrackCapabilities() as MediaTrackCapabilities & { torch?: boolean }
          setTorch(caps?.torch ? 'off' : 'unsupported')
        } catch {
          setTorch('unsupported')
        }
      })
      .catch((err: unknown) => {
        if (!disposed) setError(cameraError(err))
      })

    return () => {
      disposed = true
      qrRef.current = null
      setRunning(false)
      scanner
        .stop()
        .then(() => scanner.clear())
        .catch(() => {})
    }
  }, [open, elementId])

  const toggleTorch = async () => {
    const scanner = qrRef.current
    if (!scanner || torch === 'unsupported') return
    const next = torch === 'off'
    try {
      await scanner.applyVideoConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      })
      setTorch(next ? 'on' : 'off')
    } catch {
      setTorch('unsupported')
    }
  }

  const useManual = (event: FormEvent) => {
    event.preventDefault()
    const code = cleanCode(manual)
    if (!code) return
    setManual('')
    const outcome = detectRef.current(code)
    if (outcome.kind === 'ok') {
      setNotice({ key: Date.now(), label: outcome.label })
      if (autoCloseRef.current) closeRef.current()
      return
    }
    blockedRef.current = true
    setUnknown(code)
  }

  const scanAgain = () => {
    blockedRef.current = false
    setUnknown(null)
    lastRef.current = { code: '', at: 0 }
  }

  if (!open) return null

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      className="fixed inset-0 z-[90] flex flex-col bg-[#0b0c0e] text-white outline-none"
    >
      <header className="flex items-center justify-between gap-3 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-lime/70">Tally scanner</p>
          <h2 className="truncate text-[16px] font-semibold">{title}</h2>
        </div>
        <div className="flex items-center gap-1">
          {torch !== 'unsupported' && (
            <button
              type="button"
              onClick={toggleTorch}
              aria-label={torch === 'on' ? 'Turn torch off' : 'Turn torch on'}
              className="grid size-10 place-items-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20"
            >
              {torch === 'on' ? <Zap size={18} /> : <ZapOff size={18} />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="grid size-10 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <X size={19} />
          </button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
        <div id={elementId} className="scanner-region absolute inset-0" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_30%,rgba(0,0,0,0.6)_100%)]" />

        <div className="pointer-events-none absolute top-1/2 left-1/2 h-[104px] w-[76%] max-w-[320px] -translate-x-1/2 -translate-y-1/2">
          <div className="absolute inset-0 rounded-[16px] ring-2 ring-lime/60" />
          <span className="absolute -top-px -left-px size-6 rounded-tl-[16px] border-t-[3px] border-l-[3px] border-lime" />
          <span className="absolute -top-px -right-px size-6 rounded-tr-[16px] border-t-[3px] border-r-[3px] border-lime" />
          <span className="absolute -bottom-px -left-px size-6 rounded-bl-[16px] border-b-[3px] border-l-[3px] border-lime" />
          <span className="absolute -right-px -bottom-px size-6 rounded-br-[16px] border-r-[3px] border-b-[3px] border-lime" />
          {running && !unknown && !error && (
            <span
              className="scan-line absolute inset-x-3 top-0 h-[2px] rounded-full bg-lime shadow-[0_0_14px_2px_rgba(212,245,107,0.55)]"
              style={{ '--scan-travel': '100px' } as CSSProperties}
            />
          )}
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
          {notice ? (
            <p key={notice.key} className="rise max-w-full truncate rounded-full bg-lime px-4 py-2 text-[13px] font-semibold text-rail">
              Added · {notice.label}
            </p>
          ) : error ? (
            <p className="max-w-[420px] rounded-[14px] bg-danger-deep/90 px-4 py-3 text-[13px] leading-snug">{error}</p>
          ) : (
            <p className="rounded-full bg-black/55 px-4 py-2 text-[12.5px] text-white/75 backdrop-blur-sm">
              {running ? 'Hold the barcode inside the frame' : 'Starting the camera…'}
            </p>
          )}
        </div>

        {unknown && (
          <div className="absolute inset-x-3 bottom-3 rounded-[18px] bg-rail-2 p-4 shadow-[var(--shadow-pop)]">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/60">Not in your inventory</p>
            <p className="mt-1 font-mono text-[15px] tracking-wide text-lime">{unknown}</p>
            <p className="mt-1 text-[12.5px] leading-snug text-white/70">
              No item carries this code yet. Add it once and it is scannable from then on.
            </p>
            <div className="mt-3 flex gap-2">
              {onAddUnknown && (
                <Button
                  variant="primary"
                  className="flex-1 !bg-lime !text-rail hover:!bg-lime-deep"
                  onClick={() => {
                    const code = unknown
                    scanAgain()
                    onClose()
                    onAddUnknown(code)
                  }}
                >
                  Add this item
                </Button>
              )}
              <Button variant="secondary" className="flex-1 !bg-white/10 !text-white !ring-white/15 hover:!bg-white/20" onClick={scanAgain}>
                Scan again
              </Button>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={useManual} className="border-t border-white/10 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <label htmlFor="manual-code" className="mb-1.5 flex items-center gap-1.5 text-[11.5px] text-white/62">
          <Keyboard size={13} /> Or type the code by hand
        </label>
        <div className="flex gap-2">
          <input
            id="manual-code"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            placeholder="e.g. 5012345678900"
            className="h-11 min-w-0 flex-1 rounded-[12px] border border-white/15 bg-white/5 px-3 font-mono text-[15px] text-white outline-none placeholder:text-white/45 focus:border-lime/60"
          />
          <Button type="submit" variant="primary" className="!bg-lime !text-rail hover:!bg-lime-deep" disabled={!manual.trim()}>
            Use code
          </Button>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-white/50">
          <ScanLine size={12} /> Supports EAN, UPC, Code 128, Code 39, ITF and QR
        </p>
      </form>
    </div>,
    document.body,
  )
}
