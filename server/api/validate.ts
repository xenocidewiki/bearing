import type { Pickup, SourceRecord, Suggestion } from '../../common/models/record.ts';

export type Operation = 'records' | 'proposals' | 'pickups';
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// JSON.parse rounds before validation. Check that the original decimal really
// represents a whole number, including exponent notation and underflow to zero.
function exactInteger(token: string): boolean {
  if (!Number.isSafeInteger(Number(token))) return false;
  const [mantissa, exponent = '0'] = token.split(/[eE]/);
  const digits = mantissa.replace('.', '');
  if (!/[1-9]/.test(digits)) return true;
  const fraction = mantissa.split('.')[1]?.length ?? 0;
  return fraction - Number(exponent) <= /0*$/.exec(digits)![0].length;
}

export function decode(bytes: Uint8Array): unknown {
  const input = utf8.decode(bytes);
  let members = -1; // The reviver also visits a synthetic root property.
  const result: unknown = JSON.parse(input, function (this: unknown, key: string, value: unknown) {
    if (!Array.isArray(this)) members++;
    if (/\p{Cs}/u.test(key) || (typeof value === 'string' && /\p{Cs}/u.test(value))) throw new SyntaxError();
    return value;
  });
  // In valid JSON every colon outside a string is one object member. A lost
  // member means a duplicate, including escaped names and nested duplicates.
  let exact = true;
  for (const [token] of input.matchAll(/"(?:[^"\\]|\\.)*"|:|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
    if (token === ':') members--;
    else if (token[0] !== '"' && !exactInteger(token)) exact = false;
  }
  if (members !== 0) throw new SyntaxError();
  return exact ? result : null;
}

export function plain(value: unknown, limit = 200, multiline = false): value is string {
  if (
    typeof value !== 'string' ||
    !/\S/.test(value) ||
    /[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u.test(value)
  )
    return false;
  if (multiline ? /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(value) : /\p{Cc}/u.test(value)) return false;
  if (value.length <= limit) return true;
  // Count Unicode code points rather than UTF-16 units without copying the text.
  let count = 0;
  for (let i = 0; i < value.length; i += value.codePointAt(i)! > 0xffff ? 2 : 1) {
    if (++count > limit) return false;
  }
  return true;
}

function day(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

export function instant(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    day(value.slice(0, 10)) &&
    !value.endsWith('-00:00') &&
    /^.{10}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

export function validHost(host: string): boolean {
  return (
    host.length <= 253 &&
    host.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) &&
    URL.canParse(`https://${host}`) &&
    new URL(`https://${host}`).hostname === host
  );
}

function link(value: unknown, host: string | null): boolean {
  if (!host || typeof value !== 'string' || value.length > 1024) return false;
  const match = /^https:\/\/([A-Za-z0-9.-]+)(\/[A-Za-z0-9._~/-]*)?$/.exec(value);
  return (
    !!match &&
    match[1].toLowerCase() === host &&
    !/\/\.{1,2}(?:\/|$)/.test(value) &&
    new URL(value).hostname === host
  );
}

function integer(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

type Fields = Record<string, unknown>;
const openFields: Record<keyof SourceRecord, true> = {
  externalId: true,
  version: true,
  lifecycle: true,
  title: true,
  description: true,
  link: true,
  scheduledDate: true,
  deadline: true,
  dueAt: true,
  importance: true,
  estimateMinutes: true,
  context: true,
  order: true,
};
const offerFields: Record<keyof Suggestion, true> = {
  externalId: true,
  version: true,
  intent: true,
  issuedAt: true,
  action: true,
};

function record(obj: Fields, host: string | null): boolean {
  if (obj.lifecycle === 'completed' || obj.lifecycle === 'deleted') return Object.keys(obj).length === 3;
  return (
    obj.lifecycle === 'open' &&
    Object.keys(obj).every((key) => Object.hasOwn(openFields, key)) &&
    plain(obj.title) &&
    (obj.description === undefined || plain(obj.description, 2000, true)) &&
    (obj.context === undefined || plain(obj.context, 120)) &&
    (obj.link === undefined || link(obj.link, host)) &&
    (obj.scheduledDate === undefined || day(obj.scheduledDate)) &&
    (obj.deadline === undefined || (obj.dueAt === undefined && day(obj.deadline))) &&
    (obj.dueAt === undefined || instant(obj.dueAt)) &&
    (obj.importance === undefined ||
      obj.importance === 'high' ||
      obj.importance === 'normal' ||
      obj.importance === 'low') &&
    (obj.estimateMinutes === undefined || integer(obj.estimateMinutes, 1, 10080)) &&
    (obj.order === undefined || integer(obj.order, 0, 2147483647))
  );
}

function proposal(obj: Fields): boolean {
  return (
    Object.keys(obj).every((key) => Object.hasOwn(offerFields, key)) &&
    (obj.intent === 'suggest' || obj.intent === 'start') &&
    instant(obj.issuedAt) &&
    (obj.action === undefined || plain(obj.action))
  );
}

export function parse(
  operation: Operation,
  bytes: Uint8Array,
  host: string | null,
): SourceRecord | Suggestion | Pickup | 'malformed' | 'invalid_record' {
  let value: unknown;
  try {
    value = decode(bytes);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError)
      return 'malformed';
    throw error;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return 'invalid_record';
  const obj = value as Fields;
  if (!integer(obj.version, 1, Number.MAX_SAFE_INTEGER)) return 'invalid_record';
  if (operation === 'pickups') {
    return Object.keys(obj).length === 3 && (obj.event === 'self-claim' || obj.event === 'withdrawn') && instant(obj.issuedAt)
      ? value as Pickup : 'invalid_record';
  }
  if (typeof obj.externalId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(obj.externalId))
    return 'invalid_record';
  if (operation === 'records') return record(obj, host) ? (value as SourceRecord) : 'invalid_record';
  return proposal(obj) ? (value as Suggestion) : 'invalid_record';
}
