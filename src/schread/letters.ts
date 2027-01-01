/**
 * Reads the words that the tracing (trace.ts) sets apart: a small network taught on the lettering of drawing programs, spoilt the way
 * scans spoil it (tests/tools/letters). It runs here, without a connection and without any AI service: a strip of a word goes in, for
 * each place along it comes out how likely each letter is, and the likeliest way through is the word.
 */
import { WEIGHTS } from './letters.data';
import type { Traced, Word } from './trace';

const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') + 'µΩ±°', TALL = 20, HIGH = 32;

/** A strip: 32 rows of numbers, 0 for paper and 1 for ink. */
export interface Strip { width: number; data: Float32Array }
interface Layer { out: number; into: number; kh: number; kw: number; w: Float32Array; b: Float32Array }
let net: Layer[] | null = null;
/** The layers, out of their packing: for each its sizes, then per letter-detector a scale and a shift, then the weights as bytes. */
function layers(): Layer[] {
  if (net) return net; const raw = atob(WEIGHTS), bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0)), v = new DataView(bytes.buffer); let at = 0; const n = v.getUint8(at++), l: Layer[] = [];
  for (let i = 0; i < n; i++) { const out = v.getUint16(at, true), into = v.getUint16(at + 2, true), kh = v.getUint8(at + 4), kw = v.getUint8(at + 5); at += 6; const s = new Float32Array(out), b = new Float32Array(out), w = new Float32Array(out * into * kh * kw), per = into * kh * kw; for (let k = 0; k < out; k++) { s[k] = v.getFloat32(at, true); b[k] = v.getFloat32(at + 4, true); at += 8; } for (let k = 0; k < w.length; k++) w[k] = v.getInt8(at++) * s[Math.floor(k / per)]!; l.push({ out, into, kh, kw, w, b }); }
  return (net = l);
}
interface Maps { c: number; h: number; w: number; d: Float32Array }
/** One layer. The weights of one detector over one map are taken together, in one pass over the map: the loops are the whole cost of reading. */
function conv(x: Maps, l: Layer, pad: number, along = 1, relu = true): Maps {
  const ph = l.kh === 3 ? pad : 0, pw = l.kw === 3 ? along : 0, W = x.w, H = x.h + 2 * ph - l.kh + 1, S = W + 2 * pw, T = x.h + 2 * ph, d = new Float32Array(l.out * H * W), v = l.w; let q = x.d;
  // (a border of nothing round each map, so that no loop has to look for its edges)
  if (ph || pw) { q = new Float32Array(x.c * T * S); for (let c = 0; c < x.c; c++) for (let y = 0; y < x.h; y++) q.set(x.d.subarray((c * x.h + y) * W, (c * x.h + y + 1) * W), (c * T + y + ph) * S + pw); }
  for (let o = 0; o < l.out; o++) { const base = o * H * W; d.fill(l.b[o]!, base, base + H * W);
    for (let i = 0; i < l.into; i++) { const k = (o * l.into + i) * l.kh * l.kw, from = i * T * S;
      if (l.kh === 3 && l.kw === 3) { const a = v[k]!, b = v[k + 1]!, c = v[k + 2]!, e = v[k + 3]!, f = v[k + 4]!, g = v[k + 5]!, m = v[k + 6]!, n = v[k + 7]!, r = v[k + 8]!; for (let y = 0; y < H; y++) { let p = base + y * W, u = from + y * S; for (const end = p + W; p < end; p++, u++) d[p]! += a * q[u]! + b * q[u + 1]! + c * q[u + 2]! + e * q[u + S]! + f * q[u + S + 1]! + g * q[u + S + 2]! + m * q[u + 2 * S]! + n * q[u + 2 * S + 1]! + r * q[u + 2 * S + 2]!; } }
      else if (l.kh === 1 && l.kw === 3) { const a = v[k]!, b = v[k + 1]!, c = v[k + 2]!; for (let y = 0; y < H; y++) { let p = base + y * W, u = from + y * S; for (const end = p + W; p < end; p++, u++) d[p]! += a * q[u]! + b * q[u + along]! + c * q[u + 2 * along]!; } }
      else if (l.kh === 4 && l.kw === 1) { const a = v[k]!, b = v[k + 1]!, c = v[k + 2]!, e = v[k + 3]!; for (let y = 0; y < H; y++) { let p = base + y * W, u = from + y * S; for (const end = p + W; p < end; p++, u++) d[p]! += a * q[u]! + b * q[u + S]! + c * q[u + 2 * S]! + e * q[u + 3 * S]!; } }
      else for (let ky = 0; ky < l.kh; ky++) for (let kx = 0; kx < l.kw; kx++) { const w = v[k + ky * l.kw + kx]!; for (let y = 0; y < H; y++) { let p = base + y * W, u = from + (y + ky) * S + kx; for (const end = p + W; p < end; p++, u++) d[p]! += w * q[u]!; } } } }
  if (relu) for (let k = 0; k < d.length; k++) if (d[k]! < 0) d[k] = 0; return { c: l.out, h: H, w: W, d };
}
function pool(x: Maps, wide: boolean): Maps {
  const h = x.h >> 1, w = wide ? x.w >> 1 : x.w, d = new Float32Array(x.c * h * w); for (let c = 0; c < x.c; c++) for (let y = 0; y < h; y++) for (let k = 0; k < w; k++) { const p = (c * x.h + 2 * y) * x.w, q = p + x.w; d[(c * h + y) * w + k] = wide ? Math.max(x.d[p + 2 * k]!, x.d[p + 2 * k + 1]!, x.d[q + 2 * k]!, x.d[q + 2 * k + 1]!) : Math.max(x.d[p + k]!, x.d[q + k]!); } return { c: x.c, h, w, d };
}

/** What the network says at each place along a strip: logarithms of how likely each letter is (0 is none). */
export function look(s: Strip): { steps: number; letters: number; p: Float32Array } {
  const [a, b, c, d, e, r1, r2, r3, o] = layers() as [Layer, Layer, Layer, Layer, Layer, Layer, Layer, Layer, Layer]; let x: Maps = { c: 1, h: HIGH, w: s.width, d: s.data };
  x = pool(conv(x, a, 1), true); x = pool(conv(x, b, 1), false); x = pool(conv(x, c, 1), false); x = conv(x, d, 1); x = conv(x, e, 0);
  for (const [l, k] of [[r1, 1], [r2, 2], [r3, 4]] as const) { const y = conv(x, l, 0, k, false); for (let i = 0; i < y.d.length; i++) y.d[i] = Math.max(0, y.d[i]! + x.d[i]!); x = y; }
  const y = conv(x, o, 0, 1, false), p = new Float32Array(y.w * y.c); for (let t = 0; t < y.w; t++) { let m = -Infinity, sum = 0; for (let k = 0; k < y.c; k++) m = Math.max(m, y.d[k * y.w + t]!); for (let k = 0; k < y.c; k++) sum += Math.exp(y.d[k * y.w + t]! - m); const l = m + Math.log(sum); for (let k = 0; k < y.c; k++) p[t * y.c + k] = y.d[k * y.w + t]! - l; }
  return { steps: y.w, letters: y.c, p };
}

export interface Read { text: string; /** How likely it is, of 1. */ sure: number }
const add = (a: number, b: number) => (a === -Infinity ? b : b === -Infinity ? a : a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));
/** The likeliest readings of a strip, the best first. */
export function readings(s: Strip, keep = 8): Read[] {
  const { steps, letters, p } = look(s); let beams = new Map<string, [number, number]>([['', [0, -Infinity]]]);
  for (let t = 0; t < steps; t++) { const at = t * letters, best: number[] = []; for (let k = 1; k < letters; k++) if (p[at + k]! > -7) best.push(k); const none = p[at]!, next = new Map<string, [number, number]>(), put = (key: string, i: 0 | 1, v: number) => { const e = next.get(key); if (e) e[i] = add(e[i], v); else next.set(key, i ? [-Infinity, v] : [v, -Infinity]); };
    for (const [key, [pb, pn]] of beams) { const all = add(pb, pn); put(key, 0, all + none); const last = key.charCodeAt(key.length - 1); for (const k of best) { const c = CHARS[k - 1]!, v = p[at + k]!; if (key && c.charCodeAt(0) === last) { put(key, 1, pn + v); put(key + c, 1, pb + v); } else put(key + c, 1, all + v); } }
    beams = new Map([...next].sort((a, b) => add(b[1][0], b[1][1]) - add(a[1][0], a[1][1])).slice(0, keep)); }
  return [...beams].map(([text, [a, b]]) => ({ text: text.trim(), sure: Math.exp(add(a, b)) })).filter((r, i, l) => l.findIndex((x) => x.text === r.text) === i);
}

/** The strip of a word: cut out of the levelled picture with nothing else on it, turned to read from left to right, its letters 20 high. */
export function stripOf(t: Traced, o: Word): Strip {
  const { width: W, height: H, data } = t.grey, up = o.angle === 90, z = TALL / t.tall, len = (up ? o.y1 - o.y0 : o.x1 - o.x0) + 1, mid = up ? (o.x0 + o.x1) / 2 : (o.y0 + o.y1) / 2, edge = 0.32 * t.tall, w = Math.max(8, Math.ceil((len + 2 * edge) * z / 2) * 2), d = new Float32Array(w * HIGH), n = Math.max(1, Math.round(1 / z));
  const g = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H || (!o.touches && t.others?.[y * W + x]) ? 255 : data[y * W + x]!), soft = (x: number, y: number) => { const x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0; return (g(x0, y0) * (1 - a) + g(x0 + 1, y0) * a) * (1 - b) + (g(x0, y0 + 1) * (1 - a) + g(x0 + 1, y0 + 1) * a) * b; };
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < w; x++) { let sum = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = (x + (i + 0.5) / n) / z - edge, v = (y + (j + 0.5) / n - HIGH / 2) / z; sum += up ? soft(mid + v, o.y1 + 0.5 - u) : soft(o.x0 - 0.5 + u, mid + v); } d[y * w + x] = sum / n / n; }
  for (const q of o.under ?? []) { const a = up ? o.y1 - q.to : q.from - o.x0, b = up ? o.y1 - q.from : q.to - o.x0, y0 = Math.round((q.at - mid) * z + HIGH / 2 - 0.5), th = Math.max(1, Math.round(t.line * z)); let ink = 255; for (const v of d) ink = Math.min(ink, v); for (let y = y0; y < Math.min(HIGH, y0 + th); y++) for (let x = Math.max(0, Math.round((a + edge) * z)); x < Math.min(w, (b + edge) * z); x++) d[y * w + x] = ink; }
  const l = Array.from(d).sort((a, b) => a - b), hi = l[Math.floor(0.85 * (l.length - 1))]!, lo = l[Math.floor(0.015 * (l.length - 1))]!, r = Math.max(18, hi - lo); for (let i = 0; i < d.length; i++) d[i] = Math.max(0, Math.min(1.2, (hi - d[i]!) / r)); return { width: w, data: d };
}

/* What words on a schematic look like: a reading that is a designator, a value or a common name of a pin is likelier than one that is none. */
const USUAL: [RegExp, number][] = [
  [/^(?:R|C|L|D|Q|U|J|P|X|Y|F|K|T|M|S|IC|FB|TP|PP|SW|CN|LED|JP|RN|CR|DS|BT|MH|FL|RV|VR|TR|ZD|FID|RP|CP|TVS|SK|PL|XTAL)[1-9]\d{0,3}[A-D]?$/, 1.6], [/^[1-9]\d{0,2}$/, 1.2], [/^[A-HJ-NPRTUVWY][1-9]\d?$/, 0.9],
  [/^(?:\d{1,3}(?:\.\d{1,2})?|0\.\d{1,3}) ?(?:[kKMmRrGΩ]|kr|Kr|kΩ|MΩ|mr|[unpµm]?[FH]|[unp]|[mkµ]?[VAW]|[kM]?Hz|%)$/, 1.8], [/^\d[kKMRrnup]\d{1,2}$/, 1.2], [/^(?:0201|0402|0603|0805|1206|1210|DN[FPI]|NC|NF)$/, 1.5],
  [/^[+-]?(?:\d{1,2}V\d?|\d\.\dV|P\d{1,2}V\d|V(?:CC|DD|SS|EE|IN|OUT|BUS|BAT|REF|IO)[A-Z0-9]?|[A-Z]?GND[A-Z0-9]?|(?:[A-Z]{2,5}_)?0V(?:_[A-Z]+)?)$/, 1.6],
  [/^(?:EN|CE|CS|OE|RE|DE|DI|DO|RO|TE|DIN|DOUT|SDA|SCL|SCK|CLK|MOSI|MISO|TX|RX|TXD|RXD|RST|RESET|NRST|INT|IRQ|WP|HOLD|SW|FB|BOOT|TDI|TDO|TMS|TCK|TRST|SWDIO|SWCLK|IN|OUT|ON|OFF|A|B|Y|Z|G|K|E|VL)$/, 1.2],
];
/** A nought in the middle of a word of letters. */
const BETWEEN = /[A-Z]{2}0[A-Z]|[A-Z]0[A-Z]{2}/;
const likely = (t: string): number => (BETWEEN.test(t) ? -0.9 : 0) + (/^[A-Z0-9]{2,}_[A-Z0-9_]+$/.test(t) ? 0.7 * Math.max(0, ...USUAL.slice(3).map(([r, v]) => (r.test(t.split('_').pop()!) ? v : 0))) : 0) + USUAL.reduce((m, [r, v]) => (r.test(t) ? Math.max(m, v) : m), 0) - (/[^\w .,+\-/%#()=;:&*°µΩ±\[\]]/.test(t) ? 1.2 : 0) - (t.length === 1 && !/[\w+-]/.test(t) ? 1.5 : 0);
/** A word of small letters with a large one in its middle that looks the same small: the small one is meant (PrOgramming). */
const evened = (t: string): string => t.replace(/^(\d{1,3}) (\d{1,2})( ?[kMRnupµm]?[FHΩ]?)$/, '$1.$2$3').replace(/\bO(?=x[0-9A-Fa-f]{2})/g, '0').replace(/[A-Za-z]{4,}/g, (w) => { const small = w.replace(/[^a-z]/g, '').length, odd = w.slice(1).replace(/[^COSVWXZKI]/g, '').length, big = w.slice(1).replace(/[^A-Z]/g, '').length; return big && odd === big && small >= 2 * odd && small > 2 ? w[0]! + w.slice(1).replace(/[COSVWXZK]/g, (c) => c.toLowerCase()).replace(/I/g, 'l') : w; }).replace(/[A-Za-z|]{3,}/g, (w) => w.replace(/(?<=[a-z]l?)[I|]/g, 'l').replace(/(?<=[a-z]l)[I|]/g, 'l'));
/** Whether two words look the same: letters and figures of one shape taken for each other (O and 0, 1 and I, = and a blot), and one more or less of them, not in the number a name ends with. */
const shape = (t: string): string => t.replace(/[ODQ]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/[*°"~\-]/g, '=');
const alike = (a: string, b: string): boolean => { const x = shape(a), y = shape(b); if (x === y) return true; const [l, s] = x.length > y.length ? [x, y] : [y, x]; if (l.length !== s.length + 1) return false; let i = 0; while (i < s.length && l[i] === s[i]) i++; return i > 0 && l.slice(i + 1) === s.slice(i) && !/^\d+$/.test((x.length > y.length ? a : b).slice(i)); };
/** Which reading of each word of a page is meant: by how likely each is, by what words on schematics look like, and by the page's other words (what stands there twenty times, surely read, is what a poor one of them says too). */
export function settle(given: Read[][]): Read[] {
  // (a small v, w, x … is as tall as the word when it stands for a large one: both are kept in mind)
  const all = given.map((l) => { const out = [...l], add = (t: string, sure: number) => { const e = out.find((x) => x.text === t); if (!e) out.push({ text: t, sure }); else if (e.sure < sure) out[out.indexOf(e)] = { text: t, sure }; };
    for (const r of l) { const t = r.text.replace(/[cosvwxz]/g, (c) => c.toUpperCase()); if (t !== r.text && /^[A-Z0-9_.+-]+$/.test(t)) add(t, 0.5 * r.sure); if (BETWEEN.test(r.text)) add(r.text.replace(/(?<=[A-Z])0(?=[A-Z])/g, 'O'), 0.7 * r.sure); if (/^[A-Z0-9_.+\-/ ]+$/.test(r.text) && r.text.includes(' ') && /\d/.test(r.text)) add(r.text.replace(/ /g, ''), 0.4 * r.sure); } return out; });
  // A long name with one letter too many or too few beside one that stands here three times and more (another letter in its place may well be another name)
  { const seen = new Map<string, number>(); for (const l of given) if (l[0] && l[0].text.length > 7 && l[0].sure > 0.5) seen.set(l[0].text, (seen.get(l[0].text) ?? 0) + 1); const often = [...seen].filter(([, n]) => n > 2).map(([t]) => t), less = (a: string, b: string) => { let i = 0; while (i < b.length && a[i] === b[i]) i++; return a.slice(i + 1) === b.slice(i); };
    for (const l of all) { const t = l[0]?.text ?? ''; if (t.length > 6) for (const o of often) if (!l.some((x) => x.text === o) && ((t.length === o.length + 1 && less(t, o)) || (t.length === o.length - 1 && less(o, t)))) l.push({ text: o, sure: 0.15 * l[0]!.sure }); } }
  // A longer name that several poor words could all be is likely what they all say
  const share = new Map<string, { n: number; sum: number }>(); for (const l of all) for (const r of l) if (r.text.length > 5 && r.sure > 0.01) { const e = share.get(r.text) ?? { n: 0, sum: 0 }; e.n++; e.sum += r.sure; share.set(r.text, e); }
  const joint = (t: string): number => { const e = share.get(t); return e && e.n > 1 ? 0.9 * Math.min(3, e.n - 1) + 0.6 * Math.log1p(e.sum) : 0; };
  const many = new Map<string, number>(); for (const l of all) { const b = l[0]; if (b && b.text.length > 1) many.set(b.text, (many.get(b.text) ?? 0) + b.sure); }
  const weigh = (l: Read[], own: boolean): Read[] => { const m = l.map((r) => ({ r, v: Math.log(Math.max(1e-9, r.sure)) + likely(r.text) + joint(r.text) + (r.text.length > 1 ? 1.1 * Math.log1p(Math.max(0, (many.get(r.text) ?? 0) - (own && r === l[0] ? r.sure : 0))) : 0) })).sort((a, b) => b.v - a.v), sum = m.reduce((s, x) => s + Math.exp(x.v), 0) + 0.12 * Math.max(...l.map((r) => r.sure), 1e-9) + 1e-9; return m.map((x) => ({ text: x.r.text, sure: Math.exp(x.v) / sum })); };
  const first = all.map((l) => weigh(l, true)); many.clear(); for (const l of first) { const b = l[0]; if (b && b.text.length > 1 && b.sure > 0.5) many.set(b.text, (many.get(b.text) ?? 0) + b.sure); }
  // A poor word that looks like one standing here three times and more, or a name whose stem looks like that of three others (BUS_A, BUS_B, BUS_C), is likely that
  { const tops = first.map((l) => l[0]).filter((r): r is Read => !!r && r.text.length > 5), count = (of: (t: string) => string) => { const m = new Map<string, { n: number; sum: number }>(); for (const r of tops) { const k = of(r.text); if (k.length < 5) continue; const e = m.get(k) ?? { n: 0, sum: 0 }; e.n++; e.sum += r.sure; m.set(k, e); }
      // (those of one shape count together, under the name that most of them have)
      const by = new Map<string, { t: string; most: number; n: number; sum: number }>(); for (const [t, e] of m) { const k = shape(t), g = by.get(k) ?? { t, most: 0, n: 0, sum: 0 }; if (e.sum > g.most) { g.most = e.sum; g.t = t; } g.n += e.n; g.sum += e.sum; by.set(k, g); } return [...by.values()].filter((g) => g.n > 2 && g.sum > 0.9).sort((x, y) => y.sum - x.sum).map((g) => [g.t, g] as const); }, words = count((t) => t), stems = count((t) => (/^[A-Z0-9]{5,}_/.test(t) ? t.slice(0, t.indexOf('_')) : ''));
    all.forEach((l, i) => { const b = first[i]![0], own = l[0]?.sure ?? 0; if (!b || own > 0.62 || b.text.length < 5) return; const put = (t: string, e: { sum: number }) => { const was = l.find((x) => x.text === t), sure = Math.min(0.9, own * (0.6 + 0.5 * Math.min(4, e.sum))); if (!was) l.push({ text: t, sure }); else if (was.sure < sure) was.sure = sure; };
      for (const [t, e] of words) if (t !== b.text && alike(b.text, t)) { put(t, e); break; }
      const cut = /^([A-Z0-9]{4,})(_.*)?$/.exec(b.text); if (cut) for (const [t, e] of stems) { if (t === cut[1]) break; if (alike(cut[1]!, t)) { put(t + (cut[2] ?? ''), e); break; } } }); }
  return all.map((l) => { const b = weigh(l, true)[0]; return b ? { text: evened(b.text), sure: b.sure } : { text: '', sure: 0 }; });
}
