// Some native pickers paint today's date even while their submitted value is empty.
// Keep native keyboard/picker behaviour; make the empty state unambiguous at rest.
export function markOptionalDates(form: HTMLFormElement) {
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type=date]:not([required]):is([name=due],[name=week])')) {
    const wrap = document.createElement('span');
    const hint = document.createElement('span');
    wrap.className = 'optional-date';
    hint.textContent = input.name === 'due' ? 'No due date' : 'Not scheduled';
    hint.setAttribute('aria-hidden', 'true');
    input.before(wrap);
    wrap.append(input, hint);
    const sync = () => { hint.hidden = !!input.value; };
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);
    sync();
  }
}
