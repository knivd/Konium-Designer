/**
 * Lays out the drawing of a block that is kept as data (data.ts): the chip as its library draws it, every pin with its net's
 * label or its supply's symbol, and beside it the parts about it, standing in a row under their supply. No wire crosses the
 * drawing: what is far apart is joined by name, as one draws a sheet that others are to read.
 */
import { isSupply, type BlockPart, type Circuit } from './block';

type XY = [number, number];
/** What is known of a symbol: the ends of its pins from its box's top left corner (or its reference point), the way each looks out (0 right, 1 up, 2 left, 3 down) and its box. */
export interface Shape { pins: Map<string, { at: XY; way: number; /** An input: it wants something that drives it. */ asks?: boolean }>; box: { x0: number; y0: number; x1: number; y1: number }; /** The body alone: its size (0: it has none). */ body: { w: number; h: number } }
const width = (t: string): number => Math.ceil((t.length * 5.6 + 8) / 10) * 10;
const GAP = 60;

export function arranged(c: Circuit, shape: (p: BlockPart) => Shape, name: (n: string) => string = (n) => n): Circuit {
  if (!c.free) return c;
  const netOf = new Map(Object.entries(c.nets).flatMap(([n, l]) => l.map((p) => [p, n] as const))), chip = c.parts[0]!, s = shape(chip), ref = chip.ref;
  const wires: string[] = [], power: Circuit['power'] = [], labels: Circuit['labels'] = [], at = (x: number, y: number): string => `${x},${y}`;
  const ends = [...s.pins].map(([n, p]) => ({ n, x: p.at[0], y: p.at[1], way: p.way, net: netOf.get(`${ref}.${n}`) ?? '' }));
  const long = (n: string): number => width(name(n)) + 10;
  let right = s.box.x1;
  /* ── the chip's sides: runs of pins of one supply share a symbol; between labels it stands clear of them ── */
  for (const way of [2, 0]) {
    const out = way === 2 ? -1 : 1, side = way === 2 ? 'L' as const : 'R' as const, col = ends.filter((e) => e.way === way).sort((a, b) => b.y - a.y);
    for (let i = 0; i < col.length; i++) {
      const e = col[i]!; if (!e.net) continue;
      if (!isSupply(name(e.net))) { labels.push([e.net, `${ref}.${e.n}`, side]); if (out > 0) right = Math.max(right, e.x + long(e.net)); continue; }
      let j = i; while (j + 1 < col.length && col[j + 1]!.net === e.net && col[j + 1]!.x === e.x) j++;
      const last = col[j]!, before = col[i - 1], after = col[j + 1], ground = name(e.net) === 'GND', step = e.x + out * 20;
      const lone = ground ? !after || last.y - after.y >= 50 : !before || before.y - e.y >= 50;
      if (j > i) wires.push(`${ref}.${e.n} x${step} y${last.y} ${ref}.${last.n}`); for (let k = i + 1; k < j; k++) wires.push(`${ref}.${col[k]!.n} x${step}`);
      if (lone) { const from = ground ? last : e, y = from.y + (ground ? -10 : 10); wires.push(j > i ? `${at(step, from.y)} y${y}` : `${ref}.${from.n} x${step} y${y}`); power.push([e.net, at(step, y)]); if (out > 0) right = Math.max(right, step + 20); }
      else {
        // Between other pins: out past the names of its neighbours, and sideways
        const beside = [before, after].filter((q): q is NonNullable<typeof q> => !!q && !!q.net && Math.min(Math.abs(q.y - e.y), Math.abs(q.y - last.y)) < 20), far = Math.max(20, ...beside.map((q) => (!isSupply(name(q.net)) ? long(q.net) : ground && name(q.net) !== 'GND' ? 34 + width(name(q.net)) : 20))) + (beside.length && ground ? 10 : 0), mid = col[i + Math.floor((j - i) / 2)]!, x = e.x + out * Math.ceil(far / 10) * 10;
        if (j === i) wires.push(`${ref}.${mid.n} x${x}`); else if (x !== step) wires.push(`${at(step, mid.y)} x${x}`); power.push([e.net, at(x, mid.y), side]); if (out > 0) right = Math.max(right, x + 14 + long(e.net));
      }
      i = j;
    }
  }
  /* ── above and below it: supplies straight on, signals out to the nearer side, one level each ── */
  for (const way of [1, 3]) {
    const up = way === 1 ? 1 : -1, row = ends.filter((e) => e.way === way && e.net).sort((a, b) => a.x - b.x); let high = 0;
    for (let i = 0; i < row.length; i++) {
      const e = row[i]!; if (!isSupply(name(e.net))) continue;
      let j = i; while (j + 1 < row.length && row[j + 1]!.net === e.net) j++;
      const ground = name(e.net) === 'GND', straight = ground === (up < 0), lift = 10 + (j > i ? 10 : 0) + 24 * (high++), y = e.y + up * lift, mid = row[i + Math.floor((j - i) / 2)]!;
      if (j > i) wires.push(`${ref}.${e.n} y${y} x${row[j]!.x} ${ref}.${row[j]!.n}`); for (let k = i + 1; k < j; k++) wires.push(`${ref}.${row[k]!.n} y${y}`);
      if (straight) { if (j === i) wires.push(`${ref}.${e.n} y${y}`); power.push([e.net, at(mid.x, y)]); }
      else { const x = mid.x + 20; wires.push(j > i ? `${at(mid.x, y)} x${x}` : `${ref}.${e.n} y${y} x${x}`); power.push([e.net, at(x, y), 'R']); }
      i = j;
    }
    const sig = row.filter((e) => !isSupply(name(e.net))), centre = (s.box.x0 + s.box.x1) / 2, over = high ? 24 * high + 16 : 0;
    for (const [part, side] of [[sig.filter((e) => e.x < centre), 'L'], [sig.filter((e) => e.x >= centre).reverse(), 'R']] as const) part.forEach((e, k) => {
      const y = e.y + up * (20 + 10 * k + over); wires.push(`${ref}.${e.n} y${y}`); labels.push([e.net, at(e.x, y), side]); if (side === 'R') right = Math.max(right, e.x + long(e.net));
    });
  }
  /* ── the parts about it ── */
  const rest = c.parts.slice(1).map((p) => ({ p, a: netOf.get(`${p.ref}.1`)!, b: netOf.get(`${p.ref}.2`)!, turn: false })), rank = (n: string): number => (name(n) === 'GND' ? 0 : isSupply(name(n)) ? 2 : 1);
  // (a part's supply end goes up, its ground end down: a capacitor or a resistor may be turned end for end)
  for (const r of rest) if (rank(r.a) < rank(r.b)) { [r.a, r.b] = [r.b, r.a]; r.turn = true; }
  const placed: BlockPart[] = [], top = 40, put = (r: (typeof rest)[number], x: number, y: number): [string, string, number] => { const f = shape(r.p), one = f.pins.get('1')!.at, two = f.pins.get('2')!.at, tall = Math.abs(one[1] - two[1]); placed.push({ ...r.p, at: [x, y, r.turn ? 2 : 0], pin: r.turn ? '2' : '1' }); return [`${r.p.ref}.${r.turn ? 2 : 1}`, `${r.p.ref}.${r.turn ? 1 : 2}`, tall]; };
  let x = Math.ceil((right + GAP) / 10) * 10; const start = x, most = start + 620; let row = top, low = top;
  const wrap = (need: number): void => { if (x > start && x + need > most) { x = start; row = low - 70; } };
  // Two that meet at a net of their own between a supply and ground stand on each other: a divider, a delay at a reset pin
  const pairs: [typeof rest[number], typeof rest[number]][] = [], alone = [...rest];
  for (const u of rest) { if (rank(u.a) !== 2 || rank(u.b) !== 1) continue; const d = alone.find((q) => q !== u && q.a === u.b && rank(q.b) === 0); if (d && alone.includes(u)) { pairs.push([u, d]); alone.splice(alone.indexOf(u), 1); alone.splice(alone.indexOf(d), 1); } }
  const rails = [...new Set(alone.filter((r) => rank(r.a) === 2).map((r) => r.a))];
  for (const n of rails) {
    const l = [...alone.filter((r) => r.a === n && rank(r.b) === 0), ...alone.filter((r) => r.a === n && rank(r.b) !== 0)], first: { t: string; b: string; x: number }[] = []; let prev: { t: string; b: string; g: boolean } | null = null;
    for (const r of l) {
      const g = rank(r.b) === 0, need = g ? 60 : Math.max(60, long(r.b) + 20); if (x > start && x + need > most) { wrap(need); prev = null; }
      const [t, b, tall] = put(r, x, row); low = Math.min(low, row - tall);
      if (prev) wires.push(`${prev.t} ${t}`); else power.push([n, t]);
      if (g) { if (prev?.g) wires.push(`${prev.b} ${b}`); else power.push([r.b, b]); } else if (rank(r.b) === 2) power.push([r.b, b, 'R']); else labels.push([r.b, b, 'R']);
      prev = { t, b, g }; first.push({ t, b, x }); x += need;
    }
    x += 30;
  }
  for (const [u, d] of pairs) {
    const need = Math.max(60, long(u.b) + 20); wrap(need);
    const [t, b, tall] = put(u, x, row), [t2, b2, deep] = put(d, x, row - tall - 20); low = Math.min(low, row - tall - 20 - deep);
    power.push([u.a, t], [d.b, b2]); wires.push(`${b} ${t2}`); labels.push([u.b, at(x, row - tall - 10), 'R']); x += need + 30;
  }
  for (const r of alone.filter((q) => rank(q.a) !== 2)) {
    const need = Math.max(60, long(r.a) + 20, rank(r.b) === 1 ? long(r.b) + 20 : 0); wrap(need);
    const [t, b, tall] = put(r, x, row); low = Math.min(low, row - tall); wires.push(`${t} y${row + 10}`); labels.push([r.a, at(x, row + 10), 'R']);
    if (rank(r.b) === 0) power.push([r.b, b]); else labels.push([r.b, b, 'R']); x += need + 20;
  }
  // A net of the chip's own needs a word to the rules check only where an input of it waits for an output
  const still = Object.fromEntries(Object.entries(c.still ?? {}).filter(([p]) => c.nets[netOf.get(p) ?? '']?.some((q) => q.startsWith(`${ref}.`) && s.pins.get(q.slice(ref.length + 1))?.asks)));
  // The chip's name above its corner and its number at the other one, clear of what hangs on its pins
  const named: BlockPart = s.body.w ? { ...chip, text: [0, 4, s.body.w + 6, -s.body.h - 10] } : chip;
  return { ...c, parts: [named, ...placed], wires, power, labels, still, free: false };
}
