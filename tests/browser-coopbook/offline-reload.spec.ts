import { expect, test } from '@playwright/test';

/**
 * The reason Coopbook has a service worker: a farmer in a field with no signal
 * reloads the page and must still see the book. The first load caches the
 * shell; this drops the network and reloads to prove the records survive.
 */
test('keeps the records after a reload with no network', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('#farm-name')).toHaveText('Your farm');

  // The worker installs and claims the page a moment after first paint; wait
  // for it, so the reload below is answered from its cache rather than the
  // browser's.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await page.locator('a[data-tab="batches"]').click();
  await page.locator('#view [data-action="add-batch"]').first().click();
  await page.locator('#field-label').fill('Offline batch');
  await page.locator('#field-count').fill('4');
  await page.locator('#record-form button[type="submit"]').click();
  await expect(page.locator('#record-form')).toHaveCount(0);
  await expect(page.locator('#view')).toContainText('Offline batch');

  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator('#farm-name')).toHaveText('Your farm');
    await expect(page.locator('#view')).toContainText('Offline batch');
  } finally {
    await context.setOffline(false);
  }
});
