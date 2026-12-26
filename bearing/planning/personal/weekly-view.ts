import { dismissPanel, escape, field, icon, returnOnCancel, sheet, submit, text } from '../../desk/paper.ts';
import type { Choice } from '../../desk/paper.ts';
import type { PersonalHost } from './host.ts';
import { monday, shiftDay } from '../../../common/models/library.ts';
import { noteLimit, skippedPrompt, weeklySummary } from '../../../common/library/weekly.ts';
import type { ReviewTopic, WeeklyEvent } from '../../../common/library/weekly.ts';

const range = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

function activity(events: WeeklyEvent[]) {
  if (!events.length) return `<p class="wk-empty">No completions or postponements recorded this week.</p>`;
  const visible = 8;
  let rows = '<ul>';
  for (const [i, { date, kind, title }] of events.entries()) {
    if (i === visible) {
      const remaining = events.length - visible;
      rows += `</ul><details><summary>${remaining} more ${remaining === 1 ? 'entry' : 'entries'}</summary><ul>`;
    }
    const status = kind === 'postponed' ? `${icon('arrow')} Postponed` : `${icon('done')} Done`;
    rows += `<li><time datetime="${date}">${day.format(new Date(date))}</time>
      <span class="wk-${kind}">${status}</span>
      <span>${escape(title)}${kind === 'occurrence' ? ' <small>Repeat</small>' : ''}</span></li>`;
  }
  return rows + (events.length > visible ? '</ul></details>' : '</ul>');
}

export function weeklyReview(host: PersonalHost): void {
  function open(week: string, focus?: string) {
    const today = host.time.date;
    const current = monday(today);
    const dates = range.formatRange(new Date(week), new Date(shiftDay(week, 6)));
    const { events, topics } = weeklySummary(host.data, week, today);

    function save(form: HTMLFormElement, key: string, revision: number, note: string) {
      host.commit({ op: 'review.record', input: { week, key, revision, note } }, () => {
        if (form.isConnected) open(week, key);
      });
    }

    function edit(topic: ReviewTopic, revision: number) {
      const manual = topic.key === 'manual';
      const initial = topic.answer?.note ?? '';
      const editor: HTMLFormElement = sheet('Weekly review', (choose) => `
        <div class="wk-editor">
          <div class="wk-kicker">Private / ${dates}</div>
          <h3>${escape(topic.title)}</h3>
          ${field(manual ? 'What took extra effort?' : 'One thing to simplify or automate', 'note', initial,
            `autofocus required maxlength="${noteLimit}"`)}
          <p>Just a note. Leave out account details.</p>
          <div class="wk-actions">${submit('Save note')}${choose('Back', dismissPanel)}</div>
        </div>`, (data) => save(editor, topic.key, revision, text(data, 'note')), 'weekly', 'page');
      returnOnCancel(() => open(week, topic.key));
    }

    function review(choose: Choice, topic: ReviewTopic) {
      const { key, title, answer, evidence } = topic;
      const revision = answer?.revision ?? 0;
      const manual = key === 'manual';
      const name = answer ? 'Edit' : manual ? 'Note a hassle' : 'Note an idea';
      const style = `soft${focus === key ? ' wk-focus' : ''}`;
      const action = choose(name, () => edit(topic, revision), style, `${name}: ${title}`);
      if (answer) return `<article class="wk-answer"><div><h4>${escape(title)}</h4>
        <p>${escape(answer.note)}</p></div>${action}</article>`;
      if (manual) return `<div class="wk-own">${action}</div>`;

      const respond = (label: string, note = label) => choose(label, () => save(form, key, revision, note), '', `${label}: ${title}`);
      const question = key === 'invoices'
        ? `<p>What could you stop doing by hand? A saved payee could spare retyping. Or ask if the provider can collect each invoice automatically.</p>
           <p class="wk-evidence">Only the process is under review. Nothing here pays a bill.</p>`
        : `<p>Would a simpler step help?</p>`;
      return `<article class="wk-topic"><h4>${escape(title)}</h4>
        <p class="wk-evidence">${escape(evidence!)}</p>${question}
        <div class="wk-actions">${action}${respond('No change')}${respond('Already simplified')}${respond('Skip', skippedPrompt)}</div>
      </article>`;
    }

    const form = sheet('Weekly review', (choose) => {
      const previous = choose(`${icon('left')} Previous`, () => open(shiftDay(week, -7), 'prev'),
        focus === 'prev' ? 'wk-focus' : '', 'Previous week');
      const next = week < current ? choose(`Next ${icon('right')}`, () => open(shiftDay(week, 7), 'next'),
        focus === 'next' ? 'wk-focus' : '', 'Next week') : '';
      const reset = week < current ? choose('This week', () => open(current)) : '<span>This week</span>';
      return `<nav class="wk-nav" aria-label="Review week">
          <strong>${dates}</strong>${previous}${next}${reset}
          ${week === current ? '<button type="button" data-do="weekReview">Review open tasks</button><button type="button" data-do="monthReview">Month wrap-up</button>' : ''}
        </nav>
        <div class="wk-columns">
          <section class="wk-log"><h3>Personal task activity</h3>${activity(events)}</section>
          <section class="wk-notes"><h3>Private notes</h3>
            <p>Optional. Notes stay in Bearing and never create tasks.</p>
            ${topics.some((topic) => topic.evidence)
              ? '<p>Skip hides a question for this week. Other answers retire it.</p>' : ''}
            ${topics.map((topic) => review(choose, topic)).join('')}
          </section>
        </div>`;
    }, undefined, 'weekly', 'page');
    form.querySelector<HTMLElement>('.wk-focus')?.focus();
  }
  open(monday(host.time.date));
}
