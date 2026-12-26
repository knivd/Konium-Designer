/**
 * R34, the program's side of a shared design: what is sent (the documents ticked, as they are now,
 * under a project file that names them alone), what a click pins a comment to, and where the pin
 * stands when its part has moved; the links kept in the browser.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { readPrjPcb } from '../src/formats/altium/prjpcb';
import { PcbEditor } from '../src/editors/pcb/PcbEditor';
import { SchEditor } from '../src/editors/sch/SchEditor';
import { moveComponent } from '../src/model/pcbEdit';
import { mm } from '../src/core/units';
import { pinAt } from '../src/share/review';
import { newShareKey } from '../src/share/link';
import { anchorAt, forgetShare, keptShares, partPlace, setWriterName, shareFiles, shareable, writer } from '../src/app/shares';
import { nextId, openBatch } from '../src/app/actions';
import { docs, projects, type OpenDoc } from '../src/app/state';
import { orderSample } from './tools/order/sample';

const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
beforeEach(() => { store.clear(); docs.value = []; projects.value = []; });

describe('what is sent (R34)', () => {
  it('the documents ticked, under a project file that lists them by name and keeps no folder of the sender\'s', async () => {
    const f = await orderSample(), prj = f[0]!, text = new TextDecoder().decode(prj.bytes)
      .replace('HierarchyMode=0', 'HierarchyMode=0\r\nOutputPath=C:\\Secret\\somebody\\Out\r\nReleasesFolder=D:\\Secret\\r').replace('DocumentPath=Regulator.PcbDoc', 'DocumentPath=..\\Secret\\Regulator.PcbDoc') + '\r\n[SearchPath1]\r\nPath=C:\\Secret\\Lib\\*.*\r\n';
    openBatch(f.map((x) => ({ name: x.name, bytes: x === prj ? new TextEncoder().encode(text) : x.bytes })));
    const p = projects.value[0]!;
    expect(shareable(p).map((d) => [d.name, d.usual])).toEqual([['Regulator.SchDoc', true], ['Regulator.PcbDoc', true], ['Regulator.PcbLib', false]]);
    const sent = shareFiles(p, ['Regulator.SchDoc', 'Regulator.PcbDoc']), file = new TextDecoder().decode(sent[0]!.bytes);
    expect(sent.map((x) => x.name)).toEqual(['Regulator.PrjPcb', 'Regulator.SchDoc', 'Regulator.PcbDoc']);
    expect(file).not.toMatch(/Secret|somebody|PcbLib/); expect(readPrjPcb(sent[0]!.bytes, 'x').documents).toEqual(['Regulator.SchDoc', 'Regulator.PcbDoc']); expect(file).toContain('HierarchyMode=0');
  });
});

describe('pins (R34)', () => {
  const od = (name: string, editor: OpenDoc['editor'], doc: OpenDoc['doc']): OpenDoc => ({ id: nextId('t'), name, doc, editor, bytes: new Uint8Array() });
  it('a click on a board pins to the part, else the net, else the place; a part moved takes its pin along', async () => {
    const f = await orderSample(), doc = readPcbDoc(f[2]!.bytes, 'Regulator.PcbDoc'), d = od('Regulator.PcbDoc', new PcbEditor(doc), doc), c = doc.components.find((x) => x.designator === 'C1')!, pad = doc.prims.find((p) => p.kind === 'pad' && p.component === c.index)! as { at: { x: number; y: number } };
    const a = anchorAt(d, pad.at); expect(a).toMatchObject({ doc: 'Regulator.PcbDoc', part: 'C1', dx: Math.round(pad.at.x - c.at.x) });
    const track = doc.prims.find((p) => p.kind === 'track' && p.layer === 32 && p.net >= 0)! as { a: { x: number; y: number }; b: { x: number; y: number } };
    expect(anchorAt(d, { x: (track.a.x + track.b.x) / 2, y: (track.a.y + track.b.y) / 2 })).toMatchObject({ net: 'GND' });
    // (a track over the pour of the other side: the track)
    expect(anchorAt(d, { x: doc.board.origin.x + mm(19), y: doc.board.origin.y + mm(7.2) })).toMatchObject({ net: 'VIN' }); expect(anchorAt(d, { x: doc.board.origin.x + mm(9), y: doc.board.origin.y + mm(5) })).toMatchObject({ net: 'GND' }); expect(anchorAt(d, { x: -mm(50), y: -mm(50) })).toEqual({ doc: 'Regulator.PcbDoc', x: -mm(50), y: -mm(50) });
    const was = pinAt(a, (n) => partPlace(d, n)); moveComponent(doc, c.index, { x: mm(3), y: mm(-2) }, 0).apply(); const now = pinAt(a, (n) => partPlace(d, n));
    expect([now.x - was.x, now.y - was.y].map(Math.round)).toEqual([mm(3), mm(-2)].map(Math.round));
  });
  it('and on a sheet likewise', async () => {
    const f = await orderSample(), doc = readSchDoc(f[1]!.bytes, 'Regulator.SchDoc'), e = new SchEditor(doc), d = od('Regulator.SchDoc', e, doc), at = (x: number, y: number) => ({ x: x * 100_000, y: y * 100_000 });
    expect(anchorAt(d, at(470, 415))).toMatchObject({ doc: 'Regulator.SchDoc', part: 'U1' }); expect(anchorAt(d, at(350, 430))).toMatchObject({ net: 'VIN' }); expect(anchorAt(d, at(900, 700))).toEqual({ doc: 'Regulator.SchDoc', x: 90_000_000, y: 70_000_000 });
    expect(partPlace(d, 'U1')).toEqual(at(420, 380)); expect(partPlace(d, 'U9')).toBeNull();
  });
});

describe('what this browser keeps (R34)', () => {
  it('links until their time is up, and none that are not links; a name and a number to comment under', () => {
    const k = newShareKey(), far = Date.now() + 1e9, s = { key: k, owner: 'x', project: 'A.PrjPcb', by: '', note: '', docs: ['A.SchDoc'], made: 5, until: far, version: 1 };
    store.set('konium.shares', JSON.stringify([s, { ...s, key: 'nonsense' }, { ...s, key: newShareKey(), until: 5 }, null, 7])); expect(keptShares()).toEqual([s]); forgetShare(k); expect(keptShares()).toEqual([]);
    store.set('konium.shares', '{"not":"a list"}'); expect(keptShares()).toEqual([]);
    const w = writer(); expect(w.who).toMatch(/^[0-9a-f]{16}$/); setWriterName('  Ada \n Lovelace '); expect(writer()).toEqual({ who: w.who, name: 'Ada Lovelace' });
  });
});
