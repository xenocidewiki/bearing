import { lookup } from 'node:dns/promises';
import { existsSync, readFileSync, statfsSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { isIPv4 } from 'node:net';
import { networkInterfaces, release } from 'node:os';
import { privateEntry } from '../database/home.ts';

export interface Bridge {
  address: string;
  gateways: ReadonlySet<string>;
}

function privateIPv4(address: string) {
  return isIPv4(address) && /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(address);
}

// Docker publishes only on host loopback, but the connection inside its Linux
// namespace arrives from the bridge gateway (on Desktop, sometimes the VM).
// Never infer trust from a subnet, a client-supplied header or a host alias.
export async function dockerBridge(): Promise<Bridge> {
  if (process.platform !== 'linux' || !existsSync('/.dockerenv') || process.getuid!() !== 1000 ||
      process.env.BEARING_HOME !== '/var/lib/bearing' || !privateEntry('/run/bearing', 'directory') ||
      statfsSync('/run/bearing').type !== 0x01021994 /* TMPFS_MAGIC */)
    throw new Error('Expected a private Docker runtime');

  const interfaces = networkInterfaces();
  const addresses = interfaces.eth0?.filter(({ family }) => family === 'IPv4');
  if (Object.keys(interfaces).some(name => name !== 'lo' && name !== 'eth0') ||
      addresses?.length !== 1 || !privateIPv4(addresses[0].address))
    throw new Error('Expected one Docker bridge');

  // Linux exposes IPv4 gateways in native byte order (little-endian on
  // the supported Docker platforms). Compose allocates a subnet per project.
  const routes = readFileSync('/proc/net/route', 'ascii').trim().split('\n')
    .map(line => line.split(/\s+/)).filter(([, destination]) => destination === '00000000');
  if (routes.length !== 1 || routes[0][0] !== 'eth0' || !/^[\da-f]{8}$/i.test(routes[0][2]))
    throw new Error('Expected one Docker gateway');
  const gateway = Buffer.from(routes[0][2], 'hex').reverse().join('.');
  if (!privateIPv4(gateway)) throw new Error('Expected a private Docker gateway');
  const gateways = new Set([gateway]);
  if (release().includes('linuxkit')) {
    const desktop = await lookup('gateway.docker.internal', { family: 4 });
    if (!privateIPv4(desktop.address)) throw new Error('Expected a private Desktop gateway');
    gateways.add(desktop.address);
  }
  return { address: addresses[0].address, gateways };
}

export function validMetadata(req: IncomingMessage) {
  return req.httpVersion === '1.1' &&
    !Object.values(req.headersDistinct).some(values => values && values.length > 1) &&
    !Object.keys(req.headers).some(name => /^(?:proxy-|x-forwarded-|forwarded$|via$|upgrade$|trailer$)/.test(name));
}

export function localHost(req: IncomingMessage, bridge?: Bridge) {
  const { localAddress, remoteAddress, localPort } = req.socket;
  const host = `127.0.0.1:${localPort}`;
  if (req.headers.host !== host || !remoteAddress) return;
  if (localAddress === '127.0.0.1' && remoteAddress === '127.0.0.1') return host;
  if (bridge && localAddress === bridge.address && bridge.gateways.has(remoteAddress)) return host;
}
