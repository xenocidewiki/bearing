import type { Block } from '../planning/itinerary.ts';
import { finished } from '../projects/steps.ts';
import { projectTree } from '../projects/tree.ts';
import { clock, type Project, type Workspace } from '../desk/workspace.ts';

// Use the actual selection, not the top of what might be a very long draft.
// Keep the caret in view even at a line break, without splitting a surrogate pair.
export function draftExcerpt(text: string, start: number, end: number) {
  const limit = 160;
  let left = Math.max(0, start - Math.max(0, Math.floor((limit - (end - start)) / 2)));
  let right = Math.min(text.length, left + limit);
  left = Math.max(0, right - limit);
  if (left && /[\uDC00-\uDFFF]/.test(text[left])) left--;
  if (right < text.length && /[\uDC00-\uDFFF]/.test(text[right])) right++;
  return {
    before: (left ? '…' : '') + text.slice(left, start),
    selected: text.slice(start, Math.min(end, right)),
    after: text.slice(end, right) + (right < text.length ? '…' : ''),
  };
}

interface Recommendation {
  now: string;
  next: string;
  switchTo?: Project;
}

// The layout already resolves calendar holds, transition pads and displaced work.
// A slot is evidence of intent, not an estimate of what can be finished in it.
export function returnPlan(
  state: Workspace,
  parked: Project,
  blocks: Block[],
  minute: number,
  uncertain: boolean,
  tree = projectTree(state.projects),
): Recommendation {
  const index = blocks.findIndex((b) => b.end > minute);
  const current = blocks[index];
  if (!current) return { now: 'Work hours are over. Leave this here for next time.', next: '' };
  if (uncertain) return { now: 'Calendar unverified. Check availability before starting.', next: '' };
  const before = current.start > minute;
  const following = before ? current : blocks[index + 1];
  const when = following ? tree.label(following) + (state.hidden ? '' : ` at ${clock(following.start)}`) : '';
  if (before) return { now: 'Before work hours. Keep your place.', next: `First: ${when}` };

  const left = state.hidden ? '' : `${current.end - minute} min left`;
  const next = following ? `${left ? left + ' · ' : ''}Next: ${when}` : left;
  if (current.kind !== 'work' && current.kind !== 'gap') {
    const more = blocks.some((b, i) => i > index && (b.kind === 'gap' || b.kind === 'work'));
    const hold =
      current.kind === 'break'
        ? `Calendar hold: ${current.title}`
        : current.kind === 'meeting'
          ? `Busy now: ${current.title}`
          : `${current.title} now`;
    return { now: `${hold}. ${more ? 'Keep this time clear.' : 'No more work time planned today.'}`, next };
  }
  if (current.kind === 'work' && current.project !== parked.id) {
    const scheduled = current.project && tree.byId.get(current.project);
    if (!scheduled)
      return { now: `On the plan now: ${current.title}. Check the plan before switching.`, next };
    const title = tree.title(scheduled);
    if (scheduled.steps[scheduled.current].waiting)
      return { now: `The scheduled task in ${title} is on hold.`, next };
    if (finished(scheduled)) return { now: `${title} is scheduled but already finished.`, next };
    return { now: `On the plan now: ${title}`, next, switchTo: scheduled };
  }
  if (parked.steps[parked.current].waiting)
    return { now: 'This task is on hold. Choose another or resume it.', next };
  const here = current.kind === 'gap' ? 'Open time' : 'Scheduled now';
  return { now: finished(parked) ? 'This project is finished.' : here, next };
}
