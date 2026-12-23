/**
 * Schematics of gEDA and Lepton EDA as SchDocs. Parts of one reference are one component: a slot of a
 * package is a unit of it, and so is each of several symbols that share a reference. A part with no
 * reference and one pin on a named net (net=GND:1) is a power port; the nets a part's pins are on without
 * being drawn (net=Vcc:14) are hidden pins. A part with a schematic of its own (source=) is a sheet symbol.
 */
import { PropertyBag } from '../altium/props';
import { joinSchRecords } from '../altium/framing';
import { writeSchLib } from '../altium/schlib';
import { cfbPut, newEntry, writeCfb } from '../cfb/cfb';
import { storageStream } from '../altium/schdoc';
import { SR } from '../../model/sch';
import { toBgr } from '../../model/common';
import { uniqueId } from '../../model/schEdit';
import { count } from '../../core/words';
import { COL, Fonts, Records, base64Bytes, lengthKeys, orientOf, radius, type Props } from '../kicad/schematic';
import { uniqueIdFor } from '../kicad/board';
import { joinPoints, key, onLine, runs, tidy, type Pt } from '../schWires';
import { attrOf, barredText, turned, type GDrawing, type GObject, type GPart, type GPin, type GText } from './read';
import { attribute, draw, generalSymbol } from './symbols';

export interface GedaSource {
  /** A schematic by its file's name. */
  sheet(name: string): GObject[] | undefined;
  /** A symbol by its file's name. */
  symbol(name: string): GObject[] | undefined;
  /** Its settings leave names as they are in blocks' schematics too: a name is one net over all sheets. */
  flatNames?: boolean;
}
export interface GedaResult {
  sheets: { name: string; bytes: Uint8Array }[];
  library: Uint8Array;
  /** Net Identifier Scope: 2 hierarchical, 3 global. */
  scope: number;
  warnings: string[]; notes: string[];
  /** The nets by their pins (R1-1) over the root sheets, as the file joins them. */
  expected: Set<string>[];
  /** Reference → footprint. */
  footprints: Map<string, string>;
  stats: { sheets: number; parts: number; symbols: number };
}

/** A thousandth of an inch → the sheet's units (10 mil). */
const K = 1 / 10;
/** Lettering: ten points there have capitals of 131 thou, a point here 5. */
const mm = (size: number): number => size * 2.6 * 0.127;
const baseOf = (f: string): string => f.split(/[\\/]/).pop()!.replace(/\.(sym|sch)$/i, '');
const up = (s: string): string => s.trim().toUpperCase();
const ZERO: Pt = { x: 0, y: 0 };

interface Pose { at: Pt; angle: number; mirror: boolean }
const HERE: Pose = { at: ZERO, angle: 0, mirror: false };
const put = (p: Pose, q: Pt): Pt => { const t = turned(q, p.angle, p.mirror); return { x: p.at.x + t.x, y: p.at.y + t.y }; };

/** How a text stands: its turn and corner as the desktop software has them, never upside down. */
function lookOf(t: { angle: number; align: number }, p: Pose = HERE): Props {
  let along = Math.floor(t.align / 3), above = t.align % 3, a = ((p.mirror ? 180 - t.angle : t.angle) + p.angle) % 360;
  if (p.mirror) { a = (((180 - a + 2 * p.angle) % 360) + 360) % 360; along = 2 - along; }
  if (a === 180 || a === 270) { a -= 180; along = 2 - along; above = 2 - above; }
  return { ORIENTATION: a === 90 ? 1 : 0, JUSTIFICATION: above * 3 + along };
}
const attrsOf = (list: GText[]): Map<string, { value: string; text: GText }[]> => {
  const out = new Map<string, { value: string; text: GText }[]>();
  for (const text of list) { const a = attrOf(text); if (a) out.set(a.name, [...(out.get(a.name) ?? []), { value: a.value, text }]); }
  return out;
};
const one = (m: Map<string, { value: string }[]>, n: string): string => m.get(n)?.[0]?.value ?? '';

/** A part with all that is said of it: on the sheet first, then in its symbol. */
interface Part { part: GPart; pose: Pose; objects: GObject[]; pins: GPin[]; own: Map<string, { value: string; text: GText }[]>; its: Map<string, { value: string; text: GText }[]>; ref: string; kind: 'part' | 'power' | 'drawing' | 'block' | 'port' | 'nc'; numbers: string[]; /** Pin number → net, as net= has it. */ nets: Map<string, string>; guessed: boolean }

export function convertGeda(pages: { name: string; objects: GObject[] }[], stem: string, from: GedaSource, footprintLib?: string): GedaResult {
  const warnings: string[] = [], notes: string[] = [], unkept = new Set<string>(), images = new Map<Records, { name: string; bytes: Uint8Array }[]>(), once = (l: string[], w: string): void => { if (!l.includes(w)) l.push(w); };
  const byItsName = new Set<string>(), guessed = new Set<string>(), noSource = new Set<string>();

  /* ── the parts of a sheet ── */
  const symbolOf = (p: GPart): GObject[] | null => p.own ?? from.symbol(p.symbol.replace(/^EMBEDDED/, '')) ?? generalSymbol(p.symbol);
  const sourcesOf = (p: Part): string[] => [...(p.own.get('source') ?? []), ...(p.own.has('source') ? [] : p.its.get('source') ?? [])].flatMap((x) => x.value.split(',')).map((x) => x.trim()).filter(Boolean);
  const partsOf = (objects: GObject[]): Part[] => {
    const list = objects.filter((o): o is GPart => o.kind === 'part'), found = new Map(list.map((p) => [p, symbolOf(p)])), box = guess(objects, list, found);
    return list.map((part): Part => {
      const symbol = found.get(part) ?? box.get(part) ?? [], own = attrsOf(part.attrs), its = attrsOf(symbol.filter((o): o is GText => o.kind === 'text'));
      const get = (n: string): string => one(own, n) || one(its, n), pins = symbol.filter((o): o is GPin => o.kind === 'pin').map((p) => (p.old ? outward(p, symbol) : p));
      const ref = one(own, 'refdes'), slot = Number(get('slot')) || 0, lists = new Map([...(its.get('slotdef') ?? []), ...(own.get('slotdef') ?? [])].map((d): [number, string[]] => { const [n, l] = d.value.split(':'); return [Number(n), (l ?? '').split(',').map((x) => x.trim())]; }));
      const mine = lists.get(slot);
      const numbers = pins.map((p, i) => { const a = attrsOf(p.attrs), seq = Number(one(a, 'pinseq')); return (mine && seq > 0 ? mine[seq - 1] : '') || one(a, 'pinnumber') || String(i + 1); });
      const nets = new Map<string, string>();
      for (const n of [...(its.get('net') ?? []), ...(own.get('net') ?? [])]) { const k = n.value.lastIndexOf(':'); if (k > 0) for (const q of n.value.slice(k + 1).split(',')) nets.set(q.trim(), n.value.slice(0, k)); }
      const p: Part = { part, pose: { at: part.at, angle: part.angle, mirror: part.mirror }, objects: symbol, pins, own, its, ref, kind: 'part', numbers, nets, guessed: box.has(part) };
      if (/^nc-(top|left|right|bottom)-1\.sym$/i.test(part.symbol)) p.kind = 'nc';
      else if (get('graphical') === '1' || (!pins.length && !ref)) p.kind = 'drawing';
      else if (!ref && pins.length === 1 && nets.size) p.kind = 'power';
      else if (sourcesOf(p).some((f) => from.sheet(f))) p.kind = 'block';
      else for (const f of sourcesOf(p)) noSource.add(f);
      if (p.guessed && p.kind !== 'power' && p.kind !== 'drawing') guessed.add(baseOf(part.symbol));
      if (p.guessed && p.kind === 'power') byItsName.add([...nets.values()][0]!);
      return p;
    });
  };
  /** A symbol that is not here: a box with a pin where each net ends near it. */
  function guess(objects: GObject[], list: GPart[], found: Map<GPart, GObject[] | null>): Map<GPart, GObject[]> {
    const out = new Map<GPart, GObject[]>(), unknown = list.filter((p) => !found.get(p));
    if (!unknown.length) return out;
    const wires = tidy(objects.flatMap((o): [Pt, Pt][] => (o.kind === 'net' ? [[o.a, o.b]] : []))), taken = new Set(list.flatMap((p) => (found.get(p) ?? []).flatMap((o) => (o.kind === 'pin' ? [key(put({ at: p.at, angle: p.angle, mirror: p.mirror }, o.at))] : []))));
    const near = new Map<GPart, Pt[]>(unknown.map((p) => [p, []]));
    // A frame is a drawing; a supply's symbol says its net by its own name (Vss.sym, gnd-3.sym, 5V-plus-2.sym)
    const local = (p: GPart, q: Pt): Pt => { const r = turned({ x: q.x - p.at.x, y: q.y - p.at.y }, -p.angle, false); return { x: p.mirror ? -r.x : r.x, y: r.y }; };
    for (const p of unknown) {
      const n = baseOf(p.symbol).replace(/^EMBEDDED/, '').replace(/-\d+$/, ''), refs = attrsOf(p.attrs).has('refdes'), volts = /^([+-]?)([\d.]+V|V(?:cc|dd|ee|ss|bat)\w*)(?:-(plus|minus))?$/i.exec(n), net = refs ? '' : /^(gnd|ground)/i.test(n) ? 'GND' : volts ? `${volts[3] ? (/minus/i.test(volts[3]) ? '-' : /^\d/.test(volts[2]!) ? '+' : '') : volts[1]}${volts[2]}` : '';
      if (!refs && /title/i.test(n)) { out.set(p, [attribute('graphical=1')]); near.delete(p); continue; }
      if (!net) continue;
      const far = (q: Pt): number => Math.hypot(q.x - p.at.x, q.y - p.at.y), e = wires.flat().filter((q) => !taken.has(key(q)) && far(q) <= 450).sort((a, b) => far(a) - far(b))[0];
      if (!e) continue;
      const q = local(p, e), y = q.y + (net === 'GND' || /^-|^V(ee|ss)/i.test(net) ? -200 : 200);
      taken.add(key(e)); near.delete(p);
      out.set(p, [...draw(`M${q.x - 150},${y} L${q.x + 150},${y}`), { kind: 'pin', at: q, inner: { x: q.x, y }, bus: false, old: false, attrs: [attribute('pinnumber=1', q), attribute('pinseq=1')] }, attribute(`net=${net}:1`)]);
    }
    for (const w of wires) for (const e of w) {
      if (taken.has(key(e)) || wires.some((x) => x !== w && onLine(e, x[0], x[1]))) continue;
      // (a part's references stand near it: its own place is a corner of it)
      const d = (p: GPart) => { const c = p.attrs.filter((a) => a.visible).map((a) => a.at).concat(p.at); return Math.min(...c.map((q) => Math.hypot(q.x - e.x, q.y - e.y))); }, p = [...near.keys()].sort((a, b) => d(a) - d(b))[0];
      if (p && d(p) <= 3000) near.get(p)!.push(e);
    }
    // (a net that has a name and ends in the open: its nearer end is the part's)
    const named = objects.flatMap((o) => (o.kind === 'net' && attrsOf(o.attrs).has('netname') ? [[key(o.a), key(o.b)]] : []));
    for (const [p, l] of near) near.set(p, l.filter((q) => { const o = named.find((n) => n.includes(key(q)))?.find((k) => k !== key(q)), other = l.find((r) => key(r) === o); return !other || Math.hypot(q.x - p.at.x, q.y - p.at.y) <= Math.hypot(other.x - p.at.x, other.y - p.at.y); }));
    for (const [p, ends] of near) {
      const at = ends.map((q) => local(p, q));
      if (!at.length) { out.set(p, [{ kind: 'box', at: ZERO, w: 600, h: 400, width: 0, dash: 0, fill: 1 }]); continue; }
      const xs = at.map((q) => q.x), ys = at.map((q) => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), wide = x1 - x0 >= 600, tall = y1 - y0 >= 600 && !wide;
      const a = { x: wide ? x0 + 200 : x0 - (tall ? 200 : 0), y: tall ? y0 + 200 : y0 - 200 }, b = { x: wide ? x1 - 200 : x1 + (tall ? 200 : 600), y: tall ? y1 - 200 : y1 + 200 };
      out.set(p, [{ kind: 'box', at: a, w: Math.max(200, b.x - a.x), h: Math.max(200, b.y - a.y), width: 0, dash: 0, fill: 1 }, ...at.map((q, k): GPin => ({
        kind: 'pin', at: q, inner: tall ? { x: q.x, y: q.y === y0 ? a.y : q.y === y1 ? b.y : q.y } : { x: q.x <= a.x ? a.x : q.x >= b.x ? b.x : q.x, y: q.y }, bus: false, old: false, attrs: [attribute(`pinnumber=${k + 1}`, q, true), attribute(`pinseq=${k + 1}`)],
      }))]);
    }
    return out;
  }

  /* ── the sheets: the roots, and one for each schematic a part names ── */
  const files: { file: string; name: string; objects: GObject[]; parts: Part[]; inside: boolean }[] = [], byName = new Map<string, number>();
  const take = (name: string, objects: GObject[], inside: boolean): void => {
    let file = `${pages.length === 1 && !inside ? stem : baseOf(name)}.SchDoc`;
    for (let k = 2; files.some((f) => f.file.toLowerCase() === file.toLowerCase()); k++) file = `${baseOf(name)} ${k}.SchDoc`;
    byName.set(baseOf(name).toLowerCase(), files.length);
    files.push({ file, name, objects, parts: partsOf(objects), inside });
  };
  for (const p of pages) take(p.name, p.objects, false);
  for (let i = 0; i < files.length; i++) for (const p of files[i]!.parts) if (p.kind === 'block') for (const f of sourcesOf(p)) { const o = from.sheet(f); if (o && !byName.has(baseOf(f).toLowerCase())) take(f, o, true); }
  const hier = files.some((f) => f.inside), scope = hier ? 2 : 3;
  // In a block's schematic the part whose reference is the name of the block's pin is that pin
  for (const f of files) for (const b of f.parts) if (b.kind === 'block') {
    const names = new Set(b.pins.map((p) => up(one(attrsOf(p.attrs), 'pinlabel'))));
    for (const s of sourcesOf(b)) { const inner = files[byName.get(baseOf(s).toLowerCase())!]; if (inner?.inside) for (const p of inner.parts) if (p.kind === 'part' && p.pins.length === 1 && names.has(up(p.ref))) p.kind = 'port'; }
  }

  /* ── parts of one reference: the units of one component ── */
  interface Unit { symbol: string; objects: GObject[]; pins: GPin[]; numbers: string[] }
  interface LibPart { ref: string; units: Unit[]; hidden: [string, string][]; prefix: string; footprints: Set<string>; description: string }
  const lib = new Map<string, LibPart>(), refs = new Set<string>(), libOf = new Map<Part, { lp: LibPart; unit: number }>();
  const slotsOf = (p: Part): Map<number, string[]> => new Map([...(p.its.get('slotdef') ?? []), ...(p.own.get('slotdef') ?? [])].map((d): [number, string[]] => { const [n, l] = d.value.split(':'); return [Number(n), (l ?? '').split(',').map((x) => x.trim())]; }));
  for (const f of files) {
    const groups = new Map<string, Part[]>();
    f.parts.forEach((p, i) => { if (p.kind === 'part') { const k = p.ref && !p.ref.endsWith('?') ? up(p.ref) : `?${i}`; groups.set(k, [...(groups.get(k) ?? []), p]); } });
    for (const list of groups.values()) {
      const units: Unit[] = [], at = new Map<Part, number>();
      const slotted = list.filter((p) => { const n = Number(one(p.own, 'numslots') || one(p.its, 'numslots')); return n > 1 && slotsOf(p).size > 1; });
      const s0 = slotted[0];
      // (every slot of a package, drawn or not: the symbol with that slot's numbers)
      if (s0) for (const [n, l] of [...slotsOf(s0)].sort((a, b) => a[0] - b[0])) units[n - 1] = { symbol: s0.part.symbol, objects: s0.objects, pins: s0.pins, numbers: s0.pins.map((p, i) => l[Number(one(attrsOf(p.attrs), 'pinseq')) - 1] || s0.numbers[i]!) };
      for (let i = 0; i < units.length; i++) units[i] ??= { symbol: '', objects: [], pins: [], numbers: [] };
      for (const p of list) {
        const n = Number(one(p.own, 'slot') || one(p.its, 'slot'));
        if (slotted.includes(p) && n > 0 && units[n - 1]) { units[n - 1] = { symbol: p.part.symbol, objects: p.objects, pins: p.pins, numbers: p.numbers }; at.set(p, n - 1); continue; }
        const same = units.findIndex((u, k) => u.symbol === p.part.symbol && u.numbers.join() === p.numbers.join() && !(s0 && k < slotsOf(s0).size));
        if (same >= 0) { at.set(p, same); continue; }
        units.push({ symbol: p.part.symbol, objects: p.objects, pins: p.pins, numbers: p.numbers });
        at.set(p, units.length - 1);
      }
      // A gate that is not drawn but has its pins on nets by name (net=GND:9): hidden pins, as a package's supplies are
      const nets = new Set(list.flatMap((p) => [...p.nets.keys()])), used = new Set(at.values());
      units.forEach((u, i) => { if (!used.has(i) && u.numbers.some((n) => nets.has(n))) units[i] = { ...u, pins: u.pins.filter((_, k) => !nets.has(u.numbers[k]!)), numbers: u.numbers.filter((n) => !nets.has(n)) }; });
      const drawn = new Set(units.flatMap((u) => u.numbers)), hidden = [...new Map(list.flatMap((p) => [...p.nets])).entries()].filter(([n]) => !drawn.has(n));
      const k = JSON.stringify([units.map((u) => [u.symbol, u.numbers, u.objects.length]), hidden]);
      let lp = lib.get(k);
      if (!lp) {
        const want = baseOf(list[0]!.part.symbol.replace(/^EMBEDDED/, '')) || 'Part';
        let ref = want;
        for (let n = 2; refs.has(up(ref)); n++) ref = `${want}_${n}`;
        refs.add(up(ref));
        lp = { ref, units, hidden, prefix: /^[A-Za-z]+/.exec(list[0]!.ref || one(list[0]!.its, 'refdes'))?.[0] ?? 'U', footprints: new Set(), description: one(list[0]!.its, 'description') || one(list[0]!.its, 'device') };
        lib.set(k, lp);
      }
      for (const p of list) libOf.set(p, { lp, unit: at.get(p)! });
    }
  }

  /* ── drawing ── */
  const ink = { line: COL.body, text: COL.body }, graphic = { line: COL.graphic, text: COL.graphic };
  const sketch = (rr: Records, o: GDrawing | GText, P: (q: Pt) => Pt, pose: Pose, own: Props, fonts: Fonts | null, c: { line: number; text: number }, body = false): void => {
    const Q = (q: Pt) => P(put(pose, q)), k = 'width' in o && 'dash' in o ? { ...own, LINEWIDTH: o.width >= 30 ? 3 : o.width >= 20 ? 2 : 1, COLOR: c.line, ...(o.dash ? { LINESTYLE: o.dash === 1 ? 2 : o.dash === 2 ? 1 : 3 } : {}) } : own;
    switch (o.kind) {
      case 'line': rr.points({ RECORD: SR.POLYLINE, ...k }, [Q(o.a), Q(o.b)]); break;
      case 'box': { const a = Q(o.at), b = Q({ x: o.at.x + o.w, y: o.at.y + o.h }), solid = body || o.fill > 0; rr.add({ RECORD: SR.RECTANGLE, ...k, AREACOLOR: COL.fill, ISSOLID: solid, TRANSPARENT: solid ? undefined : true }, { LOCATION: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, CORNER: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) } }); break; }
      case 'circle': rr.add({ RECORD: SR.ELLIPSE, ...k, AREACOLOR: o.fill ? c.line : COL.fill, ISSOLID: o.fill > 0, TRANSPARENT: o.fill > 0 ? undefined : true, ...radius('RADIUS', o.r * K), ...radius('SECONDARYRADIUS', o.r * K) }, { LOCATION: Q(o.at) }); break;
      case 'arc': {
        const a0 = o.sweep < 0 ? o.start + o.sweep : o.start, w = Math.min(360, Math.abs(o.sweep)), norm = (v: number) => ((v % 360) + 360) % 360, s = pose.mirror ? norm(180 - a0 - w + pose.angle) : norm(a0 + pose.angle);
        rr.add({ RECORD: SR.ARC, ...k, ...radius('RADIUS', o.r * K), STARTANGLE: s, ENDANGLE: w >= 360 ? s + 360 : norm(s + w) }, { LOCATION: Q(o.at) });
        break;
      }
      case 'path': for (const l of pathLines(o.path)) { if (l.closed && o.fill) rr.points({ RECORD: SR.POLYGON, ...k, AREACOLOR: l.pts.length === 3 && sizeOf(l.pts) < 20_000 ? c.line : COL.fill, ISSOLID: true }, l.pts.map(Q)); else rr.points({ RECORD: SR.POLYLINE, ...k }, (l.closed ? [...l.pts, l.pts[0]!] : l.pts).map(Q)); } break;
      case 'text': {
        const at = Q(o.at), look = lookOf(o, pose), step = o.size * 13.1 * 1.5 * K, lines = barredText(o.text).split('\n');
        // (several lines: a corner at the foot is the last line's)
        const lift = o.align % 3 === 0 ? lines.length - 1 : o.align % 3 === 1 ? (lines.length - 1) / 2 : 0;
        lines.forEach((l, n) => { if (l.trim()) { const d = (lift - n) * step; rr.add({ RECORD: SR.LABEL, ...own, TEXT: l, FONTID: fonts ? fonts.id(mm(o.size)) : 1, COLOR: c.text, ...look }, { LOCATION: look.ORIENTATION ? { x: at.x - d, y: at.y } : { x: at.x, y: at.y + d } }); } });
        break;
      }
      case 'picture': {
        const bytes = o.data ? base64Bytes(o.data) : null, kind = !bytes?.length ? '' : bytes[0] === 0x89 ? 'png' : bytes[0] === 0xff ? 'jpg' : bytes[0] === 0x47 ? 'gif' : bytes[0] === 0x42 ? 'bmp' : '';
        if (!fonts || !kind) { if (fonts) unkept.add(baseOf(o.name) || 'without a name'); break; }
        if ((o.angle + pose.angle) % 360 || o.mirror !== pose.mirror) once(notes, 'Pictures that are turned or mirrored stand upright');
        const list = images.get(rr) ?? [], name = `${(o.name.split(/[\\/]/).pop() ?? '').replace(/\.[^.]*$/, '').replace(/[^\w .-]/g, '_') || 'Picture'}${list.length ? `-${list.length + 1}` : ''}.${kind}`;
        images.set(rr, [...list, { name, bytes: bytes! }]);
        const a = Q(o.at), b = Q({ x: o.at.x + o.w, y: o.at.y + o.h });
        rr.add({ RECORD: SR.IMAGE, ...own, FILENAME: name, EMBEDIMAGE: true, KEEPASPECT: true, ISSOLID: false, LINEWIDTH: 1, COLOR: c.line }, { LOCATION: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, CORNER: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) } });
        break;
      }
    }
  };
  const drawUnit = (rr: Records, u: Unit, P: (q: Pt) => Pt, pose: Pose, own: Props, fonts: Fonts | null): void => {
    // The largest box is its body, behind the rest
    const body = u.objects.filter((o): o is Extract<GDrawing, { kind: 'box' }> => o.kind === 'box').sort((a, b) => b.w * b.h - a.w * a.h)[0];
    if (body) sketch(rr, body, P, pose, own, fonts, ink, true);
    for (const o of u.objects) if (o !== body && o.kind !== 'pin' && o.kind !== 'part' && o.kind !== 'net' && o.kind !== 'bus' && !(o.kind === 'text' && (attrOf(o) || !o.visible))) sketch(rr, o, P, pose, own, fonts, ink);
    u.pins.forEach((p, i) => {
      const a = attrsOf(p.attrs), hot = P(put(pose, p.at)), inner = P(put(pose, p.inner)), label = a.get('pinlabel')?.[0], number = a.get('pinnumber')?.[0], type = TYPES[one(a, 'pintype')] ?? 4;
      rr.add({ RECORD: SR.PIN, ...own, ELECTRICAL: type, PINCONGLOMERATE: orientOf(inner, hot) | (label?.text.visible ? 8 : 0) | (number?.text.visible ? 16 : 0), ...lengthKeys(Math.hypot(hot.x - inner.x, hot.y - inner.y)), NAME: barredText(label?.value || u.numbers[i]!), DESIGNATOR: u.numbers[i], COLOR: COL.pin }, { LOCATION: inner });
    });
  };
  const hiddenPins = (rr: Records, lp: LibPart, at: Pt, own: Props): void => {
    for (const [n, net] of lp.hidden) rr.add({ RECORD: SR.PIN, ...own, OWNERPARTID: 0, ELECTRICAL: 7, PINCONGLOMERATE: 1 | 4, PINLENGTH: 0, NAME: net, DESIGNATOR: n, COLOR: COL.pin, HIDDENNETNAME: net }, { LOCATION: at });
  };
  const footprintRecords = (rr: Records, owner: number | undefined, at: number, list: string[]): void => {
    if (!list.length) return;
    const l = rr.add({ RECORD: SR.IMPLEMENTATION_LIST, ...(owner === undefined ? {} : { OWNERINDEX: owner }), OWNERPARTID: -1 });
    list.forEach((fp, i) => {
      const impl = rr.add({ RECORD: SR.IMPLEMENTATION, OWNERINDEX: l - at, OWNERPARTID: -1, USECOMPONENTLIBRARY: true, DESCRIPTION: '', MODELNAME: fp, MODELTYPE: 'PCBLIB', DATAFILECOUNT: 1, MODELDATAFILEENTITY0: fp, MODELDATAFILEKIND0: 'PCBLib', MODELDATAFILE0: footprintLib ?? '', ISCURRENT: i === 0, UNIQUEID: uniqueId() });
      rr.add({ RECORD: SR.MAP_DEFINER_LIST, OWNERINDEX: impl - at, OWNERPARTID: -1 });
      rr.add({ RECORD: SR.IMPL_PARAMS, OWNERINDEX: impl - at, OWNERPARTID: -1 });
    });
  };

  const footprints = new Map<string, string>(), expected: Set<string>[] = [], over = joinPoints(), sheetPins = new Map<string, Set<string>>();
  let nParts = 0;
  const out = files.map(({ file, objects, parts, inside }, fi) => {
    const rr = new Records(), fonts = new Fonts();
    fonts.sizes[0] = 16 * 4;
    rr.bags.push(PropertyBag.from({ HEADER: 'Protel for Windows - Schematic Capture Binary File Version 5.0', WEIGHT: 0 }), PropertyBag.from({ RECORD: SR.SHEET }));
    /* where everything is */
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const see = (p: Pt) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); };
    const seeText = (t: GText, p: Pose = HERE) => { if (!t.visible) return; const a = attrOf(t), s = a ? (t.show === 1 ? a.value : t.show === 2 ? a.name : t.text) : t.text, l = s.split('\n'), w = Math.max(...l.map((x) => x.length)) * t.size * 11, h = l.length * t.size * 19, k = Math.floor(t.align / 3), v = t.align % 3, q = (x: number, y: number) => see(put(p, { x: t.at.x + (t.angle % 180 ? -y : x), y: t.at.y + (t.angle % 180 ? x : y) })); q(-(w * k) / 2, -(h * v) / 2); q(w - (w * k) / 2, h - (h * v) / 2); };
    const seeDrawing = (o: GObject, p: Pose = HERE): void => { const b = boxOf(o); if (b) for (const q of b) see(put(p, q)); if (o.kind === 'text' && !attrOf(o)) seeText(o, p); };
    for (const o of objects) if (o.kind !== 'part') { seeDrawing(o); if ('attrs' in o) for (const t of o.attrs) seeText(t); }
    for (const p of parts) { for (const o of p.objects) seeDrawing(o, p.pose); for (const t of p.part.attrs) seeText(t); see(p.part.at); }
    if (!Number.isFinite(x0)) { x0 = y0 = 0; x1 = 11_000; y1 = 8500; }
    const frame = parts.some((p) => p.kind === 'drawing' && /title/i.test(p.part.symbol)), pad = frame ? 25 : 50;
    const W = Math.ceil(((x1 - x0) * K + 2 * pad) / 10) * 10, H = Math.ceil(((y1 - y0) * K + 2 * pad) / 10) * 10, page = SIZES.find(([, w, h]) => !frame && W <= w && H <= h);
    const w = page?.[1] ?? W, h = page?.[2] ?? H, off = (l: number[]): number => { const n = new Map<number, number>(); for (const v of l) { const q = ((v % 100) + 100) % 100; n.set(q, (n.get(q) ?? 0) + 1); } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0; };
    const ends = objects.flatMap((o) => (o.kind === 'net' ? [o.a, o.b] : [])), rx = off(ends.map((p) => p.x)) * K, ry = off(ends.map((p) => p.y)) * K;
    const ox = Math.round(((w - (x1 - x0) * K) / 2 - x0 * K + rx) / 10) * 10 - rx, oy = Math.round(((h - (y1 - y0) * K) / 2 - y0 * K + ry) / 10) * 10 - ry, P = (p: Pt): Pt => ({ x: ox + p.x * K, y: oy + p.y * K });

    /* what joins what */
    const { find, join } = joinPoints(), wires = tidy(objects.flatMap((o): [Pt, Pt][] => (o.kind === 'net' ? [[o.a, o.b]] : [])));
    for (const [a, b] of wires) join(key(a), key(b));
    const touch = (p: Pt) => { for (const [a, b] of wires) if (onLine(p, a, b)) join(key(p), key(a)); };
    for (const [a, b] of wires) { touch(a); touch(b); }
    for (const p of parts) for (const q of p.pins) touch(put(p.pose, q.at));
    const named = new Map<string, string>(), names: { net: string; name: string }[] = [], call = (k: string, name: string) => { names.push({ net: k, name }); const had = named.get(name); if (had) join(k, had); else named.set(name, k); };
    for (const o of objects) if (o.kind === 'net') for (const t of attrsOf(o.attrs).get('netname') ?? []) call(key(o.a), t.value);
    for (const p of parts) if (p.kind === 'power') call(key(put(p.pose, p.pins[0]!.at)), [...p.nets.values()][0]!);
    else if (p.kind === 'part') p.pins.forEach((q, i) => { const n = p.nets.get(p.numbers[i]!); if (n) call(key(put(p.pose, q.at)), n); });
    if (!hier) {
      // Over all the root sheets: a net's name joins it everywhere
      const root = (k: string) => `${fi}|${find(k)}`;
      for (const { net, name } of names) over.join(root(net), `=${name}`);
      const add = (k: string, pin: string) => { const s = sheetPins.get(k) ?? new Set<string>(); s.add(pin); sheetPins.set(k, s); };
      for (const p of parts) if (p.kind === 'part' && p.ref && !p.ref.endsWith('?')) { p.pins.forEach((q, i) => add(root(key(put(p.pose, q.at))), `${p.ref}-${p.numbers[i]}`)); const l = libOf.get(p)!; if (l) for (const [n, net] of l.lp.hidden) add(`=${net}`, `${p.ref}-${n}`); }
    }

    // A name that parts have by net= and nets by netname= is one net there: a net's own is a power port where nothing on it says so
    const powered = new Set(parts.flatMap((p) => (p.kind === 'power' || p.kind === 'part' ? [...p.nets.values()] : []))), has = new Set(parts.flatMap((p) => (p.kind === 'power' ? [`${find(key(put(p.pose, p.pins[0]!.at)))}|${[...p.nets.values()][0]!}`] : [])));

    /* the parts */
    for (const p of parts) {
      const at = P(p.part.at), angle = ((Math.round(p.part.angle / 90) % 4) + 4) % 4;
      if (p.kind === 'drawing') { for (const o of p.objects) if (o.kind !== 'pin' && o.kind !== 'part' && o.kind !== 'net' && o.kind !== 'bus' && !(o.kind === 'text' && (attrOf(o) || !o.visible))) sketch(rr, o, P, p.pose, { OWNERPARTID: -1 }, fonts, graphic); for (const t of p.part.attrs) words(rr, t, P, fonts); continue; }
      if (p.kind === 'nc') { const q = p.pins[0]?.at ?? NC_AT[/^nc-(\w+)-/i.exec(p.part.symbol)![1]!.toLowerCase()]!; rr.add({ RECORD: SR.NO_ERC, OWNERPARTID: -1, ORIENTATION: 0, SYMBOL: 'Thin Cross', ISACTIVE: true, COLOR: COL.noerc }, { LOCATION: P(put(p.pose, q)) }); continue; }
      if (p.kind === 'power' || p.kind === 'port') {
        const pin = p.pins[0]!, hot = P(put(p.pose, pin.at)), way = orientOf(hot, P(put(p.pose, pin.inner)));
        if (p.kind === 'port') { const io = up(one(p.own, 'device') || one(p.its, 'device')), wide = Math.max(30, Math.ceil((p.ref.length * 13 + 24) / 10) * 10); rr.add({ RECORD: SR.PORT, OWNERPARTID: -1, NAME: p.ref, STYLE: way % 2 ? 7 : 3, IOTYPE: io === 'INPUT' ? 2 : io === 'OUTPUT' ? 1 : 3, WIDTH: wide, HEIGHT: 20, ALIGNMENT: 0, COLOR: COL.port, AREACOLOR: COL.portFill, TEXTCOLOR: COL.port, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: way === 2 ? { x: hot.x - wide, y: hot.y } : way === 3 ? { x: hot.x, y: hot.y - wide } : hot }); continue; }
        const net = [...p.nets.values()][0]!, ground = /GND|GROUND|EARTH/i.test(net);
        rr.add({ RECORD: SR.POWER_PORT, OWNERPARTID: -1, STYLE: ground ? 4 : /^(in|out|io)/i.test(p.part.symbol) ? 1 : 2, SHOWNETNAME: true, TEXT: net, ORIENTATION: way, COLOR: COL.power, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: hot });
        continue;
      }
      if (p.kind === 'block') { block(rr, p, P, fonts); continue; }
      nParts++;
      const { lp, unit } = libOf.get(p)!, fp = one(p.own, 'footprint') || one(p.its, 'footprint'), model = /^(unknown|none)$/i.test(fp) ? '' : fp.replace(/\.fp$/i, '');
      if (model) { lp.footprints.add(model); if (p.ref) footprints.set(p.ref, model); }
      const ci = rr.add({ RECORD: SR.COMPONENT, OWNERPARTID: -1, LIBREFERENCE: lp.ref, PARTCOUNT: lp.units.length + 1, DISPLAYMODECOUNT: 1, CURRENTPARTID: unit + 1, ORIENTATION: angle, ISMIRRORED: p.part.mirror || undefined, AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: lp.ref, SOURCELIBRARYNAME: `${stem}.SchLib`, COMPONENTDESCRIPTION: lp.description || undefined, UNIQUEID: uniqueIdFor(p.ref && !p.ref.endsWith('?') && !inside ? `geda:${stem}:${p.ref}` : `geda:${stem}:${file}:${p.ref}:${unit}:${key(p.part.at)}`) }, { LOCATION: at });
      lp.units.forEach((u, k) => drawUnit(rr, k === unit ? { ...u, objects: p.objects, pins: p.pins, numbers: p.numbers } : u, P, p.pose, { OWNERINDEX: ci - 1, OWNERPARTID: k + 1 }, fonts));
      hiddenPins(rr, lp, at, { OWNERINDEX: ci - 1 });
      const field = (rec: number, name: string, value: string, t: GText, shown: boolean): void => { rr.add({ RECORD: rec, OWNERINDEX: ci - 1, OWNERPARTID: -1, NAME: name, TEXT: value, FONTID: fonts.id(mm(t.size)), COLOR: COL.text, ...lookOf(t), ...(rec === SR.PARAMETER && t.show !== 1 && shown ? { SHOWNAME: true } : {}), ISHIDDEN: shown ? undefined : true }, { LOCATION: P(t.at) }); };
      const none: GText = attribute('', p.part.at), ref = p.own.get('refdes')?.[0]?.text ?? none, all = new Map([...p.its].filter(([n]) => !SAID.has(n)).map(([n, l]): [string, { value: string; text: GText }] => [n, { value: l[0]!.value, text: { ...none, size: l[0]!.text.size } }]));
      field(SR.DESIGNATOR, 'Designator', p.ref || `${lp.prefix}?`, ref, ref.visible && !!p.ref);
      for (const [n, l] of p.own) if (!SAID.has(n)) all.set(n, l[0]!);
      const value = all.get('value') ?? all.get('device');
      field(SR.PARAMETER, 'Comment', value?.value ?? lp.ref, value?.text ?? none, !!value?.text.visible);
      for (const [n, a] of all) { if (/^(comment|designator)$/i.test(n)) continue; field(SR.PARAMETER, n, a.value, a.text, a.text.visible && a !== value); }
      footprintRecords(rr, ci - 1, 1, model ? [model] : []);
      // (a drawn pin on a net by name alone)
      p.pins.forEach((q, i) => { const n = p.nets.get(p.numbers[i]!); if (n) rr.add({ RECORD: SR.POWER_PORT, OWNERPARTID: -1, STYLE: /GND/i.test(n) ? 4 : 2, SHOWNETNAME: true, TEXT: n, ORIENTATION: orientOf(P(put(p.pose, q.inner)), P(put(p.pose, q.at))), COLOR: COL.power, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: P(put(p.pose, q.at)) }); });
    }

    /* nets, buses, names, words, drawings */
    const keep = new Set(parts.flatMap((p) => p.pins.map((q) => key(put(p.pose, q.at)))));
    for (const l of runs(wires, keep)) rr.points({ RECORD: SR.WIRE, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire, UNIQUEID: uniqueId() }, l.map(P));
    const met = new Map<string, { at: Pt; n: number }>();
    for (const [a, b] of wires) for (const p of [a, b]) { const e = met.get(key(p)) ?? { at: p, n: 0 }; e.n++; met.set(key(p), e); }
    for (const e of met.values()) if (e.n + 2 * wires.filter(([a, b]) => key(a) !== key(e.at) && key(b) !== key(e.at) && onLine(e.at, a, b)).length > 2) rr.add({ RECORD: SR.JUNCTION, OWNERPARTID: -1, COLOR: COL.wire }, { LOCATION: P(e.at) });
    for (const o of objects) {
      if (o.kind === 'net' || o.kind === 'bus') {
        if (o.kind === 'bus') rr.points({ RECORD: SR.BUS, OWNERPARTID: -1, LINEWIDTH: 2, COLOR: COL.bus }, [P(o.a), P(o.b)]);
        for (const t of o.attrs) {
          const a = attrOf(t);
          if (a?.name === 'netname' && ((hier && from.flatNames) || powered.has(a.value)) && !has.has(`${find(key(o.a))}|${a.value}`)) {
            const q = [o.a, o.b].find((e) => (met.get(key(e))?.n ?? 0) === 1 && !keep.has(key(e))) ?? nearest(t.at, o.a, o.b), far = key(q) === key(o.a) ? o.b : key(q) === key(o.b) ? o.a : null;
            rr.add({ RECORD: SR.POWER_PORT, OWNERPARTID: -1, STYLE: /GND/i.test(a.value) ? 4 : 2, SHOWNETNAME: true, TEXT: a.value, ORIENTATION: far ? orientOf(P(far), P(q)) : o.a.y === o.b.y ? 1 : 0, COLOR: COL.power, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: P(q) });
          } else if (a?.name === 'netname') rr.add({ RECORD: SR.NET_LABEL, OWNERPARTID: -1, TEXT: barredText(a.value), FONTID: fonts.id(mm(t.size)), COLOR: COL.wire, ...lookOf(t), UNIQUEID: uniqueId() }, { LOCATION: P(nearest(t.at, o.a, o.b)) });
          else words(rr, t, P, fonts);
        }
      } else if (o.kind === 'text') words(rr, o, P, fonts);
      else if (o.kind !== 'part' && o.kind !== 'pin') sketch(rr, o, P, HERE, { OWNERPARTID: -1 }, fonts, graphic);
    }
    return { file, rr, fonts, w, h, page: page?.[0], frame };
  });
  /** Words on a sheet, an attribute as it shows itself. */
  function words(rr: Records, t: GText, P: (q: Pt) => Pt, fonts: Fonts): void {
    if (!t.visible || !t.text.trim()) return;
    const a = attrOf(t);
    sketch(rr, a ? { ...t, text: t.show === 1 ? a.value : t.show === 2 ? a.name : t.text } : t, P, HERE, { OWNERPARTID: -1 }, fonts, { line: COL.graphic, text: toBgr(0x1f5f1f) });
  }
  /** A part with a schematic of its own: a sheet symbol as large as its drawing, an entry for each pin. */
  function block(rr: Records, p: Part, P: (q: Pt) => Pt, fonts: Fonts): void {
    const Q = (q: Pt) => P(put(p.pose, q)), hot = p.pins.map((q) => ({ q, at: Q(q.at), inner: Q(q.inner), name: one(attrsOf(q.attrs), 'pinlabel') || one(attrsOf(q.attrs), 'pinnumber') })), all = [...hot.map((x) => x.inner), ...p.objects.flatMap((o) => (o.kind === 'pin' || o.kind === 'text' ? [] : boxOf(o)?.map(Q) ?? []))];
    let xa = Math.min(...all.map((q) => q.x)), xb = Math.max(...all.map((q) => q.x)), ya = Math.min(...all.map((q) => q.y)), yb = Math.max(...all.map((q) => q.y));
    xa = Math.floor(xa / 10) * 10; ya = Math.floor(ya / 10) * 10; xb = Math.max(xa + 40, Math.ceil(xb / 10) * 10); yb = Math.max(ya + 20, Math.ceil(yb / 10) * 10);
    const names = sourcesOf(p).flatMap((f) => { const i = byName.get(baseOf(f).toLowerCase()); return i === undefined ? [] : [files[i]!.file]; });
    const si = rr.add({ RECORD: SR.SHEET_SYMBOL, OWNERPARTID: -1, XSIZE: xb - xa, YSIZE: yb - ya, LINEWIDTH: 1, COLOR: COL.sheet, AREACOLOR: COL.sheetFill, ISSOLID: true, UNIQUEID: uniqueIdFor(`geda:${stem}:${p.ref}:${key(p.part.at)}`) }, { LOCATION: { x: xa, y: yb } });
    rr.add({ RECORD: SR.SHEET_NAME, OWNERINDEX: si - 1, OWNERPARTID: -1, TEXT: p.ref || baseOf(p.part.symbol), FONTID: fonts.id(mm(10)), COLOR: COL.text }, { LOCATION: { x: xa, y: yb + 3 } });
    rr.add({ RECORD: SR.FILE_NAME, OWNERINDEX: si - 1, OWNERPARTID: -1, TEXT: names.join(';'), FONTID: 1, COLOR: COL.text }, { LOCATION: { x: xa, y: ya - 14 } });
    for (const { at, name } of hot) {
      const far = [Math.abs(at.x - xa) + (at.x > xa ? 1e4 : 0), Math.abs(xb - at.x) + (at.x < xb ? 1e4 : 0), Math.abs(yb - at.y) + (at.y < yb ? 1e4 : 0), Math.abs(at.y - ya) + (at.y > ya ? 1e4 : 0)], inX = at.y > ya && at.y < yb, inY = at.x > xa && at.x < xb;
      const side = inX && !inY ? (at.x <= xa ? 0 : 1) : inY && !inX ? (at.y >= yb ? 2 : 3) : far.indexOf(Math.min(...far)), edge = side === 0 ? { x: xa, y: at.y } : side === 1 ? { x: xb, y: at.y } : { x: at.x, y: side === 2 ? yb : ya }, along = side < 2 ? yb - at.y : at.x - xa, whole = Math.floor(along / 10), part = Math.round((along / 10 - whole) * 100000);
      rr.add({ RECORD: SR.SHEET_ENTRY, OWNERINDEX: si - 1, OWNERPARTID: -1, NAME: name, SIDE: side, DISTANCEFROMTOP: whole, ...(part ? { DISTANCEFROMTOP_FRAC1: part } : {}), IOTYPE: 3, STYLE: 0, COLOR: COL.sheet, AREACOLOR: COL.portFill, TEXTCOLOR: COL.sheet, TEXTFONTID: 1, UNIQUEID: uniqueId() });
      if (Math.hypot(edge.x - at.x, edge.y - at.y) > 0.5) rr.points({ RECORD: SR.WIRE, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire, UNIQUEID: uniqueId() }, [at, edge]);
    }
  }

  if (guessed.size) once(warnings, `${count(guessed.size, 'symbol')} not in the schematic, not among gEDA's general ones and without ${guessed.size === 1 ? 'its file' : 'their files'} (.sym): ${few([...guessed])}: drawn as ${guessed.size === 1 ? 'a box' : 'boxes'} with a pin where each net ends, numbered as they come. Add the .sym files with the schematic to have them as they are`);
  if (byItsName.size) once(notes, `${count(byItsName.size, 'supply', 'supplies')} known by the name of ${byItsName.size === 1 ? 'its symbol' : 'their symbols'} alone, no file with it: ${few([...byItsName])}`);
  if (unkept.size) once(notes, `${count(unkept.size, 'picture')} that ${unkept.size === 1 ? 'is' : 'are'} not in the schematic itself left out: ${few([...unkept])}`);
  if (noSource.size) once(warnings, `${count(noSource.size, 'schematic')} that a part names not among the files given: ${few([...noSource])}`);
  const joined = new Map<string, Set<string>>();
  for (const [k, s] of sheetPins) { const r = over.find(k), t = joined.get(r) ?? new Set<string>(); for (const x of s) t.add(x); joined.set(r, t); }
  for (const s of joined.values()) if (s.size > 1) expected.push(s);

  const library = [...lib.values()].map((lp) => {
    const rr = new Records(), P = (p: Pt): Pt => ({ x: p.x * K, y: p.y * K });
    rr.add({ RECORD: SR.COMPONENT, LIBREFERENCE: lp.ref, COMPONENTDESCRIPTION: lp.description || undefined, PARTCOUNT: lp.units.length + 1, DISPLAYMODECOUNT: 1, OWNERPARTID: -1, CURRENTPARTID: 1, LIBRARYPATH: '*', SOURCELIBRARYNAME: '*', TARGETFILENAME: '*', AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: lp.ref, UNIQUEID: uniqueId() });
    lp.units.forEach((u, k) => drawUnit(rr, u, P, HERE, { OWNERPARTID: k + 1 }, null));
    hiddenPins(rr, lp, ZERO, {});
    rr.add({ RECORD: SR.DESIGNATOR, OWNERPARTID: -1, NAME: 'Designator', TEXT: `${lp.prefix}?`, FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 0, y: 10 } });
    rr.add({ RECORD: SR.PARAMETER, OWNERPARTID: -1, NAME: 'Comment', TEXT: '*', FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 0, y: -10 } });
    footprintRecords(rr, undefined, 0, [...lp.footprints]);
    return { libRef: lp.ref, description: lp.description, parts: lp.units.length, bags: rr.bags };
  });
  return {
    sheets: out.map(({ file, rr, fonts, w, h, page, frame }) => {
      rr.bags[1] = PropertyBag.from({ RECORD: SR.SHEET, ...fonts.keys(), USEMBCS: true, ISBOC: true, SHEETSTYLE: page ?? 0, ...(page === undefined ? { USECUSTOMSHEET: true } : {}), CUSTOMX: w, CUSTOMY: h, CUSTOMXZONES: 4, CUSTOMYZONES: 4, CUSTOMMARGINWIDTH: 20, BORDERON: !frame, TITLEBLOCKON: false, AREACOLOR: toBgr(0xffffff), SNAPGRIDON: true, SNAPGRIDSIZE: 10, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10, HOTSPOTGRIDON: true, HOTSPOTGRIDSIZE: 4, SYSTEMFONT: 1 });
      rr.bags[0]!.setRaw('WEIGHT', String(rr.bags.length - 1));
      const top = newEntry('Root Entry', 'root');
      cfbPut(top, 'FileHeader', joinSchRecords(rr.bags.map((bag) => ({ kind: 0, data: bag.toBytes(), bag }))));
      cfbPut(top, 'Storage', storageStream(images.get(rr) ?? []));
      return { name: file, bytes: writeCfb(top) };
    }),
    library: writeSchLib(library), scope, warnings, notes, expected, footprints, stats: { sheets: out.length, parts: nParts, symbols: library.length },
  };
}

/** gEDA's pin types → the desktop software's. */
const TYPES: Record<string, number> = { in: 0, io: 1, out: 2, oc: 3, pas: 4, tri: 5, tp: 4, oe: 6, clk: 0, pwr: 7 };
/** Attributes that are said by other means than a parameter. */
const SAID = new Set(['refdes', 'slot', 'numslots', 'slotdef', 'net', 'footprint', 'source', 'symversion', 'graphical', 'pinseq', 'pins']);
const NC_AT: Record<string, Pt> = { top: { x: 200, y: 0 }, left: { x: 400, y: 100 }, right: { x: 0, y: 100 }, bottom: { x: 200, y: 400 } };
/** Sheet styles A4 to A0 with their sizes. */
const SIZES: [number, number, number][] = [[0, 1150, 760], [1, 1550, 1110], [2, 2230, 1570], [3, 3150, 2230], [4, 4460, 3150]];
const few = (l: string[]): string => `${l.slice(0, 5).join(', ')}${l.length > 5 ? ' …' : ''}`;
const sizeOf = (l: Pt[]): number => Math.abs(l.reduce((n, p, i) => { const q = l[(i + 1) % l.length]!; return n + p.x * q.y - q.x * p.y; }, 0)) / 2;

/** An old file's pin does not say which of its ends joins: the one farther from the middle of the symbol. */
function outward(p: GPin, symbol: GObject[]): GPin {
  const all = symbol.flatMap((o) => (o.kind === 'pin' ? [o.at, o.inner] : boxOf(o) ?? [])), xs = all.map((q) => q.x), ys = all.map((q) => q.y), m = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const d = (q: Pt) => Math.hypot(q.x - m.x, q.y - m.y);
  return d(p.inner) > d(p.at) ? { ...p, at: p.inner, inner: p.at } : p;
}
/** Two corners an object is between. */
function boxOf(o: GObject): Pt[] | null {
  switch (o.kind) {
    case 'line': case 'net': case 'bus': return [o.a, o.b];
    case 'pin': return [o.at, o.inner];
    case 'box': case 'picture': return [o.at, { x: o.at.x + o.w, y: o.at.y + o.h }, { x: o.at.x, y: o.at.y + o.h }, { x: o.at.x + o.w, y: o.at.y }];
    case 'circle': case 'arc': return [{ x: o.at.x - o.r, y: o.at.y - o.r }, { x: o.at.x + o.r, y: o.at.y + o.r }];
    case 'path': return pathLines(o.path).flatMap((l) => l.pts);
    default: return null;
  }
}
/** A path's lines, its curves as short ones. */
export function pathLines(path: string): { pts: Pt[]; closed: boolean }[] {
  const out: { pts: Pt[]; closed: boolean }[] = [];
  let at: Pt = ZERO;
  for (const m of path.matchAll(/([MmLlCcZz])([^MmLlCcZz]*)/g)) {
    const c = m[1]!, rel = c === c.toLowerCase(), n = [...m[2]!.matchAll(/-?\d+(?:\.\d+)?/g)].map((v) => Number(v[0]));
    if (/z/i.test(c)) { if (out.length) out.at(-1)!.closed = true; continue; }
    const p = (i: number): Pt => ({ x: n[i]! + (rel ? at.x : 0), y: n[i + 1]! + (rel ? at.y : 0) });
    if (/m/i.test(c)) { at = p(0); out.push({ pts: [at], closed: false }); for (let i = 2; i + 1 < n.length; i += 2) { at = p(i); out.at(-1)!.pts.push(at); } }
    else if (!out.length) continue;
    else if (/l/i.test(c)) for (let i = 0; i + 1 < n.length; i += 2) { at = p(i); out.at(-1)!.pts.push(at); }
    else for (let i = 0; i + 5 < n.length; i += 6) { const a = at, b = p(i), d = p(i + 2), e = p(i + 4); for (let k = 1; k <= 12; k++) { const t = k / 12, u = 1 - t; out.at(-1)!.pts.push({ x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * d.x + t * t * t * e.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * d.y + t * t * t * e.y }); } at = e; }
  }
  return out;
}
/** The nearest point of a line. */
function nearest(q: Pt, a: Pt, b: Pt): Pt {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l)) : 0;
  return { x: Math.round(a.x + t * dx), y: Math.round(a.y + t * dy) };
}
