/**
 * What a part meets while it is moved, dragged, copied or placed on a sheet: it goes to where one of its pins touches a pin or a
 * wire, on the snap grid or off it, and what touches is marked. And the library editors' mark on the reference point: a switch, off.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mil } from '../src/core/units';
import type { Vec2 } from '../src/core/geom';
import { settings, updateSettings } from '../src/core/settings';
import type { ToolPointer } from '../src/core/tools';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { newSchDoc } from '../src/formats/altium/schdoc';
import { demoSchDoc } from '../src/formats/synthetic/demo';
import { SchEditor } from '../src/editors/sch/SchEditor';
import { SchMoveTool, type MoveMode } from '../src/editors/sch/SchMoveTool';
import { SchPasteTool } from '../src/editors/sch/SchPasteTool';
import { addRecords, wireBag } from '../src/model/schEdit';
import { schClipOf } from '../src/model/schClip';
import { ownSpots, Standing } from '../src/model/schLanding';
import { withChildren } from '../src/model/schTransform';
import type { SchDocument } from '../src/model/sch';
import { MENUBAR, type MenuSpec } from '../src/app/menus/ad17.gen';
import '../src/app/menus';
import { commands } from '../src/core/commands';
import '../src/app/commands';

const src = readSchDoc(demoSchDoc(), 'Demo.SchDoc');
const comp = (d: SchDocument, des: string) => d.objects.find((o) => o.kind === 'component' && o.designator === des)! as Extract<SchDocument['objects'][number], { kind: 'component' }>;
const at = (raw: Vec2, ed?: SchEditor): ToolPointer => ({ world: ed ? ed.snapPointer(raw) : raw, raw, button: 0, shift: false, ctrl: false, alt: false });
/** The connecting points of a part. */
const ends = (d: SchDocument, index: number) => ownSpots(d, withChildren(d, [index])).map((s) => s.at).sort((a, b) => a.x - b.x || a.y - b.y);
const P = (x: number, y: number): Vec2 => ({ x: mil(x), y: mil(y) });
/** An empty sheet with these wires, and C1 of the demo placed on it with its first pin's end at `pin`; a snap grid of 10 mil. */
function sheet(wires: Vec2[][], pin?: Vec2) {
  const doc = newSchDoc('X.SchDoc'), ed = new SchEditor(doc); ed.customGrid = mil(10); ed.electricalGrid = true; ed.electricalRange = mil(40);
  if (wires.length) ed.undo.transact('w', (tx) => tx.add(addRecords(doc, wires.map((w) => wireBag(w)))));
  const c1 = comp(src, 'C1'), first = ends(src, c1.index)[0]!, clip = schClipOf(src, [c1.index], first)!;
  if (pin) { const on = ed.electricalGrid; ed.electricalGrid = false; ed.setTool(new SchPasteTool(ed, clip)); ed.tool.pointerMove!(at(pin)); ed.tool.pointerDown!(at(pin)); ed.electricalGrid = on; }
  return { doc, ed, clip, part: () => doc.objects.filter((o) => o.kind === 'component').at(-1)!.index };
}
const dots = (ed: SchEditor) => (ed.tool.overlay?.()?.circles ?? []).map((c) => c.c);

describe('a copy on the cursor', () => {
  it('goes to the end of a wire that is off the grid, is marked there, and lands there', () => {
    const { doc, ed, clip, part } = sheet([[P(1003, 2007), P(1003, 2500)]]);
    ed.setTool(new SchPasteTool(ed, clip)); ed.tool.pointerMove!(at(P(1025, 1985), ed));
    expect(ends(doc, part())[0]).toEqual(P(1003, 2007)); expect(dots(ed)).toEqual([P(1003, 2007)]);
    ed.tool.pointerDown!(at(P(1025, 1985), ed)); expect(ends(doc, part())[0]).toEqual(P(1003, 2007)); expect(ed.tool.id).toBe('select');
  });
  it('further off than the range, or with the electrical grid off, keeps to the snap grid and has no mark', () => {
    const { doc, ed, clip, part } = sheet([[P(1003, 2007), P(1003, 2500)]]);
    ed.setTool(new SchPasteTool(ed, clip)); ed.tool.pointerMove!(at(P(1044, 1978), ed)); expect(ends(doc, part())[0]).toEqual(P(1040, 1980)); expect(dots(ed)).toEqual([]);
    ed.electricalGrid = false; ed.tool.pointerMove!(at(P(1012, 2001), ed)); expect(ends(doc, part())[0]).toEqual(P(1010, 2000)); expect(dots(ed)).toEqual([]);
  });
  it('onto the middle of a wire: across it exactly, along it by the grid', () => {
    const { doc, ed, clip, part } = sheet([[P(500, 2007), P(3000, 2007)]]);
    ed.setTool(new SchPasteTool(ed, clip)); ed.tool.pointerMove!(at(P(1512, 1990), ed)); expect(ends(doc, part())[0]).toEqual(P(1510, 2007)); expect(dots(ed)).toContainEqual(P(1510, 2007));
  });
  it('meets another part pin to pin, and each pin that touches has its mark', () => {
    const { doc, ed, clip, part } = sheet([], P(1003, 2007)), there = ends(doc, part());
    ed.setTool(new SchPasteTool(ed, clip)); ed.tool.pointerMove!(at(P(1010, 2020), ed)); expect(ends(doc, part())).toEqual(there); expect(dots(ed).length).toBe(there.length); expect(there.length).toBe(2);
  });
  it('turned, still by its pins', () => {
    const { doc, ed, clip, part } = sheet([[P(1003, 2007), P(1003, 2500)]]);
    ed.setTool(new SchPasteTool(ed, clip)); ed.tool.key!('Space'); ed.tool.pointerMove!(at(P(1000, 2000), ed)); expect(ends(doc, part())).toContainEqual(P(1003, 2007)); expect(dots(ed)).toEqual([P(1003, 2007)]);
  });
});

describe('a part that is moved or dragged', () => {
  const grab = (ed: SchEditor, i: number, mode: MoveMode, from: Vec2) => { ed.setTool(new SchMoveTool(ed, mode, [i], from, true)); return (dx: number, dy: number) => ed.tool.pointerMove!(at({ x: from.x + mil(dx), y: from.y + mil(dy) }, ed)); };
  it('goes to a wire\'s end within range, with a mark, and stays there when it is let go', () => {
    const { doc, ed, part } = sheet([[P(1503, 2007), P(1503, 1500)]], P(1000, 2000)), i = part(), go = grab(ed, i, 'move', P(1000, 2000));
    go(480, 0); expect(ends(doc, i)[0]).toEqual(P(1503, 2007)); expect(dots(ed)).toEqual([P(1503, 2007)]);
    ed.tool.pointerUp!(at(P(1480, 2000), ed), true); expect(ends(doc, i)[0]).toEqual(P(1503, 2007)); ed.undo.undo(); expect(ends(doc, i)[0]).toEqual(P(1000, 2000));
  });
  it('is not held back by what it was joined to; once it has been away it can come back to it', () => {
    const { doc, ed, part } = sheet([[P(1003, 2007), P(1003, 2500)]], P(1003, 2007)), i = part(), go = grab(ed, i, 'move', P(1003, 2007));
    go(20, 0); expect(ends(doc, i)[0]!.x).toBeGreaterThan(mil(1010)); expect(dots(ed)).toEqual([]);
    go(200, 0); go(20, 0); expect(ends(doc, i)[0]).toEqual(P(1003, 2007)); expect(dots(ed)).toEqual([P(1003, 2007)]);
  });
  it('dragged, its own wires come along and are not what it lands on; another wire is', () => {
    const { doc, ed, part } = sheet([[P(1000, 2000), P(1000, 2500)], [P(1303, 2007), P(1600, 2007)]], P(1000, 2000)), i = part(), go = grab(ed, i, 'drag', P(1000, 2000));
    go(30, 100); expect(dots(ed)).toEqual([]); expect(ends(doc, i)[0]).toEqual(P(1030, 2100));
    go(290, 0); expect(ends(doc, i)[0]).toEqual(P(1303, 2007)); expect(dots(ed)).toEqual([P(1303, 2007)]);
    expect(doc.objects.some((o) => o.kind === 'wire' && o.pts.some((p) => p.x === mil(1303) && p.y === mil(2007)) && o.pts.some((p) => p.y === mil(2500)))).toBe(true);
  });
  it('Esc puts it back and leaves no mark', () => {
    const { doc, ed, part } = sheet([[P(1503, 2007), P(1503, 1500)]], P(1000, 2000)), i = part(), go = grab(ed, i, 'move', P(1000, 2000)); go(480, 0); ed.tool.key!('Escape'); expect(ends(doc, i)[0]).toEqual(P(1000, 2000)); expect(dots(ed)).toEqual([]);
  });
});

describe('what can meet what', () => {
  it('a pin meets wires and not a bus; a bend of a wire is met as an end is; the nearest is taken', () => {
    const { doc, part } = sheet([[P(1000, 1000), P(1000, 1500), P(1400, 1500)]], P(3000, 3000)), i = part(), spots = ownSpots(doc, withChildren(doc, [i])).slice(0, 1).map((s) => ({ ...s, at: { x: 0, y: 0 } }));
    const s = new Standing(doc, new Set(withChildren(doc, [i]))); expect(spots[0]).toMatchObject({ wire: true, bus: false });
    expect(s.snap(spots, P(1020, 1510), P(1020, 1510), mil(40))).toEqual(P(1000, 1500)); expect(s.landed(spots, P(1000, 1200))).toEqual([P(1000, 1200)]); expect(s.snap(spots, P(1030, 1200), P(1030, 1200), mil(40))).toEqual(P(1000, 1200)); expect(s.snap(spots, P(1050, 1200), P(1050, 1200), mil(40))).toBeNull(); expect(s.snap(spots, P(1000, 1200), P(1000, 1200), 0)).toBeNull();
    const bus = new Standing({ ...doc, objects: doc.objects.map((o) => (o.kind === 'wire' ? { ...o, kind: 'bus' } : o)) } as SchDocument, new Set(withChildren(doc, [i]))); expect(bus.snap(spots, P(1000, 1200), P(1000, 1200), mil(40))).toBeNull(); expect(bus.landed([{ at: { x: 0, y: 0 }, wire: true, bus: true }], P(1000, 1200))).toHaveLength(1);
  });
  it('a sheet of ten thousand wires and a part of five hundred pins: quick enough to follow the cursor', () => {
    const { doc } = sheet(Array.from({ length: 10_000 }, (_, k) => [P(100 * (k % 100), 50 * Math.floor(k / 100)), P(100 * (k % 100) + 60, 50 * Math.floor(k / 100))])), spots = Array.from({ length: 500 }, (_, k) => ({ at: P(0, 10 * k), wire: true, bus: false }));
    const s = new Standing(doc, new Set()), t = performance.now(); for (let k = 0; k < 20; k++) { s.snap(spots, P(5000 + k, 100), P(5000, 100), mil(40)); s.landed(spots, P(5000, 100)); } expect((performance.now() - t) / 20).toBeLessThan(60);
  });
});

describe('the reference point\'s mark in the library editors', () => {
  afterEach(() => updateSettings({ libShowReference: false }));
  it('is off to begin with; View › Show Reference Point turns it on and off in both', () => {
    expect(settings.libShowReference).toBe(false); const c = commands.get('lib.showReference')!; expect(c.checked!()).toBe(false); void c.run(); expect(settings.libShowReference).toBe(true); expect(c.checked!()).toBe(true); void c.run(); expect(settings.libShowReference).toBe(false);
    for (const scope of ['schlib', 'pcblib']) { const view = MENUBAR[scope]!.find((m): m is [string, MenuSpec[]] => Array.isArray(m) && m[0] === '&View')!; expect(view[1].at(-1), scope).toEqual(['Show Reference Point', 'lib.showReference']); }
  });
});
