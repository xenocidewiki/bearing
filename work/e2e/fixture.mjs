import { test as base, expect } from '@playwright/test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { start } from '../src/server/main.ts';

export { expect };
export const test = base.extend({
  app: async ({}, use) => {
    // Bearing requires canonical parents and a short pathname for its Unix socket.
    const home = mkdtempSync(join(realpathSync('/tmp'), 'bearing-e2e-'));
    try {
      const app = await start({ home, port: 0 });
      try { await use(app); } finally { await app.close(); }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  },
  page: async ({ page, app }, use) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(app.url);
    await expect(page.locator('#action')).toHaveText('Explain the cost of a staged rollout.');
    await use(page);
    expect(errors, 'uncaught application errors').toEqual([]);
  },
});
