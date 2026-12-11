import { Capacitor } from '@capacitor/core'

import { downloadFile } from './download'

/**
 * Writes a text file where the user can find it, and reports whether it landed.
 *
 * Inside the Android app a browser download may never arrive, so the month file
 * is written with the Filesystem plugin instead and checked afterwards. In a
 * browser the file goes through the normal download.
 */
export type SavedFile = { ok: true; where: string | null } | { ok: false; error: string }

export const isNativeApp = () => Capacitor.isNativePlatform()

/** Where the phone file goes, best first. The public Documents folder is easiest to find. */
async function saveNative(name: string, contents: string): Promise<SavedFile> {
  let problem = ''
  try {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
    const places = [
      { directory: Directory.Documents, where: 'Documents folder' },
      { directory: Directory.External, where: 'Tally folder' },
      { directory: Directory.Data, where: 'Tally private folder' },
    ]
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
        if (!stat.size) {
          problem = 'The phone wrote an empty file.'
          continue
        }
        return { ok: true, where: place.where }
      } catch (error) {
        problem = error instanceof Error ? error.message : String(error)
      }
    }
  } catch {
    problem = 'The phone files could not be opened.'
  }
  return { ok: false, error: problem || 'The phone did not save the file.' }
}

export async function saveTextFile(name: string, contents: string, type: string): Promise<SavedFile> {
  if (isNativeApp()) return saveNative(name, contents)
  return downloadFile(name, contents, type)
    ? { ok: true, where: null }
    : { ok: false, error: 'The browser would not start the download.' }
}
