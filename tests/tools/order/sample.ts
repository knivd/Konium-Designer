/**
 * A design that can be ordered (26.273), for the tests of Ready to Order, its pictures and its
 * walk in the browser: the demo project's regulator with its LED brought to the board, placed and
 * routed by the program itself, the reset label taken off its sheet, and a supplier's number on
 * each part. The numbers are made up (no supplier has them): what a supplier answers is a stand-in's.
 */
import { UndoStack } from '../../../src/core/undo';
import { mil, mm } from '../../../src/core/units';
import { binToBytes } from '../../../src/formats/text';
import { readPcbDoc, writePcbDoc } from '../../../src/formats/altium/pcbdoc';
import { readPcbLib } from '../../../src/formats/altium/pcblib';
import { readSchDoc, writeSchDoc } from '../../../src/formats/altium/schdoc';
import { transformRecord } from '../../../src/formats/altium/pcbTransform';
import { demoPcbDoc, demoPcbLib, demoSchDoc } from '../../../src/formats/synthetic/demo';
import { autoroute, poursAround } from '../../../src/model/autoroute';
import { compileProject } from '../../../src/model/compile';
import { addTracks, addVias, moveComponentsEach, repour, replaceRecords } from '../../../src/model/pcbEdit';
import { itemChange, planPcbUpdate, type FootprintFinder } from '../../../src/model/pcbEco';
import { removeObjects } from '../../../src/model/schEdit';
import { partParamChange, partParams } from '../../../src/model/schParams';

/** Part by part: the number its line is asked for by, as JLCPCB's list writes them. */
export const NUMBERS: Record<string, string> = { J1: 'C9900011', C1: 'C9900012', C2: 'C9900013', U1: 'C9900014', R1: 'C9900015', D1: 'C9900016' };

export async function orderSample(): Promise<{ name: string; bytes: Uint8Array }[]> {
  const sch = readSchDoc(demoSchDoc(), 'Regulator.SchDoc'), su = new UndoStack();
  // (the wire at the reset input, y = 470, and its two labels)
  const reset = sch.objects.flatMap((q, i) => ((q.kind === 'wire' && q.pts.every((p) => p.y === mil(4700))) || (q.kind === 'text' && /^(LEFT|R\\?S)/.test(q.text)) ? [i] : []));
  su.transact('tidy', (t) => { t.add(removeObjects(sch, reset)); });
  su.transact('numbers', (t) => { for (const p of partParams(sch)) { const c = NUMBERS[p.designator] ? partParamChange(sch, p.index, 'LCSC', NUMBERS[p.designator]!) : null; if (c) t.add(c); } });
  const doc = readPcbDoc(demoPcbDoc(), 'Regulator.PcbDoc'), lib = readPcbLib(demoPcbLib(), 'Regulator.PcbLib'), u = new UndoStack();
  const find: FootprintFinder = (p) => { const f = lib.footprints.find((x) => x.name.toLowerCase() === p.toLowerCase()); return f ? { library: lib.name, footprint: f } : undefined; };
  const plan = planPcbUpdate(compileProject([{ name: sch.name, doc: sch }]), doc, find);
  u.transact('update', (t) => { for (const i of plan) t.add(itemChange(doc, i, find)); });
  // The two new parts beside the regulator's output, and the tracks to them
  const at: Record<string, [number, number]> = { R1: [32.5, 11.4], D1: [32.5, 7.6] }, o = { x: mil(1000), y: mil(1000) };
  u.transact('place', (t) => t.add(moveComponentsEach(doc, Object.entries(at).map(([d, [x, y]]) => { const c = doc.components.find((k) => k.designator === d)!; return { index: c.index, d: { x: o.x + mm(x) - c.at.x, y: o.y + mm(y) - c.at.y }, rot: 0 }; }))));
  // (their designators to their right, clear of the pads and of the outline)
  u.transact('names', (t) => t.add(replaceRecords(doc, doc.prims.flatMap((p) => (p.kind === 'text' && p.isDesignator && at[p.text]
    ? [{ storage: p.src.storage, index: p.src.index, after: transformRecord(doc.streams.get(p.src.storage)!.records[p.src.index]!, (q) => ({ x: q.x + mm(5.9), y: q.y - mm(1.6) })) }] : [])))));
  const r = await autoroute(doc);
  u.transact('route', (t) => { t.add(addTracks(doc, r.tracks)); if (r.vias.length) t.add(addVias(doc, r.vias)); for (const i of poursAround(doc, r)) t.add(repour(doc, i)); });
  const prj = ['[Design]', 'Version=1.0', 'HierarchyMode=0', '', ...['Regulator.SchDoc', 'Regulator.PcbDoc', 'Regulator.PcbLib'].flatMap((n, i) => [`[Document${i + 1}]`, `DocumentPath=${n}`, 'AnnotationEnabled=1', ''])].join('\r\n');
  return [{ name: 'Regulator.PrjPcb', bytes: binToBytes(prj) }, { name: 'Regulator.SchDoc', bytes: writeSchDoc(sch) }, { name: 'Regulator.PcbDoc', bytes: writePcbDoc(doc) }, { name: 'Regulator.PcbLib', bytes: demoPcbLib() }];
}
