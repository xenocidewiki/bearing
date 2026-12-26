import { test, expect } from './fixture.mjs';

async function startClock(page) {
  // Freeze between input events. Run every frame, not just the last timeout.
  await page.clock.install({ time: new Date('2026-06-15T09:25:00Z') });
  await page.clock.pauseAt(new Date('2026-06-15T09:25:01Z'));
  await page.reload();
  await page.keyboard.press('2');
  await expect(page.locator('#worldTitle')).toHaveText('Death Star');
  await page.clock.runFor(180);
}

async function hold(page) {
  await page.keyboard.press('q');
  await page.locator('#holdReason').fill('Budget approval');
  await page.keyboard.press('Enter');
  await expect(page.locator('#dock')).toBeHidden();
  await expect(page.locator('#receipt button', { hasText: 'Resume task' })).toBeVisible();
}

async function frame(canvas) {
  return canvas.evaluate(el => el.toDataURL());
}

// The close-up fills the middle of the window with copper face glyphs.
// The wide bridge shot and the fleet both leave this area cool and dark.
async function expectCloseUp(art) {
  const coverage = await art.evaluate(canvas => {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d').getImageData(width * .36, height * .35, width * .12, height * .16);
    let copper = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 48 && data[i] > 120 && data[i] > 1.5 * data[i + 2]) copper++;
    }
    return copper / (data.length / 4);
  });
  expect(coverage).toBeGreaterThan(.02);
}

// The ship and its position marker use the bright white ink on the trail.
// Measure the painted pixels rather than the position the clock intended.
async function shipCenter(trail) {
  return trail.evaluate(canvas => {
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let sum = 0, count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 48 || pixels[i] < 225 || pixels[i + 1] < 235 || pixels[i + 2] < 235) continue;
      sum += (i / 4) % width;
      count++;
    }
    return sum / count;
  });
}

for (const [device, width, height] of [['desktop', 1440, 900], ['phone', 375, 750]]) {
  test(`${device}: the recording opens on Ackbar, cuts to the fleet and returns without moving input`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await startClock(page);
    const draft = page.locator('#note');
    await draft.fill('Estimate at 10% first');
    await draft.press('Escape');
    await page.keyboard.press('Space');
    await hold(page);
    const screen = page.locator('#projection');
    const subtitle = screen.locator('#blockerLine');
    const art = screen.locator('#art');
    await expect(page.locator('#action')).toHaveText('Describe what should change.');
    await expect(art).toBeInViewport();
    await expect(art).toHaveAccessibleName(/IT'S A TRAP!/);
    await draft.fill('Review the user-facing change');
    await expect(page.locator('#sceneDescription')).toContainText('Admiral Ackbar');
    await expectCloseUp(art);
    await screen.screenshot({ path: info.outputPath('opening.png') });
    await page.clock.runFor(450);
    await expect(subtitle).toBeHidden();
    const listening = await frame(art);
    await screen.screenshot({ path: info.outputPath('look.png') });
    await page.clock.runFor(850);
    await expect(subtitle).toBeVisible();
    const text = await subtitle.innerText();
    expect(text).toMatch(/#{3,}/);
    expect(text.trim().split('\n').length).toBeGreaterThan(2);
    const bounds = await subtitle.boundingBox();
    const projection = await screen.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(projection.x);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(projection.x + projection.width);
    const alert = await frame(art);
    expect(alert === listening, 'the speaking pose differs from the listening pose').toBe(false);
    await screen.screenshot({ path: info.outputPath('alert.png') });
    await page.clock.runFor(710);
    await screen.screenshot({ path: info.outputPath('turn.png') });
    await page.clock.runFor(370);
    await screen.screenshot({ path: info.outputPath('bank.png') });
    await page.clock.runFor(1270);
    const departure = await frame(art);
    expect(departure === alert, 'the squadron follows the Falcon').toBe(false);
    await screen.screenshot({ path: info.outputPath('departure.png') });
    await page.clock.runFor(699);
    await expect(subtitle).toBeVisible();
    await page.clock.runFor(1);
    await expect(subtitle).toBeHidden();
    await expect(art).toHaveAccessibleName(/Your work in ASCII/);
    await expect(page.locator('#status')).toHaveText('Approach');
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue('Review the user-facing change');
    await page.getByRole('button', { name: 'Resume task' }).click();
    await expect(draft).toHaveValue('Estimate at 10% first');
    await expect(draft).toBeEditable();
    await expect(page.locator('#action')).toHaveText('Explain the cost of a staged rollout.');
    await page.clock.runFor(100);
    await expect(page.locator('#status')).toHaveText('In orbit');
  });

  test(`${device}: V holds the exact countdown ship frame between ticks while the clock keeps running`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await startClock(page);
    const trail = page.locator('#trail');
    const left = page.locator('#timeLeft');
    await trail.scrollIntoViewIfNeeded();
    await page.keyboard.press('f');
    await page.clock.runFor(2875);
    const before = await frame(trail);
    const x = await shipCenter(trail);
    const minutes = await left.textContent();
    await page.keyboard.press('v');
    await expect(page.locator('#motion')).toHaveAccessibleName('Resume animation');
    expect(await frame(trail) === before, 'pause did not rewind to the previous minute').toBe(true);
    await page.clock.runFor(2300);
    await expect(left).not.toHaveText(minutes);
    expect(await frame(trail) === before, 'minute changes left the ship in place').toBe(true);
    await page.keyboard.press('v');
    expect(await frame(trail) === before, 'resume started on the same frame').toBe(true);
    await page.clock.runFor(750);
    expect(await shipCenter(trail)).toBeGreaterThan(x);

    await page.keyboard.press('Space');
    await page.clock.runFor(650);
    const remaining = page.locator('#remaining');
    const focus = await remaining.textContent();
    const flying = await frame(trail);
    await page.locator('#motion').click();
    await page.clock.runFor(1800);
    await expect(remaining).not.toHaveText(focus);
    expect(await frame(trail) === flying, 'pausing art during focus held the same frame').toBe(true);
  });

  test(`${device}: the orbiting tender never cuts a blank rectangle through stable sky and ring cells`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await startClock(page);
    await page.keyboard.press('b');
    const sky = page.locator('#refuge');
    await expect(sky).toBeVisible();
    // Sample actual rendered ink, not the sprite or an imitation of the painter.
    // A passing hull must not punch holes in stable ink. Sample before and
    // after each crossing too: the moving solar flare can change rows for 20s.
    const coverage = () => sky.evaluate(canvas => {
      const ctx = canvas.getContext('2d');
      const cw = Math.round(Number(ctx.font.match(/([\d.]+)px/)[1]) * .6);
      const ch = Math.round(cw / .59);
      const { width, height } = canvas;
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const samples = new Uint8Array(width / cw * (height / ch));
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const pixel = 4 * (y * width + x);
        if (!rgba[pixel + 3]) continue;
        const cell = Math.floor(y / ch) * (width / cw) + Math.floor(x / cw);
        if (rgba[pixel + 3] > 40 && rgba[pixel] + rgba[pixel + 1] + rgba[pixel + 2] > 245) samples[cell] = 2;
        else if (!samples[cell]) samples[cell] = 1;
      }
      return Array.from(samples);
    });
    const samples = [];
    for (let second = 1; second <= 27; second++) {
      await page.clock.runFor(1000);
      samples.push(await coverage());
      if (second === 9) {
        const timer = page.locator('#retreat').getByRole('timer');
        const remaining = await timer.textContent();
        const before = await frame(sky);
        await page.keyboard.press('v');
        await page.clock.runFor(2100);
        await expect(timer).not.toHaveText(remaining);
        expect(await frame(sky) === before, 'the tender held position during the break').toBe(true);
        await page.keyboard.press('v');
        expect(await frame(sky) === before, 'resuming did not spend the paused time').toBe(true);
      }
      if ([4, 9, 14, 19].includes(second)) await sky.screenshot({ path: info.outputPath(`orbit-${second}.png`) });
    }
    const steady = samples[0].flatMap((ink, cell) => ink === 2 && samples[1][cell] === 2 && samples.at(-1)[cell] === 2 ? [cell] : []);
    expect(steady.length).toBeGreaterThan(50);
    expect(samples.some((grid, i) => i && grid.some((ink, cell) => ink !== samples[0][cell]))).toBe(true);
    const holes = samples.flatMap((grid, i) => {
      const before = samples[Math.max(0, i - 3)], after = samples[Math.min(samples.length - 1, i + 3)];
      return steady.filter(cell => !grid[cell] && before[cell] && after[cell]).map(cell => ({ second: i + 1, cell }));
    });
    expect(holes).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.locator('#retreat')).toBeHidden();
  });
}

test('a reduced-motion hold is a stable warning; editing a hold does not replay it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startClock(page);
  await hold(page);
  const caption = page.locator('#blockerLine');
  const art = page.locator('#art');
  await expect(caption).toBeVisible();
  await page.clock.runFor(150);
  await expectCloseUp(art);
  const still = await frame(art);
  await page.clock.runFor(4199);
  expect(await frame(art) === still).toBe(true);
  await page.clock.runFor(1);
  await expect(caption).toBeHidden();
  await page.getByRole('button', { name: /^Edit hold:/ }).click();
  await expect(page.locator('#holdReason')).toHaveValue('Budget approval');
  await page.locator('#holdReason').fill('New budget');
  await page.keyboard.press('Enter');
  await expect(page.locator('#action')).toHaveText('Describe what should change.');
  await expect(page.getByRole('button', { name: /^Edit hold:/ })).toHaveAttribute('title', 'New budget');
  await expect(page.locator('#blocker')).toBeHidden();
});

test('resuming on Desk cancels the scene; the preference suppresses the next one', async ({ page }) => {
  await page.keyboard.press('2');
  await hold(page);
  await expect(page.locator('#blocker')).toBeVisible();
  await page.getByRole('button', { name: 'Resume task' }).click();
  await expect(page.locator('#blocker')).toBeHidden();
  await expect(page.locator('#note')).toBeEditable();
  await page.locator('#sections [data-do=settings]').click();
  await page.getByLabel('Show artwork and short scenes on hold').uncheck();
  await page.keyboard.press('Escape');
  await expect(page.locator('#note')).not.toBeFocused();
  await hold(page);
  await expect(page.locator('#blocker')).toBeHidden();
  await expect(page.locator('#art')).toHaveAccessibleName(/Your work in ASCII/);
});

test('a short phone keeps the warning and new task visible without moving Resume when playback ends', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await startClock(page);
  await hold(page);
  const resume = page.getByRole('button', { name: 'Resume task' });
  const screen = page.locator('#projection');
  await expect(screen).toBeInViewport({ ratio: .99 });
  await expect(page.locator('#action')).toBeInViewport();
  await expect(resume).toBeInViewport();
  const before = await resume.boundingBox();
  await page.clock.runFor(4350);
  await expect(page.locator('#blocker')).toBeHidden();
  expect(await resume.boundingBox()).toEqual(before);
  await resume.click();
  await expect(page.locator('#action')).toHaveText('Explain the cost of a staged rollout.');
});

test('the highlands strike breaks the span and the glowing figure drops below the deck', async ({ page }, info) => {
  await startClock(page);
  await page.keyboard.press('1');
  await hold(page);
  const projection = page.locator('#projection');
  const art = page.locator('#art');
  const sample = async (ms, name) => {
    await page.clock.runFor(ms);
    await projection.screenshot({ path: info.outputPath(`${name}.png`) });
    return art.evaluate(canvas => {
      const { width, height } = canvas;
      const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
      let hot = 0, yTotal = 0, stones = 0;
      for (let y = 0; y < height; y++) {
        for (let x = Math.floor(width * .53); x < width * .85; x++) {
          const i = (y * width + x) * 4;
          if (data[i + 3] < 45) continue;
          if (data[i] > 155 && data[i] > 3 * data[i + 2]) {
            hot++;
            yTotal += y;
          }
          if (y > .64 * height && y < .82 * height) stones++;
        }
      }
      return { hot, center: yTotal / hot / height, stones };
    });
  };
  const before = await sample(450, 'approach');
  await sample(450, 'strike');
  await sample(620, 'collapse');
  const falling = await sample(690, 'fall');
  const after = await sample(1100, 'gap');
  expect(before.hot).toBeGreaterThan(100);
  expect(falling.center).toBeGreaterThan(before.center + .23);
  expect(after.hot).toBeLessThan(before.hot * .05);
  expect(after.stones).toBeLessThan(before.stones * .08);
  await expect(page.locator('#blockerLine')).toBeVisible();
  await page.clock.runFor(290);
  await expect(page.locator('#blocker')).toBeHidden();
});

test('a non-space hold keeps its own timing and can interrupt and restore an earned ending', async ({ page }) => {
  await startClock(page);
  await page.keyboard.press('3');
  await page.locator('#mainWork').click();
  await page.getByRole('button', { name: /^Remove from today’s main work: Describe/ }).click();
  await page.locator('#panel .dismiss').click();
  await page.getByRole('button', { name: 'Finish task' }).click();
  await expect(page.locator('#status')).toHaveText('The last door');
  await page.clock.runFor(9500);
  await expect(page.locator('#status')).toHaveText('You found the exit!');
  await page.getByRole('button', { name: 'Replay ending' }).click();
  await expect(page.locator('#status')).toHaveText('The last door');
  await page.keyboard.press('Space');
  await expect(page.locator('#motion')).toHaveAccessibleName('Resume animation');
  await page.keyboard.press('Space');
  await expect(page.locator('#motion')).toHaveAccessibleName('Pause animation');
  await hold(page);
  await page.clock.runFor(3599);
  await expect(page.locator('#blockerLine')).toHaveText('DEAD END');
  await expect(page.locator('#blockerLine')).toBeVisible();
  await page.clock.runFor(1);
  await expect(page.locator('#blocker')).toBeHidden();
  await expect(page.locator('#art')).toHaveAccessibleName(/ASCII ending/);
  await expect(page.locator('#status')).toHaveText('The last door');
});

test('resuming artwork overrides just this focus, not the saved preference', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 10, 0));
  const panel = page.locator('#panel');
  await page.getByRole('button', { name: 'Sample day' }).click();
  await panel.getByRole('button', { name: /Start my own day/ }).click();
  await panel.getByLabel('Project name').fill('Check the handover');
  await panel.getByLabel(/Keep on this browser/).check();
  await panel.getByRole('button', { name: 'Start my day' }).click();
  await page.keyboard.press(',');
  const quiet = panel.getByLabel('Pause animation during focus');
  await quiet.check();
  await page.keyboard.press('Escape');
  const start = page.getByRole('button', { name: 'Start timer' });
  await start.click();
  const motion = page.locator('#motion');
  await expect(motion).toHaveAccessibleName('Resume animation');
  await motion.click();
  await page.keyboard.press('t');
  await expect(motion).toHaveAccessibleName('Pause animation');
  await page.getByRole('button', { name: 'End round' }).click();
  await start.click();
  await expect(motion).toHaveAccessibleName('Resume animation');
  await page.keyboard.press('v');
  await expect(motion).toHaveAccessibleName('Pause animation');
  await page.getByRole('button', { name: 'End round' }).click();
  await page.reload();
  await expect(page.locator('#action')).toHaveText('Check the handover');
  await page.keyboard.press(',');
  await expect(quiet).toBeChecked();
  await expect(panel.getByLabel('Pause animation', { exact: true })).not.toBeChecked();
});

test('Escape dismisses only the current visual layer with single-key shortcuts disabled', async ({ page }) => {
  await page.keyboard.press(',');
  await page.getByLabel('Disable single-key shortcuts').check();
  await page.locator('#worldSelect').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#worldSelect')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#motion')).toHaveAttribute('title', 'Pause animation');
  await expect(page.locator('#motion')).not.toHaveAttribute('aria-keyshortcuts', 'V');
  await page.locator('#large').click();
  await page.locator('#worldPicker').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#worldPicker')).toBeFocused();
  await expect(page.locator('#large')).toHaveAccessibleName('Restore workspace');
  await page.keyboard.press('Escape');
  await page.locator('#restNow').click();
  await page.keyboard.press('v');
  await expect(page.locator('#restMotion')).toContainText('Pause art');
  await expect(page.locator('#restMotion')).not.toHaveAttribute('title', /\(V\)/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#restNow')).toBeFocused();
});

test('gallery and preferences share selection, keyboard browsing, pinning and cancellation', async ({ page }) => {
  const picker = page.locator('#worldPicker');
  const title = page.locator('#worldTitle');
  const gallery = page.locator('#worldChoice');
  await page.keyboard.press('1');
  await picker.click();
  await page.keyboard.press('End');
  await expect(gallery.getByRole('option', { name: /Portal Lab/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  await expect(title).toHaveText('Middle-earth');
  await picker.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(title).toHaveText('Labyrinth');
  await picker.click();
  await page.keyboard.type('death');
  await page.keyboard.press('Enter');
  await expect(title).toHaveText('Death Star');
  await page.keyboard.press(',');
  await page.locator('#worldSelect').click();
  await gallery.getByRole('option', { name: /Portal Lab/ }).click();
  await page.locator('#pinWorld').click();
  await expect(page.locator('#worldSelect')).toBeFocused();
  await expect(page.locator('#worldPolicy')).toHaveText('Pinned for every day.');
  await page.keyboard.press('t');
  await expect(page.locator('#worldPolicy')).toHaveText(/Back to Portal Lab tomorrow/);
  await page.locator('#restoreDaily').click();
  await expect(page.locator('#worldSelect')).toBeFocused();
  await expect(page.locator('#worldPolicy')).toHaveText('A different world each day.');
  await page.keyboard.press('Escape');
  await page.locator('#large').click();
  await expect(page.locator('#workspace')).toBeHidden();
  await page.locator('#motion').click();
  await expect(page.locator('#motion')).toHaveAccessibleName('Resume animation');
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.locator('#action')).toBeFocused();
});

test('a bad local cartridge can be ejected back to the built-in recording', async ({ page }) => {
  await page.keyboard.press('4');
  const status = page.locator('#status');
  await expect(status).toHaveText('Kiln · custom map');
  const opener = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Load WAD' }).click();
  await (await opener).setFiles({ name: 'invalid.wad', mimeType: 'application/octet-stream', buffer: Buffer.from('Not a WAD') });
  await expect(status).toContainText(/IWAD|WAD file/);
  await page.getByRole('button', { name: 'Eject WAD' }).click();
  await expect(status).toHaveText('Kiln · custom map');
  await expect(page.locator('#action')).toHaveText('Explain the cost of a staged rollout.');
});
