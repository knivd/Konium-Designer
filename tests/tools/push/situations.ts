/**
 * Routing situations kept as tests, with their pictures (docs/routing): dense places where a route
 * made by hand in Push Obstacles has to move what is in its way. Each is a board of Konium's own
 * drawn here, the way the cursor goes, and what is asked of the outcome. tests/push218.test.ts
 * plays them all; `npm run routing-pictures` draws them before and after.
 */
import type { BBox, Vec2 } from '../../../src/core/geom';
import { mil } from '../../../src/core/units';
import { readPcbDoc } from '../../../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../../../src/formats/altium/newBoard';
import { PropertyBag } from '../../../src/formats/altium/props';
import { PcbEditor } from '../../../src/editors/pcb/PcbEditor';
import { addPads, addTracks, addVias } from '../../../src/model/pcbEdit';
import { connections, runDrc } from '../../../src/model/drc';
import { L, type LayerId } from '../../../src/model/layers';
import { NO_NET, type PcbDocument, type PcbTrack } from '../../../src/model/pcb';
import { diffPairBag } from '../../../src/model/diffPairs';
import { autoroute } from '../../../src/model/autoroute';
import { routingSampleDoc } from '../../../src/formats/synthetic/routingSample';
import { ruleKind } from '../../../src/formats/altium/rules';
import { handRoute, type DriveOptions, type Driven } from './drive';
import { boardSvg, type Mark } from './picture';

export const M = (x: number, y: number): Vec2 => ({ x: mil(x), y: mil(y) });
const win = (x0: number, y0: number, x1: number, y1: number): BBox => ({ minX: mil(x0), minY: mil(y0), maxX: mil(x1), maxY: mil(y1) });

/** An empty board with nets of these names (net 0 is the first). */
export function blank(nets: string[]): PcbDocument {
  const doc = readPcbDoc(newPcbDocBytes('Routing.PcbDoc'), 'Routing.PcbDoc');
  for (const name of nets) doc.nets.push({ index: doc.nets.length, name, bag: PropertyBag.from({ NAME: name, VISIBLE: 'TRUE' }) });
  // (so that the board can be written to a file as it is: the browser check opens one in the program)
  for (const part of ['Nets6', 'DifferentialPairs6', 'Rules6']) doc.dirty.add(part);
  return doc;
}
const pad = (x: number, y: number, net: number, size = 40, layer: LayerId = L.TOP) => ({ name: '1', layer, at: M(x, y), w: mil(size), h: mil(size), shape: 'round' as const, net });
const track = (x0: number, y0: number, x1: number, y1: number, net: number, layer: LayerId = L.TOP, width = 10) => ({ layer, a: M(x0, y0), b: M(x1, y1), width: mil(width), net });
const via = (x: number, y: number, net: number) => ({ at: M(x, y), diameter: mil(28), hole: mil(14), net });

export interface Situation {
  name: string;
  /** What it shows, as the picture's caption. */
  title: string;
  window: BBox;
  build: () => PcbDocument | Promise<PcbDocument>;
  /** The cursor's turning points (a click at each). */
  way: Vec2[];
  drive?: DriveOptions;
  /** Stops that are right: the route is meant to be held here (the reason it must give). */
  stops?: string;
}

export interface Played { before: PcbDocument; after: PcbDocument; driven: Driven; violations: ReturnType<typeof runDrc>['violations']; open: [number, number]; svg: [string, string] }

/** A copy of a board as it stands (the play changes the one it is given). */
const copyOf = (doc: PcbDocument): PcbDocument => ({ ...doc, prims: doc.prims.map((p) => ({ ...p })) }) as PcbDocument;

export async function play(s: Situation): Promise<Played> {
  const doc = await s.build();
  const before = copyOf(doc);
  const open0 = connections(doc).length;
  const ed = new PcbEditor(doc);
  ed.scene();
  const driven = handRoute(ed, s.way, s.drive);
  const after = ed.doc;
  const violations = runDrc(after, new Set(['Clearance', 'ShortCircuit'])).violations;
  const marks: Mark[] = [...driven.stops.map((x) => ({ at: x.at, label: x.why, colour: '#ff6b6b' })), ...violations.slice(0, 30).map((v) => ({ at: v.at, colour: '#7CFC00' }))];
  const path = [{ pts: s.way, dashed: true }];
  return {
    before, after, driven, violations, open: [open0, connections(after).length],
    svg: [boardSvg(before, { window: s.window, width: 900, paths: path, title: `${s.title}: before` }), boardSvg(after, { window: s.window, width: 900, paths: path, marks, title: `${s.title}: after` })],
  };
}

/** The free tracks of a net as they lie on a board. */
export const tracksOf = (doc: PcbDocument, net: number, layer?: LayerId): PcbTrack[] =>
  doc.prims.filter((p): p is PcbTrack => p.kind === 'track' && p.net === net && p.component === NO_NET && (layer === undefined || p.layer === layer));

/** Six tracks of six nets side by side at the least pitch the rules allow (10 mil wide, 10 mil apart). */
function bundle(doc: PcbDocument, firstNet: number, n: number, x0: number, x1: number, y0: number, pitch = 20, layer: LayerId = L.TOP): void {
  addTracks(doc, Array.from({ length: n }, (_, k) => track(x0, y0 + pitch * k, x1, y0 + pitch * k, firstNet + k, layer))).apply();
}

/** The routing example (Tools › Smart Router's own board), routed by the autorouter as far as it gets. */
export async function routedExample(): Promise<PcbDocument> {
  const doc = await routingSampleDoc();
  const r = await autoroute(doc, connections(doc), { ripUp: true });
  addTracks(doc, r.tracks).apply();
  addVias(doc, r.vias).apply();
  return doc;
}

export const SITUATIONS: Situation[] = [
  {
    name: 'bundle', title: 'A route dips into six tracks at the least pitch: all six give way, one after the other',
    window: win(1400, 2600, 4600, 3300),
    build: () => {
      const doc = blank(['R', 'A', 'B', 'C', 'D', 'E', 'F']);
      addPads(doc, [pad(1800, 2700, 0), pad(4200, 2700, 0)]).apply();
      bundle(doc, 1, 6, 1500, 4500, 3000);
      return doc;
    },
    way: [M(1800, 2700), M(2300, 2960), M(3000, 3000), M(3700, 3040), M(4200, 2700)],
  },
  {
    name: 'spring', title: 'The same route abandoned: every track is back where it was',
    window: win(1400, 2600, 4600, 3300),
    build: () => {
      const doc = blank(['R', 'A', 'B', 'C', 'D', 'E', 'F']);
      addPads(doc, [pad(1800, 2700, 0), pad(4200, 2700, 0)]).apply();
      bundle(doc, 1, 6, 1500, 4500, 3000);
      return doc;
    },
    way: [M(1800, 2700), M(2300, 2960), M(3000, 3000), M(3700, 3040)],
    drive: { end: 'abandon' },
  },
  {
    name: 'via', title: 'A free via in the way moves aside with its tracks, on both layers; on the bottom it pushes the track beside it',
    window: win(2300, 2850, 3100, 3200),
    build: () => {
      const doc = blank(['R', 'V', 'N']);
      addPads(doc, [pad(1900, 3000, 0), pad(3500, 3000, 0), pad(2700, 3300, 1), pad(3400, 2920, 1, 40, L.BOTTOM), pad(2400, 3050, 2, 40, L.BOTTOM), pad(3500, 3050, 2, 40, L.BOTTOM)]).apply();
      addVias(doc, [via(2700, 3020, 1)]).apply();
      addTracks(doc, [track(2700, 3020, 2700, 3300, 1), track(2700, 3020, 3300, 3020, 1, L.BOTTOM), track(3300, 3020, 3400, 2920, 1, L.BOTTOM), track(2400, 3050, 3500, 3050, 2, L.BOTTOM)]).apply();
      return doc;
    },
    way: [M(1900, 3000), M(3500, 3000)],
  },
  {
    name: 'via-chain', title: 'A track pushed onto a via pushes the via in its turn',
    window: win(2400, 2850, 3100, 3100),
    build: () => {
      const doc = blank(['R', 'A', 'V']);
      addPads(doc, [pad(1900, 2900, 0), pad(3500, 2900, 0), pad(1900, 3000, 1), pad(3500, 3000, 1), pad(2700, 3300, 2), pad(3300, 3300, 2, 40, L.BOTTOM)]).apply();
      addTracks(doc, [track(1900, 3000, 1960, 2940, 1), track(1960, 2940, 3440, 2940, 1), track(3440, 2940, 3500, 3000, 1)]).apply();
      addVias(doc, [via(2700, 2970, 2)]).apply();
      addTracks(doc, [track(2700, 2970, 2700, 3300, 2), track(2700, 2970, 3030, 3300, 2, L.BOTTOM), track(3030, 3300, 3300, 3300, 2, L.BOTTOM)]).apply();
      return doc;
    },
    way: [M(1900, 2900), M(2200, 2925), M(3200, 2925), M(3500, 2900)],
  },
  {
    name: 'wall', title: 'Tracks with fixed pads behind them: the route pushes while there is room and is held when there is none',
    window: win(2200, 2850, 3300, 3200),
    build: () => {
      const doc = blank(['R', 'A', 'B', 'C', 'P']);
      addPads(doc, [pad(1900, 2800, 0), pad(3500, 2800, 0)]).apply();
      bundle(doc, 1, 3, 1800, 3600, 3000);
      // A row of pads 35 mil above the last track: room for one more track's worth of push, not two
      addPads(doc, Array.from({ length: 9 }, (_, k) => pad(2000 + 180 * k, 3100, 4, 50))).apply();
      return doc;
    },
    way: [M(1900, 2800), M(2300, 2985), M(2700, 2985), M(2740, 3025), M(3100, 3025), M(3500, 2800)],
    stops: 'no room',
  },
  {
    name: 'pair', title: 'A differential pair in the way is pushed as a pair: the two keep the gap they ran at',
    window: win(2200, 2850, 3300, 3200),
    build: () => {
      const doc = blank(['R', 'D_P', 'D_N']);
      doc.diffPairs = [diffPairBag('D', 'D_P', 'D_N')];
      // The rule for all copper asks 6 mil; the pair runs at 10 mil, as its own rule asks
      for (const r of doc.rules) if (ruleKind(r) === 'Clearance') { r.bag.set('GAP', '6mil'); r.bag.set('GENERICCLEARANCE', '6mil'); r.bag.delete('OBJECTCLEARANCES'); }
      addPads(doc, [pad(1900, 2800, 0), pad(3500, 2800, 0)]).apply();
      addTracks(doc, [track(1800, 3000, 3700, 3000, 1), track(1800, 3020, 3700, 3020, 2)]).apply();
      return doc;
    },
    way: [M(1900, 2800), M(2400, 2992), M(3000, 2992), M(3500, 2800)],
  },
  {
    name: 'own-via', title: 'The route changes layer beside tracks on the other side: its via makes room for itself there',
    window: win(2300, 2750, 3100, 3200),
    build: () => {
      const doc = blank(['R', 'A', 'B', 'C']);
      addPads(doc, [pad(2000, 3000, 0), pad(3400, 2800, 0, 40, L.BOTTOM)]).apply();
      bundle(doc, 1, 3, 1800, 3600, 3010, 20, L.BOTTOM);
      return doc;
    },
    way: [M(2000, 3000), M(2700, 3000), M(2900, 2800), M(3400, 2800)],
    drive: { keys: { 1: '*' } },
  },
  {
    name: 'multi', title: 'Three tracks routed at once push the tracks in their way together',
    window: win(1900, 2650, 3600, 3250),
    build: () => {
      const doc = blank(['M1', 'M2', 'M3', 'A', 'B', 'C', 'D']);
      addPads(doc, [0, 1, 2].map((k) => pad(2000, 2760 + 40 * k, k, 24))).apply();
      bundle(doc, 3, 4, 1800, 3700, 2990);
      return doc;
    },
    way: [M(2000, 2800), M(2400, 2975), M(3100, 2975), M(3300, 2775), M(3500, 2775)],
    drive: { tool: 'multi', select: [M(2000, 2760), M(2000, 2800), M(2000, 2840)] },
  },
  {
    name: 'pair-route', title: 'A differential pair being routed pushes the tracks in its way',
    window: win(1900, 2650, 3600, 3250),
    build: () => {
      const doc = blank(['D_P', 'D_N', 'A', 'B', 'C', 'D']);
      doc.diffPairs = [diffPairBag('D', 'D_P', 'D_N')];
      addPads(doc, [0, 1].map((k) => pad(2000, 2780 + 40 * k, k, 24))).apply();
      bundle(doc, 2, 4, 1800, 3700, 2990);
      return doc;
    },
    way: [M(2000, 2780), M(2400, 2975), M(3100, 2975), M(3300, 2775), M(3500, 2775)],
    drive: { tool: 'pair' },
  },
  {
    name: 'example', title: 'The routing example, routed: a ground pad the autorouter left shut in is brought out by hand through the densest corner',
    window: win(2080, 1380, 2880, 1760),
    build: routedExample,
    // From C6's ground pad out past the reset track, a via beside the two bottom tracks to the UART header, down the bottom side and along to the header's ground pin
    way: [M(2244.685, 1615), M(2300, 1615), M(2385, 1530), M(2385, 1470), M(2430.2, 1424.8), M(2834.6457, 1424.8031)],
    drive: { keys: { 1: '*' } },
  },
];
