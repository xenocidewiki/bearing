import type { Capture, Workspace } from '../../desk/workspace.ts';
import type { Envelope } from '../../../common/models/record.ts';
import { apply } from '../../../common/library/commands.ts';
import { emptyLibrary, ensure, target, type Context, type Decision, type Library, type Note } from '../../../common/models/library.ts';
import { mergeSource, mergeSources } from '../../../common/library/tasks.ts';

/** Local project inbox rows remain owned by Bearing until a personal disposition wins. */
export function noteFor(lib: Library, item: Capture): Note {
  const t = item.trace;
  if (t?.remote) {
    const prior = lib.captures.find((n) => n.source?.envelopeId === t.remote!.id);
    if (prior) return prior;
    return mergeSource(emptyLibrary(), t.remote)!;
  }
  return { id: item.id, revision: 1, title: item.text, received: t?.received ?? '',
    via: t?.via || undefined, link: t?.link || undefined, description: t?.description || undefined,
    due: t?.due, minutes: t?.estimateMinutes };
}

export function resolveLocal(state: Workspace, item: Capture, note: Note, decision: Decision, ctx: Context) {
  const index = state.inbox.indexOf(item);
  ensure(index >= 0 && !item.project, 'This capture changed. Review the inbox again.', 409);
  const lib = state.personal ??= emptyLibrary();
  const added = !lib.captures.some((n) => n.id === note.id);
  if (added) lib.captures.push(note);
  try {
    const result = apply(lib, { op: 'inbox.resolve', input: { ...target(note), source: note.source, decision } }, ctx);
    state.inbox.splice(index, 1);
    return result;
  } catch (error) {
    if (added) lib.captures.pop();
    throw error;
  }
}

/** Include only generations which this browser explicitly filed in personal work. */
export function syncFiled(lib: Library, items: Envelope[], linked: Set<string>) {
  const owned = new Map<string, number>();
  for (const note of lib.captures) if (note.source) owned.set(note.source.envelopeId, note.source.generation);
  if (!owned.size) return;
  mergeSources(lib, items.filter((item) => owned.get(item.id) === (item.closedVersion ?? 0)));
  for (const note of lib.captures) if (note.source && note.result && !note.review) linked.add(note.source.envelopeId);
}
