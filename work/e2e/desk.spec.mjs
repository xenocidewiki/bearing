import { test, expect } from './fixture.mjs';

const button = (root, name) => root.getByRole('button', { name });
const draft = (page) => page.getByRole('textbox', { name: 'Current task notes' });
const timer = (page) => page.getByRole('region', { name: 'Pomodoro timer' });
const rollout = 'Explain the cost of a staged rollout.';

// A second keydown without a keyup is a repeat, even when the first press moved focus.
async function hold(page, key) {
  await page.keyboard.down(key);
  await page.keyboard.down(key);
  await page.keyboard.up(key);
}

test('write across expansion and collapse, finish from the draft and undo', async ({ page }) => {
  const note = draft(page);
  await page.keyboard.press('e');
  await expect(note).toBeFocused();
  await page.keyboard.type('Staged release');
  await page.keyboard.press('Enter');
  await page.keyboard.type('We prefer stages because .');
  await page.keyboard.press('ArrowLeft');
  await button(page, 'Expand writing space').click();
  const collapse = button(page, 'Collapse writing space');
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await expect(note).toBeFocused();
  await page.keyboard.type('we limit risk');
  await collapse.click();
  await expect(button(page, 'Expand writing space')).toHaveAttribute('aria-expanded', 'false');
  await expect(note).toBeFocused();
  await page.keyboard.type(', even though it takes longer');
  const text = 'Staged release\nWe prefer stages because we limit risk, even though it takes longer.';
  await expect(note).toHaveValue(text);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByRole('heading', { name: 'Ask the team to approve the rollout.' })).toBeVisible();
  await expect(note).toHaveValue('');
  await button(page, /^Undo$/).click();
  await expect(page.getByRole('heading', { name: rollout })).toBeVisible();
  await expect(note).toHaveValue(text);
});

test('task updates clear and undo independently of the project handoff', async ({ page }) => {
  const update = page.getByRole('group', { name: 'Task update' });
  const current = update.getByRole('textbox', { name: 'Current state' });
  const next = update.getByRole('textbox', { name: 'Next action' });
  const priority = update.getByRole('combobox', { name: /Priority/ });
  await page.keyboard.press(';');
  await expect(current).toBeFocused();
  await expect(button(update, 'Clear update')).toBeDisabled();
  await page.keyboard.type('x;v?');
  await expect(current).toHaveValue('x;v?');
  await expect(page.locator('#action')).toHaveText(rollout);
  await current.fill('Drafted both options');
  await next.fill('Compare delays');
  await priority.selectOption({ label: 'High' });
  await page.keyboard.press('Escape');
  await expect(update).toBeHidden();
  const summary = page.locator('#taskContext summary');
  for (const cue of ['High priority', 'Drafted both options', 'Compare delays']) {
    await expect(summary.getByText(cue)).toBeVisible();
  }

  const project = page.locator('#projectContext');
  await project.getByText('Project notes').click();
  const state = project.getByRole('textbox', { name: 'Current state' });
  const followUp = project.getByRole('textbox', { name: 'Next' });
  await expect(state).toHaveValue('Leaning toward stages');
  await state.fill('Decision still open');
  await followUp.fill('Ask Jo');
  await page.keyboard.press('Alt+KeyX');
  await expect(page.getByText('Return to: Project notes')).toBeVisible();
  await page.keyboard.press('Alt+KeyR');
  await button(page, /Return to editor/).click();
  await expect(followUp).toBeFocused();
  await page.keyboard.type(' to review');
  await page.keyboard.press('Escape');
  await expect(project.getByText('Next: Ask Jo to review')).toBeVisible();

  await summary.click();
  await button(update, 'Clear update').click();
  await expect(current).toHaveValue('');
  await expect(next).toHaveValue('');
  await expect(priority).toHaveValue('');
  await button(update, 'Undo clear').click();
  await expect(current).toHaveValue('Drafted both options');
  await expect(next).toHaveValue('Compare delays');
  await expect(priority).toHaveValue('high');
  await project.getByText('Project notes').click();
  await expect(state).toHaveValue('Decision still open');
  await expect(followUp).toHaveValue('Ask Jo to review');
});

test('a blank private reminder leaves Undo clear intact; a real edit in Wrap up retires it', async ({ page }) => {
  const desk = page.locator('#taskContext');
  const current = desk.getByLabel('Current state');
  const clear = button(desk, 'Clear update');
  const undo = button(desk, 'Undo clear');
  await page.keyboard.press(';');
  await current.fill('Waiting for the reviewer.\n');
  await button(desk, 'Contact').click();
  await page.keyboard.type('Nina');
  await clear.click();
  await button(desk, 'Contact').click();
  await expect(desk.getByLabel('Person or team')).toHaveValue('');
  await page.keyboard.press('Escape');
  await undo.click();
  await expect(current).toHaveValue('Waiting for the reviewer.\n');
  await expect(button(desk, 'Contact Nina')).toBeVisible();
  await clear.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('w');
  const row = page.getByRole('row', { name: /^Task: Explain the cost/ });
  await button(row, 'Follow up').click();
  await row.getByLabel('What to check').fill('Deployment window');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press(';');
  await expect(undo).toBeHidden();
  await expect(button(desk, 'Follow up: Deployment window')).toBeVisible();
  await expect(current).toHaveValue('');
});

test('task editor rejects blanks and requires a fresh discard after further changes', async ({ page }) => {
  await button(page, /Edit task/).click();
  const editor = page.getByRole('complementary', { name: 'Edit task' });
  const task = editor.getByRole('textbox', { name: 'Task', exact: true });
  await task.fill('   ');
  await button(editor, 'Save task').click();
  await expect(editor.getByRole('alert')).toHaveText('Name the task.');
  await task.fill('Discard this revision');
  await page.keyboard.press('Escape');
  await expect(button(editor, 'Keep editing')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(task).toBeFocused();
  await expect(task).toHaveValue('Discard this revision');
  await expect(button(editor, 'Discard changes')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(button(editor, 'Discard changes')).toBeVisible();
  await task.fill('Keep this revision for now');
  await expect(button(editor, 'Close')).toBeVisible();
  await button(editor, 'Close').click();
  await expect(task).toHaveValue('Keep this revision for now');
  await button(editor, 'Discard changes').click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole('heading', { name: rollout })).toBeVisible();
  await page.keyboard.press('r');
  await expect(task).toHaveValue(rollout);
  await task.fill('Temporary title');
  await button(page.getByRole('navigation'), /Desk/).click();
  await expect(editor.getByText('Unsaved task')).toBeVisible();
  await button(editor, 'Discard').click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole('heading', { name: rollout })).toBeVisible();
});

test('a double click on Finish cannot complete the newly opened Main task', async ({ page }) => {
  await button(timer(page), 'Start timer').click();
  await button(page, 'Finish task').click();
  await button(page, 'Finish task').dblclick();
  await expect(page.locator('#action')).toHaveText('Describe what should change.');
  await expect(button(timer(page), 'Start timer')).toBeVisible();
  await button(page, /^Undo$/).click();
  await expect(page.locator('#action')).toHaveText('Ask the team to approve the rollout.');
});

test('Enter on the parked row returns to the draft; typing x cannot finish it', async ({ page }) => {
  await draft(page).fill('Group ?.');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Alt+KeyX');
  await page.keyboard.press('Alt+KeyR');
  await page.keyboard.press('ArrowDown');
  await expect(button(page, /Rollout brief Parked/)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('x');
  await expect(draft(page)).toHaveValue('Group x.');
  await expect(page.locator('#action')).toHaveText(rollout);
});

test('Back during escalation protects the incident, and returning disarms a pending discard', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.keyboard.press('r');
  const field = page.getByRole('textbox', { name: 'Task', exact: true });
  await field.fill('Unsubmitted work');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Discard changes')).toBeVisible();
  await page.keyboard.press('Alt+KeyQ');
  await button(page, /Escalate to incident/).click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Incident response' })).toBeVisible();
  await page.keyboard.press('Alt+KeyR');
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('Unsubmitted work');
  await expect(button(page, 'Discard changes')).toBeVisible();
});

test('an unsaved edit survives an incident and cannot be abandoned via the work order', async ({ page }) => {
  await page.keyboard.press('r');
  const editor = page.getByRole('complementary', { name: 'Edit task' });
  const task = editor.getByRole('textbox', { name: 'Task', exact: true });
  await task.fill('Estimate staged rollout cost');
  await button(page.getByRole('navigation'), /Desk/).click();
  await button(editor, 'Keep editing').click();
  await expect(task).toBeFocused();
  await editor.getByRole('textbox', { name: 'Why, or where to stop' }).fill('List the delay per wave.');
  await page.keyboard.press('Alt+KeyX');
  await expect(page.getByText(/Return to: Edit task .*Estimate staged rollout cost/)).toBeVisible();
  await button(page, /End response/).click();
  const work = page.getByRole('region', { name: 'Choose and reorder work' });
  await expect(button(work, /^Code review/)).toBeDisabled();
  await expect(button(page, /Continue writing/)).toBeHidden();
  await page.keyboard.press('e');
  await expect(editor.getByRole('textbox', { name: 'Why, or where to stop' })).toBeFocused();
  await expect(task).toHaveValue('Estimate staged rollout cost');
  await button(page.getByRole('navigation'), /Desk/).click();
  await button(editor, 'Save & continue').click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Estimate staged rollout cost' })).toBeVisible();
  await expect(page.getByText('List the delay per wave.', { exact: true })).toBeVisible();
});

test('validate and apply a pace, pause, resume and end a partially elapsed round', async ({ page }) => {
  const clock = timer(page);
  await button(clock, 'Pomodoro settings').click();
  const pace = page.getByRole('complementary', { name: 'Pomodoro' });
  const focus = pace.getByRole('spinbutton', { name: 'Focus (min)' });
  const rest = pace.getByRole('spinbutton', { name: 'Break (min)', exact: true });
  await button(pace, '50 minutes focus, 10 minutes break').click();
  await expect(focus).toHaveValue('50');
  await expect(rest).toHaveValue('10');
  await focus.fill('0');
  await button(pace, 'Apply timers').click();
  await expect(pace.getByText('Use whole minutes and rounds.')).toBeVisible();
  await expect(pace.getByRole('button', { pressed: true })).toHaveCount(0);
  await button(pace, '15 minutes focus, 3 minutes break').click();
  await pace.getByRole('spinbutton', { name: 'Long break (min)' }).fill('12');
  await pace.getByRole('spinbutton', { name: 'Rounds before long break' }).fill('3');
  await expect(pace.getByText('3 × 15 min · 3 min between · 12 min after')).toBeVisible();
  await button(pace, 'Apply timers').click();
  const reading = clock.getByRole('timer');
  await expect(reading).toHaveText('15:00');
  await expect(button(clock, 'Break 3 min')).toBeVisible();
  await button(clock, 'Start timer').click();
  await expect(reading).toHaveText(/^14:/);
  await button(clock, /^Pause$/).click();
  await expect(clock.getByText('Paused')).toBeVisible();
  await expect(reading).toHaveText(/^14:/);
  await button(clock, /^Resume$/).click();
  await expect(clock.getByText('Focusing')).toBeVisible();
  await button(clock, 'End round').click();
  await expect(button(clock, 'Start timer')).toBeVisible();
  await expect(reading).toHaveText('15:00');
});

test('starting a break validates and applies edited lengths, and tabbing cannot operate on Desk', async ({ page }) => {
  await page.keyboard.press('u');
  const pace = page.getByRole('complementary', { name: 'Pomodoro' });
  const rest = pace.getByRole('spinbutton', { name: 'Break (min)', exact: true });
  await pace.getByLabel('Focus (min)').fill('27');
  await rest.fill('0');
  await button(pace, 'Apply & take a break').click();
  await expect(rest).toBeFocused();
  await rest.fill('12');
  await button(pace, 'Apply & take a break').click();
  const dialog = page.getByRole('dialog', { name: 'Take a break' });
  await expect(dialog.getByRole('timer')).toHaveText(/^(12:00|11:5\d)$/);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('x');
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press('Tab');
    await page.keyboard.press('x');
  }
  await button(dialog, 'End break').click();
  await expect(page.locator('#action')).toHaveText(rollout);
  await expect(timer(page).getByRole('timer')).toHaveText('27:00');
  await expect(button(timer(page), 'Break 12 min')).toBeVisible();
});

test('disabling single keys removes the timer shortcut but leaves modified incident shortcuts available', async ({ page }) => {
  await page.keyboard.press(',');
  await page.getByRole('checkbox', { name: 'Disable single-key shortcuts' }).check();
  await page.keyboard.press('Escape');
  const clock = timer(page);
  await expect(button(clock, 'Start timer')).not.toHaveAttribute('aria-keyshortcuts', 'Space');
  await button(clock, 'Start timer').click();
  await expect(button(clock, /^Pause$/)).not.toHaveAttribute('aria-keyshortcuts', 'Space');
  await page.keyboard.press('Alt+KeyX');
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { name: 'Incident response' })).toBeVisible();
  await page.keyboard.press('Alt+KeyR');
  await button(page, /Return to workspace/).click();
  await expect(button(clock, /^Resume$/)).not.toHaveAttribute('aria-keyshortcuts', 'Space');
});

test('manual breaks extend by one minute, leave focus paused and keep art controls separate', async ({ page }) => {
  const clock = timer(page);
  const rest = page.getByRole('dialog', { name: 'Take a break' });
  await page.keyboard.press('Space');
  await expect(button(clock, /^Pause$/)).toBeVisible();
  await button(clock, /Break 5 min/).click();
  await button(rest, /\+1 min/).click();
  await expect(rest.getByRole('timer')).toHaveText(/^(06:00|05:5\d)$/);
  await button(rest, /Pause art/).click();
  await expect(button(rest, /Resume art/)).toBeVisible();
  await page.keyboard.press('v');
  await expect(button(rest, /Pause art/)).toBeVisible();
  await button(rest, /End break/).click();
  await expect(rest).toBeHidden();
  await expect(button(clock, /^Resume$/)).toBeVisible();
  await page.keyboard.press('b');
  await expect(rest).toBeVisible();
  await page.keyboard.press('Shift+Equal');
  await expect(rest.getByRole('timer')).toHaveText(/^(06:00|05:5\d)$/);
  await page.keyboard.press('Escape');
  await expect(rest).toBeHidden();
  await expect(clock.getByText('Paused')).toBeVisible();
  await button(clock, 'End round').click();
  await expect(button(clock, 'Start timer')).toBeVisible();
});

test('accelerated sample rounds trigger short then long breaks without auto-restarting focus', async ({ page }) => {
  await page.keyboard.press('u');
  await page.getByRole('spinbutton', { name: 'Focus (min)' }).fill('1');
  await page.getByRole('spinbutton', { name: 'Rounds before long break' }).fill('2');
  await button(page, 'Apply timers').click();
  await page.keyboard.press('f');
  const clock = timer(page);
  await button(clock, 'Start timer').click();
  await page.keyboard.press('e');
  await expect(draft(page)).toBeFocused();
  const short = page.getByRole('dialog', { name: 'Take a break' });
  await expect(short).toBeVisible();
  await page.keyboard.press('b');
  await page.keyboard.press('Space');
  await expect(short).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(draft(page)).toBeFocused();
  await expect(draft(page)).toHaveValue('');
  await expect(clock.getByText('Ready')).toBeVisible();
  await expect(clock.getByText('2 / 2')).toBeVisible();
  await button(clock, 'Start timer').click();
  await expect(page.getByRole('dialog', { name: 'Take a long break' })).toBeVisible();
  await page.keyboard.press('b');
  await expect(button(clock, 'Start timer')).toBeVisible();
  await expect(clock.getByText('1 / 2')).toBeVisible();
});

test('SOC cover runs alongside focus; holding Space returns to the same insertion point, paused', async ({ page }) => {
  const clock = timer(page);
  await button(page, /SOC cover/).click();
  await expect(button(page, /SOC on/)).toHaveAttribute('aria-pressed', 'true');
  await button(clock, 'Start timer').click();
  const note = draft(page);
  await note.fill('We prefer stages.');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Alt+KeyS');
  await expect(button(page, /SOC cover/)).toHaveAttribute('aria-pressed', 'false');
  await expect(button(clock, /^Pause$/)).toBeVisible();
  await page.keyboard.press('Alt+KeyQ');
  await expect(page.getByRole('heading', { name: 'SOC response' })).toBeFocused();
  await expect(page.getByText('10:00 · Team sync')).toBeVisible();
  await expect(page.getByRole('region', { name: 'SOC response' }).getByText(rollout)).toBeVisible();
  await hold(page, 'Space');
  await expect(note).toBeFocused();
  await expect(note).toHaveValue('We prefer stages.');
  await expect(button(clock, /^Resume$/)).toBeVisible();
  await page.keyboard.type(' for safety');
  await expect(note).toHaveValue('We prefer stages for safety.');
});

test('returning from a SOC item preserves the active end of a forward selection', async ({ page }) => {
  const note = draft(page);
  await note.fill('ABCXYZ');
  for (let i = 0; i < 3; i++) await note.press('ArrowLeft');
  for (let i = 0; i < 3; i++) await note.press('Shift+ArrowRight');
  await page.keyboard.press('Alt+q');
  await page.keyboard.press('Alt+r');
  await expect(note).toBeFocused();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.type('!');
  await expect(note).toHaveValue('ABC!Z');
});

test('regroup protects an unfinished project before returning, replanning or switching to scheduled work', async ({ page }) => {
  await page.keyboard.press('Alt+KeyX');
  await page.keyboard.press('Alt+KeyR');
  const regroup = page.getByRole('region', { name: 'Pick up the thread' });
  await button(regroup, /^Code review/).click();
  await page.keyboard.press('Alt+KeyX');
  await page.keyboard.press('Alt+KeyR');
  await button(regroup, 'New project').click();
  const title = regroup.getByLabel('New project name');
  const main = regroup.getByRole('checkbox', { name: 'Put this task first in Main' });
  await title.fill('Investigate late alerts');
  await main.check();
  for (const destination of [/Return to workspace/, /Day plan/, /Switch to Rollout brief/]) {
    await button(regroup, destination).click();
    await button(regroup, 'Keep editing').click();
    await expect(title).toHaveValue('Investigate late alerts');
    await expect(main).toBeChecked();
  }
  await title.press('Escape');
  await page.keyboard.press('Alt+KeyQ');
  await page.keyboard.press('Alt+KeyR');
  await expect(title).toHaveValue('Investigate late alerts');
  await button(regroup, 'Discard changes').click();
  await button(regroup, /Switch to Rollout brief/).click();
  await expect(page.getByRole('heading', { name: rollout })).toBeVisible();
});

test('a second response preserves an unfinished project and the new unranked task stays in view', async ({ page }) => {
  await page.keyboard.press('b');
  await button(page.getByRole('dialog'), 'Incident').click();
  await button(page, /End response/).click();
  const regroup = page.getByRole('region', { name: 'Pick up the thread' });
  await button(regroup, 'New project').click();
  const title = regroup.getByLabel('New project name');
  await title.fill('Check ABC');
  for (let i = 0; i < 3; i++) await title.press('Shift+ArrowLeft');
  await page.keyboard.press('Alt+q');
  await expect(page.getByRole('heading', { name: 'SOC response' })).toBeVisible();
  await page.keyboard.press('Alt+r');
  await expect(title).toBeFocused();
  await page.keyboard.type('logs');
  await expect(title).toHaveValue('Check logs');
  await button(regroup, 'Incident').click();
  await button(page, /End response/).click();
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Check logs');
  await button(regroup, 'Create project').click();
  const created = button(regroup, /^Check logs.*Open/);
  await expect(created).toBeFocused();
  await expect(created).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#action')).toHaveText('Check logs');
});

test('an incident keeps the selected draft and task cues open through a second interruption', async ({ page }) => {
  await page.keyboard.press(';');
  await page.getByRole('textbox', { name: 'Current state' }).fill('Options agreed');
  await page.getByRole('textbox', { name: 'Next action' }).fill('Check the first group');
  await page.getByRole('combobox', { name: /Priority/ }).selectOption({ label: 'Low' });
  await page.keyboard.press('Escape');
  await button(timer(page), 'Start timer').click();
  const note = draft(page);
  await note.fill('First group: ?.');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Alt+KeyX');
  await expect(page.getByRole('heading', { name: 'Incident response' })).toBeFocused();
  await page.keyboard.press('Alt+KeyQ');
  await expect(page.getByRole('heading', { name: 'Incident response' })).toBeVisible();
  await hold(page, 'Space');
  const regroup = page.getByRole('region', { name: 'Pick up the thread' });
  await expect(regroup.getByRole('heading', { name: 'Pick up the thread' })).toBeFocused();
  for (const cue of ['Options agreed', 'Check the first group', 'Low priority', 'Leaning toward stages', 'Scheduled now']) {
    await expect(regroup.getByText(cue, { exact: true })).toBeVisible();
  }
  await expect(regroup.getByRole('mark')).toHaveText('?');
  await regroup.getByText('Remaining calendar').click();
  await expect(regroup.getByRole('listitem').filter({ hasText: 'Team sync' })).toBeVisible();
  await page.keyboard.press('Alt+KeyQ');
  await expect(page.getByRole('heading', { name: 'SOC response' })).toBeVisible();
  await page.keyboard.press('Alt+KeyR');
  await expect(regroup.getByRole('mark')).toHaveText('?');
  await hold(page, 'e');
  await expect(note).toBeFocused();
  await expect(note).toHaveValue('First group: ?.');
  await page.keyboard.type('QA');
  await expect(note).toHaveValue('First group: QA.');
  await expect(button(timer(page), /^Resume$/)).toBeVisible();
});

test('escalate by pointer, switch projects from regroup and return via the save point', async ({ page }) => {
  const note = draft(page);
  await note.fill('Wait for Jo.');
  await page.keyboard.press('ArrowLeft');
  await button(page.getByRole('navigation'), /SOC item/).click();
  await button(page, 'Escalate to incident').click();
  await expect(page.getByRole('heading', { name: 'Incident response' })).toBeVisible();
  await button(page, /End response/).click();
  const work = page.getByRole('region', { name: 'Choose and reorder work' });
  await button(work, /^Code review/).click();
  await expect(page.getByRole('heading', { name: 'Describe what should change.' })).toBeVisible();
  await expect(note).toHaveValue('');
  await button(timer(page), 'Start timer').click();
  await button(page, /Stop timer & return .*Rollout brief/).click();
  await expect(note).toBeFocused();
  await expect(button(timer(page), 'Start timer')).toBeVisible();
  await page.keyboard.type(' to approve');
  await expect(note).toHaveValue('Wait for Jo to approve.');
});

test('phone navigation parks the draft and offers pointer-only routes back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await draft(page).fill('Plan the second wave');
  const menu = button(page, /Menu/);
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  await menu.click();
  await button(drawer, /SOC item/).click();
  await expect(drawer).toBeHidden();
  await button(page, /Back to parked work/).click();
  await expect(draft(page)).toHaveValue('Plan the second wave');
  await menu.click();
  await button(drawer, /Incident/).click();
  await button(page, /End response/).click();
  await button(page, /Switch or reorder/).click();
  await expect(button(page, /Rollout brief Parked/)).toBeFocused();
  await button(page, /Continue writing/).click();
  await expect(draft(page)).toBeFocused();
  await expect(draft(page)).toHaveValue('Plan the second wave');
});
