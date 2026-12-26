import { test, expect } from './fixture.mjs';

test('All open counts task updates, project notes and reminders before leaving the editor', async ({ page }) => {
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  const today = panel.getByRole('button', { name: /^Today / });
  const initial = Number((await today.innerText()).match(/\d+/)[0]);
  await panel.getByRole('button', { name: /^All open/ }).click();
  const group = panel.getByRole('rowgroup', { name: 'Help requests' });
  const task = group.getByRole('row', { name: /^Task: Make the handoff/ });
  const current = task.getByLabel('Current state');
  await current.click();
  await page.keyboard.type('Ready');
  // The extra task and its project's current task both enter Today.
  await expect(today).toHaveAccessibleName(`Today ${initial + 2}`);
  await expect(current).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('!');
  await expect(current).toHaveValue('Read!y');
  await current.clear();
  await expect(today).toHaveAccessibleName(`Today ${initial}`);
  await expect(current).toBeFocused();
  await group.getByRole('button', { name: /^Project notes/ }).click();
  const notes = group.getByRole('row', { name: /^Project notes/ }).getByLabel('Current state');
  await notes.fill('Triage complete');
  await expect(today).toHaveAccessibleName(`Today ${initial + 1}`);
  await notes.press('Escape');
  await task.getByRole('button', { name: 'Contact' }).click();
  await page.keyboard.type('Alex');
  await expect(today).toHaveAccessibleName(`Today ${initial + 2}`);
  await task.getByRole('button', { name: 'Remove reminder' }).click();
  await expect(today).toHaveAccessibleName(`Today ${initial + 1}`);
  await today.click();
  await expect(task).toBeHidden();
  await expect(group.getByRole('row', { name: /^Task:/ })).toHaveCount(1);
});

test('weekly review leaves a note editor for the week, then closes to Desk even from Inbox', async ({ page }) => {
  await page.keyboard.press('i');
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', { name: /Weekly review/ }).click();
  const panel = page.locator('#panel');
  await panel.getByRole('button', { name: /Note a hassle/ }).click();
  await page.keyboard.press('Escape');
  await expect(panel.getByRole('heading', { name: 'Personal task activity' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Current task' })).toBeVisible();
  await expect(panel).toBeHidden();
});

test('identical manual logs can be corrected and deleted independently by name', async ({ page }) => {
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  await panel.getByText(/Add untimed work/).click();
  const minutes = panel.getByRole('spinbutton', { name: 'Minutes', exact: true });
  for (let i = 0; i < 2; i++) {
    await minutes.fill('15');
    await minutes.press('Enter');
  }
  const first = panel.getByRole('spinbutton', { name: /Minutes for Rollout brief .*Manual #1, Today/ });
  const second = panel.getByRole('spinbutton', { name: /Minutes for Rollout brief .*Manual #2, Today/ });
  await first.fill('25');
  await panel.getByRole('button', { name: /Save time for .*Manual #1, Today, 15 min saved/ }).click();
  await expect(first).toHaveAccessibleName(/25 min saved/);
  await panel.getByRole('button', { name: /Delete time for .*Manual #2, Today, 15 min saved/ }).click();
  await expect(first).toHaveValue('25');
  await expect(second).toBeHidden();
  await panel.getByRole('button', { name: /Undo removal of .*Manual #2, Today, 15 min saved/ }).click();
  await expect(second).toHaveValue('15');
  await expect(panel.getByText('40 min confirmed')).toBeVisible();
});

test('Today restores an interrupted edit even when clearing it would hide the entire project', async ({ page }) => {
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  const all = panel.getByRole('button', { name: /^All open/ });
  const today = panel.getByRole('button', { name: /^Today / });
  const group = panel.getByRole('rowgroup', { name: 'Help requests' });
  const task = group.getByRole('row', { name: /^Task: Make the handoff/ });
  const state = task.getByLabel('Current state');
  await all.click();
  await state.fill('Draft');
  await today.click();
  const count = await today.innerText();
  await state.clear();
  await page.keyboard.press('Alt+x');
  await page.keyboard.press('Alt+r');
  await page.getByRole('button', { name: /Return to editor/ }).click();
  await expect(state).toBeFocused();
  await expect(today).toHaveText(count);
  await page.keyboard.type('Approved');
  await page.keyboard.press('Control+Enter');
  await expect(task.getByLabel('Next action')).toBeFocused();
  await all.click();
  await expect(state).toHaveValue('Approved');
  await state.clear();
  await today.click();
  await expect(group).toBeHidden();
});
