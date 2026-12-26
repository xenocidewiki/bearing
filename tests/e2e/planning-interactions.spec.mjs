import { test, expect } from './fixture.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' });

test('cancel from a booking returns to its map trigger or its Day plan row, including after Keep it', async ({ page }) => {
  const map = page.getByRole('region', { name: 'Time map' });
  const now = button(map, /^Now .*Rollout brief/);
  const panel = page.locator('#panel');
  await now.click();
  await button(panel, 'Remove block').click();
  await button(panel, 'Keep it').click();
  await panel.getByLabel('Minutes', { exact: true }).fill('12');
  await page.keyboard.press('Escape');
  await button(panel, 'Discard changes').click();
  await expect(now).toBeFocused();
  await button(map, /^Whole day/).click();
  const walk = button(map, /^Walk, 10:50/);
  await walk.press('Enter');
  await page.keyboard.press('Escape');
  await expect(walk).toBeFocused();
  await page.keyboard.press('g');
  const row = button(panel, /^10:50 .*Walk/);
  await row.click();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('map arrows inspect the requested minute and reveal even the shortest whole-day labels', async ({ page }) => {
  const map = page.getByRole('region', { name: 'Time map' });
  await button(map, /^Now .*Rollout brief/).press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Transition/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await button(map, /^Whole day/).click();
  await button(map, /^Rollout brief,/).press('ArrowRight');
  await expect(button(map, /^Transition, 09:55/)).toBeFocused();
  const preview = map.locator('#inspection');
  await expect(preview).toContainText(/Transition.*09:55/);
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(preview).toContainText('Team sync');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Team sync · 10:00–10:20')).toBeVisible();
  await expect(preview).toBeHidden();
});

test('short transition labels have distinct hit areas and inspect the same time they preview', async ({ page }) => {
  const map = page.getByRole('region', { name: 'Time map' });
  await button(map, /^Whole day/).click();
  const buffer = button(map, /^Transition, 09:55/);
  const { x, y, width, height } = await buffer.boundingBox();
  expect(width).toBeGreaterThanOrEqual(24);
  const mid = y + height / 2;
  await page.mouse.move(x + 1, mid);
  await expect(map.locator('#inspection')).toContainText('Transition / 09:55');
  await page.mouse.click(x + width - 1, mid);
  await expect(page.getByRole('heading', { name: '09:55 · Transition' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.click(x + width + 1, mid);
  await expect(page.getByText('Team sync · 10:00–10:20')).toBeVisible();
});

test.describe('coarse pointers', () => {
  test.use({ hasTouch: true });

  test('tablet uses the large day reader for a five-minute transition', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 820 });
    const map = page.getByRole('region', { name: 'Time map' });
    await button(map, /^Whole day/).tap();
    await button(map, 'Next calendar block').tap();
    await button(map, /09:55.*10:00.*Transition/).tap();
    await expect(page.getByRole('heading', { name: /Transition/ })).toBeVisible();
  });

  test('a second tap with drift cannot remove the adjacent Main task and declare victory', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await button(page, /^Main 2\/4/).tap();
    const remove = button(page, /^Remove from today’s main work: Explain the cost/);
    const { x, y, width, height } = await remove.boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.touchscreen.tap(x + width / 2 + 4, y + height / 2 - 3);
    await expect(button(page, /^Remove from today’s main work: Describe/)).toBeVisible();
    await expect(button(page, /^Add to main work: Explain the cost/)).toBeVisible();
  });
});

test('a held reorder key moves a filtered task once, in the full order', async ({ page }) => {
  await button(page, /^Main 2\/4/).click();
  const search = page.getByRole('searchbox');
  await search.fill('blocked');
  await search.press('Enter');
  await page.keyboard.press('=');
  await page.keyboard.down('Shift');
  await page.keyboard.down('ArrowUp');
  await page.keyboard.down('ArrowUp');
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('Shift');
  await expect(search).toHaveValue('blocked');
  await expect(button(page, /^Help requests.*Find out/)).toBeFocused();
  await button(page, /^Choose position: Find out/).click();
  await expect(button(page, '2')).toBeDisabled();
});

test('discarding a block returns to Later without discarding its separately saved task', async ({ page }) => {
  await page.keyboard.press('Shift+u');
  const panel = page.locator('#panel');
  await button(panel, 'Later').click();
  await button(panel, 'Plan a block').click();
  await button(panel, 'New task').click();
  await panel.getByLabel('Task', { exact: true }).fill('Collect parcel');
  await button(panel, 'Add task').click();
  await button(panel, 'Back').click();
  await button(panel, 'Discard changes').click();
  await expect(button(panel, 'Later')).toHaveAttribute('aria-current', 'page');
  await expect(button(panel, 'Add to today: Collect parcel')).toBeVisible();
});

test.describe('local reminders', () => {
  test.use({ timezoneId: 'Pacific/Honolulu' });

  test('future reminder retains its local time and follows task renames', async ({ page }) => {
    await page.keyboard.press('Shift+u');
    const panel = page.locator('#panel');
    await button(panel, 'New task').click();
    const title = panel.getByLabel('Task', { exact: true });
    await title.fill('Collect parcel');
    await button(panel, 'Add task').click();
    await button(panel, 'Collect parcel').click();
    await button(panel, 'Remind me…').click();
    const day = panel.getByLabel('Day', { exact: true });
    const later = new Date(await day.inputValue());
    later.setUTCDate(later.getUTCDate() + 7);
    const date = later.toISOString().slice(0, 10);
    await day.fill(date);
    await panel.getByLabel('At a specific time').check();
    const time = panel.getByLabel('Local time');
    await time.fill('23:45');
    await button(panel, 'Set reminder').click();
    await button(panel, /^Collect parcel /).click();
    await title.fill('Collect envelope');
    await button(panel, 'Save changes').click();
    await button(panel, 'Reschedule Collect envelope').click();
    await expect(panel.getByText('Collect envelope', { exact: true })).toBeVisible();
    await expect(day).toHaveValue(date);
    await expect(time).toHaveValue('23:45');
    await button(panel, 'Reschedule').click();
    await button(panel, 'Dismiss reminder: Collect envelope').click();
    await button(panel, 'Today').click();
    await expect(button(panel, 'Finish Collect envelope')).toBeVisible();
  });
});
