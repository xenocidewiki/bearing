import type { Controller } from '../controller.ts';
import { byId, closePanel, field, icon, sheet, submit } from '../desk/paper.ts';
import { progress, setRhythm } from './pomodoro.ts';
import { clock } from '../desk/workspace.ts';

const digits: Record<string, string[]> = {
  '0': [' ### ', '## ##', '## ##', '## ##', ' ### '],
  '1': ['  ## ', ' ### ', '  ## ', '  ## ', ' ####'],
  '2': ['#### ', '   ##', ' ### ', '##   ', '#####'],
  '3': ['#### ', '   ##', ' ### ', '   ##', '#### '],
  '4': ['## ##', '## ##', '#####', '   ##', '   ##'],
  '5': ['#####', '##   ', '#### ', '   ##', '#### '],
  '6': [' ### ', '##   ', '#### ', '## ##', ' ### '],
  '7': ['#####', '   ##', '  ## ', ' ##  ', ' ##  '],
  '8': [' ### ', '## ##', ' ### ', '## ##', ' ### '],
  '9': [' ### ', '## ##', ' ####', '   ##', ' ### '],
  ':': ['  ', '##', '  ', '##', '  '],
};
function clockArt(text: string) {
  const rows = ['', '', '', '', ''];
  for (const digit of text) for (let i = 0; i < rows.length; i++) rows[i] += digits[digit][i] + ' ';
  return rows.join('\n');
}
export function clockface(app: Controller, takeBreak: () => void) {
  const bar = byId('timerButtons');
  // Holding Enter through a control change must not restart a stopped round.
  bar.onkeydown = (event) => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
  };
  function pace() {
    const { timer, pace } = app.state;
    const number = (label: string, name: string, value: number, max: number) =>
      field(label, name, String(value), `type="number" min="1" max="${max}" inputmode="numeric" required`);
    const form = sheet(
      'Pomodoro',
      (choose) => `
      <div class="cadence" aria-label="Focus and break cycle">
        <div id="cycleLine" aria-hidden="true"></div>
        <div id="cycleLabel"></div>
      </div>
      <div class="sheet-links presets">${[
        [15, 3],
        [25, 5],
        [50, 10],
      ]
        .map(([focus, rest]) =>
          choose(
            `${focus} + ${rest}`,
            () => {
              form.querySelector<HTMLInputElement>('[name=minutes]')!.value = String(focus);
              form.querySelector<HTMLInputElement>('[name=short]')!.value = String(rest);
              preview();
            },
            'soft',
            `${focus} minutes focus, ${rest} minutes break`,
          ),
        )
        .join('')}</div>
      <div class="inline">${number('Focus (min)', 'minutes', pace, 180)}${number('Break (min)', 'short', timer.short, 90)}</div>
      <div class="inline">${number('Long break (min)', 'long', timer.long, 120)}${number('Rounds before long break', 'every', timer.every, 12)}</div>
      <p class="subnote">Full-screen breaks. Meetings pause focus. Only you restart it.</p>
      <div class="form-actions">${submit('Apply timers')}${
        timer.rest || app.state.closed
          ? ''
          : choose('Apply & take a break', () => {
              if (!form.reportValidity()) return;
              form.requestSubmit();
              takeBreak();
            })
      }</div>
      ${app.state.log.running || timer.left != null || timer.rest ? '<p class="subnote">Changes apply to this round, including elapsed time.</p>' : ''}`,
      (data) => {
        setRhythm(app.state, app.now(), Number(data.get('minutes')), {
          short: Number(data.get('short')),
          long: Number(data.get('long')),
          every: Number(data.get('every')),
        });
        closePanel();
        app.refresh();
      },
      'pomodoro',
    );
    function preview() {
      const fields = Array.from(form.querySelectorAll<HTMLInputElement>('input[type=number]'));
      const track = byId('cycleLine'),
        label = byId('cycleLabel');
      const [focus, rest, long, every] = fields.map((input) => input.valueAsNumber);
      const valid = fields.every((input) => input.validity.valid);
      for (const button of form.querySelectorAll<HTMLButtonElement>('.presets button'))
        button.setAttribute('aria-pressed', String(valid && button.textContent === `${focus} + ${rest}`));
      if (!valid) {
        track.replaceChildren();
        label.textContent = 'Use whole minutes and rounds.';
        return;
      }
      let pattern = '';
      for (let i = 1; i <= every; i++) {
        const hold = i === every ? long : rest;
        pattern += `<i style="flex:${focus}"></i><i style="flex:${hold}"></i>`;
      }
      track.innerHTML = pattern;
      label.innerHTML = `<b>${every} × ${focus} min</b> ${every > 1 ? `· ${rest} min between` : ''} · <span>${long} min after</span>`;
    }
    form.oninput = preview;
    preview();
  }
  function draw(t: number, until: number, noStep: boolean, activeBlock: boolean) {
    const { state } = app,
      { timer, log, closed, hidden } = state;
    const { phase, remaining, fraction } = progress(state, t);
    const running = !!log.running;
    const rest = timer.rest;
    const label = closed
      ? 'Day wrapped'
      : rest
        ? rest.long
          ? 'Long break'
          : 'Break'
        : running
          ? 'Focusing'
          : timer.left != null
            ? 'Paused'
            : noStep
              ? 'Next round'
              : timer.ready
                ? 'Ready'
                : 'Focus';
    const seconds = Math.ceil(remaining * 60);
    const reading = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    const output = byId('remaining');
    const art = byId('clockArt');
    if (output.textContent !== reading) {
      output.textContent = reading;
      art.textContent = clockArt(reading);
      art.classList.toggle('wide', reading.length > 5);
    }
    if (running && !hidden) art.style.setProperty('--spent', `${fraction * 100}%`);
    if (rest) {
      const restDigits = byId('restDigits');
      restDigits.hidden = hidden;
      if (!hidden && restDigits.textContent !== art.textContent) {
        restDigits.textContent = art.textContent;
        restDigits.classList.toggle('wide', reading.length > 5);
      }
      byId('restTime').textContent = hidden ? '' : reading;
    }
    byId('phase').textContent = label;
    byId('round').textContent = closed
      ? ''
      : `${1 + ((timer.rounds - (rest && timer.rounds > 0 && timer.left == null ? 1 : 0)) % timer.every)} / ${timer.every}`;
    byId('pomodoro').dataset.phase = phase;
    byId('digits').hidden = hidden || !!closed;
    const start = rest ? 'End break' : running ? 'Pause' : timer.left != null ? 'Resume' : 'Start timer';
    const space = !state.noKeys && !rest;
    const timerButton = `<button class="primary" data-do="timer" aria-label="${start}"${space ? ' aria-keyshortcuts="Space"' : ''}>${icon(running ? 'pause' : 'play')}${start === 'Start timer' ? 'Start' : start}${space ? '<kbd>Space</kbd>' : ''}</button>`;
    const restButton = rest
      ? ''
      : `<button data-do="break" id="restNow">Break${hidden ? '' : ` ${timer.short}&nbsp;min`}</button>`;
    const outside = until <= t && !running && !rest && !hidden;
    const cutoff = running ? timer.until : until;
    const pause = byId('pauseAt');
    const switching = activeBlock && !running && !rest && !closed && !noStep;
    const preview = switching ? 'Personal block running' :
      !noStep && !closed && !rest && !hidden && cutoff != null && cutoff > t && cutoff < t + remaining
        ? `Pauses at ${clock(cutoff)}`
        : '';
    if (pause.textContent !== preview) pause.textContent = preview;
    pause.hidden = !preview;
    const endButton = '<button data-do="stop">End round</button>';
    const html = closed
      ? '<button data-do="return" class="primary">Reopen day</button>'
      : noStep && !rest
        ? restButton + (timer.left != null ? endButton : '')
        : switching || outside
          ? `<button data-do="timer">${switching ? timer.left == null ? 'Start focus…' : 'Resume focus…' : start + ' anyway…'}</button>${restButton}${timer.left != null ? endButton : ''}`
          : timerButton + restButton + (running || timer.left != null ? endButton : '');
    if (bar.dataset.view !== html) {
      const prev = bar.contains(document.activeElement)
        ? (document.activeElement as HTMLElement).dataset.do
        : undefined;
      bar.innerHTML = html;
      bar.dataset.view = html;
      if (prev) {
        const target = bar.querySelector<HTMLElement>(`[data-do="${prev}"]`) ?? bar.querySelector('button')!;
        target.focus({ preventScroll: true });
      }
    }
    return { phase, readout: hidden || closed ? label : `${label} ${reading}` };
  }
  return { pace, draw };
}
