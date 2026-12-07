/**
 * What the command-line tool asks of the machine it runs on: files, and two streams to write to.
 * The commands take this and nothing else of the machine, so they run the same over a disk
 * (main.ts, under Node) and over files held in memory (the tests).
 *
 * Paths are taken as they are given, with either separator, and joined with '/': Windows takes
 * both.
 */
export interface Io {
  read(path: string): Uint8Array;
  /** Write a file, making the folders it is in. */
  write(path: string, data: Uint8Array | string): void;
  exists(path: string): boolean;
  isDir(path: string): boolean;
  /** The names in a folder (files and folders). */
  list(dir: string): string[];
  /** A line of standard output, and one of standard error. */
  out(line: string): void;
  err(line: string): void;
}

export const baseOf = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p;
export const stemOf = (p: string): string => baseOf(p).replace(/\.[^.]+$/, '');
export const extOf = (p: string): string => (/\.([^.\\/]+)$/.exec(baseOf(p))?.[1] ?? '').toLowerCase();
export function dirOf(p: string): string {
  const s = p.replace(/[\\/]+$/, '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i < 0 ? '.' : i === 0 ? s.slice(0, 1) : s.slice(0, i);
}
export const joinPath = (...parts: string[]): string => parts.filter((x) => x && x !== '.').reduce((a, b) => (a ? `${a.replace(/[\\/]+$/, '')}/${b.replace(/^[\\/]+/, '')}` : b), '') || '.';

/** Files held in memory: what the tests give a command, and where they look at what it wrote and said. */
export function memoryIo(given: Record<string, Uint8Array | string> = {}): Io & { files: Map<string, Uint8Array>; said: string[]; errors: string[] } {
  const enc = new TextEncoder();
  const key = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').replace(/^\.\//, '');
  const files = new Map<string, Uint8Array>(Object.entries(given).map(([k, v]) => [key(k), typeof v === 'string' ? enc.encode(v) : v]));
  const said: string[] = [], errors: string[] = [];
  const under = (dir: string) => { const d = key(dir); return d === '.' || d === '' ? '' : `${d}/`; };
  return {
    files, said, errors,
    read(p) { const b = files.get(key(p)); if (!b) throw new Error(`${p}: no such file`); return b; },
    write(p, data) { files.set(key(p), typeof data === 'string' ? enc.encode(data) : data); },
    exists(p) { const k = key(p); return files.has(k) || [...files.keys()].some((f) => f.startsWith(`${k}/`)); },
    isDir(p) { const k = key(p); return !files.has(k) && (k === '.' || [...files.keys()].some((f) => f.startsWith(`${k}/`))); },
    list(dir) { const pre = under(dir); return [...new Set([...files.keys()].filter((f) => f.startsWith(pre)).map((f) => f.slice(pre.length).split('/')[0]!))]; },
    out(line) { said.push(line); },
    err(line) { errors.push(line); },
  };
}
