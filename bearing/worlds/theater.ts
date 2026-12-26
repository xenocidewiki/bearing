import { appVisible } from '../../common/navigation/app-switch.ts';
import { Display } from './display.ts';
import { colors } from './design.ts';
import { cartridgeWorld, dailyWorld, designs, worldNames, type WorldName } from './catalog.ts';
import { worldPicker } from './world-picker.ts';
import { cutaway } from './cutaway.ts';
import { byId, notify, panel } from '../desk/paper.ts';
import { createCabinet } from './doom/cabinet.ts';
import type { dayScore } from '../planning/priorities.ts';
import { distance, type Passage } from './passage.ts';
import { dayPosition, type Scene, type World } from './world.ts';
import { dateKey, type Project, type Step } from '../desk/workspace.ts';
import type { Controller } from '../controller.ts';
import type { Block } from '../planning/itinerary.ts';

export function theater(
  app: Controller,
  persist: () => void,
  motionChanged: (name: WorldName, still: boolean) => void,
) {
  const game = byId('game'),
    scenery = [byId('projection'), byId('trail'), byId('retreat')],
    art = byId<HTMLCanvasElement>('art'),
    display = new Display(art);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = byId('motion'),
    large = byId('large'),
    status = byId('status'),
    progress = byId('worldProgress');
  const scenes = new Map<WorldName, World>();
  const cabinet = createCabinet(draw, notify);
  const cartridge = byId('cartridge');
  const wad = byId<HTMLInputElement>('wad');
  const scene: Scene = {
    time: 0,
    phase: 'idle',
    step: 0,
    steps: 1,
    done: 0,
    todayDone: 0,
    seed: 0,
    victory: -100,
    busy: 0,
    through: 0,
    parked: false,
    still: false,
  };
  let active: World, selected: WorldName, source: string | undefined;
  const replay = byId<HTMLButtonElement>('replay');
  const seeEnding = byId('seeEnding');
  const duration = () => designs[selected].ending.duration;
  const picker = worldPicker(() => selected, select);
  const description = byId('sceneDescription');
  const cut = cutaway(() => {
    describeWorld();
    resume();
  });
  let won = false,
    mainCount = 0,
    extras = 0,
    started = 0,
    playing = false,
    earned = false;
  let workspace = app.state;
  // Each start/resume creates a new run. A one-off play request must not
  // change the saved preference for the next focus session.
  let playDuring: typeof workspace.log.running = null;
  function ending(play: boolean) {
    playing = play;
    started = play ? scene.time : scene.time - duration();
    if (play) byId('checkpoint').hidden = true;
  }
  replay.onclick = () => {
    cut.stop();
    describeWorld();
    ending(true);
    // Replay hides itself. Keep Space on playback, not the focus timer.
    motion.focus({ preventScroll: true });
    if (!framed) game.scrollIntoView({ block: 'end' });
    resume();
  };
  let frame = 0,
    last = 0,
    visible = true,
    framed = true,
    suspended = false,
    cinema = false;
  let motionOverride = false;
  let finaleAt = 0;
  function describeWorld() {
    const info = designs[selected];
    const closed = scene.phase === 'closed';
    const local = active === cabinet.world && cabinet.hasFile();
    const about = local ? 'DoomGeneric uses the demos in your local IWAD.' : info.description;
    const label = cut.active?.caption ?? (closed ? 'End of day' : won ? 'ASCII ending' : 'Your work in ASCII');
    art.setAttribute('aria-label', `${info.title} / ${label}`);
    description.textContent =
      cut.active?.alt ??
      (closed
        ? 'A closing celebration for today’s work.'
        : won
          ? info.ending.resolution
          : `${about} ${info.clock}`);
    byId('worldInfo').title =
      closed ? '' : won ? info.ending.resolution : active === cabinet.world ? description.textContent : info.clock;
    sizeGrid();
    game.classList.toggle('earned', won && !closed);
    cartridge.hidden = active !== cabinet.world || (won && !cabinet.hasFile());
  }
  function blocked(held: Step, next: Step, paused: boolean) {
    if (app.state.noBlockerScenes || suspended || !appVisible()) return;
    const animate = !frozen() && !reduce.matches && !(paused && app.state.quiet);
    cut.play(designs[selected].blocker, animate, held, next);
  }
  function draw() {
    if (!active || suspended || !visible || !appVisible() || !display.cols || !display.rows) return;
    display.begin();
    const closed = scene.phase === 'closed';
    const info = designs[selected];
    const elapsed = scene.time - started;
    if (cut.active) cut.draw(display);
    else if (closed) info.wrap.draw(display, scene.time - finaleAt);
    else if (won) info.ending.draw(display, elapsed, extras, scene);
    else {
      scene.through = scene.passage ? distance(scene.passage, app.now()) : 0;
      active.draw(display, scene);
    }
    display.flush();
    // Earning a movie, drawing a reduced-motion still and actually seeing
    // the last frame are different. An offscreen undo must not spend the win.
    if (playing && !cut.active && !closed && elapsed >= duration()) {
      playing = false;
      if (!workspace.endingSeen) {
        workspace.endingSeen = true;
        persist();
      }
    }
    updateCaption();
  }
  function updateCaption() {
    const closed = scene.phase === 'closed';
    const elapsed = scene.time - started;
    const caption = cut.active
      ? 'Task on hold'
      : closed
        ? 'End of day'
        : won
          ? playing
            ? designs[selected].ending.caption(elapsed)
            : designs[selected].ending.aftermath
          : active.status();
    const hideReplay = closed || !won || playing || scene.still || !!cut.active;
    if (!hideReplay) {
      const label = workspace.endingSeen ? 'Replay' : 'Watch';
      if (replay.textContent !== label) {
        replay.textContent = label;
        replay.setAttribute('aria-label', `${label} ending`);
      }
    }
    if (replay.hidden !== hideReplay) replay.hidden = hideReplay;
    if (status.textContent !== caption) status.textContent = caption;
  }
  function animate() {
    const tick = performance.now();
    const kind = scene.passage?.kind;
    const holding = kind === 'meeting' || kind === 'break' || kind === 'pad' || kind === 'close';
    // Calendar and timer holds ease the background. Never catch up a hidden tab.
    const rate =
      scene.phase === 'closed' || playing
        ? 1
        : holding || scene.phase === 'paused'
          ? 0.24
          : 1;
    if (last && !cut.active) scene.time += Math.min(0.16, (tick - last) / 1000) * rate;
    last = tick;
    draw();
    frame = window.setTimeout(animate, 83);
  }
  function frozen(phase = scene.phase) {
    return app.state.still || (reduce.matches && !motionOverride) ||
      (!!app.state.quiet && phase === 'focus' && playDuring !== app.state.log.running);
  }
  function shortcutHints() {
    const keys = !app.state.noKeys;
    const playback = scene.still ? 'Resume animation' : 'Pause animation';
    motion.title = playback + (keys ? ' (V)' : '');
    motion.ariaKeyShortcuts = keys ? 'V' : null;
    large.title = cinema ? 'Restore workspace (Esc)' : keys ? 'Expand world (D)' : 'Expand world';
    large.ariaKeyShortcuts = cinema ? (keys ? 'Escape D' : 'Escape') : keys ? 'D' : null;
    seeEnding.title = keys ? 'Expand ending (D)' : 'Expand ending';
    seeEnding.ariaKeyShortcuts = keys ? 'D' : null;
  }
  function resume() {
    clearTimeout(frame);
    last = 0;
    scene.still = frozen();
    if (suspended || document.hidden) picker.close(false);
    if (
      cut.active &&
      (suspended || document.hidden || app.state.noBlockerScenes || (cut.moving && (scene.still || reduce.matches)))
    ) {
      cut.stop();
      describeWorld();
    }
    if (playing && reduce.matches && !motionOverride) ending(false);
    game.classList.toggle('still', scene.still);
    motionChanged(selected, suspended || scene.still || scene.phase === 'closed');
    motion.textContent = scene.still ? '>' : '||';
    motion.setAttribute('aria-label', scene.still ? 'Resume animation' : 'Pause animation');
    shortcutHints();
    // The map often peeks out below the fold on phones. Hold its frame,
    // not the work clock. Scrolling down or expanding the world continues it.
    const waiting = playing && !cut.active && !framed && !cinema;
    seeEnding.hidden = !waiting || scene.still;
    if (suspended || !appVisible()) return;
    // The header can be visible when the canvas beneath it is entirely offscreen.
    if (!visible) {
      if (active) updateCaption();
      return;
    }
    if (scene.still || waiting || (cut.active && !cut.moving)) draw();
    else animate();
  }
  function suspend(on: boolean) {
    suspended = on;
    resume();
  }
  function toggleMotion() {
    app.state.still = !scene.still;
    playDuring = !app.state.still && app.state.quiet ? app.state.log.running : null;
    if (!app.state.still) motionOverride = reduce.matches;
    persist();
    resume();
  }
  function sizeGrid() {
    const { clientWidth: width, clientHeight: height } = art;
    let size;
    if (cut.active) size = height < 185 ? 7 : undefined;
    else if (scene.phase !== 'closed') {
      if (won) size = designs[selected].ending.size?.(width, height);
      else if (active === cabinet.world) size = Math.max(7, Math.min(height / 66, width / 110));
    }
    display.resize(size);
  }
  function arrange() {
    sizeGrid();
    draw();
  }
  new ResizeObserver(arrange).observe(art);
  const threshold = 0.95;
  new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      visible = entry.isIntersecting;
      framed = entry.intersectionRatio >= threshold;
      resume();
    },
    { threshold: [0, threshold] },
  ).observe(art);
  document.fonts.ready.then(arrange);
  document.addEventListener('visibilitychange', resume);
  document.addEventListener('pairchange', resume);
  reduce.onchange = () => {
    motionOverride = false;
    resume();
  };
  const desk = game.closest('main')!;
  let workspaceScroll = 0;
  function expanded() {
    // Hiding the task and timeline collapses the desk's scroll range.
    // Return to the same place whether D was pressed at the task or the art.
    if (!cinema) workspaceScroll = desk.scrollTop;
    cinema = !cinema;
    document.body.classList.toggle('cinema', cinema);
    const duty = byId('dutyKeys');
    if (cinema) byId('path').append(duty);
    else document.querySelector('.mast-tools')!.before(duty);
    byId('watch').hidden = !cinema;
    large.textContent = cinema ? 'Restore' : 'Expand';
    shortcutHints();
    large.setAttribute('aria-label', cinema ? 'Restore workspace' : 'Expand world');
    const target = cinema
      ? game
      : (panel.querySelector<HTMLElement>('[autofocus], .rank-create input') ??
        byId('panelTitle') ??
        byId(app.state.closed ? 'briefTitle' : 'action'));
    target.focus({ preventScroll: true });
    if (!cinema) desk.scrollTop = workspaceScroll;
    if (won) resume();
  }
  function leave() {
    if (cinema) expanded();
  }
  function setCartridge(file?: File) {
    if (file && file.size > 64 * 1024 * 1024) return notify('Choose a classic IWAD under 64 MB.');
    cabinet.load(file);
    cartridge.textContent = file ? 'Eject WAD' : 'Load WAD';
    cartridge.title = file
      ? 'Forget this file and return to Kiln'
      : 'Open your own IWAD, in memory in this tab only';
    if (active !== cabinet.world && cartridgeWorld) select(cartridgeWorld);
    else {
      describeWorld();
      draw();
    }
  }
  function loadWad() {
    if (cabinet.hasFile()) setCartridge();
    else wad.click();
  }
  wad.onchange = () => {
    const file = wad.files?.[0];
    wad.value = '';
    if (file) setCartridge(file);
  };
  function selection() {
    const { world, fixedWorld } = app.state;
    picker.mark();
    const pinned = fixedWorld === world;
    const daily = dailyWorld(dateKey(new Date()));
    byId('restoreDaily').hidden = !fixedWorld && world === daily;
    byId('pinWorld').hidden = pinned;
    byId('worldPolicy').textContent = pinned
      ? 'Pinned for every day.'
      : fixedWorld
        ? `Today only. Back to ${designs[fixedWorld].title} tomorrow.`
        : world === daily
          ? 'A different world each day.'
          : 'Today only. Rotation resumes tomorrow.';
    byId('worldKey').textContent = designs[world].cue;
  }
  function bindPicker(form: HTMLFormElement) {
    const button = byId<HTMLButtonElement>('worldSelect');
    picker.bind(button);
    form.querySelector<HTMLButtonElement>('#pinWorld')!.onclick = () => {
      app.state.fixedWorld = selected;
      persist();
      button.focus();
    };
    byId('restoreDaily').onclick = () => {
      delete app.state.fixedWorld;
      const daily = dailyWorld(dateKey(new Date()));
      if (daily === selected) persist();
      else select(daily);
      button.focus();
    };
    selection();
    button.focus({ preventScroll: true });
  }
  function setTitle() {
    document.title = `Bearing / ${app.sample ? 'Sample day' : 'My day'} / ${designs[selected].title}`;
  }
  function select(name: WorldName) {
    app.state.world = name;
    if (name === selected) return;
    cut.stop();
    if (active === cabinet.world) cabinet.release();
    selected = name;
    if (won) ending(false);
    const info = designs[name];
    const root = document.documentElement;
    root.dataset.world = name;
    root.toggleAttribute('data-monochrome', !!info.monochrome);
    // World colours belong to the recording, calendar art and break, not to form controls.
    for (const surface of scenery)
      for (const color of colors) surface.style.setProperty('--' + color, info.palette[color] ?? '');
    setTitle();
    active = info.create === 'cartridge' ? cabinet.world : (scenes.get(name) ?? info.create());
    scenes.set(name, active);
    describeWorld();
    byId('emblem').textContent = info.icon;
    byId('worldTitle').textContent = info.shortTitle ?? info.title;
    persist();
    resume();
  }
  function update(
    project: Project,
    blocks: Block[],
    t: number,
    leg: Passage,
    phase: Scene['phase'],
    score?: ReturnType<typeof dayScore>,
  ) {
    const switched = workspace !== app.state;
    workspace = app.state;
    if (playDuring && (!workspace.quiet || workspace.still || playDuring !== workspace.log.running))
      playDuring = null;
    const previousWin = won;
    if (score) {
      cut.follow(project.steps[project.current]);
      const seed = score.main ? workspace.day : project.id;
      if (switched || source !== seed) {
        scene.seed = 0;
        for (let i = 0; i < seed.length; i++)
          scene.seed = (Math.imul(31, scene.seed) + seed.charCodeAt(i)) >>> 0;
        source = seed;
        scene.victory = -100;
      }
      const before = scene.done;
      scene.todayDone = score.steps;
      mainCount = score.main;
      scene.steps = mainCount || project.steps.length;
      scene.step = score.main ? Math.min(score.done, score.main - 1) : project.current;
      scene.done = score.done;
      if (!score.main) for (const step of project.steps) if (step.done) scene.done++;
      if (scene.still || scene.done < before) scene.victory = -100;
      won = score.won;
      extras = score.extras;
      // Only the actual last completion plays a cutscene. Restores, changes of
      // scope and world selections open on the earned landscape instead.
      if (!won) playing = false;
      else if (!previousWin || switched) {
        ending(earned && !workspace.endingSeen && !switched && !frozen(phase));
        if (active === cabinet.world) cabinet.release();
      }
      earned = false;
    }
    scene.parked = !!project.steps[project.current].waiting || app.state.savePoint?.project === project.id;
    scene.passage = app.state.hidden ? undefined : leg;
    scene.dayProgress = app.state.hidden ? undefined : dayPosition(app.state.plan, t);
    if (score || scene.phase !== phase) {
      const label =
        phase === 'closed'
          ? ''
          : won
            ? extras
              ? `Main done · ${extras} extra${extras === 1 ? '' : 's'}`
              : 'Main done'
            : `${mainCount ? `Main ${scene.done}/${mainCount} done · ` : ''}${scene.todayDone} project ${scene.todayDone === 1 ? 'task' : 'tasks'} done today`;
      if (progress.textContent !== label) progress.textContent = label;
    }
    scene.busy = 0;
    if (scene.passage)
      for (const block of blocks) {
        if (block.start >= t + 60) break;
        if (block.kind === 'meeting' && block.end > t) {
          scene.busy += (Math.min(block.end, t + 60) - Math.max(block.start, t)) / 60;
        }
      }
    const changed = scene.phase !== phase;
    const changeSurface = (scene.phase === 'closed') !== (phase === 'closed');
    scene.phase = phase;
    if (changeSurface && phase === 'closed') {
      if (playing) ending(false);
      cut.stop();
      leave();
      finaleAt = scene.time;
    }
    if (selected !== app.state.world) select(app.state.world);
    else {
      if (switched) setTitle();
      if (changeSurface || previousWin !== won) describeWorld();
      if (changed || switched || previousWin !== won || scene.still !== frozen()) resume();
      else if (scene.still) draw();
    }
  }
  document.addEventListener('keydown', (event) => {
    if (cinema && event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
      event.preventDefault();
      leave();
    }
  });
  // SOC coverage is a toggle, not navigation. Interruptions handle their own exit.
  byId('path').addEventListener('click', (event) => {
    if ((event.target as Element).closest('#onDeck, .destination')) leave();
  }, true);
  return {
    select,
    selection,
    bindPicker,
    blocked,
    suspend,
    frozen,
    expanded,
    leave,
    toggleMotion,
    shortcutHints,
    loadWad,
    hasWad: cabinet.hasFile,
    get playingEnding() {
      return playing;
    },
    cycle: () => select(worldNames[(worldNames.indexOf(selected) + 1) % worldNames.length]),
    victory: () => {
      earned = true;
      scene.victory = scene.time;
    },
    update,
  };
}
