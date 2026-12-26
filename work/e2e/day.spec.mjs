import { test, expect } from './fixture.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' });
const timeMap = (page) => page.getByRole('region', { name: 'Time map' });
const notes = (page) => page.getByRole('textbox', { name: 'Current task notes' });

async function openPlan(page) {
  await page.keyboard.press('g');
  const plan = page.locator('#panel');
  await expect(plan.getByRole('heading', { name: 'Day plan' })).toBeVisible();
  return plan;
}

async function completeReflection(panel) {
  await panel.getByLabel(/What worked today/).fill('Reviewed the two rollout options.');
  await panel.getByLabel(/What got in the way/).fill('Missing sign-off.');
  await panel.getByLabel(/What will you keep/).fill('Contact the reviewer earlier.');
  await button(panel, /^End day/).click();
}

test('work hours validate, expose unplaced work, and undo changes to the schedule', async ({ page }) => {
  const plan = await openPlan(page);
  await expect(plan.getByText(/235 min left in 3 gaps/)).toBeVisible();
  await button(plan, /Work hours · 09:00–17:00/).click();
  await plan.getByLabel('End', { exact: true }).fill('09:10');
  await expect(plan.getByRole('status')).toContainText('Choose at least 15 minutes');
  await expect(button(plan, 'Save hours')).toBeDisabled();
  await plan.getByLabel('End', { exact: true }).fill('11:15');
  const pad = plan.getByLabel('Minutes before and after calendar busy time');
  await pad.fill('136');
  await expect(plan.getByRole('status')).toContainText('Use whole minutes');
  await expect(button(plan, 'Save hours')).toBeDisabled();
  await pad.fill('0');
  await expect(plan.getByRole('status')).toContainText('Help requests: 11:05–11:30 → Unplaced');
  await button(plan, 'Save hours').click();
  await expect(plan.getByRole('status')).toHaveText('Work hours saved.');
  await expect(button(plan, /11:05.*11:15.*Wrap up/)).toBeVisible();
  await expect(button(plan, /Transition/)).toHaveCount(0);
  await expect(plan.getByRole('heading', { name: /Unplaced/ })).toBeVisible();
  await button(plan, /Help requests.*25 min requested/).click();
  await expect(button(plan, 'Save changes')).toBeDisabled();
  await plan.getByLabel('Requested start').fill('10:20');
  await plan.getByLabel('Minutes').fill('5');
  await expect(plan.getByRole('status')).toContainText('10:20–10:25');
  await button(plan, 'Back').click();
  await button(plan, 'Discard changes').click();
  await button(plan, 'Undo plan edit').click();
  await expect(plan.getByRole('status')).toHaveText('Plan edit undone.');
  await expect(button(plan, /11:05.*11:30.*Help requests/)).toBeVisible();
  await expect(button(plan, /16:50.*17:00.*Wrap up/)).toBeVisible();
  await expect(button(plan, /09:55.*10:00.*Transition/)).toBeVisible();
  await expect(plan.getByRole('heading', { name: /Unplaced/ })).toHaveCount(0);
});

test('book a project from a gap, check the actual fit, edit, keep, remove and restore it', async ({ page }) => {
  const plan = await openPlan(page);
  await button(plan, /11:30.*12:30.*Free time/).click();
  await expect(plan.getByText('60 min free from here.')).toBeVisible();
  await button(plan, 'Schedule work').click();
  const start = plan.getByLabel('Requested start');
  const minutes = plan.getByLabel('Minutes');
  const flexible = plan.getByRole('checkbox', { name: 'Allow this block to move earlier' });
  await expect(start).toHaveValue('11:30');
  await plan.getByRole('combobox', { name: 'Project' }).selectOption({ label: 'Infrastructure model' });
  await flexible.uncheck();
  await minutes.fill('0');
  await expect(plan.getByRole('status')).toContainText('whole number of minutes');
  await minutes.fill('25');
  await start.fill('16:45');
  await expect(plan.getByRole('status')).toContainText('Largest opening from 16:45: 5 min');
  await expect(button(plan, 'Schedule work')).toBeDisabled();
  await start.fill('14:00');
  await expect(plan.getByRole('status')).toContainText('Scheduled 14:35–15:00 · Requested 14:00–14:25');
  await button(plan, 'Schedule work').click();
  await expect(plan.getByRole('status')).toHaveText('Booking saved.');
  await button(plan, /14:35.*15:00.*Infrastructure model.*Requested 14:00–14:25/).click();
  await expect(start).toHaveValue('14:00');
  await expect(flexible).not.toBeChecked();
  await start.fill('15:10');
  await minutes.fill('35');
  await flexible.check();
  await button(plan, 'Save changes').click();
  const booking = button(plan, /15:10.*15:45.*Infrastructure model.*35 min/);
  await expect(booking).toBeFocused();
  await booking.click();
  await expect(flexible).toBeChecked();
  await button(plan, 'Remove block').click();
  await button(plan, 'Keep it').click();
  await expect(start).toHaveValue('15:10');
  await button(plan, 'Remove block').click();
  await button(plan, 'Remove block').click();
  await expect(plan.getByRole('status')).toHaveText('Block removed.');
  await expect(booking).toHaveCount(0);
  await button(plan, 'Undo plan edit').click();
  await expect(booking).toBeFocused();
  await button(plan, 'Close').click();
  await expect(page.getByRole('heading', { name: 'Explain the cost of a staged rollout.' })).toBeVisible();
});

test('schedule a named break in a real opening and undo just that booking', async ({ page }) => {
  const plan = await openPlan(page);
  await button(plan, 'Schedule break').click();
  await expect(plan.getByRole('heading', { name: 'Add break' })).toBeVisible();
  await plan.getByLabel('Name').fill('Stretch');
  await plan.getByLabel('Requested start').fill('11:45');
  await plan.getByLabel('Minutes').fill('10');
  await button(plan, 'Schedule break').click();
  await expect(button(plan, /11:45.*11:55.*Stretch.*Break.*10 min/)).toBeVisible();
  await expect(button(plan, /11:55.*12:30.*Free time/)).toBeVisible();
  await button(plan, 'Undo plan edit').click();
  await expect(button(plan, /Stretch/)).toHaveCount(0);
  await expect(button(plan, /11:30.*12:30.*Free time/)).toBeVisible();
});

test('a break cannot hide inside a meeting; split portions edit and remove as one request', async ({ page }) => {
  const plan = await openPlan(page);
  await button(plan, /Walk.*Break/).click();
  const start = plan.getByLabel('Requested start');
  const save = button(plan, 'Save changes');
  await plan.getByLabel('Name').fill('   ');
  await expect(plan.getByRole('status')).toHaveText('Give this block a name.');
  await plan.getByLabel('Name').fill('Garden walk');
  await start.fill('23:55');
  await expect(plan.getByRole('status')).toContainText('Finish by midnight');
  await start.fill('14:00');
  await expect(plan.getByRole('status')).toContainText('No room here');
  await expect(save).toBeDisabled();
  await start.fill('13:50');
  await plan.getByLabel('Minutes').fill('55');
  await expect(plan.getByRole('status')).toContainText('Scheduled 13:50–14:00, 14:30–14:45');
  await save.click();
  await expect(button(plan, /13:50.*14:00.*Garden walk/)).toBeVisible();
  await expect(button(plan, /14:00.*14:30.*Design review/)).toBeVisible();
  await button(plan, /14:30.*14:45.*Garden walk/).click();
  await expect(start).toHaveValue('13:50');
  await expect(plan.getByLabel('Minutes')).toHaveValue('55');
  await button(plan, 'Remove block').click();
  await button(plan, 'Remove block').click();
  await expect(button(plan, /Garden walk/)).toHaveCount(0);
  await expect(button(plan, /14:30.*14:35.*Transition/)).toBeVisible();
  await button(plan, 'Undo plan edit').click();
  await expect(button(plan, /Garden walk/)).toHaveCount(2);
});

test('day plan keyboard navigation inspects buffers, read-only meetings and closing time', async ({ page }) => {
  const plan = await openPlan(page);
  await expect(button(plan, /Rollout brief.*Now/)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(plan.getByRole('heading', { name: '09:55 · Transition' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(plan, /09:55.*Transition/)).toBeFocused();
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  await expect(plan.getByText('Team sync · 10:00–10:20')).toBeVisible();
  await expect(plan.getByText('Read only.')).toBeVisible();
  await button(plan, 'Whole day').click();
  await expect(button(plan, /Team sync/)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(plan.getByText('The last 10 minutes are for wrapping up.')).toBeVisible();
  await button(plan, 'Work hours').click();
  await expect(plan.getByLabel('End', { exact: true })).toHaveValue('17:00');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Home');
  await expect(button(plan, /09:00.*09:15.*Free time/)).toBeFocused();
  await button(plan, 'Schedule work').click();
  await expect(plan.getByLabel('Requested start')).toHaveValue('11:30');
  await page.keyboard.press('Escape');
  await button(plan, 'Upcoming').click();
  await expect(plan.getByRole('heading', { name: 'Upcoming' })).toBeVisible();
});

test('inspect now and next, switch from a future booking, then return to the scheduled draft', async ({ page }) => {
  const map = timeMap(page);
  const panel = page.locator('#panel');
  await notes(page).fill('The rollout requires an extra checkpoint.');
  await button(map, /Now 09:25.*Rollout brief/i).click();
  await expect(panel.getByLabel('Requested start')).toHaveValue('09:15');
  await button(panel, /Return to Rollout brief/).click();
  await button(map, /Next 10:00.*Team sync/i).click();
  await expect(panel.getByText('Sample calendar · 20 min')).toBeVisible();
  await button(panel, 'Close').click();
  await button(map, /Whole day/).click();
  await button(map, /Code review, 10:25 - 10:50/).press('Enter');
  await button(panel, /Switch to Code review/).click();
  await expect(page.getByRole('heading', { name: 'Describe what should change.' })).toBeVisible();
  await button(map, /Now & next/).click();
  await expect(button(map, /Calendar 09:25.*Rollout brief/i)).toBeVisible();
  await button(page, /Scheduled: Rollout brief · Switch/).click();
  await expect(notes(page)).toHaveValue('The rollout requires an extra checkpoint.');
  await expect(button(map, /Now 09:25.*Rollout brief/i)).toBeVisible();
});

test('pan and reset the time map without changing the day or opening an editor', async ({ page }) => {
  const map = timeMap(page);
  const stamp = map.getByText(/^View /);
  await button(map, '30 minutes earlier').click();
  await expect(stamp).toHaveText('View 08:55');
  await button(map, '30 minutes later').click();
  await expect(stamp).toHaveText('View 09:25');
  await page.keyboard.press('l');
  await expect(stamp).toHaveText('View 09:55');
  await page.keyboard.press('h');
  await expect(stamp).toHaveText('View 09:25');
  await button(map, /^Now\s*0/).click();
  await page.keyboard.press('o');
  await button(map, /Lunch, 12:30/).dragTo(button(map, /Team sync, 10:00/));
  await expect(stamp).toHaveText(/View 13:/);
  await expect(page.locator('#panel')).not.toBeVisible();
  await page.keyboard.press('0');
  const current = button(map, /Now 09:25.*Rollout brief/i);
  await current.press('End');
  await expect(stamp).toHaveText('View 17:00');
  await page.keyboard.press('ArrowLeft');
  await expect(stamp).toHaveText('View 16:30');
  await page.keyboard.press('Home');
  await expect(current).toBeVisible();
});

test('finishing tasks keeps bookings; moving the next one is a separate reversible choice', async ({ page }) => {
  const panel = page.locator('#panel');
  const finish = button(page, 'Finish project: Rollout brief');
  const booked = button(panel, /10:25.*10:50.*Code review/);
  await page.keyboard.press('x');
  await page.keyboard.press('x');
  await expect(page.locator('#action')).toHaveText('Describe what should change.');
  await openPlan(page);
  await expect(booked).toBeVisible();
  await expect(button(panel, /09:15.*09:55.*Rollout brief/)).toBeVisible();
  await button(panel, 'Close').click();
  await finish.click();
  await button(panel, 'Finish · keep other bookings').click();
  await openPlan(page);
  await expect(booked).toBeVisible();
  await expect(button(panel, /09:15.*09:55.*Rollout brief/)).toHaveCount(0);
  await button(panel, 'Close').click();
  await button(page, 'Undo finish').click();
  await finish.click();
  await button(panel, /Finish & move Code review from 10:25/).click();
  await expect(button(page, 'Start timer')).toBeVisible();
  await openPlan(page);
  await expect(button(panel, /09:25.*09:50.*Code review/)).toBeVisible();
  await expect(booked).toHaveCount(0);
  await button(panel, 'Close').click();
  await button(page, 'Undo finish').click();
  await openPlan(page);
  await expect(booked).toBeVisible();
  await expect(button(panel, /09:15.*09:55.*Rollout brief/)).toBeVisible();
});

test('a fixed start leaves a named suggestion on the phone instead of a mandatory project or priority screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 750 });
  const plan = await openPlan(page);
  await button(plan, /10:25.*10:50.*Code review/).click();
  await plan.getByLabel('Allow this block to move earlier').uncheck();
  await button(plan, 'Save changes').click();
  await button(plan, 'Close').click();
  await button(page, 'Finish task').click();
  await button(page, 'Finish task').click();
  await expect(page.locator('#action')).toHaveText('What’s next?');
  await expect(page.locator('#purpose')).toContainText('10:25');
  const suggestion = button(page, /Code review.*Describe what should change.*Open draft/);
  await expect(suggestion).toBeInViewport();
  await page.keyboard.press('Space');
  await expect(plan).toBeHidden();
  await button(page, 'Choose another task').click();
  await expect(button(plan, /Describe what should change.*Open/)).toBeFocused();
  await button(plan, 'Close').click();
  await suggestion.click();
  await expect(page.locator('#action')).toHaveText('Describe what should change.');
  await expect(button(page, 'Start timer')).toBeVisible();
  await openPlan(page);
  await expect(button(plan, /10:25.*10:50.*Code review/)).toBeVisible();
});

test('small screens keep the mast reachable and open Day plan at the scheduling controls', async ({ page }) => {
  for (const [width, height] of [[568, 320], [320, 568], [375, 750]]) {
    await page.setViewportSize({ width, height });
    const menu = page.locator('#toggleSections');
    await button(page, 'Expand writing space').click();
    await expect(menu).toBeInViewport({ ratio: 1 });
    await button(page, 'Collapse writing space').click();
    await expect(menu).toBeInViewport({ ratio: 1 });
    await menu.click();
    await button(page.locator('#sectionDrawer'), /Day plan/).click();
    const plan = page.locator('#panel');
    await expect(button(plan, 'Upcoming')).toBeInViewport({ ratio: 1 });
    await expect(button(plan, 'Schedule break')).toBeInViewport({ ratio: 1 });
    const heading = await plan.locator('.sheet-top').boundingBox();
    expect((await plan.locator('#planOpen').boundingBox()).y).toBeGreaterThanOrEqual(heading.y + heading.height);
    await button(plan, 'Close').click();
    const fast = button(timeMap(page), 'Fast-forward sample');
    const box = await fast.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await fast.click();
    await button(timeMap(page), 'Normal speed').click();
    await expect(fast).toBeVisible();
  }
});

test('phone whole-day reader steps through small blocks before opening a selected meeting', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const map = timeMap(page);
  await button(map, /Whole day/).click();
  const earlier = button(map, 'Previous calendar block');
  const later = button(map, 'Next calendar block');
  await earlier.click();
  await expect(earlier).toBeDisabled();
  await expect(button(map, /09:00.*09:15.*Open/)).toBeVisible();
  await later.click();
  await expect(button(map, /09:15.*09:55.*Rollout brief/)).toBeVisible();
  await later.press('ArrowRight');
  await expect(button(map, /09:55.*10:00.*Transition/)).toBeVisible();
  await later.click();
  await button(map, /10:00.*10:20.*Team sync/).click();
  const detail = page.locator('#panel');
  await expect(detail.getByText('Team sync · 10:00–10:20')).toBeVisible();
  await button(detail, 'Close').click();
  await button(map, /Now & next/).click();
  await expect(button(map, /Next 10:00.*Team sync/i)).toBeVisible();
});

test('calendar explains sample limits, rejects an invalid local web code and returns to manual planning', async ({ page }) => {
  const plan = await openPlan(page);
  await button(plan, 'Google Calendar').click();
  await expect(plan.getByText(/sample uses fictional meetings/)).toBeVisible();
  await button(plan, 'Day').click();
  await expect(button(plan, /Team sync/)).toBeVisible();
  await button(plan, 'Google Calendar').click();
  await button(plan, 'Choose day').click();
  await button(plan, /Start my own day/).click();
  await plan.getByLabel('Project name').fill('Prepare schedule');
  await button(plan, 'Start my day').click();
  await openPlan(page);
  await button(plan, 'Google Calendar').click();
  await plan.getByText('Setup & privacy').click();
  await expect(plan.getByText(/Closing this tab stops its checks/)).toBeVisible();
  const code = plan.getByLabel('Web code from npm start');
  await button(plan, 'Connect calendar').click();
  await expect(code).toBeFocused();
  await code.fill('invalid-local-code');
  await button(plan, 'Connect calendar').click();
  await expect(plan.getByRole('status')).toContainText('Web code rejected or expired');
  await expect(code).toHaveValue('');
  await button(plan, 'Day plan').click();
  await expect(button(plan, 'Schedule work')).toBeEnabled();
  await expect(button(plan, /Team sync/)).toHaveCount(0);
  await button(plan, 'Close').click();
  await expect(page.getByRole('heading', { name: 'Prepare schedule' })).toBeVisible();
});

test('wrap up resumes partial answers, validates omissions and carries completed tasks into the brief', async ({ page }) => {
  const panel = page.locator('#panel');
  await notes(page).fill('Staging costs another deploy.');
  await button(page, 'Finish task').click();
  await page.keyboard.press('w');
  await expect(panel.getByText('3 tasks done')).toBeVisible();
  const work = panel.getByRole('rowgroup', { name: 'Rollout brief' });
  const finished = work.getByRole('row', { name: /Task: Explain the cost/ });
  await button(finished, 'Notes').click();
  await expect(work.getByText('Staging costs another deploy.')).toBeVisible();
  await button(work, 'Project notes: Rollout brief').click();
  const project = work.getByRole('row', { name: 'Project notes: Rollout brief' });
  await expect(project.getByLabel('Current state')).toHaveValue('Leaning toward stages');
  await project.getByLabel('Next', { exact: true }).fill('Ask Jo for approval');
  const good = panel.getByLabel(/What worked today/);
  const hard = panel.getByLabel(/What got in the way/);
  const next = panel.getByLabel(/What will you keep/);
  const end = button(panel, /^End day/);
  await end.click();
  await expect(good).toBeFocused();
  await expect(panel.getByText('Answer this question to end the day.')).toBeVisible();
  await good.fill('Wrote the brief.');
  await good.press('Enter');
  await page.keyboard.type('Reviewed the cost.');
  await expect(panel.getByText('1/3 required answers')).toBeVisible();
  await button(panel, /Back to work/).click();
  await page.keyboard.press('w');
  await expect(good).toHaveValue('Wrote the brief.\nReviewed the cost.');
  await button(panel, /Continue reflection/).click();
  await expect(hard).toBeFocused();
  await hard.fill('Late estimates');
  await hard.press('Control+Enter');
  await expect(next).toBeFocused();
  await next.fill('Set an earlier cutoff');
  await next.press('Meta+Enter');
  const current = work.getByRole('row', { name: /Task: Ask the team/ });
  await expect(current.getByLabel('Current state')).toBeFocused();
  await expect(panel.locator('#reflectionCount')).toHaveText('Reflection complete');
  await end.click();
  const brief = page.getByRole('region', { name: 'Day complete.' });
  await expect(brief.getByRole('heading', { name: 'Day complete.' })).toBeFocused();
  await expect(brief.getByText('3 tasks done')).toBeVisible();
  await expect(brief).toContainText('Explain the cost of a staged rollout.');
  await expect(brief).toContainText('Next: Ask Jo for approval');
  await expect(brief).toContainText('Set an earlier cutoff');
  await expect(brief).not.toContainText('Code review');
  await button(brief, /Review brief/).click();
  await expect(panel.getByText('Late estimates')).toBeVisible();
  await expect(end).toHaveCount(0);
  await button(panel, /Back to brief/).click();
  await button(brief, /Reopen day/).click();
  await expect(page.getByRole('heading', { name: 'Ask the team to approve the rollout.' })).toBeFocused();
  await page.keyboard.press('w');
  await expect(next).toHaveValue('Set an earlier cutoff');
  await next.fill('Request approval in the morning');
  await end.click();
  await expect(brief).toContainText('Request approval in the morning');
  await expect(brief).not.toContainText('Set an earlier cutoff');
  await page.keyboard.press('Space');
  await expect(notes(page)).toBeVisible();
});

test('wrap-up keeps long answers readable and edits additional tasks under the same column headers', async ({ page }) => {
  await page.setViewportSize({ width: 750, height: 900 });
  await page.keyboard.press('w');
  const answer = page.getByLabel(/What worked today/);
  const table = page.getByRole('table', { name: 'Today’s work' });
  const row = table.getByRole('row', { name: /^Task: Explain the cost/ });
  const current = row.getByLabel('Current state');
  const next = row.getByLabel('Next action');
  const long = 'Checked both cohorts and recorded the remaining approvals. '.repeat(6).trim();
  await answer.fill(long);
  await button(page, /Review tasks/).click();
  await expect(page.locator('.mast')).toBeInViewport({ ratio: 1 });
  await current.fill(long);
  for (const field of [answer, current, next]) {
    const metrics = await field.evaluate(el => {
      const style = getComputedStyle(el);
      return {
        inset: Math.min(parseFloat(style.paddingLeft), parseFloat(style.paddingRight)),
        overflow: el.scrollHeight - el.clientHeight,
        resize: style.resize,
      };
    });
    expect(metrics.inset).toBeGreaterThanOrEqual(10);
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.resize).toBe('none');
  }
  const cell = row.getByRole('cell').filter({ has: page.getByLabel('Next action') });
  // Target the space below the short editor next to the multi-line update.
  await cell.click({ position: { x: 20, y: (await cell.boundingBox()).height - 10 } });
  await expect(next).toBeFocused();
  await next.fill('Send draft');
  await next.press('Shift+Enter');
  await page.keyboard.type('Check sign-off');
  const all = button(page, /^All open/);
  const extra = table.getByRole('row', { name: /^Task: Ask the team/ });
  await expect(extra).toBeHidden();
  await all.click();
  await expect(table.getByRole('columnheader')).toHaveText(['Task', 'Status', 'Current state', 'Next action', 'Private reminder']);
  await expect(table.getByRole('row', { name: /Task: List two ways/ })).toBeHidden();
  const backlog = table.getByRole('row', { name: /^Task: Check the main change/ });
  await expect(backlog).toBeVisible();
  await extra.getByLabel('Current state').fill('Ready for handoff');
  await extra.getByLabel('Current state').press('Tab');
  await expect(extra.getByLabel('Next action')).toBeFocused();
  await button(page.locator('#panel'), /^Today /).click();
  await expect(backlog).toBeHidden();
  await expect(extra.getByLabel('Current state')).toHaveValue('Ready for handoff');
  await all.press('Enter');
  await expect(extra.getByLabel('Current state')).toHaveValue('Ready for handoff');
  await expect(next).toHaveValue('Send draft\nCheck sign-off');
  await expect(answer).toHaveValue(long);
});

test('Enter writes new lines in tasks and project notes; only modified Enter advances', async ({ page }) => {
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  const notes = button(panel, 'Project notes: Rollout brief');
  const project = panel.getByRole('row', { name: 'Project notes: Rollout brief', exact: true });
  await notes.click();
  for (const name of ['Current state', 'Next']) {
    const field = project.getByRole('textbox', { name, exact: true });
    await expect(field).toBeFocused();
    await field.fill('Staging');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Production');
    await expect(field).toHaveValue('Staging\nProduction');
    await page.keyboard.press(name === 'Next' ? 'Control+Enter' : 'Meta+Enter');
  }
  await expect(project).toBeHidden();
  await expect(notes).toBeFocused();
  const row = panel.getByRole('row', { name: /^Task: Explain the cost/ });
  const title = row.getByRole('textbox', { name: 'Task', exact: true });
  await title.fill('Plan rollout');
  await page.keyboard.press('Enter');
  await page.keyboard.type('with the team');
  await expect(title).toHaveValue('Plan rollout\nwith the team');
  await title.press('Control+Enter');
  const renamed = panel.getByRole('row', { name: /Plan rollout with the team/ });
  for (const name of ['Current state', 'Next action']) {
    const field = renamed.getByLabel(name);
    await expect(field).toBeFocused();
    await field.fill('Cohort A');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Cohort B');
    await expect(field).toHaveValue('Cohort A\nCohort B');
    await page.keyboard.press('Meta+Enter');
  }
  await expect(panel.getByRole('row', { name: /^Task: Explain how/ }).getByLabel('Current state')).toBeFocused();
  await button(panel, /Back to work/).click();
  await page.keyboard.press('w');
  await expect(renamed.getByLabel('Next action')).toHaveValue('Cohort A\nCohort B');
  await notes.click();
  await expect(project.getByLabel('Next', { exact: true })).toHaveValue('Staging\nProduction');
  await completeReflection(panel);
  const brief = page.getByRole('region', { name: 'Day complete.' });
  const lines = await brief.innerText();
  expect(lines).toContain('Plan rollout\nwith the team');
  expect(lines).toContain('Cohort A\nCohort B');
  expect(lines).toContain('Staging\nProduction');
});

test('modified Enter goes straight to unfinished work without appending to other tasks or project notes', async ({ page }) => {
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  await page.keyboard.press('Tab');
  await expect(panel.getByLabel(/What worked today/)).toBeFocused();
  await button(panel, /Review tasks/).click();
  const first = panel.getByRole('row', { name: /^Task: Explain the cost/ });
  const second = panel.getByRole('row', { name: /^Task: Explain how/ });
  await first.getByLabel('Current state').fill('QA slot moved');
  await page.keyboard.press('Control+Enter');
  await expect(first.getByLabel('Next action')).toBeFocused();
  await page.keyboard.type('Get a new slot');
  await page.keyboard.press('Control+Enter');
  const state = second.getByLabel('Current state');
  await expect(state).toBeFocused();
  await page.keyboard.type('Listed risks');
  await state.press('Alt+x');
  await expect(page.locator('#openEdit')).toHaveText('Return to: Wrap up · Infrastructure model · Current state');
  await page.keyboard.press('Alt+r');
  await button(page, /Return to editor/).click();
  await expect(state).toBeFocused();
  await page.keyboard.type(' and controls');
  await expect(state).toHaveValue('Listed risks and controls');
  await expect(panel.getByRole('row', { name: /^Task: List two ways/ }).getByLabel('Current state')).toHaveValue('');
  await button(panel, 'Project notes: Rollout brief').click();
  const notes = panel.getByRole('row', { name: 'Project notes: Rollout brief' });
  await expect(notes.getByLabel('Current state')).toHaveValue('Leaning toward stages');
  await expect(notes.getByLabel('Next', { exact: true })).toHaveValue('A reviewable trade-off');
});

test('one click reaches the next project even when the editor above it collapses', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  const row = panel.getByRole('row', { name: /^Task: Explain the cost/ });
  const notes = button(panel, 'Project notes: Infrastructure model');
  const project = panel.getByRole('row', { name: 'Project notes: Infrastructure model', exact: true });
  const state = project.getByLabel('Current state');
  await row.getByLabel('Current state').fill('Both cohorts are live on staging. Verify approval. '.repeat(5));
  await notes.click();
  await expect(state).toBeFocused();
  await state.press('Escape');
  await button(row, 'Contact').click();
  await row.getByLabel('Person or team').fill('Priya');
  await notes.click();
  await expect(state).toBeFocused();
  await expect(button(row, 'Contact Priya')).toBeVisible();
});

test('every task shows both reminder actions before hover or focus', async ({ page }) => {
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  const rows = panel.getByRole('row', { name: /^Task:/ });
  for (const view of ['Today', 'All open']) {
    if (view === 'All open') await button(panel, /^All open/).click();
    await expect(rows.nth(1)).toBeVisible();
    // Playwright treats transparent controls as visible. Check ancestor opacity
    // before a click or hover can reveal the actions.
    for (const row of await rows.all()) {
      for (const label of ['Contact', 'Follow up']) {
        const visible = await button(row, label).evaluate(el =>
          el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
        expect(visible, `${view}: ${label} on ${await row.getAttribute('aria-label')}`).toBe(true);
      }
    }
  }
});

test('opening or cancelling a blank reminder never adds a task to Today or the brief', async ({ page }) => {
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  const today = button(panel, /^Today/);
  const count = await today.innerText();
  await button(panel, /^All open/).click();
  const row = panel.getByRole('row', { name: 'Task: Make the handoff clear.', exact: true });
  const contact = button(row, 'Contact');
  const follow = button(row, 'Follow up');
  const person = row.getByLabel('Person or team');
  const check = row.getByLabel('What to check');
  // Expanding the last row can place Cancel inside the old Follow up button.
  await follow.evaluate(el => el.scrollIntoView({ block: 'end' }));
  await follow.click();
  await button(row, 'Cancel reminder').click();
  await expect(follow).toBeFocused();
  await expect(check).toBeHidden();
  await contact.click();
  await person.press('Escape');
  await expect(contact).toBeFocused();
  await expect(contact).toHaveAttribute('aria-pressed', 'false');
  await expect(person).toBeHidden();
  await follow.click();
  await check.fill(' '.repeat(160));
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(follow).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(check).toHaveValue('');
  await page.keyboard.press('Escape');
  await contact.click();
  await person.fill('Not ready');
  await person.clear();
  await expect(button(row, 'Remove reminder')).toBeHidden();
  await button(row, 'Cancel reminder').click();
  await follow.click();
  await row.getByLabel('Current state').click();
  await expect(check).toBeHidden();
  await expect(today).toHaveText(count);
  await today.click();
  await expect(row).toBeHidden();
  await completeReflection(panel);
  await expect(page.getByRole('region', { name: 'Day complete.' })).not.toContainText('Private reminder');
});

test('an empty alternate reminder leaves the saved value intact in Desk, Wrap up and the brief', async ({ page }) => {
  await page.keyboard.press(';');
  const desk = page.locator('#taskContext');
  await button(desk, 'Contact').click();
  await desk.getByLabel('Person or team').press('Escape');
  await expect(button(desk, 'Contact')).toBeFocused();
  await expect(button(desk, 'Clear update')).toBeDisabled();
  await button(desk, 'Follow up').click();
  await page.keyboard.type('Shift change');
  await page.keyboard.press('Enter');
  await expect(button(desk, 'Follow up: Shift change')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('w');
  const row = page.getByRole('row', { name: /^Task: Explain the cost/ });
  const saved = button(row, 'Follow up: Shift change');
  await saved.click();
  await button(row, 'Contact').click();
  const input = row.getByLabel('Person or team');
  await input.fill('    ');
  await input.press('Escape');
  await expect(saved).toBeFocused();
  await saved.click();
  await row.getByLabel('What to check').clear();
  await page.keyboard.press('Escape');
  await expect(saved).toBeFocused();
  await completeReflection(page.locator('#panel'));
  await expect(page.getByRole('region', { name: 'Day complete.' })).toContainText('Private reminder · Follow up: Shift change');
});

test('private reminders keep separate contact and check drafts, and Escape closes only the reminder', async ({ page }) => {
  await page.keyboard.press('w');
  const row = page.getByRole('row', { name: /^Task: Explain the cost/ });
  await button(row, 'Contact').click();
  const person = row.getByLabel('Person or team');
  await person.fill('Priya Nair');
  await button(row, 'Follow up').click();
  const check = row.getByLabel('What to check');
  await expect(check).toBeFocused();
  await expect(check).toHaveValue('');
  await expect(row.getByText('Typing replaces Contact')).toBeVisible();
  await expect(check).toHaveAccessibleDescription(/Typing replaces Contact/);
  await check.fill('Check delivery window');
  await button(row, 'Contact').click();
  await expect(person).toHaveValue('Priya Nair');
  await person.press('Escape');
  await expect(button(row, 'Contact Priya Nair')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(person).toBeFocused();
  await button(row, 'Follow up').click();
  await expect(check).toHaveValue('Check delivery window');
  await check.press('Alt+q');
  await page.keyboard.press('Alt+r');
  await expect(check).toBeFocused();
  await check.press('Enter');
  await expect(button(row, 'Follow up: Check delivery window')).toBeFocused();
  await completeReflection(page.locator('#panel'));
  const brief = page.getByRole('region', { name: 'Day complete.' });
  await expect(brief).toContainText('Private reminder · Follow up: Check delivery window');
  await expect(brief).not.toContainText('Priya Nair');
});
test('wrap-up editing survives SOC escalation, preserves the selected range and updates Desk without changing priority', async ({ page }) => {
  const panel = page.locator('#panel');
  await page.keyboard.press(';');
  await page.locator('#taskPriority').selectOption('high');
  await page.keyboard.press('Escape');
  await page.keyboard.press('w');
  await button(panel, 'Review tasks ↓').click();
  const row = panel.getByRole('row', { name: /^Task: Explain the / });
  const title = row.getByRole('textbox', { name: 'Task', exact: true });
  const current = row.getByLabel('Current state');
  const next = row.getByLabel('Next action');
  await expect(current).toBeFocused();
  await expect(page.locator('.mast')).toBeInViewport({ ratio: 1 });
  await title.fill('Explain the rollout risk');
  await title.press('Meta+Enter');
  await expect(current).toBeFocused();
  await current.fill('Two cohorts agreed');
  await current.press('Control+Enter');
  await expect(next).toBeFocused();
  await next.fill('Verify cohort ?.');
  await button(row, 'Contact').click();
  const person = row.getByLabel('Person or team');
  await expect(person).toBeFocused();
  await person.fill('Jo');
  await next.press('End');
  await next.press('ArrowLeft');
  await next.press('Shift+ArrowLeft');
  await page.keyboard.press('Alt+q');
  await button(page, /Escalate to incident/).click();
  await page.keyboard.press('Alt+r');
  await expect(page.locator('#parkedStep')).toHaveText('Explain the rollout risk');
  await expect(page.locator('#parkedFollow')).toHaveText('Contact Jo');
  await button(page, /Return to editor/).click();
  await expect(next).toBeFocused();
  await page.keyboard.type('B');
  await expect(next).toHaveValue('Verify cohort B.');
  await expect(panel.locator('#day-stats')).toContainText('1 Incident response');
  await expect(panel.locator('#day-stats')).toContainText('1 SOC response');
  await page.keyboard.press('Escape');
  await expect(page.locator('#action')).toHaveText('Explain the rollout risk');
  const summary = page.locator('#taskContext summary');
  await expect(summary).toContainText('Two cohorts agreed');
  await expect(summary).toContainText('Verify cohort B.');
  await expect(summary).toContainText('High priority');
  await expect(summary).toContainText('Contact Jo');
  await summary.click();
  await expect(page.locator('#taskCurrent')).toHaveValue('Two cohorts agreed');
  await expect(page.locator('#taskNext')).toHaveValue('Verify cohort B.');
  await button(page.locator('#taskContext'), 'Clear update').click();
  await expect(page.locator('#taskFollowPreview')).toBeEmpty();
  await button(page.locator('#taskContext'), 'Undo clear').click();
  await expect(page.locator('#taskFollow input')).toHaveValue('Jo');
  await page.keyboard.press('Escape');
  await page.keyboard.press('w');
  await completeReflection(panel);
  const brief = page.getByRole('region', { name: 'Day complete.' });
  await expect(brief).toContainText('Verify cohort B.');
  await expect(brief).toContainText('Contact Jo');
  await expect(brief).toContainText('1 SOC response');
  await expect(brief).toContainText('1 Incident response');
});

test('double-clicking a saved reminder at the bottom of All open cannot remove it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 660 });
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  await button(panel, /^All open/).click();
  const row = panel.getByRole('row', { name: 'Task: Make the handoff clear.', exact: true });
  await button(row, 'Follow up').click();
  const check = row.getByLabel('What to check');
  await check.fill('Verify access');
  await check.press('Enter');
  const saved = button(row, 'Follow up: Verify access');
  await saved.evaluate(el => el.scrollIntoView({ block: 'end' }));
  const { x, y, width, height } = await saved.boundingBox();
  await page.mouse.dblclick(x + width / 2, y + height / 2);
  await expect(check).toBeFocused();
  await expect(check).toHaveValue('Verify access');
  await check.press('Escape');
  await button(panel, /Back to work/).click();
  await page.keyboard.press('w');
  // Editing a backlog row also brings its project into Today.
  await expect(saved).toBeVisible();
  await button(panel, /^All open/).click();
  await expect(saved).toBeVisible();
});

test('phone: Review tasks keeps navigation in place and exposes an editor tapped below a pinned project', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  const menu = page.locator('#toggleSections');
  const back = button(panel, /Back to work/);
  const before = await back.boundingBox();
  await button(panel, /Review tasks/).click();
  await expect(menu).toBeInViewport({ ratio: 1 });
  expect(await back.boundingBox()).toEqual(before);
  const reflection = panel.getByLabel(/What will you keep/);
  await reflection.fill('Clear earlier\nRecheck before handoff');
  await button(panel, /^Today /).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(reflection).toBeFocused();
  await expect(reflection).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 414, height: 896 });
  const first = panel.getByRole('row', { name: /^Task: Explain the cost/ });
  const last = panel.getByRole('row', { name: /^Task:/ }).last();
  await last.evaluate(el => el.scrollIntoView({ block: 'end' }));
  const field = first.getByLabel('Current state');
  await field.click();
  await page.keyboard.type('Ready for review');
  await expect(field).toBeFocused();
  await expect.poll(() => field.evaluate(el => {
    const { x, width, top, bottom } = el.getBoundingClientRect();
    return [top + 5, bottom - 5].every(y => document.elementFromPoint(x + width / 2, y) === el);
  })).toBe(true);
  await completeReflection(panel);
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.keyboard.press('w');
  await button(panel, /Review tasks/).click();
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(button(panel, /Back to brief/)).toBeInViewport({ ratio: 1 });
});

test('a second tap with touch drift cannot delete a reminder or activate the row after Done', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 810 });
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  await button(panel, /^All open/).click();
  const row = panel.getByRole('row', { name: 'Task: Make the handoff clear.', exact: true });
  await button(row, 'Follow up').click();
  const check = row.getByLabel('What to check');
  await check.fill('Review report');
  await check.press('Enter');
  const saved = button(row, 'Follow up: Review report');
  await saved.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await saved.boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
  await page.mouse.click(x + width / 2 - 12, y + height / 2);
  await expect(check).toBeFocused();
  await expect(check).toHaveValue('Review report');
  await button(row, 'Done editing reminder').dblclick();
  await expect(saved).toBeFocused();
  await expect(panel.getByLabel('Person or team')).toBeHidden();
  await expect(check).toBeHidden();
});

test.describe('touch reminders', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 810 } });

  test('a short saved name allows an immediate switch; a double tap on Done stays closed', async ({ page }) => {
    await page.keyboard.press('w');
    const panel = page.locator('#panel');
    const first = panel.getByRole('row', { name: /^Task: Explain the cost/ });
    await button(first, 'Contact').tap();
    const person = first.getByLabel('Person or team');
    await person.fill('A');
    await person.press('Enter');
    await button(first, 'Contact A').tap();
    await button(first, 'Follow up').tap();
    await expect(first.getByLabel('What to check')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button(first, 'Contact A')).toBeFocused();

    await button(panel, /^All open/).tap();
    const last = panel.getByRole('row', { name: /^Task: Make the handoff/ });
    await button(last, 'Follow up').tap();
    const check = last.getByLabel('What to check');
    await check.fill('Review report');
    const done = button(last, 'Done editing reminder');
    await done.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await done.boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.touchscreen.tap(x + width / 2 - 4, y + height / 2 + 4);
    await expect(check).toBeHidden();
    await expect(button(last, 'Follow up: Review report')).toBeFocused();
  });

  test('a diagonal second tap on the original label cannot remove or close a saved reminder', async ({ page }) => {
    await page.keyboard.press('w');
    const panel = page.locator('#panel');
    await button(panel, /^All open/).tap();
    const row = panel.getByRole('row', { name: /^Task: Make the handoff/ });
    await button(row, 'Follow up').tap();
    const check = row.getByLabel('What to check');
    for (const value of ['Review report', 'Review the full incident report before changing shift']) {
      await check.fill(value);
      const saved = button(row, `Follow up: ${value}`);
      for (const side of ['left', 'right']) {
        await check.press('Enter');
        await saved.evaluate(el => el.scrollIntoView({ block: 'end' }));
        const { x, y, width, height } = await saved.boundingBox();
        const start = side === 'left' ? x + 64 : x + width - 44;
        await page.touchscreen.tap(start, y + height / 2);
        await page.touchscreen.tap(start + (side === 'left' ? -17 : 17), y + height / 2 + 17);
        await expect(check).toHaveValue(value);
        await expect(check).toBeFocused();
      }
    }
    await check.press('Escape');
    await button(panel, /Back to work/).tap();
    await page.keyboard.press('w');
    await expect(button(row, 'Follow up: Review the full incident report before changing shift')).toBeVisible();
  });
});

test('the last task owns its reminder controls even next to Back to work and End day', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  const row = panel.getByRole('row', { name: /^Task:/ }).last();
  const done = button(row, 'Done editing reminder');
  const end = button(panel, /^End day/);
  const back = button(panel, /Back to work/);
  await button(row, 'Contact').click();
  const input = row.getByLabel('Person or team');
  await expect(input).toBeFocused();
  await page.keyboard.type('Priya');
  const footer = await end.boundingBox();
  for (const target of [button(row, 'Contact'), input, button(row, 'Remove reminder'), done]) {
    const box = await target.boundingBox();
    expect(box.y + box.height).toBeLessThan(footer.y);
  }
  const { x, y, width, height } = await done.boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(button(row, 'Contact Priya')).toBeFocused();
  await button(row, 'Contact Priya').click();
  await button(row, 'Follow up').click();
  await row.getByLabel('What to check').fill('QA slot');
  await done.click();
  await expect(end.boundingBox()).resolves.toEqual(footer);
  await back.click();
  await page.keyboard.press('w');
  await expect(button(row, 'Follow up: QA slot')).toBeVisible();
});

test('phone: Remove stays above End day when the keyboard shortens the reminder editor', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const panel = page.locator('#panel');
  await page.keyboard.press('w');
  await button(panel, /Review tasks/).click();
  await button(panel, /^Next action/).click();
  await button(panel, /^Next project/).click();
  const row = panel.getByRole('row', { name: /^Task: Explain how/ });
  await row.getByLabel('Current state').fill('Risk plan');
  await button(row, 'Contact').click();
  const person = row.getByLabel('Person or team');
  const remove = button(row, 'Remove reminder');
  for (const viewport of [{ width: 360, height: 430 }, { width: 320, height: 480 }]) {
    await expect(button(row, 'Cancel reminder')).toBeVisible();
    await expect(remove).toBeHidden();
    await person.fill('Ryan');
    await page.setViewportSize(viewport);
    await expect(person).toBeFocused();
    // A locator click would scroll a covered target into view and hide the bug.
    await expect.poll(() => remove.evaluate(el => {
      const { left, width, top, bottom } = el.getBoundingClientRect();
      return [top + 2, bottom - 2].every(y => el.contains(document.elementFromPoint(left + width / 2, y)));
    })).toBe(true);
    const { x, y, width, height } = await remove.boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(person).toBeHidden();
    await button(row, 'Contact').click();
    await expect(person).toHaveValue('');
  }
});

test('phone: task updates are inline below reflection and survive a saved-day reload without holding the task', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const panel = page.locator('#panel');
  await button(page, 'Sample day').click();
  await button(panel, /Start my own day/).click();
  await panel.getByLabel('Project name').fill('Shift handoff');
  await panel.getByLabel('Tasks · one per line').fill('Check the handover');
  await panel.getByLabel(/Keep on this browser/).check();
  await button(panel, 'Start my day').click();
  await page.keyboard.press('w');
  const reflection = panel.getByRole('region', { name: 'Reflection' });
  const work = panel.getByRole('region', { name: 'Today’s work' });
  const first = await reflection.boundingBox(), second = await work.boundingBox();
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height - 1);
  const task = work.getByRole('row', { name: /^Task: Check/ });
  const title = task.getByRole('textbox', { name: 'Task', exact: true });
  await title.fill(' ');
  await title.press('Control+Enter');
  await expect(title).toHaveValue('Check the handover');
  await task.getByLabel('Current state').fill('Review finished');
  await task.getByLabel('Next action').fill('Verify at changeover');
  await button(task, 'Follow up').click();
  await task.getByLabel('What to check').fill('Availability');
  await expect(button(task, 'Follow up')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(task, 'Contact')).toHaveAttribute('aria-pressed', 'false');
  await expect(task.getByLabel('Next action')).toHaveValue('Verify at changeover');
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.reload();
  await expect(page.locator('#action')).toHaveText('Check the handover');
  await expect(page.locator('#taskContext')).toContainText('Follow up: Availability');
  await expect(button(page, 'Finish task')).toBeVisible();
  await page.keyboard.press('w');
  await expect(task.getByLabel('Current state')).toHaveValue('Review finished');
  await button(task, 'Follow up: Availability').click();
  await expect(task.getByLabel('What to check')).toHaveValue('Availability');
  await button(task, 'Remove reminder').click();
  await expect(task.getByLabel('What to check')).toBeHidden();
  await completeReflection(panel);
  const brief = page.getByRole('region', { name: 'Day complete.' });
  await expect(brief).toContainText('Verify at changeover');
  await expect(brief).not.toContainText('Availability');
});

test('a contact on a held task appears in the brief without clearing the hold or touching other work', async ({ page }) => {
  const panel = page.locator('#panel');
  await page.keyboard.press('q');
  await page.locator('#holdReason').fill('Change approval needed');
  await page.locator('#holdReason').press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('w');
  const row = panel.getByRole('row', { name: /^Task: Explain the / });
  await expect(row).toContainText('On hold · Change approval needed');
  await button(row, 'Contact').click();
  await row.getByLabel('Person or team').fill('Release team');
  await row.getByLabel('Next action').fill('Request sign-off');
  await completeReflection(panel);
  const brief = page.getByRole('region', { name: 'Day complete.' });
  await expect(brief).toContainText('On hold · Change approval needed');
  await expect(brief).toContainText('Private reminder · Contact Release team');
  await expect(brief).toContainText('Request sign-off');
  await expect(brief).not.toContainText('Code review');
});
test('short SOC pickups add up; a response can be corrected, removed and restored without losing adjacent edits', async ({ page }) => {
  await page.clock.install();
  const panel = page.locator('#panel');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Alt+KeyQ');
    await page.clock.fastForward(20000);
    await page.keyboard.press('Alt+KeyR');
  }
  await page.keyboard.press('Alt+KeyX');
  await page.clock.fastForward(180000);
  await page.keyboard.press('Alt+KeyR');
  await page.keyboard.press('Space');
  await page.keyboard.press('w');
  await panel.locator('#time-heading').click();
  for (const n of [1, 2, 3]) await button(panel, new RegExp(`Confirm time for SOC response #${n}`)).click();
  await expect(panel.locator('#day-stats')).toContainText('3 SOC responses · 1 min');
  const incident = panel.getByRole('spinbutton', { name: /Minutes for Incident response/ });
  await incident.fill('14');
  await incident.press('Enter');
  await expect(panel.locator('#day-stats')).toContainText('1 Incident response · 14 min');
  const other = panel.getByRole('spinbutton', { name: /Minutes for SOC response #2/ });
  await other.fill('5');
  await button(panel, /Remove Incident response/).click();
  await expect(panel.locator('#day-stats')).not.toContainText('Incident');
  await button(panel, /Undo removal of Incident response/).click();
  await expect(panel.locator('#day-stats')).toContainText('1 Incident response · 14 min');
  await expect(other).toHaveValue('5');
  await incident.fill('');
  await incident.press('Enter');
  await expect(panel.locator('#day-stats')).toContainText('1 Incident response');
  await expect(panel.locator('#day-stats')).not.toContainText('14 min');
});

test('logging time twice in quick succession cannot delete an earlier entry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.keyboard.press('w');
  const panel = page.locator('#panel');
  await panel.getByText(/Add untimed work/).click();
  const minutes = panel.getByLabel('Minutes', { exact: true });
  const log = button(panel, 'Log minutes');
  await minutes.fill('15');
  await log.click();
  await panel.getByLabel('Untimed work today').selectOption({ label: 'Code review' });
  await minutes.fill('23');
  const { x, y, width } = await log.boundingBox();
  await page.mouse.dblclick(x + width - 30, y + 10);
  await expect(panel.getByLabel(/Minutes for Rollout brief/)).toHaveValue('15');
  await expect(panel.getByLabel(/Minutes for Code review/)).toHaveValue('23');
  await completeReflection(panel);
  const brief = page.getByRole('region', { name: 'Day complete.' });
  await expect(brief).toContainText('15 min confirmed');
  await expect(brief).toContainText('23 min confirmed');
  await page.keyboard.press('Control+k');
  await page.locator('#query').fill('take a break');
  await expect(page.getByRole('option', { name: /Take a break/ })).toHaveCount(0);
});

test('stop running focus in wrap up, approve an estimate, and correct recorded minutes after closing', async ({ page }) => {
  const panel = page.locator('#panel');
  await button(page, 'Start timer').click();
  await button(page, 'Fast-forward sample').click();
  await expect(button(timeMap(page), /Now 09:2[6-9].*Rollout brief/i)).toBeVisible();
  await button(page, 'Normal speed').click();
  await page.keyboard.press('w');
  await expect(panel.getByText('Still timing Rollout brief')).toBeVisible();
  await expect(button(panel, /^End day/)).toBeDisabled();
  await button(panel, 'Stop focus').click();
  await expect(panel.getByText('Focus stopped')).toBeVisible();
  await panel.getByText(/Check 1 time estimate/).click();
  const estimate = panel.getByRole('spinbutton', { name: /Minutes for Rollout brief/ });
  await estimate.fill('17');
  await expect(panel.getByText('Unsaved')).toBeVisible();
  await expect(panel.getByText('17 min confirmed')).toHaveCount(0);
  await button(panel, /Confirm time for Rollout brief/).click();
  await expect(panel.getByText('17 min confirmed')).toBeVisible();
  await panel.getByLabel('Untimed work today').selectOption({ label: 'Code review' });
  const manual = panel.getByLabel('Minutes', { exact: true });
  await manual.fill('0');
  await button(panel, 'Log minutes').click();
  await expect(manual).toBeFocused();
  await manual.fill('12');
  await manual.press('Enter');
  await expect(panel.getByText('12 min confirmed')).toBeVisible();
  await expect(panel.getByRole('status').filter({ hasText: '12 min added' })).toBeVisible();
  await completeReflection(panel);
  const brief = page.getByRole('region', { name: 'Day complete.' });
  await expect(brief.getByText('17 min confirmed')).toBeVisible();
  await expect(brief.getByText('12 min confirmed')).toBeVisible();
  await expect(brief.getByText('2 tasks done')).toBeVisible();
  await button(brief, /Review brief/).click();
  await panel.getByText(/Time by project/).click();
  await estimate.fill('19');
  await estimate.press('Enter');
  await button(panel, /Delete time for Code review/).click();
  await button(panel, /Back to brief/).click();
  await expect(brief.getByText('19 min confirmed')).toBeVisible();
  await expect(brief).not.toContainText('Code review');
  await expect(brief).not.toContainText('17 min confirmed');
});

test('one reset restores the sample clock, draft and schedule; Undo brings all three back', async ({ page }) => {
  await notes(page).fill('Keep until I actually reset.');
  await page.keyboard.press('Escape');
  const panel = await openPlan(page);
  await button(panel, /Walk.*Break/).click();
  await panel.getByLabel('Name').fill('Coffee outside');
  await button(panel, 'Save changes').click();
  await button(panel, 'Close').click();
  await button(page, 'Sample day').click();
  await button(panel, 'Edit day plan').click();
  await expect(button(panel, /Coffee outside/)).toBeVisible();
  await page.keyboard.press('f');
  await expect(panel.getByText(/^09:2[6-9]$/)).toBeVisible();
  await button(panel, 'Close').click();
  await button(page, 'Sample day').click();
  await button(panel, /Reset sample/).click();
  await expect(page.locator('#action')).toBeFocused();
  await expect(notes(page)).toHaveValue('');
  await expect(button(page, 'Fast-forward sample')).toBeVisible();
  await expect(button(timeMap(page), /Now 09:25.*Rollout brief/i)).toBeVisible();
  await openPlan(page);
  await expect(button(panel, /Walk.*Break/)).toBeVisible();
  await expect(button(panel, /Coffee outside/)).toHaveCount(0);
  await expect(button(panel, 'Undo plan edit')).toHaveCount(0);
  await button(panel, 'Close').click();
  await button(page, 'Undo reset').click();
  await expect(notes(page)).toHaveValue('Keep until I actually reset.');
  await expect(button(timeMap(page), /Now 09:2[6-9].*Rollout brief/i)).toBeVisible();
  await openPlan(page);
  await expect(button(panel, /Coffee outside/)).toBeVisible();
});

test('keyboard undo restores pending capture and a paused round; writing retires the reset receipt', async ({ page }) => {
  const menu = button(page, 'Sample day');
  const reset = button(page.locator('#panel'), /Reset sample/);
  await page.keyboard.press('Space');
  await notes(page).fill('First group');
  await page.keyboard.press('Alt+i');
  await page.locator('#thought').fill('Check adoption');
  await page.keyboard.press('Escape');
  await menu.press('Enter');
  await reset.press('Enter');
  await expect(notes(page)).toHaveValue('');
  await expect(page.locator('#thought')).toHaveValue('');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(notes(page)).toHaveValue('First group');
  await expect(page.locator('#phase')).toHaveText('Paused');
  await page.keyboard.press('Alt+i');
  await expect(page.locator('#thought')).toHaveValue('Check adoption');
  await page.keyboard.press('Escape');
  await menu.press('Enter');
  await reset.press('Space');
  await notes(page).fill('Replacement draft');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Undo reset')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(notes(page)).toHaveValue('Replacement draft');
  await notes(page).press('End');
  await page.keyboard.type('!');
  await notes(page).press('ControlOrMeta+z');
  await expect(notes(page)).toHaveValue('Replacement draft');
});

test('phone: one tap resets, and a repeated reset still recovers the original draft', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 560 });
  await notes(page).fill('Recovered from a tap');
  for (let attempt = 0; attempt < 2; attempt++) {
    await button(page, 'Sample day').click();
    await button(page.locator('#panel'), /Reset sample/).click();
    await expect(button(page, 'Undo reset')).toBeInViewport();
    await expect(notes(page)).toHaveValue('');
  }
  await button(page, 'Undo reset').click();
  await expect(notes(page)).toHaveValue('Recovered from a tap');
});
