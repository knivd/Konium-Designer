import type { Vec2 } from '../../core/geom';
import { COMPLEX, SIMPLEX } from './strokeFont';
import { GRID_SCALE, gridGlyph, type GridGlyph } from './strokeGrid';

/**
 * Texts in lines: a board's stroke texts, dimensions, tables of drills. The Default stroke font is
 * strokeGrid.ts; the other two, Sans Serif and Serif, are Hershey's published letters (strokeFont.ts).
 *
 * A string stands with its first ink on its position and its baseline through it. A text *frame*
 * (what a text of several lines always is) is a block in a box whose lower left corner is the
 * position: inset by the stroke's width, a fifth of a capital's height between its lines, the first on top,
 * folded at its width, set to a side and to the top, middle or bottom by the frame's own setting (26.262: from the
 * Gerber files beside public boards; until then the lines came out in reverse order).
 */
export interface Frame { /** Its size (none: as large as the text). */ w?: number; h?: number; /** 1 … 9: left, centre, right by top, middle, bottom. */ place: number }
export interface StrokeStyle { /** 2 Sans Serif, 3 Serif; else the Default font. */ font?: number; strokeWidth?: number; frame?: Frame }

/**
 * How far Sans Serif's pen moves on from a glyph's first ink, where that is not its published advance less
 * the bearing on its left; in units of 1.1 [measured: 65 texts]. Serif's: its ink and 5, in units of 0.9.
 */
const SANS_ON: Record<string, number> = { A: 19, B: 17, D: 17, E: 15, F: 14, G: 18, K: 17, L: 13, P: 17, R: 17, a: 16, b: 15, d: 16, f: 10, g: 16, h: 15, i: 7, n: 15, o: 16, p: 15, q: 16, r: 9, s: 14, t: 10, u: 15, x: 14, '_': 17, '/': 14, '.': 6, ',': 6, ':': 6, ';': 6 };
/** Letters that differ from the published ones: the points stand on the baseline, the underscore lower. */
const DOT = '5,20 4,21 5,22 6,21 5,20', TAIL = '5,20 4,21 5,22 6,21 5,20;6,21 6,23 5,25 4,26', UPPER = '5,8 4,9 5,10 6,9 5,8';
const OTHERS: Record<string, string> = { '.': DOT, ',': TAIL, ':': `${UPPER};${DOT}`, ';': `${UPPER};${TAIL}` }, SANS_OTHERS: Record<string, string> = { '_': '0,29 16,29', '/': '14,1 0,25' };
const drawn = new Map<string, GridGlyph>();
/** Hershey's Simplex (2, Sans Serif) and Complex (3, Serif), whose capitals are 21 units high; what they lack, from the Default font. */
function hershey(font: number, ch: string): GridGlyph | null {
  let g = drawn.get(ch + font);
  if (!g) {
    const code = ch.codePointAt(0)!, src = code > 32 ? (font === 3 ? COMPLEX : SIMPLEX)[code - 33] : undefined, k = 6 / 21, unit = font === 3 ? 0.9 : 1.1;
    if (!src) return code < 33 || code === 0xa0 ? { lines: [], width: 0, advance: (font === 3 ? 21 : 15) * unit * k } : gridGlyph(ch);
    // (Sans Serif's i stands two units in)
    const pts = (OTHERS[ch] ?? (font === 2 ? SANS_OTHERS[ch] : undefined) ?? src[1]).split(';').map((s) => s.split(' ').map((p) => p.split(',').map(Number) as [number, number])), xs = pts.flat().map((p) => p[0]), left = Math.min(...xs), ink = Math.max(...xs) - left, lead = font === 2 && ch === 'i' ? 2 : 0;
    g = { lines: pts.map((l) => l.map(([x, y]) => [(x - left + lead) * k, (22 - y) * k] as [number, number])), width: (ink + lead) * k, advance: (font === 3 ? ink + 5 : SANS_ON[ch] ?? 2 * src[0] - left) * unit * k };
    drawn.set(ch + font, g);
  }
  return g;
}

interface Line { lines: [number, number][][]; width: number; /** Its lowest and its highest ink. */ low: number; high: number }
/** What a frame takes some marks to reach down to, where that is not their ink: a comma stands on the baseline, a minus sign (on 3) from 1. */
const FEET: Record<string, number> = { ',': 0, ';': 0, '-': 1 };
/** One line of text in units, from the pen's start to the last ink. A character that no font has is a question mark. */
function lineOf(line: string, font?: number): Line {
  const out: [number, number][][] = []; let pen = 0, width = 0, low = Infinity, high = -Infinity;
  for (const ch of line.replace(/\r/g, '')) {
    const g = (font === 2 || font === 3 ? hershey(font, ch) : gridGlyph(ch)) ?? gridGlyph('?')!;
    for (const l of g.lines) { out.push(l.map(([x, y]) => [pen + x, y])); for (const [, y] of l) { if (y > high) high = y; if (y < low && FEET[ch] === undefined) low = y; } }
    if (g.lines.length) { width = pen + g.width; low = Math.min(low, FEET[ch] ?? low); }
    pen += g.advance;
  }
  return out.length ? { lines: out, width, low, high } : { lines: out, width, low: 0, high: 6 };
}

/** A frame's lines: those of the text (a line end at its very end is none), folded at their spaces where they are wider than the frame. */
export function framed(text: string, room: number, width: (line: string) => number): string[] {
  const out: string[] = [];
  for (const line of text.replace(/\r/g, '').replace(/\n$/, '').split('\n')) {
    let row = '';
    for (const word of room > 0 && width(line) > room ? line.split(' ') : [line]) {
      if (row && width(`${row} ${word}`) > room) { out.push(row); row = word; } else row = row ? `${row} ${word}` : word;
    }
    out.push(row);
  }
  return out;
}

/** A text laid out in units about its position, and the box it takes (its ink; a frame's own box). */
function layout(text: string, unit: number, o: StrokeStyle): { lines: [number, number][][]; box: [number, number, number, number] } {
  if (!o.frame && !text.includes('\n')) { const r = lineOf(text, o.font); return { lines: r.lines, box: [0, Math.min(0, r.low), r.width, Math.max(6, r.high)] }; }
  const s = (o.strokeWidth ?? 0) / unit, rows = framed(text, (o.frame?.w ?? 0) / unit - 2 * s + 0.01, (l) => lineOf(l, o.font).width).map((l) => lineOf(l, o.font));
  // Each line is as high as its ink with a stroke above and below; between two, a fifth of a capital's height so
  const feet: number[] = []; let y = 0;
  for (let i = rows.length - 1; i >= 0; i--) { const r = rows[i]!; feet[i] = y + s - r.low; y += r.high - r.low + 2 * s + (i ? 0.2 * (6 + 2 * s) : 0); }
  const w = Math.max(...rows.map((r) => r.width)) + 2 * s, h = y;
  // (a frame smaller than its text, one that has been written over since: as large as the text)
  const W = Math.max(w, (o.frame?.w ?? 0) / unit), H = Math.max(h, (o.frame?.h ?? 0) / unit), place = Math.min(9, Math.max(1, o.frame?.place || 3)) - 1, col = Math.floor(place / 3), at = place % 3;
  const up = at === 0 ? H - h : at === 1 ? (H - h) / 2 : 0, out: [number, number][][] = [];
  rows.forEach((r, i) => {
    const x = col === 0 ? s : col === 1 ? (W - r.width) / 2 : W - s - r.width;
    for (const l of r.lines) out.push(l.map(([px, py]) => [x + px, up + feet[i]! + py]));
  });
  return { lines: out, box: [0, 0, W, H] };
}

const turn = (at: Vec2, k: number, rotation: number, mirrored: boolean) => {
  const r = (rotation * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  return ([x, y]: [number, number]): Vec2 => { const lx = x * k * (mirrored ? -1 : 1), ly = y * k; return { x: at.x + lx * cos - ly * sin, y: at.y + lx * sin + ly * cos }; };
};

/** Text as lines in board units; `height` is the capitals', rotation in degrees anticlockwise, mirrored for a text on the bottom. */
export function strokeText(text: string, at: Vec2, height: number, rotation = 0, mirrored = false, o: StrokeStyle = {}): Vec2[][] {
  const k = (height / 6) * GRID_SCALE, put = turn(at, k, rotation, mirrored);
  return layout(text, k, o).lines.map((l) => l.map(put));
}

/** The corners of the box a text takes, its strokes' width round the ink with it. */
export function strokeBox(text: string, at: Vec2, height: number, rotation = 0, mirrored = false, o: StrokeStyle = {}): Vec2[] {
  const k = (height / 6) * GRID_SCALE, put = turn(at, k, rotation, mirrored), { box: [x0, y0, x1, y1] } = layout(text, k, o), e = o.frame || text.includes('\n') ? 0 : (o.strokeWidth ?? 0) / k / 2;
  return ([[x0 - e, y0 - e], [x1 + e, y0 - e], [x1 + e, y1 + e], [x0 - e, y1 + e]] as [number, number][]).map(put);
}

/** How wide the longest line is, from its first ink to its last. */
export const strokeTextWidth = (text: string, height: number): number => Math.max(0, ...text.split('\n').map((l) => lineOf(l).width)) * (height / 6) * GRID_SCALE;

/** A stroke text of a board, as its record says it is drawn. */
interface StrokePrim { text: string; at: Vec2; height: number; rotation: number; mirrored: boolean; strokeWidth: number; strokeFont?: number; frame?: Frame }
export const strokeStyle = (t: StrokePrim): StrokeStyle => ({ font: t.strokeFont, strokeWidth: t.strokeWidth || t.height / 10, frame: t.frame });
export const strokesOf = (t: StrokePrim, text = t.text): Vec2[][] => strokeText(text, t.at, t.height, t.rotation, t.mirrored, strokeStyle(t));
export const strokeBoxOf = (t: StrokePrim, text = t.text): Vec2[] => strokeBox(text, t.at, t.height, t.rotation, t.mirrored, strokeStyle(t));

/** The characters of a text that the stroke fonts have no letter for (drawn as ?). */
/** The letters of a text that this project drew for its stroke fonts: in the desktop software's there are none (version 17 shows the signs of the old PC character set in their place, and ? for what its Windows has no code for). */
export const strokeOwn = (text: string): string[] => [...new Set([...text])].filter((ch) => ch > '~');
export const strokeLacks = (text: string): string[] => [...new Set([...text])].filter((ch) => ch !== '\n' && ch !== '\r' && !gridGlyph(ch));
