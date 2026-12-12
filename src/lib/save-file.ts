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

type Write = { name: string; data: string; type: string }

type FolderSave = {
  save(options: Write & { failAt?: FailAt }): Promise<void>
  /** The remembered folder only: no picker, so a background save can use it. */
  saveQuiet(options: Write): Promise<void>
}

const FolderSave = registerPlugin<FolderSave>('FolderSave')

/** The answer for a save that went into the folder the user picked with the phone's picker. */
export const PICKED_FOLDER = 'folder you picked'

export const isNativeApp = () => Capacitor.isNativePlatform()

async function attempt(send: () => Promise<void>, where: string): Promise<SavedFile> {
  try {
    await send()
    return { ok: true, where }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

const folderSave = (name: string, data: string, type: string, failAt?: FailAt) =>
  attempt(() => FolderSave.save({ name, data, type, failAt }), PICKED_FOLDER)

/** Writes into the phone's own Documents folder; false when the phone blocks it. */
async function writeDocuments(name: string, contents: string): Promise<boolean> {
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
    return Boolean(stat.size)
  } catch {
    return false
  }
}

async function saveNative(name: string, contents: string, type: string): Promise<SavedFile> {
  if (await writeDocuments(name, contents)) return { ok: true, where: 'Documents folder' }
  return folderSave(name, contents, type)
}

/**
 * A save with nobody watching: the Documents folder, then the folder already
 * picked. It never opens the picker, so on a phone with no picked folder and a
 * blocked Documents folder it reports an error instead.
 */
export async function saveQuiet(name: string, contents: string, type: string): Promise<SavedFile> {
  if (await writeDocuments(name, contents)) return { ok: true, where: 'Documents folder' }
  return attempt(() => FolderSave.saveQuiet({ name, data: contents, type }), PICKED_FOLDER)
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
