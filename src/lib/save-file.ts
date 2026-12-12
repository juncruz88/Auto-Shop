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

type FolderSave = {
  save(options: { name: string; data: string; type: string; failAt?: 'write' | 'rename' }): Promise<void>
}

const FolderSave = registerPlugin<FolderSave>('FolderSave')

export const isNativeApp = () => Capacitor.isNativePlatform()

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
  try {
    await FolderSave.save({ name, data: contents, type })
    return { ok: true, where: 'folder you picked' }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Test build only: saves tally-test.json into the picked folder, with one step forced to fail. */
export async function testFolderSave(failAt?: 'write' | 'rename'): Promise<SavedFile> {
  try {
    await FolderSave.save({ name: 'tally-test.json', data: '{"test":1}', type: 'application/json', failAt })
    return { ok: true, where: 'folder you picked' }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function saveTextFile(name: string, contents: string, type: string): Promise<SavedFile> {
  if (isNativeApp()) return saveNative(name, contents, type)
  return downloadFile(name, contents, type)
    ? { ok: true, where: null }
    : { ok: false, error: 'The browser would not start the download.' }
}
