import { DecisionError, ensure, fields, numberIn, type Change, type Context } from '../../common/models/library.ts';
import { decode } from './validate.ts';

type Client = Context['client'];
export type LibraryRequest =
  | { client: Client; action: 'query'; revision?: number; sourceRevision?: string }
  | { client: Client; action: 'command'; commandId: string; change: Change };

const shared = ['inbox.capture', 'inbox.edit', 'inbox.resolve', 'tasks.create', 'tasks.update',
  'tasks.complete', 'tasks.reopen', 'tasks.review'];

export function libraryRequest(client: Client, action: LibraryRequest['action'], bytes: Uint8Array): LibraryRequest {
  let body: unknown;
  try {
    body = decode(bytes);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError)
      throw new DecisionError('Invalid JSON.', 400);
    throw error;
  }
  const denied = 'This code does not grant access to that action.';
  if (action === 'query') {
    fields(body, 'op revision sourceRevision');
    const { op, revision, sourceRevision } = body;
    ensure(op === 'day.candidates' || op === 'week.plan', 'Unknown view.');
    ensure(op === (client === 'roadmap' ? 'week.plan' : 'day.candidates'), denied, 403);
    ensure(revision === undefined || numberIn(revision, 0, Number.MAX_SAFE_INTEGER), 'Invalid revision.');
    ensure(sourceRevision === undefined || (typeof sourceRevision === 'string' && sourceRevision.length <= 128),
      'Invalid source revision.');
    return { action, client, revision, sourceRevision };
  }
  fields(body, 'commandId op input');
  const { commandId, op, input } = body;
  ensure(typeof commandId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(commandId), 'Invalid command ID.');
  ensure(typeof op === 'string' && input && typeof input === 'object' && !Array.isArray(input), 'Invalid command.');
  // Check the capability before even looking up a receipt. The owning module
  // still validates the complete payload and all current invariants in apply().
  const change = { op, input } as Change;
  if (client === 'roadmap') {
    ensure(shared.includes(op) && !Object.hasOwn(input, 'today'), denied, 403);
    if (change.op === 'inbox.resolve') {
      const decision = change.input.decision;
      ensure(decision?.kind !== 'makeReminder' && !(decision && Object.hasOwn(decision, 'today')), denied, 403);
    }
  }
  return { action, client, commandId, change };
}
