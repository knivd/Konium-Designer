/**
 * What a script sees and does on a schematic sheet (R25): the sheet as plain objects (millimetres
 * from its lower left corner, y upwards), and the changes it asks for, recorded as operations.
 * Nothing here touches the document: the app applies the operations afterwards, all as one undo
 * step (scripting/sheet.ts).
 *
 * `sheetRuntime` runs inside the script's sealed frame like `scriptRuntime` (scripting/sandbox.ts
 * takes its source with Function.prototype.toString), so it must stand alone: no imports, no
 * outside names, nothing the compiler adds helpers for. Tests call it directly.
 */
import type { ScriptFile, ScriptMessage, ScriptOp } from './runtime';

/** A part as placed on the sheet (each part of a multi-part package is one). */
export interface SnapPart {
  id: string; designator: string; comment: string; description: string; footprint: string; libRef: string;
  /** Which part of its package it is (1 for a single one), and how many the package has. */
  unit: number; units: number;
  x: number; y: number; rotation: number; mirrored: boolean;
  parameters: Record<string, string>;
  pins: { designator: string; name: string; x: number; y: number; net: string | null }[];
}
/** A net label, a port, a power port or a text: its words and where it is. */
export interface SnapWords { id: string; kind: 'netlabel' | 'port' | 'powerport' | 'text'; text: string; x: number; y: number }
export interface SheetSnapshot {
  kind: 'sheet';
  name: string;
  /** The sheet's size. */
  width: number; height: number;
  parts: SnapPart[];
  wires: { id: string; kind: 'wire' | 'bus'; points: { x: number; y: number }[] }[];
  labels: SnapWords[]; ports: SnapWords[]; powerPorts: SnapWords[]; texts: SnapWords[];
  /** The project's nets that have a pin on this sheet. */
  nets: string[];
  /** The ids of what is selected. */
  selection: string[];
}

export type SheetMain = (sheet: unknown, output: unknown, print: (...a: unknown[]) => void, mm: (v: number) => number, mil: (v: number) => number, inch: (v: number) => number, toMil: (v: number) => number, toInch: (v: number) => number) => unknown;

/** The objects and their methods a sheet's script works with; posts what it asked for when the script ends. */
export function sheetRuntime(S: SheetSnapshot, main: SheetMain, post: (m: ScriptMessage) => void): void {
  const ops: ScriptOp[] = [];
  const files: ScriptFile[] = [];
  const log: string[] = [];
  const MAX_OPS = 200000;
  const op = (o: ScriptOp) => {
    if (ops.length >= MAX_OPS) throw new Error('Too many changes (' + MAX_OPS + ' at most)');
    ops.push(o);
  };
  const text = (v: unknown): string => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(Math.round(v * 1e6) / 1e6);
    try { return JSON.stringify(v); } catch { return String(v); }
  };
  const MAX_LINES = 5000, MAX_FILES = 20;
  const print = (...a: unknown[]) => {
    if (log.length < MAX_LINES) log.push(a.map(text).join(' '));
    else if (log.length === MAX_LINES) log.push('… (lines after ' + MAX_LINES + ' left out)');
  };
  const num = (v: unknown, what: string): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(what + ' must be a number (got ' + text(v) + ')');
    return n;
  };
  const words = (v: unknown, what: string): string => {
    const s = String(v ?? '');
    if (s.length > 32000) throw new Error(what + ' is too long (32,000 characters at most)');
    return s;
  };
  const name = (v: unknown, what: string): string => {
    const s = String(v ?? '').trim();
    if (!s) throw new Error(what + ' can’t be empty');
    if (s.length > 255) throw new Error(what + ' is too long (255 characters at most)');
    return s;
  };
  const removed = new Set<string>();
  const live = (o: { id: string; kind: string }) => { if (removed.has(o.id)) throw new Error('This ' + o.kind + ' was removed'); };

  const parts = S.parts.map((p) => {
    const o = {
      ...p,
      kind: 'part',
      parameters: { ...p.parameters },
      parameter(n: string) { const k = String(n).toLowerCase(); for (const q in o.parameters) if (q.toLowerCase() === k) return o.parameters[q]; return undefined; },
      setDesignator(v: string) { o.designator = name(v, 'A designator'); op({ op: 'designator', id: o.id, value: o.designator }); return o; },
      setComment(v: string) { o.comment = words(v, 'A comment'); op({ op: 'comment', id: o.id, value: o.comment }); return o; },
      setDescription(v: string) { o.description = words(v, 'A description'); op({ op: 'description', id: o.id, value: o.description }); return o; },
      setFootprint(v: string) { o.footprint = name(v, 'A footprint’s name'); op({ op: 'footprint', id: o.id, value: o.footprint }); return o; },
      setParameter(n: string, v: unknown) {
        const k = name(n, 'A parameter’s name'), value = words(v, 'A parameter’s value');
        if (k.toLowerCase() === 'comment') return o.setComment(value);
        let key = k;
        for (const q in o.parameters) if (q.toLowerCase() === k.toLowerCase()) key = q;
        o.parameters[key] = value;
        op({ op: 'param', id: o.id, name: key, value }); return o;
      },
      removeParameter(n: string) {
        const k = name(n, 'A parameter’s name').toLowerCase();
        if (k === 'comment') throw new Error('A part keeps its comment: set it to another text');
        for (const q in o.parameters) if (q.toLowerCase() === k) { delete o.parameters[q]; op({ op: 'param', id: o.id, name: q, value: null }); }
        return o;
      },
    };
    return o;
  });

  type Words = SnapWords & { setText(v: string): Words; remove(): void };
  const wordsOf = (w: SnapWords): Words => {
    const o: Words = {
      ...w,
      setText(v: string) {
        live(o);
        o.text = o.kind === 'text' ? words(v, 'A text') : name(v, 'A name');
        op({ op: 'words', id: o.id, value: o.text }); return o;
      },
      remove() {
        live(o);
        if (o.kind !== 'text' && o.kind !== 'netlabel') throw new Error('A script removes texts and net labels; a ' + (o.kind === 'port' ? 'port' : 'power port') + ' is taken off on the sheet');
        removed.add(o.id); version++; op({ op: 'remove', id: o.id });
      },
    };
    return o;
  };
  let version = 0;
  const cache = new Map<Words[], { v: number; list: Words[] }>();
  const listed = (l: Words[]): Words[] => {
    const c = cache.get(l);
    if (c && c.v === version) return c.list;
    const list = l.filter((o) => !removed.has(o.id));
    cache.set(l, { v: version, list });
    return list;
  };
  const labels = S.labels.map(wordsOf), ports = S.ports.map(wordsOf), powerPorts = S.powerPorts.map(wordsOf), texts = S.texts.map(wordsOf);
  const wires = S.wires.map((w) => ({ ...w }));
  let selection = new Set(S.selection);
  let made = 0;
  const add = (kind: 'text' | 'netlabel', f: { x: unknown; y: unknown; text: unknown }, list: Words[]) => {
    const id = 'new' + ++made;
    const fields = { x: num(f?.x, 'x'), y: num(f?.y, 'y'), text: kind === 'text' ? words(f?.text, 'A text') : name(f?.text, 'A net label') };
    op({ op: 'place', id, kind, x: fields.x, y: fields.y, text: fields.text });
    const o = wordsOf({ id, kind, ...fields });
    list.push(o);
    version++;
    return o;
  };
  const sheet = {
    kind: S.kind, name: S.name, width: S.width, height: S.height, nets: S.nets,
    parts, wires,
    get labels() { return listed(labels); }, get ports() { return listed(ports); }, get powerPorts() { return listed(powerPorts); }, get texts() { return listed(texts); },
    get selected() { return [...parts, ...wires, ...listed(labels), ...listed(ports), ...listed(powerPorts), ...listed(texts)].filter((o) => selection.has(o.id)); },
    part(designator: string) { return parts.find((p) => p.designator === String(designator)); },
    net(n: string) {
      const want = String(n);
      const pins: { part: string; pin: string; name: string }[] = [];
      for (const p of parts) for (const q of p.pins) if (q.net === want) pins.push({ part: p.designator, pin: q.designator, name: q.name });
      return { name: want, pins, labels: listed(labels).filter((l) => l.text === want), powerPorts: listed(powerPorts).filter((l) => l.text === want), ports: listed(ports).filter((l) => l.text === want) };
    },
    addText(f: { x: number; y: number; text: string }) { return add('text', f, texts); },
    addNetLabel(f: { x: number; y: number; text: string }) { return add('netlabel', f, labels); },
    select(objs: unknown) {
      const ids = (Array.isArray(objs) ? objs : [objs]).map((o) => (typeof o === 'string' ? o : (o as { id: string })?.id)).filter((x): x is string => typeof x === 'string');
      selection = new Set(ids);
      op({ op: 'select', ids });
    },
  };
  const csvCell = (v: unknown) => { const s = v === null || v === undefined ? '' : typeof v === 'number' ? text(v) : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const file = (n: unknown, body: string) => {
    if (files.length >= MAX_FILES) throw new Error('Too many files (' + MAX_FILES + ' at most)');
    const fname = String(n ?? '').trim();
    if (!fname) throw new Error('A file needs a name');
    files.push({ name: fname, text: body });
  };
  const output = {
    text(n: string, body: unknown) { file(n, String(body)); },
    csv(n: string, rows: unknown[][]) {
      if (!Array.isArray(rows)) throw new Error('output.csv takes a list of rows (each a list of cells)');
      file(n, rows.map((r) => (Array.isArray(r) ? r : [r]).map(csvCell).join(',')).join('\r\n') + '\r\n');
    },
  };
  const mm = (v: number) => v, mil = (v: number) => v * 0.0254, inch = (v: number) => v * 25.4, toMil = (v: number) => v / 0.0254, toInch = (v: number) => v / 25.4;
  let ran: unknown;
  try { ran = main(sheet, output, print, mm, mil, inch, toMil, toInch); } catch (e) { post({ type: 'error', message: String((e as Error)?.message ?? e), stack: String((e as Error)?.stack ?? ''), log }); return; }
  Promise.resolve(ran).then(
    () => post({ type: 'done', ops, files, log }),
    (e) => post({ type: 'error', message: String((e as Error)?.message ?? e), stack: String((e as Error)?.stack ?? ''), log }),
  );
}
