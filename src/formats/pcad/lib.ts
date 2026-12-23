/**
 * P-CAD's libraries (.lib, binary; .lia, text) as a schematic library of the components, their gates as units,
 * and a PCB library of the patterns. A component's pads are its pattern's by their order: where its pins have
 * other numbers than the pattern's pads, the component has a pin map.
 */
import type { FootprintDef } from '../altium/pcblib';
import { all, one, parsePcad, PcadText, symbolOf, word } from './ascii';
import { newBoard } from './board';
import { readPcadLibrary, type PcLibrary } from './libbinary';
import { MIL, type PcDesign, type PcSheet } from './model';
import { boardOf } from './pcbascii';
import { convertPcadPcb } from './pcb';
import { convertPcadSch } from './sch';

/** A library's text. */
export function readPcadAsciiLibrary(text: string): PcLibrary {
  const root = parsePcad(text), t = new PcadText(root), lib = one(root, 'library'), program = one(one(root, 'asciiheader'), 'program');
  if (!lib || one(root, 'schematicdesign') || one(root, 'pcbdesign')) throw new Error('a design, not a library');
  const out: PcLibrary = { program: `${word(program)} ${word(program, 1)}`.trim() || 'P-CAD library', styles: new Map(), symbols: new Map(), comps: new Map(), patterns: newBoard(''), skipped: new Map() };
  t.styles(lib, out.styles); t.comps(lib, out.comps);
  for (const s of all(lib, 'symboldef')) out.symbols.set(word(s), symbolOf(t, s));
  out.patterns = boardOf(root, true);
  out.skipped = out.patterns.skipped;
  return out;
}
export const readLibrary = (bytes: Uint8Array, binary: boolean, text: () => string): PcLibrary => (binary ? readPcadLibrary(bytes) : readPcadAsciiLibrary(text()));

export interface PcadLib { symbols?: Uint8Array; footprints: FootprintDef[]; parts: number; warnings: string[]; notes: string[] }
export function convertPcadLib(l: PcLibrary, stem: string): PcadLib {
  const warnings: string[] = [], notes: string[] = [];
  /* ── the patterns, laid out on a board of their own ── */
  const step = 10_000 * MIL, padsOf = new Map(l.patterns.parts.map((p) => { const names: string[] = []; p.pads.forEach((q, i) => { names[(q.num || i + 1) - 1] = q.des; }); return [p.pattern.toUpperCase(), names]; }));
  l.patterns.parts.forEach((p, i) => {
    const dx = (i % 20) * step, dy = -Math.floor(i / 20) * step, go = <T extends { x: number; y: number }>(q: T): T => ({ ...q, x: q.x + dx, y: q.y + dy });
    p.ref = `U${i + 1}`;
    p.at = go(p.at);
    p.pads = p.pads.map((q) => ({ ...q, at: go(q.at) })); p.vias = p.vias.map((q) => ({ ...q, at: go(q.at) })); p.keepouts = p.keepouts.map((k) => ({ ...k, pts: k.pts.map(go) })); p.attrs = p.attrs.map((a) => ({ ...a, at: go(a.at) }));
    p.items = p.items.map((it) => { const w = it.what; switch (w.kind) { case 'line': return { ...it, what: { ...w, a: go(w.a), b: go(w.b) } }; case 'poly': return { ...it, what: { ...w, pts: w.pts.map(go) } }; case 'text': case 'field': return { ...it, what: { ...w, text: { ...w.text, at: go(w.text.at) } } }; default: return { ...it, what: { ...w, at: go(w.at) } }; } });
  });
  let footprints: FootprintDef[] = [];
  if (l.patterns.parts.length) { const r = convertPcadPcb(l.patterns, stem); footprints = r.footprints; warnings.push(...r.warnings.filter((w) => !/outline|board shape|plane/.test(w))); notes.push(...r.notes); }

  /* ── the components, each of their gates put down once; a symbol of no component is one of its own ── */
  const used = new Set([...l.comps.values()].flatMap((c) => c.symbols.map((s) => s.name))), comps = new Map(l.comps), symbols = new Map([...l.symbols].map(([n, s]) => [n, { pins: s.pins, shapes: s.shapes }]));
  for (const [name, s] of l.symbols) if (!used.has(name) && !comps.has(name)) comps.set(name, { name, prefix: '', kind: 'normal', parts: 1, pins: s.pins.map((p) => ({ des: p.number || p.own || String(p.num), name: p.name || p.ownName || '', part: 1, sym: p.num, type: 0 })), symbols: [{ part: 1, name }], pattern: '', pads: [], attrs: [] });
  const sheet: PcSheet = { name: 'Library', shapes: [], symbols: [], junctions: [], wires: [], ports: [], entries: [] }, d: PcDesign = { ...(l.tool ? { tool: l.tool } : {}), kind: 'sch', program: l.program, styles: l.styles, comps, insts: new Map(), symbols, sheets: [sheet], size: { w: 0, h: 0 }, nets: [], fields: new Map(), skipped: new Map() };
  let bare = 0;
  [...comps.values()].forEach((c, i) => {
    const gates = c.symbols.filter((s) => l.symbols.has(s.name));
    if (!gates.length) { bare++; return; }
    // (a supply is a component here, not a port)
    if (c.kind === 'power') comps.set(c.name, { ...c, kind: 'normal' });
    const ref = `${c.prefix || 'U'}${i + 1}`;
    d.insts.set(ref, { ref, comp: c.name, value: '', pattern: c.pattern, attrs: c.attrs });
    for (const s of gates) sheet.symbols.push({ name: s.name, ref, part: s.part, at: { x: (i % 40) * step, y: -Math.floor(i / 40) * step }, turn: 0, flip: false, attrs: l.symbols.get(s.name)!.attrs });
  });
  if (bare) notes.push(`${bare} of its components ${bare === 1 ? 'has' : 'have'} no symbol in it: left out`);
  if (l.skipped.size) warnings.push(`Left out, not known here: ${[...l.skipped].map(([k, n]) => `${k} (${n})`).slice(0, 6).join(', ')}`);
  if (!sheet.symbols.length) return { footprints, parts: 0, warnings, notes };
  const c = convertPcadSch(d, stem, `${stem}.PcbLib`, (p) => padsOf.get(p.toUpperCase()));
  return { symbols: c.library, footprints, parts: c.stats.symbols, warnings: [...warnings, ...c.warnings], notes };
}
