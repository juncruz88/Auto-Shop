/**
 * Hands a generated text file to the browser's downloader.
 *
 * Returns false only when the download could not start at all. A phone may also
 * drop the file without a word, so a caller that is about to delete the only
 * copy of something must ask the user to look at the file first.
 */
export function downloadFile(name: string, contents: string, type: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([contents], { type }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.rel = 'noopener'
    // The link must be in the page for some WebViews to follow it.
    document.body.appendChild(link)
    link.click()
    link.remove()
    // A WebView may read the blob after the click returns, so the URL lives on.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return true
  } catch {
    return false
  }
}
