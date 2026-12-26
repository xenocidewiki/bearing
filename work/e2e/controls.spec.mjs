import { test, expect } from './fixture.mjs';

const button = (root, name) => root.getByRole('button', { name });
const settings = (page) => page.locator('#sections [data-do=settings]').click();
const panel = (page) => page.locator('#panel');

test('command search cancels to the insertion point, handles no results and opens the chosen view', async ({ page }) => {
  const draft = page.locator('#note');
  await draft.fill('Before after');
  await draft.press('Home');
  await draft.press('Control+ArrowRight');
  const caret = await draft.evaluate(el => el.selectionStart);
  await draft.press('Control+k');
  const query = page.getByRole('combobox', { name: 'Find an action or project' });
  await query.fill('zxzzzzzzz');
  await query.press('Enter');
  await expect(page.locator('#matches')).toHaveText('No matching command.');
  await button(page, 'Close commands').click();
  await expect(draft).toBeFocused();
  await draft.press('Z');
  expect(await draft.inputValue()).toBe('Before after'.slice(0, caret) + 'Z' + 'Before after'.slice(caret));
  await button(page, 'Search commands and shortcuts').click();
  await query.fill('project');
  const selection = page.locator('#matches').getByRole('option', { selected: true }).locator('span');
  await expect(selection).toHaveText('Projects');
  await query.press('ArrowDown');
  await expect(selection).toHaveText('Project tasks');
  await query.press('ArrowUp');
  await query.press('Enter');
  await expect(panel(page)).toHaveAttribute('data-view', 'work');
  await page.locator('#sections [data-do=desk]').click();
  await page.keyboard.press('?');
  await query.fill('overview timeline');
  await page.getByRole('option', { name: /Whole day/ }).click();
  await expect(page.locator('#crossing')).toBeHidden();
  await page.keyboard.press('o');
  await expect(page.locator('#crossing')).toBeVisible();
});

test('command search protects unfinished form text and resolves an exact duty chord', async ({ page }) => {
  await page.keyboard.press('r');
  const task = panel(page).getByRole('textbox', { name: 'Task', exact: true });
  await task.fill(' ');
  await button(panel(page), 'Save task').click();
  await expect(task).toBeFocused();
  await expect(task).toHaveAccessibleDescription('Name the task.');
  await task.fill('Draft title');
  await expect(task).not.toHaveAttribute('aria-invalid', 'true');
  const query = page.locator('#query');
  await task.press('Control+k');
  await query.fill('alt+q');
  await query.press('Enter');
  await expect(page.getByRole('heading', { name: 'SOC response' })).toBeVisible();
  await page.keyboard.press('Alt+KeyR');
  await expect(task).toBeFocused();
  await task.press('Control+k');
  await query.fill('board');
  await query.press('Enter');
  await button(panel(page), 'Keep editing').click();
  await expect(task).toHaveValue('Draft title');
  await task.press('Control+k');
  await query.fill('board');
  await query.press('Enter');
  await panel(page).locator('.edit-decision').getByText('Save & continue').click();
  await expect(panel(page)).toHaveAttribute('data-view', 'board');
  await expect(button(panel(page), /^Edit Draft title/)).toBeVisible();
});

test('collapse, resize and navigate with a drawer without losing draft or sending its shortcuts to the desk', async ({ page }) => {
  const toggle = page.locator('#toggleSections');
  const draft = page.locator('#note');
  await draft.fill('A partial line');
  await toggle.click();
  await expect(page.getByRole('navigation')).toBeHidden();
  await expect(draft).toBeFocused();
  await page.setViewportSize({ width: 360, height: 660 });
  const drawer = page.locator('#sectionDrawer');
  await toggle.click();
  await page.keyboard.press('x');
  await page.keyboard.press('ArrowDown');
  await expect(drawer.locator('[data-do=priorities]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(draft).toBeFocused();
  await toggle.click();
  await button(drawer, 'Close navigation').click();
  await expect(draft).toHaveValue('A partial line');
  await toggle.click();
  await page.keyboard.press('Shift+u');
  await expect(panel(page)).toHaveAttribute('data-view', 'upcoming');
  await expect(drawer).toBeHidden();
  await page.goBack();
  await expect(draft).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(page.locator('#sections [aria-current]')).toHaveText('Desk');
  await expect(draft).toHaveValue('A partial line');
});

test('Preferences replaces the Desk from the phone menu and Back returns to the draft', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 750 });
  const draft = page.locator('#note');
  await draft.fill('Check the proposed date');
  await page.locator('#toggleSections').click();
  await settings(page);
  await expect(page.locator('#sectionDrawer')).toBeHidden();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Preferences' })).toBeVisible();
  await expect(draft).toBeHidden();
  await page.getByRole('checkbox', { name: 'Pause animation', exact: true }).check();
  await page.goBack();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue('Check the proposed date');
  await expect(button(page, 'Resume animation')).toBeVisible();
});

test('preferences update immediately, single-key opt-out leaves pointer navigation and explicit chords available', async ({ page }) => {
  await settings(page);
  await expect(page.locator('#sections [aria-current=page]')).toContainText('Preferences');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Preferences' })).toBeVisible();
  await expect(page.locator('#workspace')).toBeHidden();
  const box = name => panel(page).getByRole('checkbox', { name, exact: true });
  await box('Hide countdown and timeline').check();
  await page.keyboard.press('Escape');
  await expect(page.locator('#viewport')).toBeHidden();
  await expect(page.locator('#viewTools')).toBeHidden();
  await expect(page.locator('#digits')).toBeHidden();
  await expect(button(page.locator('#time'), /Day plan/)).toBeVisible();
  await settings(page);
  await box('Hide countdown and timeline').uncheck();
  await box('Pause animation').check();
  await page.locator('#sections [data-do=desk]').click();
  await expect(page.locator('#viewport')).toBeVisible();
  await expect(page.locator('#viewTools')).toBeVisible();
  await expect(page.locator('#digits')).toBeVisible();
  await expect(button(page, 'Resume animation')).toBeVisible();
  await settings(page);
  await box('Pause animation').uncheck();
  await box('Pause animation during focus').check();
  await box('Tea after finishing a personal task').uncheck();
  await box('Disable single-key shortcuts').check();
  await panel(page).getByText('Incident & SOC shortcuts').click();
  const incident = panel(page).getByLabel('Start incident');
  const queue = panel(page).getByLabel('Handle SOC item');
  await expect(queue.locator('option[value=KeyX]')).toBeDisabled();
  await incident.selectOption('KeyM');
  await expect(queue.locator('option[value=KeyX]')).toBeEnabled();
  await expect(queue.locator('option[value=KeyM]')).toBeDisabled();
  await queue.selectOption('');
  await expect(page.locator('#railQueue kbd')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.keyboard.press('x');
  await page.keyboard.press('q');
  await expect(page.locator('#dock')).toBeHidden();
  await expect(page.locator('#action')).toHaveText('Explain the cost of a staged rollout.');
  await button(page, 'Start timer').click();
  await expect(button(page, 'Resume animation')).toBeVisible();
  await button(page, /^Pause$/).click();
  await expect(button(page, 'Pause animation')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.locator('#query').fill('Preferences');
  await page.keyboard.press('Enter');
  await expect(box('Tea after finishing a personal task')).not.toBeChecked();
  await box('Disable single-key shortcuts').uncheck();
  await panel(page).getByText('Incident & SOC shortcuts').click();
  await button(panel(page), 'Restore shortcut defaults').click();
  await expect(queue).toHaveValue('KeyQ');
  await expect(incident).toHaveValue('KeyX');
  await button(panel(page), 'Commands').click();
  await page.locator('#query').press('Escape');
  await button(panel(page), 'Choose day').click();
  await expect(button(panel(page), /Start my own day/)).toBeVisible();
});

test('private day validates hours and stays separate from practice; saving and deleting require consent', async ({ page }) => {
  const sheet = panel(page);
  await button(page, 'Sample day').click();
  await button(sheet, /Start my own day/).click();
  await sheet.getByLabel('Project name').fill('Library return');
  await sheet.getByLabel('Tasks · one per line').fill('Find the book');
  await sheet.locator('input[name=end]').fill('09:10');
  await button(sheet, 'Start my day').click();
  await expect(sheet).toContainText('Choose at least 15 minutes');
  await expect(sheet.getByLabel('Until')).toBeFocused();
  await expect(sheet.getByLabel('Until')).toHaveAccessibleDescription(/Choose at least 15 minutes/);
  await sheet.locator('input[name=end]').fill('18:00');
  await button(sheet, 'Start my day').click();
  await expect(page.locator('#action')).toHaveText('Find the book');
  await page.locator('#note').fill('By the window');
  await button(page, /My day · tab only/).click();
  await button(sheet, /Explore the sample/).click();
  await expect(page.locator('#note')).toHaveValue('');
  await button(page, 'Sample day').click();
  await button(sheet, /Reset sample/).click();
  await expect(button(page, 'Undo reset')).toBeVisible();
  await button(page, 'Sample day').click();
  await button(sheet, /Return to my day/).click();
  await expect(button(page, 'Undo reset')).toHaveCount(0);
  await expect(page.locator('#note')).toHaveValue('By the window');
  await settings(page);
  await button(sheet, 'Save on this browser').click();
  await button(sheet, 'Save locally').click();
  await page.reload();
  await expect(page.locator('#note')).toHaveValue('By the window');
  await settings(page);
  await button(sheet, 'Remove saved copy').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#dayName')).toContainText('saved');
  await settings(page);
  await button(sheet, 'Remove saved copy').click();
  await button(sheet, 'Delete browser copy').click();
  await expect(page.locator('#note')).toHaveValue('By the window');
  await page.reload();
  await expect(page.locator('#dayName')).toHaveText('Sample day');
  await expect(page.locator('#note')).toHaveValue('');
});

test.describe('touch transitions', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 } });

  test('pausing away from Desk leaves typing at the caret even with a second tap', async ({ page }) => {
    await button(page, 'Start timer').tap();
    await page.keyboard.press('r');
    const task = panel(page).getByRole('textbox', { name: 'Task', exact: true });
    await task.fill('Draft.');
    await task.press('ArrowLeft');
    const pause = button(page, 'Pause focus');
    const { x, y, width, height } = await pause.boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.touchscreen.tap(x + width / 2 + 3, y + height / 2 - 2);
    await expect(pause).toBeHidden();
    await expect(button(page, 'Discard changes')).toBeHidden();
    await expect(task).toBeFocused();
    await page.keyboard.type('b');
    await expect(task).toHaveValue('Draftb.');
  });

  test('the break controls work during the reveal and a repeated tap cannot skip regroup', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    await page.locator('#restNow').tap();
    const incident = page.locator('#retreat [data-interrupt=incident]');
    const pos = await incident.boundingBox();
    await page.touchscreen.tap(pos.x + pos.width / 2, pos.y + pos.height / 2);
    const end = button(page, /End response/);
    await expect(end).toBeVisible();
    const { x, y, width, height } = await end.boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.touchscreen.tap(x + width / 2 - 3, y + height / 2 + 2);
    await expect(page.getByRole('heading', { name: 'Pick up the thread' })).toBeVisible();
  });

  test('the clock stays below its label and tapping the digits opens settings', async ({ page }) => {
    for (const width of [320, 390, 516, 695]) {
      await page.setViewportSize({ width, height: 712 });
      const label = await page.locator('#phase').boundingBox();
      const digits = await page.locator('#clockArt').boundingBox();
      expect(digits.y).toBeGreaterThan(label.y + label.height);
      const start = await button(page, 'Start timer').boundingBox();
      expect(digits.x + digits.width).toBeLessThan(start.x);
    }
    const { x, y, width, height } = await page.locator('#clockArt').boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(panel(page).getByRole('heading', { name: /Pomodoro/ })).toBeVisible();
  });

  test('a scrolled picker stays open and expanded mode keeps all three duty actions in reach', async ({ page }) => {
    await page.locator('#worldPicker').click();
    const gallery = page.locator('#worldChoice');
    await gallery.getByRole('option', { name: /Middle-earth/ }).tap();
    await expect(page.locator('#worldTitle')).toHaveText('Middle-earth');
    await page.locator('#large').tap();
    const controls = page.locator('#path #dutyKeys');
    for (const width of [320, 390, 500]) {
      await page.setViewportSize({ width, height: 568 });
      await expect(button(controls, /SOC item/)).toBeInViewport({ ratio: 1 });
      await expect(button(controls, /Incident/)).toBeInViewport({ ratio: 1 });
      await expect(button(controls, /SOC cover/)).toBeInViewport({ ratio: 1 });
    }
    await button(controls, /SOC cover/).tap();
    await expect(button(controls, /SOC on/)).toHaveAttribute('aria-pressed', 'true');
    await button(controls, /Incident/).tap();
    await expect(page.getByRole('heading', { name: 'Incident response' })).toBeVisible();
  });

  test('Back immediately after opening the world gallery stays on Desk', async ({ page }) => {
    const picker = page.locator('#worldPicker');
    await picker.tap();
    await page.goBack();
    await expect(picker).toBeFocused();
    await expect(page.locator('#worldChoice')).toBeHidden();
  });

  test('the last Atlas map row cannot activate the previous project’s View tasks', async ({ page }) => {
    await page.keyboard.press('Shift+m');
    const site = button(page.getByRole('region', { name: 'Open projects' }), /^Help requests/);
    await site.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await site.boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(button(page, /^View tasks · Help requests/)).toBeVisible();
    await expect(site).toHaveAttribute('aria-pressed', 'true');
  });
});

test('Back closes one visual layer at a time and restores its own trigger', async ({ page }) => {
  await page.keyboard.press('d');
  await page.locator('#worldPicker').click();
  await expect(page.locator('#worldChoice')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#worldPicker')).toBeFocused();
  await expect(page.locator('#large')).toHaveAccessibleName('Restore workspace');
  await page.goBack();
  await expect(page.locator('#large')).toHaveAccessibleName('Expand world');
  await settings(page);
  await page.locator('#worldSelect').click();
  await expect(page.locator('#worldChoice')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#worldSelect')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.locator('#restNow').click();
  await expect(page.locator('#retreat')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#restNow')).toBeFocused();
});

test('refocusing Inbox preserves triage and a running timer can be paused without losing the filter', async ({ page }) => {
  await button(page, 'Start timer').click();
  const inbox = page.locator('#sections [data-do=inbox]');
  await inbox.click();
  const search = panel(page).getByRole('searchbox');
  await search.fill('317');
  await search.press('Enter');
  const alert = button(panel(page), /OPS-317/);
  await inbox.click();
  await expect(alert).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Control+k');
  await page.locator('#query').fill('Inbox');
  await page.keyboard.press('Enter');
  await expect(alert).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#focusOwner')).toContainText('Rollout brief');
  await button(page, 'Pause focus').click();
  await expect(search).toHaveValue('317');
  await expect(alert).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(alert).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, /^Resume$/)).toBeVisible();
});

test('the command list opens on whole rows without displacing navigation on a shallow laptop', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  const wrap = page.locator('#sections [data-do=close]');
  const original = await wrap.boundingBox();
  await page.keyboard.press('Control+k');
  await expect(page.locator('#query')).toBeFocused();
  expect(await wrap.boundingBox()).toEqual(original);
  for (const [width, height] of [[1366, 640], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    const clipped = await page.locator('#matches').evaluate(list => {
      const edge = list.getBoundingClientRect().bottom;
      return Array.from(list.children).filter(item => {
        const { top, bottom } = item.getBoundingClientRect();
        return top < edge - 1 && bottom > edge + 1;
      }).map(item => item.textContent);
    });
    expect(clipped).toEqual([]);
  }
  await wrap.click();
  await expect(panel(page)).toHaveAttribute('data-view', 'review');
  await expect(page.locator('#commands')).toBeHidden();
});

test('keyboard undo of a starter resumes the expanded draft at the insertion point, not the timer', async ({ page }) => {
  await page.keyboard.press('Space');
  await page.keyboard.press('s');
  await button(page, 'Expand writing space').click();
  const draft = page.locator('#note');
  await draft.fill('Firstdraft');
  for (let i = 0; i < 5; i++) await draft.press('ArrowLeft');
  await draft.press('ControlOrMeta+Enter');
  await page.keyboard.press('Shift+Tab');
  await expect(button(page, /^Undo$/)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(draft).toBeFocused();
  await page.keyboard.press('Space');
  await expect(draft).toHaveValue('First draft');
  await expect(button(page, /^Pause$/)).toBeVisible();
});

test('Q opens the previewed Main task with focus stopped; undo restores the paused task and its shortcuts', async ({ page }) => {
  const title = page.locator('#action');
  const draft = page.locator('#note');
  await draft.fill('First line');
  await draft.press('Escape');
  await page.keyboard.press('Space');
  await page.keyboard.press('q');
  await expect(panel(page)).toContainText('Describe what should change.');
  await page.keyboard.type('q x');
  await expect(page.locator('#holdReason')).toHaveValue('q x');
  await page.keyboard.press('Enter');
  await expect(page.locator('#dock')).toBeHidden();
  await expect(title).toHaveText('Describe what should change.');
  await expect(title).toBeFocused();
  await expect(button(page, 'Start timer')).toBeVisible();
  await expect(draft).toHaveValue('');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(title).toHaveText('Explain the cost of a staged rollout.');
  await expect(title).toBeFocused();
  await expect(button(page, /^Resume$/)).toBeVisible();
  await expect(draft).toHaveValue('First line');
  await page.keyboard.press('s');
  await expect(title).toHaveText('Name one thing that takes longer in stages.');
  await expect(draft).toHaveValue('First line');
});

test('a pointer hold preserves the expanded editor, selection and original task after a manual switch', async ({ page }) => {
  const draft = page.locator('#note');
  await button(page, 'Expand writing space').click();
  await draft.fill('Firstdraft');
  for (let i = 0; i < 5; i++) await draft.press('ArrowLeft');
  await button(page, /Blocked\?/).click();
  await page.locator('#holdReason').fill('Team response');
  await page.locator('#holdMain').uncheck();
  await button(panel(page), 'Put task on hold').click();
  await expect(page.locator('#action')).toHaveText('Describe what should change.');
  await button(page, 'Switch task').click();
  await panel(page).getByRole('searchbox').fill('Ask the team');
  await page.keyboard.press('Enter');
  await expect(page.locator('#action')).toHaveText('Ask the team to approve the rollout.');
  await expect(button(page, 'Resume task')).toHaveCount(0);
  await button(page, 'Switch task').click();
  await panel(page).getByRole('searchbox').fill('Team response');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Collapse writing space')).toBeVisible();
  await expect(draft).toBeFocused();
  await draft.press('Space');
  await expect(draft).toHaveValue('First draft');
});

test('a hold from the expanded world returns to it on cancellation and on Resume', async ({ page }) => {
  const game = page.locator('#game');
  await page.keyboard.press('d');
  await page.keyboard.press('q');
  await expect(page.locator('#holdReason')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(game).toBeFocused();
  await page.keyboard.press('q');
  await page.keyboard.press('Enter');
  await button(page, 'Resume task').click();
  await expect(game).toBeFocused();
  await expect(button(page, 'Restore workspace')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#action')).toHaveText('Explain the cost of a staged rollout.');
});

test('holding two sibling tasks leaves the last one on Desk; editing its reason never starts work', async ({ page }) => {
  const sheet = panel(page);
  await button(page, 'Sample day').click();
  await button(sheet, /Start my own day/).click();
  await sheet.getByLabel('Project name').fill('SOC handoff');
  await sheet.getByLabel('Tasks · one per line').fill('Check alert\nReview evidence');
  await button(sheet, 'Start my day').click();
  await page.locator('#note').fill('Waiting for triage');
  await page.locator('#note').press('Escape');
  await page.keyboard.press('q');
  await page.keyboard.press('Enter');
  await expect(page.locator('#action')).toHaveText('Review evidence');
  await expect(page.locator('#note')).toHaveValue('');
  await button(page, 'Resume task').click();
  await expect(page.locator('#action')).toHaveText('Check alert');
  await expect(page.locator('#note')).toHaveValue('Waiting for triage');
  for (const reason of ['Triage', 'Escalation']) {
    await page.keyboard.press('q');
    await page.locator('#holdReason').fill(reason);
    await page.keyboard.press('Enter');
  }
  await expect(sheet).toBeHidden();
  await expect(page.locator('#action')).toHaveText('Review evidence');
  await expect(page.locator('#purpose')).toContainText('Escalation');
  await page.keyboard.press('q');
  await page.locator('#holdReason').fill('Waiting for evidence');
  await page.keyboard.press('Enter');
  await expect(page.locator('#purpose')).toContainText('Waiting for evidence');
  await page.keyboard.press('e');
  await expect(page.locator('#action')).toBeFocused();
  await expect(page.locator('#note')).toBeEditable();
  await expect(button(page, 'Start timer')).toBeVisible();
});

test('a starter and two ways to clear a blocker return to the original task and notes', async ({ page }) => {
  const sheet = panel(page);
  const task = page.locator('#action');
  const draft = page.locator('#note');
  await draft.fill('Do not lose this line');
  await button(page, /Smaller step/).click();
  await expect(task).not.toHaveText('Explain the cost of a staged rollout.');
  await button(page, /Back to task/).click();
  await expect(draft).toHaveValue('Do not lose this line');
  for (const ask of [true, false]) {
    await button(page, /Blocked\?/).click();
    const branch = button(sheet, ask ? /Ask someone/ : /Check a fact/);
    await sheet.locator('#holdReason').fill('Waiting on the budget');
    await branch.click();
    await page.keyboard.press('Escape');
    await expect(sheet.locator('#holdReason')).toHaveValue('Waiting on the budget');
    await branch.click();
    if (ask) await sheet.getByLabel('Who can answer?').fill('Sam');
    await sheet.locator('[name=question]').fill('Which budget applies?');
    await button(sheet, 'Do this first').click();
    await expect(task).toHaveText(ask ? 'Ask Sam: Which budget applies?' : 'Find out: Which budget applies?');
    await button(page, 'Finish task').click();
    await expect(task).toHaveText('Explain the cost of a staged rollout.');
    await expect(draft).toHaveValue('Do not lose this line');
  }
});
