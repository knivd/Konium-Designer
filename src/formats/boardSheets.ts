/** A board set beside its sheets, for importers whose files hold both: names by pins, and what differs. */
import { count } from '../core/words';
import type { CompiledProject } from '../model/compile';

/** The commonest of a list, what is missing left out. */
export function most(list: (string | undefined)[]): string | undefined {
  const n = new Map<string, number>();
  for (const x of list) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}
export const few = (l: string[]): string => `${l.slice(0, 4).join(', ')}${l.length > 4 ? ' …' : ''}`;

/** Where a board has not caught up with its sheets (or the other way about): parts on one of them only, and pins on another net. `known`: every pin on the sheets, where that is known. */
export function againstSheets(all: Map<string, string>, sheets: Map<string, string>, parts: Set<string>, known?: Set<string>): string[] {
  const out: string[] = [], refOf = (p: string) => p.slice(0, p.indexOf('.')), onBoard = new Set([...all.keys()].map(refOf)), board = known ? new Map([...all].filter(([p]) => known.has(p) || !parts.has(refOf(p)))) : all;
  const only = (a: Set<string>, b: Set<string>): string[] => [...a].filter((r) => !b.has(r));
  const extra = only(onBoard, parts), missing = only(parts, onBoard);
  if (extra.length) out.push(`${count(extra.length, 'part')} on the board only: ${few(extra)}`);
  if (missing.length) out.push(`${count(missing.length, 'part')} on the sheets only: ${few(missing)}`);
  // (a heat pad's vias, a mounting tab)
  const more = [...all].filter(([p, net]) => net && !board.has(p)).map(([p]) => p);
  if (more.length) out.push(`${count(more.length, 'pad')} on a net that ${more.length === 1 ? 'is' : 'are'} no pin on the sheets: ${few(more)}`);
  // Each of the board's nets is the sheets' net most of its pins are on, and no two are the same one
  const by = new Map<string, string[]>();
  for (const [pin, net] of board) if (net && parts.has(refOf(pin))) by.set(net, [...(by.get(net) ?? []), pin]);
  const taken = new Set<string>(), wrong: string[] = [];
  for (const pins of [...by.values()].sort((a, b) => b.length - a.length)) {
    const name = most(pins.map((p) => sheets.get(p)));
    // (a pin joined to nothing has a net of its own on the board)
    if (!name && pins.length < 2) continue;
    for (const p of pins) if (sheets.get(p) !== name || (name && taken.has(name)) || !name) wrong.push(p);
    if (name) taken.add(name);
  }
  for (const [pin, net] of board) if (!net && sheets.has(pin)) wrong.push(pin);
  if (wrong.length) out.push(`${count(wrong.length, 'pad')} on another net on the board than on the sheets: ${few(wrong)}`);
  return out;
}

/** The sheets compiled, their nets against the file's own: what is parted or joined that should not be, by its pins. */
export function againstNets({ nets }: Pick<CompiledProject, 'nets'>, expected: Set<string>[]): string[] {
  const got = new Map<string, number>(), want = new Map<string, number>(), out: string[] = [];
  nets.forEach((n, i) => { for (const p of n.pins) got.set(`${p.designator}-${p.pin}`.toUpperCase(), i); });
  expected.forEach((s, i) => { for (const p of s) want.set(p.toUpperCase(), i); });
  for (const s of expected) if (new Set([...s].map((p) => got.get(p.toUpperCase()) ?? -1)).size > 1) out.push(`${[...s].slice(0, 3).join(', ')} not all joined`);
  for (const n of nets) { const by = new Set(n.pins.map((p) => want.get(`${p.designator}-${p.pin}`.toUpperCase())).filter((x) => x !== undefined)); if (by.size > 1) out.push(`${n.pins.slice(0, 3).map((p) => `${p.designator}-${p.pin}`).join(', ')} joined`); }
  return out;
}
