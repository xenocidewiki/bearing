import { revealFocus } from './paper.ts';
import type { Step } from './workspace.ts';

type Kind = NonNullable<Step['followUp']>['kind'];

export function followUpLabel({ followUp }: Step) {
  if (!followUp) return '';
  const detail = followUp.detail.trim();
  return followUp.kind === 'contact' ? `Contact ${detail}` : `Follow up: ${detail}`;
}

export function bindFollowUp(root: HTMLElement, day: () => string, changed: () => void) {
  const inline = root.closest('.reminder-cell');
  root.innerHTML = `<button type="button" class="reminder-value" hidden><span></span></button>
    <div role="group" aria-label="Private reminder">
      <button type="button" data-kind="contact" title="Contact · private reminder only">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="6" r="3.5"/><path d="M1.5 17v-1a6.7 5 0 0 1 10.7-4M16 11v6M13 14h6"/></svg>Contact</button>
      <button type="button" data-kind="check" title="Follow up · private reminder only">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 17q2 2 4 0M10 2v1M3 14h14l-1.5-3V8a5.5 5.5 0 0 0-11 0v3z"/></svg>Follow up</button>
    </div>
    <div class="reminder-entry" hidden><label><span${inline ? ' class="sr-only"' : ''}></span><input type="text" maxlength="160" autocomplete="off" enterkeyhint="done"></label>
      <small></small>
      <button type="button" class="danger" aria-label="Remove reminder" hidden>Remove</button>
      <button type="button" class="soft reminder-done" aria-label="Cancel reminder">Cancel</button>
    </div>`;
  const summary = root.querySelector<HTMLButtonElement>('.reminder-value')!;
  const choices = root.querySelector<HTMLElement>('[role=group]')!;
  const buttons = choices.querySelectorAll('button');
  const editor = root.querySelector<HTMLElement>('.reminder-entry')!;
  const prompt = editor.querySelector('span')!;
  const hint = editor.querySelector('small')!;
  const input = editor.querySelector('input')!;
  const remove = editor.querySelector<HTMLButtonElement>('.danger')!;
  const done = editor.querySelector<HTMLButtonElement>('.reminder-done')!;
  const drafts = { contact: '', check: '' };
  let owner: Step;
  let editing: Kind | undefined;
  let before: Step['followUp'];

  // An empty field is local to the editor. Trying another kind or erasing
  // an unfinished draft cannot overwrite a saved reminder. Remove is explicit.
  function update() {
    const kind = editing!;
    const detail = input.value.trim();
    drafts[kind] = detail;
    const blank = !detail;
    if (remove.hidden !== blank) {
      remove.hidden = blank;
      done.textContent = detail ? 'Done' : 'Cancel';
      done.setAttribute('aria-label', detail ? 'Done editing reminder' : 'Cancel reminder');
    }
    const current = owner.followUp;
    if (detail) {
      if (current?.kind === kind && current.detail === detail) return;
      owner.followUp = before?.kind === kind && before.detail === detail
        ? before
        : { kind, detail, since: day() };
    } else {
      if (current === before) return;
      if (before) owner.followUp = before;
      else delete owner.followUp;
    }
    changed();
  }

  // Only leaving for another control in this form ends the edit. A parked
  // form (SOC, incident or navigation drawer) must keep its input and caret.
  function leave({ target, type }: Event) {
    if (!(target instanceof Element) || root.contains(target)) return;
    // Don't move a button out from under the pointer before its click.
    if (type === 'focusin' && target.matches(':active')) return;
    close();
  }
  function close(restoreFocus = false) {
    const trigger = editing === 'check' ? buttons[1] : buttons[0];
    if (editing) {
      const host = input.form ?? root.closest('details')!;
      host.removeEventListener('focusin', leave);
      host.removeEventListener('click', leave);
    }
    editing = undefined;
    before = undefined;
    const saved = owner.followUp;
    if (saved) drafts[saved.kind] = saved.detail;
    input.value = saved?.detail ?? '';
    editor.hidden = true;
    choices.hidden = !!saved;
    for (const button of buttons) button.setAttribute('aria-pressed', 'false');
    summary.hidden = !saved;
    summary.title = followUpLabel(owner);
    summary.firstElementChild!.textContent = summary.title;
    if (restoreFocus) (saved ? summary : trigger).focus();
  }
  function open(kind: Kind) {
    if (kind !== editing) {
      before = owner.followUp;
      editing = kind;
      const host = input.form ?? root.closest('details')!;
      host.addEventListener('focusin', leave);
      host.addEventListener('click', leave);
      summary.hidden = true;
      choices.hidden = editor.hidden = false;
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
      prompt.textContent = kind === 'contact' ? 'Person or team' : 'What to check';
      if (inline) input.placeholder = prompt.textContent;
      hint.textContent = before && before.kind !== kind && !drafts[kind]
        ? `Typing replaces ${before.kind === 'contact' ? 'Contact' : 'Follow up'}`
        : inline ? 'Autosaves' : 'Private · saves as you type';
      input.setAttribute('aria-description', `${hint.textContent}. No message sent.`);
      input.value = drafts[kind];
      update();
    }
    input.focus({ preventScroll: true });
    revealFocus();
  }
  function reset(step: Step) {
    owner = step;
    drafts.contact = drafts.check = '';
    close();
  }
  for (const button of buttons) button.onclick = () => open(button.dataset.kind as Kind);
  summary.onclick = () => open(owner.followUp!.kind);
  input.oninput = update;
  remove.onclick = () => {
    delete owner.followUp;
    drafts.contact = drafts.check = '';
    close(true);
    changed();
  };
  done.onclick = () => close(true);
  root.onkeydown = (event) => {
    if (event.isComposing || event.defaultPrevented) return;
    if (!editing || (event.key !== 'Escape' && !(event.key === 'Enter' && event.target === input))) return;
    event.preventDefault();
    close(true);
  };
  return reset;
}
