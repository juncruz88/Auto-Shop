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

/** A text file read back from the phone. */
export type ReadFile = { ok: true; text: string; where: string } | { ok: false; error: string }

/** Only a test build sends this. "empty" writes no text; "swap" has no new file to move. */
type FailAt = 'empty' | 'swap'

type Write = { name: string; data: string; type: string }

type FolderSave = {
  save(options: Write & { failAt?: FailAt }): Promise<void>
  /** The remembered folder only: no picker, so a background save can use it. */
  saveQuiet(options: Write): Promise<void>
  /** A file back from the remembered folder only, with no picker. */
  readQuiet(options: { name: string }): Promise<{ data: string }>
  /** Removes a file from the remembered folder only, with no picker. */
  removeQuiet(options: { name: string }): Promise<void>
  /** The names of the files in the remembered folder only, with no picker. */
  listQuiet(): Promise<{ names: string[] }>
}

const FolderSave = registerPlugin<FolderSave>('FolderSave')

type ShareOptions = { name: string; data: string; type: string; title?: string; subject?: string; text?: string }

type ShareFile = {
  /** Opens the phone's share sheet for one text file written to the app's cache. */
  share(options: ShareOptions): Promise<void>
}

const ShareFile = registerPlugin<ShareFile>('ShareFile')

/** How a file got off the phone: the share sheet, or a browser download. */
export type ShareOutcome =
  | { ok: true; how: 'share' | 'download' }
  | { ok: false; cancelled?: true; error?: string }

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

/**
 * Reads a text file back from the phone: the Documents folder first, then the
 * folder already picked. It never opens the picker, so a restore is one tap.
 */
export async function readQuietFile(name: string): Promise<ReadFile> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
  try {
    const file = await Filesystem.readFile({ path: name, directory: Directory.Documents, encoding: Encoding.UTF8 })
    if (typeof file.data === 'string' && file.data.trim()) return { ok: true, text: file.data, where: 'Documents folder' }
  } catch {
    // The phone blocks that folder, or the file is not there.
  }
  try {
    const file = await FolderSave.readQuiet({ name })
    if (typeof file?.data === 'string' && file.data.trim()) return { ok: true, text: file.data, where: PICKED_FOLDER }
  } catch {
    // No folder is picked yet, or the file is not in it.
  }
  return { ok: false, error: 'That file is not on this phone.' }
}

/**
 * Removes a text file from the phone: the Documents folder first, then the
 * folder already picked. It never opens the picker, so an old copy can go by
 * itself.
 */
export async function removeQuietFile(name: string): Promise<void> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  try {
    await Filesystem.deleteFile({ path: name, directory: Directory.Documents })
    return
  } catch {
    // Not in Documents, or the phone blocks that folder.
  }
  try {
    await FolderSave.removeQuiet({ name })
  } catch {
    // No folder is picked yet, or the file is already gone.
  }
}

/**
 * The names of the JSON files Tally can see: the Documents folder and the folder
 * already picked, together. Nothing is remembered in the app, so the folder is
 * the record and a reinstalled app still finds the files it wrote before.
 */
export async function listQuietNames(): Promise<string[]> {
  const names = new Set<string>()
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const list = await Filesystem.readdir({ path: '', directory: Directory.Documents })
    for (const file of list.files) names.add(file.name)
  } catch {
    // The phone blocks that folder, which is why the picker exists.
  }
  try {
    const list = await FolderSave.listQuiet()
    for (const name of list?.names ?? []) names.add(name)
  } catch {
    // No folder is picked yet.
  }
  return [...names].filter((name) => name.toLowerCase().endsWith('.json'))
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

/**
 * Hands a text file to the phone's share sheet, so it can go to Drive, email or
 * a chat. A browser uses the Web Share API when it can share files, and falls
 * back to a download otherwise.
 */
export async function shareTextFile(
  name: string,
  contents: string,
  type: string,
  options: { title?: string; subject?: string; text?: string } = {},
): Promise<ShareOutcome> {
  if (isNativeApp()) {
    try {
      await ShareFile.share({ name, data: contents, type, ...options })
      return { ok: true, how: 'share' }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
  try {
    const file = new File([contents], name, { type })
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
    if (typeof navigator.share === 'function' && nav.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: options.title, text: options.text })
      return { ok: true, how: 'share' }
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return { ok: false, cancelled: true }
    // Any other failure falls through to a download, so the file still gets out.
  }
  return downloadFile(name, contents, type)
    ? { ok: true, how: 'download' }
    : { ok: false, error: 'The browser would not start the download.' }
}
