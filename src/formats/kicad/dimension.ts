/**
 * Dimensions between Konium's boards and KiCad's (26.269).
 *
 * Out: a linear one measured along the page or along its own two points, a radial, a leader of two
 * points and a centre mark become KiCad's own dimension objects, which KiCad measures, moves and
 * edits; the kinds KiCad has none of (angular, datum, baseline, diameters, a linear one at another
 * angle, a leader of several points) are drawn as lines, arcs and texts, one group. In: KiCad's
 * aligned, orthogonal, radial, leader and centre dimensions become Konium's.
 *
 * A dimension read from KiCad keeps the object it was (KICADDIM) with a fingerprint of what the
 * import made of it (KICADDIMSIG), and goes back as it was while it is unchanged.
 *
 * KiCad measures an orthogonal one along X (orientation 0) or Y (1) and has its line `height` from
 * the first point; an aligned one between its points, its line `height` to the right of the way
 * from the first to the second as the page shows it (Y down).
 */
import type { Vec2 } from '../../core/geom';
import { formatAltiumLength, parseLength } from '../../core/units';
import { dimensionFromBag, dimensionGeometry, dimensionText, layoutDimension, newDimension, textWidth as dimWidth, type PcbDimension } from '../../model/dimensions';
import type { LayerId } from '../../model/layers';
import type { PropertyBag } from '../altium/props';
import { keepJson } from './padPrims';
import { L, bare, isList, kid, kids, type SList, type WNode } from './sexpr';
import { UMM, r4 } from './write';

type P2 = [number, number];
const UNITS = ['Inches', 'Mils', 'Millimeters'];
const len = (b: PropertyBag, k: string, d: string) => parseLength(b.getRaw(k) ?? d) ?? parseLength(d)!;
const wrap = (a: number) => ((a % 360) + 360) % 360;
/** Two directions a line can be told by (0 and 180 the same) within a hundredth of a degree. */
const along = (a: number, b: number) => { const d = wrap(a - b) % 180; return Math.min(d, 180 - d) < 0.01; };

/** What of a dimension's record says how it looks and where it is: its place in the file and what KiCad gave are left out. */
export function dimensionSig(d: PcbDimension): string {
  let h = 0x811c9dc5;
  for (const e of d.bag.rawEntries()) {
    if (/^(KICAD.*|VINDEXFORSAVE|UNIQUEID|SELECTION|LX|LY|HX|HY|UNIONINDEX)$/i.test(e.k)) continue;
    const t = `${e.k}=${e.v ?? ''}|`;
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return h.toString(16);
}

/** One of KiCad's own dimensions for this one; null for a kind (or an angle) KiCad has none for. */
function own(d: PcbDimension, K: (p: Vec2) => P2, layer: string, uuid: string): WNode | null {
  const b = d.bag, w = r4(Math.max(0.01, len(b, 'LINEWIDTH', '10mil') * UMM)), text = dimensionGeometry(d).texts[0];
  const [p, q] = d.refs, size = r4(len(b, 'TEXTHEIGHT', '60mil') * UMM), pen = r4(len(b, 'TEXTLINEWIDTH', '6mil') * UMM);
  const style = (...more: WNode[]) => L('style', L('thickness', w), L('arrow_length', r4(len(b, 'ARROWSIZE', '60mil') * UMM)), L('text_position_mode', 2), ...more, L('extension_offset', r4(len(b, 'EXTENSIONPICKGAP', '10mil') * UMM)));
  const words = (): WNode | null => {
    if (!text) return null;
    // KiCad puts a text by its middle
    const r = (text.rotation * Math.PI) / 180, m = text.mirrored ? -1 : 1, half = dimWidth(text.text, text.height) / 2, up = text.height / 2;
    const c = { x: text.at.x + m * half * Math.cos(r) - up * Math.sin(r), y: text.at.y + m * half * Math.sin(r) + up * Math.cos(r) };
    return L('gr_text', text.text, L('at', ...K(c), r4(wrap(text.rotation))), L('layer', layer), L('uuid', uuid),
      L('effects', L('font', L('size', size, size), L('thickness', pen)), ...(text.mirrored ? [L('justify', bare('mirror'))] : [])));
  };
  const unit = Math.max(0, UNITS.indexOf(b.get('TEXTDIMENSIONUNIT') ?? 'Millimeters')), fmt = (b.get('TEXTFORMAT') ?? '10').trim();
  const format = (over?: string) => L('format', L('prefix', (b.get('TEXTPREFIX') ?? '').replace(/ÿ/g, '')), L('suffix', (b.get('TEXTSUFFIX') ?? '').replace(/ÿ/g, '')), L('units', unit),
    L('units_format', over !== undefined ? 0 : /\(/.test(fmt) ? 2 : /[a-z]$/i.test(fmt) && !/^none$/i.test(fmt) ? 1 : 0), L('precision', Math.min(5, Math.max(0, b.int('TEXTPRECISION', 2)))), ...(over !== undefined ? [L('override_value', over)] : []));
  const make = (type: string, pts: Vec2[], ...rest: (WNode | null)[]) => L('dimension', L('type', bare(type)), L('layer', layer), L('uuid', uuid), L('pts', ...pts.map((v) => L('xy', ...K(v)))), ...rest);
  // A value KiCad has no way to write (centimetres, none shown) goes as its own words
  const plain = UNITS.includes(b.get('TEXTDIMENSIONUNIT') ?? 'Millimeters') && !/^none$/i.test(fmt);
  if ((d.kind === 1 || d.kind === 8) && p && q) {
    const line = K(d.at), a = K(p), v = { x: q.x - p.x, y: q.y - p.y }, value = Math.abs(v.x * Math.cos((d.angle * Math.PI) / 180) + v.y * Math.sin((d.angle * Math.PI) / 180));
    const over = plain ? undefined : dimensionText(b, value);
    const ends = L('extension_height', r4(len(b, 'EXTENSIONOFFSET', '10mil') * UMM));
    if (along(d.angle, 0)) return make('orthogonal', [p, q], L('height', r4(line[1] - a[1])), L('orientation', 0), format(over), style(ends), words());
    if (along(d.angle, 90)) return make('orthogonal', [p, q], L('height', r4(line[0] - a[0])), L('orientation', 1), format(over), style(ends), words());
    if (Math.hypot(v.x, v.y) > 0 && along(d.angle, (Math.atan2(v.y, v.x) * 180) / Math.PI)) {
      const e = K(q), l = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, n: P2 = [-(e[1] - a[1]) / l, (e[0] - a[0]) / l];
      return make('aligned', [p, q], L('height', r4((line[0] - a[0]) * n[0] + (line[1] - a[1]) * n[1])), format(over), style(ends), words());
    }
    return null;
  }
  if (d.kind === 3 && p && plain) {
    // (KiCad's leader runs on along the radius: one that turns off it is drawn)
    const elbow = q ?? d.at, u = { x: d.at.x - p.x, y: d.at.y - p.y }, r = Math.hypot(u.x, u.y) || 1;
    if (Math.abs((elbow.x - d.at.x) * u.y - (elbow.y - d.at.y) * u.x) / r > 0.5 / UMM || (elbow.x - d.at.x) * u.x + (elbow.y - d.at.y) * u.y < 0) return null;
    return make('radial', [p, d.at], L('leader_length', r4(Math.hypot(elbow.x - d.at.x, elbow.y - d.at.y) * UMM)), format(), style(), words());
  }
  if (d.kind === 4 && p && q && d.refs.length === 2) return make('leader', [p, q], format((b.get('TEXTFORMAT') ?? '').trim()), style(L('text_frame', 0)), words());
  if (d.kind === 7 && along(d.angle, 0)) { const h = len(b, 'HEIGHT', '100mil') / 2; return make('center', [d.at, { x: d.at.x + h, y: d.at.y }], style()); }
  return null;
}

/** A dimension for KiCad's board: its own object, or its lines, arcs and texts as one group. `as`: which of the two it was. */
export function dimensionNodes(d: PcbDimension, K: (p: Vec2) => P2, layer: string, id: (n: string) => string): { nodes: WNode[]; as: 'own' | 'drawn' } {
  const one = own(d, K, layer, id('dim'));
  if (one) return { nodes: [one], as: 'own' };
  const g = dimensionGeometry(d), out: WNode[] = [], ids: string[] = [];
  const next = () => { const u = id(`d${ids.length}`); ids.push(u); return u; };
  const stroke = (w: number) => L('stroke', L('width', r4(w * UMM)), L('type', bare('solid')));
  for (const l of g.lines) if (l.a.x !== l.b.x || l.a.y !== l.b.y) out.push(L('gr_line', L('start', ...K(l.a)), L('end', ...K(l.b)), stroke(l.w), L('layer', layer), L('uuid', next())));
  for (const a of g.arcs) {
    const at = (deg: number) => K({ x: a.c.x + a.r * Math.cos((deg * Math.PI) / 180), y: a.c.y + a.r * Math.sin((deg * Math.PI) / 180) }), sweep = wrap(a.end - a.start) || 360;
    // (KiCad's arcs run clockwise on the page from start to end: ours counter-clockwise, so end first)
    out.push(L('gr_arc', L('start', ...at(a.start + sweep)), L('mid', ...at(a.start + sweep / 2)), L('end', ...at(a.start)), stroke(a.w), L('layer', layer), L('uuid', next())));
  }
  for (const t of g.texts) {
    const size = r4(t.height * UMM);
    out.push(L('gr_text', t.text, L('at', ...K(t.at), r4(wrap(t.rotation))), L('layer', layer), L('uuid', next()),
      L('effects', L('font', L('size', size, size), L('thickness', r4(t.w * UMM))), L('justify', bare('left'), bare('bottom'), ...(t.mirrored ? [bare('mirror')] : [])))));
  }
  if (out.length > 1) out.push(L('group', 'Dimension', L('uuid', id('group')), L('members', ...[...ids].sort())));
  return { nodes: out, as: 'drawn' };
}

const val = (n: SList | undefined, k: string): string | undefined => { const x = kid(n, k)?.items[0]; return x === undefined || isList(x) ? undefined : String(x); };
const num = (n: SList | undefined, k: string, d = 0): number => { const v = Number(val(n, k)); return Number.isFinite(v) ? v : d; };

/** One of KiCad's dimensions (6 and later) as Konium's; null for one it has no kind for (an older file's, or one of no points). */
export function dimensionOf(n: SList, P: (p: { x: number; y: number }) => Vec2, layer: LayerId, index: number): PcbDimension | null {
  const type = val(n, 'type'), xs = kids(kid(n, 'pts'), 'xy').map((k) => ({ x: Number(k.items[0]), y: Number(k.items[1]) })).filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y));
  const [a, b] = xs; if (!type || !a || !b) return null;
  const unit = (mm: number) => mm / UMM, height = num(n, 'height'), fmt = kid(n, 'format'), st = kid(n, 'style'), tx = kid(n, 'gr_text');
  const p = P(a), q = P(b);
  let d: PcbDimension | null = null;
  const base = { layer, metric: true };
  if (type === 'orthogonal') {
    const upright = num(n, 'orientation') === 1, at = P(upright ? { x: a.x + height, y: a.y } : { x: a.x, y: a.y + height });
    d = newDimension({ ...base, kind: 1, refs: [p, q], at, angle: upright ? 90 : 0 }, index);
  } else if (type === 'aligned') {
    const l = Math.hypot(b.x - a.x, b.y - a.y); if (!l) return null;
    const at = P({ x: a.x - ((b.y - a.y) / l) * height, y: a.y + ((b.x - a.x) / l) * height });
    d = newDimension({ ...base, kind: 1, refs: [p, q], at, angle: (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI }, index);
  } else if (type === 'radial') {
    const r = Math.hypot(q.x - p.x, q.y - p.y) || 1, k = unit(num(n, 'leader_length', 2.54)) / r;
    d = newDimension({ ...base, kind: 3, refs: [p, { x: Math.round(q.x + (q.x - p.x) * k), y: Math.round(q.y + (q.y - p.y) * k) }], at: q, angle: 0 }, index);
  } else if (type === 'leader') {
    d = newDimension({ ...base, kind: 4, refs: [p, q], at: p, angle: 0, text: val(fmt, 'override_value') ?? (tx ? String(tx.items[0] ?? '') : '') }, index);
  } else if (type === 'center') {
    const h = 2 * Math.hypot(q.x - p.x, q.y - p.y);
    d = newDimension({ ...base, kind: 7, refs: [], at: p, angle: 0, height: h }, index);
  }
  if (!d) return null;
  const s = d.bag, F = (mm: number) => formatAltiumLength(Math.round(unit(mm)));
  const w = num(st, 'thickness', 0.1); for (const k of ['LINEWIDTH', 'ARROWLINEWIDTH', 'EXTENSIONLINEWIDTH']) s.set(k, F(w));
  s.set('ARROWSIZE', F(num(st, 'arrow_length', 1.27))); s.set('EXTENSIONPICKGAP', F(num(st, 'extension_offset', 0.5))); s.set('EXTENSIONOFFSET', F(num(st, 'extension_height', 0.58642)));
  const font = kid(kid(tx, 'effects'), 'font'), size = Number(kid(font, 'size')?.items[0]); if (Number.isFinite(size)) s.set('TEXTHEIGHT', F(size));
  s.set('TEXTLINEWIDTH', F(num(font, 'thickness', 0.15))); s.set('TEXTWIDTH', F(num(font, 'thickness', 0.15)));
  if (type !== 'leader' && type !== 'center' && fmt) {
    // (3: as the board's units are set, which the file does not say: millimetres)
    const u = num(fmt, 'units', 2), uf = num(fmt, 'units_format', 1), name = UNITS[u] ?? 'Millimeters', short = { Inches: 'in', Mils: 'mil', Millimeters: 'mm' }[name]!;
    s.set('TEXTDIMENSIONUNIT', name); s.set('TEXTFORMAT', uf === 2 ? `10 (${short})` : uf === 1 ? `10${short}` : '10');
    s.set('TEXTPRECISION', String(Math.min(5, num(fmt, 'precision', 4)))); s.set('TEXTPREFIX', val(fmt, 'prefix') ?? ''); s.set('TEXTSUFFIX', val(fmt, 'suffix') ?? '');
  }
  const out = dimensionFromBag(layoutDimension(dimensionFromBag(s, index)), index);
  // KiCad puts the text where its own rules have it, not always on the line: it stays there
  const words = dimensionGeometry(out).texts[0], ta = kid(tx, 'at');
  if (words && ta && type !== 'center') {
    const c = P({ x: Number(ta.items[0]), y: Number(ta.items[1]) }), deg = Number(ta.items[2] ?? 0) || 0, r = (deg * Math.PI) / 180, half = dimWidth(words.text, words.height) / 2, up = words.height / 2;
    if (Number.isFinite(c.x) && Number.isFinite(c.y)) { out.bag.set('TEXT1X', formatAltiumLength(Math.round(c.x - half * Math.cos(r) + up * Math.sin(r)))); out.bag.set('TEXT1Y', formatAltiumLength(Math.round(c.y - half * Math.sin(r) - up * Math.cos(r)))); out.bag.set('TEXT1ANGLE', String(deg)); }
  }
  out.bag.set('KICADDIM', keepJson(n)); out.bag.set('KICADDIMSIG', dimensionSig(out));
  return out;
}
