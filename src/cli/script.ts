/**
 * run: a script on a design from the command line (R25). The runtime is the program's own
 * (scripting/runtime.ts for a board, sheetRuntime.ts for a sheet), run in a context of its own
 * (node:vm) that is given the design as text and nothing of Node: no files, no network, no
 * process. What the script asked for is checked as the program checks it (scripting/outcome.ts)
 * before any of it is used.
 *
 * A context is not the sealed frame the program runs a script in: a script that sets out to
 * leave it can. The tool runs scripts the person at the keyboard chose to run, as Node would.
 */
import { checkedMessage } from '../scripting/outcome';
import { scriptRuntime, type ScriptFile, type ScriptOp, type Snapshot } from '../scripting/runtime';
import { SCRIPT_PARAMS, SCRIPT_TIMEOUT_MS } from '../scripting/sandbox';
import { sheetRuntime, type SheetSnapshot } from '../scripting/sheetRuntime';

interface Vm { createContext(o: object): object; runInContext(src: string, ctx: object, o?: { timeout?: number; filename?: string }): unknown }
function vm(): Vm {
  const m = (globalThis as { process?: { getBuiltinModule?(n: string): unknown } }).process?.getBuiltinModule?.('node:vm');
  if (!m) throw new Error('Scripts are run with Node 22 or later');
  return m as Vm;
}

export type ScriptRun = { type: 'done'; ops: ScriptOp[]; files: ScriptFile[]; log: string[] } | { type: 'error'; message: string; line: number | null; log: string[] };

const FILE = 'konium-script.js';
/** The script's own line in an error's text (its stack, or a syntax error's first line). */
function lineOf(offset: number, ...texts: (string | undefined)[]): number | null {
  for (const t of texts) for (const m of (t ?? '').matchAll(new RegExp(`${FILE.replace('.', '\\.')}:(\\d+)`, 'g'))) if (Number(m[1]) > offset) return Number(m[1]) - offset;
  return null;
}

/** Run a script on a snapshot of a board or a sheet; resolves when it ends, fails or runs too long. */
export async function runScriptCode(code: string, snapshot: Snapshot | SheetSnapshot, timeout = SCRIPT_TIMEOUT_MS): Promise<ScriptRun> {
  const sheet = snapshot.kind === 'sheet';
  const head = `"use strict";
const __run = (${(sheet ? sheetRuntime : scriptRuntime).toString()});
new Promise((__done) => { __run(JSON.parse(__snapshot), async function (${SCRIPT_PARAMS(sheet).join(', ')}) { const console = { log: print, info: print, warn: print, error: print, debug: print };
`;
  const offset = head.split('\n').length - 1;
  const src = `${head}${code}\n}, (m) => __done(JSON.stringify(m))); })`;
  const stopped = `Stopped after ${Math.round(timeout / 1000)} seconds (a script may run for ${Math.round(SCRIPT_TIMEOUT_MS / 1000)} at most)`;
  let text: string;
  try {
    // (the snapshot goes in as text and the answer comes back as text: no object of this side is handed to the script)
    const ran = vm().runInContext(src, vm().createContext({ __snapshot: JSON.stringify(snapshot) }), { timeout, filename: FILE }) as Promise<string>;
    let timer: ReturnType<typeof setTimeout> | undefined;
    text = await Promise.race([ran, new Promise<string>((_, no) => { timer = setTimeout(() => no(new Error(stopped)), timeout); })]).finally(() => clearTimeout(timer));
  } catch (e) {
    const err = e as Error & { code?: string };
    return { type: 'error', message: err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ? stopped : String(err.message ?? e), line: lineOf(offset, err.stack), log: [] };
  }
  let data: unknown;
  try { data = JSON.parse(String(text)); } catch { data = null; }
  const m = checkedMessage(data);
  if (!m || m.type === 'ready') return { type: 'error', message: 'The script sent back nothing that could be read', line: null, log: [] };
  if (m.type === 'done') return m;
  return { type: 'error', message: m.message, line: lineOf(offset, m.stack), log: m.log };
}
