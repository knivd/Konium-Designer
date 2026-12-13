/**
 * What the menus and the PCB panel do with paths and xSignals: Reports › Measure Path Between
 * Pads; Design › xSignals › Create xSignal Between Two Pads, Create xSignals Through Selected
 * Parts; the panel's Edit and Delete.
 */
import { notify, replaceMessages, tick } from './state';
import { showDialog } from './dialogs';
import { PromptDialog } from './dialogs/Confirm';
import type { PcbEditor } from '../editors/pcb/PcbEditor';
import { PathTool } from '../editors/pcb/PathTool';
import { formatCoord } from '../core/units';
import type { PcbPad } from '../model/pcb';
import { PATH_REFUSAL, describePath, isPath, type NetPath } from '../model/netPath';
import { padLabel, readXSignals, setXSignals, xsignalBetween, xsignalsThrough, type XSignal } from '../model/xsignals';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const keysOf = (e: PcbEditor, prims: number[]) => prims.map((i) => e.keyOf(i)).filter((k): k is string => !!k);

/** A path in words, in the board's units. */
export function pathText(e: PcbEditor, p: NetPath): string {
  const u = e.units();
  return describePath(e.doc, p, (pad) => padLabel(e.doc, pad), (n) => formatCoord(Math.round(n), u));
}

/** Reports › Measure Path Between Pads. */
export function measurePath(e: PcbEditor): void {
  e.setTool(new PathTool(e, 'Measure Path', (from, to, r) => {
    const a = padLabel(e.doc, e.doc.prims[from] as PcbPad), b = padLabel(e.doc, e.doc.prims[to] as PcbPad);
    if (!isPath(r)) {
      const msg = `${a} to ${b}: ${PATH_REFUSAL[r]}`;
      notify(msg, 'error');
      return msg;
    }
    const msg = `Path ${pathText(e, r)}`;
    e.select(keysOf(e, r.prims));
    notify(msg);
    replaceMessages('Measure Path', [{ doc: e.title(), level: 'info', message: msg }]);
    tick.value++;
    return msg;
  }));
}

/** The board's xSignals with these added (one undo step); says what was made. */
function add(e: PcbEditor, made: XSignal[]): void {
  if (!made.length) return;
  e.undo.transact(made.length === 1 ? `Create xSignal ${made[0]!.name}` : `Create ${made.length} xSignals`, (tx) => tx.add(setXSignals(e.doc, [...readXSignals(e.doc.board.bag), ...made])));
  e.invalidate(); tick.value++;
}

/** Design › xSignals › Create xSignal Between Two Pads: the two pads are clicked. */
export function xsignalBetweenPads(e: PcbEditor): void {
  e.setTool(new PathTool(e, 'Create xSignal', (from, to, r) => {
    const x = xsignalBetween(e.doc, from, to, readXSignals(e.doc.board.bag).map((s) => s.name));
    if (typeof x === 'string') {
      const msg = `No xSignal was made: ${PATH_REFUSAL[x]}`;
      notify(msg, 'error');
      return msg;
    }
    add(e, [x]);
    const msg = isPath(r) ? `xSignal ${x.name} made: ${pathText(e, r)}` : `xSignal ${x.name} made from ${x.from} to ${x.to}; it is not routed all the way yet, so it has no length`;
    if (isPath(r)) e.select(keysOf(e, r.prims));
    notify(msg);
    return msg;
  }));
}

/** Design › xSignals › Create xSignals Through Selected Parts. */
export function xsignalsThroughSelected(e: PcbEditor): void {
  const parts = e.moveSet().components;
  if (!parts.length) { notify('Select the series parts first (a resistor between two nets, say)', 'error'); return; }
  const { made, left } = xsignalsThrough(e.doc, parts, readXSignals(e.doc.board.bag).map((s) => s.name));
  add(e, made);
  const msg = `${made.length ? `${plural(made.length, 'xSignal')} made (${made.slice(0, 4).map((x) => x.name).join(', ')}${made.length > 4 ? ', …' : ''})` : 'No xSignal was made'}${left.length ? `. Left out: ${left.join('; ')}` : ''}`;
  notify(msg, made.length ? 'ok' : 'error', left.length ? 9000 : undefined);
  replaceMessages('xSignals', [...made.map((x) => ({ doc: e.title(), level: 'info' as const, message: `xSignal ${x.name}: ${x.from} to ${x.to}` })), ...left.map((l) => ({ doc: e.title(), level: 'warn' as const, message: `No xSignal through ${l}` }))]);
}

/** An xSignal's name and class changed. */
export function editXSignal(e: PcbEditor, index: number): void {
  const list = readXSignals(e.doc.board.bag), x = list[index];
  if (!x) return;
  showDialog(PromptDialog, {
    title: 'xSignal', fields: [{ label: 'Name', value: x.name }, { label: 'Class', value: x.cls }],
    onOk: ([name, cls]: string[]) => {
      const n = (name ?? '').trim(), c = (cls ?? '').trim();
      if (!n) { notify('An xSignal needs a name', 'error'); return; }
      if (list.some((s, i) => i !== index && s.name.toLowerCase() === n.toLowerCase())) { notify(`There is already an xSignal ${n}`, 'error'); return; }
      if (n === x.name && c === x.cls) return;
      e.undo.transact(`Edit xSignal ${n}`, (tx) => tx.add(setXSignals(e.doc, list.map((s, i) => (i === index ? { ...s, name: n, cls: c } : s)))));
      e.invalidate(); tick.value++;
    },
  });
}

/** These xSignals put into a class (an empty name takes them out of theirs). */
export function classXSignals(e: PcbEditor, indices: number[], cls: string): void {
  const list = readXSignals(e.doc.board.bag), want = new Set(indices);
  e.undo.transact(cls ? `xSignals into class ${cls}` : 'xSignals out of their class', (tx) => tx.add(setXSignals(e.doc, list.map((s, i) => (want.has(i) ? { ...s, cls } : s)))));
  e.invalidate(); tick.value++;
}

export function deleteXSignals(e: PcbEditor, indices: number[]): void {
  const list = readXSignals(e.doc.board.bag), gone = new Set(indices);
  if (!indices.length) return;
  e.undo.transact(`Delete ${plural(indices.length, 'xSignal')}`, (tx) => tx.add(setXSignals(e.doc, list.filter((_, i) => !gone.has(i)))));
  e.invalidate(); tick.value++;
}
