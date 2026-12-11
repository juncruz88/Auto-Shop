import { AnimatePresence, motion } from 'motion/react'
import { useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { useOverlay } from './useOverlay'

type Props = {
  open: boolean
  onClose: () => void
  label: string
  children: ReactNode
  width?: number
}

/** Bottom sheet on phones, centred dialog from `sm` up. Escape and the scrim close it. */
export function Modal({ open, onClose, label, children, width = 560 }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useOverlay(ref, { open, onClose })

  return createPortal(
    <AnimatePresence>
      {open && (
        <div key="modal" className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
          <motion.div
            className="absolute inset-0 bg-rail/45 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            tabIndex={-1}
            initial={{ opacity: 0, y: 28, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.99, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[22px] bg-paper shadow-[var(--shadow-pop)] outline-none sm:max-h-[min(760px,88dvh)] sm:rounded-[20px]"
            style={{ maxWidth: width }}
          >
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
