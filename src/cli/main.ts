/**
 * The command-line tool's entry under Node: the disk and the two streams given to the commands
 * (run.ts), and the exit status set. Node's own modules are reached through the process, and
 * typed here in the little that is used: the project carries no Node type declarations.
 */
import { cli, parseArgs } from './run';
import { dirOf, type Io } from './io';
import { McpServer } from './mcp';

interface NodeFs {
  readFileSync(path: string): Uint8Array;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: Uint8Array | string): void;
  mkdirSync(path: string, options: { recursive: boolean }): void;
  existsSync(path: string): boolean;
  readdirSync(path: string): string[];
  statSync(path: string): { isDirectory(): boolean };
  realpathSync(path: string): string;
}
interface NodePath { resolve(...parts: string[]): string; dirname(p: string): string; basename(p: string): string; join(...parts: string[]): string }
interface NodeInput { setEncoding(e: 'utf8'): void; [Symbol.asyncIterator](): AsyncIterator<string> }
interface NodeStream { write(text: string, done?: () => void): boolean }
interface NodeProcess { argv: string[]; env: Record<string, string | undefined>; exit(code: number): never; stdin: NodeInput; stdout: NodeStream; stderr: NodeStream; versions: { node: string }; getBuiltinModule?: (id: string) => unknown }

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

/** A path as it really is: whole, its links followed; of what is not there yet, the part that is with the rest behind it. */
function real(path: string): string {
  const np = proc.getBuiltinModule!('node:path') as NodePath; let at = np.resolve(path); const rest: string[] = [];
  for (;;) {
    try { return np.join(fs.realpathSync(at), ...rest); } catch { const up = np.dirname(at); if (up === at) return np.resolve(path); rest.unshift(np.basename(at)); at = up; }
  }
}

/** mcp: the tool served to an agent, a message a line, until its input ends. Nothing but messages goes to standard output. */
async function serve(args: string[]): Promise<number> {
  const { words, opts } = parseArgs(args), read = (words.length > 1 ? words.slice(1) : ['.']).map((d) => real(d)), write = opts.write === undefined ? undefined : real(opts.write);
  for (const d of read) if (!io.isDir(d)) { proc.stderr.write(`${d}: no such folder\n`); return 2; }
  for (const k of ['log', 'info', 'debug', 'warn'] as const) console[k] = (...l: unknown[]) => { proc.stderr.write(`${l.map(String).join(' ')}\n`); };
  const server = new McpServer(io, { read, ...(write === undefined ? {} : { write }), real });
  proc.stderr.write(`Konium Designer, MCP server: reads in ${read.join(', ')}; ${write === undefined ? 'writes nothing' : `writes into ${write}`}\n`);
  proc.stdin.setEncoding('utf8'); let kept = '';
  const answer = async (line: string): Promise<void> => { const a = await server.line(line); if (a !== null) proc.stdout.write(`${a}\n`); };
  for await (const part of proc.stdin) { kept += part; for (let n = kept.indexOf('\n'); n >= 0; n = kept.indexOf('\n')) { const line = kept.slice(0, n); kept = kept.slice(n + 1); await answer(line); } }
  if (kept.trim()) await answer(kept);
  return 0;
}

// (the exit is made here, once what was said has gone out: a timer the program's notices leave would hold the process for seconds)
// (a ~ at the head of a folder's name is the home folder, also where no shell has made it that: the command prompt of Windows)
const home = proc.env.HOME ?? proc.env.USERPROFILE ?? '', args = proc.argv.slice(2).map((a) => (home && /^~([\\/]|$)/.test(a) ? home + a.slice(1) : a));
(args[0] === 'mcp' && !args.some((a) => a === '-h' || a === '--help') ? serve(args) : cli(args, io, notices, () => fs.readFileSync(proc.argv[1]!))).then(
  (code) => proc.stdout.write('', () => proc.stderr.write('', () => proc.exit(code))),
  (e) => { proc.stderr.write(`${(e as Error).stack ?? e}\n`, () => proc.exit(2)); },
);
