/**
 * 26.226, R25: panelising on the board.
 */
import { describe, expect, it } from 'vitest';
import { demoFiles, demoPcbDoc } from '../src/formats/synthetic/demo';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { defaultGerberSetup, gerberFiles } from '../src/formats/gerber/gerber';
import { PANEL_HOUSES, PANEL_NET, buildPanel, panelName, panelPlan, panelSetup, ruleNetName, usedSetup } from '../src/model/panel';
import { connections, runDrc } from '../src/model/drc';
import { evalQuery, queryContext } from '../src/model/query';
import { NO_NET, type PcbDocument, type PcbPrim } from '../src/model/pcb';
import { L } from '../src/model/layers';
import { mm, toMm } from '../src/core/units';
import { moveComponent, removePrims } from '../src/model/pcbEdit';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';

const board = () => readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
const demo = (dir = 'work') => memoryIo(Object.fromEntries(demoFiles().map((f) => [`${dir}/${f.name}`, f.bytes])));
const count = (d: PcbDocument, k: PcbPrim['kind']) => d.prims.filter((p) => p.kind === k).length;
const size = (b: { minX: number; minY: number; maxX: number; maxY: number }) => [+toMm(b.maxX - b.minX).toFixed(3), +toMm(b.maxY - b.minY).toFixed(3)];
const boxOf = (pts: { x: number; y: number }[]) => ({ minX: Math.min(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxX: Math.max(...pts.map((p) => p.x)), maxY: Math.max(...pts.map((p) => p.y)) });
const area = (pts: { x: number; y: number }[]) => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]!; return a + p.x * q.y - q.x * p.y; }, 0)) / 2;

describe('a panel of the board (26.226)', () => {
  it('the houses\' figures are the ones they publish, and a setup is made whole', () => {
    expect(PANEL_HOUSES.map((h) => h.id)).toEqual(['jlcpcb', 'pcbway', 'generic']);
    const j = panelSetup('jlcpcb'), p = panelSetup('pcbway');
    expect([toMm(j.gapX), toMm(j.railsY), toMm(j.biteHole), toMm(j.fiducialCopper), toMm(j.fiducialOpening), toMm(j.fiducialFromEdge), toMm(j.toolingHole)].map((v) => +v.toFixed(2))).toEqual([2, 5, 0.6, 1, 2, 3.85, 2]);
    expect([toMm(p.gapX), toMm(p.railsY), toMm(p.biteHole), toMm(p.fiducialCopper), toMm(p.fiducialOpening), toMm(p.toolingHole)].map((v) => +v.toFixed(2))).toEqual([1.6, 5, 0.6, 1, 1.7, 2]);
    // (0.35 to 0.4 mm from hole edge to hole edge, as JLCPCB says; 0.35 mm at least, as PCBWay says)
    expect(+toMm(j.bitePitch - j.biteHole).toFixed(2)).toBe(0.4);
    expect(PANEL_HOUSES.filter((h) => h.id !== 'generic').every((h) => /^https:\/\/(www\.)?(jlcpcb|pcbway)\.com\//.test(h.source))).toBe(true);
    const u = usedSetup({ ...j, columns: 0, rows: 2.7, join: 'vcut', gapX: mm(3) });
    expect([u.columns, u.rows, u.gapX, u.gapY]).toEqual([1, 2, 0, 0]);
    expect(usedSetup({ ...j, gapX: 0 }).gapX).toBe(mm(1));
  });

  it('tabs with mouse bites: the copies a space apart, tabs across every space, the holes on the boards\' edges, three fiducials and four tooling holes on the rails, one piece with its slots', () => {
    const doc = board(), s = panelSetup('jlcpcb', { columns: 2, rows: 3 }), plan = panelPlan(doc, s);
    expect(size(plan.board)).toEqual([40, 25]);
    expect(plan.cells.length).toBe(6);
    expect(size(plan.box)).toEqual([82, 93]);
    // Two tabs to an edge: 3 rows x 1 space across, 2 spaces up x 2 columns, and both rails x 2 columns
    expect(plan.tabs.length).toBe(3 * 2 + 2 * 2 * 2 + 2 * 2 * 2);
    // Five holes of 0.6 mm at 1 mm in a 5 mm tab, along each board's edge the tab joins
    expect(plan.bites.length).toBe((6 + 8) * 10 + 8 * 5);
    const edges = plan.cells.map((o) => ({ minX: plan.board.minX + o.x, maxX: plan.board.maxX + o.x, minY: plan.board.minY + o.y, maxY: plan.board.maxY + o.y }));
    expect(plan.bites.every((h) => edges.some((e) => (Math.abs(h.x - e.minX) < 2 || Math.abs(h.x - e.maxX) < 2) && h.y > e.minY && h.y < e.maxY
      || (Math.abs(h.y - e.minY) < 2 || Math.abs(h.y - e.maxY) < 2) && h.x > e.minX && h.x < e.maxX))).toBe(true);
    expect(plan.fiducials.length).toBe(3);
    expect(plan.tooling.length).toBe(4);
    // On the rails: 3.85 mm from the panel's edge for the fiducials, the middle of the rail for the holes
    expect(plan.fiducials.map((f) => +toMm(Math.min(f.y - plan.box.minY, plan.box.maxY - f.y)).toFixed(2))).toEqual([3.85, 3.85, 3.85]);
    expect(plan.tooling.every((t) => Math.abs(toMm(Math.min(t.y - plan.box.minY, plan.box.maxY - t.y)) - 2.5) < 1e-6)).toBe(true);
    // One piece: its outer edge is the panel's box, and what is routed away lies inside it
    expect(size(boxOf(plan.outline))).toEqual([82, 93]);
    expect(plan.cutouts.length).toBeGreaterThan(6);
    const solid = area(plan.outline) - plan.cutouts.reduce((a, c) => a + area(c), 0);
    const want = 6 * 40 * 25 + 2 * 82 * 5 + plan.tabs.length * 5 * 2;
    expect(Math.abs(solid / mm(1) ** 2 - want)).toBeLessThan(want * 0.01);
    expect(plan.vcuts).toEqual([]);
    expect(plan.notes).toEqual([]);
    // A part at the edge where a tab is broken off is named
    const c = doc.components.find((x) => x.designator === 'C1')!;
    moveComponent(doc, c.index, { x: plan.board.minX + mm(10) - c.at.x, y: plan.board.minY + mm(0.6) - c.at.y }, 0).apply();
    const told = panelPlan(doc, s).notes;
    expect(told.length).toBe(1);
    expect(told[0]).toMatch(/^A tab meets the board's edge beside C1: a part at the edge can be harmed when the board is broken out there/);
  });

  it('V-cuts: the boards touching, a line straight across the whole panel at every join, and what a house will not take is said', () => {
    const doc = board(), plan = panelPlan(doc, panelSetup('pcbway', { columns: 3, rows: 2, join: 'vcut' }));
    expect(size(plan.box)).toEqual([120, 60]);
    expect(plan.tabs.length + plan.bites.length + plan.cutouts.length).toBe(0);
    // Two between the columns; one between the rows and one at each rail
    const upright = plan.vcuts.filter(([a, b]) => a.x === b.x), level = plan.vcuts.filter(([a, b]) => a.y === b.y);
    expect([upright.length, level.length]).toEqual([2, 3]);
    expect(upright.every(([a, b]) => a.y < plan.box.minY && b.y > plan.box.maxY) && level.every(([a, b]) => a.x < plan.box.minX && b.x > plan.box.maxX)).toBe(true);
    expect(Math.abs(area(plan.outline) / mm(1) ** 2 - 120 * 60)).toBeLessThan(1);
    expect(plan.notes).toEqual([]);
    // JLCPCB V-cuts panels of 70 x 70 mm at least
    const small = panelPlan(doc, panelSetup('jlcpcb', { columns: 1, rows: 1, join: 'vcut' }));
    expect(small.notes.join('\n')).toMatch(/JLCPCB V-cuts panels of 70 x 70 mm at least: this one is 40\.0 x 35\.0 mm/);
    // Rails thinner than a house asks for, and no rails at all
    expect(panelPlan(doc, panelSetup('jlcpcb', { railsY: mm(3) })).notes.join('\n')).toMatch(/JLCPCB asks for rails of 5 mm at least: the top and bottom rails are 3 mm/);
    const bare = panelPlan(doc, panelSetup('generic', { railsY: 0 }));
    expect(bare.notes.join('\n')).toContain('a panel with no rails has none');
    expect(bare.fiducials.length + bare.tooling.length).toBe(0);
    // (with no rails the boards still hold each other by their tabs)
    expect(bare.notes.join('\n')).not.toContain('not held');
  });

  it('the panel is a board: every copy\'s objects in place with nets of its own, the first copy untouched, and it is saved and read back whole', () => {
    const src = board(), doc = board(), s = panelSetup('jlcpcb', { columns: 2, rows: 3 });
    const { plan, notes } = buildPanel(doc, s);
    expect(notes[0]).toMatch(/^6 boards \(2 x 3\) of 40 x 25 mm in a panel of 82 x 93 mm: 22 tabs with 180 mouse bite holes, 3 fiducials, 4 tooling holes$/);
    // The demo's legend lies under the board and its dimensions measure one board: they are left out, and it is said
    expect(notes.length).toBe(2);
    const out = Number(/(\d+) objects? outside the board's outline/.exec(notes[1]!)?.[1] ?? 0);
    expect(out).toBeGreaterThan(0);
    expect(notes[1]).toMatch(new RegExp(`and ${src.dimensions.length} dimensions$`));
    expect(doc.dimensions.length).toBe(0);
    expect(doc.components.length).toBe(src.components.length * 6);
    for (const k of ['track', 'via'] as const) expect(count(doc, k), k).toBe(count(src, k) * 6);
    const drawn = (d: PcbDocument) => count(d, 'track') + count(d, 'via') + count(d, 'text') + count(d, 'arc') + count(d, 'fill');
    expect(drawn(doc)).toBe((drawn(src) - out) * 6);
    expect(count(doc, 'pad')).toBe(count(src, 'pad') * 6 + 180 + 4 + 3);
    expect(doc.polygons.length).toBe(src.polygons.length * 6);
    // The first copy is the board as it was
    expect(doc.components.slice(0, src.components.length).map((c) => [c.designator, c.at.x, c.at.y])).toEqual(src.components.map((c) => [c.designator, c.at.x, c.at.y]));
    // Each further copy: the same parts, moved by its place in the panel
    src.components.forEach((c, i) => plan.cells.forEach((o, k) => {
      const m = doc.components[k * src.components.length + i]!;
      expect([m.designator, m.pattern, m.at.x, m.at.y, m.rotation, m.layer]).toEqual([c.designator, c.pattern, c.at.x + o.x, c.at.y + o.y, c.rotation, c.layer]);
    }));
    // Nets of its own for each copy, standing for the board's
    expect(doc.nets.length).toBe(src.nets.length * 6);
    expect(doc.nets.slice(src.nets.length, src.nets.length * 2).map((n) => n.name)).toEqual(src.nets.map((n) => `B2-${n.name}`));
    expect(doc.nets.slice(src.nets.length).every((n) => src.nets.some((b) => b.name === n.bag.get(PANEL_NET)))).toBe(true);
    expect(ruleNetName(doc.nets[src.nets.length * 5]!)).toBe(src.nets[0]!.name);
    const padsOf = (d: PcbDocument, c: number) => d.prims.filter((p) => p.kind === 'pad' && p.component === c);
    src.components.forEach((_, i) => {
      const a = padsOf(src, i), b = padsOf(doc, 3 * src.components.length + i);
      expect(b.map((p) => (p.kind === 'pad' && p.net !== NO_NET ? doc.nets[p.net]!.name : ''))).toEqual(a.map((p) => (p.kind === 'pad' && p.net !== NO_NET ? `B4-${src.nets[p.net]!.name}` : '')));
    });
    // A rule that names a net holds for every copy's net of that name
    const named = src.nets[0]!.name, ctx = queryContext(doc);
    const onNet = doc.prims.filter((p) => p.kind === 'track' && evalQuery(`InNet('${named}')`, p, ctx));
    expect(onNet.length).toBe(src.prims.filter((p) => p.kind === 'track' && p.net === 0).length * 6);
    // Nothing asks for a connection between boards, and the copies are checked as the board is
    expect(connections(doc).length).toBe(connections(src).length * 6);
    // The panel's own: its shape, the slots as cut-outs, unplated holes, fiducials on the top, the origin at its corner
    expect(size(boxOf(doc.board.outline))).toEqual([82, 93]);
    expect(doc.prims.filter((p) => p.kind === 'region' && p.boardCutout).length).toBe(plan.cutouts.length);
    const free = doc.prims.filter((p) => p.kind === 'pad' && p.component === NO_NET && !src.prims.some((q) => q.kind === 'pad' && q.at.x === p.at.x && q.at.y === p.at.y));
    expect(free.filter((p) => p.kind === 'pad' && p.hole > 0 && !p.plated).length).toBe(184);
    expect(free.filter((p) => p.kind === 'pad' && p.hole === 0 && p.layer === L.TOP).length).toBe(3);
    expect(doc.board.origin).toEqual({ x: plan.box.minX, y: plan.box.minY });
    // Saved and read back
    const back = readPcbDoc(writePcbDoc(doc), panelName('Demo.PcbDoc'));
    expect(back.name).toBe('Demo-Panel.PcbDoc');
    expect([back.components.length, back.nets.length, back.polygons.length, count(back, 'pad'), count(back, 'track'), count(back, 'via')]).toEqual([doc.components.length, doc.nets.length, doc.polygons.length, count(doc, 'pad'), count(doc, 'track'), count(doc, 'via')]);
    expect(size(boxOf(back.board.outline))).toEqual([82, 93]);
    expect(back.nets[src.nets.length]!.bag.get(PANEL_NET)).toBe(src.nets[0]!.name);
    expect(back.prims.filter((p) => p.kind === 'region' && p.boardCutout).length).toBe(plan.cutouts.length);
    // The rule check finds no more in a copy than in the board
    const before = runDrc(src).violations.length, after = runDrc(back).violations;
    expect(after.filter((v) => /un-?routed|short/i.test(v.rule + ' ' + v.message)).length).toBe(0);
    expect(before).toBe(0);
  });

  it('the fabrication files of a panel: the slots are in the outline\'s Gerber file, V-cut lines on the same layer with their words', () => {
    const doc = board(), tabs = board(), cut = board();
    const made = buildPanel(tabs, panelSetup('jlcpcb', { columns: 2, rows: 2 }));
    const gm1 = (d: PcbDocument) => gerberFiles(d, defaultGerberSetup(d), d.name).files.find((f) => /\.GM1$/i.test(f.name))!.text;
    const moves = (t: string) => (t.match(/D02\*/g) ?? []).length;
    // The panel's edge and every slot, a closed line each: without its slots the file has that many fewer
    const withSlots = moves(gm1(tabs));
    removePrims(tabs, tabs.prims.filter((p) => p.kind === 'region' && p.boardCutout)).apply();
    expect(withSlots - moves(gm1(tabs))).toBe(made.plan.cutouts.length);
    expect(made.plan.cutouts.length).toBeGreaterThan(4);
    const v = buildPanel(cut, panelSetup('jlcpcb', { columns: 2, rows: 2, join: 'vcut' }));
    expect(v.plan.vcuts.length).toBe(1 + 3);
    expect(cut.prims.filter((p) => p.kind === 'track' && p.layer === L.MECH1).length - doc.prims.filter((p) => p.kind === 'track' && p.layer === L.MECH1).length).toBe(4);
    expect(cut.prims.filter((p) => p.kind === 'text' && p.layer === L.MECH1 && p.text === 'V-CUT').length).toBe(2);
    expect(cut.nets.length).toBe(doc.nets.length * 4);
  });

  it('from the command line: panel writes the panel beside the board, and its files are made from it by one more line', async () => {
    const io = demo();
    expect(await cli(['panel', 'work', 'jlcpcb', '--columns', '2', '--rows', '3', '-o', 'out'], io)).toBe(0);
    expect(io.said.join('\n')).toMatch(/Demo-Panel\.PcbDoc: 6 boards \(2 x 3\) of 40 x 25 mm in a panel of 82 x 93 mm/);
    const panel = readPcbDoc(io.files.get('out/Demo-Panel.PcbDoc')!, 'Demo-Panel.PcbDoc');
    expect(panel.components.length).toBe(board().components.length * 6);
    // V-cuts with no fiducials, side rails as well
    const io2 = demo();
    expect(await cli(['panel', 'work/Demo.PcbDoc', 'pcbway', '--vcut', '--columns=3', '--rows=1', '--side-rails', '5', '--no-fiducials', '-o', 'out'], io2)).toBe(0);
    const p2 = readPcbDoc(io2.files.get('out/Demo-Panel.PcbDoc')!, 'Demo-Panel.PcbDoc');
    expect(size(boxOf(p2.board.outline))).toEqual([130, 35]);
    expect(p2.prims.filter((p) => p.kind === 'pad' && p.component === NO_NET && p.hole === 0 && p.layer === L.TOP && p.top.w === mm(1)).length).toBe(0);
    // The panel's fabrication files
    expect(await cli(['outputs', 'out/Demo-Panel.PcbDoc', 'gerber', 'drill', 'jlcpcb', '-o', 'fab'], io)).toBe(0);
    const names = [...io.files.keys()].filter((n) => n.startsWith('fab/')).map((n) => n.slice(4));
    expect(names).toEqual(expect.arrayContaining(['Demo-Panel.GTL', 'Demo-Panel.GM1', 'Demo-Panel.TXT', 'Demo-Panel-Gerber.zip', 'Demo-Panel-CPL-JLCPCB.csv']));
    const cpl = new TextDecoder().decode(io.files.get('fab/Demo-Panel-CPL-JLCPCB.csv')).trim().split('\r\n');
    expect(cpl.length - 1).toBe(panel.components.length);
    // What is not understood
    expect(await cli(['panel', 'work', 'nohouse'], demo())).toBe(2);
    expect(await cli(['panel', 'work', '--columns', '0'], demo())).toBe(2);
    expect(await cli(['panel', 'work/Demo.SchDoc'], demo())).toBe(2);
  });
});
