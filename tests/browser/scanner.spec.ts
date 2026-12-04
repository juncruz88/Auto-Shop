import { expect, test, type Page } from '@playwright/test';
import QRCode from 'qrcode';

// Replace the webcam with a canvas that continuously paints the QR code.
// getUserMedia and the ZXing decoder still run for real.
async function stubCameraWithQrCode(page: Page, value: string) {
  const qrCode = await QRCode.toDataURL(value, {
    errorCorrectionLevel: 'M',
    margin: 4,
    width: 480,
  });

  await page.addInitScript((qrCode) => {
    if (!navigator.mediaDevices) {
      Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
    }
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not create a canvas context');

      const image = new Image();
      image.src = qrCode;
      await image.decode();

      const draw = () => {
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 80, 0, 480, 480);
      };
      draw();
      Object.assign(window, { scannerTestCanvas: canvas, scannerTestTimer: setInterval(draw, 100) });

      return canvas.captureStream(10);
    };
  }, qrCode);
}

// Open Inventory → Scan part and start the camera through the stub.
async function openScanner(page: Page) {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Inventory' }).click();
  await page.getByRole('button', { name: 'Scan part', exact: true }).click();

  const scanner = page.getByRole('dialog', { name: 'Scan a part' });
  await expect(scanner).toBeVisible();
  await scanner.getByRole('button', { name: 'Start camera', exact: true }).click();
  return scanner;
}

test('scanner decodes a part QR code from a camera stream', async ({ page }) => {
  await stubCameraWithQrCode(page, 'WB-22');

  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const scanner = await openScanner(page);

  await expect(scanner).toContainText('Wiper blade 22', { timeout: 20_000 });
  await expect(scanner).toContainText('WB-22');
  await expect(scanner).toContainText('2 in stock');
  await expect(scanner.getByText(/No part with the code/)).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('scanner reports a decoded code with no matching part', async ({ page }) => {
  await stubCameraWithQrCode(page, 'WB-999');

  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const scanner = await openScanner(page);

  await expect(scanner).toContainText('No part with the code “WB-999”', { timeout: 20_000 });
  await expect(scanner.getByRole('button', { name: 'Create a part with this SKU' })).toBeVisible();
  expect(pageErrors).toEqual([]);
});
