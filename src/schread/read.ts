/**
 * A drawn schematic page understood: which lines are wires, which make up a part's symbol and which of those are its pins, which text
 * names what, where nets are named, and what belongs to the frame. No program's own habits are asked for by name: a wire is told
 * by carrying names and meeting others of its look, a pin by its number or by what it touches, a symbol by its lines touching or
 * being drawn together. What isn't understood stays as drawing. Everything uncertain is said (`doubts`).
 */
import type { Vec2 } from '../core/geom';
import { boxGap, boxOf, cleaned, far, inBox, inside, itemGap, itemOf, joinBox, midOf, placeItems, segGap, Places, Sets, toSeg, type Item } from './shape';
import type { Ink, Run, Stroke } from './ink';
import { ofPart, spelt, type Marks } from './marks';
import type { Box, Doubt, LabelRead, PageRead, PartRead, PinRead, PortRead, PowerRead, SheetRead, TextRead, WireRead } from './types';
import { membersOf } from './nets';

/** Lines that touch: within this (sheet units, 10 mil). */
const TOUCH = 0.6;
/** Parts of one symbol that don't touch (a capacitor's plates): within this. */
const NEAR = 3.4;
/** The same for two plates: as wide as each other, one beside the other. */
const PLATES = 6.6;

const DES = /^[A-Za-z](?:[A-Za-z]|_(?!\d)){0,11}-?\d{1,5}(?:[A-Z]|[-_.:/][A-Z0-9]{1,2})?$/;
/** Designators most often seen, for telling them from names of nets that look the same. */
const DES_USUAL = /^(?:R|C|L|D|Q|U|J|P|X|Y|F|K|T|M|S|V|H|FB|TP|PP|SW|IC|CN|LED|JP|RN|CR|DS|BT|MH|MTG|MNT|HOLE|FL|RV|VR|TR|ZD|MOV|FID|CON|USB|RP|CP|TVS|ESD|OK|PC|RL|XTAL|BAT|ANT|MK|LS|HS|PS|REF|SB|NT|LD|BD|POT|CV|TB|TH|RT|RA|RR|CA|BR|OP|OC|XS|XP|XU|SK|ST|DA|DD|VD|VT|HL|DN|SPK|MIC|AE|MT|CT|KL|EL|EC|BZ|KEY|G|N|A|B|E|W|Z)\d{1,5}(?:[A-Z]|[-_.:/][A-Z0-9]{1,2})?$/;
const NUMBER = /^(?:\d{1,4}[A-Z]?|[A-Z]{1,2}\d{1,3}|[A-Z]\d{1,2}[A-Z]\d{1,2}|EP|PAD|TAB|MH\d?|S\d|SH\d?|[ABCDEGKS]\d?|A\d{1,2}B\d{1,2}|B\d{1,2}A\d{1,2})$/;
/** What can be a pin's number on a part of so many pins: a part of two or three has no B12 and no 330R. */
const numberOn = (t: string, pins: number) => (pins < 4 ? /^(?:\d{1,2}|[A-Z]{1,2}|S\d|SH\d?|MH\d?)$/.test(t) : NUMBER.test(t));
/** Names that supplies have, and values that only parts have. */
/** A supply above ground by its name: never an earth sign's. */
const RAISED = /^\+?(?:P?\d{1,2}V\d{0,2}|\d{1,2}\.\d{1,2}V|V(?:CC|DD|IN|OUT|BUS|BAT|SYS)\w*)$/;
const MEANT = /^(?:[+-]?\d+(?:[.,V]\d+)?V?[A-Z0-9_]*|[+-]?[A-Z0-9_]*(?:GND|VCC|VDD|VSS|VEE|VIN|VOUT|VBUS|VBAT|VREF|VPP|VSYS|EARTH|PWR)[A-Z0-9_+-]*|[+-]?V[+-]?|V[A-Z0-9_]+)$/i, PASSIVE = /^\d+(?:[.,]\d+)?\s*[pnuµμmkKM]?(?:F|H|R|Ω|Hz)?\d*(?:[ /].*)?$/;
/** A size or a package written beside a part: 0402, R0603, SOT23-5, TSSOP-20, DO-214AC. */
export const PACK = /^(?:[A-Z]{1,3}[-_]?)?(?:0201|0402|0603|0805|1206|1210|1812|2010|2512)(?:[-_ ][A-Z0-9]+)?$|^(?:SOT|SOD|SC|TO|DO)-?\d{2,3}[A-Z]{0,2}(?:-\d{1,2}[A-Z]?)?$|^(?:SO|SOIC|[A-Z]{0,2}SOP|[A-Z]{0,2}QFN|[A-Z]{0,2}QFP|[A-Z]{0,2}BGA|U?DFN|WSON|P?DIP|SIP)-?\d{1,3}[A-Z]?(?:[-_ ].{1,24})?$|^(?:SM[ABC]|DPAK|D2PAK|HC-?49\S*|MINIMELF|MELF)$/i;
const GROUND = /^(?:[A-Z]{0,4}_?GND[A-Z0-9_]{0,6}|VSS[A-Z0-9_]*|EARTH|CHASSIS|SHIELD|0V?|(?:[A-Z0-9]+_)?0V(?:_[A-Z0-9]+)?)$/i;

/**
 * Points of the page that a sheet's 100 mil comes to, put right to a ten-thousandth, and the shift by which the ends of its lines fall
 * on the grid. The coarsest grid that the drawing keeps to is found first; whether that is 50 or 100 mil its text size tells
 * (text is about nine tenths of the pins' spacing, or in some programs two thirds).
 */
export interface Grid { pitch: number; dx: number; dy: number; fits: boolean }
export function gridOf(ink: Ink): Grid {
  const sizes = ink.runs.map((r) => r.size).sort((a, b) => a - b), text = (sizes[Math.floor(sizes.length / 2)] ?? 5) * 1.2, long = 0.55 * Math.min(ink.width, ink.height), xs = new Map<number, number>(), ys = new Map<number, number>();
  const see = (m: Map<number, number>, v: number) => { const k = Math.round(v * 50) / 50; m.set(k, Math.min(4, (m.get(k) ?? 0) + 1)); };
  const ends = () => { for (const s of ink.strokes) if (!s.closed && s.pts.length === 2 && !s.ctrl[0]) { const [a, b] = s.pts as [Vec2, Vec2]; if (far(a, b) > long || far(a, b) < 0.25 * text) continue; if (Math.abs(a.y - b.y) < 0.05) { see(ys, a.y); see(xs, a.x); see(xs, b.x); } else if (Math.abs(a.x - b.x) < 0.05) { see(xs, a.x); see(ys, a.y); see(ys, b.y); } } };
  // (a body's corners and the places where long lines run say more than the ends of a symbol's little pieces)
  const runs = () => { for (const s of ink.strokes) { if (s.closed && s.fill === null && s.pts.length === 5 && s.pts.every((p, k) => !k || Math.abs(p.x - s.pts[k - 1]!.x) < 0.05 || Math.abs(p.y - s.pts[k - 1]!.y) < 0.05)) for (const p of [s.pts[0]!, s.pts[2]!]) { see(xs, p.x); see(ys, p.y); } else if (!s.closed && s.pts.length === 2 && far(s.pts[0]!, s.pts[1]!) > 1.5 * text) { const [a, b] = s.pts as [Vec2, Vec2]; if (Math.abs(a.y - b.y) < 0.05) see(ys, a.y); else if (Math.abs(a.x - b.x) < 0.05) see(xs, a.x); } } };
  if (!ink.traced) { ends(); const g = gridFrom([...xs], [...ys], text); if (g.fits) return g; xs.clear(); ys.clear(); runs(); const l = gridFrom([...xs], [...ys], text); return l.fits ? l : g; }
  runs(); return gridFrom([...xs], [...ys], text);
}
function gridFrom(X: [number, number][], Y: [number, number][], text: number): Grid {
  if (X.length + Y.length < 10) return { pitch: text, dx: 0, dy: 0, fits: false };
  const phase = (v: [number, number][], g: number) => { let c = 0, n = 0, t = 0; for (const [x, w] of v) { const a = 2 * Math.PI * x / g; c += w * Math.cos(a); n += w * Math.sin(a); t += w; } return { r: Math.hypot(c, n) / Math.max(1, t), d: Math.atan2(n, c) / (2 * Math.PI) * g }; };
  const thin = (v: [number, number][]) => (v.length <= 260 ? v : v.filter((_, k) => k % Math.ceil(v.length / 260) === 0)), xt = thin(X), yt = thin(Y), fit = (g: number, a = xt, b = yt) => (phase(a, g).r + phase(b, g).r) / 2;
  const tried: { g: number; r: number }[] = []; for (let g = 2.6 * text; g > 0.28 * text; g *= 1 - 4e-4) tried.push({ g, r: fit(g) });
  const peaks = tried.filter((t, k) => t.r > 0.3 && t.r >= (tried[k - 1]?.r ?? 0) && t.r >= (tried[k + 1]?.r ?? 0)), top = Math.max(0, ...peaks.map((t) => t.r));
  if (top < 0.35) return { pitch: text, dx: 0, dy: 0, fits: false };
  // (a page printed at its own size: 100 mil is 7.2 points)
  const plain = 7.2 / text > 0.75 && 7.2 / text < 1.9 ? [7.2, 3.6].map((g) => ({ g, r: fit(g) })).find((t) => t.r > 0.88 * top) : undefined;
  const base = plain ?? peaks.find((t) => t.r > 0.8 * top)!; let best = { ...base };
  for (let k = -60; k <= 60; k++) { const g = base.g * (1 + k * 1e-5 * 2), r = fit(g, X, Y); if (r > best.r) best = { g, r }; }
  // The spacing seen, or twice or half of it, whichever suits the text; one that suits as it is wins (three times only where the drawing
  // shows that spacing too: little marks a third of it apart, in a scan)
  const near = plain ? { p: Math.round(7.2 / best.g) * best.g } : [1, 2, 4, 0.5, ...(peaks.some((t) => t.r > 0.5 * top && Math.abs(t.g / best.g / 3 - 1) < 0.01) ? [3] : [])].map((m) => ({ p: best.g * m, off: Math.abs(Math.log2(best.g * m / text)) + (m === 1 ? 0 : 0.05) })).sort((a, b) => a.off - b.off)[0]!;
  let g = Math.min(best.g, near.p); const twice = Math.round(near.p / g); let dx = phase(X, g).d, dy = phase(Y, g).d;
  // Drawn exactly through the points that do keep to it: a symbol beside the grid doesn't pull it over
  const n = (v: number, d: number) => Math.round((v - d) / g), on = (v: [number, number][], d: number) => v.filter(([x]) => Math.abs(x - d - n(x, d) * g) < 0.13 * g).map(([x, w]) => [x, w, n(x, d)] as const);
  for (let pass = 0; pass < 3; pass++) {
    const mean = (l: (readonly [number, number, number])[]) => { let w = 0, x = 0, k = 0; for (const [a, b, c] of l) { w += b; x += a * b; k += c * b; } return { w, x: x / w, k: k / w }; }, lx = on(X, dx), ly = on(Y, dy); if (lx.length < 4 || ly.length < 4) break;
    const mx = mean(lx), my = mean(ly); let top2 = 0, low = 0; for (const [l, m] of [[lx, mx], [ly, my]] as const) for (const [x, w, k] of l) { top2 += w * (x - m.x) * (k - m.k); low += w * (k - m.k) ** 2; }
    if (!low || Math.abs(top2 / low / g - 1) > 2e-3) break; g = top2 / low; dx = mx.x - mx.k * g; dy = my.x - my.k * g;
  }
  // Of the finer grid's lines, those that most of it is on are the whole ones
  if (twice > 1) { const most = (v: [number, number][], d: number) => { let at = d, c = -1; for (let i = 0; i < twice; i++) { const q = d + i * g; let t = 0; for (const [x, w] of v) { const e = (x - q) / (g * twice); if (Math.abs(e - Math.round(e)) < 0.07) t += w; } if (t > c * 1.05) { c = t; at = q; } } return at; }; dx = most(X, dx); dy = most(Y, dy); }
  return { pitch: near.p / Math.min(best.g, near.p) * g, dx, dy, fits: best.r > 0.6 };
}

interface Text { r: Run; t: TextRead; box: Box; mid: Vec2; /** Quarter turns, or -1 at a slant. */ q: number; used: string }

const quarterOf = (a: number) => { const q = a / 90; return Math.abs(q - Math.round(q)) < 0.03 ? ((Math.round(q) % 4) + 4) % 4 : -1; };
function textOf(r: Run): Text {
  const c = Math.cos(r.angle * Math.PI / 180), n = Math.sin(r.angle * Math.PI / 180), P = (u: number, v: number) => ({ x: r.at.x + u * c - v * n, y: r.at.y + u * n + v * c }), box = boxOf([P(0, -0.05 * r.size), P(r.width, -0.05 * r.size), P(0, 0.72 * r.size), P(r.width, 0.72 * r.size)]);
  return { r, t: { text: r.text, at: r.at, angle: r.angle, size: r.size, width: r.width, color: r.color, font: r.font, bold: r.bold, italic: r.italic }, box, mid: midOf(box), q: quarterOf(r.angle), used: '' };
}

/** How a text lies along a line it could name: across it in units above (left of an upright one), or null when it doesn't. */
function along(t: Text, line: readonly [Vec2, Vec2], dir: 'h' | 'v', over = 7): number | null {
  if (dir === 'h' ? t.q !== 0 && t.q !== 2 : t.q !== 1 && t.q !== 3) return null;
  const lo = dir === 'h' ? Math.min(line[0].x, line[1].x) : Math.min(line[0].y, line[1].y), hi = dir === 'h' ? Math.max(line[0].x, line[1].x) : Math.max(line[0].y, line[1].y);
  const a = dir === 'h' ? t.box.x0 : t.box.y0, b = dir === 'h' ? t.box.x1 : t.box.y1, share = (Math.min(b, hi) - Math.max(a, lo)) / Math.max(0.1, b - a);
  const gap = dir === 'h' ? t.box.y0 - line[0].y : line[0].x - t.box.x1;
  if (gap < -0.8 || gap > over || share < 0.45) return null; return gap;
}

/** The bookmarks' word on which parts there are, when the PDF has it. */
export interface Known { designators?: Set<string>; /** Its own word on what is where (marks.ts), in the page's points. */ marks?: Marks | null; /** The names of nets that its marks have on any page. */ nets?: Set<string>; /** For measuring: what became of every text. */ trace?: (list: { text: string; used: string; at: Vec2; color: number; size: number }[]) => void }

/**
 * Reads a page, and reads it again when the points where wires, pins and names meet show the grid better than the lines of all
 * symbols together did: what is connected sits on the grid, what is only drawn often doesn't.
 */
export function readPage(whole: Ink, page: number, known: Known = {}): PageRead {
  const { ink: raw, by } = known.marks ? { ink: whole, by: { x: 0, y: 0 } } : trimmed(whole), ink = cleaned(raw), first = gridOf(ink), read = readOnce(raw, ink, page, known, first), seen = gridOfPoints(read, first, ink);
  const same = Math.abs(seen.pitch / first.pitch - 1) < 1e-4 && first.fits === seen.fits && Math.abs(seen.dx - first.dx) + Math.abs(seen.dy - first.dy) < 0.01 * first.pitch;
  const out = same || !seen.fits ? read : readOnce(raw, ink, page, known, seen); out.place.x += by.x * out.place.k; out.place.y += by.y * out.place.k; return close(out) ? larger(out, 2) : out;
}
/** Whether the pins of its bodies stand 50 mil apart, too close for names in a sheet's own type: a drawing with small lettering, or on a small paper. */
function close(r: PageRead): boolean {
  const l: number[] = []; for (const p of r.parts) { if (p.pins.length < 4) continue; for (const d of [0, 1, 2, 3]) { const v = p.pins.filter((q) => q.dir === d).map((q) => (d % 2 ? q.at.x : q.at.y)).sort((a, b) => a - b); for (let i = 1; i < v.length; i++) if (v[i]! - v[i - 1]! > 0.8) l.push(v[i]! - v[i - 1]!); } }
  l.sort((a, b) => a - b); return l.length > 5 && l[Math.floor(l.length / 2)]! < 6.2 && l[Math.floor(0.15 * l.length)]! > 3.8;
}
/** The same page so many times as large (its lines as thick as before). */
function larger(r: PageRead, k: number): PageRead {
  const seen = new Set<unknown>(), SIZES = new Set(['x', 'y', 'x0', 'y0', 'x1', 'y1', 'length', 'size', 'width', 'height', 'r', 'k', 'scale']);
  const go = (o: unknown): void => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (o instanceof Set || Array.isArray(o)) { for (const v of o) go(v); return; } if (o instanceof Map) { for (const [a, b] of o) { go(a); go(b); } return; } const e = o as Record<string, unknown>, stroke = 'pts' in e; for (const [key, v] of Object.entries(e)) { if (typeof v === 'number') { if (SIZES.has(key) && !(stroke && key === 'width')) e[key] = v * k; } else go(v); } }; go(r); return r;
}
/** A sheet printed on a corner of a larger page (a landscape one on an upright page): the page is what the drawing takes up. */
function trimmed(ink: Ink): { ink: Ink; by: Vec2 } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const see = (p: Vec2) => { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; };
  for (const s of ink.strokes) if (s.stroke !== null || s.fill !== 0xffffff) s.pts.forEach(see); for (const r of ink.runs) see(r.at); if (!(x1 > x0) || !(y1 > y0) || ((x1 - x0) > 0.8 * ink.width && (y1 - y0) > 0.8 * ink.height)) return { ink, by: { x: 0, y: 0 } };
  const m = 0.012 * Math.max(x1 - x0, y1 - y0), T = (p: Vec2): Vec2 => ({ x: p.x - x0 + m, y: p.y - y0 + m });
  return { by: { x: m - x0, y: m - y0 }, ink: { ...ink, width: x1 - x0 + 2 * m, height: y1 - y0 + 2 * m, runs: ink.runs.map((r) => ({ ...r, at: T(r.at) })), ...(ink.blind ? { blind: ink.blind.map((b) => ({ ...b, at: T(b.at) })) } : {}), images: ink.images.map(([a, b, c]) => [T(a), T(b), T(c)]), strokes: ink.strokes.map((s) => ({ ...s, pts: s.pts.map(T), ctrl: s.ctrl.map((c) => (c ? [T(c[0]), T(c[1])] as [Vec2, Vec2] : null)) })) } };
}
function gridOfPoints(r: PageRead, was: Grid, ink: Ink): Grid {
  const xs = new Map<number, number>(), ys = new Map<number, number>(), see = (m: Map<number, number>, v: number) => { const q = Math.round(v * 50) / 50; m.set(q, Math.min(4, (m.get(q) ?? 0) + 1)); };
  for (const p of [...r.wires.flatMap((w) => [w.a, w.b]), ...r.parts.flatMap((p) => p.pins.map((q) => q.at)), ...r.powers.map((p) => p.at)]) { const x = (p.x - r.origin.x) / r.scale + was.dx, y = (p.y - r.origin.y) / r.scale + was.dy; see(xs, x); see(ys, y); }
  if (xs.size + ys.size < 16) return was; const sizes = ink.runs.map((t) => t.size).sort((a, b) => a - b); return gridFrom([...xs], [...ys], (sizes[Math.floor(sizes.length / 2)] ?? 5) * 1.2);
}

const DIRV: Vec2[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
/** A name with the sheet and the zone that it goes on to (PB5/1.3A). */
const XREF = /^([+-]?[A-Za-z0-9]\S*)\/\d{1,2}\.\d{1,2}[A-H]$/;

function readOnce(raw: Ink, ink0: Ink, page: number, known: Known, fit: Grid): PageRead {
  const k = 10 / fit.pitch;
  // Into sheet units, the grid's lines at whole ones
  const P = (p: Vec2): Vec2 => ({ x: (p.x - fit.dx) * k + 0, y: (p.y - fit.dy) * k });
  const shift = { x: Math.ceil((fit.dx * k) / 10) * 10, y: Math.ceil((fit.dy * k) / 10) * 10 }, Q = (p: Vec2): Vec2 => { const a = P(p); return { x: a.x + shift.x, y: a.y + shift.y }; };
  const strokes: Stroke[] = ink0.strokes.map((s) => ({ ...s, pts: s.pts.map(Q), ctrl: s.ctrl.map((c) => (c ? [Q(c[0]), Q(c[1])] as [Vec2, Vec2] : null)), width: s.width * k }));
  // (a designator and a value written close one after the other are two texts: R101 2K)
  const runs2 = ink0.runs.flatMap((r) => {
    const g = r.gaps?.[0], q = r.angle * Math.PI / 180, part = (n: number, at: number) => [{ ...r, text: r.text.slice(0, n).trim(), width: Math.min(at, r.width) }, { ...r, text: r.text.slice(n).trim(), width: r.width - at, at: { x: r.at.x + at * Math.cos(q), y: r.at.y + at * Math.sin(q) } }];
    if (g && DES_USUAL.test(r.text.slice(0, g.n).trim())) return part(g.n, g.at);
    const m = /^(\S+) +(\d\S*|(?=\S{4})[A-Z][A-Z0-9\-./]*\d[A-Za-z0-9\-./]*)$/.exec(r.text); if (!m || !(DES_USUAL.test(m[1]!) || /^\d{1,2}[A-JLNP-UW-Z][A-Z]{0,2}\d{1,3}$/.test(m[1]!)) || (/^\d+$/.test(m[2]!) && !/^(?:R|C|L|RN)\d/.test(m[1]!))) return [r.gaps ? { ...r, text: r.text.replace(/\s+/g, ' ') } : r]; return part(m[1]!.length, r.width - r.width * m[2]!.length / r.text.length);
  });
  const texts: Text[] = runs2.map((r) => textOf({ ...r, text: r.text.replace(XREF, '$1'), at: Q(r.at), size: r.size * k, width: r.width * k }));
  const W = raw.width * k, H = raw.height * k, doubts: Doubt[] = (ink0.blind ?? []).map((b) => ({ at: Q(b.at), kind: 'text' as const, what: `Text in the font ${b.font || 'without a name'} left out: the PDF doesn't say which letters it draws (${b.n} ${b.n === 1 ? 'piece' : 'pieces'} of it)` }));
  // Items, numbered in the order they were drawn, with the text between them as breaks
  const cuts = ink0.runs.map((r) => r.seq).sort((a, b) => a - b); let c = 0;
  const items: Item[] = strokes.map((s, i) => { while (c < cuts.length && cuts[c]! < s.seq) c++; return itemOf(s, i, c); });
  const places = placeItems(items), role: string[] = items.map(() => '');

  // Patches without an outline that only clear the ground under text
  if (ink0.ground !== undefined) for (const it of items) if (it.s.stroke === null && it.s.fill === 0xffffff && !it.dot && it.box.x1 - it.box.x0 > 8) role[it.id] = 'note';

  /* ── the frame, with the title block that hangs on it ── */
  const frame = new Set<number>(), title: Box[] = [];
  {
    const edge = items.filter((it) => { if (role[it.id]) return false; const w = it.box.x1 - it.box.x0, h = it.box.y1 - it.box.y0; if (it.s.fill !== null && it.s.stroke === null) return false; const nx = Math.min(it.box.x0 - shift.x + 0, W - it.box.x1 + shift.x), ny = Math.min(it.box.y0, H - it.box.y1 + shift.y); return (w > 0.75 * W && h > 0.75 * H && it.s.closed) || (it.dir === 'h' && w > 0.6 * W && (it.box.y0 < 0.14 * H || it.box.y0 > 0.86 * H)) || (it.dir === 'v' && h > 0.6 * H && (it.box.x0 < 0.1 * W || it.box.x0 > 0.9 * W)) || (nx < 0 && ny < 0); });
    // (a border whose sides are drawn from tick to tick: pieces end to end along most of the page)
    for (const d of ['h', 'v'] as const) { const size = d === 'h' ? W : H, across = d === 'h' ? H : W, sides = new Map<number, Item[]>(); for (const it of items) { if (role[it.id] || it.dir !== d) continue; const c = (d === 'h' ? it.box.y0 - shift.y : it.box.x0 - shift.x); if (c > 0.1 * across && c < 0.9 * across) continue; const k = Math.round(c); sides.set(k, [...(sides.get(k) ?? []), it]); }
      for (const l of sides.values()) { if (l.length < 2) continue; const spans = l.map((it) => (d === 'h' ? [it.box.x0, it.box.x1] : [it.box.y0, it.box.y1]) as [number, number]).sort((p, q) => p[0] - q[0]); let end = spans[0]![0], sum = 0, holes = 0; for (const [p, q] of spans) { if (p - end > 1) holes++; sum += Math.max(0, q - Math.max(p, end)); end = Math.max(end, q); } if (sum > 0.8 * size && !holes) for (const it of l) if (!edge.includes(it)) edge.push(it); } }
    // (lines near an edge that don't go round the page are something else: a caption's box, a section's)
    const round = edge.length ? edge.map((e) => e.box).reduce(joinBox) : null; if (!round || round.x1 - round.x0 < 0.75 * W || round.y1 - round.y0 < 0.75 * H) edge.length = 0;
    const todo = edge.map((e) => e.id); for (const i of todo) frame.add(i);
    while (todo.length) {
      const it = items[todo.pop()!]!;
      for (const [a, b] of it.segs) for (const o of places.near(boxOf([a, b]), 1)) {
        if (frame.has(o.id) || role[o.id]) continue; const straight = o.segs.every(([p, q]) => Math.abs(p.x - q.x) < 0.2 || Math.abs(p.y - q.y) < 0.2); if (!straight) continue;
        if (itemGap(it, o) <= 0.7) { frame.add(o.id); todo.push(o.id); }
      }
    }
    // More than a border and a title block hangs on it: the drawing runs into its frame, which then is only the border itself
    if (frame.size > 0.45 * items.length && items.length > 60) { frame.clear(); for (const e of edge) frame.add(e.id); }
    // (sections of a page are ruled off by lines too: a title block is a corner of it, not most of it)
    for (const part of [0.6, 0.3, 0.15]) {
      const cells = [...frame].map((i) => items[i]!.box).filter((b) => b.x1 - b.x0 < part * W && b.y1 - b.y0 < part * H && b.x1 - b.x0 + b.y1 - b.y0 > 0.02 * (W + H)), made: Box[] = [];
      for (let again = true, list = cells; again;) { again = false; const next: Box[] = []; for (const b of list) { const hit = next.findIndex((n) => boxGap(n, b) < 1); if (hit < 0) next.push(b); else { next[hit] = joinBox(next[hit]!, b); again = true; } } list = next; if (!again) made.push(...next.filter((b) => b.x1 - b.x0 > 20 && b.y1 - b.y0 > 5)); }
      const parts = (b: Box) => new Set(texts.filter((t) => DES_USUAL.test(t.t.text) && inBox(t.mid, b)).map((t) => t.t.text)).size > 2; if (made.some((b) => (b.x1 - b.x0) * (b.y1 - b.y0) > 0.22 * W * H || (part > 0.2 && parts(b)))) continue; for (let i = made.length - 1; i >= 0; i--) if (parts(made[i]!)) made.splice(i, 1); title.push(...made); break;
    }
    for (const i of frame) role[i] = 'frame';
    const outer = edge.length ? edge.map((e) => e.box).reduce(joinBox) : null, inner = edge.filter((e) => e.s.closed).map((e) => e.box).sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0];
    for (const t of texts) if (title.some((b) => inBox(t.mid, b, 0.5)) || (outer && inner && inBox(t.mid, outer, 1) && !inBox(t.mid, inner)) || (outer && !inBox(t.mid, outer, 1))) t.used = 'frame';
    // A picture or small marks inside the title block
    for (const it of items) if (!role[it.id] && title.some((b) => inBox(midOf(it.box), b) && it.box.x0 >= b.x0 - 1 && it.box.x1 <= b.x1 + 1 && it.box.y0 >= b.y0 - 1 && it.box.y1 <= b.y1 + 1)) role[it.id] = 'frame';
  }
  /* ── the PDF's own word on its pins ── */
  const B = (b: Box): Box => { const p = Q({ x: b.x0, y: b.y0 }), q = Q({ x: b.x1, y: b.y1 }); return { x0: p.x, y0: p.y, x1: q.x, y1: q.y }; };
  const marks = known.marks ? { pins: known.marks.pins.map((m) => ({ ...m, box: B(m.box) })), parts: known.marks.parts.map((m) => ({ ...m, box: B(m.box) })), labels: known.marks.labels.map((m) => ({ ...m, box: B(m.box) })), ports: known.marks.ports.map((m) => ({ ...m, box: B(m.box) })) } : null;
  type PinMark = NonNullable<typeof marks>['pins'][number];
  const pinMark = new Map<number, PinMark>(), looseMarks: PinMark[] = [], outer = new Map<number, 0 | 1>();
  if (marks) {
    const found: { m: PinMark; it: Item; v: number }[] = [];
    for (const m of marks.pins) {
      const b = m.box, w = b.x1 - b.x0, h = b.y1 - b.y0, dir = w >= h ? 'h' : 'v', big = { x0: b.x0 - 1.8, y0: b.y0 - 1.8, x1: b.x1 + 1.8, y1: b.y1 + 1.8 }, c = midOf(b);
      for (const it of places.near(b, 2)) { if (!it.dir || frame.has(it.id) || it.s.dash || it.box.x0 < big.x0 || it.box.x1 > big.x1 || it.box.y0 < big.y0 || it.box.y1 > big.y1) continue; const l = far(it.line![0], it.line![1]); if (l < 1 || (it.dir !== dir && Math.max(w, h) > 6)) continue; found.push({ m, it, v: far(midOf(it.box), c) + Math.abs(l - Math.max(w, h)) * 0.6 + (it.dir === dir ? 0 : 3) }); }
    }
    const got = new Set<PinMark>(); for (const { m, it } of found.sort((a, b) => a.v - b.v)) { if (got.has(m) || pinMark.has(it.id)) continue; got.add(m); pinMark.set(it.id, m); role[it.id] = 'pin'; } for (const m of marks.pins) if (!got.has(m)) looseMarks.push(m);
  }
  // Dashed lines drawn dash by dash: many short pieces of one look on one line, one after the other
  { const on = new Map<string, Item[]>(); for (const it of items) if (!role[it.id] && it.dir && !it.s.dash && far(it.line![0], it.line![1]) < 7) { const k = `${it.style}|${it.dir}|${Math.round((it.dir === 'h' ? it.line![0].y : it.line![0].x) * 5)}`; const l = on.get(k); if (l) l.push(it); else on.set(k, [it]); }
    for (const l of on.values()) { if (l.length < 6) continue; const h = l[0]!.dir === 'h', lo = (i: Item) => (h ? i.box.x0 : i.box.y0), hi = (i: Item) => (h ? i.box.x1 : i.box.y1); l.sort((a, b) => lo(a) - lo(b)); let from = 0; for (let i = 1; i <= l.length; i++) { const g = i < l.length ? lo(l[i]!) - hi(l[i - 1]!) : Infinity; if (g > 0.05 && g < 5) continue; if (i - from >= 6) { for (let k = from; k < i; k++) role[l[k]!.id] = 'dash'; const a = l[from]!, z = l[i - 1]!, n = itemOf({ ...a.s, pts: h ? [{ x: lo(a), y: a.line![0].y }, { x: hi(z), y: a.line![0].y }] : [{ x: a.line![0].x, y: lo(a) }, { x: a.line![0].x, y: hi(z) }], ctrl: [null], dash: true }, items.length, a.run); items.push(n); role.push('note'); } from = i; } } }
  for (const it of items) if (!role[it.id] && it.s.dash && Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) > 40) role[it.id] = 'note';
  // Crosses on the end of a line: not connected
  const crosses: PageRead['crosses'] = []; {
    const lax = ink0.traced ? 3 : 1, slant = items.filter((it) => !role[it.id] && it.line && !it.dir && Math.abs(Math.abs(it.line[0].x - it.line[1].x) - Math.abs(it.line[0].y - it.line[1].y)) < 0.5 * lax && far(it.line[0], it.line[1]) > 3 && far(it.line[0], it.line[1]) < 20), ps = placeItems(slant);
    for (const a of slant) for (const b of ps.at(midOf(a.box), 1)) { if (b.id <= a.id || role[a.id] || role[b.id]) continue; const la = a.line!, lb = b.line!; if (far(midOf(a.box), midOf(b.box)) > 0.4 * lax || Math.abs(far(la[0], la[1]) - far(lb[0], lb[1])) > 0.4 * lax || Math.abs((la[1].x - la[0].x) * (lb[1].x - lb[0].x) + (la[1].y - la[0].y) * (lb[1].y - lb[0].y)) > 0.05 * lax * far(la[0], la[1]) ** 2) continue;
      const c = midOf(a.box); if (![...places.at(c, 1)].some((o) => o !== a && o !== b && o.dir && (far(c, o.line![0]) < 0.8 + 0.2 * lax || far(c, o.line![1]) < 0.8 + 0.2 * lax))) continue; role[a.id] = role[b.id] = 'cross'; crosses.push({ ...c, color: a.s.stroke ?? 0, r: (a.box.x1 - a.box.x0) / 2 }); }
    // (off a picture an arm may come in halves, or bent a little where the line meets it: three of the four ways out are enough)
    if (ink0.traced) { const arms = items.filter((it) => !role[it.id] && !it.dir && !it.s.closed && it.s.fill === null && it.segs.length < 4 && !it.s.ctrl.some(Boolean) && Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) < 15), near = placeItems(arms), done = new Set<string>();
      for (const it of items) { if (!it.dir || role[it.id] || far(it.line![0], it.line![1]) < 5) continue; for (const e of it.line!) { const key = `${Math.round(e.x / 3)},${Math.round(e.y / 3)}`; if (done.has(key)) continue; const ways = new Map<string, number>(), mine = new Set<Item>();
        for (const o of near.at(e, 2)) { if (role[o.id]) continue; const ends = [o.s.pts[0]!, o.s.pts.at(-1)!], close = Math.min(...o.segs.map((g) => toSeg(e, g))); if (close > 2) continue; let on = false; for (const q of ends) { const dx = q.x - e.x, dy = q.y - e.y, l = Math.hypot(dx, dy); if (l < 2 || l > 9 || Math.abs(dx) < 0.45 * Math.abs(dy) || Math.abs(dy) < 0.45 * Math.abs(dx)) continue; ways.set(`${Math.sign(dx)}${Math.sign(dy)}`, l); on = true; } if (on) mine.add(o); }
        const l = [...ways.values()]; if (ways.size < 3 || Math.max(...l) > 2.4 * Math.min(...l)) continue; done.add(key); for (const o of mine) role[o.id] = 'cross'; crosses.push({ x: e.x, y: e.y, color: [...mine][0]!.s.stroke ?? 0, r: Math.max(...l) * 0.7 }); } } }
  }
  const live = () => items.filter((it) => !role[it.id]), free = () => texts.filter((t) => !t.used);

  /* ── wires: the look of line that carries names and meets its own kind ── */
  const score = new Map<string, { names: number; meets: number; n: number; len: number }>();
  // A wire may be one line with corners: its pieces, to be wires if its look turns out to be theirs
  const pieces = new Map<Item, Item[]>();
  for (const it of live()) { if (it.s.closed || it.s.fill !== null || it.s.dash || it.segs.length < 2 || far(it.s.pts[0]!, it.s.pts.at(-1)!) < 0.3 || it.s.ctrl.some(Boolean) || it.segs.some(([a, b]) => far(a, b) > 0.05 && Math.abs(a.x - b.x) > 0.15 && Math.abs(a.y - b.y) > 0.15)) continue;
    const l = it.segs.filter(([a, b]) => far(a, b) > 0.05).map(([a, b]) => { const n = itemOf({ ...it.s, pts: [a, b], ctrl: [null] }, items.length, it.run); items.push(n); role.push('piece'); return n; }); pieces.set(it, l); }
  const straight = [...live().filter((it) => it.line && it.dir && !it.s.dash), ...[...pieces.values()].flat().filter((it) => it.dir)];
  const lines = placeItems(straight);
  for (const it of straight) { const s = score.get(it.style) ?? { names: 0, meets: 0, n: 0, len: 0 }; s.n++; s.len += far(it.line![0], it.line![1]); score.set(it.style, s); }
  // (lines with numbers over them are pins)
  const numbered0 = new Map<string, number>();
  for (const t of free()) {
    const no = NUMBER.test(t.t.text); if ((!no && !/[A-Za-z]/.test(t.t.text)) || t.t.text.length > 40) continue;
    let best: Item | null = null, bg = 7; for (const it of lines.near(t.box, 8)) { const g = along(t, it.line!, it.dir!); if (g !== null && Math.abs(g) < bg) { bg = Math.abs(g); best = it; } }
    if (best && no) numbered0.set(best.style, (numbered0.get(best.style) ?? 0) + 1); else if (best) score.get(best.style)!.names++;
  }
  for (const d of live().filter((it) => it.dot)) { const on = new Map<string, number>(); for (const it of lines.at(d.dot!.c, 1)) if (toSeg(d.dot!.c, it.line!) < 0.7) on.set(it.style, (on.get(it.style) ?? 0) + 1); for (const [s, n] of on) if (n > 1) score.get(s)!.meets += 1; }
  // Corners are wires' work; a line that ends on another's middle with no dot there, a sign's (a supply's bar on its stem)
  const dotPlaces = placeItems(live().filter((it) => it.dot)), tees = new Map<string, number>();
  for (const it of straight) for (const e of it.line!) for (const o of lines.at(e, 1)) if (o !== it && o.style === it.style && o.dir !== it.dir && toSeg(e, o.line!) < 0.4) { if (far(e, o.line![0]) < 0.6 || far(e, o.line![1]) < 0.6) score.get(it.style)!.meets += 0.15; else if (![...dotPlaces.near({ x0: e.x, y0: e.y, x1: e.x, y1: e.y }, 3)].some((d) => far(d.dot!.c, e) < 1)) tees.set(it.style, (tees.get(it.style) ?? 0) + 1); break; }
  // What the pins told by the PDF end on
  const pinned = new Map<string, number>(); for (const id of pinMark.keys()) for (const e of items[id]!.line!) for (const o of lines.at(e, 1)) if (toSeg(e, o.line!) < TOUCH) pinned.set(o.style, (pinned.get(o.style) ?? 0) + 1);
  for (const [st, n] of pinned) score.get(st)!.meets += 0.1 * n;
  // Closed and curved shapes and slanting lines are symbols' work: a look they share with straight lines is less likely that of wires
  const drawn = new Map<string, number>(); for (const it of live()) if (!it.dir && !it.dot) drawn.set(it.style, (drawn.get(it.style) ?? 0) + 1);
  // Lines that go round and meet again, with nothing else on their corners, are a box
  { const at = new Map<string, Item[]>(), key = (it: Item, e: Vec2) => `${it.style}|${Math.round(e.x)},${Math.round(e.y)}`; for (const it of straight) for (const e of it.line!) at.set(key(it, e), [...(at.get(key(it, e)) ?? []), it]);
    for (const it of straight) { let on = it, e = it.line![1], n = 1; for (; n < 9; n++) { const l = at.get(key(on, e))!; if (l.length !== 2) break; const next = l[0] === on ? l[1]! : l[0]!; if (next === it) break; e = key(next, next.line![0]) === key(on, e) ? next.line![1] : next.line![0]; on = next; } if (n > 3 && n < 9 && key(on, e) === key(it, it.line![0]) && at.get(key(on, e))!.length === 2) drawn.set(it.style, (drawn.get(it.style) ?? 0) + 1); } }
  const leads = new Set<number>(), pure = (style: string) => { const n = score.get(style)!.n, d = (drawn.get(style) ?? 0) + (tees.get(style) ?? 0); return n / (n + 4 * d); };
  const ranked = [...score].map(([style, s]) => ({ style, p: pure(style), v: (s.names + 2 * s.meets + Math.min(s.n, 40) * 0.02) * (0.25 + 0.75 * pure(style)) })).sort((a, b) => b.v - a.v);
  const top = ranked[0]?.v ?? 0, wireStyles = new Set(ranked.filter((r, i) => i === 0 || (r.v >= Math.max(2, 0.05 * top) && r.p > 0.8 && r.p >= ranked[0]!.p * 0.9 && (numbered0.get(r.style) ?? 0) <= 0.25 * score.get(r.style)!.n)).map((r) => r.style)); if (!wireStyles.size && ranked[0]) wireStyles.add(ranked[0].style);
  const colourOf = (s: string) => s.split('|')[0]!, wireColour = colourOf(ranked[0]?.style ?? '');
  // Drawn in one colour throughout: what is a wire, a pin and a body is told further on by how the lines meet, as their look says nothing
  const shaped = live().filter((it) => !it.dot && !it.dir && (it.s.closed || it.s.ctrl.some(Boolean) || !!it.line) && !it.s.dash && Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) < 400), mono = !pinMark.size && shaped.length > 8 && shaped.filter((it) => (it.s.stroke === null ? `${it.s.fill}` : colourOf(it.style)) === wireColour).length > 0.7 * shaped.length;
  if (mono) for (const it of straight) if (it.s.fill === null && colourOf(it.style) === wireColour) wireStyles.add(it.style);
  for (const it of straight) if (wireStyles.has(it.style)) role[it.id] = 'wire';
  // In one colour with the wires: a short line that a line ends on in the middle, with nothing at its own ends, is a plate or a bar; so are the shorter ones beside it
  { const mine = straight.filter((it) => role[it.id] === 'wire'), bars: Item[] = [], len = (it: Item) => far(it.line![0], it.line![1]);
    // (longer ones where two alike stand side by side: a capacitor's plates)
    const twin = (it: Item) => { const m = midOf(it.box); return [...lines.near(it.box, 16)].some((o) => o !== it && o.dir === it.dir && Math.abs(len(o) - len(it)) < 0.5 && far(midOf(o.box), m) > 2 && (it.dir === 'h' ? Math.abs(midOf(o.box).x - m.x) : Math.abs(midOf(o.box).y - m.y)) < 0.5 && free2(o)); };
    const free2 = (it: Item) => it.line!.every((e) => ![...lines.at(e, 1)].some((o) => o !== it && toSeg(e, o.line!) < TOUCH));
    // (signs side by side whose bars touch: each bar has a line of its own on its middle)
    const centred = (it: Item, but?: Item) => { const m = midOf(it.box); return [...lines.at(m, 1)].some((o) => o !== it && o !== but && o.dir !== it.dir && o.line!.some((e) => far(e, m) < 0.6)); };
    const free3 = (it: Item) => centred(it) && it.line!.every((e) => [...lines.at(e, 1)].every((o) => o === it || toSeg(e, o.line!) >= TOUCH || (o.dir === it.dir ? len(o) < 26 && centred(o) : o.line!.some((q) => far(q, e) < 1.2 && [...lines.at(q, 1)].some((b) => b !== it && b !== o && b.dir === it.dir && len(b) < 26 && far(midOf(b.box), q) < 0.6)))));
    const short = mine.filter((it) => len(it) < 26 || (len(it) < 45 && twin(it)));
    // (the three bars of a ground are known for what they are though a wire runs past the end of the longest)
    const rake = (it: Item) => { const m = midOf(it.box); return [...lines.near(it.box, 12)].filter((o) => o !== it && o.dir === it.dir && len(o) < 0.85 * len(it) && far(midOf(o.box), m) > 1 && (it.dir === 'h' ? Math.abs(midOf(o.box).x - m.x) : Math.abs(midOf(o.box).y - m.y)) < 0.8 && free2(o)).length > 1; };
    for (const it of short) { if (!free2(it) && !rake(it) && !free3(it)) continue; const m = midOf(it.box); if ([...lines.near(it.box, 1)].some((o) => o !== it && o.dir !== it.dir && o.line!.some((e) => toSeg(e, it.line!) < TOUCH && far(e, m) < 0.2 * len(it) + 0.3)) && ![...dotPlaces.near(it.box, 2)].some((d) => far(d.dot!.c, m) < 1.5)) { role[it.id] = ''; bars.push(it); } }
    for (let i = 0; i < bars.length; i++) { const b = bars[i]!, m = midOf(b.box); for (const o of lines.near(b.box, 6)) if (role[o.id] === 'wire' && o.dir === b.dir && len(o) < 1.05 * len(b) && (free2(o) || (len(o) < 0.9 * len(b) && o.line!.every((e) => [...lines.at(e, 1)].every((x) => x === o || toSeg(e, x.line!) >= TOUCH || (x.dir === o.dir && len(x) < 26))))) && (o.dir === 'h' ? Math.abs(midOf(o.box).x - m.x) : Math.abs(midOf(o.box).y - m.y)) < 0.8 && ![...lines.near(o.box, 0.6)].some((x) => x !== o && x.dir !== o.dir && x.line!.some((e) => toSeg(e, o.line!) < TOUCH))) { role[o.id] = ''; bars.push(o); } } }
  for (const [it, l] of pieces) if (l.some((x) => role[x.id] === 'wire')) role[it.id] = 'split';
  // Followed from a picture in one colour, a sign's stem and the wire it stands on are one line: the last of it is the stem's
  if (ink0.traced) { const every = placeItems(items.filter((it) => it.dir && (!role[it.id] || role[it.id] === 'wire'))); for (const it of items.slice()) { if (role[it.id] !== 'wire' || !it.dir || it.s.dash || far(it.line![0], it.line![1]) <= 16) continue; for (const x of [0, 1] as const) { const tip = it.line![x], out = it.line![1 - x]!, l = far(tip, out), ux = (out.x - tip.x) / l, uy = (out.y - tip.y) / l, at = [...every.at(tip, 1)].filter((o) => o !== it && toSeg(tip, o.line!) < TOUCH), bar = at.length === 1 ? at[0]! : null; if (!bar || role[bar.id] || bar.dir === it.dir) continue; const long = far(bar.line![0], bar.line![1]); if (long < 3 || long > 24 || far(midOf(bar.box), tip) > 1) continue;
      if (!texts.some((t) => !t.used && MEANT.test(t.t.text) && !PASSIVE.test(t.t.text) && /[A-Za-z]/.test(t.t.text) && (t.mid.x - tip.x) * -ux + (t.mid.y - tip.y) * -uy > 0 && boxGap(t.box, bar.box) < 12 && (uy ? Math.abs(t.mid.x - tip.x) < 5 : Math.abs(t.mid.y - tip.y) < 5))) continue;
      const on = [...every.near(it.box, 1)].filter((o) => o !== it && o !== bar && role[o.id] === 'wire').flatMap((o) => o.line!.filter((e) => toSeg(e, it.line!) < TOUCH).map((e) => far(e, tip))).filter((d) => d > 3), k = Math.min(10, ...on), cut = { x: tip.x + ux * k, y: tip.y + uy * k }; role[it.id] = 'split'; for (const [p, q, r] of [[tip, cut, ''], [cut, out, 'wire']] as const) { if (far(p, q) < 1) continue; const n = itemOf({ ...it.s, pts: [p, q], ctrl: [null] }, items.length, it.run); items.push(n); role.push(r); if (!r) leads.add(n.id); } break; } } }
  // A supply's sign in the wires' own colour: a short line from a wire to the middle of a bar, a supply's name over it, no second bar behind
  { const mine = items.filter((it) => role[it.id] === 'wire' && it.dir && far(it.line![0], it.line![1]) <= 16), every = placeItems(items.filter((it) => it.dir && (!role[it.id] || role[it.id] === 'wire'))), slants = items.filter((it) => !role[it.id] && it.line && !it.dir), len = (o: Item) => far(o.line![0], o.line![1]);
    for (const it of mine) for (const x of [0, 1] as const) {
      const tip = it.line![x], out = it.line![1 - x]!, ax = Math.sign(Math.round(tip.x - out.x)), ay = Math.sign(Math.round(tip.y - out.y)), at0 = [...every.at(tip, 1)].filter((o) => o !== it && toSeg(tip, o.line!) < TOUCH), at = at0.filter((o) => role[o.id] || o.dir === it.dir || far(midOf(o.box), tip) < 0.6 || ![...every.at(midOf(o.box), 1)].some((x) => x.dir === it.dir && x.line!.some((e) => far(e, midOf(o.box)) < 0.6))), bar = at.find((o) => !role[o.id] && o.dir !== it.dir && len(o) > 3 && len(o) < 24 && far(midOf(o.box), tip) < 0.6); if (!bar || at.length > 1 || slants.some((o) => o.line!.some((e) => bar.line!.some((f) => far(e, f) < 0.6)))) continue;
      if (![...every.at(out, 1)].some((o) => o !== it && o !== bar && role[o.id] === 'wire' && toSeg(out, o.line!) < TOUCH)) continue; const past = (p: Vec2) => (p.x - tip.x) * ax + (p.y - tip.y) * ay, off = (p: Vec2) => Math.abs((p.x - tip.x) * ay) + Math.abs((p.y - tip.y) * ax);
      if ([...every.near(bar.box, 14)].some((o) => o !== bar && o.dir === bar.dir && past(midOf(o.box)) > 0.5 && past(midOf(o.box)) < 14 && off(midOf(o.box)) < 1)) continue;
      if (texts.some((t) => !t.used && MEANT.test(t.t.text) && !PASSIVE.test(t.t.text) && /[A-Za-z]/.test(t.t.text) && past(t.mid) > 0 && boxGap(t.box, bar.box) < 12 && (ay ? Math.abs(t.mid.x - tip.x) < 4 : Math.abs(t.mid.y - tip.y) < 4))) { role[it.id] = ''; leads.add(it.id); break; }
    } }
  // Followed from a picture in one colour, a pin and the wire on its end are one line: from the side of a body as far as the pins' numbers reach is the pin
  if (ink0.traced && mono) {
    const bodies = items.filter((it) => it.s.closed && it.segs.length === 4 && !['frame', 'note'].includes(role[it.id]!) && it.segs.every(([p, q]) => Math.abs(p.x - q.x) < 0.4 || Math.abs(p.y - q.y) < 0.4) && Math.min(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) > 24), slants = placeItems(items.filter((it) => !role[it.id] && !it.dir && it.segs.every(([p, q]) => far(p, q) < 16)));
    for (const body of bodies) {
      const b = body.box, pins: { it: Item; inn: Vec2; out: Vec2; l: number; to: number | null; named: boolean }[] = [];
      for (const it of items) { if (role[it.id] !== 'wire' || !it.dir || it.s.dash) continue; const h = it.dir === 'h', y = h ? it.line![0].y : it.line![0].x, [lo, hi, from, to] = h ? [b.y0, b.y1, b.x0, b.x1] : [b.x0, b.x1, b.y0, b.y1]; if (y < lo + 1 || y > hi - 1) continue; const on = (p: Vec2) => (h ? p.x : p.y), [p, q] = on(it.line![0]) < on(it.line![1]) ? it.line! : [it.line![1], it.line![0]];
        for (const [e, out, side, way] of [[p, q, to, 1], [q, p, from, -1]] as const) {
          const off = (on(e) - side) * way; if (off < -1.2 || off > 16 || (on(out) - side) * way < 3) continue;
          // (an arrow between the body and the line tells which way the signal goes)
          if (off > 1.2 && ![...slants.at(e, 1)].some((o) => o.segs.some((g) => toSeg(e, g) < 1))) continue;
          let best: number | null = null, v = 99; for (const t of texts) { if (t.used || t.q % 2 !== (h ? 0 : 1) || t.t.text.length > 6 || /\s/.test(t.t.text) || !/[A-Z0-9]/.test(t.t.text)) continue; const [t0, t1] = h ? [t.box.x0, t.box.x1] : [t.box.y0, t.box.y1], near = way > 0 ? t0 - side : side - t1, end = way > 0 ? t1 - side : side - t0, over = h ? Math.min(Math.abs(t.box.y0 - y), Math.abs(t.box.y1 - y)) : Math.min(Math.abs(t.box.x1 - y), Math.abs(t.box.x0 - y)); if (near < -1 || near > 16 || end > 42 || over > 4.5 || !(NUMBER.test(t.t.text) || /^[A-Z]{1,3}\d{0,3}(?:[A-Z]\d{1,2})?$/.test(t.t.text))) continue; if (near + over < v) { v = near + over; best = end; } }
          const inn = h ? { x: side, y } : { x: y, y: side }; const named = texts.some((t) => { if (t.q % 2 !== (h ? 0 : 1) || !/[A-Za-z]/.test(t.t.text) || !inBox(t.mid, b)) return false; const g = way > 0 ? side - (h ? t.box.x1 : t.box.y1) : (h ? t.box.x0 : t.box.y0) - side; return g > -1 && g < 10 && Math.abs((h ? t.mid.y : t.mid.x) - y) < 4; }); pins.push({ it, inn, out, l: (on(out) - side) * way, to: best, named }); break;
        } }
      // (as long as the numbers reach; else as long as most of those that end somewhere: at a cross, a corner, a dot; else, with names in the body alone, as long as usual)
      const told = pins.filter((x) => x.to !== null), many = new Map<number, number>(); for (const x of pins) if (x.l > 8 && x.l < 43) many.set(Math.round(x.l / 5) * 5, (many.get(Math.round(x.l / 5) * 5) ?? 0) + 1); const most = [...many].sort((x, y) => y[1] - x[1])[0], alike = most && most[1] >= Math.max(3, 0.25 * pins.length) ? most[0] : 0, counted = told.length >= Math.max(1, 0.34 * pins.length) ? Math.max(10, Math.ceil((Math.max(...told.map((x) => x.to!)) + 0.5) / 10) * 10) : 0;
      const long = Math.max(alike, counted) || (pins.length > 1 && pins.filter((x) => x.named).length > 0.6 * pins.length ? 20 : 0); if (!long) continue;
      for (const x of pins) { const k = Math.min(long, x.l), u = { x: (x.out.x - x.inn.x) / x.l, y: (x.out.y - x.inn.y) / x.l }, cut = x.l - k < 3 ? x.out : { x: x.inn.x + u.x * k, y: x.inn.y + u.y * k }; role[x.it.id] = 'split'; for (const [p, q, r] of [[x.inn, cut, ''], [cut, x.out, 'wire']] as const) { if (far(p, q) < 1) continue; const n = itemOf({ ...x.it.s, pts: [p, q], ctrl: [null] }, items.length, x.it.run); items.push(n); role.push(r); if (!r) leads.add(n.id); } }
    }
  }
  if (mono) {
    const wired = () => straight.filter((it) => role[it.id] === 'wire'), len = (it: Item) => far(it.line![0], it.line![1]), key = (e: Vec2) => `${Math.round(e.x)},${Math.round(e.y)}`, ends = new Map<string, Item[]>(); for (const it of wired()) for (const e of it.line!) ends.set(key(e), [...(ends.get(key(e)) ?? []), it]);
    const at = (e: Vec2) => { const out = new Set<Item>(); for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const o of ends.get(`${Math.round(e.x) + dx},${Math.round(e.y) + dy}`) ?? []) if (o.line!.some((f) => far(e, f) < 0.7)) out.add(o); return [...out]; }, art = new Set<Item>(shaped);
    // Four lines that go round, with nothing else on their corners and no dot on their sides: a body, not a ring of wires
    for (const a of wired()) { if (a.dir !== 'h' || art.has(a)) continue; const [p, q] = a.line![0].x < a.line![1].x ? a.line! : [a.line![1], a.line![0]]; for (const l of at(p)) for (const r of at(q)) { if (l.dir !== 'v' || r.dir !== 'v') continue; const lo = far(l.line![0], p) < 0.7 ? l.line![1] : l.line![0], ro = far(r.line![0], q) < 0.7 ? r.line![1] : r.line![0]; if (Math.abs(lo.y - ro.y) > 0.7 || lo.y > p.y) continue; const b = at(lo).find((o) => o !== a && o.dir === 'h' && o.line!.some((e) => far(e, ro) < 0.7)); if (!b || [p, q, lo, ro].some((e) => at(e).length !== 2)) continue;
      const box = [a, l, r, b].map((o) => o.box).reduce(joinBox); if ([...dotPlaces.near(box, 1)].some((d) => { const c = d.dot!.c; return [a, l, r, b].some((o) => toSeg(c, o.line!) < 0.7); })) continue; for (const o of [a, l, r, b]) { role[o.id] = ''; art.add(o); } } }
    for (const it of straight) if (!role[it.id]) art.add(it);
    // What touches is one symbol; a line from it that nothing but a number lies along is a pin of it
    const named = (it: Item) => { for (const t of texts) if (!t.used && !NUMBER.test(t.t.text) && /[A-Za-z]/.test(t.t.text)) { const g = along(t, it.line!, it.dir!, 2); if (g !== null && g < 4) return true; } return false; };
    const held = new Set<Item>(), rootOf = new Map<Item, number>(), outOf = new Map<Item, Vec2>(), numbered = (it: Item, any = false) => texts.some((t) => { if (t.used || !(any ? NUMBER : /^\d{1,3}$/).test(t.t.text)) return false; const g = along(t, it.line!, it.dir!, 2); return g !== null && g < 4; });
    for (let round = 0; round < 5; round++) {
      const all = placeItems([...art]), list = [...art].filter((it) => !leads.has(it.id)), ap = placeItems(list), no = new Map(list.map((it, i) => [it, i])), sets = new Sets(list.length); for (const it of list) for (const o of ap.near(it.box, 1)) if (o.id > it.id && itemGap(it, o) <= TOUCH) sets.join(no.get(it)!, no.get(o)!);
      const box = new Map<number, Box>(); list.forEach((it, i) => { const r = sets.find(i); box.set(r, box.has(r) ? joinBox(box.get(r)!, it.box) : it.box); }); let did = 0;
      for (const it of wired()) { const l = len(it); const on = it.line!.map((e) => { for (const o of ap.at(e, 1)) if (o !== it && o.segs.some((g) => toSeg(e, g) <= TOUCH)) return sets.find(no.get(o)!); return -1; }) as [number, number]; const within = (r: number) => { const b = box.get(r)!; return Math.max(b.x1 - b.x0, b.y1 - b.y0) < 300 && it.line!.every((e) => inBox(e, b, 0.6)); };
        // (a line that others of a symbol end on in the middle, with no dot there, is a plate of it; the shortest ones between two pieces hold them together)
        const teed = l < 45 && [...all.near(it.box, 1)].some((o) => o !== it && o.dir && o.dir !== it.dir && o.line!.some((e) => toSeg(e, it.line!) <= TOUCH && it.line!.every((f) => far(e, f) > 1.2) && ![...dotPlaces.at(e, 1)].length));
        if (teed || (on[0] >= 0 && on[1] >= 0 && l < 9)) { role[it.id] = ''; art.add(it); did++; continue; }
        if ((on[0] >= 0 && on[0] === on[1] && l < 60) || (on[0] >= 0 && within(on[0])) || (on[1] >= 0 && within(on[1]))) { role[it.id] = ''; art.add(it); did++; continue; }
        if (held.has(it) || l > 45 || (on[0] < 0) === (on[1] < 0) || named(it)) continue;
        // (a stub that goes nowhere is a stroke of the symbol)
        if (l < 7 && at(it.line![on[0] >= 0 ? 1 : 0]).length < 2) { role[it.id] = ''; art.add(it); did++; continue; } role[it.id] = ''; leads.add(it.id); art.add(it); rootOf.set(it, sets.find(no.get([...ap.at(it.line![on[0] >= 0 ? 0 : 1], 1)].find((o) => o.segs.some((g) => toSeg(it.line![on[0] >= 0 ? 0 : 1], g) <= TOUCH))!)!)); outOf.set(it, it.line![on[0] >= 0 ? 1 : 0]); did++; }
      // Two leads that would end on each other (a pin, a corner, a ground's stem): the longer one is the wire between them
      if (ink0.traced) for (const [a, p] of outOf) for (const [b, q] of outOf) { if (a === b || !leads.has(a.id) || !leads.has(b.id) || far(p, q) > TOUCH || rootOf.get(a) === rootOf.get(b)) continue; const x = numbered(a, true) !== numbered(b, true) ? (numbered(a, true) ? b : a) : len(a) > len(b) ? a : b; role[x.id] = 'wire'; leads.delete(x.id); art.delete(x); outOf.delete(x); held.add(x); }
      // A line inside a symbol looks like a lead until its real one is seen: the next line has the number, or a short one ties two of them together
      for (const it of wired()) { const l = len(it), of = it.line!.map((e) => [...outOf].filter(([, o]) => far(o, e) < TOUCH).map(([a]) => a)); if (l < 15 && of[0]!.some((a) => of[1]!.some((b) => a !== b && rootOf.get(a) === rootOf.get(b) && !numbered(a, true) && !numbered(b, true)))) { for (const x of [it, ...of[0]!, ...of[1]!]) { role[x.id] = ''; art.add(x); leads.delete(x.id); outOf.delete(x); } did++; continue; }
        if (l > 45 || of.filter((x) => x.length).length !== 1 || !numbered(it)) continue; const o = of.find((x) => x.length)!.filter((a) => !numbered(a, true)); if (!o.length) continue; for (const a of o) { leads.delete(a.id); outOf.delete(a); } did++; }
      if (!did) break;
    }
  }
  // Thicker ones of the same colour are buses
  const wireWidth = straight.filter((it) => it.style === ranked[0]?.style)[0]?.s.width ?? 1;
  for (const it of live()) if (it.line && !it.s.dash && colourOf(it.style) === wireColour && it.s.width > 1.8 * wireWidth && it.s.width > 1.5 && !(mono && (!role[it.id] || far(it.line[0], it.line[1]) < 40))) role[it.id] = 'bus';

  const wires = () => items.filter((it) => role[it.id] === 'wire'), wirePlaces = placeItems(wires());
  { // Short slanting lines from a wire's end: into a bus, when several reach one line
    const slant = live().filter((it) => it.line && !it.dir && Math.abs(Math.abs(it.line[0].x - it.line[1].x) - Math.abs(it.line[0].y - it.line[1].y)) < 0.6 && far(it.line[0], it.line[1]) > 4 && far(it.line[0], it.line[1]) < 24), into = new Map<Item, Item[]>(), straightLeft = placeItems(live().filter((it) => it.dir));
    for (const e of slant) for (const [x, y] of [[0, 1], [1, 0]] as const) { const end = e.line![x], off = e.line![y]; if (slant.some((o) => o !== e && o.line!.some((p) => far(p, end) < 0.6))) continue; if (![...wirePlaces.at(end, 1)].some((w) => far(end, w.line![0]) < TOUCH || far(end, w.line![1]) < TOUCH)) continue; const b = [...straightLeft.at(off, 1), ...wirePlaces.at(off, 1)].find((o) => o !== e && toSeg(off, o.line!) < TOUCH); if (b) { into.set(b, [...(into.get(b) ?? []), e]); break; } }
    const buses: Item[] = []; for (const [b, l] of into) if (l.length > 1 || b.s.width > 1.6 * wireWidth) { buses.push(b); for (const e of l) role[e.id] = 'entry'; }
    while (buses.length) { const b = buses.pop()!; if (role[b.id] === 'bus') continue; role[b.id] = 'bus'; for (const e of b.line!) for (const o of [...straightLeft.at(e, 1), ...wirePlaces.at(e, 1)]) if (o.style === b.style && role[o.id] !== 'bus' && (toSeg(e, o.line!) < TOUCH)) buses.push(o); }
    // What looks as they do is a bus too
    const looks = new Set(items.filter((it) => role[it.id] === 'bus').map((it) => it.style)); for (const it of live()) if (it.dir && looks.has(it.style) && !wireStyles.has(it.style)) role[it.id] = 'bus';
  }
  // Slanting ones that begin or end on wires, in their look
  for (let again = true; again;) { again = false; for (const it of live()) if (it.line && !it.dir && wireStyles.has(it.style) && far(it.line[0], it.line[1]) > 2 && it.line.some((e) => [...wirePlaces.at(e, 1)].some((w) => role[w.id] === 'wire' && (far(e, w.line![0]) < TOUCH || far(e, w.line![1]) < TOUCH)))) { role[it.id] = 'wire'; for (const [a, b] of it.segs) wirePlaces.add(boxOf([a, b]), it); again = true; } }
  // The little bows by which one wire hops over another: the wire goes on under them
  for (const it of live()) { if (it.s.closed || !it.s.ctrl.some(Boolean) || it.s.fill !== null || Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) > 10) continue; const a = it.s.pts[0]!, b = it.s.pts.at(-1)!; if ((Math.abs(a.x - b.x) > 0.3 && Math.abs(a.y - b.y) > 0.3) || far(a, b) < 1) continue; const ends = [a, b].map((e) => [...wirePlaces.at(e, 1)].some((w) => role[w.id] === 'wire' && (far(e, w.line![0]) < 0.8 || far(e, w.line![1]) < 0.8)));
    if (!ends[0] || !ends[1]) continue; role[it.id] = 'split'; const n = itemOf({ ...it.s, pts: [a, b], ctrl: [null] }, items.length, it.run); items.push(n); role.push('wire'); wirePlaces.add(n.box, n); }
  const isWire = (it: Item) => role[it.id] === 'wire';

  /* ── junction dots ── */
  for (const d of live().filter((it) => it.dot && it.dot.r < 5)) if ([...wirePlaces.at(d.dot!.c, 1)].some((w) => toSeg(d.dot!.c, w.line!) < 0.7) && d.s.stroke !== 0) role[d.id] = 'dot';
  for (const d of live().filter((it) => it.dot && it.dot.r < 5)) if ([...wirePlaces.at(d.dot!.c, 1)].some((w) => toSeg(d.dot!.c, w.line!) < 0.7)) role[d.id] = 'dot';

  // Followed from a picture, a dot on the middle of one line that nothing else comes to is a blot (the last bar of a ground that touches a wire)
  if (ink0.traced) { const ends = placeItems(items.filter((it) => it.line && role[it.id] !== 'frame' && role[it.id] !== 'note' && role[it.id] !== 'split')); for (const d of items) { if (role[d.id] !== 'dot') continue; const c = d.dot!.c, r = d.dot!.r + 0.8, on = [...ends.at(c, 3)].filter((o) => o !== d && toSeg(c, o.line!) < r), main = on.filter((o) => toSeg(c, o.line!) < 1 && o.line!.every((e) => far(e, c) > r)); if (main.length === 1 && main[0]!.dir && !on.some((o) => o !== main[0] && (o.dir !== main[0]!.dir || toSeg(c, o.line!) < 1))) role[d.id] = 'blot'; } }

  /** A small circle. */
  const ring = (it: Item) => { const w = it.box.x1 - it.box.x0, h = it.box.y1 - it.box.y0; return Math.abs(w - h) < 0.3 && w > 2 && w < 9 && it.s.ctrl.some(Boolean); };
  const isEnd0 = (p: Vec2, l: readonly [Vec2, Vec2]) => far(p, l[0]) < TOUCH || far(p, l[1]) < TOUCH;

  // Followed from a picture, two pins that end on each other are one line between two symbols: it is parted again, where the grid or its middle has it
  if (ink0.traced) {
    const art = live(), ap = placeItems(art), touch = (a: Item) => [...ap.near(a.box, 1)].filter((o) => o !== a && itemGap(a, o) <= TOUCH), size = (l: Item[]) => l.map((o) => o.box).reduce(joinBox);
    for (const it of art) { if (!it.dir || it.s.dash || colourOf(it.style) === wireColour) continue; const l = far(it.line![0], it.line![1]); if (l < 12 || l > 90) continue;
      const side = it.line!.map((e) => { const seen = new Set<Item>([it]), todo = [...ap.at(e, 1)].filter((o) => o !== it && o.segs.some((g) => toSeg(e, g) <= TOUCH)); for (const o of todo) seen.add(o); while (todo.length && seen.size < 200) for (const o of touch(todo.pop()!)) if (!seen.has(o)) { seen.add(o); todo.push(o); } seen.delete(it); return seen; }) as [Set<Item>, Set<Item>];
      if (!side[0].size || !side[1].size || [...side[0]].some((o) => side[1].has(o))) continue; const box = side.map((s) => size([...s])) as [Box, Box]; if (box.some((b) => Math.max(b.x1 - b.x0, b.y1 - b.y0) < 4)) continue;
      const near = box.map((b) => texts.filter((t) => !t.used && DES_USUAL.test(t.t.text) && boxGap(t.box, b) < 22).sort((a, c) => boxGap(a.box, b) - boxGap(c.box, b))); if (!near[0]!.length || !near[1]!.length || new Set([...near[0]!, ...near[1]!].map((t) => t.t.text)).size < 2) continue;
      const h = it.dir === 'h', [p, q] = it.line!, v = (a: Vec2) => (h ? a.x : a.y), m0 = (v(p) + v(q)) / 2, m = Math.abs(Math.round(m0 / 10) * 10 - m0) < l / 4 ? Math.round(m0 / 10) * 10 : m0, at = h ? { x: m, y: p.y } : { x: p.x, y: m }; role[it.id] = 'split'; for (const [a, b] of [[p, at], [at, q]] as const) { items.push(itemOf({ ...it.s, pts: [a, b], ctrl: [null] }, items.length, it.run)); role.push(''); } }
  }

  /* ── what is left, put together into symbols ── */
  const rest = items.filter((it) => !role[it.id] || role[it.id] === 'pin'), restPlaces = placeItems(rest), at = new Map(rest.map((it, i) => [it.id, i])), sets = new Sets(rest.length), weak: [number, number][] = [], near: [number, number][] = [];
  // A small triangle that a line only ends on, and nothing else touches: a ground, however it was drawn
  const leaf = new Set<number>(); {
    const every = placeItems(items.filter((it) => role[it.id] !== 'frame' && role[it.id] !== 'dot' && role[it.id] !== 'note' && role[it.id] !== 'piece' && role[it.id] !== 'split'));
    for (const it of rest) {
      const w = it.box.x1 - it.box.x0, h = it.box.y1 - it.box.y0; if (it.segs.length !== 3 || !(it.s.closed || far(it.segs[0]![0], it.segs[2]![1]) < 0.3) || Math.max(w, h) > 22 || Math.min(w, h) < 3.5) continue;
      let on = [...every.near(it.box, 1)].filter((o) => o !== it && itemGap(o, it) <= TOUCH);
      // (in a row of signs a corner touches the next one's line: its own line is the one in the middle of a side)
      const lead = on.filter((o) => o.dir && o.line!.some((e) => it.segs.some(([p, q]) => far(e, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }) < 0.8))); const side = lead.length === 1 ? it.segs.find(([p, q]) => lead[0]!.line!.some((e) => far(e, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }) < 0.8))! : null;
      // (nothing at its point: a diode's bar stands there)
      if (side && on.length > 1 && on.every((o) => o === lead[0] || (side.some((c) => o.segs.some((g) => toSeg(c, g) <= TOUCH)) && !it.segs.some(([c]) => far(c, side[0]) > 1 && far(c, side[1]) > 1 && o.segs.some((g) => toSeg(c, g) <= TOUCH + 0.4))))) on = lead; else if (Math.max(w, h) > 14) continue; if (!on.length || on.some((o) => !o.dir)) continue; const ends = on.map((o) => o.line!.find((e) => it.segs.some((g) => toSeg(e, g) <= TOUCH))); if (ends.some((e) => !e || far(e, ends[0]!) > 1)) continue;
      // (an arrow on a pin lies over its line; a ground hangs off the end)
      const mid = midOf(it.box); if (on.some((o) => { const [a, b] = o.line!, u = ((mid.x - a.x) * (b.x - a.x) + (mid.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2); return u > 0.02 && u < 0.98; })) continue;
      const o = on[0]!, away = far(o.line![0], ends[0]!) < 1 ? o.line![1] : o.line![0]; if (role[o.id] !== 'wire' && ![...every.at(away, 1)].some((x) => x !== o && x !== it && x.segs.some((g) => toSeg(away, g) <= TOUCH))) continue; leaf.add(it.id);
    }
  }
  // A small ring (or an arrow's or a bar's stem) on a line of its own, with a name by it: the sign of a supply, however it was drawn
  // (`stem`: which sign a line belongs to, so that signs side by side that touch stay apart; `flags`: those that are off-page marks)
  const stem = new Map<number, number>(), flags = new Set<number>(), foot = new Map<number, Vec2>(), aim = new Map<number, Vec2>(); let signs = 0;
  { // Chevrons (two slanting lines from one point), two and more on one axis: an off-page mark drawn line by line
    const leads = placeItems(items.filter((it) => it.dir && role[it.id] !== 'frame' && role[it.id] !== 'note')), slant = rest.filter((it) => it.line && !it.dir && far(it.line[0], it.line[1]) > 1.5 && far(it.line[0], it.line[1]) < 12), ps = placeItems(slant), found: { all: Set<Item>; led: boolean }[] = [];
    for (const [x, y] of [['x', 'y'], ['y', 'x']] as const) {
      const tips: { at: Vec2; l: [Item, Item]; x: number }[] = [];
      for (const a of slant) { for (const b of ps.near(a.box, 0.3)) { if (b.id <= a.id) continue; for (const p of a.line!) for (const q of b.line!) { if (far(p, q) > 0.25) continue; const u = far(p, a.line![0]) < 0.01 ? a.line![1] : a.line![0], v = far(q, b.line![0]) < 0.01 ? b.line![1] : b.line![0]; if (Math.abs(u[x] - v[x]) < 0.3 && Math.abs(u[y] + v[y] - 2 * p[y]) < 0.4 && Math.abs(u[y] - v[y]) > 1.5) tips.push({ at: p, l: [a, b], x: Math.min(p[x], u[x]) }); } } }
      tips.sort((a, b) => a.at[y] - b.at[y] || a.at[x] - b.at[x]); for (let i = 0; i < tips.length;) { let k = i + 1; while (k < tips.length && Math.abs(tips[k]!.at[y] - tips[i]!.at[y]) < 0.3) k++; const row = tips.slice(i, k).sort((a, b) => a.at[x] - b.at[x]); i = k;
        for (let f = 0; f < row.length;) { let e = f + 1; while (e < row.length && row[e]!.at[x] - row[e - 1]!.at[x] < 7) e++; const g = row.slice(f, e); f = e; const all = new Set(g.flatMap((t) => t.l)); if (all.size < 4 || all.size > 10) continue;
          // (rows of them touch: the ones meant are those that a line leads to)
          const b = [...all].map((it) => it.box).reduce(joinBox), ends = x === 'x' ? [{ x: b.x0, y: g[0]!.at.y }, { x: b.x1, y: g[0]!.at.y }] : [{ x: g[0]!.at.x, y: b.y0 }, { x: g[0]!.at.x, y: b.y1 }]; found.push({ all, led: ends.some((e) => [...leads.at(e, 1)].some((o) => o.dir === (x === 'x' ? 'h' : 'v') && isEnd0(e, o.line!))) }); } }
    }
    // (on the edge of a body they show which way its pin's signal goes)
    const edges = placeItems(rest.filter((it) => (it.s.closed || it.dir) && Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) > 24));
    for (const g of found.sort((a, b) => Number(b.led) - Number(a.led))) { if ([...g.all].some((it) => stem.has(it.id) || it.line!.some((e) => [...edges.at(e, 1)].some((o) => !g.all.has(o) && o.segs.some((q) => toSeg(e, q) <= TOUCH))))) continue; const u = ++signs; flags.add(u); for (const it of g.all) stem.set(it.id, u); }
  }
  {
    const every = placeItems(items.filter((it) => role[it.id] !== 'frame' && role[it.id] !== 'dot' && role[it.id] !== 'note' && role[it.id] !== 'piece' && role[it.id] !== 'split')), shut = rest.filter((it) => it.s.closed && Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) > 12 && (Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) < 200 || [...every.near(it.box, 1)].filter((o) => o !== it && o.dir && o.line!.some((e, k) => it.segs.some((g) => toSeg(e, g) < TOUCH) && !inBox(o.line![1 - k]!, it.box, 0.5))).length > 2));
    for (const it of rest) {
      if (!ring(it)) continue; const on = [...every.near(it.box, 1)].filter((o) => o !== it && itemGap(o, it) <= TOUCH && !(ring(o) && far(midOf(o.box), midOf(it.box)) > 5)); if (on.length !== 1 || !on[0]!.dir || role[on[0]!.id] === 'wire') continue; const l = on[0]!, m = midOf(it.box), len = far(l.line![0], l.line![1]), out = far(l.line![0], m) > far(l.line![1], m) ? l.line![0] : l.line![1]; if (len > 14) continue;
      if (shut.some((o) => inBox(m, o.box, -0.5))) continue; const met = [...every.at(out, 1)].filter((o) => o !== l && o !== it && o.segs.some((g) => toSeg(out, g) <= TOUCH)); if (!met.length || met.some((o) => role[o.id] !== 'wire' && !(o.dir && isEnd0(out, o.line!)))) continue;
      const up = l.dir === 'v'; if (!texts.some((t) => !t.used && /[A-Za-z]/.test(t.t.text) && !(DES_USUAL.test(t.t.text)) && boxGap(t.box, it.box) < 6 && (up ? Math.abs(t.mid.x - m.x) < 6 : Math.abs(t.mid.y - m.y) < 6))) continue;
      const u = ++signs; stem.set(l.id, u); stem.set(it.id, u); foot.set(u, out);
    }
  }
  // An arrow at the end of a line of its own, with a name by it: two slanting lines back from its tip
  { const every = placeItems(items.filter((it) => role[it.id] !== 'frame' && role[it.id] !== 'dot' && role[it.id] !== 'note' && role[it.id] !== 'piece' && role[it.id] !== 'split'));
    for (const it of rest) {
      if (!it.dir || stem.has(it.id) || pinMark.has(it.id)) continue; const l = far(it.line![0], it.line![1]); if (l < 4 || l > 16) continue;
      for (const x of [0, 1] as const) {
        const tip = it.line![x], out = it.line![1 - x]!, back = { x: Math.sign(Math.round(out.x - tip.x)), y: Math.sign(Math.round(out.y - tip.y)) }, on = [...every.at(tip, 1)].filter((o) => o !== it && o.segs.some((g) => toSeg(tip, g) <= TOUCH)); if (!on.length || on.length > 2 || on.some((o) => role[o.id] || stem.has(o.id) || pinMark.has(o.id) || o.s.closed || o.s.fill !== null || o.s.stroke !== it.s.stroke)) continue;
        const legs = on.flatMap((o) => o.segs.map(([p, q]) => (far(p, tip) < 0.5 ? q : far(q, tip) < 0.5 ? p : null))); if (legs.length !== 2 || legs.some((e) => !e)) continue;
        const [a, b] = legs.map((e) => { const dx = e!.x - tip.x, dy = e!.y - tip.y; return { along: dx * back.x + dy * back.y, off: -dx * back.y + dy * back.x }; }) as [{ along: number; off: number }, { along: number; off: number }]; if (a.along < 1.5 || Math.abs(a.along - b.along) > 0.4 || Math.abs(a.off + b.off) > 0.4 || Math.abs(a.off) < 1.5 || Math.abs(a.off) > 9 || a.along > l + 2) continue;
        const met = [...every.at(out, 1)].filter((o) => o !== it && o.segs.some((g) => toSeg(out, g) <= TOUCH)); if (!met.length || !met.every((o) => role[o.id] === 'wire' || role[o.id] === 'pin' || (o.dir && isEnd0(out, o.line!)))) continue;
        const u = ++signs; foot.set(u, out); stem.set(it.id, u); for (const o of on) stem.set(o.id, u); break;
      }
    } }
  // A bar on a stem of its own (with shorter bars behind it for a ground), the stem ending on a wire or a pin: rows of them touch
  { const every = placeItems(items.filter((it) => role[it.id] !== 'frame' && role[it.id] !== 'dot' && role[it.id] !== 'note' && role[it.id] !== 'piece' && role[it.id] !== 'split'));
    // (signs one under the other: the bar of each is the one that its own stem ends on the middle of)
    const barAt = (it: Item, x: 0 | 1) => { const tip = it.line![x]; return [...every.at(tip, 1)].find((o) => o.dir && o.dir !== it.dir && !role[o.id] && far(midOf(o.box), tip) < 0.6 && far(o.line![0], o.line![1]) > 3 && far(o.line![0], o.line![1]) < 24); };
    const own: { it: Item; bar: Item; tip: Vec2; away: Vec2; w: number }[] = []; for (const it of [...rest, ...wires()]) { if (!it.dir) continue; const l = far(it.line![0], it.line![1]); if (l < 1.5 || (l > 16 && role[it.id] !== 'wire')) continue; for (const x of [0, 1] as const) { const bar = barAt(it, x); if (!bar) continue; const tip = it.line![x], out = it.line![1 - x]!; own.push({ it, bar, tip, away: { x: Math.sign(tip.x - out.x), y: Math.sign(tip.y - out.y) }, w: far(bar.line![0], bar.line![1]) }); } }
    const ownBar = new Map(own.map((o) => [o.it.id, o.bar.id])), others = (o: Item, bar: Item) => own.some((g) => { if (g.bar === bar || g.bar.dir !== o.dir) return false; const c = midOf(o.box), off = Math.abs((c.x - g.tip.x) * g.away.y) + Math.abs((c.y - g.tip.y) * g.away.x), d = (c.x - g.tip.x) * g.away.x + (c.y - g.tip.y) * g.away.y; return off < 0.8 && d > -0.3 && d < 9 && (o === g.bar || far(o.line![0], o.line![1]) < g.w); });
    // The bars of a ground alone, two and more shorter ones behind the first: the line that ends on it is a wire or a part's lead
    const alone = (bar: Item, tip: Vec2, out: Vec2): boolean => {
      const w = far(bar.line![0], bar.line![1]), ax = Math.sign(Math.round(tip.x - out.x)), ay = Math.sign(Math.round(tip.y - out.y)), less = [...every.near(bar.box, 12)].filter((o) => { if (o === bar || o.dir !== bar.dir || role[o.id] || stem.has(o.id) || o.style !== bar.style) return false; const c = midOf(o.box), d = (c.x - tip.x) * ax + (c.y - tip.y) * ay; return d > 0.5 && d < 11 && Math.abs((c.x - tip.x) * ay) + Math.abs((c.y - tip.y) * ax) < 0.6 && far(o.line![0], o.line![1]) < 0.9 * w; });
      if (less.length < 2) return false; const u = ++signs; foot.set(u, tip); aim.set(u, { x: ax, y: ay }); stem.set(bar.id, u); for (const o of less) stem.set(o.id, u); return true;
    };
    // A triangle drawn as three lines, hanging by the middle of one, nothing at its point: a ground (a diode's has its bar there)
    for (const it of [...rest.filter((o) => o.dir), ...wires()]) for (const x of [0, 1] as const) {
      const bar = barAt(it, x); if (!bar || stem.has(bar.id) || stem.has(it.id) || pinMark.has(bar.id)) continue; const tip = it.line![x], out = it.line![1 - x]!, legs = [...every.near(bar.box, 1)].filter((o) => o.line && !o.dir && !role[o.id] && !stem.has(o.id) && o.s.stroke === bar.s.stroke), from = (e: Vec2) => legs.flatMap((o) => (far(o.line![0], e) < 0.4 ? [{ o, to: o.line![1] }] : far(o.line![1], e) < 0.4 ? [{ o, to: o.line![0] }] : []));
      const pair = from(bar.line![0]).flatMap((a) => from(bar.line![1]).filter((b) => b.o !== a.o && far(a.to, b.to) < 0.4).map((b) => ({ a, b })))[0]; if (!pair) continue; const top = pair.a.to, d = (top.x - tip.x) * Math.sign(Math.round(tip.x - out.x)) + (top.y - tip.y) * Math.sign(Math.round(tip.y - out.y));
      if (d < 3 || d > 16 || [...every.at(top, 1)].some((o) => o !== pair.a.o && o !== pair.b.o && !stem.has(o.id) && o.segs.some((g) => toSeg(top, g) <= TOUCH && g.some((e) => far(e, top) < 1 || toSeg(top, g) < 0.3) && !(o.dir && isEnd0(top, o.line!) && o.dir === bar.dir)))) continue;
      const u = ++signs, short = role[it.id] !== 'wire' && far(tip, out) <= 16 && [...every.at(out, 1)].some((o) => role[o.id] === 'wire' && toSeg(out, o.line!) < TOUCH); foot.set(u, short ? out : tip); for (const o of [bar, pair.a.o, pair.b.o, ...(short ? [it] : [])]) stem.set(o.id, u);
    }
    for (const it of rest) {
      if (!it.dir || stem.has(it.id) || pinMark.has(it.id)) continue; const l = far(it.line![0], it.line![1]); if (l < 1.5 || l > 16) continue;
      for (const x of [0, 1] as const) {
        const tip = it.line![x], out = it.line![1 - x]!, bar = [...every.at(tip, 1)].find((o) => o.dir && o.dir !== it.dir && !role[o.id] && !stem.has(o.id) && !pinMark.has(o.id) && far(midOf(o.box), tip) < 0.6 && far(o.line![0], o.line![1]) > 3 && far(o.line![0], o.line![1]) < 24); if (!bar) continue;
        const met = [...every.at(out, 1)].filter((o) => o !== it && o !== bar && o.segs.some((g) => toSeg(out, g) <= TOUCH));
        // (a ground straight on a part's lead, with no line of its own)
        if (met.some((o) => o.dir === bar.dir && role[o.id] !== 'wire' && far(midOf(o.box), out) < 0.6 && !stem.has(o.id)) && alone(bar, tip, out)) break;
        // (on a part's own lead: a resistor's end, a contact; a single bar has a supply's name right beyond it)
        if (met.length && met.every((o) => !role[o.id] && !o.dir && !stem.has(o.id))) {
          if (alone(bar, tip, out)) break; const ax = Math.sign(Math.round(tip.x - out.x)), ay = Math.sign(Math.round(tip.y - out.y)), past = (p: Vec2) => (p.x - tip.x) * ax + (p.y - tip.y) * ay;
          if (![...every.near(bar.box, 8)].some((o) => o !== bar && o !== it && !role[o.id] && !stem.has(o.id) && past(midOf(o.box)) > 0.3 && Math.abs((midOf(o.box).x - tip.x) * ay) + Math.abs((midOf(o.box).y - tip.y) * ax) < 8) && texts.some((t) => !t.used && MEANT.test(t.t.text) && !PASSIVE.test(t.t.text) && /[A-Za-z]{2}|\dV/.test(t.t.text) && past(t.mid) > 0 && boxGap(t.box, bar.box) < 8 && (ay ? Math.abs(t.mid.x - tip.x) < 6 : Math.abs(t.mid.y - tip.y) < 4))) { const u = ++signs; foot.set(u, tip); aim.set(u, { x: ax, y: ay }); stem.set(bar.id, u); break; }
        }
        if (!met.length || !met.every((o) => role[o.id] === 'wire' || role[o.id] === 'pin' || ((leaf.has(o.id) || stem.has(o.id)) && met.length > 1) || (o.dir && isEnd0(out, o.line!)))) continue;
        // (other lines that end on it: a transistor's channel)
        if ([...every.near(bar.box, 1)].some((o) => o !== it && o !== bar && o.dir !== bar.dir && !stem.has(o.id) && role[o.id] !== 'wire' && (ownBar.get(o.id) ?? bar.id) === bar.id && o.segs.some((g) => g.some((e) => toSeg(e, bar.line!) < TOUCH)))) continue;
        // (a plate as long across from it: a capacitor)
        const w = far(bar.line![0], bar.line![1]), away = { x: Math.sign(tip.x - out.x), y: Math.sign(tip.y - out.y) }, beyond = [...every.near(bar.box, 24)].filter((o) => o !== bar && o.dir === bar.dir).map((o) => ({ o, d: (midOf(o.box).x - tip.x) * away.x + (midOf(o.box).y - tip.y) * away.y, off: Math.abs((midOf(o.box).x - tip.x) * away.y) + Math.abs((midOf(o.box).y - tip.y) * away.x), l: far(o.line![0], o.line![1]) }));
        if (beyond.some((b) => b.off < 0.8 && b.d > 0.5 && b.d < 14 && b.l > 0.8 * w && b.l < 1.25 * w)) continue;
        // (anything else behind it: a gate, a switch)
        const strip: Box = bar.dir === 'h' ? { x0: bar.box.x0 + 1, x1: bar.box.x1 - 1, y0: Math.min(tip.y + 0.4 * away.y, tip.y + 5 * away.y), y1: Math.max(tip.y + 0.4 * away.y, tip.y + 5 * away.y) } : { y0: bar.box.y0 + 1, y1: bar.box.y1 - 1, x0: Math.min(tip.x + 0.4 * away.x, tip.x + 5 * away.x), x1: Math.max(tip.x + 0.4 * away.x, tip.x + 5 * away.x) };
        if ([...every.near(strip)].some((o) => { if (o === bar || o === it || role[o.id] === 'wire' || o.s.stroke !== bar.s.stroke || o.box.x0 > strip.x1 || o.box.x1 < strip.x0 || o.box.y0 > strip.y1 || o.box.y1 < strip.y0 || (o.dir === bar.dir && others(o, bar))) return false; const c = midOf(o.box), off = Math.abs((c.x - tip.x) * away.y) + Math.abs((c.y - tip.y) * away.x); return !(o.dir === bar.dir && off < 0.8 && far(o.line![0], o.line![1]) < w); })) continue;
        const u = ++signs; foot.set(u, out); stem.set(it.id, u); stem.set(bar.id, u); for (const b of beyond) if (b.off < 0.8 && b.d > 0.5 && b.d < 9 && b.l < w && !role[b.o.id]) stem.set(b.o.id, u); break;
      }
    }
    for (const it of [...rest.filter((o) => o.dir && !stem.has(o.id) && far(o.line![0], o.line![1]) > 16 && far(o.line![0], o.line![1]) < 80), ...wires()]) for (const x of [0, 1] as const) { const bar = barAt(it, x); if (bar && !stem.has(bar.id) && !pinMark.has(bar.id)) alone(bar, it.line![x], it.line![1 - x]!); } }
  const isEnd = isEnd0;
  /** The end of a straight line on an end or a corner of the other. */
  const meets = (a: Item, b: Item) => !!a.dir && a.line!.some((e) => b.segs.some((g) => isEnd(e, g)));
  /** Where two such meet. */
  const meeting = (a: Item, b: Item): Vec2 | null => (a.dir && a.line!.find((e) => b.segs.some((g) => isEnd(e, g)))) || (b.dir && b.line!.find((e) => a.segs.some((g) => isEnd(e, g)))) || (a.dir && a.line!.find((e) => b.segs.some((g) => toSeg(e, g) <= TOUCH))) || (b.dir && b.line!.find((e) => a.segs.some((g) => toSeg(e, g) <= TOUCH))) || null;
  /** One beside the other, as wide, and wider than they are apart. */
  const plates = (a: Box, b: Box) => { const wa = a.x1 - a.x0, wb = b.x1 - b.x0, ha = a.y1 - a.y0, hb = b.y1 - b.y0, ma = midOf(a), mb = midOf(b);
    if (Math.abs(ma.x - mb.x) < 0.12 * Math.max(wa, wb) && Math.min(wa, wb) > 0.75 * Math.max(wa, wb) && wa > 6 && wa < 40 && ha < 5 && hb < 5) return true;
    if (Math.abs(wa - wb) < 0.6 && Math.abs(ha - hb) < 0.6 && wa > 1.5 && wa < 12 && ha > 1.5 && ha < 12 && (Math.abs(ma.x - mb.x) < 0.5 || Math.abs(ma.y - mb.y) < 0.5)) return true;
    return Math.abs(ma.y - mb.y) < 0.12 * Math.max(ha, hb) && Math.min(ha, hb) > 0.75 * Math.max(ha, hb) && ha > 6 && ha < 40 && wa < 5 && wb < 5; };
  /** On one middle line, and not very different in size: a crystal's body and its plates. */
  const inline = (a: Box, b: Box) => { const wa = a.x1 - a.x0, wb = b.x1 - b.x0, ha = a.y1 - a.y0, hb = b.y1 - b.y0, ma = midOf(a), mb = midOf(b), like = (u: number, v: number) => Math.min(u, v) > 0.5 * Math.max(u, v) && Math.max(u, v) > 5 && Math.max(u, v) < 30; return (Math.abs(ma.y - mb.y) < 0.4 && like(ha, hb) && Math.max(wa, wb) < 16) || (Math.abs(ma.x - mb.x) < 0.4 && like(wa, wb) && Math.max(ha, hb) < 16); };
  const convex = (p: Vec2[]) => { let sign = 0; for (let i = 0; i < p.length; i++) { const a = p[i]!, b = p[(i + 1) % p.length]!, c = p[(i + 2) % p.length]!, z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); if (Math.abs(z) < 0.05) { if (far(a, b) < 0.1 || (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0) return false; continue; } if (sign && Math.sign(z) !== sign) return false; sign = Math.sign(z); } return true; };
  if (pinMark.size) {
    const centre = new Map<string, { x: number; y: number; n: number }>(); for (const [id, m] of pinMark) { const c = midOf(items[id]!.box), o = centre.get(m.des) ?? { x: 0, y: 0, n: 0 }; o.x += c.x; o.y += c.y; o.n++; centre.set(m.des, o); }
    for (const [id, m] of pinMark) {
      const it = items[id]!, v = it.line!.map((e) => { let s = 0; for (const w of wirePlaces.at(e, 1)) if (role[w.id] === 'wire' && toSeg(e, w.line!) <= TOUCH) { s += 3; break; } for (const o of restPlaces.at(e, 1)) if (o !== it && o.segs.some((g) => toSeg(e, g) <= TOUCH)) s += pinMark.has(o.id) ? (pinMark.get(o.id)!.des === m.des ? 0 : 2) : stem.has(o.id) || leaf.has(o.id) ? 2 : -2; return s; });
      const c = centre.get(m.des)!, d = it.line!.map((e) => Math.hypot(e.x - c.x / c.n, e.y - c.y / c.n)); outer.set(id, v[0]! + (d[0]! > d[1]! + 0.5 ? 1 : 0) >= v[1]! + (d[1]! > d[0]! + 0.5 ? 1 : 0) ? 0 : 1);
    }
  }
  /** Joined, unless they are two parts' by the PDF's own word. */
  const tags = rest.map((it) => pinMark.get(it.id)?.des ?? '');
  const link = (i: number, j: number) => { const a = sets.find(i), b = sets.find(j); if (a === b || (tags[a] && tags[b] && tags[a] !== tags[b])) return; const t = tags[a] || tags[b]!; sets.join(a, b); tags[sets.find(a)] = t; };
  /** Whether something meets a marked pin where it joins its body. */
  const atBody = (p: Item, o: Item) => { const e = p.line![1 - outer.get(p.id)!]!, x = p.line![outer.get(p.id)!]!; const q = pinMark.get(o.id); if (q) return q.des === pinMark.get(p.id)!.des && far(e, o.line![1 - outer.get(o.id)!]!) <= TOUCH; const g = Math.min(...o.segs.map((s) => toSeg(e, s))); return g <= NEAR && g < Math.min(...o.segs.map((s) => toSeg(x, s))); };
  // Flags of ports, one under the other, touch without belonging together
  const flag = (it: Item) => (it.s.closed || (it.segs.length > 4 && far(it.segs[0]![0], it.segs.at(-1)![1]) < 0.3)) && it.segs.length >= 5 && it.segs.length <= 6 && !it.s.ctrl.some(Boolean) && convex(it.segs.map((g) => g[0]));
  // Boxes one on the other, each with lines of its own to both sides: a row of parts (resistor networks), not one
  const boxy = (it: Item) => it.s.closed && it.segs.length === 4 && it.segs.every(([p, q]) => Math.abs(p.x - q.x) < 0.2 || Math.abs(p.y - q.y) < 0.2) && Math.min(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) > 24, near2 = (p: number, q: number) => Math.abs(p - q) < 0.6;
  // (side by side, or a little one over the other)
  const next1 = (a0: number, a1: number, b0: number, b1: number) => { const over = Math.min(a1, b1) - Math.max(a0, b0); return over > -0.6 && over < 0.3 * Math.min(a1 - a0, b1 - b0); };
  const abut = (a: Item, b: Item) => boxy(a) && boxy(b) && ((near2(a.box.x0, b.box.x0) && near2(a.box.x1, b.box.x1) && next1(a.box.y0, a.box.y1, b.box.y0, b.box.y1)) || (near2(a.box.y0, b.box.y0) && near2(a.box.y1, b.box.y1) && next1(a.box.x0, a.box.x1, b.box.x0, b.box.x1)));
  const straight2 = placeItems(items.filter((it) => it.dir && role[it.id] !== 'frame' && role[it.id] !== 'note')), leadsTo = (a: Item) => { let n = 0; for (const o of straight2.near(a.box, 1)) if (o !== a && o.line!.some((e, k) => a.segs.some((g) => toSeg(e, g) < TOUCH) && !inBox(o.line![1 - k]!, a.box, 0.5))) n++; return n; };
  // What is drawn in each of them is its own, though it reaches over the line between two; what lies on the line belongs to another part
  { const boxes = rest.filter((it) => boxy(it)), stack = boxes.filter((a) => boxes.some((b) => b !== a && abut(a, b) && leadsTo(b) > 3) && leadsTo(a) > 3);
    if (stack.length && !pinMark.size) {
      const slant = rest.filter((it) => it.line && !it.dir && far(it.line[0], it.line[1]) < 20), sp = placeItems(slant), ch = new Sets(slant.length), no = new Map(slant.map((it, i) => [it.id, i])), deg = new Map<string, number>(), k = (e: Vec2) => `${Math.round(e.x * 4)},${Math.round(e.y * 4)}`;
      for (const it of slant) for (const e of it.line!) { let n = 0; for (const o of sp.at(e, 0.5)) if (o !== it && o.line!.some((f) => far(e, f) < 0.3)) { ch.join(no.get(it.id)!, no.get(o.id)!); n++; } deg.set(`${it.id}|${k(e)}`, n); }
      const chains = new Map<number, { l: Item[]; ends: Vec2[] }>(); slant.forEach((it, i) => { const r = ch.find(i), c = chains.get(r) ?? { l: [], ends: [] }; c.l.push(it); for (const e of it.line!) if (!deg.get(`${it.id}|${k(e)}`)) c.ends.push(e); chains.set(r, c); });
      const owner = (ends: Vec2[]): string => { let mine = ''; for (const b of stack) { const side = stack.some((o) => o !== b && near2(o.box.x0, b.box.x0) && abut(o, b)), lo = side ? b.box.y0 : b.box.x0, hi = side ? b.box.y1 : b.box.x1, at = (e: Vec2) => (side ? e.y : e.x), on = (e: Vec2) => (side ? e.x > b.box.x0 - 1 && e.x < b.box.x1 + 1 : e.y > b.box.y0 - 1 && e.y < b.box.y1 + 1); if (ends.every((e) => on(e) && at(e) > lo + 0.6 && at(e) < hi - 0.6)) { if (mine) return ''; mine = `\u0000${b.id}`; } } if (mine) return mine; return stack.some((b) => ends.every((e) => inBox(e, b.box, 1))) ? '\u0000on' : ''; };
      for (const b of stack) tags[at.get(b.id)!] = `\u0000${b.id}`;
      for (const c of chains.values()) if (c.ends.length === 2 || c.ends.length === 3) { const o = owner(c.ends); if (o) for (const it of c.l) tags[at.get(it.id)!] = o === '\u0000on' ? `${o}${c.l[0]!.id}` : o; }
      for (const it of rest) if (it.dir && !tags[at.get(it.id)!]) { const inner = it.line!.find((e) => stack.some((b) => b.segs.some((g) => toSeg(e, g) < TOUCH))); if (inner) { const o = owner([inner]); if (o && o !== '\u0000on') tags[at.get(it.id)!] = o; } }
      for (let round = 0; round < 2; round++) for (const it of rest) if (it.dir && !tags[at.get(it.id)!]) for (const e of it.line!) for (const o of restPlaces.at(e, 0.5)) { const t = tags[at.get(o.id)!]!; if (o !== it && t.startsWith('\u0000on') && o.segs.some((g) => isEnd(e, g))) tags[at.get(it.id)!] = t; }
    } }
  const soft: [number, number][] = [], dots2 = placeItems(items.filter((it) => role[it.id] === 'dot')), dotted = (e: Vec2) => [...dots2.at(e, 1)].some((d) => far(d.dot!.c, e) < 1);
  for (const a of rest) { const about = new Set<Item>(); for (const [p, q] of a.segs) for (const b of restPlaces.near(boxOf([p, q]), PLATES)) if (b.id > a.id) about.add(b); for (const b of about) {
    if ((flag(a) && flag(b)) || (abut(a, b) && leadsTo(a) > 3 && leadsTo(b) > 3)) continue; const i = at.get(a.id)!, j = at.get(b.id)!; if (sets.find(i) === sets.find(j)) continue;
    const g = itemGap(a, b); if (g > PLATES) continue; if (g > TOUCH && (leaf.has(a.id) || leaf.has(b.id) || stem.has(a.id) || stem.has(b.id))) continue; if (g > NEAR) { if (plates(a.box, b.box) || (a.run === b.run && inline(a.box, b.box))) soft.push([i, j]); continue; }
    if (pinMark.has(a.id) || pinMark.has(b.id)) { const p = pinMark.has(a.id) ? a : b, o = p === a ? b : a; if (atBody(p, o)) link(i, j); else if (g <= TOUCH) weak.push([i, j]); continue; }
    const together = a.run === b.run;
    if (g <= TOUCH) {
      // End to end, straight, and drawn apart: two parts' pins may meet so
      if (stem.has(a.id) && stem.get(a.id) === stem.get(b.id)) { link(i, j); continue; }
      // (one going on where the other ends, and a wire or a dot there: two parts' pins)
      if (a.dir && a.dir === b.dir) { const e = a.line!.find((x) => b.line!.some((y) => far(x, y) < TOUCH)); if (e && ([...wirePlaces.at(e, 1)].some((w) => role[w.id] === 'wire' && toSeg(e, w.line!) < TOUCH) || dotted(e) || a.style === b.style)) { weak.push([i, j]); continue; } }
      if (leaf.has(a.id) || leaf.has(b.id) || stem.has(a.id) || stem.has(b.id) || (!together && (meets(a, b) || meets(b, a)))) { weak.push([i, j]); continue; }
      link(i, j);
    } else if (together || !(a.dir && a.dir === b.dir)) soft.push([i, j]); else near.push([i, j]);
  } }
  // What only stands close by belongs together, unless each has wires at two ends of its own: two resistors, one under the other
  { const ends = new Map<number, Vec2[]>(), box = new Map<number, Box>(); rest.forEach((it, i) => { const r = sets.find(i), l = ends.get(r) ?? []; box.set(r, box.has(r) ? joinBox(box.get(r)!, it.box) : it.box); for (const g of it.segs) for (const w of wirePlaces.near(boxOf(g), 1)) if (role[w.id] === 'wire') for (const e of w.line!) if (toSeg(e, g) <= TOUCH && !l.some((o) => far(o, e) < 1)) l.push(e); ends.set(r, l); });
    const holds = (a: Box, b: Box) => a.x0 <= b.x0 + 0.5 && a.y0 <= b.y0 + 0.5 && a.x1 >= b.x1 - 0.5 && a.y1 >= b.y1 - 0.5;
    for (const [i, j] of soft) { const a = sets.find(i), b = sets.find(j); if (a === b) continue; const ea = ends.get(a) ?? [], eb = ends.get(b) ?? [], ba = box.get(a)!, bb = box.get(b)!; if (ea.length > 1 && eb.length > 1 && !holds(ba, bb) && !holds(bb, ba)) continue; link(i, j); const r = sets.find(i); if (sets.find(j) !== r) continue; ends.set(r, [...ea, ...eb]); box.set(r, joinBox(ba, bb)); } }
  // Two plates, each with a lead at its middle that goes away from the other: a capacitor, however far apart they stand
  { const thin = rest.filter((it) => { const w = it.box.x1 - it.box.x0, h = it.box.y1 - it.box.y0; return Math.max(w, h) > (ring(it) ? 2 : 4) && Math.max(w, h) < 40 && (Math.min(w, h) < 0.3 * Math.max(w, h) || ring(it)); }), all = placeItems([...rest, ...items.filter((it) => role[it.id] === 'wire')]);
    const led = (p: Item, way: Vec2) => { const m = midOf(p.box); return [...all.near(p.box, 1)].some((o) => o !== p && o.dir && o.line!.some((e, x) => { const f = o.line![1 - x]!, d = { x: f.x - e.x, y: f.y - e.y }, l = Math.hypot(d.x, d.y); return l > 2 && far(e, m) < (ring(p) ? (p.box.x1 - p.box.x0) / 2 + 0.6 : 2.2) && (d.x * way.x + d.y * way.y) / l > 0.95; })); };
    for (const a of thin) for (const b of all.near(a.box, 29)) { if (b.id <= a.id || !at.has(b.id) || !thin.includes(b)) continue; const wa = a.box.x1 - a.box.x0, ha = a.box.y1 - a.box.y0, wb = b.box.x1 - b.box.x0, hb = b.box.y1 - b.box.y0, rings = ring(a) && ring(b), up = rings ? Math.abs(a.box.x0 - b.box.x0) < Math.abs(a.box.y0 - b.box.y0) : wa > ha; if (ring(a) !== ring(b) || (!rings && up !== wb > hb)) continue; const la = up ? wa : ha, lb = up ? wb : hb, ma = midOf(a.box), mb = midOf(b.box), off = up ? Math.abs(ma.x - mb.x) : Math.abs(ma.y - mb.y), gap = up ? mb.y - ma.y : mb.x - ma.x;
      if (off > 0.12 * la || Math.min(la, lb) < 0.75 * Math.max(la, lb) || Math.abs(gap) > 28) continue; const cm = { x: (ma.x + mb.x) / 2, y: (ma.y + mb.y) / 2 }, mid = rest.find((o) => o !== a && o !== b && o.s.closed && far(midOf(o.box), cm) < 0.8 && Math.max(o.box.x1 - o.box.x0, o.box.y1 - o.box.y0) < 1.6 * la + 4); if (!rings && !mid && Math.abs(gap) > Math.min(14, 0.9 * la + 3)) continue; const n = Math.sign(gap), way = up ? { x: 0, y: -n } : { x: -n, y: 0 }; if (!led(a, way) || !led(b, { x: -way.x, y: -way.y })) continue; link(at.get(a.id)!, at.get(b.id)!); if (mid) link(at.get(a.id)!, at.get(mid.id)!); } }
  { const one = new Map<number, number>(); for (const [id, u] of stem) { const i = at.get(id); if (i === undefined) continue; const j = one.get(u); if (j === undefined) one.set(u, i); else link(i, j); } }
  // Two parallel lines close together, drawn apart: plates, when both are as long and lie side by side
  for (const [i, j] of near) { const a = rest[i]!, b = rest[j]!, la = far(a.line![0], a.line![1]), lb = far(b.line![0], b.line![1]), ma = midOf(a.box), mb = midOf(b.box); if (Math.abs(la - lb) < 0.2 * Math.max(la, lb) && (a.dir === 'h' ? Math.abs(ma.x - mb.x) : Math.abs(ma.y - mb.y)) < 0.2 * la) link(i, j); }
  interface Cluster { /** The part it is by the PDF's own word. */ tag: string; id: number; items: Item[]; box: Box; texts: Text[]; des: Text | null; first: number; last: number }
  let clusters: Cluster[] = []; {
    const by = new Map<number, Item[]>(); rest.forEach((it, i) => { const r = sets.find(i), l = by.get(r); if (l) l.push(it); else by.set(r, [it]); });
    clusters = [...by.values()].map((l, id) => ({ tag: l.map((i) => pinMark.get(i.id)?.des ?? '').find(Boolean) ?? '', id, items: l, box: l.map((i) => i.box).reduce(joinBox), texts: [], des: null, first: Math.min(...l.map((i) => i.s.seq)), last: Math.max(...l.map((i) => i.s.seq)) }));
  }

  const wireAt = (p: Vec2, m = TOUCH) => [...wirePlaces.at(p, m + 1)].filter((w) => isWire(w) && toSeg(p, w.line!) <= m);
  const ofItem = new Map<number, Cluster>(); for (const cl of clusters) for (const it of cl.items) ofItem.set(it.id, cl);
  const merge = (into: Cluster, from: Cluster) => { if (into.tag && from.tag && into.tag !== from.tag) return; into.tag ||= from.tag; into.items.push(...from.items); into.box = joinBox(into.box, from.box); into.first = Math.min(into.first, from.first); into.last = Math.max(into.last, from.last); for (const it of from.items) ofItem.set(it.id, into); from.items = []; };
  // Pieces of one part by its marks: all of them, or those at one of its designators where it stands on the page more than once
  if (marks) {
    const by = new Map<string, Cluster[]>(); for (const cl of clusters) if (cl.tag) by.set(cl.tag, [...(by.get(cl.tag) ?? []), cl]);
    for (const [des, l] of by) { if (l.length < 2) continue; const at0 = marks.parts.filter((p) => ofPart(des, p.des)); const who = (cl: Cluster) => (at0.length < 2 ? 0 : at0.map((p, k) => ({ k, d: boxGap(p.box, cl.box) })).sort((a, b) => a.d - b.d)[0]!.k); const heads = new Map<number, Cluster>(); for (const cl of l.sort((a, b) => b.items.length - a.items.length)) { const k = who(cl), h = heads.get(k); if (!h) heads.set(k, cl); else if (at0.length < 2 || boxGap(h.box, cl.box) < 25) merge(h, cl); } }
    clusters = clusters.filter((x) => x.items.length);
  }
  /** Wire ends (and other parts' line ends) that a cluster touches. */
  const busPlaces = placeItems(items.filter((it) => role[it.id] === 'bus'));
  const contacts = (cl: Cluster): Vec2[] => { const out: Vec2[] = []; if (cl.items.length < 10 && (cl.items.length < 4 || cl.items.some((it) => !it.dir))) for (const it of cl.items) for (const [a, b] of it.segs) for (const w of busPlaces.near(boxOf([a, b]), 1)) for (const e of w.line!) if (toSeg(e, [a, b]) <= TOUCH && !out.some((o) => far(o, e) < 1)) out.push(e); for (const it of cl.items) for (const [a, b] of it.segs) for (const w of wirePlaces.near(boxOf([a, b]), 1)) for (const e of w.line!) if (toSeg(e, [a, b]) <= TOUCH && !out.some((o) => far(o, e) < 1)) out.push(e); return out; };
  /* ── boxes that stand for other sheets: wires end on their edges, the names stand inside ── */
  const sheetsOut: SheetRead[] = [];
  for (const cl of clusters) {
    const rect = cl.items.find((it) => it.s.closed && it.segs.length === 4 && it.segs.every(([a, b]) => Math.abs(a.x - b.x) < 0.2 || Math.abs(a.y - b.y) < 0.2) && it.box.x1 - it.box.x0 > 25 && it.box.y1 - it.box.y0 > 12); if (!rect) continue; const b = rect.box;
    if (cl.items.some((it) => it !== rect && it.dir && far(it.line![0], it.line![1]) > 4 && !(it.box.x0 > b.x0 - 1 && it.box.x1 < b.x1 + 1 && it.box.y0 > b.y0 - 1 && it.box.y1 < b.y1 + 1))) continue;
    const entries: SheetRead['entries'] = [];
    for (const w of wirePlaces.near(b, 1)) if (isWire(w)) for (const e of w.line!) { const side = Math.abs(e.x - b.x0) < TOUCH ? 0 : Math.abs(e.x - b.x1) < TOUCH ? 1 : Math.abs(e.y - b.y1) < TOUCH ? 2 : Math.abs(e.y - b.y0) < TOUCH ? 3 : -1; if (side < 0 || !inBox(e, b, 1)) continue;
      const t = texts.filter((x) => !x.used && inBox(x.mid, b) && (side < 2 ? Math.abs(x.mid.y - e.y) < 3.5 : Math.abs(x.mid.x - e.x) < 3.5)).map((x) => ({ x, d: side === 0 ? x.box.x0 - e.x : side === 1 ? e.x - x.box.x1 : side === 2 ? e.y - x.box.y1 : x.box.y0 - e.y })).filter((x) => x.d > -1 && x.d < 18).sort((p, q) => p.d - q.d)[0]; if (t && !entries.some((o) => far(o.at, e) < 1)) entries.push({ at: e, side, name: t.x.t.text, text: t.x.t }); }
    if (!entries.length || entries.length < contacts(cl).length * 0.5) continue; const near = texts.filter((t) => !t.used && !entries.some((e) => e.text === t.t) && boxGap(t.box, b) < 6 && t.box.x0 < b.x1 && t.box.x1 > b.x0 - 8).sort((x, y) => boxGap(x.box, b) - boxGap(y.box, b));
    const file = near.find((t) => /\.(kicad_sch|SchDoc|sch|dsn)\b/i.test(t.t.text)), title0 = near.find((t) => t !== file && t.q === 0); if (!file && cl.items.length < 2) continue;
    // (a part whose pins are bare wires: it has a designator, and numbers by its edge)
    if (!file && (near.some((t) => DES_USUAL.test(t.t.text)) || entries.filter((e) => texts.some((t) => !t.used && NUMBER.test(t.t.text) && t.t !== e.text && !inBox(t.mid, b) && Math.max(Math.abs(t.mid.x - e.at.x), Math.abs(t.mid.y - e.at.y)) < 16 && Math.min(Math.abs(t.mid.x - e.at.x), Math.abs(t.mid.y - e.at.y)) < 7)).length > 0.5 * entries.length)) continue;
    for (const e of entries) texts.find((t) => t.t === e.text)!.used = 'entry'; if (file) file.used = 'entry'; if (title0) title0.used = 'entry';
    sheetsOut.push({ box: b, name: title0?.t.text ?? '', file: file?.t.text ?? '', nameText: title0?.t ?? null, fileText: file?.t ?? null, entries, shape: rect.s, others: cl.items.filter((i) => i !== rect).map((i) => i.s) }); for (const it of cl.items) role[it.id] = 'sheet'; cl.items = [];
  }
  clusters = clusters.filter((x) => x.items.length);

  /** Lines of a cluster that leave its body, with the end that is out. */
  interface PinLine { it: Item; out: Vec2; inn: Vec2; dir: number; num: Text | null; sure: boolean; mark?: PinMark }
  const allLines = placeItems(items.filter((it) => it.dir && role[it.id] !== 'frame' && role[it.id] !== 'piece'));
  const feet = [...foot.values()];
  const pinLines = (cl: Cluster): PinLine[] => {
    if (cl.tag) return cl.items.filter((it) => pinMark.has(it.id)).map((it) => { const f = outer.get(it.id)!, out = it.line![f]!, inn = it.line![1 - f]!; return { it, out, inn, dir: it.dir === 'h' ? (out.x > inn.x ? 0 : 2) : out.y > inn.y ? 1 : 3, num: null, sure: true, mark: pinMark.get(it.id)! }; });
    const list: PinLine[] = [], mine = placeItems(cl.items);
    for (const it of cl.items) {
      if (!it.dir) continue; const l = far(it.line![0], it.line![1]); if (l < 1.5 || l > 60) continue;
      const touch = it.line!.map((e) => [...mine.at(e, NEAR + 1)].filter((o) => o !== it).reduce((m, o) => Math.min(m, ...o.segs.map((s) => toSeg(e, s))), Infinity)) as [number, number];
      const f = touch[0] > TOUCH && touch[1] <= NEAR ? 0 : touch[1] > TOUCH && touch[0] <= NEAR ? 1 : touch[0] > touch[1] + 1 && touch[1] <= TOUCH ? 0 : touch[1] > touch[0] + 1 && touch[0] <= TOUCH ? 1 : -1; if (f < 0) continue;
      const out = f === 0 ? it.line![0] : it.line![1], inn = f === 0 ? it.line![1] : it.line![0], dir = it.dir === 'h' ? (out.x > inn.x ? 0 : 2) : out.y > inn.y ? 1 : 3;
      if (cl.items.some((o) => o !== it && o.s.closed && o.segs.length >= 4 && inside(out, o) && o.segs.every((g) => toSeg(out, g) > 1))) continue;
      const met = wireAt(out).length > 0 || [...allLines.at(out, 1)].some((o) => ofItem.get(o.id) !== cl && role[o.id] !== 'wire' && (far(out, o.line![0]) <= TOUCH || far(out, o.line![1]) <= TOUCH)) || feet.some((f) => far(out, f) <= TOUCH);
      list.push({ it, out, inn, dir, num: null, sure: met });
    }
    return list;
  };
  /** How well a number goes with a pin: along its line (or just under it), or null. */
  const numberFit = (t: Text, p: PinLine): number | null => {
    if ((p.mark ? t.t.text !== p.mark.pin : !NUMBER.test(t.t.text)) || boxGap(t.box, p.it.box) > 7) return null; let g = along(t, p.it.line!, p.it.dir!, 6);
    // (a short pin's number reaches over its end)
    if (g === null && !p.mark && far(p.out, p.inn) < 16 && (p.it.dir === 'h' ? t.q % 2 === 0 : t.q % 2 === 1)) { const on = p.it.dir === 'h' ? t.mid.x : t.mid.y, lo = p.it.dir === 'h' ? p.it.box.x0 : p.it.box.y0, hi = p.it.dir === 'h' ? p.it.box.x1 : p.it.box.y1, up = p.it.dir === 'h' ? t.box.y0 - p.it.line![0].y : p.it.line![0].x - t.box.x1; if (on > lo - 4 && on < hi + (ink0.traced ? 3.5 : 2) && up > -0.8 && up < 5) g = Math.abs(up) + 0.5; }
    if (g === null) { const below = p.it.dir === 'h' ? p.it.line![0].y - t.box.y1 : t.box.x0 - p.it.line![0].x, mid = p.it.dir === 'h' ? t.mid.x >= p.it.box.x0 - 1 && t.mid.x <= p.it.box.x1 + 1 : t.mid.y >= p.it.box.y0 - 1 && t.mid.y <= p.it.box.y1 + 1; if (mid && below > -0.8 && below < 3.4) g = below + 3; else return null; }
    return Math.abs(g) + 0.05 * far(t.mid, midOf(p.it.box)) + (/^[A-Z]$/.test(t.t.text) ? 5 : 0);
  };
  /** How far a text stands from a pin's inner end, in line with it, or null. */
  const nameFit = (t: Text, p: PinLine, box: Box): number | null => {
    if (t.q < 0) return null; const side = p.dir % 2 === 0; if (side !== (t.q % 2 === 0) || !inBox(t.mid, box, 2)) return null;
    const off = side ? Math.abs(t.mid.y - p.inn.y) : Math.abs(t.mid.x - p.inn.x); if (off > 4) return null;
    const d = p.dir === 2 ? t.box.x0 - p.inn.x : p.dir === 0 ? p.inn.x - t.box.x1 : p.dir === 3 ? t.box.y0 - p.inn.y : p.inn.y - t.box.y1; return d < -2 || d + off > 22 ? null : d + off;
  };

  /* ── designators ── */
  /** A wire with those (and the leads) that go straight on from its ends: a name may be longer than the piece it stands on. */
  const runOf = (w: Item): [Vec2, Vec2] => { const h = w.dir === 'h', at = (e: Vec2) => [...wirePlaces.at(e, 1), ...leadPlaces.at(e, 1)].filter((o) => o !== w && o.dir === w.dir && o.line!.some((f) => far(e, f) < 0.7)), v = [w, ...w.line!.flatMap(at)].flatMap((o) => o.line!).map((e) => (h ? e.x : e.y)), lo = Math.min(...v), hi = Math.max(...v); return h ? [{ x: lo, y: w.line![0].y }, { x: hi, y: w.line![0].y }] : [{ x: w.line![0].x, y: lo }, { x: w.line![0].x, y: hi }]; };
  const leadPlaces = placeItems(items.filter((it) => leads.has(it.id)));
  const lie = (t: Text) => { let b: number | null = null; for (const w of wirePlaces.near(t.box, 8)) { const g = along(t, w.line!, w.dir!); if (g !== null && (b === null || g < b)) b = g; } if (b === null && mono) for (const w of wirePlaces.near(t.box, 8)) { const g = along(t, runOf(w), w.dir!); if (g !== null && g < 4 && (b === null || g < b)) b = g; } return b; };
  const isDes = (s: string) => (known.designators ? known.designators.has(s) || known.designators.has(s.replace(/[A-Z]$/, '')) : DES.test(s));
  // The look of pin numbers: bare numbers lying along short lines of symbols
  const shortLines = placeItems(rest.filter((it) => it.dir && far(it.line![0], it.line![1]) < 60)), look = (t: Text) => `${t.t.color}|${Math.round(t.t.size * 4)}`;
  const onLine = (t: Text) => [...shortLines.near(t.box, 7)].some((it) => along(t, it.line!, it.dir!, 6) !== null), numLooks = new Map<string, number>(); for (const t of free()) if (/^\d{1,3}$/.test(t.t.text) && onLine(t)) numLooks.set(look(t), (numLooks.get(look(t)) ?? 0) + 1);
  // (where designators have that look too, it says nothing)
  { const plain = free().filter((t) => DES_USUAL.test(t.t.text) && !onLine(t)); for (const k of [...numLooks.keys()]) { const n = plain.filter((t) => look(t) === k).length; if (n > 2 && n > 0.4 * plain.length) numLooks.delete(k); } }
  // A row of the same small pieces, each with a number at its line: a connector drawn without an outline
  { const small = clusters.filter((c) => c.items.length > 0 && c.items.length <= 4 && c.items.some((i) => i.dir && far(i.line![0], i.line![1]) > 3)).map((c) => { const lines = pinLines(c); const p = lines.length === 1 ? lines[0]! : null, n = p && texts.filter((t) => !t.used && /^\d{1,3}$/.test(t.t.text)).map((t) => ({ t, v: numberFit(t, p) })).filter((x) => x.v !== null).sort((a, b) => a.v! - b.v!)[0]; return p && n ? { c, p, n: +n.t.t.text, key: `${p.dir}|${c.items.length}|${Math.round(c.box.x1 - c.box.x0)}|${Math.round(c.box.y1 - c.box.y0)}|${p.it.style}` } : null; }).filter((x) => x !== null);
    const by = new Map<string, typeof small>(); for (const x of small) by.set(x.key, [...(by.get(x.key) ?? []), x]);
    for (const l of by.values()) for (const a of l) for (const b of l) { if (a === b || a.c === b.c || !a.c.items.length || !b.c.items.length || Math.abs(a.n - b.n) !== 1) continue; const h = a.p.dir % 2 === 0, d = h ? Math.abs(a.p.out.y - b.p.out.y) : Math.abs(a.p.out.x - b.p.out.x), o = h ? Math.abs(a.p.out.x - b.p.out.x) : Math.abs(a.p.out.y - b.p.out.y); if (d > 21 || o > 0.5) continue; const into = ofItem.get(a.p.it.id)!, from = ofItem.get(b.p.it.id)!; if (into !== from) merge(into, from); }
  }
  // What is a pin's number or its name can't be a designator: big bodies' texts are told by their place first
  const pinText = new Set<Text>();
  for (const cl of clusters) {
    const pins = pinLines(cl); if (!pins.length) continue; const about = free().filter((t) => boxGap(t.box, cl.box) < 8), body = cl.items.filter((it) => !pins.some((p) => p.it === it)); if (!body.length) continue; const box = body.map((i) => i.box).reduce(joinBox);
    const numbered = pins.filter((p) => about.some((t) => /^\d{1,3}$/.test(t.t.text) && numberFit(t, p) !== null)).length;
    if (pins.length < 3) continue;
    // (A5, A6, B5: pins numbered with letters, when several of one body are)
    const lettered = new Map<string, Set<Text>>(); for (const p of pins) for (const t of about) { const m = /^([A-Z]{1,2})\d{1,2}$/.exec(t.t.text); if (m && numberFit(t, p) !== null) lettered.set(m[1]!, (lettered.get(m[1]!) ?? new Set()).add(t)); }
    for (const [a, l] of lettered) if (l.size > (/^[RCLDQ]$/.test(a) ? 5 : 2)) for (const t of l) pinText.add(t);
    for (const p of pins) for (const t of about) { if (pinText.has(t)) continue; if (numberFit(t, p) !== null && (!DES_USUAL.test(t.t.text) || numLooks.has(look(t)) || numbered < 2)) pinText.add(t); else if (nameFit(t, p, box) !== null && (box.x1 - box.x0 > 24 || !DES_USUAL.test(t.t.text))) pinText.add(t); }
  }
  // (R0402 and C0603 are sizes)
  const SIZE = /^[A-Z]{1,2}(?:0201|0402|0603|0805|1206|1210|1812|2010|2512)$/;
  let names = free().filter((t) => isDes(t.t.text) && !pinText.has(t) && !SIZE.test(t.t.text)); const seenOnce = new Set<string>(), twice = new Set<string>(); for (const t of names) if (lie(t) === null) { if (seenOnce.has(t.t.text)) twice.add(t.t.text); seenOnce.add(t.t.text); } for (const x of twice) seenOnce.delete(x);
  // PA1 to PB15 here and there, most of them more than once: names of nets, whatever they look like
  if (!marks) { const fam = new Map<string, Map<string, number>>(), of = (t: string) => /^[A-Za-z_]+/.exec(t)?.[0] ?? ''; for (const t of names) { const f = fam.get(of(t.t.text)) ?? new Map<string, number>(); f.set(t.t.text, (f.get(t.t.text) ?? 0) + 1); fam.set(of(t.t.text), f); }
    const nets = new Set([...fam].filter(([b, f]) => b.length > 1 && f.size > 2 && [...f.values()].filter((n) => n > 1).length > 0.3 * f.size && !/^(?:LED|SW|FB|TP|IC|JP|CN|USB|RN)$/.test(b)).map(([b]) => b)); if (nets.size) names = names.filter((t) => !nets.has(of(t.t.text))); }
  if (!known.designators) {
    // One is there once; the same text at several parts is their value, or a net
    const seen = new Map<string, number>(); for (const t of names) if (lie(t) === null) seen.set(t.t.text, (seen.get(t.t.text) ?? 0) + 1);
    const colours = new Map<number, number>(); for (const t of names) if (DES_USUAL.test(t.t.text) && lie(t) === null && seen.get(t.t.text) === 1 && !(numLooks.has(look(t)) && onLine(t))) colours.set(t.t.color, (colours.get(t.t.color) ?? 0) + 1);
    const most = Math.max(0, ...colours.values()); names = names.filter((t) => (seen.get(t.t.text) ?? 0) < 3 && ((seen.get(t.t.text) ?? 0) < 2 || DES_USUAL.test(t.t.text)) && (colours.get(t.t.color) ?? 0) >= 0.15 * most && !(numLooks.has(look(t)) && onLine(t) && NUMBER.test(t.t.text)) && (lie(t) === null || (DES_USUAL.test(t.t.text) && colours.get(t.t.color) === most && numLooks.size > 0)));
  }
  // A beginning that several share, each with a number of its own, is as good as a usual one
  const begins = new Map<string, Set<string>>(); for (const t of names) { const b = /^[A-Za-z_]+/.exec(t.t.text)![0]; begins.set(b, (begins.get(b) ?? new Set()).add(t.t.text)); }
  const digits = (t: Text) => /(\d+)/.exec(t.t.text)![1]!.length, counts = new Map<number, number>(); for (const t of names) if (DES_USUAL.test(t.t.text)) counts.set(digits(t), (counts.get(digits(t)) ?? 0) + 1); const most3 = [...counts].sort((a, b) => b[1] - a[1])[0];
  /** Parts are mostly numbered in one way on a page (101, 102): another count of digits is less likely a number of theirs. */
  const oddly = (t: Text) => (!!most3 && most3[0] > 2 && most3[1] > 0.7 * names.length && digits(t) !== most3[0] ? 20 : digits(t) > 3 && (most3?.[0] ?? 1) < 4 ? 40 : 0);
  const usual = (t: Text) => !!known.designators || DES_USUAL.test(t.t.text) || (begins.get(/^[A-Za-z_]+/.exec(t.t.text)![0])?.size ?? 0) >= 4;
  const nameSet = new Set(names), pairs: { t: Text; c: Cluster; v: number }[] = [];
  // Whether a name is drawn with its symbol: not where a program writes all names after all symbols
  const orderOf = (t: Text, cl: Cluster) => (t.r.seq >= cl.last ? t.r.seq - cl.last : t.r.seq >= cl.first ? 0 : cl.first - t.r.seq), solid = clusters.filter((c) => c.items.length > 1 || (c.items.length === 1 && !c.items[0]!.line)); let beside = 0, inOrder = 0;
  for (const t of names) { if (!usual(t)) continue; let best: Cluster | null = null, bg = 12; for (const c of solid) { const g = boxGap(t.box, c.box); if (g < bg) { bg = g; best = c; } } if (best) { beside++; if (orderOf(t, best) < 60) inOrder++; } }
  const orderly = beside < 4 || inOrder > 0.5 * beside;
  // (L70 beside a part with eighteen wires is its value, not its name)
  const wiresOf = new Map<Cluster, number>(), wires0 = (c: Cluster) => { let n = wiresOf.get(c); if (n === undefined) { n = contacts(c).length; for (const [i, j] of weak) { const a = ofItem.get(rest[i]!.id), b = ofItem.get(rest[j]!.id); if (a !== b && (a === c || b === c)) n++; } wiresOf.set(c, n); } return n; };
  for (const t of names) for (const cl of clusters) {
    if (!cl.items.length) continue;
    const g = boxGap(t.box, cl.box); if (g > 45) continue; const big = cl.items.length === 1 && cl.items[0]!.line; if (big) continue;
    // Near, and drawn right after (or before) the symbol
    const order = orderOf(t, cl); let v = g + (orderly ? Math.min(20, order * 0.12) : 0); const size = Math.max(cl.box.x1 - cl.box.x0, cl.box.y1 - cl.box.y0); if (size < 4) v += 14; if (ink0.traced && !wires0(cl)) v += 12; if (size > 34 && /^(?:R|C|L|D|F|FB|TP)\d/.test(t.t.text) && wires0(cl) > 4) v += 40; pairs.push({ t, c: cl, v: v + (seenOnce.has(t.t.text) ? 0 : 15) + (known.designators ? 0 : oddly(t)) + (usual(t) ? 0 : 25 + (cl.items.length < 4 || g > 14 ? 60 : 0)) });
  }
  /* (a small thing on the end of a wire or a pin, with a name by it, is a supply's mark, not a part) */
  const supply = new Map<Cluster, { hot: Vec2; name: Text | null }>();
  /** The designator that a text is by the PDF's own word. */
  const desOf = (t: Text) => marks?.parts.find((p) => (t.t.text === p.des || (t.t.text.startsWith(p.des) && t.t.text.length <= p.des.length + 2 && !/\d/.test(t.t.text[p.des.length]!))) && boxGap(t.box, p.box) < 4)?.des;
  const SUPPLY = /^[+-]?(?:[AD]?V(?:CC|DD|SS|EE|PP|BUS|BAT|IN|OUT|REF|IO)?|P|N|[A-Z]?GND)[_A-Z]*\d/i;
  /** A text that can only be a part's own: a usual designator, or one with a long number, there once. */
  const partly = (t: Text) => (marks ? !!desOf(t) : nameSet.has(t)) && !SUPPLY.test(t.t.text) && (DES_USUAL.test(t.t.text) || /\d{3}$/.test(t.t.text));
  const written = new Map<string, number>(); for (const t of texts) written.set(t.t.text, (written.get(t.t.text) ?? 0) + 1);
  /** The outline of a port or an off-page mark: a flag, or a diamond. */
  const chevron = (it: Item) => !it.s.closed && it.segs.length === 2 && it.segs.every(([p, q]) => Math.abs(p.x - q.x) > 0.8 && Math.abs(p.y - q.y) > 0.8);
  const isPennant = (cl: Cluster) => cl.items.some((it) => flags.has(stem.get(it.id) ?? -1)) || (cl.items.length >= 2 && cl.items.length <= 9 && cl.items.filter(chevron).length >= 2 && cl.items.every((it) => chevron(it) || it.dir || (it.line && !it.dir))) || (cl.items.length === 1 && chevron(cl.items[0]!) && Math.max(cl.box.x1 - cl.box.x0, cl.box.y1 - cl.box.y0) < 16) || cl.items.length <= 2 && cl.items.some((it) => flag(it) || (it.s.closed && it.segs.length === 4 && it.segs.every(([p, q]) => Math.abs(p.x - q.x) > 1 && Math.abs(p.y - q.y) > 1)));
  const markOf = (cl: Cluster): { hot: Vec2; name: Text | null; v?: number } | null => {
    const w = cl.box.x1 - cl.box.x0, h = cl.box.y1 - cl.box.y0; if (Math.max(w, h) > 32 || cl.items.length > 24 || (cl.items.length === 1 && cl.items[0]!.line)) return null;
    const ends: Vec2[] = contacts(cl); for (const [i, j] of weak) { const a = rest[i]!, b = rest[j]!, mine = ofItem.get(a.id) === cl ? a : ofItem.get(b.id) === cl ? b : null; if (!mine) continue; if (ofItem.get(a.id) === ofItem.get(b.id) || (stem.has(a.id) && stem.has(b.id))) continue; const e = meeting(a, b); if (e && !ends.some((x) => far(x, e) < 1)) ends.push(e); }
    // (a sign without a line of its own stands on the end of the lead it is drawn on)
    { const f = foot.get(stem.get(cl.items[0]!.id) ?? -1); if (f && !ends.length && cl.items.every((it) => it.dir === cl.items[0]!.dir)) ends.push(f); }
    // Several wires' ends lie along its stem: it stands on its foot
    const at0 = foot.get(stem.get(cl.items[0]!.id) ?? -1); if (ends.length > 1 && at0 && (ends.every((e) => far(e, at0) < 6) || ends.some((e) => far(e, at0) < 1.5))) ends.splice(0, ends.length, at0);
    // An open arrow that the wire ends in
    if (!ends.length && isPennant(cl)) { const m = midOf(cl.box); for (const w of [...wirePlaces.near(cl.box, 2), ...busPlaces.near(cl.box, 2)]) if (isWire(w) || role[w.id] === 'bus') for (const e of w.line!) if ((Math.abs(e.y - m.y) < 0.8 || (w.dir === 'v' && Math.abs(e.x - m.x) < 0.8)) && e.x > cl.box.x0 - 1.5 && e.x < cl.box.x1 + 1.5 && e.y > cl.box.y0 - 1.5 && e.y < cl.box.y1 + 1.5 && !ends.some((x) => far(x, e) < 1)) ends.push(e); }
    // On a wire's middle, with a corner or an end
    if (!ends.length) for (const it of cl.items) for (const g of it.segs) for (const e of g) if (wireAt(e).length && !ends.some((x) => far(x, e) < 1)) ends.push(e);
    if (ends.length !== 1) return null; const hot = ends[0]!, mid = midOf(cl.box), way = aim.get(stem.get(cl.items[0]!.id) ?? -1), dx = way && far(hot, mid) < 1 ? way.x : mid.x - hot.x, dy = way && far(hot, mid) < 1 ? way.y : mid.y - hot.y, up = Math.abs(dy) >= Math.abs(dx);
    // Bars that get shorter: earth
    const bars = cl.items.filter((it) => it.dir === (up ? 'h' : 'v')).map((it) => far(it.line![0], it.line![1])), earth = bars.length >= 3 && new Set(bars.map((x) => Math.round(x))).size >= 3;
    // (chevrons are an off-page mark whatever stands by them: its name may stand further off, in line with it)
    const pennant = isPennant(cl), reach = cl.items.length >= 4 && cl.items.every((it) => flags.has(stem.get(it.id) ?? -1)) ? 45 : 26;
    const cand = texts.filter((t) => !t.used && t.q >= 0 && t.t.text.length < 32 && !/^(?:[+\-A-UW-Z\d]|DN[IP]|NC)$/.test(t.t.text) && !(earth && !MEANT.test(t.t.text) && !GROUND.test(t.t.text)) && !(earth && (!up || dy < 0) && RAISED.test(t.t.text)) && !(!up && !pennant && (dx > 0 ? t.box.x1 < hot.x - 1 : t.box.x0 > hot.x + 1)) && !(marks && known.nets?.has(spelt(t.t.text)) && !pennant && (lie(t) ?? 9) < 5 && !cl.items.every((it) => stem.has(it.id))) && !/^(?!0$)\d{1,3}$/.test(t.t.text) && (boxGap(t.box, cl.box) < 9 || ((up ? boxGap(t.box, cl.box) < 12 && Math.abs(t.mid.x - hot.x) < 4 : boxGap(t.box, cl.box) < 20 && Math.abs(t.mid.y - hot.y) < 4 && Math.sign(t.mid.x - hot.x) === Math.sign(dx)) && MEANT.test(t.t.text) && !PASSIVE.test(t.t.text) && cl.items.every((it) => stem.has(it.id))) || (pennant && !up && boxGap(t.box, cl.box) < reach && Math.abs(t.mid.y - hot.y) < 3 && Math.sign(t.mid.x - hot.x) === Math.sign(dx)) || (pennant && up && boxGap(t.box, cl.box) < reach && t.q % 2 === 1 && Math.abs(t.mid.x - hot.x) < 3 && Math.sign(t.mid.y - hot.y) === Math.sign(dy)))).map((t) => ({ t, v: (reach > 26 ? 0.2 : pennant ? 0.3 : 1) * boxGap(t.box, cl.box) + (/^\[[\d,\s]+\]$/.test(t.t.text) ? 30 : 0) + 0.2 * (up ? Math.abs(t.mid.x - hot.x) : Math.abs(t.mid.y - hot.y)) + (!up && Math.abs(t.mid.y - hot.y) > 5 ? 5 : 0) + (up ? (Math.sign(t.mid.y - hot.y) === Math.sign(dy) ? 0 : 7) : Math.sign(t.mid.x - hot.x) === Math.sign(dx) ? 0 : 7) + Math.min(5, 0.04 * Math.abs(t.r.seq - cl.last)) + (nameSet.has(t) && DES_USUAL.test(t.t.text) ? 6 : 0) + (pennant || MEANT.test(t.t.text) || (written.get(t.t.text) ?? 0) > 1 ? 0 : 5) + (PASSIVE.test(t.t.text) ? 20 : 0) + (!pennant && (lie(t) ?? 9) < 4 && !MEANT.test(t.t.text) ? 12 : 0) })).sort((a, b) => a.v - b.v)[0];
    // A designator that stands nearer to this than to any other symbol: a part with one pin (a test point)
    const own = texts.find((t) => !t.used && partly(t) && boxGap(t.box, cl.box) < 9 && !clusters.some((o) => o !== cl && o.items.length && !(o.items.length === 1 && o.items[0]!.line) && boxGap(t.box, o.box) < boxGap(t.box, cl.box) + 2)); if (own && !(cand && cand.v < 14 && MEANT.test(cand.t.t.text) && cl.items.every((it) => it.dir && stem.has(it.id)))) return null;
    if (cand && cand.v < (MEANT.test(cand.t.t.text) && !PASSIVE.test(cand.t.t.text) && cl.items.every((it) => stem.has(it.id)) ? 24 : 13)) return partly(cand.t) ? null : { hot, name: cand.t, v: cand.v }; const tri = !pennant && Math.max(w, h) <= 18 && cl.items.length <= 4 && cl.items.some((it) => leaf.has(it.id) || (it.segs.length >= 2 && it.segs.length <= 6 && it.segs.some(([p, q]) => Math.abs(p.x - q.x) > 1 && Math.abs(p.y - q.y) > 1))); const slants = cl.items.filter((it) => it.line && !it.dir), rake = slants.length > 1 && slants.length < 6 && cl.items.length <= slants.length + 3 && cl.items.some((b) => b.dir === (up ? 'h' : 'v') && slants.every((x) => x.line!.some((e) => toSeg(e, b.line!) < 0.6))) && slants.every((x) => Math.abs(far(x.line![0], x.line![1]) - far(slants[0]!.line![0], slants[0]!.line![1])) < 0.6);
    // (a bar with a rake of slanting lines is a frame's or a chassis's)
    return earth || rake || tri || (!pennant && cl.items.every((it) => stem.has(it.id))) ? { hot, name: null } : null;
  };
  // An i in a circle: a remark for the board's rules, no net
  for (const cl of clusters) { if (cl.tag || !cl.items.length || cl.items.length > 4 || Math.max(cl.box.x1 - cl.box.x0, cl.box.y1 - cl.box.y0) > 30) continue; const c = cl.items.find((it) => it.s.closed && it.s.ctrl.some(Boolean)), t = c && texts.find((x) => !x.used && x.t.text === 'i' && inside(x.mid, c)); if (!t) continue; t.used = 'note'; for (const it of cl.items) role[it.id] = 'note'; cl.items = []; }
  // One rectangle that nothing leads to, with a part in it that is wired: a frame round that part
  for (const cl of clusters) { if (cl.tag || cl.items.length !== 1 || contacts(cl).length) continue; const it = cl.items[0]!, b = cl.box; if (!it.s.closed || it.segs.length !== 4 || b.x1 - b.x0 < 14 || b.y1 - b.y0 < 14) continue; if (clusters.some((o) => o !== cl && o.items.length && o.box.x0 > b.x0 && o.box.x1 < b.x1 && o.box.y0 > b.y0 && o.box.y1 < b.y1 && contacts(o).length > 0) || names.some((t) => usual(t) && inBox(t.mid, b)) && [...wirePlaces.near(b)].some((w) => isWire(w) && w.line!.some((e) => inBox(e, b)))) { role[it.id] = 'note'; cl.items = []; } }
  // An outline that others stand in: a section's border, whatever it is drawn of
  for (const cl of clusters) {
    const b = cl.box, w = b.x1 - b.x0, h = b.y1 - b.y0; if (w * h < 3000 || cl.tag || !cl.items.length) continue; if (cl.items.length > 3 && !cl.items.every((it) => it.box.x1 - b.x0 < 1 || b.x1 - it.box.x0 < 1 || it.box.y1 - b.y0 < 1 || b.y1 - it.box.y0 < 1 || (it.box.x0 - b.x0 < 1 && b.x1 - it.box.x1 < 1 && it.box.y0 - b.y0 < 1 && b.y1 - it.box.y1 < 1))) continue;
    // (a connector's box with its contacts in it isn't one: the parts in a section have their names there)
    if (!cl.items.every((it) => it.s.dash) && !names.some((t) => usual(t) && inBox(t.mid, b))) continue;
    const held = clusters.filter((o) => o !== cl && (o.items.length > 1 || o.tag) && o.box.x0 > b.x0 && o.box.x1 < b.x1 && o.box.y0 > b.y0 && o.box.y1 < b.y1).length; if (held < 2) continue; for (const it of cl.items) role[it.id] = 'note'; cl.items = [];
  }
  // (a name that two signs could have is the nearer one's: the surest first)
  { type Mark = NonNullable<ReturnType<typeof markOf>>; const open = new Map<Cluster, Mark>(); for (const cl of clusters) if (cl.items.length && !cl.tag) { const m = markOf(cl); if (m) open.set(cl, m); }
    for (const [cl, m] of [...open].sort((a, b) => (a[1].v ?? 99) - (b[1].v ?? 99))) { let now: Mark | null = m; if (m.name?.used) { now = markOf(cl); if (!now) continue; } const rival = pairs.filter((p) => p.c === cl && DES_USUAL.test(p.t.t.text)).sort((a, b) => a.v - b.v)[0]; if (rival && rival.v < 12 && (!now.name || rival.t === now.name) && !clusters.some((o) => o !== cl && boxGap(rival.t.box, o.box) < rival.v)) continue; supply.set(cl, now); if (now.name) now.name.used = 'power'; } }
  // (one drawn as another supply's sign is, with its name in the same place, is a supply too, whatever that name looks like)
  for (const [o, m] of [...supply]) { if (!m.name || !MEANT.test(m.name.t.text) || PASSIVE.test(m.name.t.text) || o.items.length < 2 || o.items.every((it) => stem.has(it.id))) continue; const w = o.box.x1 - o.box.x0, h = o.box.y1 - o.box.y0, off = { x: m.name.mid.x - midOf(o.box).x, y: m.name.mid.y - midOf(o.box).y };
    for (const cl of clusters) { if (!cl.items.length || cl.tag || cl.des || supply.has(cl) || Math.abs(cl.items.length - o.items.length) > 1 || Math.abs(cl.box.x1 - cl.box.x0 - w) > 1.5 || Math.abs(cl.box.y1 - cl.box.y0 - h) > 1.5) continue; const ends = contacts(cl); if (ends.length !== 1) continue; const c = midOf(cl.box), was = { x: m.hot.x - midOf(o.box).x, y: m.hot.y - midOf(o.box).y }; if (Math.hypot(ends[0]!.x - c.x - was.x, ends[0]!.y - c.y - was.y) > 2.5) continue;
      const name = texts.find((t) => !t.used && /[A-Za-z]/.test(t.t.text) && Math.hypot(t.mid.x - c.x - off.x, t.mid.y - c.y - off.y) < 4); if (!name) continue; supply.set(cl, { hot: ends[0]!, name }); name.used = 'power'; } }
  // A pin drawn by itself onto the body it ends on: what was drawn next to it first
  const apart = ([i, j]: [number, number]) => Math.abs(rest[i]!.s.seq - rest[j]!.s.seq);
  for (const [i, j] of [...weak].sort((a, b) => apart(a) - apart(b))) { const a = ofItem.get(rest[i]!.id)!, b = ofItem.get(rest[j]!.id)!; if (a === b || supply.has(a) || supply.has(b)) continue; if (leaf.has(rest[i]!.id) || leaf.has(rest[j]!.id) || stem.has(rest[i]!.id) || stem.has(rest[j]!.id)) continue; const la = a.items.length === 1 && !!a.items[0]!.line, lb = b.items.length === 1 && !!b.items[0]!.line; if (la !== lb) merge(la ? b : a, la ? a : b); }
  if (marks) {
    // Told by the PDF: the designators' texts, each with its own part
    pairs.length = 0; const said = texts.filter((t) => !t.used).map((t) => ({ t, des: desOf(t) })).filter((x) => x.des);
    for (const { t, des } of said) for (const cl of clusters) if (cl.items.length && (ofPart(cl.tag, des!) || (!cl.tag && !supply.has(cl) && !clusters.some((o) => ofPart(o.tag, des!))))) pairs.push({ t, c: cl, v: boxGap(t.box, cl.box) });
  }
  // A program puts the names of parts drawn alike in one place beside them: where most of those are says whose a name between two is
  if (!marks && pairs.length) {
    const kind = (c: Cluster) => `${Math.round((c.box.x1 - c.box.x0) / 2)}x${Math.round((c.box.y1 - c.box.y0) / 2)}`, spot = (t: Text, c: Cluster) => { const m = midOf(c.box); return `${kind(c)}|${t.q}|${Math.round((t.t.at.x - m.x) / 2)},${Math.round((t.t.at.y - m.y) / 2)}`; }, votes = new Map<string, number>(), all = new Map<string, number>();
    for (const c of clusters) if (c.items.length) all.set(kind(c), (all.get(kind(c)) ?? 0) + 1); const close = pairs.filter((p) => boxGap(p.t.box, p.c.box) < 24); for (const p of close) votes.set(spot(p.t, p.c), (votes.get(spot(p.t, p.c)) ?? 0) + 1);
    for (const p of close) { const n = votes.get(spot(p.t, p.c))!; if (n > 2) p.v -= 9 * Math.min(1, n / all.get(kind(p.c))!); }
  }
  pairs.sort((a, b) => a.v - b.v); const taken = new Set<Text>(); for (const p of pairs) { if (!p.c.items.length || p.t.used || taken.has(p.t) || p.c.des || supply.has(p.c)) continue; p.c.des = p.t; taken.add(p.t); p.t.used = 'designator'; }

  // A name taken by its neighbour leaves its own symbol without one: moved along until every name that can has a symbol
  if (!marks) {
    const of = new Map<Cluster, Text>(); for (const c of clusters) if (c.des) of.set(c, c.des); const can = new Map<Text, Cluster[]>(); for (const p of pairs) if (p.v < 24 && p.c.items.length && !supply.has(p.c) && !p.c.tag && (p.c.items.length > 1 || !p.c.items[0]!.line)) can.set(p.t, [...(can.get(p.t) ?? []), p.c]);
    const place = (t: Text, seen: Set<Cluster>): boolean => { for (const c of can.get(t) ?? []) { if (seen.has(c)) continue; seen.add(c); const had = of.get(c); if (!had || place(had, seen)) { of.set(c, t); return true; } } return false; };
    for (const t of [...can.keys()].filter((t) => !taken.has(t) && !t.used && usual(t))) if (place(t, new Set())) { taken.add(t); t.used = 'designator'; }
    for (const [c, t] of of) c.des = t;
  }
  // 1R18, 8L1: a figure for the page before the designator, on what has no name yet
  { const balls = texts.filter((t) => !t.used && /^[A-Z]{1,2}\d{1,2}$/.test(t.t.text) && onLine(t)).length;
    const inks = new Map<number, number>(); for (const t of taken) inks.set(t.t.color, (inks.get(t.t.color) ?? 0) + 1); const ink = [...inks].sort((a, b) => b[1] - a[1])[0]?.[0], cand: { t: Text; c: Cluster; g: number }[] = [];
    for (const t of texts) if (!t.used && ((t.t.color === ink && /^\d{1,2}[A-JLNP-Z][A-Z]{0,2}\d{1,3}$/.test(t.t.text)) || (balls < 12 && (DES_USUAL.test(t.t.text) || (/^(?:LED|R|C|L|D|Q|U|J|SW|KEY|K|TP|FB)_[A-Z]{1,3}\d{1,2}$/.test(t.t.text))) && !SIZE.test(t.t.text) && !nameSet.has(t) && written.get(t.t.text) === 1))) for (const c of clusters) { if (!c.items.length || c.des || c.tag || supply.has(c) || c.items.length < 2 || contacts(c).length < 1) continue; const g = boxGap(t.box, c.box); if (g < 16) cand.push({ t, c, g }); }
    for (const x of cand.sort((a, b) => a.g - b.g)) if (!x.t.used && !x.c.des) { x.c.des = x.t; x.t.used = 'designator'; } }

  // Letters drawn as lines: a word that can't be read here, not a part
  for (const cl of clusters) {
    if (cl.items.length < 8 || cl.des || cl.tag || supply.has(cl) || cl.items.some((it) => it.s.closed || it.s.fill !== null)) continue;
    const h = cl.box.y1 - cl.box.y0, w = cl.box.x1 - cl.box.x0, low = Math.min(h, w), style = cl.items[0]!.style; if (low > 14 || low < 3 || cl.items.some((it) => it.style !== style) || cl.items.filter((it) => Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) <= low + 0.5).length < 0.95 * cl.items.length || Math.max(h, w) < 1.6 * low) continue;
    if (cl.items.filter((it) => it.line && !it.dir).length < 0.12 * cl.items.length) continue;
    for (const it of cl.items) role[it.id] = 'note'; doubts.push({ at: midOf(cl.box), kind: 'text', what: 'Letters drawn as lines here could not be read; they are copied as they are' }); cl.items = [];
  }

  /* ── pieces without a name that belong to a neighbour ── */
  for (let round = 0; round < 3; round++) for (const cl of clusters) {
    if (!cl.items.length || cl.des || cl.tag || supply.has(cl)) continue;
    const size = Math.max(cl.box.x1 - cl.box.x0, cl.box.y1 - cl.box.y0); if (size > 120) continue;
    // What it touches end to end, else what it is drawn inside, else what it is close to
    const held = weak.filter(([a, b]) => ofItem.get(rest[a]!.id) === cl || ofItem.get(rest[b]!.id) === cl).map(([a, b]) => (ofItem.get(rest[a]!.id) === cl ? ofItem.get(rest[b]!.id)! : ofItem.get(rest[a]!.id)!)).filter((o) => o !== cl && o.items.length);
    const inn = clusters.filter((o) => o !== cl && (o.des || o.tag) && o.items.length && cl.box.x0 >= o.box.x0 - 1 && cl.box.x1 <= o.box.x1 + 1 && cl.box.y0 >= o.box.y0 - 1 && cl.box.y1 <= o.box.y1 + 1).sort((a, b) => (a.box.x1 - a.box.x0) * (a.box.y1 - a.box.y0) - (b.box.x1 - b.box.x0) * (b.box.y1 - b.box.y0))[0];
    if (inn) { merge(inn, cl); continue; }
    const wired = contacts(cl).length, close = new Map<Cluster, number>();
    for (const it of cl.items) for (const [a, b] of it.segs) for (const o of restPlaces.near(boxOf([a, b]), 6)) { const oc = ofItem.get(o.id)!; if (oc === cl || (!oc.des && !oc.tag)) continue; const g = itemGap(it, o); if (g < 6 && g < (close.get(oc) ?? 6)) close.set(oc, g); }
    const next = [...close].sort((a, b) => a[1] - b[1])[0], drawn = next && Math.min(Math.abs(cl.first - next[0].last), Math.abs(next[0].first - cl.last)) < 40;
    if (held.length && !wired) { const o = held.find((x) => x.des || x.tag) ?? held[0]!; merge(o, cl); continue; }
    if (next && (!wired || (next[1] <= NEAR + 0.6 && drawn && cl.items.length <= 3) || (next[1] < TOUCH && cl.items.length === 2 && cl.items.some((it) => it.dir) && cl.items.some((it) => it.s.closed && it.segs.length === 3 && it.s.fill !== null && it.box.x1 - it.box.x0 < 8)))) merge(next[0], cl);
  }
  // A part of two ends drawn in two halves, one of them nameless: a wire at the far end of each, and nothing between them
  for (const cl of clusters) {
    if (!cl.items.length || cl.des || cl.tag || supply.has(cl) || cl.items.length > 14 || Math.max(cl.box.x1 - cl.box.x0, cl.box.y1 - cl.box.y0) > 40) continue; const mine = contacts(cl); if (mine.length !== 1) continue;
    const other = clusters.map((o) => ({ o, g: o !== cl && o.des && !o.tag && o.items.length ? boxGap(cl.box, o.box) : 99 })).filter((x) => x.g < 7).sort((a, b) => a.g - b.g)[0]?.o; if (!other || Math.max(other.box.x1 - other.box.x0, other.box.y1 - other.box.y0) > 45) continue;
    const theirs = [...contacts(other), ...[...supply].filter(([, m]) => boxGap(other.box, { x0: m.hot.x, y0: m.hot.y, x1: m.hot.x, y1: m.hot.y }) < 1.2).map(([, m]) => m.hot)]; if (new Set(theirs.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)).size !== 1) continue;
    const a = mine[0]!, b = theirs[0]!, both = joinBox(cl.box, other.box); if ((Math.abs(a.x - b.x) < 1.5 && far(a, b) > 0.75 * (both.y1 - both.y0)) || (Math.abs(a.y - b.y) < 1.5 && far(a, b) > 0.75 * (both.x1 - both.x0))) merge(other, cl);
  }
  clusters = clusters.filter((x) => x.items.length);

  /* ── pins ── */
  const partsOut: PartRead[] = [], powersRaw: Cluster[] = [];
  const pinsOf = new Map<Cluster, PinLine[]>();
  for (const cl of clusters) pinsOf.set(cl, pinLines(cl));
  // Numbers: the nearest pin a small number lies along
  { const cand: { t: Text; p: PinLine; v: number }[] = [];
    for (const list of pinsOf.values()) for (const p of list) for (const t of texts) { if (t.used || (nameSet.has(t) && DES_USUAL.test(t.t.text) && !/^\d+$/.test(t.t.text))) continue; if (!p.mark && !numberOn(t.t.text, list.length)) continue; const v = numberFit(t, p); if (v !== null) cand.push({ t, p, v: v + (stem.has(p.it.id) ? 3 : 0) }); }
    cand.sort((a, b) => a.v - b.v); for (const x of cand) { if (x.t.used || x.p.num) continue; x.p.num = x.t; x.t.used = 'number'; } }
  for (const [cl, list] of pinsOf) {
    const sure = list.filter((p) => p.sure || p.num), looks = new Set(sure.map((p) => `${p.it.style}|${Math.round(far(p.out, p.inn))}`));
    // Two pins and more leave the body in different places; one of the same look as a sure one is a pin too
    if (cl.tag) continue;
    let pins = list.filter((p) => p.sure || p.num || looks.has(`${p.it.style}|${Math.round(far(p.out, p.inn))}`)); // (where some have numbers, one without that leads nowhere is a line of the symbol, unless it stands in a row with pins that do)
    if (pins.some((p) => p.num)) { const held = pins.filter((p) => p.num || p.sure), edge = (p: PinLine) => (p.dir % 2 === 0 ? p.out.x : p.out.y); pins = pins.filter((p) => p.num || p.sure || held.filter((o) => o.dir === p.dir && Math.abs(edge(o) - edge(p)) < 0.4 && Math.abs(far(o.out, o.inn) - far(p.out, p.inn)) < 0.4).length > 1); }
    // (a line inside that got the number of a pin with a wire on it: a switch's blade)
    if (pins.length > 2) pins = pins.filter((p) => !(p.num && !wireAt(p.out).length && pins.some((o) => o !== p && o.num?.t.text === p.num!.t.text && wireAt(o.out).length)) || (p.num.used = '', false));
    pinsOf.set(cl, pins);
  }

  /* ── parts, and the marks of supplies and ports ── */
  for (const cl of clusters) {
    const pins = pinsOf.get(cl)!, wired = contacts(cl), body = cl.items.filter((it) => !pins.some((p) => p.it === it)); let whole = !!cl.des || !!cl.tag;
    if (!cl.des && body.length && (pins.filter((p) => p.num).length >= 2 || pins.length >= 4 || (body.length > 1 && cl.items.length < 25 && wired.length === 2 && !isPennant(cl)))) whole = true;
    // (words in a box: a remark that something was taken for a name in)
    if (cl.des && !cl.tag && !pins.length && !wired.length && !DES_USUAL.test(cl.des.t.text)) whole = false;
    if (supply.has(cl) || !whole) { powersRaw.push(cl); continue; }
    const used = pins.map((p) => ({ ...p })), centre = midOf(body.length ? body.map((i) => i.box).reduce(joinBox) : cl.box), extra: { at: Vec2; dir: number }[] = [];
    // A wire that ends on the body itself
    if (!cl.tag) for (const w of wired) if (!used.some((p) => far(p.out, w) < 1.2)) { const dx = w.x - centre.x, dy = w.y - centre.y; extra.push({ at: w, dir: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3 }); }
    const box = body.length ? body.map((i) => i.box).reduce(joinBox) : cl.box, pinReads: PinRead[] = [];
    // (a pin drawn in two looks, its number over the outer half)
    for (const p of used) { if (p.num || p.mark) continue; const d = DIRV[p.dir]!; let best: Text | null = null, bv = 9; for (const t of texts) { if (t.used || !/\d/.test(t.t.text) || !numberOn(t.t.text, used.length + extra.length) || nameSet.has(t) || inBox(t.mid, box)) continue; const x = t.mid.x - p.out.x, y = t.mid.y - p.out.y, on = x * d.x + y * d.y, off = -x * d.y + y * d.x, up = p.dir === 0 || p.dir === 3 ? off : -off; if (on <= 0 || on > 20 || up < 0 || up > 7.5 || !wireAt(t.mid, up + 1.5).some((w) => toSeg(p.out, w.line!) < TOUCH)) continue; const v = Math.abs(up - 3) + 0.1 * on; if (v < bv) { bv = v; best = t; } } if (best) { p.num = best; best.used = 'number'; } }
    for (const p of used) {
      // Its name: inside, beginning (or ending) at the pin's inner end, in line with it
      let name: Text | null = null, bd = 22;
      for (const t of texts) {
        if (t.used) continue; const d = nameFit(t, p, box); if (d === null || d > bd) continue; const side = p.dir % 2 === 0;
        if (used.length <= 3 && (side ? Math.abs(t.mid.x - (box.x0 + box.x1) / 2) < 0.14 * (box.x1 - box.x0) : Math.abs(t.mid.y - (box.y0 + box.y1) / 2) < 0.14 * (box.y1 - box.y0))) continue; bd = d; name = t;
      }
      if (name) name.used = 'pin name';
      pinReads.push({ at: p.out, dir: p.dir, length: far(p.out, p.inn), number: p.mark?.pin ?? p.num?.t.text ?? '', name: name?.t.text ?? '', numberText: p.num?.t ?? null, nameText: name?.t ?? null, showNumber: !!p.num, showName: !!name, assumed: !p.num && !p.mark, color: p.it.s.stroke ?? 0, width: p.it.s.width });
    }
    // (its number stands over the wire outside, its name inside as ever)
    const numbers = new Map<(typeof extra)[number], Text>(); { const cand: { e: (typeof extra)[number]; t: Text; v: number }[] = []; for (const e of extra) for (const t of texts) { if (t.used || !numberOn(t.t.text, extra.length + used.length) || nameSet.has(t) || inBox(t.mid, box)) continue; const d = DIRV[e.dir]!, x = t.mid.x - e.at.x, y = t.mid.y - e.at.y, on = x * d.x + y * d.y, off = -x * d.y + y * d.x, up = e.dir === 0 || e.dir === 3 ? off : -off; if (on > 0 && on < 24 && up > -5 && up < 7.5) cand.push({ e, t, v: Math.abs(up - 3) + 0.1 * on }); }
      for (const c of cand.sort((a, b) => a.v - b.v)) if (!numbers.has(c.e) && !c.t.used) { numbers.set(c.e, c.t); c.t.used = 'number'; } }
    for (const e of extra) { let name: Text | null = null, bd = 22; if (body.length) for (const t of texts) { if (t.used) continue; const d = nameFit(t, { it: body[0]!, out: e.at, inn: e.at, dir: e.dir, num: null, sure: true }, box); if (d !== null && d < bd && (extra.length + used.length > 3 || d < 8)) { bd = d; name = t; } } if (name) name.used = 'pin name'; const num = numbers.get(e) ?? null;
      pinReads.push({ at: e.at, dir: e.dir, length: 0, number: num?.t.text ?? '', name: name?.t.text ?? '', numberText: num?.t ?? null, nameText: name?.t ?? null, showNumber: !!num, showName: !!name, assumed: !num, color: 0 }); }
    // Plain numbers inside a connector are its pins' numbers
    if (pinReads.length > 1 && pinReads.every((q) => q.assumed && /^\d{1,3}$/.test(q.name)) && new Set(pinReads.map((q) => q.name)).size === pinReads.length) for (const q of pinReads) { q.number = q.name; q.assumed = false; }
    if (cl.tag) for (let i = looseMarks.length - 1; i >= 0; i--) { const m = looseMarks[i]!; if (m.des !== cl.tag || boxGap(m.box, cl.box) > 30) continue; const big = { x0: m.box.x0 - 1, y0: m.box.y0 - 1, x1: m.box.x1 + 1, y1: m.box.y1 + 1 }, e = [...wirePlaces.near(big)].filter(isWire).flatMap((w) => w.line!).find((x) => inBox(x, big)) ?? midOf(m.box); looseMarks.splice(i, 1); pinReads.push({ at: e, dir: Math.abs(e.x - centre.x) > Math.abs(e.y - centre.y) ? (e.x > centre.x ? 0 : 2) : e.y > centre.y ? 1 : 3, length: 0, number: m.pin, name: '', numberText: null, nameText: null, showNumber: false, showName: false, assumed: false, color: 0 }); }
    partsOut.push({ designator: cl.des?.t.text ?? cl.tag, ...(cl.tag ? { whole: cl.tag } : {}), unnamed: !cl.des && !cl.tag, desText: cl.des?.t ?? null, value: '', valueText: null, notes: [], shapes: body.map((i) => i.s), texts: [], pins: pinReads, box });
    for (const it of cl.items) role[it.id] = 'part';
  }

  // The windings of a choke, the halves of a relay: drawn apart, one name, no pin number twice
  for (let i = partsOut.length - 1; i >= 0; i--) { const u = partsOut[i]!; if (u.designator || !u.pins.some((q) => q.number)) continue; const nos = new Set(u.pins.map((q) => q.number).filter(Boolean)); const o = partsOut.filter((p) => p !== u && p.designator && p.pins.some((q) => q.number) && boxGap(p.box, u.box) < 10 && !p.pins.some((q) => nos.has(q.number))).sort((a, b) => boxGap(a.box, u.box) - boxGap(b.box, u.box))[0]; if (!o || o.pins.length + u.pins.length > 12) continue; o.pins.push(...u.pins); o.shapes.push(...u.shapes); o.texts.push(...u.texts); o.notes.push(...u.notes); o.box = joinBox(o.box, u.box); partsOut.splice(i, 1); }

  /* ── supplies, ports ── */
  const powers: PowerRead[] = [], ports: PortRead[] = [];
  const pinEnds = partsOut.flatMap((p) => p.pins.map((q) => q.at));
  for (const cl of powersRaw) {
    const size = Math.max(cl.box.x1 - cl.box.x0, cl.box.y1 - cl.box.y0); if (size > 90 || cl.items.length > 40) continue; const mark = supply.get(cl);
    const near = [...(mark ? [mark.hot] : []), ...contacts(cl), ...pinEnds.filter((e) => cl.items.some((it) => it.segs.some((s) => toSeg(e, s) <= TOUCH)))]; let hot: Vec2 | null = mark?.hot ?? near[0] ?? null;
    if (!hot) for (const it of cl.items) if (it.line) for (const e of it.line) if (wireAt(e).length) hot = e;
    if (!hot) continue; const mid = midOf(cl.box), closed = cl.items.find((it) => it.s.closed && it.segs.length >= 3);
    // A closed shape with the name in it: a port
    const flagged = !closed && cl.items.length >= 4 && cl.items.length <= 6 && cl.items.every((it) => it.line) && cl.items.some((it) => !it.dir) && Math.min(cl.box.x1 - cl.box.x0, cl.box.y1 - cl.box.y0) < 16, within = free().filter((t) => (closed ? inside(t.mid, closed) : flagged && inBox(t.mid, cl.box)) && t.t.text.length < 40)[0];
    const way = aim.get(stem.get(cl.items[0]!.id) ?? -1), still = way && far(hot, mid) < 1, dx = still ? way.x : mid.x - hot.x, dy = still ? way.y : mid.y - hot.y, dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy >= 0 ? 1 : 3;
    if (within) { within.used = 'port'; const reach = dir % 2 === 0 ? (dir === 0 ? cl.box.x1 - hot.x : hot.x - cl.box.x0) : dir === 1 ? cl.box.y1 - hot.y : hot.y - cl.box.y0; ports.push({ at: hot, dir, name: within.t.text, text: within.t, offpage: false, reach, height: dir % 2 === 0 ? cl.box.y1 - cl.box.y0 : cl.box.x1 - cl.box.x0, boxed: true, arrow: 'both', fill: closed?.s.fill ?? null, color: (closed ?? cl.items[0]!).s.stroke ?? 0, shapes: cl.items.map((i) => i.s) }); for (const it of cl.items) role[it.id] = 'port'; continue; }
    // The name beside or beyond it
    const cand = mark?.name ? { t: mark.name } : undefined;
    // (a word off a picture that can be a supply's name is one, where a supply's sign stands)
    if (cand && cand.t.r.maybe && !MEANT.test(cand.t.t.text) && !GROUND.test(cand.t.t.text)) { const m = cand.t.r.maybe.find((x) => /^[+-]?(?:P?\d{1,2}V\d{0,2}|\d{1,2}\.\dV|V(?:CC|DD|IN|OUT|BUS|BAT|REF|SYS)\w*|0V\w*|\w*GND\w*)$/.test(x)); if (m) cand.t.t = { ...cand.t.t, text: m }; }
    const ground = !cand || GROUND.test(cand.t.t.text); if (!cand && !mark) continue;
    const beside = cand && isPennant(cl) && !(ground && cl.items.some((it) => it.s.closed && it.s.fill !== null));
    if (cand) cand.t.used = 'power';
    // (a mark that says a net is supplied, not how it is called)
    if (cand?.t.t.text === 'PWR_FLAG') { cand.t.used = ''; for (const it of cl.items) role[it.id] = 'note'; continue; }
    if (beside) { const t = cand!.t; ports.push({ at: hot, dir, name: t.t.text, text: t.t, reach: dir === 0 ? cl.box.x1 - hot.x : dir === 2 ? hot.x - cl.box.x0 : dir === 1 ? cl.box.y1 - hot.y : hot.y - cl.box.y0, height: dir % 2 ? cl.box.x1 - cl.box.x0 : cl.box.y1 - cl.box.y0, boxed: false, offpage: cl.items.some((it) => flags.has(stem.get(it.id) ?? -1)) || (cl.items.length > 1 && cl.items.every((it) => chevron(it) || !!it.line)), arrow: 'both', fill: null, color: cl.items[0]!.s.stroke ?? 0, shapes: cl.items.map((i) => i.s) }); for (const it of cl.items) role[it.id] = 'port'; continue; }
    powers.push({ at: hot, dir, name: cand?.t.t.text ?? 'GND', text: cand?.t.t ?? null, ground, shapes: cl.items.map((i) => i.s) });
    for (const it of cl.items) role[it.id] = 'power';
  }

  // A short line of no use else between a sign and its wire is the sign's own stem
  for (const w of powers) { if (wireAt(w.at, 1.2).length || pinEnds.some((e) => far(e, w.at) < 1)) continue; const it = items.find((x) => x.line && x.dir && (!role[x.id] || role[x.id] === 'note') && !x.s.dash && far(x.line[0], x.line[1]) < 14 && x.line.some((e) => far(e, w.at) < 1));
    // (or it stands on a part's own lead, drawn in one line with it: the lead is a pin that ends there)
    if (!it) { for (const p of partsOut) { const i = p.shapes.findIndex((s) => { if (s.pts.length !== 2 || s.fill !== null) return false; const [a, b] = s.pts as [Vec2, Vec2]; return (Math.abs(a.x - b.x) < 0.3 || Math.abs(a.y - b.y) < 0.3) && Math.min(far(a, w.at), far(b, w.at)) < 1 && far(a, b) > 4 && far(a, b) < 40; }); if (i < 0) continue; const own = p.shapes[i]!, [a, b] = own.pts as [Vec2, Vec2], out = far(a, w.at) < 1 ? a : b, inn = out === a ? b : a, dir = Math.abs(out.x - inn.x) > Math.abs(out.y - inn.y) ? (out.x > inn.x ? 0 : 2) : out.y > inn.y ? 1 : 3; p.shapes.splice(i, 1); p.pins.push({ at: w.at, dir, length: far(a, b), number: '', name: '', numberText: null, nameText: null, showNumber: false, showName: false, assumed: true, color: own.stroke ?? 0 }); pinEnds.push(w.at); break; } continue; }
    const to = far(it.line![0], w.at) < 1 ? it.line![1] : it.line![0]; if (!wireAt(to, 1.2).length && !pinEnds.some((e) => far(e, to) < 1)) continue; w.at = to; w.shapes.push(it.s); role[it.id] = 'power'; }

  // Bits of a sign that the rest of it doesn't touch
  { const loose = placeItems(items.filter((it) => !role[it.id] && !it.dot)); const reach = (w: PowerRead | PortRead, r: string, to: Vec2 | null) => { const like = new Set(w.shapes.map((s) => s.stroke ?? s.fill)), b = boxOf([...w.shapes.flatMap((s) => s.pts), w.at, ...(to ? [to] : [])]), size = Math.max(b.x1 - b.x0, b.y1 - b.y0), d = DIRV[w.dir]!, z = to ? 1 : Math.min(8, 0.6 * size), big = { x0: b.x0 - (d.x < 0 ? z : 1), x1: b.x1 + (d.x > 0 ? z : 1), y0: b.y0 - (d.y < 0 ? z : 1), y1: b.y1 + (d.y > 0 ? z : 1) };
      for (const it of loose.near(big)) if (!role[it.id] && like.has(it.s.stroke ?? it.s.fill) && it.box.x0 >= big.x0 && it.box.x1 <= big.x1 && it.box.y0 >= big.y0 && it.box.y1 <= big.y1 && Math.max(it.box.x1 - it.box.x0, it.box.y1 - it.box.y0) < Math.max(12, size)) { role[it.id] = r; w.shapes.push(it.s); } };
    for (const w of powers) reach(w, 'power', null); for (const w of ports) reach(w, 'port', w.offpage && w.text.angle === 0 ? { x: w.dir === 0 ? w.text.at.x : w.text.at.x + w.text.width, y: w.at.y } : null); }

  // (TWI1-SDA 5,6: the pages it goes on to stand beside the name)
  for (const w of ports) if (w.offpage) w.name = w.name.replace(/\s+\[?\d{1,2}(?:\s*,\s*\d{1,2})*\]?$/, '').replace(/^\[?\d{1,2}(?:\s*,\s*\d{1,2})*\]?\s+(?=\S)/, '');

  /* ── values and other text of parts ── */
  const pinNames = new Set(partsOut.flatMap((p) => p.pins.map((q) => q.name)).filter(Boolean));
  for (const p of partsOut) {
    // (a resistor's value has figures in it, and is no net's name)
    const plainPart = /^(?:R|C|L|FB|RN)\d/.test(p.designator), odd = (t: Text) => (plainPart ? !/\d/.test(t.t.text) || pinNames.has(t.t.text) || !/^[\d.,]|\d\s*[pnuµμmkKMR](?:F|H|R|Ω)?\b/.test(t.t.text) : pinNames.has(t.t.text));
    const d = p.desText; if (!d) continue; const dt = texts.find((t) => t.t === d)!, line = d.size * 1.25;
    // (a figure in a connector's outline is its contact's, not its value)
    const contact = (t: Text) => /^\d{1,3}$/.test(t.t.text) && inBox(t.mid, p.box) && p.pins.some((q) => q.number === t.t.text);
    const cand = free().filter((t) => t.q === dt.q && !contact(t) && !PACK.test(t.t.text) && !/^[^A-Z\d]{0,2}$/i.test(t.t.text) && !(/^\d{1,3}$/.test(t.t.text) && numLooks.has(look(t))) && !(t.t.color !== d.color && lie(t) !== null) && boxGap(t.box, dt.box) < 3.2 * line && Math.abs(t.t.size - d.size) < 0.45 * d.size).map((t) => { const acr = dt.q % 2 === 0 ? Math.abs(t.mid.y - dt.mid.y) : Math.abs(t.mid.x - dt.mid.x), on = dt.q % 2 === 0 ? t.box.x0 - dt.box.x1 : t.box.y0 - dt.box.y1, after = acr < 0.25 * line && on > -0.5 && on < 1.4 * line && t.t.color === d.color && /\d/.test(t.t.text) && !odd(t), aln = after ? 1 : dt.q % 2 === 0 ? Math.min(Math.abs(t.box.x0 - dt.box.x0), Math.abs(t.box.x1 - dt.box.x1), Math.abs(t.mid.x - dt.mid.x)) : Math.min(Math.abs(t.box.y0 - dt.box.y0), Math.abs(t.box.y1 - dt.box.y1), Math.abs(t.mid.y - dt.mid.y)); return { t, v: acr / line + aln * 0.25 + Math.min(4, Math.abs(t.r.seq - dt.r.seq) * 0.03) + (orderly && t.r.seq < dt.r.seq ? 0.5 : 0) + (odd(t) ? 4 : 0), acr, aln }; }).sort((a, b) => a.v - b.v);
    const near = free().filter((t) => !PACK.test(t.t.text) && !contact(t) && boxGap(t.box, p.box) < 14 && t.t.color === d.color && Math.abs(t.t.size - d.size) < 0.1 * d.size && t.r.seq > dt.r.seq && t.r.seq - dt.r.seq < 60).sort((a, b) => a.r.seq - b.r.seq)[0];
    const v = cand[0] && (cand[0].aln < 4 || cand[0].v < 3) ? cand[0].t : near; if (!v) continue; v.used = 'value'; p.value = v.t.text; p.valueText = v.t;
  }
  // Its size or package, a tolerance or a voltage in the same block of text: they go with the part
  { const blocks = partsOut.filter((p) => p.desText).map((p) => ({ p, own: [p.desText!, ...(p.valueText ? [p.valueText] : [])].map((x) => texts.find((t) => t.t === x)!), line: p.desText!.size * 1.25 }));
    for (const t of free()) {
      const pack = PACK.test(t.t.text); if (!pack && !/^[±]?\d+(?:\.\d+)?\s*(?:%|V)$/.test(t.t.text)) continue; if (!pack && lie(t) !== null) continue;
      const near = blocks.map((b) => { const near1 = b.own.filter((o) => o.q === t.q).map((o) => { const flat = t.q % 2 === 0, aln = flat ? Math.min(Math.abs(o.box.x0 - t.box.x0), Math.abs(o.box.x1 - t.box.x1), Math.abs(o.mid.x - t.mid.x)) : Math.min(Math.abs(o.box.y0 - t.box.y0), Math.abs(o.box.y1 - t.box.y1), Math.abs(o.mid.y - t.mid.y)), same = flat ? Math.abs(o.mid.y - t.mid.y) < 0.4 * b.line : Math.abs(o.mid.x - t.mid.x) < 0.4 * b.line; return boxGap(o.box, t.box) + (aln < 4 || same ? 0 : 6); }); /* (R0402 is a resistor's, C0603 a capacitor's) */ const of = /^(R|C|L)[A-Z]?[-_]?\d{4}/i.exec(t.t.text)?.[1]?.toUpperCase(), other = !!of && /^\d*(?:R|C|L|FB)\d/.test(b.p.designator) && !new RegExp(`^\\d*${of === 'L' ? '(?:L|FB)' : of}`).test(b.p.designator); return { b, d: Math.min(...near1, boxGap(b.p.box, t.box) + 5) + (other ? 9 : 0) }; }).sort((x, y) => x.d - y.d)[0];
      if (near && near.d < 1.6 * near.b.line && near.b.p.notes.length < 6) { near.b.p.notes.push(t.t); t.used = 'value'; near.b.own.push(t); }
    } }
  /* ── names of nets ── */
  const labels: LabelRead[] = [];
  // Their look: the one most texts along wires have, unless it is that of the parts' own texts
  const desColours = new Map<number, number>(); for (const p of partsOut) if (p.desText) desColours.set(p.desText.color, (desColours.get(p.desText.color) ?? 0) + 1); const desColour = [...desColours].sort((a, b) => b[1] - a[1])[0]?.[0];
  const votes = new Map<number, number>(); for (const t of free()) if (t.q >= 0 && t.t.text.length < 49 && /[A-Za-z]/.test(t.t.text) && (lie(t) ?? 9) < 4) votes.set(t.t.color, (votes.get(t.t.color) ?? 0) + 1);
  const mostVotes = Math.max(0, ...[...votes].filter(([c]) => c !== desColour).map(([, n]) => n)), plainPage = mostVotes < 2, VALUE = /^[±]?\d+(?:[.,]\d+)?\s*(?:%|[pnuµμmkKMGR]?(?:F|H|R|Ω|V|A|W|Hz|ohm)?\d*)(?:[ /].*)?$/;
  const netKeys = known.nets ?? new Set<string>(), netMarks = !!marks && netKeys.size > 0, sureLook = new Set(marks ? texts.filter((t) => marks.labels.some((m) => m.key === spelt(t.t.text) && boxGap(t.box, m.box) < 4)).map((t) => t.t.color) : []);
  const net = (t: Text) => netKeys.has(spelt(t.t.text)) && (!sureLook.size || sureLook.has(t.t.color));
  // (names that are known from elsewhere on the page may have any colour: a group of nets in blue, another in green)
  const knownNames = new Set(ports.map((p) => p.name));
  // (a remark that a part is left off names no net, and neither does a page's number)
  const REMARK = /^(?:DN[IPFLM]|DNS|SM[DT]|N?PTH|THT|N[./]?[CALPMU]\.?|NOPOP|NO POP|OPT|OPTION(?:AL)?|TBD|NF|\[[\d,\s]+\]|\d+%|[A-Z]{1,3}(?:0201|0402|0603|0805|1206|1210|1812|2010|2512)|(?:SO[TDPJN]|SOIC|SC|[A-Z]{0,2}QFN|[A-Z]{0,2}QFP|[A-Z]{0,2}SOP|DFN|[A-Z]{0,2}BGA|DIP|SIP|TO)-?\d+\S*|SM[ABC]|[12][NI]\d{3,4}[A-Z]{0,3}|2S[A-DJK]\d{2,4}\w*|BAT\d\d\w*|BSS\d+\w*|BC[58]\d\d\w*|SS[1-5][2-6]\w*|SI23\d\d\w*|AO34\d\d\w*|MMBT\d+\w*|.*[~=(].*)$/i;
  // (a colour in which sizes and packages stand by the parts is that of the parts' own texts, whatever wire one of them happens to lie on)
  const remarks = new Map<number, number>(); for (const t of texts) if (REMARK.test(t.t.text) || SIZE.test(t.t.text)) remarks.set(t.t.color, (remarks.get(t.t.color) ?? 0) + 1);
  const topColour = [...votes].filter(([c]) => c !== desColour).sort((a, b) => b[1] - a[1])[0]?.[0], theirOwn = (c: number) => c !== topColour && (remarks.get(c) ?? 0) >= 4 && remarks.get(c)! > 0.5 * (votes.get(c) ?? 0);
  const canName = (t: Text) => (REMARK.test(t.t.text) ? false : netMarks ? net(t) : knownNames.has(t.t.text) ? (lie(t) ?? 9) < 4 : plainPage ? !VALUE.test(t.t.text) : t.t.color !== desColour && !theirOwn(t.t.color) && (votes.get(t.t.color) ?? 0) >= 0.08 * mostVotes) && !(numLooks.has(look(t)) && /^\d+$/.test(t.t.text));
  // Every program keeps one distance between a name and its wire: the usual one tells which wire is meant where several are near
  const gaps = new Map<number, number>(); for (const t of free()) if (canName(t)) { const g = lie(t); if (g !== null) for (const d of [-1, 0, 1]) { const k = Math.round(g * 4) + d; gaps.set(k, (gaps.get(k) ?? 0) + (d ? 0.6 : 1)); } } const usualGap = ([...gaps].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 4) / 4;
  for (const t of free()) {
    if (!canName(t) || t.q < 0 || t.t.text.length > 48 || !/[A-Za-z0-9]/.test(t.t.text)) continue; const flat = t.q % 2 === 0; let best: Vec2 | null = null, bv = 7;
    for (const it of wirePlaces.near(t.box, 8)) {
      const l = it.line!; if (!isWire(it)) continue; const g = along(t, l, it.dir!);
      if (g !== null && Math.abs(g - usualGap) + 0.4 < bv) { bv = Math.abs(g - usualGap) + 0.4; best = it.dir === 'h' ? { x: Math.max(Math.min(l[0].x, l[1].x), Math.min(Math.max(l[0].x, l[1].x), t.t.at.x)), y: l[0].y } : { x: l[0].x, y: Math.max(Math.min(l[0].y, l[1].y), Math.min(Math.max(l[0].y, l[1].y), t.t.at.y)) }; }
      // On a wire across it, or its end: where the name begins or ends
      for (const e of flat ? [{ x: t.box.x0, y: t.box.y0 - usualGap }, { x: t.box.x1, y: t.box.y0 - usualGap }] : [{ x: t.box.x1 + usualGap, y: t.box.y0 }, { x: t.box.x1 + usualGap, y: t.box.y1 }]) { if ((it.dir === 'h') === flat) continue; const d = toSeg(e, l); if (d < 1.3 && d + 0.2 < bv) { bv = d + 0.2; best = it.dir === 'h' ? { x: Math.max(Math.min(l[0].x, l[1].x), Math.min(Math.max(l[0].x, l[1].x), e.x)), y: l[0].y } : { x: l[0].x, y: Math.max(Math.min(l[0].y, l[1].y), Math.min(Math.max(l[0].y, l[1].y), e.y)) }; } }
    }
    if (!best) continue; labels.push({ at: best, quarter: t.q, text: t.t }); t.used = 'label';
  }
  // One that begins (or ends) at a wire running across it, or at a wire's end, in the look of those
  { const looks = new Set(labels.map((l) => `${l.text.color}|${Math.round(l.text.size * 2)}`)), marks = placeItems(items.filter((it) => role[it.id] === 'part'));
    for (const t of free()) {
      if (t.q < 0 || t.t.text.length > 48 || !/[A-Za-z0-9]/.test(t.t.text) || !canName(t) || (labels.length > 2 && !looks.has(`${t.t.color}|${Math.round(t.t.size * 2)}`))) continue;
      const side = t.q % 2 === 0, ends = side ? [{ x: t.box.x0, y: t.t.at.y }, { x: t.box.x1, y: t.t.at.y }] : [{ x: t.t.at.x, y: t.box.y0 }, { x: t.t.at.x, y: t.box.y1 }]; let best: Vec2 | null = null, bg = 3.6;
      for (const e of ends) for (const it of wirePlaces.at(e, 5)) { const l = it.line!, atEnd = Math.min(far(e, l[0]), far(e, l[1])), across = (it.dir === 'h') !== side; const g = across ? Math.min(toSeg(e, l), atEnd) : atEnd; if (g < bg) { bg = g; const a = l[0], b = l[1], dx = b.x - a.x, dy = b.y - a.y, u = Math.max(0, Math.min(1, ((e.x - a.x) * dx + (e.y - a.y) * dy) / (dx * dx + dy * dy))); best = atEnd < 3.6 ? (far(e, a) < far(e, b) ? a : b) : { x: a.x + u * dx, y: a.y + u * dy }; } }
      if (!best || [...marks.at(best, 1)].length > 3) continue; labels.push({ at: best, quarter: t.q, text: t.t }); t.used = 'label';
    } }

  // One that begins (or ends) at a pin itself, going away from it
  { const taken = new Set(labels.map((l) => l.text)), ends = new Places<PinRead>(10); for (const p of partsOut) for (const q of p.pins) ends.add({ x0: q.at.x, y0: q.at.y, x1: q.at.x, y1: q.at.y }, q);
    for (const t of free()) {
      if (t.q < 0 || taken.has(t.t) || !canName(t) || t.t.text.length > 48 || !/[A-Za-z0-9]/.test(t.t.text)) continue; const flat = t.q % 2 === 0;
      const spots = flat ? [{ x: t.box.x0, y: t.box.y0 - usualGap, d: 0 }, { x: t.box.x1, y: t.box.y0 - usualGap, d: 2 }] : [{ x: t.box.x1 + usualGap, y: t.box.y0, d: 1 }, { x: t.box.x1 + usualGap, y: t.box.y1, d: 3 }]; let best: PinRead | null = null, bd = 2.2;
      for (const e of spots) for (const q of ends.at(e, 3)) if (q.dir === e.d && far(q.at, e) < bd) { bd = far(q.at, e); best = q; }
      // (or level with it, right at its end)
      if (!best && flat) for (const [e, d] of [[{ x: t.box.x0, y: t.mid.y }, 0], [{ x: t.box.x1, y: t.mid.y }, 2]] as const) for (const q of ends.at(e, 5)) if (q.dir === d && Math.abs(q.at.y - e.y) < 3 && (d ? q.at.x - e.x : e.x - q.at.x) > -1 && Math.abs(q.at.x - e.x) < 4) best = q;
      if (best) { labels.push({ at: best.at, quarter: t.q, text: t.t }); t.used = 'label'; }
    } }

  // A bus's name: along it, or by its end
  for (const t of free()) { if (t.q < 0 || !membersOf(t.t.text)) continue; let best: Vec2 | null = null, bv = 9; for (const it of busPlaces.near(t.box, 9)) { const [a, b] = it.line!, g = boxGap(t.box, it.box), at = { x: Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), t.t.at.x)), y: Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), t.t.at.y)) }; if (g < bv) { bv = g; best = at; } } if (best) { labels.push({ at: best, quarter: t.q, text: t.t }); t.used = 'label'; } }

  // Some programs let a name stand anywhere near its wire: what is left goes to the ends with nothing on them, the nearest first
  { const said = new Set([...labels.map((l) => l.text.text), ...powers.map((p) => p.name), ...ports.map((p) => p.name), ...partsOut.flatMap((p) => p.pins.map((q) => q.name))]), seenTwice = new Map<string, number>(); for (const t of texts) seenTwice.set(t.t.text, (seenTwice.get(t.t.text) ?? 0) + 1);
    const known2 = (t: Text) => said.has(t.t.text) || seenTwice.get(t.t.text)! > 1, NAMELIKE = /^(?=.*[A-Za-z])[+\-~/\\]?[A-Za-z0-9_][A-Za-z0-9_+\-./#\\[\]:]{0,30}$/;
    const left = netMarks ? [] : free().filter((t) => t.q >= 0 && NAMELIKE.test(t.t.text) && !REMARK.test(t.t.text) && !VALUE.test(t.t.text) && t.t.text !== 'PWR_FLAG' && !nameSet.has(t) && !partsOut.some((p) => inBox(t.mid, p.box, 0.5)));
    if (left.length) {
      const spots = [...partsOut.flatMap((p) => p.pins.map((q) => q.at)), ...powers.map((p) => p.at), ...ports.map((p) => p.at), ...crosses], held = (l: readonly [Vec2, Vec2]) => labels.some((x) => toSeg(x.at, l) < 0.8) || powers.some((x) => toSeg(x.at, l) < 0.8) || ports.some((x) => toSeg(x.at, l) < 0.8), wires2 = items.filter((it) => isWire(it) && role[it.id] !== 'bus');
      const open: { at: Vec2; line: Item | null }[] = []; for (const w of wires2) if (!held(w.line!)) for (const e of w.line!) if (!spots.some((q) => far(q, e) < 1.2) && !wires2.some((o) => o !== w && toSeg(e, o.line!) < 1)) open.push({ at: e, line: w });
      for (const p of partsOut) for (const q of p.pins) if (!wires2.some((o) => toSeg(q.at, o.line!) < 1.2) && !crosses.some((c) => far(c, q.at) < 1.5) && !labels.some((l) => far(l.at, q.at) < 1.2) && ![...powers, ...ports].some((x) => far(x.at, q.at) < 1.2) && !partsOut.some((o) => o !== p && o.pins.some((x) => far(x.at, q.at) < 1.2))) open.push({ at: q.at, line: null });
      let cand: { t: Text; at: Vec2; line: Item | null; v: number }[] = []; const small = (p: Vec2): Box => ({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      for (const t of left) {
        for (const o of open) { const g = boxGap(t.box, small(o.at)); if (g < (known2(t) ? 16 : 9)) cand.push({ t, at: o.at, line: o.line, v: g + 0.4 * Math.min(Math.abs(t.mid.x - o.at.x), Math.abs(t.mid.y - o.at.y)) }); }
      }
      // A name beside a level wire stands as far over or under it as the others do: which of two wires is meant shows by that
      const level = (c: (typeof cand)[number]) => c.t.q % 2 === 0 && (!c.line || c.line.dir === 'h') && (c.t.box.x0 > c.at.x - 2 || c.t.box.x1 < c.at.x + 2), offs = new Map<Text, number>(); for (const c of cand) if (level(c)) { const d = c.t.mid.y - c.at.y, o = offs.get(c.t); if (o === undefined || Math.abs(d) < Math.abs(o)) offs.set(c.t, d); }
      const mids = [...offs.values()].filter((d) => Math.abs(d) < 5).sort((a, b) => a - b); if (mids.length > 4) { const m = mids[Math.floor(mids.length / 2)]!; for (const c of cand) if (level(c)) c.v += 0.6 * Math.abs(c.t.mid.y - c.at.y - m) - 0.4 * Math.abs(c.t.mid.y - c.at.y); }
      // (names here and there, some way off: a program without a fixed distance)
      const anywhere = new Set(cand.filter((c) => c.v > 3 && c.v < 12).map((c) => c.t)).size >= 5; if (!anywhere) for (let i = cand.length - 1; i >= 0; i--) if (cand[i]!.v > 6.5) cand.splice(i, 1);
      if (anywhere) for (const t of left) {
        if (said.has(t.t.text)) for (const w of wirePlaces.near(t.box, 14)) { if (!isWire(w) || !w.dir || held(w.line!)) continue; const g = boxGap(t.box, w.box), [a, b] = w.line!; cand.push({ t, line: w, v: g + 4, at: { x: Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), t.mid.x)), y: Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), t.mid.y)) } }); }
      }
      cand.sort((a, b) => a.v - b.v); const taken = new Set<string>();
      for (const c of cand) { const k = `${c.at.x},${c.at.y}`; if (c.t.used || taken.has(k) || (c.line && taken.has(`#${c.line.id}`))) continue; taken.add(k); if (c.line) taken.add(`#${c.line.id}`); labels.push({ at: c.at, quarter: c.t.q, text: c.t.t }); c.t.used = 'label'; if (!known2(c.t)) doubts.push({ at: c.at, what: `${c.t.t.text}: taken as the name of the wire that ends beside it`, kind: 'net' }); }
      for (const w of [...powers, ...ports]) if (!wireAt(w.at, 1.2).length && !partsOut.some((q) => q.pins.some((x) => far(x.at, w.at) < 1.5)) && ![...powers, ...ports].some((o) => o !== w && far(o.at, w.at) < 1.5) && !busPlaces.near({ x0: w.at.x, y0: w.at.y, x1: w.at.x, y1: w.at.y }, 1.5)[Symbol.iterator]().next().value) doubts.push({ at: w.at, what: `${w.name}: a sign here that no wire or pin was seen to reach`, kind: 'net' });
      for (const t of left) if (!t.used && t.t.text.length > 1 && said.has(t.t.text) && !nameSet.has(t)) doubts.push({ at: t.mid, what: `${t.t.text} stands here with no wire near it: left as text`, kind: 'net' });
    } }

  // Text inside a symbol is its own
  for (const p of partsOut) for (const t of free()) if (inBox(t.mid, p.box, 0.5) && (p.box.x1 - p.box.x0) * (p.box.y1 - p.box.y0) < 0.35 * W * H) { p.texts.push(t.t); t.used = 'symbol'; }

  // Whatever was taken for something that then came to nothing goes back to the drawing
  const kept = new Set<TextRead>(), drawnToo = new Set<Stroke>(); const keep = (t: TextRead | null | undefined) => { if (t) kept.add(t); };
  for (const p of partsOut) { keep(p.desText); keep(p.valueText); p.notes.forEach(keep); p.texts.forEach(keep); for (const q of p.pins) { keep(q.nameText); keep(q.numberText); } p.shapes.forEach((s) => drawnToo.add(s)); }
  for (const w of [...powers, ...ports]) { keep(w.text); w.shapes.forEach((s) => drawnToo.add(s)); } for (const l of labels) keep(l.text); for (const s of sheetsOut) { keep(s.nameText); keep(s.fileText); s.entries.forEach((e) => keep(e.text)); drawnToo.add(s.shape); s.others.forEach((o) => drawnToo.add(o)); }
  for (const t of texts) if (t.used && !kept.has(t.t) && t.used !== 'frame' && t.used !== 'note') t.used = '';
  for (const list of pinsOf.values()) for (const p of list) drawnToo.add(p.it.s);
  for (const it of items) if (['part', 'power', 'port', 'sheet', 'pin'].includes(role[it.id]!) && !drawnToo.has(it.s)) role[it.id] = 'note';
  known.trace?.(texts.map((t) => ({ text: t.t.text, used: t.used, at: t.t.at, color: t.t.color, size: t.t.size })));
  const wireReads: WireRead[] = items.filter((it) => role[it.id] === 'wire' || role[it.id] === 'bus').map((it) => ({ a: it.line![0], b: it.line![1], color: it.s.stroke ?? 0, width: it.s.width, bus: role[it.id] === 'bus' }));
  // (a number on its own by a wire may be half of a name that came apart, or a pin's: it joins nothing)
  if (ink0.traced) for (let i = labels.length - 1; i >= 0; i--) if (/^(?:\d{1,3}|[A-Z])$/.test(labels[i]!.text.text)) { const l = labels[i]!; labels.splice(i, 1); doubts.push({ at: l.at, what: `${l.text.text} stands by a wire: taken for no name`, kind: 'net' }); }
  // (on a wire the lines of A_B are hidden in it: a name has them, not spaces)
  if (ink0.traced) for (const l of labels) if (/^[A-Z0-9_+\-/#~ ]+$/.test(l.text.text) && l.text.text.includes(' ')) l.text = { ...l.text, text: l.text.text.replace(/ +/g, '_') };
  // Read off a picture, no two pins of a part have one number: the next likeliest reading that is free, or the number that is missing between its neighbours
  if (ink0.traced) for (const p of partsOut) { if (p.pins.length < 3) continue; const has = (n: string) => p.pins.some((q) => q.number === n), put = (q: (typeof p.pins)[number], n: string, told: boolean) => { q.number = n; if (q.numberText) q.numberText = { ...q.numberText, text: n }; if (told) doubts.push({ at: q.at, what: `${p.designator}: the number of this pin could not be read; taken as ${n}, as its neighbours are numbered`, kind: 'pin' }); };
    const double = () => { const by = new Map<string, typeof p.pins>(); for (const q of p.pins) if (q.number && !q.assumed) by.set(q.number, [...(by.get(q.number) ?? []), q]); return [...by.values()].filter((l) => l.length > 1); };
    const between = (q: (typeof p.pins)[number]): string | null => { const side = p.pins.filter((x) => x.dir === q.dir).sort((a, b) => (q.dir % 2 ? a.at.x - b.at.x : a.at.y - b.at.y)), i = side.indexOf(q), a = Number(side[i - 1]?.number), b = Number(side[i + 1]?.number), c = Number(side[i - 2]?.number), d = Number(side[i + 2]?.number); const n = Math.abs(a - b) === 2 ? (a + b) / 2 : Math.abs(a - c) === 1 ? 2 * a - c : Math.abs(b - d) === 1 ? 2 * b - d : 0; return n > 0 && Number.isInteger(n) && !has(String(n)) ? String(n) : null; };
    for (const l of double()) { const may = l.flatMap((q) => (texts.find((t) => t.t === q.numberText)?.r.maybe ?? []).map((n, k) => ({ q, n, k }))).filter((x) => /^(?:[A-Z]{1,2})?\d{1,3}$/.test(x.n) && !has(x.n)).sort((a, b) => a.k - b.k)[0]; if (may) put(may.q, may.n, false); }
    for (const l of double()) { const q = l.map((x) => ({ x, n: between(x) })).find((x) => x.n); if (q) put(q.x, q.n!, true); }
    for (const q of p.pins) if (!q.number || q.assumed) { const n = between(q); if (n && p.pins.filter((x) => x.number && !x.assumed).length > 0.6 * p.pins.length) { put(q, n, true); q.assumed = false; q.showNumber = true; } }
    for (const l of double()) doubts.push({ at: l[1]!.at, what: `${p.designator}: ${l.length} pins were read as number ${l[0]!.number}; one of them at least is another`, kind: 'pin' }); }
  // (said once where there is a lot of it)
  { const NOT = 'Letters drawn as lines here could not be read; they are copied as they are', l = doubts.filter((d) => d.what === NOT); if (l.length > 6) { for (let i = doubts.length - 1; i >= 0; i--) if (doubts[i]!.what === NOT && doubts[i] !== l[0]) doubts.splice(i, 1); l[0]!.what = `Letters drawn as lines could not be read in ${l.length} places of this page, the first of them here; they are copied as they are`; } }
  if (ink0.traced) for (const w of powers) if (w.text && DES_USUAL.test(w.name) && !MEANT.test(w.name) && !GROUND.test(w.name)) doubts.push({ at: w.at, what: `${w.name}: a supply's sign with the name of a part beside it; it may have been read wrongly`, kind: 'net' });
  for (const p of partsOut) { if (p.unnamed) doubts.push({ at: midOf(p.box), what: 'A part with no designator beside it', kind: 'part' }); if (!p.pins.length) doubts.push({ at: midOf(p.box), what: `${p.designator}: no pins found`, kind: 'pin' }); }
  return { page, width: W, height: H, scale: k, origin: shift, grid: fit.fits, place: { k, x: shift.x - fit.dx * k, y: shift.y - fit.dy * k }, wires: wireReads, entries: items.filter((it) => role[it.id] === 'entry').map((it) => ({ a: it.line![0], b: it.line![1], color: it.s.stroke ?? 0 })), dots: items.filter((it) => role[it.id] === 'dot').map((it) => ({ ...it.dot!.c, r: it.dot!.r, color: it.s.fill ?? it.s.stroke ?? 0 })), parts: partsOut, powers, ports, labels, sheets: sheetsOut,
    shapes: items.filter((it) => !role[it.id] || role[it.id] === 'frame' || role[it.id] === 'note').map((it) => it.s), texts: texts.filter((t) => !t.used || t.used === 'frame' || t.used === 'note').map((t) => t.t), crosses, doubts, ground: ink0.ground ?? 0xffffff, images: raw.images.map(([o, u, v]) => boxOf([Q(o), Q(u), Q(v), Q({ x: u.x + v.x - o.x, y: u.y + v.y - o.y })])).reduce<Box[]>((l, b) => { const i = l.findIndex((o) => boxGap(o, b) < 3); if (i < 0) l.push(b); else l[i] = joinBox(l[i]!, b); return l; }, []), border: { shapes: new Set(items.filter((it) => role[it.id] === 'frame').map((it) => it.s)), texts: new Set(texts.filter((t) => t.used === 'frame').map((t) => t.t)) }, frame: texts.filter((t) => t.used === 'frame').map((t) => t.t.text), empty: partsOut.length < 2 };
}
void segGap;
