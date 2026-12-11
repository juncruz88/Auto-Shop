import { Capacitor } from '@capacitor/core'

import { downloadFile } from './download'

/**
 * Writes a text file where the user can find it, and says whether it landed.
 *
 * The Android app writes the file on the phone and checks it afterwards; a
 * browser gets the normal download.
 */
export type SavedFile = { ok: true; where: string | null } | { ok: false; error: string }

export const isNativeApp = () => Capacitor.isNativePlatform()

/** The phone's Documents folder first, since it is easy to find, then the app's own folder. */
async function saveNative(name: string, contents: string): Promise<SavedFile> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
  const places = [
    { directory: Directory.Documents, where: 'Documents folder' },
    { directory: Directory.Data, where: 'app folder' },
  ]
  let problem = 'The phone did not save the file.'
  for (const place of places) {
    try {
      await Filesystem.writeFile({
        path: name,
        data: contents,
        directory: place.directory,
        encoding: Encoding.UTF8,
        recursive: true,
      })
      // A write that reports success but leaves no bytes is not a saved file.
      const stat = await Filesystem.stat({ path: name, directory: place.directory })
      if (stat.size) return { ok: true, where: place.where }
      problem = 'The phone wrote an empty file.'
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error)
    }
  }
  return { ok: false, error: problem }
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
