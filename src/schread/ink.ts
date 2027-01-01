/**
 * What a PDF page draws, as geometry: its lines, curves and filled shapes with their colours and widths, and its text with place,
 * turn and size, all in the order it was drawn in. Read from pdf.js's list of a page's operations; nothing is rasterised.
 * Coordinates are the page's own points (1/72 inch), y upwards, the page's corner at 0, 0 and its turn (/Rotate) applied.
 */
import type { Vec2 } from '../core/geom';

export interface Stroke {
  /** Corners in order; a curve's are its own (`curves` tells which pieces are curved). */
  pts: Vec2[];
  /** For each piece after the first corner: the two control points of a Bézier curve, or null for a straight one. */
  ctrl: ([Vec2, Vec2] | null)[];
  closed: boolean;
  /** 0xRRGGBB, or null when it isn't stroked or filled. */
  stroke: number | null; fill: number | null;
  width: number; dash: boolean;
  /** Its place in the order of drawing (text shares the count); the pieces of one path share it. */
  seq: number;
}
export interface Run {
  text: string; at: Vec2;
  /** Degrees anticlockwise. */
  angle: number;
  /** Height of the type, and how far the text goes along its line. */
  size: number; width: number;
  color: number; font: string; bold: boolean; italic: boolean;
  /** Written but not seen (the searchable text some programs lay under letters drawn as lines). */
  hidden: boolean;
  seq: number;
  /** Where it was put together from texts with more than a space between them: letters before, and how far along. */
  gaps?: { n: number; at: number }[];
  /** What else it may say, the likeliest first: a word read off a picture. */
  maybe?: string[];
}
export interface Ink { width: number; height: number; strokes: Stroke[]; runs: Run[]; /** The share of the page that pictures cover. */ pictures: number; /** The paper's colour, where the page draws one. */ ground?: number; /** Followed from a picture (trace.ts), not drawn in lines. */ traced?: boolean; /** Text in fonts that don't say which letters they draw: how many pieces, and where the first stands. */ blind?: { font: string; at: Vec2; n: number }[]; /** Where its pictures lie: a corner and the two beside it. */ images: [Vec2, Vec2, Vec2][] }

type Mat = [number, number, number, number, number, number];
const mul = (t: Mat, m: ArrayLike<number>): Mat => [
  t[0] * m[0]! + t[2] * m[1]!, t[1] * m[0]! + t[3] * m[1]!, t[0] * m[2]! + t[2] * m[3]!, t[1] * m[2]! + t[3] * m[3]!,
  t[0] * m[4]! + t[2] * m[5]! + t[4], t[1] * m[4]! + t[3] * m[5]! + t[5],
];
const on = (t: Mat, x: number, y: number): Vec2 => ({ x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] });
const rgb = (v: unknown): number => {
  if (typeof v === 'string' && v[0] === '#') return parseInt(v.slice(1, 7), 16);
  return 0;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
interface State { t: Mat; sc: number; fc: number; lw: number; dash: boolean; font: any; size: number; cs: number; ws: number; hs: number; rise: number; lead: number; mode: number; sa: number; fa: number }

/** Text that a program wrote two bytes to a letter (its mark first) and a font of one byte to a letter reads as pairs. */
function wide(s: string): string {
  if (!s.startsWith('\u00fe\u00ff')) return s; let out = ''; for (let i = 2; i + 1 < s.length; i += 2) { const hi = s.charCodeAt(i), lo = s.charCodeAt(i + 1); out += String.fromCharCode((hi === 32 || hi > 255 ? 0 : hi) * 256 + (lo & 255)); } return out;
}

/** A painted area whose sides are drawn after it, each as a line of its own: one shape with an outline. */
function outlined(strokes: Stroke[]): void {
  const gone = new Set<Stroke>(), same = (p: Vec2, q: Vec2) => Math.abs(p.x - q.x) < 0.06 && Math.abs(p.y - q.y) < 0.06;
  strokes.forEach((s, i) => {
    const n = s.pts.length - 1; if (s.stroke !== null || s.fill === null || !s.closed || n < 3 || n > 12 || s.ctrl.some(Boolean) || !same(s.pts[0]!, s.pts[n]!)) return;
    const mine: Stroke[] = []; for (let k = i + 1; k < strokes.length && k < i + 2 * n + 4 && mine.length < n; k++) { const l = strokes[k]!; if (l.pts.length !== 2 || l.stroke === null || l.fill !== null || l.ctrl[0] || (mine[0] && l.stroke !== mine[0].stroke)) continue; const side = s.pts.slice(1).findIndex((b, j) => { const a = s.pts[j]!; return (same(a, l.pts[0]!) && same(b, l.pts[1]!)) || (same(a, l.pts[1]!) && same(b, l.pts[0]!)); }); if (side >= 0) mine.push(l); }
    if (mine.length < n) return; for (const l of mine) gone.add(l); s.stroke = mine[0]!.stroke; s.width = mine[0]!.width; s.dash = mine[0]!.dash;
  });
  if (gone.size) { const kept = strokes.filter((s) => !gone.has(s)); strokes.length = 0; for (const s of kept) strokes.push(s); }
}
/** An area that was painted as triangles side by side, in one go: the outline that they make together. */
function patched(strokes: Stroke[], from: number): void {
  const l = strokes.slice(from), at = (p: Vec2) => `${Math.round(p.x * 50)},${Math.round(p.y * 50)}`; if (!l.every((s) => s.pts.length === 4 && at(s.pts[0]!) === at(s.pts[3]!) && !s.ctrl.some(Boolean) && s.fill === l[0]!.fill)) return;
  // Each side that two of them share goes; what is left goes round
  const sides = new Map<string, { a: Vec2; b: Vec2 }>(); for (const s of l) { const [p, q, r] = s.pts as [Vec2, Vec2, Vec2, Vec2], turn = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x), t = turn < 0 ? [p, r, q] : [p, q, r]; for (let i = 0; i < 3; i++) { const a = t[i]!, b = t[(i + 1) % 3]!, back = `${at(b)}|${at(a)}`; if (sides.has(back)) sides.delete(back); else sides.set(`${at(a)}|${at(b)}`, { a, b }); } }
  const next = new Map<string, { a: Vec2; b: Vec2 }>(); for (const e of sides.values()) { if (next.has(at(e.a))) return; next.set(at(e.a), e); }
  const out: Stroke[] = []; while (next.size) { const first = next.values().next().value!, pts = [first.a]; for (let e: { a: Vec2; b: Vec2 } | undefined = first; e;) { next.delete(at(e.a)); pts.push(e.b); if (at(e.b) === at(first.a)) break; e = next.get(at(e.b)); if (!e) return; } out.push({ ...l[0]!, pts, ctrl: Array(pts.length - 1).fill(null), closed: true }); }
  if (out.length && out.length < l.length) strokes.splice(from, l.length, ...out);
}
/** An outline drawn as a filled shape with a hole in it (a ring) is a line of that width. */
function hollow(l: Stroke[], from: number): void {
  const mine = l.slice(from).map((s) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of s.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } return { s, x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; }), gone = new Set<Stroke>();
  if (mine.length > 400) return;
  for (const o of mine) {
    const inn = mine.filter((i) => i !== o && i.x0 > o.x0 && i.x1 < o.x1 && i.y0 > o.y0 && i.y1 < o.y1); if (inn.length !== 1) continue; const i = inn[0]!, thick = (o.w - i.w + o.h - i.h) / 4; if (thick > 0.2 * Math.min(o.w, o.h) || i.s.pts.length !== o.s.pts.length || Math.abs(o.w - i.w - o.h + i.h) > thick) continue;
    const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2, fx = (o.w + i.w) / 2 / o.w, fy = (o.h + i.h) / 2 / o.h, T = (p: Vec2): Vec2 => ({ x: cx + (p.x - cx) * fx, y: cy + (p.y - cy) * fy });
    gone.add(i.s); o.s.pts = o.s.pts.map(T); o.s.ctrl = o.s.ctrl.map((c) => (c ? [T(c[0]), T(c[1])] : null)); o.s.stroke = o.s.fill; o.s.fill = null; o.s.width = thick; o.s.closed = true;
  }
  if (gone.size) { const kept = l.slice(from).filter((s) => !gone.has(s)); l.length = from; l.push(...kept); }
}

/** Limits against a file made to choke the reader. */
const MAX_STROKES = 600_000, MAX_RUNS = 200_000;

/**
 * The page's ink from its operator list. `start` takes the page's own space to points with y upwards (its box's corner and turn
 * taken away); `fontOf` gives a font's facts by the name the operations use.
 */
export function readInk(fnArray: ArrayLike<number>, argsArray: ArrayLike<any>, OPS: Record<string, number>, start: Mat, width: number, height: number, fontOf: (id: string) => any, onPicture?: (what: unknown, at: [Vec2, Vec2, Vec2], colour: number, mask: boolean) => void): Ink {
  const strokes: Stroke[] = [], runs: Run[] = [], images: Ink['images'] = []; let pictures = 0;
  let s: State = { t: start, sc: 0, fc: 0, lw: 1, dash: false, font: null, size: 1, cs: 0, ws: 0, hs: 1, rise: 0, lead: 0, mode: 0, sa: 1, fa: 1 };
  const stack: State[] = []; let tm: Mat = [1, 0, 0, 1, 0, 0], tlm: Mat = tm;
  const scale = () => Math.sqrt(Math.abs(s.t[0] * s.t[3] - s.t[1] * s.t[2]));
  const move = (x: number, y: number) => { tlm = mul(tlm, [1, 0, 0, 1, x, y]); tm = tlm; };
  const show = (glyphs: any[], seq: number) => {
    if (!Array.isArray(glyphs) || runs.length >= MAX_RUNS) return;
    const fm = s.font?.fontMatrix?.[0] ?? 0.001, dir = 1;
    let x = 0, text = '', from = 0;
    const flush = (to: number) => {
      const str = wide(text); text = ''; if (!str.trim()) return;
      const m = mul(s.t, tm), a = on(m, from, s.rise), b = on(m, to, s.rise), up = on(m, from, s.rise + s.size), w = Math.hypot(b.x - a.x, b.y - a.y);
      runs.push({ text: str, at: a, angle: w > 1e-6 ? Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI : 0, size: Math.hypot(up.x - a.x, up.y - a.y), width: w, color: s.mode === 1 ? s.sc : s.fc, font: s.font?.name ?? '', bold: !!s.font?.bold || !!s.font?.black || s.mode === 2 || /bold|black|heavy|demi/i.test(s.font?.name ?? ''), italic: !!s.font?.italic || /italic|oblique/i.test(s.font?.name ?? ''), hidden: s.mode === 3 || s.mode === 7 || s.fa === 0, seq });
    };
    for (const g of glyphs) {
      if (typeof g === 'number') { const d = -g * s.size * s.hs / 1000 * dir; if (d > s.size * 1.5) { flush(x); x += d; from = x; } else { if (d > s.size * 0.18 && text && !text.endsWith(' ')) text += ' '; x += d; } continue; }
      if (!g) continue;
      const u = String(g.unicode ?? ''); if (!text) from = x; text += u;
      x += ((g.width ?? 0) * fm * s.size + s.cs + (g.isSpace ? s.ws : 0)) * s.hs;
    }
    flush(x); tm = mul(tm, [1, 0, 0, 1, x, 0]);
  };
  const path = (args: any[], seq: number) => {
    const op = args[0], raw = args[1]?.[0] ?? null; if (!raw || typeof raw.length !== 'number') return;
    const st = op === OPS.stroke || op === OPS.closeStroke || op === OPS.fillStroke || op === OPS.eoFillStroke || op === OPS.closeFillStroke || op === OPS.closeEOFillStroke;
    const fi = op === OPS.fill || op === OPS.eoFill || op === OPS.fillStroke || op === OPS.eoFillStroke || op === OPS.closeFillStroke || op === OPS.closeEOFillStroke;
    if (!st && !fi) return; const from = strokes.length;
    const shut = op === OPS.closeStroke || op === OPS.closeFillStroke || op === OPS.closeEOFillStroke;
    let pts: Vec2[] = [], ctrl: Stroke['ctrl'] = [], closed = false;
    const end = () => {
      if (pts.length > 1 && strokes.length < MAX_STROKES) {
        const a = pts[0]!, z = pts.at(-1)!; if (pts.length > 2 && Math.hypot(a.x - z.x, a.y - z.y) < 1e-3) closed = true;
        strokes.push({ pts, ctrl, closed: closed || shut || (fi && !st), stroke: st && s.sa > 0 ? s.sc : null, fill: fi && s.fa > 0 ? s.fc : null, width: s.lw * scale(), dash: s.dash, seq });
      }
      pts = []; ctrl = []; closed = false;
    };
    for (let k = 0; k < raw.length;) {
      const c = raw[k++];
      if (c === 0) { end(); pts.push(on(s.t, raw[k], raw[k + 1])); k += 2; }
      else if (c === 1) { pts.push(on(s.t, raw[k], raw[k + 1])); ctrl.push(null); k += 2; }
      else if (c === 2) { ctrl.push([on(s.t, raw[k], raw[k + 1]), on(s.t, raw[k + 2], raw[k + 3])]); pts.push(on(s.t, raw[k + 4], raw[k + 5])); k += 6; }
      else if (c === 3) { const p = pts.at(-1)!, q = on(s.t, raw[k], raw[k + 1]), e = on(s.t, raw[k + 2], raw[k + 3]); ctrl.push([{ x: p.x + 2 / 3 * (q.x - p.x), y: p.y + 2 / 3 * (q.y - p.y) }, { x: e.x + 2 / 3 * (q.x - e.x), y: e.y + 2 / 3 * (q.y - e.y) }]); pts.push(e); k += 4; }
      else if (c === 4) { if (pts.length > 1) { const a = pts[0]!, z = pts.at(-1)!; if (Math.hypot(a.x - z.x, a.y - z.y) > 1e-3) { pts.push({ ...a }); ctrl.push(null); } closed = true; const back = { ...a }; end(); pts.push(back); } }
      else break;
    }
    end(); if (fi && !st && strokes.length - from > 1) { patched(strokes, from); if (strokes.length - from > 1) hollow(strokes, from); }
  };
  const image = (what: unknown, mask = false, t: Mat = s.t) => { const at: [Vec2, Vec2, Vec2] = [on(t, 0, 0), on(t, 1, 0), on(t, 0, 1)]; if (images.length < 60 && s.fa > 0) images.push(at); if (s.fa > 0) onPicture?.(what, at, s.fc, mask); pictures += Math.abs(t[0] * t[3] - t[1] * t[2]) / Math.max(1, width * height); };
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]!, a = argsArray[i];
    switch (fn) {
      case OPS.save: stack.push({ ...s }); break;
      case OPS.restore: s = stack.pop() ?? s; break;
      case OPS.transform: s.t = mul(s.t, a); break;
      case OPS.paintFormXObjectBegin: stack.push({ ...s }); if (a?.[0]?.length === 6) s.t = mul(s.t, a[0]); break;
      case OPS.paintFormXObjectEnd: s = stack.pop() ?? s; break;
      case OPS.setLineWidth: s.lw = a[0]; break;
      case OPS.setDash: s.dash = (a[0]?.length ?? 0) > 0; break;
      case OPS.setStrokeRGBColor: s.sc = rgb(a[0]); break;
      case OPS.setFillRGBColor: s.fc = rgb(a[0]); break;
      case OPS.setGState: for (const [k, v] of a[0] ?? []) { if (k === 'LW') s.lw = v; else if (k === 'D') s.dash = (v?.[0]?.length ?? 0) > 0; else if (k === 'Font') { s.font = fontOf(v[0]); s.size = v[1]; } else if (k === 'CA') s.sa = v; else if (k === 'ca') s.fa = v; } break;
      case OPS.constructPath: path(a, i); break;
      case OPS.beginText: tm = tlm = [1, 0, 0, 1, 0, 0]; break;
      case OPS.setFont: s.font = fontOf(a[0]); s.size = a[1]; break;
      case OPS.setTextMatrix: tm = tlm = Array.from(a[0]?.length ? a[0] : a) as Mat; break;
      case OPS.setLeading: s.lead = -a[0]; break;
      case OPS.moveText: move(a[0], a[1]); break;
      case OPS.setLeadingMoveText: s.lead = a[1]; move(a[0], a[1]); break;
      case OPS.nextLine: move(0, s.lead); break;
      case OPS.setCharSpacing: s.cs = a[0]; break;
      case OPS.setWordSpacing: s.ws = a[0]; break;
      case OPS.setHScale: s.hs = a[0] / 100; break;
      case OPS.setTextRise: s.rise = a[0]; break;
      case OPS.setTextRenderingMode: s.mode = a[0]; break;
      case OPS.showText: show(a[0], i); break;
      case OPS.showSpacedText: show(a[0], i); break;
      case OPS.nextLineShowText: move(0, s.lead); show(a[0], i); break;
      case OPS.nextLineSetSpacingShowText: s.ws = a[0]; s.cs = a[1]; move(0, s.lead); show(a[2], i); break;
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintJpegXObject: image(a?.[0]); break;
      case OPS.paintImageMaskXObject: image(a?.[0], true); break;
      // (the same picture in many places, and many small ones one after the other, come as one)
      case OPS.paintImageXObjectRepeat: for (let k = 0; k + 1 < (a?.[3]?.length ?? 0); k += 2) image(a[0], false, mul(s.t, [a[1], 0, 0, a[2], a[3][k], a[3][k + 1]])); break;
      case OPS.paintImageMaskXObjectRepeat: for (let k = 0; k + 1 < (a?.[5]?.length ?? 0); k += 2) image(a[0], true, mul(s.t, [a[1], a[2], a[3], a[4], a[5][k], a[5][k + 1]])); break;
      case OPS.paintImageMaskXObjectGroup: for (const m of a?.[0] ?? []) if (m?.transform?.length === 6) image(m, true, mul(s.t, m.transform)); break;
      case OPS.paintInlineImageXObjectGroup: { const all = a?.[0]; for (const m of a?.[1] ?? []) if (all?.data && m?.transform?.length === 6) image({ ...all, part: m }, false, mul(s.t, m.transform)); break; }
      default:
    }
  }
  outlined(strokes); const { seen, blind } = legible(runs); return { width, height, strokes, runs: joined(seen, strokes), pictures: Math.min(1, pictures), images, ...(blind.length ? { blind } : {}) };
}

/** A font cut down to the letters used, with no table of which they are, gives numbers for letters: control characters among them tell. */
function legible(runs: Run[]): { seen: Run[]; blind: NonNullable<Ink['blind']> } {
  const odd = new Map<string, Set<string>>(); for (const r of runs) for (const c of r.text) if (/[\x00-\x08\x0e-\x1f\x7f-\x9f]/.test(c)) odd.set(r.font, (odd.get(r.font) ?? new Set()).add(c));
  const out = new Map([...odd].filter(([, s]) => s.size > 1).map(([font]) => [font, { font: font.replace(/^[A-Z]{6}\+/, ''), at: { x: 0, y: 0 }, n: 0 }])); if (!out.size) return { seen: runs, blind: [] };
  return { seen: runs.filter((r) => { const b = out.get(r.font); if (!b) return true; if (!b.n++) b.at = r.at; return false; }), blind: [...out.values()] };
}

/** Runs that go on where the one before ended, in the same type, as one (some programs place each letter or word by itself); one drawn twice in the same place (for boldness) once. */
function joined(runs: Run[], strokes: Stroke[]): Run[] {
  // (`last`: where the text so far was drawn up to; a line drawn in between parts two texts)
  const out: Run[] = []; let last = 0, k = 0; const drawnSince = (to: number) => { while (k < strokes.length && strokes[k]!.seq <= last) k++; return k < strokes.length && strokes[k]!.seq < to; };
  for (const r of runs) {
    const p = out.at(-1);
    const cut = !p || drawnSince(r.seq); last = r.seq;
    if (p && !cut && !(r.hidden && /^Cour/i.test(r.font)) && (p.font === r.font || /[^\x00-\x7f]/.test(p.text.slice(-1) + r.text[0]!)) && p.color === r.color && p.hidden === r.hidden && Math.abs(p.size - r.size) < 0.02 * p.size && Math.abs(p.angle - r.angle) < 0.5) {
      const c = Math.cos(p.angle * Math.PI / 180), n = Math.sin(p.angle * Math.PI / 180), dx = r.at.x - p.at.x, dy = r.at.y - p.at.y, along = dx * c + dy * n, off = Math.abs(-dx * n + dy * c), gap = along - p.width;
      if (off < 0.06 * p.size && Math.abs(along) < 0.06 * p.size && r.text === p.text) { p.bold = true; continue; }
      if (off < 0.06 * p.size && gap > -0.25 * p.size && gap < (p.font === r.font ? 0.75 : 0.3) * p.size) { if (gap > 0.32 * p.size) (p.gaps ??= []).push({ n: p.text.length, at: along }); p.text += (gap > 0.16 * p.size && !p.text.endsWith(' ') && !r.text.startsWith(' ') ? ' ' : '') + r.text; p.width = along + r.width; continue; }
    }
    out.push({ ...r });
  }
  return out.map((r) => ({ ...r, text: r.gaps ? r.text.trimEnd() : r.text.replace(/\s+/g, ' ').trimEnd() })).filter((r) => r.text.trim());
}
