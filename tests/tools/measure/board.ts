/**
 * The measuring boards: boards of a stated number of objects, made by rule so that every build
 * measures the same ones. A board is rows of one cell, repeated: an eight-lead part with a chip part
 * on each lead, each lead routed to its chip part in three segments; the chip parts' other ends go
 * to ground through a via on one side of the cell and to the supply on the other. Ground is a pour
 * over the bottom side and the supply a pour over the top, so every net of the board is joined.
 * Nothing here is drawn from anybody's design.
 */
import { addTracks, addVias, addPolygon, replaceRules, repour } from '../../../src/model/pcbEdit';
import { newPolygonProps } from '../../../src/formats/altium/polygonProps';
import { layerToName, writeVertices } from '../../../src/formats/altium/pcbdoc';
import { L, type LayerId } from '../../../src/model/layers';
import { mil, mm } from '../../../src/core/units';
import type { Vec2 } from '../../../src/core/geom';
import type { PcbDocument } from '../../../src/model/pcb';
import { buildBoard } from '../showcase/pcb';
import { chip, soic8 } from '../showcase/parts';
import type { Part } from '../showcase/design';

/** A cell's size and its parts' places in it, mm. */
/** (chip: from a lead's pad to its chip part's middle, far enough for the chip part's designator, six characters on the largest board, to stand between them) */
export const CELL = { w: 29, h: 10, pitch: 2, out: 1.3, chip: 7.3, via: 1.3, shift: 1.3 };
const O = { x: mil(1000), y: mil(1000) };
const P = (x: number, y: number): Vec2 => ({ x: O.x + mm(x), y: O.y + mm(y) });
const EDGE = 3;   // the board's margin round the cells

interface Wire { net: string; pts: [number, number][] }
interface Hole { net: string; at: [number, number] }

/** The cell at (cx, cy), its centre: its parts, the tracks of its leads and the vias of its ground ends. */
function cell(k: number, cx: number, cy: number): { parts: Part[]; wires: Wire[]; holes: Hole[] } {
  const ic = soic8(), r = chip('1608', 'R'), c = chip('1608', 'C');
  const parts: Part[] = [], wires: Wire[] = [], holes: Hole[] = [];
  const nets: Record<string, string> = {};
  const left = ic.pads.filter((p) => p.x < 0).sort((a, b) => a.y - b.y), right = ic.pads.filter((p) => p.x > 0).sort((a, b) => a.y - b.y);
  for (const [side, pads] of [[-1, left], [1, right]] as const) {
    pads.forEach((pd, i) => {
      const net = `N${k}_${pd.name}`, rail = side < 0 ? 'GND' : 'VCC';
      nets[pd.name] = net;
      const fp = i % 2 ? c : r, y = cy + (i - (pads.length - 1) / 2) * CELL.pitch;
      const x = cx + pd.x + side * CELL.chip;
      const near = fp.pads.reduce((a, b) => (side * a.x < side * b.x ? a : b)), far = fp.pads.find((q) => q !== near)!;
      parts.push({ ref: `${i % 2 ? 'C' : 'R'}${k * 8 + Number(pd.name)}`, fp, x, y, rot: 0, comment: i % 2 ? '100n' : '10k', sym: i % 2 ? 'C' : 'R', nets: { [near.name]: net, [far.name]: rail }, sheet: 'IO', description: fp.description });
      // The lead straight out, across at 45 degrees to its chip part's row, and along the row to the pad
      const x0 = cx + pd.x, y0 = cy + pd.y, xa = x0 + side * CELL.out, xb = xa + side * Math.abs(y - y0);
      wires.push({ net, pts: [[x0, y0], [xa, y0], [xb, y], [x + near.x, y]] });
      if (side < 0) {
        const vx = x + far.x - CELL.via;
        wires.push({ net: rail, pts: [[x + far.x, y], [vx, y]] });
        holes.push({ net: rail, at: [vx, y] });
      }
    });
  }
  parts.unshift({ ref: `U${k + 1}`, fp: ic, x: cx, y: cy, rot: 0, comment: 'Amplifier', sym: 'IC', nets, sheet: 'IO', description: ic.description });
  return { parts, wires, holes };
}

/** How many objects one cell puts on a board (found by making one), for choosing how many cells a size takes. */
let perCell = 0;
function cellObjects(): number {
  if (!perCell) perCell = build(1, 1, false).prims.length;
  return perCell;
}

function pour(doc: PcbDocument, layer: LayerId, net: string, name: string, w: number, h: number): void {
  const index = doc.polygons.length;
  const bag = newPolygonProps(layerToName(layer), doc.nets.findIndex((n) => n.name === net), name, index);
  writeVertices(bag, ([[1, 1], [w - 1, 1], [w - 1, h - 1], [1, h - 1]] as [number, number][]).map(([x, y]) => ({ p: P(x, y) })));
  addPolygon(doc, bag).apply();
}

function build(cols: number, rows: number, pours: boolean): PcbDocument {
  const w = cols * CELL.w + 2 * EDGE, h = rows * CELL.h + 2 * EDGE;
  const parts: Part[] = [], wires: Wire[] = [], holes: Hole[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    // (the eight-lead part stands left of the cell's middle: the designators of the chip parts on its right want the room)
    const c = cell(j * cols + i, EDGE + (i + 0.5) * CELL.w - CELL.shift, EDGE + (j + 0.5) * CELL.h);
    parts.push(...c.parts); wires.push(...c.wires); holes.push(...c.holes);
  }
  const doc = buildBoard({ parts, fileName: 'Measure.PcbDoc', size: { w, h }, legends: () => undefined, classes: [['Supply', ['GND', 'VCC']]] });
  // The silkscreen's two rules as a board house takes them: 0.1 mm off the mask's openings, and a designator may touch a line
  for (const r of doc.rules) {
    if (r.bag.get('RULEKIND') === 'SilkToSolderMaskClearance') r.bag.set('MINSILKSCREENTOMASKGAP', '0.1mm');
    if (r.bag.get('RULEKIND') === 'SilkToSilkClearance') r.bag.set('SILKTOSILKCLEARANCE', '0mm');
  }
  replaceRules(doc, doc.rules).apply();
  const net = new Map(doc.nets.map((n, i) => [n.name, i]));
  addTracks(doc, wires.flatMap((wr) => wr.pts.slice(1).map((b, i) => ({ layer: L.TOP, a: P(...wr.pts[i]!), b: P(...b), width: mm(0.2), net: net.get(wr.net)! })))).apply();
  addVias(doc, holes.map((v) => ({ at: P(...v.at), diameter: mm(0.6), hole: mm(0.3), net: net.get(v.net)!, layerStart: L.TOP, layerEnd: L.BOTTOM }))).apply();
  if (pours) {
    pour(doc, L.BOTTOM, 'GND', 'GND_L2_P000', w, h);
    pour(doc, L.TOP, 'VCC', 'VCC_L1_P001', w, h);
    for (const p of doc.polygons) repour(doc, p.index).apply();
  }
  return doc;
}

/** The measuring board of about so many objects (its cells as near a square board as they come). */
export function measureBoard(objects: number): PcbDocument {
  const cells = Math.max(1, Math.round(objects / cellObjects()));
  // (a board about as wide as it is tall: the cell is about twice as wide as it is high)
  const cols = Math.max(1, Math.round(Math.sqrt((cells * CELL.h) / CELL.w))), rows = Math.max(1, Math.ceil(cells / cols));
  return build(cols, rows, true);
}
