import { Capacitor } from '@capacitor/core'

import { downloadFile } from './download'

/**
 * Writes a text file where the user can find it, and says whether it landed.
 *
 * The Android app writes the file into the phone's Documents folder and checks
 * it afterwards; a browser gets the normal download. If the phone blocks that
 * folder, nothing is saved and the caller says so, because a file in the app's
 * private storage cannot be found in the Files app or picked for Restore.
 */
export type SavedFile = { ok: true; where: string | null } | { ok: false; error: string }

export const isNativeApp = () => Capacitor.isNativePlatform()

async function saveNative(name: string, contents: string): Promise<SavedFile> {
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
    if (!stat.size) return { ok: false, error: 'The phone wrote an empty file.' }
    return { ok: true, where: 'Documents folder' }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { ok: false, error: `This phone did not let Tally write to the Documents folder. ${detail}` }
  }
}

export async function saveTextFile(name: string, contents: string, type: string): Promise<SavedFile> {
  if (!isNativeApp()) {
    return downloadFile(name, contents, type)
      ? { ok: true, where: null }
      : { ok: false, error: 'The browser would not start the download.' }
  }
  try {
    return await saveNative(name, contents)
  } catch {
    return { ok: false, error: 'The phone files could not be opened.' }
  }
}
