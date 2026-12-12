import { AlertTriangle, Download, X } from 'lucide-react'
import { useState } from 'react'

import { autoSaveAgain } from '../lib/auto-backup'
import { PICKED_FOLDER, saveTextFile } from '../lib/save-file'
import { useStore, writeBackup } from '../lib/store'
import { Button } from './Button'

/**
 * Says plainly when a save did not reach the phone, or when Tally had to open
 * the copy from before the newest save.
 */
export function SaveBanner() {
  const { state, saveProblem, recovery, dismissRecovery } = useStore()
  // Says whether the rescue backup reached the phone, so a silent loss cannot repeat.
  const [note, setNote] = useState<string | null>(null)
  if (!saveProblem && !recovery) return null

  const backup = async () => {
    const stamp = new Date().toISOString().slice(0, 10)
    const saved = await saveTextFile(`tally-backup-${stamp}.json`, writeBackup(state), 'application/json')
    // A folder just picked is used by the automatic backup at once.
    if (saved.ok && saved.where === PICKED_FOLDER) autoSaveAgain()
    setNote(saved.ok ? `Backup saved${saved.where ? ` in the ${saved.where}` : ''}.` : `Not saved. ${saved.error}`)
  }

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-[12.5px] leading-snug md:px-8 ${
        saveProblem ? 'bg-danger-deep text-white' : 'bg-amber-tint text-amber-ink'
      }`}
    >
      <AlertTriangle size={16} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <p>{saveProblem ?? recovery}</p>
        {note && <p className="mt-0.5 text-[11.5px] opacity-90">{note}</p>}
      </div>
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
