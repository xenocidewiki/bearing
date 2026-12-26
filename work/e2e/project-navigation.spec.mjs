import { test, expect } from './fixture.mjs';

const feedback = 'Send useful feedback.';

test('clicking Projects search leaves the Desk shortcut drilldown and clearing it keeps the task for Work', async ({ page }) => {
  await page.keyboard.press('m');
  const panel = page.locator('#panel');
  const search = panel.getByRole('searchbox');
  await search.click();
  await search.fill('feedback');
  await search.press('Enter');
  await expect(panel.getByRole('button', { name: /^Send useful feedback/ })).toBeFocused();
  await page.keyboard.press('Escape');
  const project = panel.getByRole('button', { name: /^Code review/ });
  await expect(project).toBeFocused();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(project).toBeFocused();
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('#action')).toHaveText(feedback);
});

test('the narrow project list identifies the task that reopens after browsing beyond a match', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.keyboard.press('m');
  await page.keyboard.press('/');
  const panel = page.locator('#panel');
  const search = panel.getByRole('searchbox');
  await search.fill('main change');
  await search.press('Enter');
  await page.keyboard.press('j');
  await page.keyboard.press('Escape');
  const project = panel.getByRole('button', { name: /^Code review/ });
  await expect(project).toContainText(feedback);
  await search.clear();
  await search.press('Enter');
  await expect(panel.getByRole('button', { name: /^Send useful feedback/ })).toBeFocused();
  await page.keyboard.press('r');
  await expect(panel.getByRole('textbox', { name: 'Task', exact: true })).toHaveValue(feedback);
});

test('Atlas cancellation and row navigation keep the correct task after changing Main', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.keyboard.press('Shift+m');
  const panel = page.locator('#panel');
  const search = panel.getByRole('searchbox');
  await search.fill('main change');
  await search.clear();
  await search.press('Enter');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('heading', { name: 'Code review' })).toBeFocused();
  await panel.getByRole('button', { name: /^Add to main work: Check the main change/ }).click();
  const toggle = panel.getByRole('button', { name: /^Remove from main work: Check the main change/ });
  await expect(toggle).toBeFocused();
  await page.keyboard.press('a');
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('j');
  const task = panel.locator('.atlas-open').filter({ hasText: feedback });
  await expect(task).toBeFocused();
  await page.keyboard.press('a');
  await page.keyboard.press('Escape');
  await expect(task).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#action')).toHaveText(feedback);
});
