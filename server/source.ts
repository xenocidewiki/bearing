import { once } from 'node:events';
import { request, type IncomingMessage } from 'node:http';
import { parseArgs } from 'node:util';
import { privateEntry, privateHome } from './database/home.ts';
import { Store } from './database/store.ts';
import { instant, type Operation } from './api/validate.ts';

// Read both lines through the pipe, never from argv, a URL or a config file.
async function send(source: string, operation: Operation) {
  const { socketPath } = privateHome();
  if (!privateEntry(socketPath, 'socket')) throw new Error('No private listener');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 43 + 1 + 8192) throw new Error('Input too large');
    chunks.push(chunk);
  }
  const input = Buffer.concat(chunks, size);
  const key = input.toString('utf8', 0, 43);
  if (!/^[a-zA-Z0-9_-]{43}$/.test(key) || input[43] !== 10) throw new Error('Expected key line');
  const body = input.subarray(44);
  const req = request({
    socketPath,
    agent: false,
    method: 'POST',
    path: `/v1/sources/${source}/${operation}`,
    headers: {
      Host: 'bearing.invalid',
      'X-Bearing-Key': key,
      'Content-Type': 'application/json',
      'Content-Length': body.length,
    },
    signal: AbortSignal.timeout(10000),
  });
  req.end(body);
  const [res] = (await once(req, 'response')) as [IncomingMessage];
  let result = '';
  for await (const part of res.setEncoding('utf8')) {
    result += part;
    if (result.length > 128) throw new Error('Unexpected response');
  }
  const receipt = /^\{"code":"([a-z_]+)"\}$/.exec(result);
  if (!receipt || !res.statusCode) throw new Error('Unexpected response');
  if (res.statusCode >= 400) process.exitCode = 1;
  return { status: res.statusCode, code: receipt[1] };
}

async function command() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      host: { type: 'string' },
      proposals: { type: 'boolean' },
      pickups: { type: 'boolean' },
      expires: { type: 'string' },
      confirm: { type: 'boolean' },
    },
  });
  const [action, arg, operation] = positionals;
  const count = action === 'list' ? 1 : action === 'send' ? 3 : 2;
  if (
    positionals.length !== count ||
    (arg !== undefined && action !== 'pair' && !/^src_[a-f0-9]{32}$/.test(arg)) ||
    (values.host !== undefined && action !== 'pair') ||
    (values.confirm ?? false) !== (action === 'purge') ||
    (values.pickups && (action !== 'pair' || values.proposals || values.host !== undefined)) ||
    ((values.proposals || values.expires !== undefined) && action !== 'pair' && action !== 'rotate') ||
    (values.expires !== undefined && !instant(values.expires))
  )
    throw new Error('Invalid arguments');
  if (action === 'send') {
    if (operation !== 'records' && operation !== 'proposals' && operation !== 'pickups') throw new Error('Invalid operation');
    return send(arg, operation);
  }
  const permissions = {
    proposals: values.proposals,
    expires: values.expires ? Date.parse(values.expires) : undefined,
  };
  const store = new Store();
  try {
    switch (action) {
      case 'list':
        return store.list();
      case 'pair':
        return store.pair(arg, { ...permissions, host: values.host, pickups: values.pickups });
      case 'rotate':
        return store.rotate(arg, permissions);
      case 'disable-proposals':
      case 'revoke':
      case 'purge':
        store.withdraw(arg, action);
        return { code: 'ok' };
      default:
        throw new Error('Unknown command');
    }
  } finally {
    store.close();
  }
}

try {
  process.stdout.write(JSON.stringify(await command()) + '\n');
} catch {
  process.stderr.write(
    `Source command failed. Check the private store, listener, permissions and arguments.\n` +
      `pair LABEL [--host HOST] [--proposals] [--expires INSTANT] | pair LABEL --pickups [--expires INSTANT]\n` +
      `list | rotate ID [--proposals] [--expires INSTANT] | disable-proposals ID | revoke ID | purge ID --confirm\n` +
      `send ID records|proposals|pickups (stdin: key line, then JSON)\n`,
  );
  process.exitCode = 1;
}
