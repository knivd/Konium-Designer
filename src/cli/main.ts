/**
 * The command-line tool's entry under Node: the disk and the two streams given to the commands
 * (run.ts), and the exit status set. Node's own modules are reached through the process, and
 * typed here in the little that is used: the project carries no Node type declarations.
 */
import { cli } from './run';
import { dirOf, type Io } from './io';

interface NodeFs {
  readFileSync(path: string): Uint8Array;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: Uint8Array | string): void;
  mkdirSync(path: string, options: { recursive: boolean }): void;
  existsSync(path: string): boolean;
  readdirSync(path: string): string[];
  statSync(path: string): { isDirectory(): boolean };
}
interface NodeStream { write(text: string, done?: () => void): boolean }
interface NodeProcess { argv: string[]; exit(code: number): never; stdout: NodeStream; stderr: NodeStream; versions: { node: string }; getBuiltinModule?: (id: string) => unknown }

const proc = (globalThis as unknown as { process: NodeProcess }).process;
if (typeof proc?.getBuiltinModule !== 'function') {
  proc?.stderr.write(`Konium Designer's command-line tool needs Node 22 or later (this is ${proc?.versions.node ?? 'not Node'}).\n`);
  proc?.exit(2);
}
const fs = proc.getBuiltinModule!('node:fs') as NodeFs;

const io: Io = {
  read: (p) => fs.readFileSync(p),
  write(p, data) { fs.mkdirSync(dirOf(p), { recursive: true }); fs.writeFileSync(p, data); },
  exists: (p) => fs.existsSync(p),
  isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } },
  list: (d) => fs.readdirSync(d),
  out(line) { proc.stdout.write(`${line}\n`); },
  err(line) { proc.stderr.write(`${line}\n`); },
};

/** The licence and notices the built file carries at its end. */
function notices(): string {
  const self = fs.readFileSync(proc.argv[1]!, 'utf8');
  const at = self.lastIndexOf('/*! Third-party software and licence');
  return at < 0 ? '' : self.slice(self.indexOf('\n', at) + 1, self.lastIndexOf('*/')).trim();
}

// (the exit is made here, once what was said has gone out: a timer the program's notices leave would hold the process for seconds)
cli(proc.argv.slice(2), io, notices).then(
  (code) => proc.stdout.write('', () => proc.stderr.write('', () => proc.exit(code))),
  (e) => { proc.stderr.write(`${(e as Error).stack ?? e}\n`, () => proc.exit(2)); },
);
