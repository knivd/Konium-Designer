/**
 * CADSTAR's libraries: symbols (.csa) and footprints (.cpa) as archives, and parts (.lib), lines of text that
 * say which symbols and which footprint a part has and how its pins go. A part's line begins with a point;
 * its footprint, its particulars (each with a sign before it) and its symbols with their pins follow.
 */
import { newBoard } from '../pcad/board';
import type { PcLibrary } from '../pcad/libbinary';
import type { PcComp } from '../pcad/model';
import { Archive, nameOf, parseCadstar, word, type CsNode } from './read';
import { readCpa } from './pcb';
import { CADSTAR, symbolOf } from './sch';

/** A name as a line has it: in quotes or not, its other name in brackets after it. */
const names = (s: string): string => { const m = /^\s*(?:"([^"]*)"|([^(]*?))\s*(?:\(\s*"?([^")]*)"?\s*\))?\s*$/.exec(s); return m ? nameOf(m[1] ?? m[2] ?? '', m[3] ?? '') : s.trim(); };
/** Pins' types by their letters, as model.ts counts them. */
const TYPES: Record<string, number> = { U: 1, I: 2, N: 3, Q: 3, Y: 5, P: 10, G: 10, T: 4, TI: 2, TD: 9 };
const PIN = /^(\w+)\.(\d+)(?:!([A-Z]+))?(?::\d+)?$/i;

/** Whether text is a parts library: said in its first line, or a part's line and one that is not a command after it. */
export function isCadstarParts(head: string): boolean {
  if (/^\s*#\s*FORMAT\s+\d+/i.test(head)) return true;
  const l = head.split(/\r?\n/).filter((x) => x.trim()), i = l.findIndex((x) => x.startsWith('.'));
  return i >= 0 && i < 5 && !/^\.(subckt|model|include|inc|lib|param|ends|end|options?|func|global)\b/i.test(l[i]!) && l.slice(i + 1, i + 60).some((x) => /^\*(STM|DFN|MXP|NGS|PLB|PNM)\b/i.test(x) || x.trim().split(/\s+/).every((q) => /^\w+\.\d+(![A-Z]+)?(:\d+)?$/i.test(q)));
}
export function readParts(text: string): PcComp[] {
  const out: PcComp[] = [], lines = text.replace(/&[ \t]*\r?\n/g, ' ').split(/\r?\n/);
  let c: PcComp | undefined, labels = new Map<string, string>(), called = new Map<string, string>(), last = '';
  const done = (): void => {
    if (!c) return;
    // (pins are the footprint's pads by their numbers; one that has a name goes by it)
    const most = Math.max(0, ...c.pins.map((p) => Number(p.des) || 0), ...[...called.keys()].map(Number));
    c.pads = most < 100_000 ? Array.from({ length: most }, (_, i) => called.get(String(i + 1)) ?? String(i + 1)) : [];
    // (a label that says the number alone says nothing)
    if ([...labels].every(([k, v]) => k === v)) labels.clear();
    for (const p of c.pins) { if (p.part) p.name = labels.get(p.des) ?? ''; p.des = called.get(p.des) ?? p.des; }
    c.parts = Math.max(1, c.symbols.length);
    out.push(c);
  };
  for (const raw of lines) {
    const l = raw.trimEnd();
    if (!l.trim() || l.startsWith('#') || l.startsWith('+') || /^\s*'/.test(l)) continue;
    if (l.startsWith('.')) {
      done(); c = undefined;
      if (/^\.END\s*$/i.test(l)) break;
      const m = /^\.(.+?)(?:\s*\(([^)]*)\))?(?:\s*:\s*([^;]*?))?(?:\s*;(.*))?$/.exec(l);
      if (!m) continue;
      const about = m[4]?.trim() ?? '';
      c = { name: m[1]!.trim().replace(/^"(.*)"$/, '$1'), prefix: '', kind: 'normal', parts: 1, pins: [], symbols: [], pattern: '', pads: [], attrs: about ? [attr('Description', about)] : [] };
      labels = new Map(); called = new Map(); last = 'head';
      continue;
    }
    if (!c) continue;
    if (last === 'head' && !/^[*$%@~/]/.test(l)) { c.pattern = names(l); last = 'body'; continue; }
    if (last === 'head') last = 'body';
    const star = /^\*(\w+|"[^"]*")\s*(.*)$/.exec(l);
    if (star) {
      const [, key, rest] = star, k = key!.toUpperCase();
      if (k === 'STM') c.prefix = rest!.trim(); else if (k === 'PLB' || k === 'PNM') for (const e of rest!.matchAll(/(\w+)=(?:"([^"]*)"|(\S*))/g)) { const v = e[2] ?? e[3] ?? ''; (k === 'PLB' ? labels : called).set(e[1]!, v.split("'").length % 2 ? v.replace(/'/g, '~') : v); } else if (k === 'VALUE') c.attrs.push(attr('Value', rest!.trim())); else if (!/^(DFN|NGS|NPV|MXP|EQU|SYM|INT|EXT|SPI|PAC)$/.test(k)) c.attrs.push(attr(key!.replace(/"/g, ''), rest!.trim()));
      continue;
    }
    const said = /^[$%@~]!?\s*(?:"([^"]*)"|([^(]*?))\s*\((.*)\)\s*$/.exec(l);
    if (said) { c.attrs.push(attr((said[1] ?? said[2] ?? '').trim(), said[3]!.replace(/^"(.*)"$/, '$1'))); continue; }
    const hidden = /^\/(\S+)\s+(.*)$/.exec(l), list = (hidden ? hidden[2]! : l).trim().split(/\s+/), pins = list.map((q) => PIN.exec(q));
    if (pins.every((p) => p)) {
      if (!hidden && !c.symbols.length) continue;
      const part = hidden ? 0 : c.symbols.length, before = c.pins.filter((p) => p.part === part).length;
      pins.forEach((p, i) => c!.pins.push({ des: p![1]!, name: hidden?.[1] ?? '', part, sym: hidden ? 0 : before + i + 1, type: TYPES[(p![3] ?? '').toUpperCase()] ?? (hidden ? 10 : 1) }));
    } else if (!hidden) c.symbols.push({ part: c.symbols.length + 1, name: names(l) });
  }
  done();
  return out;
}
const attr = (name: string, text: string): PcComp['attrs'][number] => ({ name, text, at: { x: 0, y: 0 }, turn: 0, flip: false, just: 0, style: '', shown: false });

/** What some of CADSTAR's library files hold together. */
export function readCadstarLibrary(files: { bytes: Uint8Array }[]): PcLibrary {
  const out: PcLibrary = { tool: CADSTAR, program: 'CADSTAR library', styles: new Map(), symbols: new Map(), comps: new Map(), patterns: newBoard('CADSTAR'), skipped: new Map() };
  for (const f of files) {
    const text = textOf(f.bytes);
    if (!isArchive(text)) { for (const c of readParts(text)) { let k = c.name; while (out.comps.has(k)) k += '_'; out.comps.set(k, c); } continue; }
    const a = new Archive(parseCadstar(text));
    if (a.root.name === 'CADSTARPCB') {
      const b = readCpa(a), had = new Set(out.patterns.parts.map((p) => p.pattern));
      // (styles and layers have ids of their own in each file)
      const key = `${out.patterns.styles.size}#`, first = !out.patterns.layers.length, own = (s: string): string => (first ? s : `${key}${s}`);
      if (first) out.patterns = { ...b, parts: [] };
      else { for (const [k, v] of b.padStyles) out.patterns.padStyles.set(own(k), v); for (const [k, v] of b.styles) out.patterns.styles.set(own(k), v); }
      const byName = new Map(out.patterns.layers.map((l) => [`${l.n >= 300 ? '*' : l.n}${l.n >= 300 ? l.name : ''}`, l.n])), layer = new Map(b.layers.map((l) => { const k = `${l.n >= 300 ? '*' : l.n}${l.n >= 300 ? l.name : ''}`; let n = byName.get(k); if (n === undefined) { n = l.n >= 300 ? Math.max(300, ...out.patterns.layers.map((q) => q.n)) + 1 : l.n; out.patterns.layers.push({ ...l, n }); byName.set(k, n); } return [l.n, n] as const; })), at = (n: number): number => layer.get(n) ?? n;
      for (const p of b.parts) if (!had.has(p.pattern)) out.patterns.parts.push(first ? p : { ...p, pads: p.pads.map((q) => ({ ...q, style: own(q.style) })), items: p.items.map((i) => ({ ...i, layer: at(i.layer), what: i.what.kind === 'text' || i.what.kind === 'field' ? { ...i.what, text: { ...i.what.text, style: own(i.what.text.style) } } : i.what })) });
    } else {
      for (const [k, v] of a.styles) if (!out.styles.has(k)) out.styles.set(k, v);
      for (const d of a.defs.values()) { const name = nameOf(word(d, 1), word(d, 2)); if (!out.symbols.has(name)) out.symbols.set(name, { ...symbolOf(a, d, 1, true, d.kids.some((k: CsNode) => k.name === 'PINLABELLOC')), attrs: [] }); }
      for (const c of a.parts.values()) { if (!out.comps.has(c.name) && c.symbols.some((s) => out.symbols.has(s.name))) out.comps.set(c.name, c); }
    }
    for (const [k, n] of a.skipped) out.skipped.set(k, (out.skipped.get(k) ?? 0) + n);
  }
  return out;
}
export const isArchive = (head: string): boolean => /^\s*\(\s*CADSTAR(SCM|PCB)\b/i.test(head);
/** An archive's text, in the letters of Windows' Western page (or in UTF-8, where it says so). */
export const textOf = (b: Uint8Array): string => new TextDecoder(b[0] === 0xef && b[1] === 0xbb ? 'utf-8' : 'windows-1252').decode(b);
