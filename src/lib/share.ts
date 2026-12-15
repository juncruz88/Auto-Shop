/** The share method the Android app adds to the web page. */
type AndroidShare = {
  shareText?: (title: string, text: string) => void;
};

function androidApp(): AndroidShare | undefined {
  return (window as Window & { AndroidApp?: AndroidShare }).AndroidApp;
}

/**
 * Print a stand-alone HTML page: the Android print service on the app, or the
 * browser print dialog on other phones.
 */
export function printHtml(html: string): void {
  const bridge = (window as Window & { AndroidApp?: { printInvoice?: (html: string) => void } })
    .AndroidApp;
  if (bridge?.printInvoice) {
    bridge.printInvoice(html);
    return;
  }
  window.print();
}

/**
 * Send a short text to any app the phone has: the Android bridge first, then the
 * browser share sheet, then the clipboard. Returns a note to show, or an empty
 * string when the phone handled it or the customer closed the sheet.
 */
export async function shareText(
  title: string,
  text: string,
  cannotShare = 'This phone cannot share. Copy the details by hand.',
): Promise<string> {
  const native = androidApp();
  if (native?.shareText) {
    native.shareText(title, text);
    return '';
  }
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return '';
    } catch (error) {
      // A cancelled share is not a failure, so it says nothing and copies nothing.
      if (error instanceof Error && error.name === 'AbortError') return '';
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'Copied. Paste it into Viber, Messenger or Messages.';
  } catch {
    return cannotShare;
  }
}
