import test from 'node:test';
import assert from 'node:assert/strict';
import { chord, dutyCommand, responseSpace } from '../../bearing/interruptions/duty-keys.ts';

function stroke(code: string, changes: Partial<KeyboardEvent> = {}) {
  return { code, altKey: true, getModifierState: () => false, ...changes } as KeyboardEvent;
}

test('an ambiguous saved shortcut cannot interrupt work until one action releases it', () => {
  const conflict = { incident: 'KeyJ', queue: 'KeyJ', back: 'KeyW' };
  assert.equal(dutyCommand(conflict, stroke('KeyJ')), undefined);
  assert.equal(chord(conflict, 'incident'), '');
  assert.equal(chord(conflict, 'queue'), '');
  assert.equal(dutyCommand(conflict, stroke('KeyW')), 'back');

  const edited = { ...conflict, incident: '' };
  assert.equal(chord(edited, 'incident'), '');
  assert.equal(chord(edited, 'queue'), 'Alt+J');
  assert.equal(dutyCommand(edited, stroke('KeyJ')), 'queue');
  assert.equal(dutyCommand(edited, stroke('KeyX')), undefined);
});

test('the physical chord works while writing, not the character produced by the layout', () => {
  const keys = { coverage: 'KeyZ' };
  const target = Object.assign(new EventTarget(), { tagName: 'TEXTAREA' });
  assert.equal(dutyCommand(keys, stroke('KeyZ', { key: 'Ω', target })), 'coverage');
  assert.equal(dutyCommand(keys, stroke('KeyY', { key: 'z', target })), undefined);
  for (const changes of [
    { altKey: false },
    { shiftKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { key: 'Dead' },
    { isComposing: true },
    { keyCode: 229 },
    { getModifierState: (key: string) => key === 'AltGraph' },
    { repeat: true },
    { defaultPrevented: true },
  ]) {
    assert.equal(dutyCommand(keys, stroke('KeyZ', { target, ...changes })), undefined);
  }
});

test('one held Space cannot skip regroup or type into the restored draft', () => {
  const handle = responseSpace();
  const press = stroke('Space', { key: ' ', altKey: false, type: 'keydown' });
  const repeat = { ...press, repeat: true };
  const release = { ...press, type: 'keyup' };
  assert.equal(handle(press, true), 'exit');
  assert.equal(handle(repeat, true), 'consume');
  assert.equal(handle(release, true), 'consume');
  assert.equal(handle(press, true), 'exit');
  assert.equal(handle(repeat, false), 'consume');
  assert.equal(handle(release, false), 'consume');
  assert.equal(handle(press, false), undefined);
  assert.equal(handle(repeat, false), undefined);
  assert.equal(handle(release, false), undefined);
});

test('only a fresh, unmodified Space on the response surface can take over the key', () => {
  const handle = responseSpace();
  const press = stroke('Space', { key: ' ', altKey: false, type: 'keydown' });
  for (const changes of [
    { altKey: true },
    { shiftKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { isComposing: true },
    { keyCode: 229 },
    { getModifierState: (key: string) => key === 'AltGraph' },
    { defaultPrevented: true },
    { repeat: true },
    { key: 'Dead' },
  ]) {
    assert.equal(handle({ ...press, ...changes }, true), undefined);
  }
  assert.equal(handle(press, false), undefined);
  assert.equal(handle({ ...press, repeat: true }, true), undefined);
  assert.equal(handle({ ...press, type: 'keyup' }, true), undefined);
  assert.equal(handle(press, true), 'exit');
  // Release was lost on a tab switch. A new press on a button must remain native.
  assert.equal(handle(press, false), undefined);
  assert.equal(handle({ ...press, type: 'keyup' }, false), undefined);
});

test('stored values cannot claim capture, browser shortcuts or editing keys', () => {
  for (const code of ['KeyI', 'KeyD', 'Space', 'Enter', 'KeyX<script>']) {
    const keys = { incident: code };
    assert.equal(chord(keys, 'incident'), '');
    assert.equal(dutyCommand(keys, stroke(code)), undefined);
  }
  const keys = { back: 'KeyK' };
  assert.equal(dutyCommand(keys, stroke('KeyK', { altKey: false, metaKey: true })), undefined);
  assert.equal(dutyCommand(keys, stroke('KeyK', { altKey: false, ctrlKey: true })), undefined);
});
