import type { Controller } from '../controller.ts';
import { deskArchiveGuard, deskReviewItems, reviewStep } from './desk-review.ts';
import { byId, sheet } from '../desk/paper.ts';
import type { PersonalPanel } from './personal/panel.ts';
import { taskCard, taskDecision } from '../../common/components/review-items.ts';
import { mountReview, type ReviewCard, type ReviewOptions } from '../../common/components/review-deck.ts';
import { closingPeriod, followUpAge, periodStart, type Period, type Reviewable } from '../../common/priorities/triage.ts';
import type { Project, Step } from '../desk/workspace.ts';

// A quiet invitation, never a modal, notification permission or timer command.
export function reviewNotice(app: Controller) {
  const { day, projects, closed } = app.state;
  const period = !app.sample && closingPeriod(day);
  const start = period && periodStart(period, day);
  let count = 0, oldest = 0, pending = false;
  function consider(item: Reviewable) {
    if (item.archived || (item.later && item.later > day)) return;
    if (period && !item.done && item.triage?.[period] !== start) pending = true;
    const age = followUpAge(item, day);
    if (age !== undefined && age >= 3) {
      count++;
      oldest = Math.max(oldest, age);
    }
  }
  for (const project of projects) for (const step of project.steps) consider(step);
  for (const task of app.library.tasks) consider(task);
  const prompt = byId('reviewNow');
  prompt.hidden = !!closed || !(count || pending);
  prompt.dataset.do = count ? 'checks' : 'triage';
  prompt.textContent = count ? `${count} follow-up${count === 1 ? '' : 's'} due · ${oldest} days since last check` :
    period && pending ? `Review open tasks · End of ${period}` : '';
  byId('reviewCount').textContent = count ? String(count) : '';
}

export function bearingReview(app: Controller, life: PersonalPanel,
  inspect: (project: Project, step: Step, back: () => void) => void, invalidate: () => void) {
  return function show(mode: ReviewOptions['mode'] = 'review', period: Period = closingPeriod(app.state.day) ?? 'week') {
    const form = sheet('Task review', () => '<div data-review-root></div>', undefined, 'triage', 'page');
    const root = form.querySelector<HTMLElement>('[data-review-root]')!;
    const desk = new Map<string, {project: Project; step: Step}>();
    function items() {
      desk.clear();
      const cards: ReviewCard[] = [];
      for (const {project, step, archived} of deskReviewItems(app.state)) {
        const id = `desk:${step.id}`;
        desk.set(id, {project, step});
        const {waiting, waitingSince, followUp, checkpoint, triage, done} = step;
        const trace = step.trace ?? project.trace;
        cards.push({id, title: step.action, project: project.title, source: 'Desk', waiting, waitingSince, followUp,
          checkpoint, triage, next: checkpoint?.next, done, archived,
          due: trace?.remote?.record.dueAt ?? trace?.remote?.record.deadline ?? trace?.due,
          get guard() { return !archived && !done ? deskArchiveGuard(app.state, step) : undefined; }});
      }
      for (const task of life.data.tasks) cards.push(taskCard(task, life.connected));
      return cards;
    }
    const update = mountReview(root, {
      items, period, mode, today: () => app.state.day, still: () => app.state.still,
      async decide(card, decision) {
        const local = desk.get(card.id);
        if (!local) {
          await life.write(taskDecision(card, decision));
          return;
        }
        reviewStep(app.state, local.step, decision);
        if (decision.kind === 'archive' || decision.kind === 'restore') invalidate();
        app.refresh();
      },
      open(card, view) {
        const back = () => view === 'week' || view === 'month' ? show('review', view) : show(view, period);
        const local = desk.get(card.id);
        if (local) inspect(local.project, local.step, back);
        else life.openTask(card.id, back);
      },
    });
    root.addEventListener('reviewchange', update);
    root.querySelector<HTMLElement>('.review-card')?.focus({preventScroll:true});
  };
}
