/**
 * A length tuning as the desktop software makes it in its Rounded style, and the record it keeps
 * of one.
 *
 * The record (SmartUnions, one text record a tuning, UNIONTYPE=4), read from four tunings of one
 * board (read here only; nothing of that board is in this repository):
 *   UNIONINDEX, FUNIONINDEX        the union
 *   LINE0.X1/Y1/X2/Y2/WIDTH        the straight track the tuning stands for (its box's middle line)
 *   SX, SY, EX, EY                 the same two ends
 *   ACCLISTn…                      the pieces in order: a track as ACCLISTnX1/Y1/X2/Y2/WIDTH, an arc
 *                                  as ACCLISTnX/Y/R/A1/A2/WIDTH (A1 to A2 anticlockwise, three decimals)
 *   NETNAME, TUNEDOBJECT           the net's name
 *   GAP, STYLE                     STYLE 2 = Rounded [0 and 1 the two mitred styles: est, by the window's list]
 *   AMPLITUDE                      the maximum asked (TOLERANCE holds the same figure [est: meaning not known])
 *   TARGETLENGTHMODE               2 = From Rules [0 Manual, 1 From Net: est]
 *   TARGETLENGTH                   in file units, 999990000 where no rule gives one
 *   AMPLITUDEINCREMENT, GAPINCREMENT, CLIPTOTARGETLENGTH, MITTERRADIUSRATIO, ISSHAPEBASED
 *   MAINCONTOURVERTEXCOUNT=4, KINDn VXn VYn CXn CYn SAn EAn Rn   the box: the track widened to both
 *                                  sides by AMPLITUDE plus half the width, from its corner of greatest
 *                                  x (least y) round by the nearer end
 *   ACCORDIONLENGTH                the net's routed length in three of the four records and the
 *                                  tuning's own in the fourth [est: the length shown when it was last edited]
 *
 * The Rounded accordion is a wave about the track's own line: half circles of radius (GAP + width) / 2,
 * by turns to one side and the other, their centres a pitch (GAP + width) apart on the line. Before
 * the first there is a straight lead of a pitch, or none, and what is left of the box after the last
 * is straight too. The maximum amplitude only sets the box.
 */
import type { Vec2 } from '../core/geom';
import { formatAltiumLength, parseLength } from '../core/units';
import { arcAngles, type Piece } from './lengthTune';

const DEG = Math.PI / 180;

/** What one half circle of the wave adds to the straight way under it. */
export const waveGain = (pitch: number): number => (Math.PI / 2 - 1) * pitch;

/** How a wave lies in its box: the straight lead before its first arc and after its last, the side of the first arc (1: left of start → end) and how many arcs. */
export interface WaveShape { lead: number; tail: number; first: 1 | -1; arcs: number }

/**
 * The wave from `s` to `e`: its pieces in order. It is laid from the end that is held (`anchor`):
 * `keep` is the straight lead kept there and `side` the side of the arc next to it; as many arcs as
 * the rest holds (`most` at the most), and what is left over is straight at the other end, where
 * `least` is the least that is to be left.
 */
export function wavePieces(s: Vec2, e: Vec2, pitch: number, o: { anchor: 'start' | 'end'; keep: number; side: 1 | -1; most?: number; least?: number }): { pieces: Piece[]; shape: WaveShape } {
  const len = Math.hypot(e.x - s.x, e.y - s.y);
  if (len < 1 || pitch < 2) return { pieces: len < 1 ? [] : [{ t: 'line', a: s, b: e }], shape: { lead: len, tail: 0, first: o.side, arcs: 0 } };
  const d = { x: (e.x - s.x) / len, y: (e.y - s.y) / len }, r = pitch / 2;
  const keep = Math.max(0, Math.min(o.keep, len));
  let n = Math.max(0, Math.floor((len - keep - (o.least ?? 0)) / pitch + 1e-6));
  if (o.most !== undefined) n = Math.min(n, Math.max(0, Math.floor(o.most + 1e-6)));
  const lead = o.anchor === 'start' ? keep : len - keep - n * pitch;
  const first: 1 | -1 = o.anchor === 'start' || n % 2 === 1 ? o.side : o.side === 1 ? -1 : 1;
  const at = (u: number): Vec2 => ({ x: Math.round(s.x + d.x * u), y: Math.round(s.y + d.y * u) });
  const theta = Math.atan2(d.y, d.x) / DEG;
  const pieces: Piece[] = [];
  if (!n) return { pieces: [{ t: 'line', a: s, b: e }], shape: { lead, tail: len - lead, first, arcs: 0 } };
  if (lead > 0.5) pieces.push({ t: 'line', a: s, b: at(lead) });
  for (let k = 0; k < n; k++) {
    const side = k % 2 ? -first : first;
    // (it comes in at the back of the circle and goes round by the left, clockwise, or by the right)
    pieces.push({ t: 'arc', c: at(lead + r + k * pitch), r: Math.round(r), from: theta + 180, sweep: side === 1 ? -180 : 180 });
  }
  const end = lead + n * pitch;
  if (len - end > 0.5) pieces.push({ t: 'line', a: at(end), b: e });
  return { pieces, shape: { lead, tail: len - end, first, arcs: n } };
}

/** What the desktop software's record says of a tuning. */
export interface SmartTuning {
  s: Vec2; e: Vec2; width: number;
  gap: number; amplitude: number; style: number;
  clip: boolean; mode: number;
  /** The target it was made to, in board units; null where it had none. */
  target: number | null;
}

type Entries = [string, string][];
const entriesOf = (rec: string): Entries => rec.split('|').filter((kv) => kv.includes('=')).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i), kv.slice(i + 1)]; });

/** The record read: null where it is not a tuning's or lacks its ends. */
export function readSmartTuning(rec: string): SmartTuning | null {
  const m = new Map<string, string>();
  for (const [k, v] of entriesOf(rec)) if (!m.has(k)) m.set(k, v.replace(/\0+$/, ''));
  if (m.get('UNIONTYPE') !== '4') return null;
  const len = (k: string) => parseLength(m.get(k));
  const sx = len('SX'), sy = len('SY'), ex = len('EX'), ey = len('EY'), gap = len('GAP');
  if (sx === undefined || sy === undefined || ex === undefined || ey === undefined || gap === undefined) return null;
  const target = Number(m.get('TARGETLENGTH') ?? '');
  return {
    s: { x: sx, y: sy }, e: { x: ex, y: ey }, width: len('LINE0.WIDTH') ?? 0, gap, amplitude: len('AMPLITUDE') ?? 0,
    style: Number(m.get('STYLE') ?? '-1'), clip: (m.get('CLIPTOTARGETLENGTH') ?? '').toUpperCase() === 'TRUE', mode: Number(m.get('TARGETLENGTHMODE') ?? '0'),
    target: Number.isFinite(target) && target > 0 && target < 999_990_000 ? target : null,
  };
}

/**
 * The record written again for the tuning as it now is: its ends, its pieces, its box, its gap and
 * maximum amplitude and the net's length; everything else as it was, in its place.
 */
export function writeSmartTuning(rec: string, w: { s: Vec2; e: Vec2; width: number; pieces: Piece[]; gap: number; amplitude: number; netLength: number }): string {
  const L = formatAltiumLength, ZERO = ' 0.00000000000000E+0000';
  const ang = (a: number) => a.toFixed(3);
  const acc: Entries = [];
  w.pieces.forEach((p, i) => {
    if (p.t === 'line') { acc.push([`ACCLIST${i}X1`, L(p.a.x)], [`ACCLIST${i}Y1`, L(p.a.y)], [`ACCLIST${i}X2`, L(p.b.x)], [`ACCLIST${i}Y2`, L(p.b.y)], [`ACCLIST${i}WIDTH`, L(w.width)]); return; }
    const { start, end } = arcAngles(p);
    acc.push([`ACCLIST${i}X`, L(p.c.x)], [`ACCLIST${i}Y`, L(p.c.y)], [`ACCLIST${i}R`, L(p.r)], [`ACCLIST${i}A1`, ang(start)], [`ACCLIST${i}A2`, ang(end === 0 && start > 0 ? 360 : end)], [`ACCLIST${i}WIDTH`, L(w.width)]);
  });
  // The box: the track widened by the maximum amplitude and half the width to both sides
  const len = Math.hypot(w.e.x - w.s.x, w.e.y - w.s.y) || 1, h = w.amplitude + w.width / 2;
  const n = { x: ((w.e.y - w.s.y) / len) * h, y: (-(w.e.x - w.s.x) / len) * h };
  const cycle: Vec2[] = [{ x: w.s.x + n.x, y: w.s.y + n.y }, { x: w.s.x - n.x, y: w.s.y - n.y }, { x: w.e.x - n.x, y: w.e.y - n.y }, { x: w.e.x + n.x, y: w.e.y + n.y }].map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  let start = 0;
  cycle.forEach((p, i) => { const q = cycle[start]!; if (p.x > q.x || (p.x === q.x && p.y < q.y)) start = i; });
  const box: Entries = [];
  for (let k = 0; k < 4; k++) {
    const p = cycle[(start + k) % 4]!;
    box.push([`KIND${k}`, '0'], [`VX${k}`, L(p.x)], [`VY${k}`, L(p.y)], [`CX${k}`, '0mil'], [`CY${k}`, '0mil'], [`SA${k}`, ZERO], [`EA${k}`, ZERO], [`R${k}`, '0mil']);
  }
  const set: Record<string, string> = {
    'LINE0.X1': L(w.s.x), 'LINE0.Y1': L(w.s.y), 'LINE0.X2': L(w.e.x), 'LINE0.Y2': L(w.e.y), SX: L(w.s.x), SY: L(w.s.y), EX: L(w.e.x), EY: L(w.e.y),
    ACCORDIONLENGTH: L(Math.round(w.netLength)), GAP: L(w.gap), AMPLITUDE: L(w.amplitude), TOLERANCE: L(w.amplitude), MAINCONTOURVERTEXCOUNT: '4',
  };
  const tail = /\0+$/.exec(rec)?.[0] ?? '';
  const out: Entries = [];
  let didAcc = false, didBox = false;
  for (const [k, v0] of entriesOf(rec.slice(0, rec.length - tail.length))) {
    if (k.startsWith('ACCLIST')) { if (!didAcc) { out.push(...acc); didAcc = true; } continue; }
    if (/^(KIND|VX|VY|CX|CY|SA|EA|R)\d+$/.test(k)) { if (!didBox) { out.push(...box); didBox = true; } continue; }
    out.push([k, k in set ? set[k]! : v0]);
    if (k === 'LINE0.WIDTH' && !didAcc && !rec.includes('|ACCLIST')) { out.push(...acc); didAcc = true; }
  }
  if (!didAcc) out.push(...acc);
  if (!didBox) out.push(...box);
  return `|${out.map(([k, v]) => `${k}=${v}`).join('|')}${tail}`;
}
