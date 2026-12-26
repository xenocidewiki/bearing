import { createHmac, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Envelope } from '../record.ts';
import { apply } from '../personal/library.ts';
import { mergeSources } from '../personal/work.ts';
import {
  DecisionError, dateOf, emptyLibrary, ensure, fields, localContext, numberIn,
  type Change, type Context, type Entry, type Library, type Note, type Result,
} from '../personal/model.ts';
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

const collections = ['tasks', 'reminders', 'routines', 'occurrences', 'blocks', 'free', 'reviews'] as const;
type Collection = typeof collections[number];
type Table = Collection | 'captures' | 'decisions';

// A receipt is also the committed library revision. Source publication has its
// own independent token (the inbox ETag without quotes), never a write lock.
const librarySchema = `
  CREATE TABLE IF NOT EXISTS library_receipts (
    revision INTEGER PRIMARY KEY, command BLOB NOT NULL UNIQUE, digest BLOB NOT NULL, result TEXT NOT NULL
  ) STRICT;
  ${[...collections, 'captures', 'decisions'].map((name) => `
    CREATE TABLE IF NOT EXISTS library_${name} (id TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT;
  `).join('')}
`;

export function initializeLibrary(db: DatabaseSync, now: number) {
  db.exec(librarySchema);
  // The store's startup transaction runs before either client can read a task.
  db.prepare(`UPDATE library_tasks SET data = json_set(data, '$.waitingSince', ?)
    WHERE json_extract(data, '$.waiting') IS NOT NULL AND json_extract(data, '$.waitingSince') IS NULL`)
    .run(dateOf(new Date(now)));
}

function load(db: DatabaseSync, revision: number, client: Client, query: boolean, sources: Envelope[]) {
  const lib = emptyLibrary();
  lib.revision = revision;
  const notes = db.prepare(`SELECT d.data AS decision, c.data AS capture FROM library_decisions d
    LEFT JOIN library_captures c ON c.id = d.id ORDER BY d.rowid DESC`);
  for (const row of notes.iterate()) {
    const note = JSON.parse(row.decision as string);
    if (row.capture) Object.assign(note, JSON.parse(row.capture as string));
    lib.captures.push(note);
  }
  for (const name of collections) {
    if (query && client === 'roadmap' && name !== 'tasks') continue;
    const entries: Entry[] = lib[name];
    for (const row of db.prepare(`SELECT data FROM library_${name} ORDER BY rowid`).iterate())
      entries.push(JSON.parse(row.data as string));
  }
  mergeSources(lib, sources);
  if (client === 'roadmap') {
    // A note filed as a private cue is neither visible nor addressable by ID.
    lib.captures = lib.captures.filter((note) => note.result?.kind !== 'reminder');
    if (query) for (const task of lib.tasks) {
      delete task.today;
      delete task.later;
      task.postponed = [];
    }
  }
  return lib;
}

function save(db: DatabaseSync, table: Table, id: string, data: object) {
  db.prepare(`INSERT INTO library_${table} VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`)
    .run(id, JSON.stringify(data));
}

function saveNote(db: DatabaseSync, note: Note, op: Change['op']) {
  // Never copy imported content, even into the decided record. On the next
  // load mergeSources hydrates only still-open, same-generation observations.
  const { id, revision, source, result, deferred, review } = note;
  save(db, 'decisions', id, { id, revision, source, result, deferred, review });
  if (!source && op !== 'inbox.resolve') {
    const { received, title, description, link, via, due, minutes, context } = note;
    save(db, 'captures', id, { received, title, description, link, via, due, minutes, context });
  }
}

export class RecordConflict extends DecisionError {
  readonly ids: string[];

  constructor(message: string, id: string) {
    super(message, 409);
    this.ids = [id];
  }
}

function commit(db: DatabaseSync, lib: Library, change: Change, ctx: Context) {
  const versions = new Map<Collection, Map<string, number>>();
  for (const name of collections) {
    const entries = new Map<string, number>();
    for (const item of lib[name]) entries.set(item.id, item.revision);
    versions.set(name, entries);
  }
  let result: Result;
  try {
    result = apply(lib, change, ctx);
  } catch (error) {
    if (!(error instanceof DecisionError) || error.status !== 409) throw error;
    const { input } = change;
    const id = 'id' in input ? input.id : 'target' in input ? input.target?.id
      : 'replace' in input ? input.replace?.id : undefined;
    // Only echo known, authorized record IDs, never arbitrary input or a private cue.
    if (id && (lib.captures.some((note) => note.id === id) || versions.get('tasks')!.has(id) ||
      (ctx.client === 'bearing' && collections.some((name) => versions.get(name)!.has(id)))))
      throw new RecordConflict(error.message, id);
    throw error;
  }
  // Only explicit inbox actions persist a note, never incidental source overlays.
  if (result.captureId) saveNote(db, lib.captures.find((item) => item.id === result.captureId)!, change.op);
  for (const [name, previous] of versions) {
    for (const item of lib[name]) {
      if (previous.get(item.id) !== item.revision) save(db, name, item.id, item);
      previous.delete(item.id);
    }
    if (previous.size) {
      const remove = db.prepare(`DELETE FROM library_${name} WHERE id = ?`);
      for (const id of previous.keys()) remove.run(id);
    }
  }
  return result;
}

// The decoder allows only exact safe integers and Unicode scalar strings.
// Sort object members recursively; arrays (notably ordered blocks) stay ordered.
function canonical(value: unknown, depth = 0): string {
  ensure(depth <= 16, 'Command is too deeply nested.');
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((item) => canonical(item, depth + 1)).join(',') + ']';
  const obj = value as Record<string, unknown>;
  return '{' + Object.keys(obj).sort().map((key) => JSON.stringify(key) + ':' + canonical(obj[key], depth + 1)).join(',') + '}';
}

/** Called under Store's BEGIN IMMEDIATE, including the fresh source read and the receipt insert. */
export function executeLibrary(db: DatabaseSync, secret: Buffer, request: LibraryRequest, now: number,
  sourceRevision: string, envelopes: () => Envelope[]) {
  const { client } = request;
  const revision = db.prepare('SELECT COALESCE(MAX(revision), 0) AS revision FROM library_receipts').get()!.revision as number;
  if (request.action === 'query') {
    if (request.revision === revision && request.sourceRevision === sourceRevision) return;
    return { revision, sourceRevision, data: load(db, revision, client, true, envelopes()) };
  }
  const { commandId, change } = request;
  const key = createHmac('sha256', secret).update('library/id:').update(commandId).digest();
  const digest = createHmac('sha256', secret).update('library/body:').update(canonical(change)).digest();
  const old = db.prepare('SELECT revision, digest, result FROM library_receipts WHERE command = ?').get(key);
  if (old) {
    ensure(timingSafeEqual(digest, old.digest as Uint8Array), 'Command ID already used for another change.', 409);
    return { commandId, revision: old.revision as number, result: JSON.parse(old.result as string) as Result };
  }
  const lib = load(db, revision, client, false, envelopes());
  const result = commit(db, lib, change, localContext(new Date(now), client));
  db.prepare('INSERT INTO library_receipts VALUES (?, ?, ?, ?)').run(lib.revision, key, digest, JSON.stringify(result));
  return { commandId, revision: lib.revision, result };
}
