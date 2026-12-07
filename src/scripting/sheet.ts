/**
 * A schematic sheet for a script (R25): the snapshot it reads, and its changes made on the sheet
 * afterwards in one undo step. Ids: a part 'c<index>', any other object 's:<index>' (the index is
 * the object's place on the sheet, as the editor keys it); millimetres from the sheet's lower left
 * corner, y upwards.
 */
import type { Vec2 } from '../core/geom';
import { UNITS_PER_MM } from '../core/units';
import type { Change } from '../core/undo';
import type { CompiledProject } from '../model/compile';
import { DIR_VECTORS, SR, bagOf, isShown, ownedBy, type SchDocument, type SchObject } from '../model/sch';
import { addRecords, removeObjects, setProps } from '../model/schEdit';
import { applyDelta, diffShared, sharedOf, type PartShared } from '../model/schParts';
import { labelBag, netLabelBag } from '../model/schPlace';
import type { ScriptResult } from './board';
import type { ScriptOp } from './runtime';
import type { SheetSnapshot, SnapPart, SnapWords } from './sheetRuntime';

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
const mm = (v: number) => r5(v / UNITS_PER_MM);
const xy = (p: Vec2) => ({ x: mm(p.x), y: mm(p.y) });
type Comp = SchObject & { kind: 'component' };
const isPart = (doc: SchDocument, o: SchObject | undefined): o is Comp => !!o && o.kind === 'component' && isShown(doc, o);

/** The footprint a part is given: its current PCB model, else its first. */
const footprintOf = (s: PartShared): string => (s.footprints.find((f) => f.current) ?? s.footprints[0])?.name ?? '';

/**
 * What a script sees of the sheet. `compiled` is the project compiled (or the sheet alone): each
 * pin's net comes from it; without it the pins have no nets.
 */
export function sheetSnapshot(doc: SchDocument, selection: ReadonlySet<string>, compiled?: CompiledProject | null): SheetSnapshot {
  const netOf = new Map<number, string>();
  const nets = new Set<string>();
  const here = doc.name.toLowerCase();
  for (const n of compiled?.nets ?? []) for (const p of n.pins) if (p.ref.sheet.toLowerCase() === here) { netOf.set(p.ref.index, n.name); nets.add(n.name); }
  const owned = ownedBy(doc);
  const parts: SnapPart[] = [];
  const wires: SheetSnapshot['wires'] = [];
  const labels: SnapWords[] = [], ports: SnapWords[] = [], powerPorts: SnapWords[] = [], texts: SnapWords[] = [];
  for (const o of doc.objects) {
    if (!isShown(doc, o)) continue;
    const id = `s:${o.index}`;
    if (o.kind === 'component') {
      const s = sharedOf(doc, o.index);
      const parameters: Record<string, string> = {};
      for (const p of s.params) if (!(p.name in parameters)) parameters[p.name] = p.value;
      const pins = (owned.get(o.index) ?? []).filter((c) => c.kind === 'pin' && isShown(doc, c)).map((c) => {
        const pin = c as SchObject & { kind: 'pin' }, d = DIR_VECTORS[pin.orient & 3]!;
        return { designator: pin.designator, name: pin.name, ...xy({ x: pin.at.x + d.x * pin.length, y: pin.at.y + d.y * pin.length }), net: netOf.get(c.index) ?? null };
      });
      parts.push({ id: `c${o.index}`, designator: o.designator, comment: s.comment ?? '', description: s.description, footprint: footprintOf(s), libRef: o.libRef,
        unit: Math.max(1, o.partId), units: Math.max(1, o.partCount), ...xy(o.at), rotation: (o.orient & 3) * 90, mirrored: o.mirrored, parameters, pins });
    } else if (o.owner >= 0) continue;
    else if (o.kind === 'wire' || o.kind === 'bus') wires.push({ id, kind: o.kind, points: o.pts.map(xy) });
    else if (o.kind === 'text' && o.role === 'netlabel') labels.push({ id, kind: 'netlabel', text: o.text, ...xy(o.at) });
    else if (o.kind === 'text' && o.role === 'label') texts.push({ id, kind: 'text', text: o.text, ...xy(o.at) });
    else if (o.kind === 'port') ports.push({ id, kind: 'port', text: o.name, ...xy(o.at) });
    else if (o.kind === 'power') powerPorts.push({ id, kind: 'powerport', text: o.text, ...xy(o.at) });
  }
  const known = new Set<string>([...parts.map((p) => p.id), ...wires.map((w) => w.id), ...[...labels, ...ports, ...powerPorts, ...texts].map((w) => w.id)]);
  const selected: string[] = [];
  for (const k of selection) {
    const i = Number(k.slice(1));
    if (!/^o\d+$/.test(k)) continue;
    const id = doc.objects[i]?.kind === 'component' ? `c${i}` : `s:${i}`;
    if (known.has(id)) selected.push(id);
  }
  return { kind: 'sheet', name: doc.name, width: mm(doc.sheet.width), height: mm(doc.sheet.height), parts, wires, labels, ports, powerPorts, texts, nets: [...nets].sort(), selection: selected };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A script's changes made on the sheet. Parts first (what is added to them goes to the end of the
 * sheet's records, so every object keeps its place), then designators and words, then what is
 * placed; what is removed goes last and in one step, as a removal moves the objects after it.
 */
export function applySheetScript(doc: SchDocument, ops: readonly ScriptOp[], tx: { add(c: Change): void }): ScriptResult {
  const U = (v: number) => { if (!Number.isFinite(v)) throw new Error(`Not a number: ${String(v)}`); return Math.round(v * UNITS_PER_MM); };
  const partIndex = (id: string): number => {
    const i = Number(id.slice(1));
    if (!/^c\d+$/.test(id) || !isPart(doc, doc.objects[i])) throw new Error(`No part ${id} on the sheet (it changed while the script ran?)`);
    return i;
  };
  const objIndex = (id: string): number => {
    const i = Number(id.slice(2));
    const o = /^s:\d+$/.test(id) ? doc.objects[i] : undefined;
    if (!o || o.owner >= 0 || !isShown(doc, o)) throw new Error(`No object ${id} on the sheet (it changed while the script ran?)`);
    return i;
  };
  // What each part is to hold, the last word on each thing standing
  const wanted = new Map<number, { designator?: string; comment?: string; description?: string; footprint?: string; params: Map<string, string | null> }>();
  const part = (id: string) => { const i = partIndex(id); let w = wanted.get(i); if (!w) wanted.set(i, (w = { params: new Map() })); return w; };
  const worded = new Map<string, string>();
  const placed: { id: string; kind: 'text' | 'netlabel'; at: Vec2; text: string }[] = [];
  const gone = new Set<string>();
  let select: string[] | null = null;
  for (const o of ops) {
    switch (o.op) {
      case 'designator': part(o.id).designator = o.value; break;
      case 'comment': part(o.id).comment = o.value; break;
      case 'description': part(o.id).description = o.value; break;
      case 'footprint': part(o.id).footprint = o.value; break;
      case 'param': { const w = part(o.id); for (const k of [...w.params.keys()]) if (k.toLowerCase() === o.name.toLowerCase()) w.params.delete(k); w.params.set(o.name, o.value); break; }
      case 'words': worded.set(o.id, o.value); break;
      case 'place': placed.push({ id: o.id, kind: o.kind, at: { x: U(o.x), y: U(o.y) }, text: o.text }); break;
      case 'remove': gone.add(o.id); break;
      case 'select': select = o.ids; break;
      default: throw new Error(`A sheet takes no change of the kind "${o.op}"`);
    }
  }
  let changedParts = 0, changedWords = 0;
  const kill: number[] = [];
  const key = (s: string) => s.trim().toUpperCase();
  for (const [i, w] of wanted) {
    const from = sharedOf(doc, i);
    const to: PartShared = { comment: w.comment ?? from.comment, description: w.description ?? from.description, params: from.params.map((p) => ({ ...p })), footprints: from.footprints.map((f) => ({ ...f })) };
    const drop: string[] = [];
    for (const [name, value] of w.params) {
      const at = to.params.findIndex((p) => key(p.name) === key(name));
      if (value === null) { if (at >= 0) { drop.push(to.params[at]!.name); } }
      else if (at >= 0) to.params[at]!.value = value;
      else to.params.push({ name, value });
    }
    if (w.footprint !== undefined && key(w.footprint) !== key(footprintOf(from))) {
      const has = to.footprints.find((f) => key(f.name) === key(w.footprint!));
      const cur = to.footprints.find((f) => f.current) ?? to.footprints[0];
      if (has) for (const f of to.footprints) f.current = f === has;
      else if (cur) { cur.name = w.footprint; for (const f of to.footprints) f.current = f === cur; }
      else to.footprints.push({ name: w.footprint, description: '', current: true, useLib: true, library: '' });
    }
    let did = false;
    const d = diffShared(from, to);
    if (d) { d.paramsRemoved = []; d.footprintsRemoved = []; did = applyDelta(doc, i, d, (c) => tx.add(c)) || did; }
    // (a parameter taken away: with the other removals, at the end)
    for (const name of drop) {
      const o = (ownedBy(doc).get(i) ?? []).find((c) => c.record === SR.PARAMETER && key(bagOf(doc, c)?.get('NAME') ?? '') === key(name));
      if (o) { kill.push(o.index); did = true; }
    }
    if (w.designator !== undefined && w.designator !== (doc.objects[i] as Comp).designator) {
      const d0 = (ownedBy(doc).get(i) ?? []).find((c) => c.record === SR.DESIGNATOR);
      if (!d0) throw new Error(`${(doc.objects[i] as Comp).designator || `Part c${i}`} has no designator to set`);
      tx.add(setProps(doc, d0.index, { TEXT: w.designator }));
      did = true;
    }
    if (did) changedParts++;
  }
  for (const [id, value] of worded) {
    if (gone.has(id) || /^new\d+$/.test(id)) continue;
    const i = objIndex(id), o = doc.objects[i]!;
    const field = o.kind === 'port' ? 'NAME' : 'TEXT';
    if (o.kind !== 'port' && o.kind !== 'power' && o.kind !== 'text') throw new Error(`Object ${id} has no words to set`);
    if ((bagOf(doc, o)?.get(field) ?? '') !== value) { tx.add(setProps(doc, i, { [field]: value })); changedWords++; }
  }
  // What is placed goes to the end of the sheet's records: its place there is known before it is made
  const live = placed.filter((p) => !gone.has(p.id));
  const madeAt = new Map<string, number>();
  if (live.length) {
    const base = doc.objects.length;
    const bags = live.map((p, k) => { madeAt.set(p.id, base + k); return p.kind === 'text' ? labelBag(worded.get(p.id) ?? p.text, p.at) : netLabelBag(worded.get(p.id) ?? p.text, p.at); });
    tx.add(addRecords(doc, bags));
  }
  let removedN = 0;
  for (const id of gone) {
    if (/^new\d+$/.test(id)) continue;
    const i = objIndex(id), o = doc.objects[i]!;
    if (o.kind !== 'text') throw new Error(`Object ${id} is not a text or a net label: a script removes those`);
    kill.push(i); removedN++;
  }
  // The selection, by where each object lies once the removals are made
  let keys: string[] | null = null;
  if (select) {
    const dead = [...new Set(kill)].sort((a, b) => a - b);
    const after = (i: number) => i - dead.filter((d) => d < i).length;
    keys = [];
    for (const id of select) {
      const i = /^c\d+$/.test(id) ? Number(id.slice(1)) : /^s:\d+$/.test(id) ? Number(id.slice(2)) : madeAt.get(id);
      if (i === undefined || !doc.objects[i] || dead.includes(i)) continue;
      keys.push(`o${after(i)}`);
    }
  }
  if (kill.length) tx.add(removeObjects(doc, [...new Set(kill)]));
  const said = [changedParts ? `${plural(changedParts, 'part')} changed` : '', changedWords ? `${plural(changedWords, 'text')} changed` : '', live.length ? `${live.length} placed` : '', removedN ? `${removedN} removed` : ''].filter(Boolean);
  return { select: keys, summary: said.join(', ') || 'nothing changed', changed: changedParts + changedWords + live.length + removedN };
}
