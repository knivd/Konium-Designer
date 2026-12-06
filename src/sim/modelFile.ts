/**
 * A model file of many models (a maker's .lib): what it defines, and one model taken out of it
 * with what that model needs.
 *
 * The desktop software's own convention is a file for each model, called after it (<name>.mdl
 * with one .MODEL, <name>.ckt with one .SUBCKT). Makers publish libraries: one file with tens or
 * hundreds of models and subcircuits, some of them built on others in the same file. A part can
 * name such a file and the model in it (sim/adNetlist.ts); the netlist then carries that model
 * alone, with the subcircuits and models it calls and the file's own .param and .func lines, and
 * not the whole library.
 */

export interface Defined { card: 'model' | 'subckt'; name: string; /** A .MODEL's type (D, NPN, NMOS, VDMOS …); '' for a subcircuit. */ type: string; /** A subcircuit's pins, in order. */ pins: string[] }

/** The file's lines as cards: a line with its continuations (+). Comment lines and blank lines stand alone. */
function cards(text: string): string[][] {
  const out: string[][] = [];
  /** The last card that is not a comment or a blank line: a continuation belongs to it, comments between or not. */
  let last = -1;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\+/.test(line) && last >= 0) { out[last]!.push(line); continue; }
    out.push([line]);
    if (!/^\s*(\*|$)/.test(line)) last = out.length - 1;
  }
  return out;
}

const head = (card: string[]) => card.map((l, i) => (i ? l.replace(/^\s*\+/, ' ') : l)).join(' ');

/** The models and subcircuits a file defines at its top level, in the file's order. */
export function definedIn(text: string): Defined[] {
  const out: Defined[] = [];
  let depth = 0;
  for (const card of cards(text)) {
    const h = head(card).trim();
    if (/^\.subckt\b/i.test(h)) {
      if (depth++ === 0) {
        const toks = h.split(/\s+/).slice(1);
        const stop = toks.findIndex((t, i) => i > 0 && (/^params:$/i.test(t) || t.includes('=')));
        out.push({ card: 'subckt', name: toks[0] ?? '', type: '', pins: toks.slice(1, stop < 0 ? undefined : stop) });
      }
    } else if (/^\.ends\b/i.test(h)) depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const m = /^\.model\s+(\S+)\s+(?:ako:\S+\s+)?([A-Za-z]+)/i.exec(h.replace(/\(/g, ' ('));
      if (m) out.push({ card: 'model', name: m[1]!, type: m[2]!.toUpperCase(), pins: [] });
    }
  }
  return out;
}

/**
 * One model or subcircuit out of a file, with the others of the file it calls (and those they
 * call), in the file's order, after the file's top-level .param and .func lines. Null: the file
 * has none of that name.
 */
export function extractModel(text: string, name: string): string | null {
  interface Block { name: string; lines: string[]; words: Set<string> }
  const blocks: Block[] = [], always: string[] = [];
  let open: Block | null = null, depth = 0;
  const words = (lines: string[]) => new Set(lines.filter((l) => !/^\s*\*/.test(l)).join(' ').toLowerCase().split(/[\s=,(){}]+/));
  for (const card of cards(text)) {
    const h = head(card).trim();
    if (/^\.subckt\b/i.test(h)) {
      if (depth++ === 0) open = { name: (h.split(/\s+/)[1] ?? '').toLowerCase(), lines: [], words: new Set() };
      open!.lines.push(...card);
    } else if (/^\.ends\b/i.test(h)) {
      if (!open) continue;
      open.lines.push(...card);
      if (--depth <= 0) { depth = 0; open.words = words(open.lines); blocks.push(open); open = null; }
    } else if (open) open.lines.push(...card);
    else if (/^\.model\b/i.test(h)) blocks.push({ name: (h.split(/[\s(]+/)[1] ?? '').toLowerCase(), lines: card, words: words(card) });
    else if (/^\.(param|func)\b/i.test(h)) always.push(...card);
  }
  const want = name.trim().toLowerCase();
  const first = blocks.find((b) => b.name === want);
  if (!first) return null;
  const taken = new Set<Block>([first]);
  const names = new Map<string, Block>();
  for (const b of blocks) if (!names.has(b.name)) names.set(b.name, b);
  const queue = [first];
  while (queue.length) {
    const b = queue.pop()!;
    for (const w of b.words) {
      const other = names.get(w);
      if (other && !taken.has(other)) { taken.add(other); queue.push(other); }
    }
  }
  return [...always, ...blocks.filter((b) => taken.has(b)).flatMap((b) => b.lines)].join('\n') + '\n';
}

/** A model's file name that is a library to take the model out of: any file but one called <name>.mdl or <name>.ckt. */
export const isLibraryFile = (fileName: string): boolean => /\.[A-Za-z0-9]+$/.test(fileName) && !/\.(mdl|ckt)$/i.test(fileName);
