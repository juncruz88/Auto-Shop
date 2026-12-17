/** The share and print methods the Android app adds to the web page. */
type AndroidApp = {
  shareText?: (title: string, text: string) => void;
  printInvoice?: (html: string) => void;
};

function androidApp(): AndroidApp | undefined {
  return (window as Window & { AndroidApp?: AndroidApp }).AndroidApp;
}

/**
 * Print a stand-alone HTML page: the system print service on the Android app,
 * or the browser print dialog on other phones.
 */
export function printHtml(html: string): void {
  const native = androidApp();
  if (native?.printInvoice) {
    native.printInvoice(html);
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
