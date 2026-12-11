import { AlertTriangle, Download, X } from 'lucide-react'

import { downloadFile } from '../lib/download'
import { useStore, writeBackup } from '../lib/store'
import { Button } from './Button'

/**
 * Says plainly when a save did not reach the phone, or when Tally had to open
 * the copy from before the newest save.
 */
export function SaveBanner() {
  const { state, saveProblem, recovery, dismissRecovery } = useStore()
  if (!saveProblem && !recovery) return null

  const backup = () => {
    const stamp = new Date().toISOString().slice(0, 10)
    downloadFile(`tally-backup-${stamp}.json`, writeBackup(state), 'application/json')
  }

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-[12.5px] leading-snug md:px-8 ${
        saveProblem ? 'bg-danger-deep text-white' : 'bg-amber-tint text-amber-ink'
      }`}
    >
      <AlertTriangle size={16} className="shrink-0" />
      <p className="min-w-0 flex-1">{saveProblem ?? recovery}</p>
      {saveProblem ? (
        <Button size="sm" onClick={backup} className="!bg-white/15 !text-white hover:!bg-white/25">
          <Download size={14} /> Download backup
        </Button>
      ) : (
        <Button size="sm" variant="ghost" onClick={dismissRecovery} className="!text-amber-ink hover:!bg-amber-ink/10">
          <X size={14} /> Got it
        </Button>
      )}
    </div>
  )
}
