import type { ReactNode } from 'react'

export type Notify = (
  message: ReactNode,
  action?: { label: string; run: () => void },
  tone?: 'default' | 'error',
) => void
