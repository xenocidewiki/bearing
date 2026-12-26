import { dirname } from 'node:path';
import { Store } from '../../server/database/store.ts';
import { test, expect } from './fixture.mjs';

const paired = page => page.frameLocator('#app-pair iframe');
const flip = page => page.keyboard.press('Alt+Slash');
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
const rollout = 'Explain the cost of a staged rollout.';
const privateDay = async (page, save = false) => {
  const panel = page.locator('#panel');
  await page.locator('.day-link').click();
  await button(panel, /Start my own day/).click();
  await panel.getByLabel('Project name').fill('Handover');
  await panel.getByLabel('Tasks · one per line').fill('Check approvals\nDiscard old sketch\nSend report');
  if (save) await panel.locator('[name=save]').check();
  await button(panel, 'Start my day').click();
  await expect(page.locator('#action')).toHaveText('Check approvals');
};

async function drag(page, card, x, y = 0) {
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  const start = {x:box.x + box.width / 2, y:box.y + box.height / 2};
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + x, start.y + y, {steps: 5});
  await page.mouse.up();
}

async function connectMap(map, app) {
  await map.getByLabel('Roadmap code').fill(app.roadmapCode);
  await button(map, 'Connect').click();
  await expect(map.locator('#lib-work')).toBeVisible();
}

async function connectDesk(desk, app) {
  const panel = desk.locator('#panel');
  await panel.locator('[name=code]').fill(app.libraryCode);
  await button(panel, 'Connect library').click();
}

// Go through the same revisioned API as a second, independent local client.
async function library(app, command) {
  const response = await fetch(`${app.url}/local/library/v1/${command ? 'command' : 'query'}`, {
    method: 'POST', headers: {Origin: app.url, Authorization: `Bearer ${app.libraryCode}`, 'Content-Type':'application/json'},
    body: JSON.stringify(command ? {commandId:crypto.randomUUID(), ...command} : {op:'day.candidates'}),
  });
  expect(response.status).toBe(200);
  const snapshot = await response.json();
  return command ? snapshot.result : snapshot.data;
}

test('flip preserves focus, selection and a running round; the Desk index is read-only and Back returns', async ({page, app}) => {
  const map = paired(page);
  const note = page.locator('#note');
  await button(page, /Start timer/).click();
  await note.fill('Check ?.');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await flip(page);
  await expect(map.locator('#lib-local')).toContainText(rollout);
  await expect(map.locator('body')).not.toContainText('Check ?.');
  await expect(map.locator('#app-mark')).toHaveAccessibleName('Switch to Bearing');
  const search = map.getByLabel('Find Desk work');
  await search.fill('staged');
  await expect(map.locator('[data-local]')).toHaveCount(1);
  await flip(page);
  await expect(note).toBeFocused();
  await page.keyboard.type('costs');
  await expect(note).toHaveValue('Check costs.');
  await expect(button(page.locator('#pomodoro'), /Pause/)).toBeVisible();
  await button(page, 'Switch to Roadmap').click();
  await expect(search).toHaveValue('staged');
  await page.goBack();
  await expect(page.locator('#app-pair')).not.toBeVisible();
  await expect(note).toHaveValue('Check costs.');
  await expect(page).toHaveURL(app.url + '/');
  await page.locator('#taskContext summary').click();
  await button(page.locator('#taskContext'), 'See in Roadmap').click();
  const selected = map.locator('[data-local][aria-current=true]');
  await expect(selected).toContainText(rollout);
  await selected.click();
  await expect(page.locator('#workPreview')).toContainText(rollout);
  await expect(page.locator('#note')).toHaveValue('Check costs.');
  await expect(page.locator('#focusStatus')).toBeVisible();
});

test('a failed first load is retryable; reduced motion and phone layout still allow switching', async ({page}) => {
  await page.setViewportSize({width:390,height:720});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('**/paired-roadmap', route => route.fulfill({status:503,body:'Unavailable'}), {times:1});
  await page.locator('#app-mark').click();
  await expect(page.locator('#app-pair')).toContainText('Roadmap unavailable');
  await button(page, 'Back to Bearing').click();
  await page.locator('#app-mark').click();
  const map = paired(page);
  await expect(map.locator('[data-local]').first()).toBeVisible();
  await expect(map.locator('#app-mark')).toBeInViewport({ratio:1});
  expect(await map.locator('.flip-drum').evaluate(el => el.getAnimations().length)).toBe(0);
  await map.locator('#app-mark').click();
  await expect(page.locator('#action')).toHaveText(rollout);
});

test('a shared reference survives both grants, duplicate titles and a parked unsaved editor', async ({page, app}) => {
  const title = 'Renew pass';
  for (const project of ['Work', 'Home']) await library(app, {op:'tasks.create',input:{task:{title, project}}});
  await page.goto(`${app.url}/roadmap`);
  await connectMap(page, app);
  const desk = paired(page);
  const panel = desk.locator('#panel');
  const group = name => page.locator('.lib-group').filter({hasText:name});
  await button(group('Home'), 'See in Bearing').click();
  await expect(panel.locator('[name=code]')).toHaveValue('');
  await connectDesk(desk, app);
  await expect(panel.locator('[name=title]')).toHaveValue(title);
  await expect(panel.locator('[name=project]')).toHaveValue('Home');
  await panel.locator('[name=title]').fill('Unsaved home edit');
  await button(panel, 'See in Roadmap').click();
  const dialog = page.locator('#lib-dialog');
  await expect(dialog.locator('[name=project]')).toHaveValue('Home');
  await dialog.locator('[name=title]').fill('Unsaved map edit');
  await flip(page);
  await expect(panel.locator('[name=title]')).toHaveValue('Unsaved home edit');
  await flip(page);
  await expect(dialog.locator('[name=title]')).toHaveValue('Unsaved map edit');
  await button(dialog, 'Cancel').click();
  await button(group('Work'), 'See in Bearing').click();
  await expect(desk.locator('#queuedReference')).toBeVisible();
  await expect(panel.locator('[name=title]')).toHaveValue('Unsaved home edit');
  await button(desk, 'Open request').click();
  await button(panel, 'Discard').click();
  await expect(panel.locator('[name=project]')).toHaveValue('Work');
  await panel.locator('[name=title]').fill('Renew work pass');
  await button(panel, 'Save changes').click();
  await expect(panel.locator('[name=title]')).toHaveCount(0);
  await desk.locator('#app-mark').click();
  await expect(group('Work')).toContainText('Renew work pass');
  await expect(group('Home')).toContainText(title);
  expect((await library(app)).tasks.map(t => t.title).sort()).toEqual([title,'Renew work pass']);
  await expect(page).toHaveURL(`${app.url}/roadmap`);
  expect(await page.evaluate(() => [localStorage.length,sessionStorage.length])).toEqual([0,0]);
});

test('on day three both holds and reminders ask for a check; checking is not unblocking', async ({page}) => {
  const at = d => page.clock.setFixedTime(new Date(2026, 11, d, 12));
  await at(21);
  await privateDay(page, true);
  await page.keyboard.press(';');
  const context = page.locator('#taskContext');
  await button(context, 'Follow up').click();
  await context.getByLabel('What to check').fill('Ask for approval');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+u');
  const panel = page.locator('#panel');
  await button(panel, 'New task').click();
  await panel.locator('[name=title]').fill('Order badges');
  await panel.getByText('Project, status & next action').click();
  await panel.locator('[name=waiting]').fill('Badge supplier');
  await button(panel, 'Add task').click();
  await expect(panel).toContainText('Badge supplier');
  await at(23);
  await page.reload();
  await expect(page.locator('#action')).toHaveText('Check approvals');
  await expect(page.locator('#reviewNow')).toBeHidden();
  await at(24);
  await page.reload();
  await expect(page.locator('#reviewNow')).toHaveText('2 follow-ups due · 3 days since last check');
  await page.locator('#reviewNow').click();
  await expect(panel.locator('.rd-row')).toHaveCount(2);
  await expect(panel).toContainText('Ask for approval');
  await expect(panel).toContainText('Waiting since 2026-12-21: Badge supplier');
  await panel.getByRole('tab', {name:'Week'}).click();
  await expect(panel.locator('.review-card')).toContainText('Suggested: Do first');
  await panel.getByRole('tab', {name:'Checks'}).click();
  await button(panel, 'Checked').first().click();
  await button(panel, 'Checked').click();
  await expect(panel).toContainText('No checks due.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#reviewNow')).toBeHidden();
  await at(27);
  await page.reload();
  await expect(page.locator('#reviewNow')).toContainText('2 follow-ups due');
  await page.locator('#reviewNow').click();
  await expect(panel).toContainText('Waiting since 2026-12-21: Badge supplier');
});

test('weekly and monthly passes are independent; swiping archives a task but never completes it', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 30, 12));
  await privateDay(page, true);
  await expect(page.locator('#reviewNow')).toContainText('End of month');
  await page.locator('#reviewNow').click();
  const panel = page.locator('#panel');
  const card = panel.locator('.review-card');
  await expect(panel.getByRole('tab', {name:'Month'})).toHaveAttribute('aria-selected','true');
  await expect(button(panel, 'Archive')).toBeDisabled();
  await card.press('ArrowLeft');
  await expect(card).toContainText('Check approvals');
  await card.press('2');
  await expect(card).toContainText('Discard old sketch');
  await drag(page, card, -25, 50);
  await expect(card).toContainText('Discard old sketch');
  await drag(page, card, -150);
  await expect(panel.locator('.rd-message')).toContainText('Archived: Discard old sketch');
  await button(panel, 'Undo archive').click();
  await expect(card).toContainText('Discard old sketch');
  await card.press('ArrowLeft');
  await expect(card).toContainText('Send report');
  await drag(page, card, 150);
  await expect(panel).toContainText('All open tasks reviewed for this month.');
  await panel.getByRole('tab', {name:'Week'}).click();
  await expect(panel).toContainText('0 of 2 open tasks reviewed');
  await expect(card).toContainText('Last choice: Schedule');
  await page.reload();
  await page.locator('[data-section=triage]').click();
  await panel.getByRole('tab', {name:'Archive'}).click();
  await panel.getByLabel('Search archive').fill('old sketch');
  await button(panel, 'Restore').click();
  await panel.getByRole('tab', {name:'Month'}).click();
  await expect(card).toContainText('Discard old sketch');
  await expect(panel).toContainText('2 of 3 open tasks reviewed');
});

test('Roadmap carries forward only by request, and Undo cannot restore a newer archive', async ({page,app}) => {
  const {taskId} = await library(app, {op:'tasks.create',input:{task:{title:'Annual pass',week:'2020-04-06',due:'2099-08-01',update:{current:'',next:'Check rail fares'}}}});
  await page.goto(`${app.url}/roadmap`);
  await connectMap(page, app);
  await page.locator('[data-act=review]').click();
  await expect(page.locator('.review-card')).toContainText('Earlier intention');
  await button(page,'Move to this week').click();
  await expect(page.locator('#lib-feedback')).toContainText('No time booked');
  const [task] = (await library(app)).tasks;
  expect(task.week).not.toEqual('2020-04-06');
  expect(task.due).toBe('2099-08-01');
  expect(task.today).toBeUndefined();
  expect(task.triage).toBeUndefined();
  await flip(page);
  const desk = paired(page);
  await desk.locator('[data-section=upcoming]').click();
  await button(desk.locator('#panel'),'Connect library').click();
  await connectDesk(desk, app);
  await expect(desk.locator('#panel')).toContainText('From this week · not booked');
  await expect(desk.locator('#panel')).toContainText('Next: Check rail fares');
  await desk.locator('#app-mark').click();
  await button(page, 'Archive').click();
  await expect(button(page, 'Undo archive')).toBeVisible();
  await flip(page);
  await expect(desk.locator('#panel')).not.toContainText('Annual pass');
  for (const kind of ['restore','archive']) {
    const [latest] = (await library(app)).tasks;
    await library(app,{op:'tasks.review',input:{id:taskId,revision:latest.revision,decision:{kind}}});
  }
  await desk.locator('#app-mark').click();
  await expect(button(page, 'Undo archive')).toHaveCount(0);
  await page.getByRole('tab',{name:'Archive'}).click();
  await expect(page.locator('.rd-row')).toContainText('Annual pass');
  await button(page, 'Restore').click();
  await expect(page.locator('.rd-list')).toHaveText('Archive is empty.');
  await page.locator('[data-act=week]').click();
  await expect(page.locator('.lib-task')).toContainText('Annual pass');
});

test('a quiet Roadmap rolls a wait into Checks at local midnight, including on a narrow phone', async ({page,app}) => {
  await library(app, {op:'tasks.create',input:{task:{title:'Confirm trip',waiting:'Dates'}}});
  const [task] = (await library(app)).tasks;
  const evening = new Date(`${task.waitingSince}T23:59:45`);
  evening.setDate(evening.getDate() + 2);
  await page.clock.install({time:evening});
  await page.setViewportSize({width:320, height:680});
  await page.goto(`${app.url}/roadmap`);
  await connectMap(page, app);
  const tab = page.locator('#lib-nav [data-act=review]');
  await expect(tab).toBeInViewport({ratio:1});
  await expect(tab).not.toContainText('due');
  await tab.click();
  await page.clock.fastForward(20000);
  await expect(tab).toContainText('1 due');
  await expect(tab).toBeInViewport({ratio:1});
  await page.getByRole('tab',{name:'Checks'}).click();
  await expect(page.locator('.rd-row')).toContainText('Check due · 3 days without a check');
});

test('only fresh private self-claims prompt during cover, and a withdrawal wins before handling', async ({page,app}) => {
  const store = new Store(dirname(app.socketPath));
  try {
    const {sourceId,key} = store.pair('Private adapter',{pickups:true});
    const claim = (version, event = 'self-claim') => {
      const issuedAt = new Date().toISOString().slice(0,19) + 'Z';
      expect(store.submit(sourceId,key,'pickups',Buffer.from(JSON.stringify({version,event,issuedAt}))).code).toBe('received');
    };
    await privateDay(page);
    await page.locator('#cover').click();
    await page.keyboard.press(',');
    const panel = page.locator('#panel');
    await button(panel,'SOC pickup cues').click();
    await panel.locator('[name=code]').fill(app.webCode);
    claim(1);
    await button(panel,'Enable for this tab').click();
    await expect(button(panel,/SOC pickup cues · connected/)).toBeVisible();
    await page.keyboard.press('Escape');
    const prompt = page.locator('#pickupPrompt');
    await expect(prompt).toBeHidden();
    const wake = async () => {
      await flip(page);
      await expect(paired(page).locator('#lib-local')).toBeVisible();
      const reply = page.waitForResponse(r => r.url().endsWith('/local/pickups'));
      await paired(page).locator('#app-mark').click();
      await reply;
    };
    claim(2);
    await wake();
    await expect(prompt).toBeVisible();
    await expect(page.locator('#response')).toBeHidden();
    claim(3,'withdrawn');
    await button(prompt,'Handle as SOC').click();
    await expect(page.locator('#response')).toBeHidden();
    await expect(page.locator('#notice')).toContainText('Pickup unavailable');
    claim(4);
    await wake();
    await button(prompt,'Dismiss').click();
    await wake();
    await expect(prompt).toBeHidden();
    claim(5);
    await wake();
    const note = page.locator('#note');
    await note.fill('Review .');
    await page.keyboard.press('ArrowLeft');
    await button(prompt,'Handle as SOC').click();
    await expect(page.getByRole('heading',{name:'SOC response'})).toBeVisible();
    await page.keyboard.press('Alt+KeyR');
    await expect(note).toBeFocused();
    await page.keyboard.type('draft');
    await expect(note).toHaveValue('Review draft.');
    await expect(prompt).toBeHidden();
    expect((await library(app)).captures).toEqual([]);
  } finally { store.close(); }
});
