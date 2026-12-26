export type DutyCommand = 'incident' | 'queue' | 'back' | 'coverage';
// Physical codes only. Missing uses the default; an empty string explicitly turns it off.
export type DutyKeys = Partial<Record<DutyCommand, string>>;

const defaults = { incident: 'KeyX', queue: 'KeyQ', back: 'KeyR', coverage: 'KeyS' };
const actions = Object.keys(defaults) as DutyCommand[];
// Leave Alt+I to quick capture, and avoid browser menus, location and Option dead keys.
const codes = Array.from('CGJKMOPQRSWXYZ', (letter) => `Key${letter}`);

function owner(keys: DutyKeys | undefined, code: string) {
  if (!codes.includes(code)) return;
  let match: DutyCommand | undefined;
  for (const action of actions) {
    if ((keys?.[action] ?? defaults[action]) !== code) continue;
    if (match) return; // Never guess which action an ambiguous saved shortcut should run.
    match = action;
  }
  return match;
}

function binding(keys: DutyKeys | undefined, action: DutyCommand) {
  const code = keys?.[action] ?? defaults[action];
  return owner(keys, code) === action ? code : '';
}

function display(code: string) {
  return code ? `Alt+${code.slice(3)}` : '';
}

export function chord(keys: DutyKeys | undefined, action: DutyCommand): string {
  return display(binding(keys, action));
}

function available(event: KeyboardEvent) {
  return (
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.defaultPrevented &&
    !event.repeat &&
    !event.isComposing &&
    event.keyCode !== 229 &&
    event.key !== 'Dead' &&
    !event.getModifierState('AltGraph')
  );
}

export function dutyCommand(keys: DutyKeys | undefined, event: KeyboardEvent): DutyCommand | undefined {
  if (event.altKey && available(event)) return owner(keys, event.code);
}

// The first press can move focus straight into a parked editor. Own its
// repeats and release there too, but never take over a native button press.
export function responseSpace() {
  let held = false;
  return (event: KeyboardEvent, enabled: boolean) => {
    if (event.key !== ' ' && event.code !== 'Space') return;
    if (event.type === 'keyup' || event.repeat) {
      if (!held) return;
      if (event.type === 'keyup') held = false;
      return 'consume';
    }
    // A fresh press supersedes a release lost while this tab was inactive.
    held = enabled && event.key === ' ' && !event.altKey && available(event);
    if (held) return 'exit';
  };
}

export function bindingFields(keys?: DutyKeys): string {
  function field(action: DutyCommand, label: string) {
    const selected = binding(keys, action);
    const options = codes
      .map(
        (code) => `<option value="${code}"${code === selected ? ' selected' : ''}>${display(code)}</option>`,
      )
      .join('');
    return `<label>${label}<select name="duty-${action}"><option value="">Off</option>${options}</select></label>`;
  }
  return `<details><summary>Incident &amp; SOC shortcuts</summary>
    <p class="subtle">Alt is Option on Mac. Uses US key positions, even while typing. Alt+I captures an idea.</p>
    <div class="inline sheet-links">${field('incident', 'Start incident')}${field('queue', 'Handle SOC item')}</div>
    <div class="inline sheet-links">${field('back', 'Return or replan')}${field('coverage', 'Toggle SOC cover')}</div>
    <p class="subtle">SOC cover runs alongside project work. Choose Off to free a shortcut for another action.</p>
    <div class="sheet-links"><button type="button" data-duty-reset>Restore shortcut defaults</button></div>
  </details>`;
}

export function setupBindings(form: HTMLFormElement, apply: (keys: DutyKeys) => void) {
  const fields = actions.map((action) => ({
    action,
    select: form.querySelector<HTMLSelectElement>(`[name="duty-${action}"]`)!,
  }));
  function conflicts() {
    for (const { select } of fields) {
      for (const option of select.options) {
        option.disabled =
          !!option.value &&
          fields.some((other) => other.select !== select && other.select.value === option.value);
      }
    }
  }
  function change() {
    conflicts();
    const keys: DutyKeys = {};
    for (const { action, select } of fields) keys[action] = select.value;
    apply(keys);
  }
  for (const { select } of fields) select.onchange = change;
  form.querySelector<HTMLButtonElement>('[data-duty-reset]')!.onclick = () => {
    for (const { action, select } of fields) select.value = defaults[action];
    change();
  };
  conflicts();
}
