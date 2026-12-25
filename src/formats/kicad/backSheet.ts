/**
 * A sheet that went to KiCad and came back (back.ts): what was changed there done to the sheet as
 * Konium had it. KiCad's file as Konium wrote it and as it is now are read alike, in the sheet's
 * own places, and compared object by object, each by the uuid it was written with: what is the same
 * in both stays the sheet's own, untouched; of what differs, the settings KiCad changed.
 */
import type { Vec2 } from '../../core/geom';
import { SR, bagOf, ownedBy, schCoord, setSchCoord, type SchDocument } from '../../model/sch';
import { addRecords, removeObjects, replaceBags } from '../../model/schEdit';
import { ensureFont, sheetFonts, sameFont } from '../../model/schProps';
import { transformBag, withChildren, identity, type SchXform } from '../../model/schTransform';
import { symbolOf } from '../../model/makeLib';
import { SCH_UNIT } from '../../core/units';
import type { PropertyBag } from '../altium/props';
import type { BackReport } from './backBoard';
import type { SheetNotes } from './exportSch';

/** A sheet as the import reads KiCad's file: the records each of its objects made, by its uuid. */
export interface SheetRead { doc: SchDocument; made: Map<string, [number, number]> }
export interface SheetCtx {
  /** Labels go everywhere in the design (Global): KiCad's global labels are net labels here. */
  global: boolean;
  /** A sheet's document here, by the name the import gives it. */
  nameHere: (name: string) => string;
}

const SHEET_PARAMS = 0;
/** Keys that say nothing of a change: numbers of its own, what the import keeps for KiCad. */
const apart = (k: string) => k === 'UNIQUEID' || k === 'OWNERINDEX' || k === 'INDEXINSHEET' || k.startsWith('KICAD') || k.endsWith('_FRAC');
const FONTS = new Set(['FONTID', 'TEXTFONTID']);
const PLACE = /^(?:(?:LOCATION|CORNER)\.[XY]|[XY]\d+)$/;

/** A record's fonts, by what they are; its other settings. */
class Side {
  readonly fonts;
  constructor(readonly read: SheetRead) { this.fonts = sheetFonts(read.doc); }
  bag(record: number): PropertyBag { return this.read.doc.records[record]!.bag!; }
  /** The records an object made (their numbers). */
  of(id: string): number[] { const m = this.read.made.get(id); return m ? Array.from({ length: m[1] - m[0] }, (_, i) => m[0] + i) : []; }
  owner(record: number): number { const b = this.bag(record); return b.has('OWNERINDEX') ? b.int('OWNERINDEX') + 1 : -1; }
}

export function sheetBack(doc: SchDocument, notes: SheetNotes, then: SheetRead, now: SheetRead, ctx: SheetCtx): BackReport {
  const r: BackReport = { changed: 0, added: 0, removed: 0, notes: [] };
  const w = new Side(then), k = new Side(now);
  const value = (s: Side, b: PropertyBag, key: string) => {
    if (FONTS.has(key)) { const f = s.fonts[b.int(key) - 1]; return f ? `${f.name}|${f.size}|${f.bold}|${f.italic}` : ''; }
    return b.has(`${key}_FRAC`) || PLACE.test(key) ? String(schCoord(b, key)) : b.get(key) ?? '';
  };
  /** The settings that differ between KiCad's object as written and as it is. */
  const differ = (a: PropertyBag, b: PropertyBag): string[] => [...new Set([...a.keys(), ...b.keys()].map((x) => x.replace(/_FRAC$/, '')))].filter((x) => !apart(x) && value(w, a, x) !== value(k, b, x));
  /** A record in words, its order in its object left out (KiCad puts a symbol's drawing in an order of its own on saving). */
  const words = (s: Side, b: PropertyBag): string => [...new Set(b.keys().map((x) => x.replace(/_FRAC$/, '')))].filter((x) => !apart(x)).map((x) => [x, value(s, b, x)]).filter(([, v]) => v !== '').map(([x, v]) => `${x}=${v}`).sort().join('|');
  const wordsOf = (s: Side, id: string) => s.of(id).map((n) => words(s, s.bag(n))).sort().join('\n');
  const known = new Map<string, boolean>();
  const same = (id: string): boolean => { let v = known.get(id); if (v === undefined) { v = wordsOf(w, id) === wordsOf(k, id); known.set(id, v); } return v; };
  /** A part's symbol as it was drawn before it was placed. */
  const symbol = (s: Side, record: number): string => {
    return symbolOf(s.read.doc, record - 1).bags.slice(1).filter((b) => ![SR.DESIGNATOR, SR.PARAMETER, SR.IMPLEMENTATION_LIST, SR.IMPLEMENTATION, SR.MAP_DEFINER_LIST, SR.IMPL_PARAMS].includes(b.int('RECORD') as never))
      .map((b) => words(s, b)).sort().join('\n');
  };
  /** The lines that wires make together, wherever each is cut (KiCad joins and cuts them on saving): each line's stretches. */
  const drawn = (s: Side, ids: readonly string[]): Map<string, [number, number][]> => {
    const on = new Map<string, [number, number][]>();
    for (const id of ids) for (const n of s.of(id)) {
      const b = s.bag(n), rec = b.int('RECORD');
      if (rec !== SR.WIRE && rec !== SR.BUS) continue;
      const pts = Array.from({ length: b.int('LOCATIONCOUNT') }, (_, i) => ({ x: schCoord(b, `X${i + 1}`), y: schCoord(b, `Y${i + 1}`) }));
      for (let i = 1; i < pts.length; i++) {
        let p = pts[i - 1]!, q = pts[i]!;
        if (p.x > q.x || (p.x === q.x && p.y > q.y)) [p, q] = [q, p];
        const l = Math.hypot(q.x - p.x, q.y - p.y);
        if (!l) continue;
        const u = { x: (q.x - p.x) / l, y: (q.y - p.y) / l }, key = `${rec} ${u.x.toFixed(4)} ${u.y.toFixed(4)} ${Math.round((p.x * u.y - p.y * u.x) / 100)}`, t = p.x * u.x + p.y * u.y;
        const list = on.get(key) ?? [];
        list.push([t, t + l]); on.set(key, list);
      }
    }
    for (const [key, list] of on) {
      const out: [number, number][] = [];
      for (const [a, b] of list.sort((x, y) => x[0] - y[0])) { const e = out[out.length - 1]; if (e && a <= e[1] + 100) e[1] = Math.max(e[1], b); else out.push([a, b]); }
      on.set(key, out);
    }
    return on;
  };
  const alikeLines = (a: ReturnType<typeof drawn>, b: ReturnType<typeof drawn>) => a.size > 0 && a.size === b.size && [...a].every(([key, l]) => { const m = b.get(key); return !!m && m.length === l.length && l.every((x, i) => Math.abs(x[0] - m[i]![0]) < 100 && Math.abs(x[1] - m[i]![1]) < 100); });
  const wires = [...now.made.keys()].filter((id) => { const n = k.of(id)[0]; return n !== undefined && [SR.WIRE, SR.BUS].includes(k.bag(n).int('RECORD') as never); });
  /** Whether a junction gone from KiCad's sheet joined nothing there: one line runs on through it, which KiCad tidies away by itself. */
  const needless = (id: string): boolean => {
    const n = w.of(id)[0];
    if (n === undefined || w.bag(n).int('RECORD') !== SR.JUNCTION) return false;
    const at = { x: schCoord(w.bag(n), 'LOCATION.X'), y: schCoord(w.bag(n), 'LOCATION.Y') };
    let through = 0, ends = 0;
    for (const [key, list] of drawn(k, wires)) {
      const [, ux, uy, c] = key.split(' ').map(Number) as [number, number, number, number];
      if (Math.abs((at.x * uy - at.y * ux) / 100 - c) > 2) continue;
      const t = at.x * ux + at.y * uy;
      for (const [a, b] of list) if (t >= a - 100 && t <= b + 100) { if (t > a + 100 && t < b - 100) through++; else ends++; }
    }
    return through === 1 && ends === 0;
  };

  // KiCad's page made another size: this sheet too, everything keeping its place from the page's top left
  const paper = (s: Side) => (s.read.doc.records.find((x) => x.bag?.int('RECORD', -1) === SR.SHEET)?.bag?.get('KICADPAPER') ?? '').split(' ');
  const pw = paper(w), pk = paper(k), sheetAt = doc.objects.findIndex((o) => o.record === SR.SHEET);
  const grown = pw.slice(1, 3).join() !== pk.slice(1, 3).join() && pk.length >= 3 && sheetAt >= 0;

  const edits = new Map<number, PropertyBag>();
  /** This sheet's record of an object, to be changed. */
  const mine = (i: number): PropertyBag => { let b = edits.get(i); if (!b) { b = doc.records[i + 1]!.bag!.clone(); edits.set(i, b); } return b; };
  const gone = new Set<number>();
  const extra: { bag: PropertyBag; owner: number | null }[] = [];   // owner: an object here, or (−1 − n) the n-th added
  const owned = ownedBy(doc);
  const kids = (i: number) => (owned.get(i) ?? []).filter((x) => !gone.has(x.index));

  /** A font of KiCad's sheet as one of this one's. */
  const fontHere = (id: number): number => {
    const f = k.fonts[id - 1];
    if (!f) return 1;
    const have = sheetFonts(doc).findIndex((x) => sameFont(x, f));
    if (have >= 0) return have + 1;
    const e = ensureFont(doc, f);
    e.change?.apply();
    if (sheetAt >= 0) edits.delete(sheetAt);
    return e.id;
  };
  /** `key` as KiCad has it now, on a record here: a place moved by as much as KiCad's was, anything else as it is there. */
  const take = (to: PropertyBag, a: PropertyBag | null, b: PropertyBag, key: string) => {
    if (PLACE.test(key) || (key === 'WIDTH' && a)) {
      if (key === 'WIDTH') { to.set(key, String(Math.max(1, to.int(key) + b.int(key) - a!.int(key)))); return; }
      setSchCoord(to, key, a ? schCoord(to, key) + schCoord(b, key) - schCoord(a, key) : schCoord(b, key));
      return;
    }
    if (FONTS.has(key)) { to.set(key, String(fontHere(b.int(key)))); return; }
    const v = b.getRaw(key), f = b.getRaw(`${key}_FRAC`);
    if (v === undefined) to.delete(key); else to.setRaw(key, v);
    if (f === undefined) to.delete(`${key}_FRAC`); else to.setRaw(`${key}_FRAC`, f);
  };
  /** KiCad's object as it is now, new on this sheet. */
  const bring = (id: string) => {
    const recs = k.of(id), at = new Map<number, number>();
    for (const n of recs) {
      const b = k.bag(n).clone(), o = k.owner(n);
      if (FONTS.size) for (const f of FONTS) if (b.has(f)) b.set(f, String(fontHere(b.int(f))));
      if (ctx.global && b.int('RECORD') === SR.POWER_PORT && b.has('KICADGLOBAL')) { b.set('RECORD', String(SR.NET_LABEL)); b.delete('STYLE'); b.delete('SHOWNETNAME'); }
      if (b.int('RECORD') === SR.FILE_NAME) b.set('TEXT', ctx.nameHere(b.get('TEXT') ?? ''));
      at.set(n, extra.length);
      extra.push({ bag: b, owner: at.has(o) ? -1 - at.get(o)! : null });
    }
  };

  /* ── which is which ── */
  const idsOf = new Map<number, string[]>();
  for (const [id, i] of Object.entries(notes.ids)) idsOf.set(i, [...(idsOf.get(i) ?? []), id]);
  const top = (i: number) => (doc.objects[i]?.owner ?? -1) < 0 || doc.objects[doc.objects[i]!.owner]?.record === SR.SHEET;

  /** A part: turned or moved with all it has, its fields where KiCad has them, its symbol KiCad's where that was changed. */
  const part = (i: number, id: string) => {
    const a0 = w.of(id)[0]!, b0 = k.of(id)[0]!, a = w.bag(a0), b = k.bag(b0);
    const place = (x: PropertyBag) => ({ p: { x: schCoord(x, 'LOCATION.X'), y: schCoord(x, 'LOCATION.Y') }, o: x.int('ORIENTATION'), m: x.bool('ISMIRRORED') });
    const p = place(a), q = place(b);
    const x: SchXform = { ...identity({ ...p.p }), d: { x: q.p.x - p.p.x, y: q.p.y - p.p.y } };
    if (p.m === q.m) x.quarter = ((q.o - p.o) % 4 + 4) % 4; else { x.mirrorX = true; x.quarter = ((q.o + p.o) % 4 + 4) % 4; }
    const moved = x.quarter || x.mirrorX || x.d.x || x.d.y;
    const at = doc.objects[i]!, here = 'at' in at ? (at as { at: Vec2 }).at : p.p;
    if (moved) for (const j of withChildren(doc, [i])) if (doc.records[j + 1]?.bag) edits.set(j, transformBag(mine(j), { ...x, pivot: here }));
    // Its symbol: KiCad's when what it draws is another
    const other = symbol(w, a0) !== symbol(k, b0);
    const isBody = (n: number) => ![SR.DESIGNATOR, SR.PARAMETER, SR.IMPLEMENTATION_LIST, SR.IMPLEMENTATION, SR.MAP_DEFINER_LIST, SR.IMPL_PARAMS].includes(n as never);
    const field = (s: Side, first: number, all: number[]) => new Map(all.filter((n) => s.owner(n) === first && [SR.DESIGNATOR, SR.PARAMETER].includes(s.bag(n).int('RECORD') as never)).map((n) => [s.bag(n).int('RECORD') === SR.DESIGNATOR ? '' : (s.bag(n).get('NAME') ?? '').toLowerCase(), n]));
    const wa = w.of(id), ka = k.of(id);
    if (other) {
      for (const c of kids(i)) if (isBody(c.record)) gone.add(c.index);
      for (const n of ka) if (k.owner(n) === b0 && isBody(k.bag(n).int('RECORD'))) { const g = k.bag(n).clone(); for (const f of FONTS) if (g.has(f)) g.set(f, String(fontHere(g.int(f)))); extra.push({ bag: g, owner: i }); }
    }
    for (const key of differ(a, b)) if (!/^(LOCATION\.|ORIENTATION$|ISMIRRORED$)/.test(key)) take(mine(i), a, b, key);
    // Its designator, comment and parameters
    const fw = field(w, a0, wa), fk = field(k, b0, ka);
    const ours = new Map(kids(i).filter((c) => c.record === SR.DESIGNATOR || c.record === SR.PARAMETER).map((c) => [c.record === SR.DESIGNATOR ? '' : (bagOf(doc, c)?.get('NAME') ?? '').toLowerCase(), c.index]));
    for (const [name, n] of fk) {
      const now_ = k.bag(n), was = fw.has(name) ? transformBag(w.bag(fw.get(name)!), { ...x, pivot: { ...p.p } }) : null, to = ours.get(name);
      if (to === undefined) { const g = now_.clone(); if (g.has('FONTID')) g.set('FONTID', String(fontHere(g.int('FONTID')))); extra.push({ bag: g, owner: i }); continue; }
      if (!was) { mine(to).set('TEXT', now_.get('TEXT') ?? ''); continue; }
      const d = differ(was, now_);
      if (d.some((key) => key === 'ORIENTATION' || key === 'JUSTIFICATION')) { for (const key of ['LOCATION.X', 'LOCATION.Y', 'ORIENTATION', 'JUSTIFICATION']) take(mine(to), null, now_, key); }
      else for (const key of d) if (PLACE.test(key)) take(mine(to), was, now_, key);
      for (const key of d) if (!PLACE.test(key) && key !== 'ORIENTATION' && key !== 'JUSTIFICATION') take(mine(to), was, now_, key);
    }
    for (const name of fw.keys()) if (!fk.has(name) && ours.has(name) && name) gone.add(ours.get(name)!);
    // Its footprint
    const model = (s: Side, all: number[]) => all.map((n) => s.bag(n)).find((g) => g.int('RECORD') === SR.IMPLEMENTATION);
    const mw = model(w, wa), mk = model(k, ka);
    if (mk && (mw?.get('MODELNAME') !== mk.get('MODELNAME') || mw?.get('MODELDATAFILE0') !== mk.get('MODELDATAFILE0'))) {
      const lists = kids(i).filter((c) => c.record === SR.IMPLEMENTATION_LIST), prints = lists.flatMap((l) => kids(l.index)).filter((c) => c.record === SR.IMPLEMENTATION && /pcb/i.test(bagOf(doc, c)?.get('MODELTYPE') ?? ''));
      const cur = prints.find((c) => bagOf(doc, c)?.bool('ISCURRENT')) ?? prints[0];
      if (cur) for (const key of ['MODELNAME', 'MODELDATAFILEENTITY0', 'MODELDATAFILE0']) { const v = mk.get(key); if (v !== undefined) mine(cur.index).set(key, v); }
      else {
        const base = ka.filter((n) => [SR.IMPLEMENTATION_LIST, SR.IMPLEMENTATION, SR.MAP_DEFINER_LIST, SR.IMPL_PARAMS].includes(k.bag(n).int('RECORD') as never)), put = new Map<number, number>();
        for (const n of base) {
          if (k.bag(n).int('RECORD') === SR.IMPLEMENTATION_LIST && lists[0]) { put.set(n, lists[0].index); continue; }
          const o = k.owner(n);
          extra.push({ bag: k.bag(n).clone(), owner: put.has(o) ? put.get(o)! : i });
          put.set(n, -1 - (extra.length - 1));
        }
      }
    }
  };

  /** A sheet symbol: its place and size, its names, its entries. */
  const sheetSymbol = (i: number, id: string) => {
    const wa = w.of(id), ka = k.of(id), a = w.bag(wa[0]!), b = k.bag(ka[0]!);
    for (const key of differ(a, b)) take(mine(i), a, b, key);
    for (const rec of [SR.SHEET_NAME, SR.FILE_NAME]) {
      const n = wa.find((x) => w.bag(x).int('RECORD') === rec), m = ka.find((x) => k.bag(x).int('RECORD') === rec), to = kids(i).find((c) => c.record === rec);
      if (n === undefined || m === undefined || !to) continue;
      for (const key of differ(w.bag(n), k.bag(m))) { take(mine(to.index), w.bag(n), k.bag(m), key); if (rec === SR.FILE_NAME && key === 'TEXT') mine(to.index).set('TEXT', ctx.nameHere(k.bag(m).get('TEXT') ?? '')); }
    }
    const entries = (s: Side, all: number[]) => new Map(all.filter((n) => s.bag(n).int('RECORD') === SR.SHEET_ENTRY).map((n) => [s.bag(n).get('KICADUUID') ?? `${s.bag(n).get('NAME')}`, n]));
    const ew = entries(w, wa), ek = entries(k, ka);
    for (const [u, n] of ek) {
      const to = notes.ids[u];
      if (!ew.has(u) || to === undefined) { const g = k.bag(n).clone(); for (const f of FONTS) if (g.has(f)) g.set(f, String(fontHere(g.int(f)))); extra.push({ bag: g, owner: i }); continue; }
      for (const key of differ(w.bag(ew.get(u)!), k.bag(n))) take(mine(to), w.bag(ew.get(u)!), k.bag(n), key);
    }
    for (const u of ew.keys()) if (!ek.has(u) && notes.ids[u] !== undefined) gone.add(notes.ids[u]!);
  };

  const seen = new Set<string>();
  for (const [i, all] of idsOf) {
    if (!doc.objects[i] || !top(i)) { all.forEach((id) => seen.add(id)); continue; }   // (a sheet entry: with its symbol)
    all.forEach((id) => seen.add(id));
    if (all.every(same)) continue;
    const live = all.filter((id) => k.of(id).length);
    if (!live.length) { if (all.every(needless)) continue; gone.add(i); r.removed++; continue; }
    if ([SR.WIRE, SR.BUS].includes(doc.objects[i]!.record as never) && alikeLines(drawn(w, all), drawn(k, all))) continue;
    r.changed++;
    const id = live[0]!, a = w.of(id), b = k.of(id), kind = doc.objects[i]!.record;
    if (kind === SR.COMPONENT && a.length) { part(i, id); continue; }
    if (kind === SR.SHEET_SYMBOL && a.length) { sheetSymbol(i, id); continue; }
    // One object there and one here: what KiCad changed of it
    const fits = all.length === 1 && a.length === b.length && (a.length === 1 || kind === SR.PORT) && w.bag(a[0]!).int('RECORD') === k.bag(b[0]!).int('RECORD');
    const count = (x: PropertyBag) => x.int('LOCATIONCOUNT', -1);
    if (fits && count(w.bag(a[0]!)) === count(k.bag(b[0]!)) && count(w.bag(a[0]!)) === count(doc.records[i + 1]!.bag!)) {
      const to = mine(i);
      for (const key of differ(w.bag(a[0]!), k.bag(b[0]!))) {
        // (a port's or a harness entry's name goes by NAME, a label's by TEXT, in both)
        if (key === 'STYLE' && w.bag(a[0]!).int('RECORD') !== kind) continue;
        take(to, w.bag(a[0]!), k.bag(b[0]!), key);
      }
      continue;
    }
    gone.add(i);
    live.forEach(bring);
  }
  // New there, or changed there and nothing of its own here (a junction this sheet makes by itself)
  for (const id of now.made.keys()) {
    if (seen.has(id) || (then.made.has(id) && same(id))) continue;
    if (!then.made.has(id)) r.added++;
    bring(id);
  }
  // The title block's fields: the sheet's parameters
  const params = (s: Side) => new Map(s.read.doc.records.flatMap((x, n) => (n > 0 && x.bag?.int('RECORD', -1) === SR.PARAMETER && x.bag.int('OWNERINDEX', -1) === SHEET_PARAMS && x.bag.has('OWNERINDEX') ? [[(x.bag.get('NAME') ?? '').toLowerCase(), x.bag] as [string, PropertyBag]] : [])));
  {
    const a = params(w), b = params(k);
    const ours = new Map(doc.objects.filter((o) => o.record === SR.PARAMETER && (o.owner < 0 || o.owner === sheetAt)).map((o) => [(bagOf(doc, o)?.get('NAME') ?? '').toLowerCase(), o.index]));
    for (const name of new Set([...a.keys(), ...b.keys()])) {
      const v = b.get(name)?.get('TEXT') ?? '';
      if ((a.get(name)?.get('TEXT') ?? '') === v) continue;
      r.changed++;
      if (ours.has(name)) mine(ours.get(name)!).set('TEXT', v); else if (b.has(name)) extra.push({ bag: b.get(name)!.clone(), owner: sheetAt });
    }
  }

  /* ── done to the sheet: in place first, then what comes, then what goes ── */
  if (edits.size) replaceBags(doc, [...edits].filter(([i]) => doc.records[i + 1]?.bag).map(([i, after]) => ({ index: i, before: doc.records[i + 1]!.bag!.clone(), after }))).apply();
  if (extra.length) {
    const first = doc.objects.length;
    for (const e of extra) {
      if (e.owner === null) { e.bag.delete('OWNERINDEX'); e.bag.set('OWNERPARTID', '-1'); } else e.bag.set('OWNERINDEX', String(e.owner < 0 ? first + (-1 - e.owner) : e.owner));
    }
    addRecords(doc, extra.map((e) => e.bag)).apply();
  }
  if (gone.size) removeObjects(doc, [...gone]).apply();
  if (grown) {
    const at = doc.objects.findIndex((o) => o.record === SR.SHEET), dy = Math.round(((Number(pk[2]) - Number(pw[2])) / 0.254)) * SCH_UNIT;
    const all = doc.objects.filter((o) => o.index !== at && doc.records[o.index + 1]?.bag).map((o) => ({ index: o.index, before: doc.records[o.index + 1]!.bag!.clone(), after: transformBag(doc.records[o.index + 1]!.bag!, { ...identity(), d: { x: 0, y: dy } }) }));
    const sb = doc.records[at + 1]!.bag!, after = sb.clone(), from = now.doc.records.find((x) => x.bag?.int('RECORD', -1) === SR.SHEET)!.bag!;
    for (const key of ['CUSTOMX', 'CUSTOMY']) after.set(key, from.get(key) ?? '');
    after.set('USECUSTOMSHEET', 'T');
    replaceBags(doc, [...all, { index: at, before: sb.clone(), after }]).apply();
    r.changed++;
    r.notes.push(`${doc.name}: the sheet is ${pk[0]} in KiCad now, and that size here`);
  }
  return r;
}
