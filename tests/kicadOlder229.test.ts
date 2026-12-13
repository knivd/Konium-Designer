import { describe, expect, it } from 'vitest';
import { exportKicad } from '../src/formats/kicad/export';
import { exportEagle, EAGLE_FILE_VERSION } from '../src/formats/eagle/write';
import { downLevel, readLists, KICAD_FILE_VERSIONS } from '../src/formats/kicad/downLevel';
import { parseSexpr, kid, kids, str } from '../src/formats/kicad/sexpr';
import { EXPORTERS } from '../src/formats/exporters';
import { importEagle } from '../src/formats/eagle/import';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { demoFiles, demoPcbDoc } from '../src/formats/synthetic/demo';
import wordsPcb from './fixtures/kicadWords/words.kicad_pcb?raw';
import wordsSch from './fixtures/kicadWords/words.kicad_sch?raw';
import wordsSub from './fixtures/kicadWords/sub.kicad_sch?raw';
import wordsSym from './fixtures/kicadWords/Words.kicad_sym?raw';

/**
 * 26.229: exports another program's older versions open. A KiCad board's tracks, vias and arcs
 * give their net as a number alone (KiCad refuses a name there: every exported board was refused);
 * the KiCad project is written for KiCad 8 and later, for KiCad 7 or for KiCad 6, and EAGLE's files
 * for EAGLE 9 or marked as EAGLE 6's. What these tests hold is the written form; the files are
 * opened with KiCad 6, 7, 8, 9 and 10 themselves by tests/tools/kicadOpen.py.
 */

const td = new TextDecoder();
function demo() {
  const board = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
  const sheets = demoFiles().filter((f) => /\.schdoc$/i.test(f.name)).map((s) => ({ name: s.name, doc: readSchDoc(s.bytes, s.name) }));
  return { name: 'Demo', sheets, board, schLibs: [], pcbLibs: [], hierarchyMode: 2, variables: [] };
}
const text = (r: { files: { path: string; bytes: Uint8Array }[] }, end: string) => td.decode(r.files.find((f) => f.path.endsWith(end))!.bytes);
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('a KiCad board KiCad opens (26.229)', () => {
  it('a track, a via and an arc give their net as a number alone; a pad names it', () => {
    const pcb = text(exportKicad(demo()), '.kicad_pcb');
    expect(count(pcb, /\((?:segment|via|arc) /g)).toBeGreaterThan(10);
    expect(count(pcb, /\((?:segment|via|arc) [^\n]*\(net \d+\)/g)).toBeGreaterThan(10);
    expect(pcb).not.toMatch(/\((?:segment|via|arc) [^\n]*\(net \d+ "/);
    expect(pcb).toMatch(/\(pad "1"[^\n]*|\(net \d+ "[^"]+"\)/);
    expect(count(pcb, /\(net \d+ "[^"]+"\)/g)).toBeGreaterThan(8);
  });
});

describe('the KiCad project for KiCad 7 and KiCad 6 (26.229)', () => {
  it('KiCad 8 and later: the files as before, at KiCad 8\'s versions', () => {
    const r = exportKicad(demo());
    expect(text(r, '.kicad_pcb')).toMatch(/^\(kicad_pcb\s+\(version 20240108\)/);
    expect(text(r, 'Demo.kicad_sch')).toContain('(version 20231120)');
    expect(text(r, 'fp-lib-table')).toContain('(version 7)');
  });

  it('KiCad 7: its file versions, tstamp for uuid, the reference and value as texts, flags bare', () => {
    const r = exportKicad({ ...demo(), target: 7 });
    const pcb = text(r, '.kicad_pcb'), sch = text(r, 'Demo.kicad_sch'), sym = text(r, '.kicad_sym'), mod = td.decode(r.files.find((f) => f.path.endsWith('.kicad_mod'))!.bytes);
    expect(pcb).toMatch(new RegExp(`^\\(kicad_pcb\\s+\\(version ${KICAD_FILE_VERSIONS[7].pcb}\\)`));
    expect(sch).toContain(`(version ${KICAD_FILE_VERSIONS[7].sch})`);
    expect(sym).toContain(`(version ${KICAD_FILE_VERSIONS[7].sym})`);
    expect(mod).toContain(`(version ${KICAD_FILE_VERSIONS[7].pcb})`);
    for (const t of [pcb, sch, sym, mod]) expect(t).not.toContain('generator_version');
    for (const t of [pcb, mod]) { expect(t).not.toMatch(/\(uuid /); expect(t).toMatch(/\(tstamp /); expect(t).toMatch(/\(fp_text reference "/); expect(t).toMatch(/\(fp_text value "/); expect(t).not.toMatch(/\(property "Reference"/); }
    expect(pcb).not.toMatch(/legacy_teardrops|\(remove_unused_layers no\)|\(unlocked yes\)/);
    // The schematic keeps its uuids (KiCad 7's own word there) and loses what KiCad 8 added
    expect(sch).toMatch(/\(uuid /);
    expect(sch).not.toMatch(/exclude_from_sim|\(fields_autoplaced yes\)|\(hide yes\)/);
    expect(sch).toMatch(/\(instances\s*\(project "Demo"/);
    expect(r.messages.some((m) => /Written as KiCad 7 files/.test(m.message))).toBe(true);
    // The same parts, tracks and nets as the KiCad 8 files
    const eight = text(exportKicad(demo()), '.kicad_pcb');
    for (const k of ['footprint', 'segment', 'via', 'zone', 'pad']) expect(count(pcb, new RegExp(`\\(${k} `, 'g')), k).toBe(count(eight, new RegExp(`\\(${k} `, 'g')));
  });

  it('KiCad 6: line widths for strokes, numbered fields, the instances listed in the root sheet, tables without a version', () => {
    const r = exportKicad({ ...demo(), target: 6 });
    const pcb = text(r, '.kicad_pcb'), root = text(r, 'Demo.kicad_sch');
    expect(pcb).toMatch(new RegExp(`\\(version ${KICAD_FILE_VERSIONS[6].pcb}\\)`));
    expect(root).toContain(`(version ${KICAD_FILE_VERSIONS[6].sch})`);
    expect(pcb).not.toMatch(/\(stroke |allow_soldermask_bridges_in_footprints|\(uuid /);
    expect(pcb).toMatch(/\(gr_line [^\n]*\(width [\d.]+\)/);
    const tree = parseSexpr(root);
    // Every symbol of every sheet is listed with its designator, by KiCad 6's paths (no root identifier in them)
    const inst = kids(kid(tree, 'symbol_instances'), 'path');
    const refs = inst.map((p) => str(kid(p, 'reference'), 0));
    for (const want of ['U1', 'C1', 'C2', 'J1']) expect(refs, want).toContain(want);
    const rootId = str(kid(tree, 'uuid'), 0)!;
    for (const p of inst) { expect(str(p, 0)).toMatch(/^\/[0-9a-f-]{36}(\/[0-9a-f-]{36})*$/); expect(str(p, 0)).not.toContain(rootId); }
    expect(kids(kid(tree, 'sheet_instances'), 'path').map((p) => str(p, 0))[0]).toBe('/');
    const sheetSymbols = r.files.filter((x) => x.path.endsWith('.kicad_sch')).reduce((n, f) => n + kids(parseSexpr(td.decode(f.bytes)), 'sheet').length, 0);
    expect(kids(kid(tree, 'sheet_instances'), 'path').length).toBe(1 + sheetSymbols);
    for (const f of r.files.filter((x) => x.path.endsWith('.kicad_sch'))) {
      const t = td.decode(f.bytes);
      expect(t, f.path).not.toMatch(/\(instances|\(dnp |exclude_from_sim|text_box/);
      for (const s of kids(parseSexpr(t), 'symbol')) expect(kids(s, 'property').map((p) => kid(p, 'id')?.items[0]).slice(0, 4)).toEqual([0, 1, 2, 3]);
      for (const s of kids(parseSexpr(t), 'sheet')) expect(kids(s, 'property').slice(0, 2).map((p) => [str(p, 0), kid(p, 'id')?.items[0]])).toEqual([['Sheet name', 0], ['Sheet file', 1]]);
    }
    expect(text(r, 'fp-lib-table')).not.toContain('version');
    expect(text(r, 'sym-lib-table')).not.toContain('version');
  });
});

describe('an older KiCad\'s words (26.229)', () => {
  const one = (t: string, path: string, target: 7 | 6) => downLevel([{ path, text: t }], target);
  it('locked and unlocked go where the older reader takes them; a group has an id', () => {
    const src = `(kicad_pcb (version 20240108) (generator "x") (generator_version "8.0")
      (footprint "L:F" (locked yes) (layer "F.Cu") (uuid "a") (at 1 2)
        (property "Reference" "R1" (at 0 -1 0) (unlocked yes) (layer "F.SilkS") (hide yes) (uuid "b") (effects (font (size 1 1) (thickness 0.15) (bold yes))))
        (property "Value" "10k" (at 0 1 0) (layer "F.Fab") (uuid "c") (effects (font (size 1 1) (thickness 0.15))))
        (property "Footprint" "L:F" (at 0 0 0) (layer "F.Fab") (hide yes) (uuid "d") (effects (font (size 1 1))))
        (property "MPN" "X1" (at 0 0 0) (layer "F.Fab") (hide yes) (uuid "e") (effects (font (size 1 1))))
        (attr smd dnp)
        (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (locked yes) (remove_unused_layers no) (net 1 "A") (uuid "f")))
      (segment (start 0 0) (end 1 1) (width 0.2) (locked yes) (layer "F.Cu") (net 1) (uuid "g"))
      (gr_line (start 0 0) (end 1 0) (stroke (width 0.1) (type solid)) (layer "F.Cu") (net 1) (uuid "h"))
      (gr_text "T" (locked yes) (at 0 0 0) (layer "F.SilkS" knockout) (uuid "i") (effects (font (face "Arial") (size 1 1) (thickness 0.15))))
      (group "G" (uuid "j") (members "g" "h")))`;
    const r7 = one(src, 'b.kicad_pcb', 7);
    const t7 = r7.files[0]!.text.replace(/\s+/g, ' ').replace(/ \)/g, ')');
    expect(t7).toContain('(footprint "L:F" locked (layer "F.Cu") (tstamp "a")');
    expect(t7).toContain('(fp_text reference "R1" (at 0 -1 0 unlocked) (layer "F.SilkS") hide (effects (font (size 1 1) (thickness 0.15) bold)) (tstamp "b"))');
    expect(t7).toContain('(fp_text value "10k"');
    expect(t7).toContain('(property "MPN" "X1")');
    expect(t7).not.toContain('"Footprint"');
    expect(t7).toContain('(attr smd)');
    expect(t7).toContain('(pad "1" smd rect locked (at 0 0)');
    expect(t7).toContain('(segment locked (start 0 0)');
    expect(t7).toContain('(gr_text locked "T"');
    expect(t7).toContain('(group "G" (id "j") (members "g" "h"))');
    expect(t7).toContain('(gr_line (start 0 0) (end 1 0) (stroke (width 0.1) (type solid)) (layer "F.Cu") (tstamp "h"))');
    expect(r7.left).toEqual(['Nets of copper drawings left out (KiCad 8 was the first to keep them)']);
    const t6 = one(src, 'b.kicad_pcb', 6).files[0]!.text.replace(/\s+/g, ' ').replace(/ \)/g, ')');
    expect(t6).toContain('(gr_line (start 0 0) (end 1 0) (width 0.1) (layer "F.Cu") (tstamp "h"))');
    expect(t6).toContain('(layer "F.SilkS") (tstamp "i") (effects (font (size 1 1) (thickness 0.15))))');
  });

  it('KiCad 6: a sheet\'s shapes are polylines, a text box a text, a directive is left out and said', () => {
    const src = `(kicad_sch (version 20231120) (generator "x") (uuid "r") (paper "A4") (lib_symbols)
      (rectangle (start 10 10) (end 30 20) (stroke (width 0.2) (type dash)) (fill (type none)) (uuid "a"))
      (circle (center 50 50) (radius 5) (stroke (width 0) (type default)) (fill (type none)) (uuid "b"))
      (arc (start 0 10) (mid 10 0) (end 20 10) (stroke (width 0) (type default)) (fill (type none)) (uuid "c"))
      (text_box "NOTE" (exclude_from_sim no) (at 80 60 0) (size 20 10) (stroke (width 0) (type default)) (fill (type none)) (effects (font (size 1.27 1.27))) (uuid "d"))
      (netclass_flag "" (length 2.54) (shape round) (at 1 1 0) (effects (font (size 1.27 1.27))) (uuid "e"))
      (global_label "X" (shape input) (at 5 5 0) (fields_autoplaced yes) (effects (font (size 1.27 1.27))) (uuid "f")
        (property "Intersheetrefs" "\${INTERSHEET_REFS}" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes))))
      (sheet_instances (path "/" (page "1"))))`;
    const r = one(src, 's.kicad_sch', 6);
    const tree = readLists(r.files[0]!.text);
    const names = tree.items.map((x) => ('k' in x ? x.k : ''));
    // (a sheet's polyline of KiCad 6 is a line of two points: one for each side)
    expect(names.filter((k) => k === 'polyline').length).toBeGreaterThan(4 + 36);
    for (const x of tree.items) if ('k' in x && x.k === 'polyline') expect((x.items.find((y) => 'k' in y && y.k === 'pts') as { items: unknown[] }).items.length).toBe(2);
    for (const k of ['rectangle', 'circle', 'arc', 'text_box', 'netclass_flag']) expect(names, k).not.toContain(k);
    const flat = r.files[0]!.text.replace(/\s+/g, ' ').replace(/ \)/g, ')');
    expect(flat).toContain('(polyline (pts (xy 10 10) (xy 30 10)) (stroke (width 0.2) (type dash)) (uuid "a"))');
    expect(flat).toContain('(polyline (pts (xy 10 20) (xy 10 10)) (stroke (width 0.2) (type dash)))');
    expect(flat).toContain('(text "NOTE" (at 80 60 0) (effects (font (size 1.27 1.27))) (uuid "d"))');
    expect(flat).toContain('(property "Intersheet References" "${INTERSHEET_REFS}" (id 0) (at 0 0 0) (effects (font (size 1.27 1.27)) hide))');
    // The arc's polyline runs through its middle point
    expect(flat).toMatch(/\(polyline \(pts \(xy [\d.]+ [\d.]+\) \(xy 10 0\)\)/);
    expect(r.left.sort()).toEqual(['Net class directives left out (KiCad 7 was the first to keep them)', 'Text boxes written as plain texts (KiCad 7 was the first to keep boxes)']);
    // KiCad 7 keeps all of them
    const t7 = one(src, 's.kicad_sch', 7).files[0]!.text;
    for (const k of ['(rectangle', '(circle', '(arc', '(text_box', '(netclass_flag', '(fields_autoplaced)']) expect(t7, k).toContain(k);
    expect(t7).not.toContain('exclude_from_sim');
  });

  it('a library symbol\'s description is the older KiCad\'s ki_description', () => {
    const src = `(kicad_symbol_lib (version 20231120) (generator "x") (generator_version "8.0")
      (symbol "R" (pin_numbers hide) (exclude_from_sim no) (in_bom yes) (on_board yes)
        (property "Reference" "R" (at 0 0 0) (effects (font (size 1.27 1.27))))
        (property "Value" "R" (at 0 0 0) (effects (font (size 1.27 1.27))))
        (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
        (property "Datasheet" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
        (property "Description" "Resistor" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
        (symbol "R_1_1" (rectangle (start -1 -2) (end 1 2) (stroke (width 0.254) (type default)) (fill (type color) (color 1 2 3 1))))))`;
    const t7 = one(src, 'l.kicad_sym', 7).files[0]!.text.replace(/\s+/g, ' ').replace(/ \)/g, ')');
    expect(t7).toContain(`(version ${KICAD_FILE_VERSIONS[7].sym})`);
    expect(t7).toContain('(property "ki_description" "Resistor" (at 0 0 0) (effects (font (size 1.27 1.27)) hide))');
    expect(t7).toContain('(fill (type color) (color 1 2 3 1))');
    const t6 = one(src, 'l.kicad_sym', 6).files[0]!.text.replace(/\s+/g, ' ').replace(/ \)/g, ')');
    expect(t6).toContain('(property "ki_description" "Resistor" (id 4) (at 0 0 0)');
    expect(t6).toContain('(property "Reference" "R" (id 0)');
    expect(t6).toContain('(fill (type background))');
  });
});

describe('the words project: every kind of object the writers write, as KiCad 8 has it (26.229)', () => {
  // tests/fixtures/kicadWords is Konium's own; KiCad 8, 9 and 10 open it as it is, KiCad 7 and KiCad 6 the forms made here
  // (KiCad 6.0.2 was what found a locked board text, a footprint attribute and a sheet polyline of three points it refuses).
  const files = [{ path: 'words.kicad_pcb', text: wordsPcb }, { path: 'words.kicad_sch', text: wordsSch }, { path: 'sub.kicad_sch', text: wordsSub }, { path: 'Words.kicad_sym', text: wordsSym }];
  const flat = (t: string) => t.replace(/\s+/g, ' ').replace(/ \)/g, ')');
  it('KiCad 7: only the nets of copper drawings are left out', () => {
    const r = downLevel(files, 7);
    expect(r.left).toEqual(['Nets of copper drawings left out (KiCad 8 was the first to keep them) (2)']);
    const pcb = flat(r.files[0]!.text);
    for (const k of ['footprint', 'pad', 'segment', 'via', 'zone', 'gr_text', 'dimension']) expect(count(pcb, new RegExp(`\\(${k} `, 'g')), k).toBe(count(flat(wordsPcb), new RegExp(`\\(${k} `, 'g')));
    expect(pcb).toContain('(gr_text locked "Back"');
    expect(pcb).toContain('(gr_text_box "In a box"');
    expect(pcb).toContain('(attr smd)');
    expect(pcb).toContain('(via blind (at 112 117) (size 0.5) (drill 0.25) (layers "F.Cu" "In1.Cu") (free) (net 1)');
    expect(pcb).toContain('(remove_unused_layers) (keep_end_layers)');
    expect(pcb).not.toMatch(/\(remove_unused_layers (yes|no)\)|\(free yes\)|\(locked yes\)|\(hide yes\)/);
    expect(pcb).toContain('(property "MPN" "RC0603")');
    expect(pcb).toContain('(property "Sheetname" "Root") (property "Sheetfile" "words.kicad_sch")');
    expect(pcb).toContain('(group "Pair" (id "15000000-0000-0000-0000-000000000001") (members');
    const sch = flat(r.files[1]!.text);
    expect(sch).toContain('(dnp yes) (fields_autoplaced)');
    for (const k of ['(text_box "A note in a box"', '(netclass_flag ""', '(rectangle (start 60 120)', '(image (at 130 125)', '(stroke (width 0.2) (type dash_dot_dot))']) expect(sch, k).toContain(k);
    expect(flat(r.files[3]!.text)).toContain('(property "ki_description" "Resistor"');
  });

  it('KiCad 6: no locked board text, six footprint attributes, a sheet\'s lines of two points, the instances in the root', () => {
    const r = downLevel(files, 6);
    expect(r.left.sort()).toEqual(['Net class directives left out (KiCad 7 was the first to keep them)', 'Nets of copper drawings left out (KiCad 8 was the first to keep them) (2)',
      'Text boxes written as plain texts (KiCad 7 was the first to keep boxes) (5)']);
    const pcb = flat(r.files[0]!.text);
    expect(pcb).toContain('(gr_text "Back" (at 134 104 0)');
    expect(pcb).toContain('(gr_text "In a box" (at 104 114)');
    expect(pcb).toContain('(gr_text "Words" (at 104 104 0) (layer "F.SilkS") (tstamp');
    expect(pcb).not.toMatch(/gr_text locked|knockout|\(face |\(stroke |gr_text_box|\(attr \(teardrop|allow_soldermask/);
    expect(pcb).toContain('(segment locked (start 105 110)');
    expect(pcb).toContain('(fp_arc (start -0.5 0.6) (mid 0 0.8) (end 0.5 0.6) (width 0.1) (layer "F.Fab")');
    const root = readLists(r.files[1]!.text);
    const lines = root.items.filter((x) => 'k' in x && x.k === 'polyline') as { k: string; items: { k?: string; items?: unknown[] }[] }[];
    expect(lines.length).toBeGreaterThan(50);
    for (const l of lines) expect(l.items.find((y) => y.k === 'pts')!.items!.length).toBe(2);
    const sch = flat(r.files[1]!.text);
    expect(sch).not.toMatch(/\(dnp |netclass_flag|text_box|\(face |dash_dot_dot|\(instances/);
    expect(sch).toContain('(text "A note in a box" (at 60 135 0)');
    // The library symbols keep their own drawings; only a text box becomes a text and a colour fill the background's
    expect(sch).toContain('(circle (center 0 2.54) (radius 1.27) (stroke (width 0.1) (type dash)) (fill (type background)))');
    expect(sch).toContain('(text "box" (at -5.08 5.08 0)');
    expect(sch).toContain('(path "/21000000-0000-0000-0000-000000000001/22000000-0000-0000-0000-000000000005" (reference "R2") (unit 1) (value "4k7") (footprint "Words:R_0603"))');
    expect(sch).toContain('(path "/22000000-0000-0000-0000-000000000004" (reference "U1") (unit 2)');
    expect(sch).toContain('(sheet_instances (path "/" (page "1")) (path "/21000000-0000-0000-0000-000000000001" (page "2")))');
    // The sheet under the root has no list of its own
    expect(r.files[2]!.text).not.toMatch(/symbol_instances|sheet_instances|\(instances/);
  });
});

describe('EAGLE\'s files for EAGLE 6 and 7 (26.229)', () => {
  it('the same files, marked as EAGLE 6\'s', () => {
    const nine = exportEagle(demo()), older = exportEagle(demo(), 7);
    expect(older.files.map((f) => f.path)).toEqual(nine.files.map((f) => f.path));
    for (const f of older.files) {
      const a = td.decode(f.bytes), b = td.decode(nine.files.find((x) => x.path === f.path)!.bytes);
      expect(a).toContain(`<eagle version="${EAGLE_FILE_VERSION[7]}">`);
      expect(b).toContain('<eagle version="9.6.2">');
      expect(a.replace(/<eagle version="[^"]*">/, '')).toBe(b.replace(/<eagle version="[^"]*">/, ''));
      // Nothing EAGLE 8 or 9 added
      expect(a).not.toMatch(/\b(urn|grouprefs|package3d|library_version|locally_modified)\b|<(modules|packages3d|spice|groups)\b/);
    }
    expect(td.decode(exportEagle(demo()).files[0]!.bytes)).toContain('version="9.6.2"');
  });

  it('a board a newer EAGLE wrote is written anew for EAGLE 6 and 7, kept for EAGLE 9', async () => {
    // The demo as EAGLE's files, marked as EAGLE 9 wrote them, read back in
    const first = exportEagle(demo());
    const r = await importEagle(first.files.filter((f) => /\.(sch|brd)$/.test(f.path)).map((f) => ({ path: f.path.replace(/^Demo\//, 'eagle/'), bytes: f.bytes })));
    const docs = r.projects[0]!.documents;
    const board = readPcbDoc(docs.find((d) => /\.pcbdoc$/i.test(d.name))!.bytes, 'Demo.PcbDoc');
    const sheets = docs.filter((d) => /\.schdoc$/i.test(d.name)).map((d) => ({ name: d.name, doc: readSchDoc(d.bytes, d.name) }));
    const p = { name: 'Demo', sheets, board, schLibs: [], pcbLibs: [], hierarchyMode: 2, variables: [] };
    const again = exportEagle(p), older = exportEagle(p, 7);
    const brd = (x: typeof again) => td.decode(x.files.find((f) => f.path.endsWith('.brd'))!.bytes);
    expect(brd(again)).toBe(td.decode(first.files.find((f) => f.path.endsWith('.brd'))!.bytes));
    expect(brd(older)).toContain('<eagle version="6.0">');
    expect(older.messages.some((m) => /unchanged since EAGLE's file was read/.test(m.message))).toBe(false);
  });
});

describe('the export types name the versions that open them (26.229)', () => {
  it('KiCad 8 and later, 7, 6; EAGLE 9, 6 and 7', () => {
    const by = new Map(EXPORTERS.map((e) => [e.id, e]));
    expect(EXPORTERS.map((e) => e.id).filter((i) => /kicad|eagle/.test(i))).toEqual(['kicad', 'kicad7', 'kicad6', 'eagle', 'eagle7']);
    expect(by.get('kicad')!.label).toBe('KiCad Project (KiCad 8 and later)');
    expect(by.get('kicad7')!.label).toBe('KiCad Project (KiCad 7)');
    expect(by.get('kicad6')!.label).toBe('KiCad Project (KiCad 6)');
    expect(by.get('eagle')!.label).toBe('EAGLE Design Files (EAGLE 9, Fusion)');
    expect(by.get('eagle7')!.label).toBe('EAGLE Design Files (EAGLE 6 and 7)');
    for (const id of ['kicad', 'eagle']) expect(by.get(id)!.note).toMatch(/refuses/);
    const k6 = by.get('kicad6')!.run(demo());
    expect(td.decode(k6.files.find((f) => f.path.endsWith('.kicad_pcb'))!.bytes)).toContain(`(version ${KICAD_FILE_VERSIONS[6].pcb})`);
    expect(td.decode(by.get('eagle7')!.run(demo()).files[0]!.bytes)).toContain('version="6.0"');
  });
});
