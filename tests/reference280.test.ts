/**
 * 26.280: Edit › Set Reference › Centre takes the middle of a footprint's copper and of nothing else: what the overlay has
 * beside it (a dot at pin 1, an outline that reaches further one way) is no part of it. The reference point is told to the view, which marks it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mil } from '../src/core/units';
import { updateSettings } from '../src/core/settings';
import { PcbLibEditor } from '../src/editors/pcb/PcbLibEditor';
import { SchLibEditor } from '../src/editors/sch/SchLibEditor';
import { encodeArc, encodePad, encodeText, encodeTrack } from '../src/formats/altium/pcbdoc';
import { demoSchLib } from '../src/formats/synthetic/demoLib';
import { writePcbLib } from '../src/formats/altium/pcblib';
import type { PcbRawRecord } from '../src/formats/altium/framing';
import { L } from '../src/model/layers';
import { openPcbLib } from '../src/model/pcbLib';
import { openSchLib } from '../src/model/schLib';

const pad = (name: string, x: number, y: number, w = 40, h = 40, more: Partial<Parameters<typeof encodePad>[0]> = {}) => encodePad({ name, layer: L.TOP, at: { x: mil(x), y: mil(y) }, w: mil(w), h: mil(h), shape: 'rect', ...more });
const dot = (x: number, y: number) => encodeArc({ layer: L.TOP_OVERLAY, c: { x: mil(x), y: mil(y) }, r: mil(8), start: 0, end: 360, width: mil(8) });
const line = (layer: number, x0: number, y0: number, x1: number, y1: number) => encodeTrack({ layer, a: { x: mil(x0), y: mil(y0) }, b: { x: mil(x1), y: mil(y1) }, width: mil(6) });
const editor = (...records: PcbRawRecord[]) => new PcbLibEditor(openPcbLib(writePcbLib([{ name: 'EX', description: '', height: '0mil', records }]), 'Example.PcbLib'));
const middle = (e: PcbLibEditor) => { const c = e.centre()!; return [c.x / mil(1), c.y / mil(1)]; };
afterEach(() => updateSettings({ libShowReference: false }));

describe('the centre of a footprint (26.280)', () => {
  const four = [pad('1', 0, 0), pad('2', 0, -100), pad('3', 200, -100), pad('4', 200, 0)];
  it('is the pads\', with a dot at pin 1 or without one', () => {
    expect(middle(editor(...four))).toEqual([100, -50]);
    expect(middle(editor(...four, dot(-60, 30)))).toEqual([100, -50]);
  });
  it('is not moved by an outline, a courtyard, a name or a line on a drawing layer that reaches further one way', () => {
    const more = [line(L.TOP_OVERLAY, -50, 300, 250, 300), line(L.MECH1, 0, 0, 900, 0), encodeText({ layer: L.TOP_OVERLAY, at: { x: mil(400), y: 0 }, height: mil(40), text: '.Designator' })];
    expect(middle(editor(...four, ...more))).toEqual([100, -50]);
  });
  it('goes by the outer edges of pads of different sizes, as they are turned', () => {
    // A tab 100 mil long on the right, 20 mil pads on the left: from -10 to 150
    expect(middle(editor(pad('1', 0, 0, 20, 20), pad('2', 100, 0, 100, 40)))).toEqual([70, 0]);
    // The tab stands on end when it is turned by 90 degrees: from -10 to 120
    expect(middle(editor(pad('1', 0, 0, 20, 20), pad('2', 100, 0, 100, 40, { rotation: 90 })))).toEqual([55, 0]);
  });
  it('is the same while the pads\' layer is hidden', () => {
    const e = editor(...four, dot(-60, 30)); e.hidden.add(L.TOP); expect(e.layerVisible(L.TOP)).toBe(false);
    expect(middle(e)).toEqual([100, -50]);
  });
  it('takes everything on a copper layer, and nothing of the masks, the paste or a hole without copper', () => {
    expect(middle(editor(...four, line(L.TOP, 0, 0, 397, 0)))).toEqual([190, -50]);   // a track on the top layer, to 400 with its round end
    expect(middle(editor(...four, pad('', 500, 0, 40, 40, { layer: L.TOP_PASTE }), line(L.TOP_SOLDER, 0, 0, 700, 0)))).toEqual([100, -50]);
    const peg = (w: number) => pad('', 500, 0, w, w, { layer: L.MULTI, shape: 'round', hole: mil(60), plated: false });
    expect(middle(editor(...four, peg(60)))).toEqual([100, -50]); expect(middle(editor(...four, peg(80)))).toEqual([260, -40]);
  });
  it('without copper is that of the mechanical layers, not of a name there or of the overlay; and none without those', () => {
    const name = encodeText({ layer: L.MECH1, at: { x: mil(400), y: 0 }, height: mil(40), text: '.Designator' });
    expect(middle(editor(line(L.MECH1, 0, 0, 100, 0), line(L.MECH1 + 12, 0, 50, 300, 50), name, dot(-60, 30)))).toEqual([150, 25]);
    expect(middle(editor(line(L.MECH1, 0, 0, 900, 0), ...four))).toEqual([100, -50]);
    expect(editor(name, dot(-60, 30)).centre()).toBeNull(); expect(editor().centre()).toBeNull();
  });
  it('set as the reference point, puts the pads evenly about it, and one Undo puts them back', () => {
    const e = editor(...four, dot(-60, 30)), at = () => e.doc.prims.flatMap((p) => (p.kind === 'pad' ? [[p.at.x / mil(1), p.at.y / mil(1)]] : []));
    expect(e.setReference(e.centre()!)).toBe(true);
    expect(at()).toEqual([[-100, 50], [-100, -50], [100, -50], [100, 50]]); expect(middle(e).map(Math.abs)).toEqual([0, 0]);
    expect(e.setReference(e.centre()!)).toBe(false);   // it is there already
    e.undo.undo(); expect(at()).toEqual([[0, 0], [0, -100], [200, -100], [200, 0]]);
  });
});

describe('the mark on the reference point (26.280)', () => {
  it('is the view\'s to draw, over everything: at 0, 0 in a footprint and in a symbol, where it is asked for (26.282: off to begin with)', () => {
    const f = editor(pad('1', 0, 0)), s = new SchLibEditor(openSchLib(demoSchLib(), 'Demo.SchLib'));
    expect([f.referencePoint(), s.referencePoint()]).toEqual([null, null]);
    updateSettings({ libShowReference: true });
    expect([f.referencePoint(), s.referencePoint()]).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
  });
});
