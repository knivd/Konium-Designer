/**
 * A page that is a picture, made into ink: its lines followed (trace.ts), its words read (letters.ts), put together as a page drawn in
 * lines is. And a page drawn in lines whose letters are drawn too: its lines stay as they are, its words are looked at one by one.
 */
import { readings, settle, stripOf, type Read } from './letters';
import { Places, runOf, trace, type Picture, type Traced, type Word } from './trace';
import type { Vec2 } from '../core/geom';
import type { Ink, Run, Stroke } from './ink';
import { paint } from './raster';

/** A word as it was read, and what it could be instead. */
export interface Guess { text: string; sure: number; others: Read[]; /** Where it begins, in points of the page. */ at: Vec2 }
export interface Scanned { ink: Ink; guesses: Guess[]; /** Degrees by which the page was turned. */ skew: number }

/** What is to be looked at: a picture that shows a page `points` wide, or a page whose letters are drawn as lines or outlines. */
export type ToScan = { picture: Picture; points: number } | { outlined: Ink };
const boxOf = (l: Vec2[]) => ({ x0: Math.min(...l.map((v) => v.x)), y0: Math.min(...l.map((v) => v.y)), x1: Math.max(...l.map((v) => v.x)), y1: Math.max(...l.map((v) => v.y)) });
interface Said { word: Word; read: Read[]; /** Words of one line of text have one number. */ line: number; /** A text of its own all the same. */ own?: boolean }

/** Reads the words of one picture. `ground` says which way the line goes that a word stands at, where that isn't to be seen in this picture itself. */
function reader(t: Traced, ground?: (o: Word) => 'h' | 'v' | null) {
  const { width: W, height: H, data } = t.grey;
  /** Whether something faint stands beside a word, where its next letter would be: a letter too pale to be taken for ink. */
  const faint = (o: Word, x0: number, y0: number, x1: number, y1: number): boolean => {
    if (t.words.some((w) => w !== o && w.x0 <= x1 && w.x1 >= x0 && w.y0 <= y1 && w.y1 >= y0)) return false; let own = 255, n = 0; for (let y = o.y0; y <= o.y1; y += 2) for (let x = o.x0; x <= o.x1; x += 2) own = Math.min(own, data[y * W + x]!); const lim = 255 - 0.3 * (255 - own);
    for (let y = Math.max(0, Math.round(y0)); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, x1); x++) { const i = y * W + x; if (t.others?.[i]) return false; if (data[i]! < lim) n++; } return n > 0.05 * (x1 - x0) * (y1 - y0);
  };
  /** A word with the faint letters beside it. */
  const whole = (o: Word): Word => { if (o.touches) return o; const r = { ...o }, a = 0.95 * t.tall, g = 0.12 * t.tall; for (let k = 0; k < 2; k++) { if (o.angle) { if (faint(o, r.x0, r.y1 + g, r.x1, r.y1 + a)) r.y1 = Math.min(H - 1, Math.round(r.y1 + a)); else break; } else if (faint(o, r.x0 - a, r.y0, r.x0 - g, r.y1)) r.x0 = Math.max(0, Math.round(r.x0 - a)); else break; } for (let k = 0; k < 2; k++) { if (o.angle) { if (faint(o, r.x0, r.y0 - a, r.x1, r.y0 - g)) r.y0 = Math.max(0, Math.round(r.y0 - a)); else break; } else if (faint(o, r.x1 + g, r.y0, r.x1 + a, r.y1)) r.x1 = Math.min(W - 1, Math.round(r.x1 + a)); else break; } return r; };
  /** A line of text in its words: where more stands between two letters than between the others (many letters touch: then most of the gaps left are spaces). */
  let plain = false; const apart = (o: Word): Word[] => { plain = false; const tall = Math.max(t.tall, 0.78 * o.tall); if (o.letters < 6 || o.under || o.touches) return [o]; const up = !!o.angle, len = up ? o.y1 - o.y0 + 1 : o.x1 - o.x0 + 1, at = (k: number, j: number) => (up ? (o.y1 - k) * W + o.x0 + j : (o.y0 + j) * W + o.x0 + k), deep = up ? o.x1 - o.x0 + 1 : o.y1 - o.y0 + 1; let own = 255; for (let k = 0; k < len; k += 2) for (let j = 0; j < deep; j += 2) own = Math.min(own, data[at(k, j)]!); const lim = 255 - 0.4 * (255 - own);
    const marks: [number, number][] = []; for (let k = 0; k < len; k++) { let on = false; for (let j = 0; j < deep && !on; j++) { const i = at(k, j); on = data[i]! < lim && !t.others?.[i]; } if (!on) continue; const z = marks.at(-1); if (z && z[1] === k - 1) z[1] = k; else marks.push([k, k]); }
    const gaps = marks.slice(1).map((m, i) => m[0] - marks[i]![1] - 1); if (gaps.length < 4) return [o]; const mid = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]!, slim = gaps.filter((v) => v <= 0.2 * tall), m = slim.length > 1 && slim.length >= 0.25 * gaps.length ? mid(slim) : mid(gaps), steps = marks.slice(1).map((v, i) => (v[0] + v[1] - marks[i]![0] - marks[i]![1]) / 2), pace = mid(steps), even = steps.filter((v) => Math.abs(v - pace) < 0.13 * pace).length > 0.7 * steps.length;
    // (letters that stand at one pace: a space is a pace left out)
    const cut = gaps.map((v, i) => (even ? steps[i]! > 1.7 * pace && steps[i]! < 2.4 * pace + tall : v > Math.max(0.3 * tall, m + 0.2 * tall))), out: Word[] = []; let from = 0; const piece = (a: number, b: number) => { const k0 = marks[a]![0], k1 = marks[b]![1]; out.push(up ? { ...o, y1: o.y1 - k0, y0: o.y1 - k1, letters: b - a + 1 } : { ...o, x0: o.x0 + k0, x1: o.x0 + k1, letters: b - a + 1 }); }; cut.forEach((c, i) => { if (c) { piece(from, i); from = i + 1; } }); if (!from) return [o]; piece(from, marks.length - 1); plain = !even && cut.every((c, i) => !c || gaps[i]! > m + 0.3 * tall) && out.every((q) => q.letters > 1); return out; };
  /** Which way the line goes that a lone letter stands at: a pin's number lies along its pin. */
  const ledge = ground ?? ((o: Word): 'h' | 'v' | null => { const reach = Math.round(0.75 * t.tall), hit = (x: number, y: number, dx: number, dy: number) => { for (let k = 1; k <= reach; k++) { const X = x + dx * k, Y = y + dy * k; if (X < 0 || Y < 0 || X >= W || Y >= H) return 999; if (t.others?.[Y * W + X]) return k; } return 999; }, side = (ps: [number, number][], dx: number, dy: number) => { const d = ps.map(([x, y]) => hit(x, y, dx, dy)); return Math.max(...d) - Math.min(...d) < 2 && d[0]! < 999 ? d[0]! : 999; }, xs = [o.x0, Math.round((o.x0 + o.x1) / 2), o.x1], ys = [o.y0, Math.round((o.y0 + o.y1) / 2), o.y1];
    const v = Math.min(side(ys.map((y) => [o.x1, y]), 1, 0), side(ys.map((y) => [o.x0, y]), -1, 0)), h = Math.min(side(xs.map((x) => [x, o.y1]), 0, 1), side(xs.map((x) => [x, o.y0]), 0, -1)); return v === h ? null : v < h ? 'v' : 'h'; });
  /** Whether a line of the drawing runs along most of the foot of a level word. */
  const wired = (o: Word): boolean => { if (o.angle || !t.others) return false; let n = 0; const to = Math.min(H - 1, Math.round(o.y1 + 0.5 * t.tall)); for (let x = o.x0; x <= o.x1; x++) for (let y = Math.round(o.y1 - 0.2 * t.tall); y <= to; y++) if (t.others[y * W + x]) { n++; break; } return n > 0.6 * (o.x1 - o.x0 + 1); };
  /** The likeliest readings of a word. Lettering that is larger or smaller than the page's usual is looked at in its own size too, with and without a tail below the line. */
  const look = (o: Word, keep = 20): Read[] => { const usual = readings(stripOf(t, o), keep), k = o.tall / t.tall; if (k > 0.8 && k < 1.32) return usual; let best = usual, v = Math.log(Math.max(1e-9, usual[0]?.sure ?? 0)) + (k > 1.5 || k < 0.7 ? -0.7 : 0);
    for (const tall of k > 1 ? [o.tall, 0.78 * o.tall] : o.letters > 1 ? [o.tall] : []) { const l = readings(stripOf({ ...t, tall }, o), keep), n = Math.log(Math.max(1e-9, l[0]?.sure ?? 0)); if (n > v) { v = n; best = l; } } return best; };
  return {
    ledge,
    /** A word, or a line of text in its words, with the likeliest readings of each. */
    read(line: Word, no: number): Said[] {
      let l = apart(line); const clear = plain;
      // (a number of a part: one word, however its letters stand, unless a space is plain to see; on a wire the lines between a name's parts are hidden in it)
      if (l.length > 1 && !clear && !(l.length === 2 && wired(line) && /^\d{1,3}$/.test(look(l[0]!, 4)[0]?.text ?? '') && /^[A-Z][A-Z0-9_+\-#/]{2,}$/.test(look(l[1]!, 4)[0]?.text ?? '')) && (ledge(line) !== 'h' || l.some((q) => /^-|-$/.test(look(q, 4)[0]?.text ?? ''))) && !/[a-z]{2}/.test(look(line, 4)[0]?.text ?? '')) l = [line];
      const said = l.map((o): Said => {
        let r = look(o), w = o;
        // (a lone letter may stand either way up: the way that reads better; letters that run into each other are no lone letter, and a word of a line lies as the line does)
        const several = (o.angle ? o.y1 - o.y0 : o.x1 - o.x0) > 1.3 * o.tall && (r[0]?.text.length ?? 0) > 1 && r[0]!.sure > 0.3;
        if (o.letters < 2 && !several && l.length < 2) { const u: Word = { ...o, angle: o.angle ? 0 : 90, tall: o.angle ? o.y1 - o.y0 + 1 : o.x1 - o.x0 + 1 }, other = look(u), side = ledge(o), worth = (q: Read[], v: Word) => Math.max(...q.map((x) => Math.log(Math.max(1e-6, x.sure)) + (/^\d$/.test(x.text) ? 1.5 + (side === (v.angle ? 'v' : 'h') ? 2.5 : 0) : /^[A-Za-z]$/.test(x.text) ? 0 : -3))) + (v === o ? 0.3 : 0) + (v.angle ? 0 : 1.2); if (other.length && worth(other, u) > worth(r, o)) { r = other; w = u; } }
        const g = whole(w); if (g.x0 !== w.x0 || g.x1 !== w.x1 || g.y0 !== w.y0 || g.y1 !== w.y1) { const more = look(g), a = more[0], b = r[0]; if (a && a.text.length > (b?.text.length ?? 0) && a.sure > 0.66 * (b?.sure ?? 0) && /[A-Za-z0-9+#*)\]]$/.test(a.text)) { r = more; w = g; } }
        return { word: w, read: r, line: no }; });
      // (a pin's number and, right after it on the same wire, the net's name)
      if (said.length === 2 && /^\d{1,3}$/.test(said[0]!.read[0]?.text ?? '') && /^[A-Z][A-Z0-9_+\-#/]{2,}$/.test(said[1]!.read[0]?.text ?? '') && wired(line)) said[1]!.own = true;
      return said;
    },
  };
}

/** The texts that the words make, each where it stands on the page, and what was guessed. */
function texts(all: Said[], t: Traced): { runs: Run[]; guesses: Guess[]; lines: Set<number> } {
  const runs: Run[] = [], guesses: Guess[] = [], lines = new Set<number>(), said = settle(all.map((x) => x.read)), whole: { best: Read; first: Said; word: Word; n: number }[] = [];
  // (the words of one line are one text again)
  said.forEach((best, k) => { const z = whole.at(-1), x = all[k]!, w = x.word; if (z && z.first.line === x.line && !x.own) { z.best = { text: [z.best.text, best.text].filter(Boolean).join(' '), sure: Math.min(z.best.sure, best.sure) }; z.word = { ...z.word, x0: Math.min(z.word.x0, w.x0), y0: Math.min(z.word.y0, w.y0), x1: Math.max(z.word.x1, w.x1), y1: Math.max(z.word.y1, w.y1), letters: z.word.letters + w.letters }; z.n++; } else whole.push({ best: { ...best }, first: x, word: w, n: 1 }); });
  whole.forEach(({ best, first, word, n }, k) => {
    // (a name on a wire has lines, not spaces, between its parts)
    const text = word.under?.length && /^[A-Z0-9_+\-/#~ ]+$/.test(best.text) ? best.text.replace(/ +/g, '_') : best.text; if (!text || (text.length === 1 && !/[A-Za-z0-9+\-*]/.test(text))) return;
    const run = runOf(word, text, t, 1e6 + k), others = n > 1 ? [] : first.read.filter((r) => r.text && r.text !== text), top = first.read[0]?.sure ?? 0, maybe = others.filter((r) => r.sure > 0.002 * top).slice(0, 16).map((r) => r.text); if (maybe.length) run.maybe = maybe;
    runs.push(run); lines.add(first.line); guesses.push({ text, sure: best.sure, others: others.slice(0, 4), at: run.at }); });
  return { runs, guesses, lines };
}

export function scanPage(what: ToScan, progress?: (share: number) => void): Scanned {
  if ('outlined' in what) return lookedAt(what.outlined, progress);
  const t = trace(what.picture, what.points, false, (s) => progress?.(0.4 * s)), by = reader(t), all: Said[] = []; progress?.(0.4); t.words.forEach((o, k) => { all.push(...by.read(o, k)); if (k % 20 === 0) progress?.(0.4 + 0.5 * k / t.words.length); });
  const { runs, guesses } = texts(all, t); return { ink: { ...t.ink, runs }, guesses, skew: t.skew };
}

/** How many pixels tall the letters of a drawn word are painted for reading. */
const TALL = 34;
/** A page drawn in lines, its letters too: where the words are is seen on a small picture of it; each is painted large from its own lines and read, and its lines leave the drawing. */
function lookedAt(ink: Ink, progress?: (share: number) => void): Scanned {
  const t = trace(paint(ink), ink.width, true, (s) => progress?.(0.3 * s)), page = reader(t), H = t.grey.height, all: Said[] = [], known = new Map<string, Said[]>(), of: Stroke[][] = []; progress?.(0.3);
  interface Lain { x0: number; y0: number; x1: number; y1: number; s: Stroke } const places = new Places<Lain>(Math.max(2, 3 * t.tall / t.scale), ink.strokes.filter((s) => s.pts.length > 1).map((s) => ({ ...boxOf([...s.pts, ...s.ctrl.flatMap((c) => c ?? [])]), s })));
  t.words.forEach((o, k) => {
    const e = 0.16 * t.tall, b = { x0: (o.x0 - e) / t.scale, x1: (o.x1 + 1 + e) / t.scale, y0: (H - o.y1 - 1 - e) / t.scale, y1: (H - o.y0 + e) / t.scale }, mine = places.near(b, 0).filter((x) => x.x0 >= b.x0 && x.x1 <= b.x1 && x.y0 >= b.y0 && x.y1 <= b.y1).map((x) => x.s); of.push(mine); if (k % 20 === 0) progress?.(0.3 + 0.6 * k / t.words.length); if (!mine.length) return;
    // (its own lines, moved to a small page of their own)
    const q = boxOf(mine.flatMap((s) => [...s.pts, ...s.ctrl.flatMap((c) => c ?? [])])), z = TALL / (t.tall / t.scale), edge = 0.6 * t.tall / t.scale, off = (v: Vec2): Vec2 => ({ x: v.x - q.x0 + edge, y: v.y - q.y0 + edge }), n = (v: number) => Math.round(v * 20), key = `${o.angle}|${o.letters}|${n(q.x1 - q.x0)}|${mine.map((s) => s.pts.map((v) => `${n(v.x - q.x0)},${n(v.y - q.y0)}`).join(' ')).sort().join(';')}`, had = known.get(key);
    const turned = (l: Said[]) => l.map((x) => ({ ...x, line: k, word: { ...o, angle: x.word.angle, tall: x.word.angle ? o.x1 - o.x0 + 1 : o.y1 - o.y0 + 1 } })); if (had && o.letters > 1) { all.push(...turned(had)); return; }
    const small: Ink = { width: q.x1 - q.x0 + 2 * edge, height: q.y1 - q.y0 + 2 * edge, strokes: mine.map((s) => ({ ...s, pts: s.pts.map(off), ctrl: s.ctrl.map((c) => c && [off(c[0]), off(c[1])] as [Vec2, Vec2]), stroke: s.stroke === null ? null : 0, fill: s.fill === null ? null : 0 })), runs: [], pictures: 0, images: [] }, p = paint(small, 4e6, z), grey = new Uint8Array(p.width * p.height); for (let i = 0; i < grey.length; i++) grey[i] = p.data[i * p.step]!;
    const m: Traced = { ...t, grey: { width: p.width, height: p.height, data: grey }, scale: z, tall: TALL, words: [], others: undefined }, d = edge * z, word: Word = { ...o, x0: Math.round(d), y0: Math.round(d), x1: Math.round(p.width - d) - 1, y1: Math.round(p.height - d) - 1, under: undefined, touches: false }; word.tall = o.angle ? word.x1 - word.x0 + 1 : word.y1 - word.y0 + 1;
    const got = reader(m, () => page.ledge(o)).read(word, k); known.set(key, got); all.push(...turned(got)); });
  const { runs, guesses, lines } = texts(all, t), gone = new Set([...lines].flatMap((k) => of[k]!));
  return { ink: { ...ink, strokes: ink.strokes.filter((s) => !gone.has(s)), runs: [...ink.runs, ...runs] }, guesses, skew: 0 };
}
