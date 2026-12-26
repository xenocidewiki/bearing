import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';

export function privateEntry(path: string, type: 'file' | 'socket' | 'directory') {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return undefined;
  const directory = type === 'directory';
  if (
    entry.uid !== process.getuid!() ||
    (entry.mode & 0o7777) !== (directory ? 0o700 : 0o600) ||
    (!directory && entry.nlink !== 1) ||
    !(directory ? entry.isDirectory() : type === 'socket' ? entry.isSocket() : entry.isFile())
  ) {
    throw new Error('Unsafe private entry');
  }
  return entry;
}

export function privateHome(path = process.env.BEARING_HOME ?? join(homedir(), '.bearing')) {
  if (!process.getuid || !isAbsolute(path) || path !== resolve(path) || path.includes('\0'))
    throw new Error('Unsafe home');
  // A safe leaf under a replaceable ancestor would not protect the socket.
  // Allow system sticky directories such as /private/tmp, but no aliases.
  const parent = dirname(path);
  if (realpathSync.native(parent) !== parent) throw new Error('Noncanonical parent');
  for (let current = parent; ; current = dirname(current)) {
    const stat = lstatSync(current);
    if (
      !stat.isDirectory() ||
      (stat.uid !== process.getuid() && stat.uid !== 0) ||
      (stat.mode & 0o022 && !(stat.mode & 0o1000))
    )
      throw new Error('Unsafe parent');
    if (current === dirname(current)) break;
  }
  const socketPath = join(path, 'intake.sock');
  if (Buffer.byteLength(socketPath) > 103) throw new Error('Socket path too long');
  if (!privateEntry(path, 'directory')) {
    mkdirSync(path, { mode: 0o700 });
    privateEntry(path, 'directory');
  }
  return { path, socketPath };
}
