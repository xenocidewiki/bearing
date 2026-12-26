import { error, escape, field, option, panel, returnOnCancel, sheet, submit, text, type Choice } from '../../desk/paper.ts';
import { clock as time, minutes } from '../../desk/workspace.ts';
import { dayText } from './actions.ts';
import type { PersonalHost, Tab } from './host.ts';
import { monday, shiftDay, target, type Occurrence, type Routine, type RoutineFields } from '../../../common/models/library.ts';
import { cleaningRule, nextOccurrence, opportunity, type Suggestion } from '../../../common/library/routines.ts';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function pattern(rule: RoutineFields) {
  if (rule.cadence === 'after') return `${rule.interval} day${rule.interval === 1 ? '' : 's'} after completion`;
  if (rule.cadence === 'day') return rule.interval === 1 ? 'Daily' : `Every ${rule.interval} days`;
  const weeks = rule.interval === 1 ? 'Weekly' : `Every ${rule.interval} weeks`;
  return rule.count === 1 ? weeks : `${weeks} × ${rule.count}`;
}

function windowsLabel(rule: RoutineFields) {
  const groups = new Map<string, string[]>();
  for (const w of rule.windows) {
    const hours = `${time(w.start)}–${time(w.end)}`;
    if (!groups.has(hours)) groups.set(hours, []);
    groups.get(hours)!.push(weekdays[w.day]);
  }
  return Array.from(groups, ([hours, days]) => `${days.length === 7 ? 'All days' : days.join('/')} ${hours}`).join(' · ');
}

function ruleEditor(host: PersonalHost, series: Routine | undefined, back: () => void) {
  const ref = series && target(series);
  const cadence = series?.cadence ?? 'day';
  const days = [1, 2, 3, 4, 5, 6, 0];
  const form = sheet(series ? 'Edit repeat' : 'New repeat', (choose) => {
    const windows = days.map((day) => {
      const w = series?.windows.find((item) => item.day === day);
      const enabled = !series || w;
      const attrs = enabled ? 'required' : 'required disabled';
      const name = weekdays[day];
      return `<div class="repeat-window">
        <label class="tick"><input type="checkbox" name="day${day}" ${enabled ? 'checked' : ''}>${name}</label>
        <input type="time" name="start${day}" aria-label="${name} from" value="${time(w?.start ?? 540)}" ${attrs}>
        <span>–</span><input type="time" name="end${day}" aria-label="${name} until" value="${time((w?.end ?? 1080) % 1440)}" ${attrs}>
      </div>`;
    }).join('');
    return `<div class="personal life-form repeat-edit">
      <p class="life-meta">${series ? 'Future occasions only. Individual moves, plans and progress keep their original terms.' : 'Choose local windows, not appointments. Nothing is booked.'}</p>
      ${field('Repeat', 'title', series?.title ?? '', 'required autofocus maxlength="240"')}
      ${field('First move · optional', 'first', series?.first ?? '', 'maxlength="240"')}
      <div class="repeat-fields">
        ${field('About · minutes', 'minutes', series ? String(series.minutes) : '', 'required type="number" min="1" max="1440"')}
        <label class="tick"><input type="checkbox" name="split" ${series?.split ? 'checked' : ''}>Can split</label>
      </div>
      <div class="repeat-fields">
        <label>Pattern<select name="cadence">${option('day', 'Days', cadence)}${option('week', 'Weeks', cadence)}${option('after', 'After completion', cadence)}</select></label>
        ${field('Every · days', 'interval', String(series?.interval ?? 1), 'type="number" required min="1" max="365"')}
        ${field('Occasions per week', 'count', String(series?.count ?? 1), 'type="number" required min="1" max="7"')}
        ${field('Starting', 'anchor', series?.anchor ?? host.time.date, 'type="date" required')}
      </div>
      <p class="life-meta repeat-hint"></p>
      <fieldset class="repeat-windows"><legend>Local windows <span>· 00:00 end means midnight</span></legend>
        <div class="life-actions">${choose('Every day', () => selectDays(days))}${choose('Weekdays', () => selectDays(days.slice(0, 5)))}${choose('Weekend', () => selectDays([6, 0]))}</div>
        ${windows}
        <button type="button" class="copy-hours"></button>
      </fieldset>
      <div class="form-actions">${submit(series ? 'Save rule' : 'Add repeat')}</div>
    </div>`;
  }, (form) => {
    const cadence = text(form, 'cadence') as RoutineFields['cadence'];
    const first = text(form, 'first');
    const windows = days.filter((day) => form.has(`day${day}`)).map((day) => ({
      day, start: minutes(text(form, `start${day}`)), end: minutes(text(form, `end${day}`)) || 1440,
    }));
    const rule: RoutineFields = {
      title: text(form, 'title'), ...(first ? { first } : {}), minutes: Number(text(form, 'minutes')),
      split: form.has('split'), cadence, interval: Number(text(form, 'interval')),
      count: cadence === 'week' ? Number(text(form, 'count')) : 1, anchor: text(form, 'anchor'), windows,
    };
    host.commit({ op: 'routines.save', input: { rule, ...(ref ? { target: ref } : {}) } }, () => host.show('repeats'));
  }, 'upcoming', 'page');
  returnOnCancel(back);
  const select = panel.querySelector<HTMLSelectElement>('[name=cadence]')!;
  const count = panel.querySelector<HTMLInputElement>('[name=count]')!;
  const interval = panel.querySelector<HTMLInputElement>('[name=interval]')!;
  const hint = panel.querySelector<HTMLElement>('.repeat-hint')!;
  function updatePattern() {
    const weekly = select.value === 'week';
    count.disabled = !weekly;
    count.closest('label')!.hidden = !weekly;
    interval.previousSibling!.textContent = weekly ? 'Every · weeks' : select.value === 'after' ? 'Wait · days' : 'Every · days';
    hint.textContent = weekly ? 'One occasion can use any checked day in the week. Weeks start Monday.'
      : select.value === 'after' ? 'After you finish, wait this many days, then offer on the next checked day.'
      : 'Count calendar days from the start date. Unchecked weekdays are skipped.';
  }
  select.onchange = updatePattern;
  updatePattern();
  const rows = days.map((day) => ({
    day,
    enabled: form.elements.namedItem(`day${day}`) as HTMLInputElement,
    start: form.elements.namedItem(`start${day}`) as HTMLInputElement,
    end: form.elements.namedItem(`end${day}`) as HTMLInputElement,
  }));
  const copy = form.querySelector<HTMLButtonElement>('.copy-hours')!;
  function syncWindows() {
    let first: number | undefined, count = 0;
    for (const { day, enabled, start, end } of rows) {
      start.disabled = end.disabled = !enabled.checked;
      if (enabled.checked) {
        first ??= day;
        count++;
      }
    }
    copy.hidden = count < 2;
    if (first != null) copy.textContent = `Use ${weekdays[first]} hours on all selected days`;
  }
  function selectDays(selected: number[]) {
    for (const { day, enabled } of rows) enabled.checked = selected.includes(day);
    form.dispatchEvent(new Event('input'));
    syncWindows();
  }
  for (const row of rows) row.enabled.onchange = syncWindows;
  copy.onclick = () => {
    const [first, ...others] = rows.filter((row) => row.enabled.checked);
    if (!first.start.reportValidity() || !first.end.reportValidity()) return;
    for (const row of others) {
      row.start.value = first.start.value;
      row.end.value = first.end.value;
    }
    form.dispatchEvent(new Event('input'));
  };
  syncWindows();
}

function amount(entry: Occurrence) {
  if (!entry.minutes) return `About ${entry.rule.minutes} min${entry.rule.split ? ' · can split' : ''}`;
  return `${entry.minutes} min logged · ${entry.rule.minutes - entry.minutes} min left`;
}

function adjust(host: PersonalHost, entry: Occurrence, action: 'move' | 'progress' | 'skip', back: () => void) {
  const ref = target(entry);
  const remaining = entry.rule.minutes - entry.minutes;
  const title = action === 'move' ? 'Move once' : action === 'skip' ? 'Skip this time' : 'Log progress';
  const earliest = action === 'skip' ? shiftDay(host.time.date, 1) : host.time.date;
  sheet(title, () => {
    const input = action === 'progress'
      ? `${field('Minutes already done', 'minutes', '', `type="number" autofocus required min="1" max="${remaining}"`)}
        <p class="life-meta">${amount(entry)}. Logging time doesn’t finish the occasion.</p>`
      : `${field(action === 'skip' ? 'Offer again on' : 'Offer this occasion on', 'date', '', `type="date" autofocus required min="${earliest}"`)}
        <p class="life-meta">${windowsLabel(entry.rule)}<br>${action === 'move' ? 'Only this occasion changes. No new block is booked.' : 'No completion recorded. The interval starts when you actually finish.'}</p>`;
    return `<div class="personal life-form"><strong>${escape(entry.rule.title)}</strong>${input}<div class="form-actions">${submit(title)}</div></div>`;
  }, (form) => {
    if (action === 'progress') {
      host.commit({ op: 'occurrences.progress', input: { ...ref, minutes: Number(text(form, 'minutes')) } }, back);
      return;
    }
    const date = text(form, 'date');
    host.commit(action === 'move' ? { op: 'occurrences.move', input: { ...ref, date } }
      : { op: 'occurrences.skip', input: { ...ref, next: date } }, () => host.show(date === host.time.date ? 'today' : 'later'));
  }, 'upcoming', 'page');
  returnOnCancel(back);
}

function planChoice(host: PersonalHost, suggestion: Suggestion, choose: Choice, back: () => void) {
  const { occurrence, date, start, end } = suggestion;
  const remaining = occurrence.rule.minutes - occurrence.minutes;
  if (!remaining || date !== host.time.date) return '';
  const minutes = Math.min(end - start, remaining);
  const conflict = host.conflict(date, start, minutes);
  const label = conflict ? 'Choose time' : minutes < remaining ? 'Plan a part' : 'Add to today';
  const button = choose(label, () => host.plan([{ occurrenceId: occurrence.id }], date, start, minutes, back), 'soft', `${label} · ${occurrence.rule.title}`);
  return `<div class="repeat-plan">${button}${conflict ? `<span class="life-meta">${escape(conflict)}</span>` : ''}</div>`;
}

export function openOccurrence(host: PersonalHost, id: string, date: string, back: () => void): void {
  const current = opportunity(host.data, id, date);
  if (!current) {
    back();
    error('This occasion has changed. Choose it again.');
    return;
  }
  const { occurrence: entry, remaining } = current;
  const { rule } = entry;
  const series = host.data.routines.find((r) => r.id === entry.routineId)!;
  const ref = target(entry);
  const reopen = () => openOccurrence(host, id, date, back);
  const today = host.time.date;
  const weekly = rule.cadence === 'week' && rule.count === 1 && monday(today) === monday(date);
  const skip = weekly ? 'Skip this week' : 'Skip this time';
  const enough = weekly ? 'Enough for this week' : rule.cadence === 'day' ? 'Enough for today' : 'Enough this time';
  sheet(rule.title, (choose) => {
    const summary = `<p class="life-meta">${dayText(date, host.time)} · ${amount(entry)}${rule.count > 1 ? ` · occasion ${entry.slot}/${rule.count}` : ''}</p>`;
    let actions = '';
    if (current.finished) actions = `<p>${entry.done ? 'Finished' : 'Skipped'} · ${entry.done ?? entry.skipped}</p>`;
    else if (series.paused) actions = choose('Resume repeat', () => host.commit({ op: 'routines.pause', input: { ...target(series), paused: false } }, reopen), 'soft');
    else {
      const suggestion = date === today && nextOccurrence(host.data, series, today, host.time.minute, true);
      const plan = suggestion && suggestion.date === date && suggestion.occurrence.id === id ? planChoice(host, suggestion, choose, reopen) : '';
      const progress = date <= today && rule.split && remaining ? choose('Log minutes', () => adjust(host, entry, 'progress', reopen)) : '';
      const finish = date <= today ? choose(enough, () => host.commit({ op: 'occurrences.complete', input: ref }, () => host.celebrate(rule.title)), 'primary') : '';
      const decline = choose(skip, () => rule.cadence === 'after' ? adjust(host, entry, 'skip', reopen)
        : host.commit({ op: 'occurrences.skip', input: ref }, back));
      actions = `<div class="form-actions">${plan}${progress}${finish}</div>
        <div class="form-actions">${choose('Move once', () => adjust(host, entry, 'move', reopen))}${decline}</div>`;
    }
    return `<div class="personal life-form repeat-detail">${summary}
      ${rule.first ? `<p>${escape(rule.first)}</p>` : ''}${actions}
      <div class="repeat-series"><p class="life-meta">${pattern(rule)} · ${windowsLabel(rule)}</p>
      ${choose('Edit repeating rule', () => ruleEditor(host, series, reopen))}</div>
    </div>`;
  }, undefined, 'upcoming', 'page');
  returnOnCancel(back);
}

function repeats(host: PersonalHost, choose: Choice, back: () => void) {
  const { date, minute } = host.time;
  const preset = cleaningRule(date);
  const rows = host.data.routines.map((rule) => {
    const next = nextOccurrence(host.data, rule, date, minute);
    const explicit = rule.count > 1 && next?.date !== date ? nextOccurrence(host.data, rule, date, minute, true) : undefined;
    const when = next ? `${dayText(next.date, host.time)} · ${time(next.start)}–${time(next.end)}` : '';
    const info = `<strong>${escape(rule.title)}</strong><span class="life-meta">${rule.paused ? 'Paused · ' : ''}${pattern(rule)} · ${rule.minutes} min</span>
      <span class="life-meta">${windowsLabel(rule)}</span>`;
    const edit = choose(info, () => ruleEditor(host, rule, back), 'life-main waypoint', `Edit rule · ${rule.title}`);
    const once = next ? choose(when, () => openOccurrence(host, next.occurrence.id, next.date, back), 'repeat-next', `This occasion · ${rule.title} · ${when}`) : '';
    const another = explicit?.date === date ? choose('Another today', () => openOccurrence(host, explicit.occurrence.id, date, back), 'soft') : '';
    const pause = rule.paused ? 'Resume' : 'Pause';
    const ref = target(rule);
    return `<div class="life-row repeat-row">${edit}${once}${another}${choose(pause, () => host.commit({ op: 'routines.pause', input: { ...ref, paused: !rule.paused } }, back), '', `${pause} · ${rule.title}`)}</div>`;
  }).join('');
  const example = host.data.routines.some((r) => r.title === preset.title) ? '' : `<div class="life-row repeat-row repeat-preset">
    <div class="life-main"><strong>${preset.title}</strong><span class="life-meta">About 60 min · can split · ${windowsLabel(preset)}</span></div>
    ${choose('Add house cleaning', () => host.commit({ op: 'routines.save', input: { rule: preset } }, back), 'soft')}
  </div>`;
  return `<section class="life-section"><div class="repeat-heading"><h3>Repeats</h3>${choose('New repeat', () => ruleEditor(host, undefined, back), 'primary')}</div>
    <p class="life-meta">Local windows, not bookings. Select a name to edit the rule or a date for just that occasion.</p>
    <div class="life-list">${rows}${example}</div></section>`;
}

export function routineSection(host: PersonalHost, tab: Tab, choose: Choice): string {
  const back = () => host.show(tab);
  if (tab === 'repeats') return repeats(host, choose, back);
  const { date, minute } = host.time;
  const suggestions: Suggestion[] = [];
  for (const series of host.data.routines) {
    const next = nextOccurrence(host.data, series, date, minute);
    if (next && (tab === 'today' ? next.date === date : next.date > date)) suggestions.push(next);
  }
  suggestions.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const rows = suggestions.map((s) => {
    const { occurrence, start, end } = s;
    const { title, first } = occurrence.rule;
    const when = `${s.date === date ? '' : `${dayText(s.date, host.time)} · `}${time(start)}–${time(end)}`;
    const info = `<strong>${escape(title)}</strong>${first ? `<span>${escape(first)}</span>` : ''}
      <span class="life-meta">${when} · ${amount(occurrence)}${occurrence.moved ? ' · moved once' : ''}</span>`;
    const open = () => openOccurrence(host, occurrence.id, s.date, back);
    return `<div class="life-row repeat-row">${choose(info, open, 'life-main waypoint')}${planChoice(host, s, choose, back)}${choose('This time', open, '', `This occasion · ${title}`)}</div>`;
  }).join('');
  const free = host.data.free.filter((f) => tab === 'today' ? f.date === date && f.end > minute : f.date > date);
  const holds = free.map((f) => `<div class="life-row repeat-row"><span class="life-main">${dayText(f.date, host.time)} · ${time(f.start)}–${time(f.end)} kept free</span>
    ${choose('Restore suggestions', () => host.commit({ op: 'day.restore', input: target(f) }, back))}</div>`).join('');
  const start = Math.max(minute, 18 * 60);
  const offer = tab === 'today' && suggestions.some((s) => s.end > start) && !free.some((f) => f.end > start);
  const keep = offer ? choose('Keep tonight free', () => host.commit({ op: 'day.keepFree', input: { date, start, end: 1440 } }, back), '', `Keep tonight free · ${time(start)}–24:00 · hide optional suggestions only`) : '';
  if (!rows && !holds && !keep) return '';
  return `<section class="life-section"><div class="repeat-heading"><h3>${tab === 'today' ? 'Optional' : 'Next repeats'}</h3>${keep}</div>
    <div class="life-list">${rows}${holds}</div></section>`;
}
