import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'

export type ToastData = {
  key: number
  message: ReactNode
  action?: { label: string; run: () => void }
  tone?: 'default' | 'error'
}

/** Dark pill above the mobile tab bar. Pass `null` to hide it. */
export function Toast({ toast, onDismiss }: { toast: ToastData | null; onDismiss: () => void }) {
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[80] flex justify-center px-4 md:bottom-6">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.key}
            role="status"
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className={`pointer-events-auto flex max-w-full items-center gap-3 rounded-full py-2 pl-4 text-[13.5px] text-white shadow-[var(--shadow-pop)] ${
              toast.action ? 'pr-2' : 'pr-4'
            } ${toast.tone === 'error' ? 'bg-danger-deep' : 'bg-rail/95'}`}
          >
            <span className="min-w-0 truncate">{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  onDismiss()
                  toast.action!.run()
                }}
                className="min-h-8 shrink-0 rounded-full bg-white/15 px-3 py-1 text-[12.5px] font-semibold transition-colors hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-white"
              >
                {toast.action.label}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
