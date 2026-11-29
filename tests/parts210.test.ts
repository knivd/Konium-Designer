/**
 * 26.210: the parts of one component (U1A, U1B) hold the same comment, description, parameters and
 * footprints. An edit of one part is carried to the others in the same step, a part that joins a
 * component takes what its parts hold, and a part marked as having its own neither gives nor takes.
 * From a comment on a forum.
 */
import { describe, expect, it } from 'vitest';
import { cfbPut, newEntry, writeCfb } from '../src/formats/cfb/cfb';
import { readSchDoc, writeSchDoc } from '../src/formats/altium/schdoc';
import { SchBuilder } from '../src/formats/synthetic/schBuilder';
import { SR, bagOf, type SchDocument } from '../src/model/sch';
import { setProps } from '../src/model/schEdit';
import { OWN_KEY, applyDelta, diffShared, groupsOf, partIndex, partsOf, shareParts, sharedOf, type PartShared } from '../src/model/schParts';
import { SchEditor } from '../src/editors/sch/SchEditor';
import { settings } from '../src/core/settings';
import { PAGES } from '../src/app/settingsSchema';
import { GUIDE_CHAPTERS } from '../src/help/guide';

interface P { des: string; part: number; uid: string; lib?: string; parts?: number; value?: string; fp?: string; own?: boolean }
/** A sheet of parts: each with a Comment, a Value and, when asked, a footprint. */
function sheet(list: P[]): SchDocument {
  const b = new SchBuilder();
  b.add({ RECORD: SR.SHEET, FONTIDCOUNT: 1, SIZE1: 10, FONTNAME1: 'Arial', SHEETSTYLE: 0 });
  list.forEach((p, n) => {
    const x = 100 + n * 100, y = 300;
    const ci = b.add({ RECORD: SR.COMPONENT, LIBREFERENCE: p.lib ?? 'OPAMP2', PARTCOUNT: (p.parts ?? 2) + 1, CURRENTPARTID: p.part, OWNERPARTID: -1, DISPLAYMODECOUNT: 1, UNIQUEID: p.uid, COMPONENTDESCRIPTION: 'Dual op-amp', ...(p.own ? { [OWN_KEY]: 'T' } : {}) }, { LOCATION: { x, y } });
    b.add({ RECORD: SR.DESIGNATOR, OWNERINDEX: ci, OWNERPARTID: -1, NAME: 'Designator', TEXT: p.des }, { LOCATION: { x, y: y + 10 } });
    b.add({ RECORD: SR.PARAMETER, OWNERINDEX: ci, OWNERPARTID: -1, NAME: 'Comment', TEXT: 'LM358' }, { LOCATION: { x, y: y - 10 } });
    b.add({ RECORD: SR.PARAMETER, OWNERINDEX: ci, OWNERPARTID: -1, NAME: 'Value', TEXT: p.value ?? '1' }, { LOCATION: { x, y: y - 20 } });
    if (p.fp) {
      const li = b.add({ RECORD: SR.IMPLEMENTATION_LIST, OWNERINDEX: ci });
      b.add({ RECORD: SR.IMPLEMENTATION, OWNERINDEX: li, MODELNAME: p.fp, MODELTYPE: 'PCBLIB', DATAFILECOUNT: 1, MODELDATAFILEENTITY0: p.fp, MODELDATAFILEKIND0: 'PCBLib', ISCURRENT: 'T' });
    }
  });
  const root = newEntry('Root Entry', 'root');
  cfbPut(root, 'FileHeader', b.bytes());
  return readSchDoc(writeCfb(root), 'Parts.SchDoc');
}
const at = (doc: SchDocument, uid: string): number => partIndex(doc, uid)!;
const held = (doc: SchDocument, uid: string): PartShared => sharedOf(doc, at(doc, uid));
const value = (doc: SchDocument, uid: string, name = 'Value') => held(doc, uid).params.find((p) => p.name === name)?.value;
/** The parameter record of a part, by name. */
const param = (doc: SchDocument, uid: string, name: string) => doc.objects.find((o) => o.owner === at(doc, uid) && o.record === SR.PARAMETER && bagOf(doc, o)!.get('NAME') === name)!;

const AB: P[] = [{ des: 'U1', part: 1, uid: 'AAAAAAAA', fp: 'SOIC-8' }, { des: 'U1', part: 2, uid: 'BBBBBBBB', fp: 'SOIC-8' }];

describe('which parts are of one component', () => {
  it('goes by the designator and the library symbol, for symbols of more than one part', () => {
    const doc = sheet([...AB, { des: 'U2', part: 1, uid: 'CCCCCCCC' }, { des: 'U1', part: 1, uid: 'DDDDDDDD', lib: 'OTHER' }, { des: 'R1', part: 1, uid: 'EEEEEEEE', lib: 'Res', parts: 1 }]);
    const parts = partsOf(doc);
    // (the resistor is of one part: it is not among them)
    expect(parts.map((p) => p.unique)).toEqual(['AAAAAAAA', 'BBBBBBBB', 'CCCCCCCC', 'DDDDDDDD']);
    const g = groupsOf(parts);
    expect(g.get('U1|OPAMP2')!.map((p) => p.partId)).toEqual([1, 2]);
    expect(g.get('U2|OPAMP2')!.length).toBe(1);
    expect(g.get('U1|OTHER')!.length).toBe(1);
    expect(parts[0]!.shared).toEqual({ comment: 'LM358', description: 'Dual op-amp', params: [{ name: 'Value', value: '1' }], footprints: [{ name: 'SOIC-8', description: '', current: true, useLib: false, library: '' }] });
  });
  it('leaves out parts that are not annotated, duplicates of one part, parts with no id of their own, and parts that keep their own', () => {
    const doc = sheet([{ des: 'U?', part: 1, uid: 'AAAAAAAA' }, { des: 'U?', part: 2, uid: 'BBBBBBBB' },
      { des: 'U3', part: 1, uid: 'CCCCCCCC' }, { des: 'U3', part: 1, uid: 'DDDDDDDD' }, { des: 'U3', part: 2, uid: 'EEEEEEEE' },
      { des: 'U4', part: 1, uid: 'SAMESAME' }, { des: 'U4', part: 2, uid: 'SAMESAME' },
      { des: 'U5', part: 1, uid: 'FFFFFFFF' }, { des: 'U5', part: 2, uid: 'GGGGGGGG', own: true }]);
    const g = groupsOf(partsOf(doc));
    expect([...g.keys()]).toEqual(['U3|OPAMP2', 'U5|OPAMP2']);
    // (U3's part A is there twice: neither takes part; its part B does)
    expect(g.get('U3|OPAMP2')!.map((p) => p.unique)).toEqual(['EEEEEEEE']);
    expect(g.get('U5|OPAMP2')!.map((p) => p.unique)).toEqual(['FFFFFFFF']);
  });
});

describe('the difference between what two parts hold, and making it', () => {
  it('finds a value changed, a parameter added, removed and renamed, and the same for footprints', () => {
    const a: PartShared = { comment: 'LM358', description: 'Dual op-amp', params: [{ name: 'Value', value: '1' }, { name: 'Tol', value: '1%' }], footprints: [{ name: 'SOIC-8', description: '', current: true, useLib: false, library: '' }] };
    expect(diffShared(a, a)).toBeNull();
    const b: PartShared = { comment: 'LM358A', description: 'Dual op-amp', params: [{ name: 'Value', value: '2' }, { name: 'Maker', value: 'TI' }], footprints: [{ name: 'SOIC-8', description: '', current: false, useLib: false, library: '' }, { name: 'DIP-8', description: 'through hole', current: true, useLib: false, library: 'My.PcbLib' }] };
    const d = diffShared(a, b)!;
    expect(d.comment).toBe('LM358A');
    expect(d.description).toBeUndefined();
    // (Tol went and Maker came with another value: a removal and an addition, not a rename)
    expect(d.params).toEqual([{ name: 'Value', value: '2' }, { name: 'Maker', value: 'TI' }]);
    expect(d.paramsRemoved).toEqual(['Tol']);
    expect(d.paramsRenamed).toEqual([]);
    expect(d.footprints).toEqual(b.footprints);
    // One gone and one come with the same value is a rename
    const c: PartShared = { ...a, params: [{ name: 'Value', value: '1' }, { name: 'Tolerance', value: '1%' }] };
    const r = diffShared(a, c)!;
    expect(r.paramsRenamed).toEqual([['Tol', 'Tolerance']]);
    expect(r.params).toEqual([]);
    expect(r.paramsRemoved).toEqual([]);
    const f: PartShared = { ...a, footprints: [{ ...a.footprints[0]!, name: 'SO-8' }] };
    expect(diffShared(a, f)!.footprintsRenamed).toEqual([['SOIC-8', 'SO-8']]);
    // A part with no comment record does not take the others' away
    expect(diffShared(a, { ...a, comment: null })).toBeNull();
  });
  it('brings a part to what another holds, and a second time changes nothing', () => {
    const doc = sheet([{ des: 'U1', part: 1, uid: 'AAAAAAAA', fp: 'SOIC-8', value: '7' }, { des: 'U1', part: 2, uid: 'BBBBBBBB' }]);
    const d = diffShared(held(doc, 'BBBBBBBB'), held(doc, 'AAAAAAAA'))!;
    const made: unknown[] = [];
    expect(applyDelta(doc, at(doc, 'BBBBBBBB'), d, (c) => { c.apply(); made.push(c); })).toBe(true);
    expect(held(doc, 'BBBBBBBB')).toEqual(held(doc, 'AAAAAAAA'));
    expect(diffShared(held(doc, 'BBBBBBBB'), held(doc, 'AAAAAAAA'))).toBeNull();
    expect(applyDelta(doc, at(doc, 'BBBBBBBB'), d, (c) => { c.apply(); })).toBe(false);
    // The sheet with the footprint added to part B is a sheet the format's reader takes back
    const again = readSchDoc(writeSchDoc(doc), 'Parts.SchDoc');
    expect(sharedOf(again, partIndex(again, 'BBBBBBBB')!).footprints.map((x) => [x.name, x.current])).toEqual([['SOIC-8', true]]);
  });
});

describe('an edit of one part, in the schematic editor', () => {
  it('is carried to the component\'s other parts in the same step, and undone with it', () => {
    const doc = sheet([...AB, { des: 'U2', part: 1, uid: 'CCCCCCCC', fp: 'SOIC-8' }]);
    const ed = new SchEditor(doc);
    const told: number[] = [];
    ed.partsCarried.on((c) => told.push(...c.edits.map((e) => e.here)));
    ed.undo.transact('Value', (tx) => { tx.add(setProps(ed.doc, param(ed.doc, 'AAAAAAAA', 'Value').index, { TEXT: '4k7' })); });
    expect([value(ed.doc, 'AAAAAAAA'), value(ed.doc, 'BBBBBBBB'), value(ed.doc, 'CCCCCCCC')]).toEqual(['4k7', '4k7', '1']);
    expect(told).toEqual([1]);
    ed.undo.undo();
    expect([value(ed.doc, 'AAAAAAAA'), value(ed.doc, 'BBBBBBBB')]).toEqual(['1', '1']);
    ed.undo.redo();
    expect([value(ed.doc, 'AAAAAAAA'), value(ed.doc, 'BBBBBBBB')]).toEqual(['4k7', '4k7']);
    // The comment and the description go the same way, from whichever part is edited
    ed.undo.transact('Comment', (tx) => {
      tx.add(setProps(ed.doc, param(ed.doc, 'BBBBBBBB', 'Comment').index, { TEXT: 'LM358A' }));
      tx.add(setProps(ed.doc, at(ed.doc, 'BBBBBBBB'), { COMPONENTDESCRIPTION: 'Dual op-amp, low power' }));
    });
    expect(held(ed.doc, 'AAAAAAAA').comment).toBe('LM358A');
    expect(held(ed.doc, 'AAAAAAAA').description).toBe('Dual op-amp, low power');
    expect(held(ed.doc, 'CCCCCCCC').comment).toBe('LM358');
  });
  it('carries only what changed: what the parts held apart before stays apart', () => {
    const doc = sheet([{ des: 'U1', part: 1, uid: 'AAAAAAAA', fp: 'SOIC-8', value: '1' }, { des: 'U1', part: 2, uid: 'BBBBBBBB', fp: 'DIP-8', value: '9' }]);
    const ed = new SchEditor(doc);
    ed.undo.transact('Comment', (tx) => { tx.add(setProps(ed.doc, param(ed.doc, 'AAAAAAAA', 'Comment').index, { TEXT: 'TL072' })); });
    expect(held(ed.doc, 'BBBBBBBB').comment).toBe('TL072');
    expect(value(ed.doc, 'BBBBBBBB')).toBe('9');
    expect(held(ed.doc, 'BBBBBBBB').footprints.map((f) => f.name)).toEqual(['DIP-8']);
  });
  it('gives a part that joins a component what its parts hold', () => {
    const doc = sheet([{ des: 'U1', part: 1, uid: 'AAAAAAAA', fp: 'SOIC-8', value: '4k7' }, { des: 'U?', part: 2, uid: 'BBBBBBBB' }]);
    const ed = new SchEditor(doc);
    const des = ed.doc.objects.find((o) => o.owner === at(ed.doc, 'BBBBBBBB') && o.record === SR.DESIGNATOR)!;
    ed.undo.transact('Designator', (tx) => { tx.add(setProps(ed.doc, des.index, { TEXT: 'U1' })); });
    expect(held(ed.doc, 'BBBBBBBB')).toEqual(held(ed.doc, 'AAAAAAAA'));
    expect(value(ed.doc, 'BBBBBBBB')).toBe('4k7');
    ed.undo.undo();
    expect(value(ed.doc, 'BBBBBBBB')).toBe('1');
    expect(held(ed.doc, 'BBBBBBBB').footprints).toEqual([]);
  });
  it('leaves a part that keeps its own alone, and takes nothing from it; giving that up, the part joins', () => {
    const doc = sheet([{ des: 'U1', part: 1, uid: 'AAAAAAAA', fp: 'SOIC-8' }, { des: 'U1', part: 2, uid: 'BBBBBBBB', fp: 'DIP-8', own: true, value: '9' }]);
    const ed = new SchEditor(doc);
    ed.undo.transact('Value', (tx) => { tx.add(setProps(ed.doc, param(ed.doc, 'AAAAAAAA', 'Value').index, { TEXT: '4k7' })); });
    expect(value(ed.doc, 'BBBBBBBB')).toBe('9');
    ed.undo.transact('Value', (tx) => { tx.add(setProps(ed.doc, param(ed.doc, 'BBBBBBBB', 'Value').index, { TEXT: '8' })); });
    expect(value(ed.doc, 'AAAAAAAA')).toBe('4k7');
    ed.undo.transact('Own', (tx) => { tx.add(setProps(ed.doc, at(ed.doc, 'BBBBBBBB'), { [OWN_KEY]: null })); });
    expect(held(ed.doc, 'BBBBBBBB')).toEqual(held(ed.doc, 'AAAAAAAA'));
    expect(held(ed.doc, 'BBBBBBBB').footprints.map((f) => f.name)).toEqual(['SOIC-8']);
  });
  it('does nothing with the preference off, in a library, or while another sheet\'s change is being made', () => {
    const edit = (ed: SchEditor) => ed.undo.transact('Value', (tx) => { tx.add(setProps(ed.doc, param(ed.doc, 'AAAAAAAA', 'Value').index, { TEXT: '4k7' })); });
    settings.schSharePartProperties = false;
    try { const ed = new SchEditor(sheet(AB)); edit(ed); expect(value(ed.doc, 'BBBBBBBB')).toBe('1'); } finally { settings.schSharePartProperties = true; }
    const quiet = new SchEditor(sheet(AB)); quiet.quietParts = true; edit(quiet);
    expect(value(quiet.doc, 'BBBBBBBB')).toBe('1');
    const lib = new SchEditor(sheet(AB)); lib.libraryMode = true; edit(lib);
    expect(value(lib.doc, 'BBBBBBBB')).toBe('1');
  });
  it('tells of a part that joined a component none of whose parts are on its sheet', () => {
    const doc = sheet([{ des: 'U?', part: 2, uid: 'BBBBBBBB' }]);
    const before = partsOf(doc);
    const des = doc.objects.find((o) => o.owner === at(doc, 'BBBBBBBB') && o.record === SR.DESIGNATOR)!;
    setProps(doc, des.index, { TEXT: 'U1' }).apply();
    const c = shareParts(doc, before, (ch) => ch.apply());
    expect(c.edits).toEqual([]);
    expect(c.joins).toEqual([{ group: 'U1|OPAMP2', unique: 'BBBBBBBB' }]);
  });
});

describe('where it is told', () => {
  it('has a preference, on as the program comes, and a passage in the guide', () => {
    expect(settings.schSharePartProperties).toBe(true);
    const all = JSON.stringify(PAGES.find((p) => p.id === 'sch-general'));
    expect(all).toContain('schSharePartProperties');
    expect(all).toContain('Parts Share Footprint and Parameters');
    const guide = JSON.stringify(GUIDE_CHAPTERS);
    expect(guide).toContain('Its own footprint and parameters');
    expect(guide).toContain('Parts Share Footprint and Parameters');
  });
});
