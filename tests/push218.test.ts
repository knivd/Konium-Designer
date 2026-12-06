import { describe, expect, it } from 'vitest';
import { SITUATIONS, M, play, tracksOf, type Played } from './tools/push/situations';
import { hullRings, insideRuns, meets, nearest, pointAt, pointInside, tidy, unite, walk } from '../src/model/hull';
import { dragEnd } from '../src/model/shove';
import { distance } from '../src/model/drc';
import { L } from '../src/model/layers';
import { mil } from '../src/core/units';
import type { PcbTrack, PcbVia } from '../src/model/pcb';
import type { Vec2 } from '../src/core/geom';

const PICTURES = import.meta.glob('../docs/routing/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const picture = (name: string) => PICTURES[`../docs/routing/${name}`];

const played = new Map<string, Promise<Played>>();
const get = (name: string) => { let p = played.get(name); if (!p) { p = play(SITUATIONS.find((s) => s.name === name)!); played.set(name, p); } return p; };
const principal = (a: Vec2, b: Vec2) => { const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y); return dx <= 1 || dy <= 1 || Math.abs(dx - dy) <= 1; };
const ends = (ts: PcbTrack[]) => { const k = (p: Vec2) => `${p.x},${p.y}`, n = new Map<string, number>(); for (const t of ts) for (const p of [t.a, t.b]) n.set(k(p), (n.get(k(p)) ?? 0) + 1); return [...n].filter(([, c]) => c === 1).map(([p]) => p).sort(); };
const gapBetween = (a: PcbTrack[], b: PcbTrack[]) => Math.min(...a.flatMap((p) => b.map((q) => distance({ t: 'seg', a: p.a, b: p.b, r: p.width / 2 }, { t: 'seg', a: q.a, b: q.b, r: q.width / 2 }))));

describe('hulls (26.218)', () => {
  it('about a track along an axis or at 45°: eight sides, each along an axis or at 45°, nowhere nearer than asked and at the sides no further', () => {
    for (const [a, b] of [[M(0, 0), M(100, 0)], [M(0, 0), M(70, 70)], [M(0, 0), M(0, -50)], [M(10, 20), M(-60, 90)]] as [Vec2, Vec2][]) {
      const [ring] = hullRings({ t: 'seg', a, b, r: mil(5) }, mil(15));
      expect(ring!.length).toBe(8);
      ring!.forEach((p, i) => expect(principal(p, ring![(i + 1) % 8]!)).toBe(true));
      const d = ring!.map((p) => distance({ t: 'circle', c: p, r: 0 }, { t: 'seg', a, b, r: 0 }));
      expect(Math.min(...d)).toBeGreaterThanOrEqual(mil(20));
      // The middle of each side lies at the distance asked, or a fraction of a unit beyond
      const mids = ring!.map((p, i) => ({ x: (p.x + ring![(i + 1) % 8]!.x) / 2, y: (p.y + ring![(i + 1) % 8]!.y) / 2 })).map((p) => distance({ t: 'circle', c: p, r: 0 }, { t: 'seg', a, b, r: 0 }));
      expect(Math.min(...mids)).toBeGreaterThanOrEqual(mil(20) - 1);
      expect(Math.min(...mids)).toBeLessThan(mil(20) + 2);
    }
  });
  it('the hulls of two tracks that meet at a corner merge into one outline with no step: every side still along an axis or at 45°', () => {
    const rings = [...hullRings({ t: 'seg', a: M(0, 0), b: M(100, 0), r: mil(5) }, mil(15)), ...hullRings({ t: 'seg', a: M(100, 0), b: M(160, 60), r: mil(5) }, mil(15))];
    const F = unite(rings, { x: 0, y: 0 });
    expect(F.rings.length).toBe(1);
    const ring = F.rings[0]!;
    ring.forEach((p, i) => expect(principal(p, ring[(i + 1) % ring.length]!)).toBe(true));
    expect(ring.length).toBeLessThanOrEqual(10);
    expect(pointInside(F, M(50, 10))).toBe(true);
    expect(pointInside(F, M(50, 25))).toBe(false);
  });
  it('a line through a hull: where it is inside, where it meets the outline, and the two ways round', () => {
    const F = unite(hullRings({ t: 'seg', a: M(0, 0), b: M(100, 0), r: mil(5) }, mil(15)), { x: 0, y: 0 });
    const line = [M(-100, 10), M(200, 10)];
    const [run] = insideRuns(line, F);
    // (at 10 mil up the line meets the hull's cut corners, not its ends: 20 mil out less what the cut takes there)
    const cut = 20 - (10 - 20 * Math.tan(Math.PI / 8));
    expect(run![0]).toBeCloseTo((100 - cut) / 300, 3);
    expect(run![1]).toBeCloseTo((200 + cut) / 300, 3);
    expect(meets(line, F).length).toBe(2);
    const from = nearest(F, pointAt(line, run![0]))!, to = nearest(F, pointAt(line, run![1]))!;
    expect(from.d).toBeLessThan(1);
    const over = [walk(F, from, to, 1), walk(F, from, to, -1)].map((w) => Math.max(...w.map((p) => p.y)));
    // One way goes over the top (20 mil up), the other under (and never above where it started)
    expect(over.sort((x, y) => x - y).map(Math.round)).toEqual([mil(10), mil(20)]);
    // A line that lies along a side of the hull is not inside it
    expect(insideRuns([M(-100, 20), M(200, 20)], F)).toEqual([]);
  });
  it('tidy: points on a straight run and points doubled go; nothing else moves', () => {
    expect(tidy([M(0, 0), M(10, 0), M(10, 0), M(30, 0), M(40, 10), M(50, 20), M(50, 40)])).toEqual([M(0, 0), M(30, 0), M(50, 20), M(50, 40)]);
    // (a point a unit off the straight is kept: it is not this function's to move)
    expect(tidy([M(0, 0), { x: mil(10), y: 3 }, M(30, 0)]).length).toBe(3);
  });
  it('a line whose end is moved keeps its directions where it can; else a corner is put in', () => {
    // The last stretch goes on at 45°; the corner before it slides along the stretch before that
    expect(dragEnd([M(0, 0), M(50, 0), M(80, 30)], false, M(90, 30), 8)).toEqual([M(0, 0), M(60, 0), M(90, 30)]);
    // A single stretch between two fixed ends: straight on, then 45°
    expect(dragEnd([M(0, 0), M(100, 0)], false, M(100, 10), 8)).toEqual([M(0, 0), M(90, 0), M(100, 10)]);
    expect(dragEnd([M(100, 0), M(0, 0)], true, M(100, 10), 8)).toEqual([M(100, 10), M(90, 0), M(0, 0)]);
  });
});

describe('routing situations: a route made by hand in Push Obstacles (26.218)', () => {
  it('every situation is clear of violations afterwards, leaves no net more open than it was, keeps every track along an axis or at 45°, and no move of the cursor takes long', { timeout: 120_000 }, async () => {
    for (const s of SITUATIONS) {
      const r = await get(s.name);
      expect(r.violations.map((v) => v.message), s.name).toEqual([]);
      expect(r.open[1], s.name).toBeLessThanOrEqual(r.open[0]);
      if (s.name !== 'example') for (const t of r.after.prims) if (t.kind === 'track') expect(principal(t.a, t.b), `${s.name}: ${t.a.x},${t.a.y} to ${t.b.x},${t.b.y}`).toBe(true);
      expect(r.driven.worstMs, s.name).toBeLessThan(500);
      const held = r.driven.stops.map((x) => x.why);
      if (s.stops) { expect(held.length, s.name).toBeGreaterThan(0); for (const w of held) expect(w, s.name).toContain(s.stops); } else expect(held, s.name).toEqual([]);
    }
  });

  it('a bundle of six at the least pitch: all six give way, their ends where they were, the route joined', async () => {
    const r = await get('bundle');
    expect(r.open).toEqual([1, 0]);
    for (let net = 1; net <= 6; net++) {
      const now = tracksOf(r.after, net);
      expect(now.length, `net ${net}`).toBeGreaterThan(1);
      expect(ends(now)).toEqual(ends(tracksOf(r.before, net)));
      // Each has gone further up than the one before it, and no further than it has to: a pitch more
      const top = Math.max(...now.flatMap((t) => [t.a.y, t.b.y]));
      expect(top).toBe(mil(3040 + 20 * net));
    }
  });
  it('abandoned (stepped back to nothing): the board is as it was, to the last coordinate', async () => {
    const r = await get('spring');
    expect(r.driven.touched.size).toBe(6);
    const flat = (ts: PcbTrack[]) => ts.map((t) => `${t.net}:${t.a.x},${t.a.y}>${t.b.x},${t.b.y}`).sort();
    expect(flat(r.after.prims.filter((p): p is PcbTrack => p.kind === 'track'))).toEqual(flat(r.before.prims.filter((p): p is PcbTrack => p.kind === 'track')));
  });
  it('a via in the way: it moves just clear, its tracks follow on both layers, and on the bottom the track beside it gives way too', async () => {
    const r = await get('via');
    const was = r.before.prims.find((p): p is PcbVia => p.kind === 'via')!, now = r.after.prims.find((p): p is PcbVia => p.kind === 'via' && p.net === 1)!;
    expect(now.at.x).toBe(was.at.x);
    // Route (5 mil half width) + 10 mil gap + the via's 14 mil radius above the route at y = 3000
    expect(now.at.y).toBeGreaterThanOrEqual(mil(3029));
    expect(now.at.y).toBeLessThan(mil(3030));
    for (const layer of [L.TOP, L.BOTTOM]) expect(tracksOf(r.after, 1, layer).some((t) => [t.a, t.b].some((e) => e.x === now.at.x && e.y === now.at.y))).toBe(true);
    const beside = tracksOf(r.after, 2, L.BOTTOM);
    expect(beside.length).toBeGreaterThan(1);
    expect(ends(beside)).toEqual(ends(tracksOf(r.before, 2, L.BOTTOM)));
  });
  it('a track pushed onto a via pushes the via', async () => {
    const r = await get('via-chain');
    const was = r.before.prims.find((p): p is PcbVia => p.kind === 'via')!, now = r.after.prims.find((p): p is PcbVia => p.kind === 'via' && p.net === 2)!;
    expect(now.at.y).toBeGreaterThan(was.at.y);
    expect(tracksOf(r.after, 1).length).toBeGreaterThan(3);
  });
  it('fixed pads behind the tracks: pushed while there is room, held where there is none, and nothing woven round the pads', async () => {
    const r = await get('wall');
    // The first stretch went: the tracks stand 5 mil further up
    for (let net = 1; net <= 3; net++) expect(Math.max(...tracksOf(r.after, net).flatMap((t) => [t.a.y, t.b.y]))).toBe(mil(3005 + 20 * (net - 1)));
    // The pads are where they were, and no track has gone to their far side
    expect(Math.max(...r.after.prims.filter((p): p is PcbTrack => p.kind === 'track').flatMap((t) => [t.a.y, t.b.y]))).toBeLessThan(mil(3075));
  });
  it('a differential pair in the way: both move, and keep the 10 mil they ran at where the rule for other copper asks only 6', async () => {
    const r = await get('pair');
    const p = tracksOf(r.after, 1), n = tracksOf(r.after, 2);
    expect(p.length).toBeGreaterThan(1);
    expect(n.length).toBeGreaterThan(1);
    expect(gapBetween(p, n)).toBeGreaterThanOrEqual(mil(10) - 2);
    // And the route keeps the 6 mil from the nearer of the two
    const route = tracksOf(r.after, 0);
    expect(gapBetween(route, p)).toBeGreaterThanOrEqual(mil(6) - 2);
    expect(gapBetween(route, p)).toBeLessThan(mil(6) + 2);
  });
  it('the route\'s own via: the tracks on the other layer make room for it', async () => {
    const r = await get('own-via');
    const via = r.after.prims.find((p): p is PcbVia => p.kind === 'via' && p.net === 0)!;
    expect(via.at).toEqual(M(2700, 3000));
    for (let net = 1; net <= 3; net++) expect(tracksOf(r.after, net, L.BOTTOM).length, `net ${net}`).toBeGreaterThan(1);
    expect(tracksOf(r.after, 0, L.BOTTOM).length).toBeGreaterThan(0);
  });
  it('multi-routing and differential pair routing push: every track in the way moves, each of the routed nets is laid', async () => {
    const m = await get('multi');
    for (const net of [0, 1, 2]) expect(tracksOf(m.after, net).length, `multi net ${net}`).toBeGreaterThan(2);
    for (const net of [3, 4, 5, 6]) expect(tracksOf(m.after, net).length, `multi net ${net}`).toBeGreaterThan(1);
    const d = await get('pair-route');
    for (const net of [0, 1]) expect(tracksOf(d.after, net).length, `pair net ${net}`).toBeGreaterThan(2);
    for (const net of [2, 3, 4, 5]) expect(tracksOf(d.after, net).length, `pair net ${net}`).toBeGreaterThan(1);
    // The pair's own two tracks keep their gap (10 mil by the rule)
    expect(gapBetween(tracksOf(d.after, 0), tracksOf(d.after, 1))).toBeGreaterThanOrEqual(mil(10) - 2);
  });
  it('the routing example: the ground pad the autorouter left shut in is brought out by hand through the densest corner, without a stop', async () => {
    const r = await get('example');
    expect(r.driven.stops).toEqual([]);
    expect(r.open).toEqual([3, 2]);
    // What moved: the reset track on the top and the two tracks to the UART header on the bottom
    expect(r.driven.touched.size).toBeGreaterThanOrEqual(6);
  });

  it('every situation has its pictures in docs/routing, and the page names each', () => {
    const page = picture('README.md')!;
    for (const s of SITUATIONS) {
      expect(picture(`${s.name}-before.svg`), s.name).toContain('<svg');
      expect(picture(`${s.name}-after.svg`), s.name).toContain('<svg');
      expect(page, s.name).toContain(`${s.name}-after.svg`);
      expect(page, s.name).toContain(s.title);
    }
  });
});
