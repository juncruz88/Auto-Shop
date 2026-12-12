import { Capacitor, registerPlugin } from '@capacitor/core'

import { downloadFile } from './download'

/**
 * Writes a text file where the user can find it, and says whether it landed.
 *
 * The Android app writes into the phone's Documents folder and checks the file
 * afterwards. When the phone blocks that folder, the user picks a folder with
 * the phone's own picker and Tally writes there. A browser gets the normal
 * download.
 */
export type SavedFile = { ok: true; where: string | null } | { ok: false; error: string }

/** Only a test build sends this. "empty" writes no text; "swap" has no new file to move. */
type FailAt = 'empty' | 'swap'

type FolderSave = {
  save(options: { name: string; data: string; type: string; failAt?: FailAt }): Promise<void>
}

const FolderSave = registerPlugin<FolderSave>('FolderSave')

export const isNativeApp = () => Capacitor.isNativePlatform()

async function folderSave(name: string, data: string, type: string, failAt?: FailAt): Promise<SavedFile> {
  try {
    await FolderSave.save({ name, data, type, failAt })
    return { ok: true, where: 'folder you picked' }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function saveNative(name: string, contents: string, type: string): Promise<SavedFile> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
  try {
    await Filesystem.writeFile({
      path: name,
      data: contents,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    })
    // A write that reports success but leaves no bytes is not a saved file.
    const stat = await Filesystem.stat({ path: name, directory: Directory.Documents })
    if (stat.size) return { ok: true, where: 'Documents folder' }
  } catch {
    // The phone blocks this folder, so the user picks one below.
  }
  return folderSave(name, contents, type)
}

/** Test build only: saves tally-test.json into the picked folder, with one step broken. */
export const testFolderSave = (failAt?: FailAt) =>
  folderSave('tally-test.json', failAt === 'empty' ? '' : '{"test":1}', 'application/json', failAt)

export async function saveTextFile(name: string, contents: string, type: string): Promise<SavedFile> {
  if (isNativeApp()) return saveNative(name, contents, type)
  return downloadFile(name, contents, type)
    ? { ok: true, where: null }
    : { ok: false, error: 'The browser would not start the download.' }
}
