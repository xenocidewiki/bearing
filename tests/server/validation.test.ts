import assert from 'node:assert/strict';
import test from 'node:test';
import { parse, validHost } from '../../server/api/validate.ts';

const base = { externalId: 'x.1:_-', version: 1, lifecycle: 'open', title: 'Review' };
const host = 'tasks.example';
function record(values: object, approved: string | null = host) {
  return parse('records', Buffer.from(JSON.stringify({ ...base, ...values })), approved);
}

test('preserves multiline details, literal text, valid dates, and boundary values', () => {
  const values = {
    version: Number.MAX_SAFE_INTEGER,
    title: '𐀀'.repeat(200),
    description: 'a\n\t'.padEnd(2000, 'b'),
    context: 'c'.repeat(120),
    link: 'https://tasks.example/item/id.12/~v1',
    order: 0,
    estimateMinutes: 10080,
    scheduledDate: '2024-02-29',
    dueAt: '2026-01-31T00:00:00-05:30',
    importance: 'low',
  };
  assert.deepEqual(record(values), { ...base, ...values });
  for (const field of [
    { version: 0 },
    { version: Number.MAX_SAFE_INTEGER + 1 },
    { version: '1' },
    { estimateMinutes: null },
    { estimateMinutes: 10081 },
    { order: 2147483648 },
    { order: -1 },
    { context: 'c'.repeat(121) },
    { title: '𐀀'.repeat(201) },
    { title: '\u0085' },
    { title: 'a\nb' },
    { title: ' \t ' },
    { title: null },
    { externalId: 'a/b' },
    { externalId: 'x'.repeat(129) },
    { lifecycle: 'deleted' },
    { importance: 'urgent' },
    { notes: 'private' },
    { source: 'fake' },
    { accepted: true },
    { constructor: 'x' },
    { ['__proto__']: {} },
    { scheduledDate: '2025-02-29' },
    { deadline: '2024-06-31' },
    { dueAt: '2024-03-01T00:00:00Z', deadline: '2024-03-01' },
  ])
    assert.equal(record(field), 'invalid_record', JSON.stringify(field));
  for (const description of [
    '',
    ' \n\t',
    'a'.repeat(2001),
    'a\r\nb',
    'x\u200d',
    'x\u202e',
    'x\u2066',
    'x\ufeff',
    'x\u00ad',
  ]) {
    assert.equal(record({ description }), 'invalid_record');
  }
  for (const dueAt of [
    '2024-02-30T00:00:00Z',
    '2024-01-01T24:00:00Z',
    '2024-01-01T00:00:60Z',
    '2024-01-01T12:23:45-00:00',
    '2024-01-01T12:23:45+24:00',
    '2024-01-01T12:23:45',
    '2024-01-01T12:23:45.123Z',
  ]) {
    assert.equal(record({ dueAt }), 'invalid_record', dueAt);
  }
});

test('link authority cannot be changed by the sender or URL normalization', () => {
  assert.equal(validHost(host), true);
  for (const bad of [
    '*',
    '127.1',
    'tasks.example.',
    'tasks..example',
    'user@tasks.example',
    'https://tasks.example',
    'x:443',
  ]) {
    assert.equal(validHost(bad), false, bad);
  }
  assert.equal(record({ link: 'https://tasks.example' }, null), 'invalid_record');
  for (const link of [
    'http://tasks.example',
    'https://tasks.example.net/',
    'https://tasks.example:443/',
    'https://user@tasks.example',
    'https://tasks.example@other.invalid',
    'https://tasks.example/%2e',
    'https://tasks.example/a/../b',
    'https://tasks.example/.',
    'https://tasks.example/x#id',
    'https://tasks.example/?token=secret',
    'https://tasks.example/\\other.invalid',
    'https://tasks.example/' + 'a'.repeat(1024),
  ]) {
    assert.equal(record({ link }), 'invalid_record', link);
  }
});

test('rejects ambiguous bytes, escaped duplicates, unpaired surrogates and rounded numbers', () => {
  const start = '{"externalId":"a","lifecycle":"open","title":"text: \\"version\\": 2",';
  for (const raw of [
    '{',
    '\ufeff{}',
    '[]{}',
    '{"x":"\\ud800"}',
    '{"\\udfff":1}',
    start + '"version":1,"\\u0076ersion":1}',
    '{"nested":[{"a":1,"a":2}]}',
  ]) {
    assert.equal(parse('records', Buffer.from(raw), null), 'malformed', raw);
  }
  assert.equal(parse('records', Buffer.from([0xc0, 0xaf]), null), 'malformed');
  for (const raw of [
    'null',
    '[]',
    '{}',
    start + '"version":1.0000000000000001}',
    start + '"version":9007199254740990.5}',
    start + '"version":1,"order":1e-400}',
    start + '"version":1e999}',
  ]) {
    assert.equal(parse('records', Buffer.from(raw), null), 'invalid_record', raw);
  }
  assert.deepEqual(parse('records', Buffer.from(start + '"version":100.00e-2}'), null), {
    externalId: 'a',
    lifecycle: 'open',
    title: 'text: "version": 2',
    version: 1,
  });
});

test('proposal schema admits only a quiet offer tied to an exact identity and instant', () => {
  const offer = { externalId: 'a', version: 1, issuedAt: '2026-12-22T12:30:00Z', intent: 'start' };
  assert.deepEqual(parse('proposals', Buffer.from(JSON.stringify(offer)), null), offer);
  for (const field of [
    { issuedAt: undefined },
    { intent: 'begin' },
    { action: 'x\ty' },
    { duration: 30 },
    { action: null },
  ]) {
    assert.equal(
      parse('proposals', Buffer.from(JSON.stringify({ ...offer, ...field })), null),
      'invalid_record',
    );
  }
});
