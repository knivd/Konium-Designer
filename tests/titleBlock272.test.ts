/** 26.272: a title block as a table (laid out, drawn as a template, read back), and a sheet's template as a document of its own. */
import { describe, expect, it } from 'vitest';
import { newSchDoc, readSchDoc, schStorage, storedBytes, writeSchDoc } from '../src/formats/altium/schdoc';
import { PropertyBag } from '../src/formats/altium/props';
import { applyTemplateChanges, blankLike, isTemplateFile, removeTemplateChanges, templateFileName, templateName, templateOf, templateSheet } from '../src/model/schTemplate';
import { TB_LAYOUTS, blockHeight, blockTemplate, drawBlock, fitWidths, innerBox, readBlock, shownNames, type TitleBlock } from '../src/model/titleBlock';
import { addRecords } from '../src/model/schEdit';
import { docParam, docParamChange } from '../src/model/schParams';
import { sheetFonts } from '../src/model/schProps';
import { SR, bagOf, type SchDocument } from '../src/model/sch';
import type { Change } from '../src/core/undo';

const run = (ch: Change[]): (() => void) => { for (const c of ch) c.apply(); return () => { for (const c of [...ch].reverse()) c.revert(); }; };
const again = (d: SchDocument): SchDocument => readSchDoc(writeSchDoc(d), d.name);
const plain = (b: TitleBlock | { why: string }) => ('why' in b ? b : { ...b, logo: b.logo ? { ...b.logo, bytes: b.logo.bytes ? [...b.logo.bytes] : null } : null });
const table = (b: TitleBlock | { why: string }): TitleBlock => { if ('why' in b) throw new Error(b.why); return b; };

describe('a title block as a table', () => {
  for (const l of TB_LAYOUTS) it(`${l.name}: drawn on a sheet as a template, saved, opened, and read back as the same table`, () => {
    for (const style of [0, 1, 5]) {
      const d = newSchDoc('S.SchDoc', style), b = l.make();
      run(applyTemplateChanges(d, blockTemplate(d, b, 'T.SchDot'), 'T.SchDot'));
      const back = table(readBlock(again(d)));
      expect(back.rows.map((r) => [r.h, r.cells.map((c) => [c.label, c.text, c.size ?? back.value])])).toEqual(b.rows.map((r) => [r.h, r.cells.map((c) => [c.label, c.text, c.size ?? b.value])]));
      expect([back.full, back.font, back.label, back.line, back.ink]).toEqual([b.full, b.font, b.label, b.line, b.ink]);
      const inner = innerBox(d); expect(back.w).toBe(b.full ? inner.x1 - inner.x0 : b.w);
      // Drawn again it is the same drawing
      expect(drawBlock(d, back).lines).toEqual(drawBlock(d, b).lines);
      expect(d.sheet.titleBlock).toBe(false); expect(d.sheet.border).toBe(true);
    }
  });
  it('a picture stands in a column of its own, comes along with the template, and is taken back out with it', () => {
    const d = newSchDoc('S.SchDoc'), bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]), b: TitleBlock = { ...TB_LAYOUTS[1]!.make(), logo: { w: 90, name: 'logo.png', aspect: 2, bytes } };
    const undo = run(applyTemplateChanges(d, blockTemplate(d, b, 'T.SchDot'), 'T.SchDot'));
    const back = table(readBlock(again(d)));
    expect([back.logo?.w, back.logo?.name, [...back.logo!.bytes!]]).toEqual([90, 'logo.png', [...bytes]]);
    expect(back.logo!.aspect).toBeCloseTo(2, 1);
    const p = drawBlock(d, b).picture!; expect((p.b.x - p.a.x) / (p.b.y - p.a.y)).toBeCloseTo(2, 1);
    undo(); expect([schStorage(d).length, templateOf(d), d.sheet.titleBlock]).toEqual([0, undefined, true]);
  });
  it('a table drawn by hand (a rectangle and lines in pieces) is read as one; a slanted line or an odd cell is not', () => {
    const at = (x: number, y: number, k = 'LOCATION') => ({ [`${k}.X`]: x, [`${k}.Y`]: y }), line = (x0: number, y0: number, x1: number, y1: number) => PropertyBag.from({ RECORD: SR.LINE, OWNERPARTID: -1, ...at(x0, y0), ...at(x1, y1, 'CORNER'), LINEWIDTH: 1, COLOR: 0 });
    const text = (x: number, y: number, t: string) => PropertyBag.from({ RECORD: SR.LABEL, OWNERPARTID: -1, ...at(x, y), COLOR: 0, FONTID: 1, TEXT: t });
    const base = () => { const d = newSchDoc('Hand.SchDot'); run([addRecords(d, [PropertyBag.from({ RECORD: SR.RECTANGLE, OWNERPARTID: -1, ...at(800, 20), ...at(1130, 80, 'CORNER'), LINEWIDTH: 1, COLOR: 0 }), line(800, 50, 900, 50), line(900, 50, 1130, 50), line(950, 20, 950, 50), text(805, 68, 'Title'), text(820, 53, '=Title'), text(805, 25, 'Our own words'), text(955, 25, '=Revision')])]); return d; };
    const t = table(readBlock(base()));
    expect(t.rows.map((r) => [r.h, r.cells.map((c) => [c.label, c.text, c.w])])).toEqual([[30, [['Title', '=Title', 330]]], [30, [['', 'Our own words', 150], ['', '=Revision', 180]]]]);
    const slanted = base(); run([addRecords(slanted, [line(800, 20, 950, 50)])]);
    const half = base(); run([addRecords(half, [line(800, 35, 950, 35)])]);
    const crowded = base(); run([addRecords(crowded, [text(820, 60, 'one more')])]);
    for (const d of [slanted, half, crowded]) expect(readBlock(d)).toEqual({ why: expect.stringMatching(/drawn freely/) });
    expect(readBlock(newSchDoc('E.SchDot'))).toEqual({ why: expect.stringMatching(/nothing drawn/) });
  });
  it('widths keep their proportions and add up; a block wider than its sheet is as wide as the sheet', () => {
    expect(fitWidths([{ label: '', text: '', w: 1 }, { label: '', text: '', w: 1 }, { label: '', text: '', w: 1 }], 100).reduce((a, b) => a + b, 0)).toBe(100);
    expect(fitWidths([{ label: '', text: '', w: 500 }, { label: '', text: '', w: 1 }], 100)).toEqual([80, 20]);
    const d = newSchDoc('S.SchDoc'), b = { ...TB_LAYOUTS[0]!.make(), w: 5000 }, r = drawBlock(d, b), i = innerBox(d);
    expect([r.box.x0, r.box.x1, r.box.y1 - r.box.y0]).toEqual([i.x0, i.x1, blockHeight(b)]);
  });
  it('what it shows, in reading order, under the labels it has', () => {
    const d = newSchDoc('S.SchDoc'); run(applyTemplateChanges(d, blockTemplate(d, TB_LAYOUTS[0]!.make(), 'T.SchDot'), 'T.SchDot'));
    expect(shownNames(d)).toEqual([{ name: 'Title', label: 'Title' }, { name: 'SheetSize', label: 'Size' }, { name: 'DocumentNumber', label: 'Number' }, { name: 'Revision', label: 'Revision' }, { name: 'Date', label: 'Date' }, { name: 'DrawnBy', label: 'Drawn by' }, { name: 'SheetNumber', label: 'Sheet number' }, { name: 'SheetTotal', label: 'Number of sheets' }]);
  });
});

describe('templates', () => {
  it('a template\'s fonts and parameters come with it, and a sheet\'s own values stay', () => {
    const tpl = newSchDoc('A.SchDot', 1), d = newSchDoc('S.SchDoc');
    run([docParamChange(tpl, 'Title', 'From the template')!, docParamChange(tpl, 'CostCentre', '4711')!, docParamChange(d, 'Title', 'Mine')!]);
    const sheet = tpl.records[1]!.bag!; sheet.set('FONTIDCOUNT', '2'); sheet.set('SIZE2', '18'); sheet.set('FONTNAME2', 'Verdana'); sheet.set('BOLD2', 'T');
    run([addRecords(tpl, [PropertyBag.from({ RECORD: SR.LABEL, OWNERPARTID: -1, 'LOCATION.X': 900, 'LOCATION.Y': 40, COLOR: 0, FONTID: 2, TEXT: '=Title' })])]);
    run([addRecords(d, [PropertyBag.from({ RECORD: SR.LABEL, OWNERPARTID: -1, 'LOCATION.X': 100, 'LOCATION.Y': 100, COLOR: 0, FONTID: 1, TEXT: 'on the sheet' })])]);
    const before = d.records.length, undo = run(applyTemplateChanges(d, again(tpl), 'A.SchDot'));
    const t = templateOf(d)!, own = d.objects.filter((o) => o.owner === t.index);
    expect(own).toHaveLength(1);
    // (as the desktop software writes a template's objects on a sheet: of no part)
    expect(bagOf(d, own[0]!)!.get('OWNERPARTID')).toBe('-1');
    expect(sheetFonts(d)[bagOf(d, own[0]!)!.int('FONTID') - 1]).toMatchObject({ name: 'Verdana', size: 18, bold: true });
    expect([docParam(d, 'Title')?.value, docParam(d, 'CostCentre')?.value, d.sheet.style, templateName(d)]).toEqual(['Mine', '4711', 1, 'A.SchDot']);
    undo(); expect([d.records.length, d.sheet.style, sheetFonts(d).length]).toEqual([before, 0, 1]);
  });
  it('a sheet\'s template taken out as a document: the same drawing, which goes back on unchanged', () => {
    const d = newSchDoc('S.SchDoc', 2); run(applyTemplateChanges(d, blockTemplate(d, { ...TB_LAYOUTS[2]!.make(), logo: { w: 60, name: 'l.png', aspect: 1, bytes: new Uint8Array([1, 2, 3]) } }, 'T.SchDot'), 'T.SchDot'));
    const out = again(templateSheet(d, 'T.SchDot')!);
    expect([out.sheet.style, templateOf(out), schStorage(out).map((f) => [f.name, [...storedBytes(f)]])]).toEqual([2, undefined, [['l.png', [1, 2, 3]]]]);
    expect(plain(readBlock(out))).toEqual(plain(readBlock(d)));
    const e = blankLike(d, 'E.SchDoc'); run(applyTemplateChanges(e, out, 'T.SchDot'));
    expect(plain(readBlock(e))).toEqual(plain(readBlock(d)));
    run(removeTemplateChanges(d)); expect(templateSheet(d, 'x')).toBeNull();
  });
  it('names', () => {
    expect([templateFileName('Our block'), templateFileName('A4.SchDoc'), templateFileName('a/b.SchDot'), templateFileName(' ')]).toEqual(['Our block.SchDot', 'A4.SchDot', 'a_b.SchDot', 'Template.SchDot']);
    expect([isTemplateFile('x.schdot'), isTemplateFile('x.SchDoc')]).toEqual([true, false]);
  });
});
