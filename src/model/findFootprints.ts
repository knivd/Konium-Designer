/**
 * Footprints for parts that have none: a schematic redrawn from a PDF, or drawn without them. A part's own number says most (a part of
 * the shelf, of the world library, of a library in reach), then the package written beside it on the sheet, then the size usually used.
 * Every offer is held against the part's pins, number by number, before anybody takes it.
 */
import type { FootprintDef } from '../formats/altium/pcblib';
import { padNames, partFootprint, partSymbol, type PartPackage } from './partPackage';
import { partKey } from './partKey';
import { reservedNumber } from './worldLibrary';
import type { SchDocument } from './sch';
import type { Change } from '../core/undo';
import { setProps } from './schEdit';
import { applyDelta, diffShared, sharedOf } from './schParts';
import { packageNamed } from './starter/catalogue';
import { STARTER_PACKAGES, footprintName } from './starter/packages';
import { STARTER_PCB_LIB } from './starter/symbols';

export interface NeedPin { number: string; name: string }
/** Parts of a kind (one value, one symbol, one package written beside them) that need a footprint. */
export interface Need {
  key: string; /** Each part's designator, and where its pieces are drawn. */ parts: { ref: string; at: { sheet: string; index: number }[] }[];
  value: string; libRef: string; pins: NeedPin[]; /** On how many sides of the symbol its pins stand. */ sides: number; /** The numbers of its pins were not in the drawing. */ guessed: boolean;
  /** What the drawing says beside it: a size, a package, a tolerance. */ notes: string[]; kind: Kind;
}
export type Kind = 'resistor' | 'capacitor' | 'inductor' | 'led' | 'diode' | 'transistor' | 'connector' | 'other';

/** A diode whose value is a colour. */
const LIGHT = /^(?:(?:bright )?(?:red|green|blue|yellow|white|orange|amber)\b|led\b)/i;
/** What stands for a value where the drawing had none: the symbol's own name. */
const NOTHING = /^(?:.*\d+-pin|Resistor|Capacitor|Inductor|Diode|Transistor|Switch|Connector|Headers?|Test Point|Crystal|LED|Fuse|Part)(?:_\d+)?$/;
const kindOf = (ref: string): Kind => {
  const p = /^\d*([A-Za-z]+)/.exec(ref)?.[1]?.toUpperCase() ?? '';
  return /^(?:R|RT|RV|VR)$/.test(p) ? 'resistor' : /^(?:C|EC|EL)$/.test(p) ? 'capacitor' : /^(?:L|FB|BD|FL)$/.test(p) ? 'inductor' : /^LED/.test(p) || p === 'HL' ? 'led' : /^(?:D|CR|ZD|TVS|VD)$/.test(p) ? 'diode' : /^(?:Q|T|VT|M)$/.test(p) ? 'transistor' : /^(?:J|P|CN|CON|JP|HDR|XS|XP)$/.test(p) ? 'connector' : 'other';
};

/** The parts of these sheets that have no footprint (`all`: every part that goes to a board), those of a kind together. */
export function needsOf(sheets: { name: string; doc: SchDocument }[], all = false): Need[] {
  const parts = new Map<string, { ref: string; at: { sheet: string; index: number }[]; value: string; libRef: string; pins: Map<string, string>; ways: Set<number>; guessed: boolean; notes: Set<string>; has: boolean }>(); let lone = 0;
  for (const s of sheets) for (const o of s.doc.objects) {
    if (o.kind !== 'component') continue; const bag = s.doc.records[o.index + 1]?.bag, kind = bag?.int('COMPONENTKIND', 0) ?? 0; if (kind === 2 || kind === 1) continue;
    const ref = o.designator.trim(), own = ref && !ref.includes('?') ? ref.toUpperCase() : `?${lone++}`, shared = sharedOf(s.doc, o.index), p = parts.get(own) ?? { ref, at: [], value: '', libRef: o.libRef, pins: new Map<string, string>(), ways: new Set<number>(), guessed: false, notes: new Set<string>(), has: false }; parts.set(own, p);
    p.at.push({ sheet: s.name, index: o.index }); p.value ||= NOTHING.test(shared.comment ?? '') ? '' : (shared.comment ?? '').trim(); p.guessed ||= bag?.get('KONIUMPINS') === 'GUESSED'; p.has ||= shared.footprints.some((f) => f.name.trim());
    for (const q of shared.params) if (/^(?:note|package|case|size|footprint|pcb footprint|case\/package)(?: \d+)?$/i.test(q.name) && q.value.trim()) p.notes.add(q.value.trim());
    for (const c of s.doc.objects) if (c.kind === 'pin' && c.owner === o.index && c.designator && !p.pins.has(c.designator)) { p.pins.set(c.designator, c.name); p.ways.add(c.orient & 3); }
  }
  const out = new Map<string, Need>();
  for (const p of parts.values()) {
    if ((p.has && !all) || !p.pins.size) continue; const pins = [...p.pins].map(([number, name]) => ({ number, name })), notes = [...p.notes], k = [kindOf(p.ref), p.value, p.libRef, pins.map((x) => x.number).sort().join(','), notes.join('|')].join('\u0001'), n = out.get(k);
    if (n) { n.parts.push({ ref: p.ref, at: p.at }); n.guessed ||= p.guessed; } else out.set(k, { key: k, parts: [{ ref: p.ref, at: p.at }], value: p.value, libRef: p.libRef, pins, sides: p.ways.size, guessed: p.guessed, notes, kind: LIGHT.test(p.value) && kindOf(p.ref) === 'diode' ? 'led' : kindOf(p.ref) });
  }
  const num = (r: string) => /^(\D*)(\d*)/.exec(r)!; for (const n of out.values()) n.parts.sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }));
  return [...out.values()].sort((a, b) => num(a.parts[0]!.ref)[1]!.localeCompare(num(b.parts[0]!.ref)[1]!) || a.parts[0]!.ref.localeCompare(b.parts[0]!.ref, 'en', { numeric: true }));
}

/* ── what the drawing says of the package ── */
export const SIZES = ['0201', '0402', '0603', '0805', '1206', '1210', '1812', '2010', '2512'], METRIC: Record<string, string> = { '1005': '0402', '1608': '0603', '2012': '0805', '3216': '1206' };
/** A chip part's size in a text (R0402, 0603, 100nF/0805, "0402 (1005)"), or ''. */
export function sizeIn(text: string): string {
  for (const m of text.matchAll(/(?<![\d.])(\d{4})(?![\d.]|\s*[pnuµmkMRΩ%])/g)) if (SIZES.includes(m[1]!)) return m[1]!;
  for (const m of text.matchAll(/(?<![\d.])(\d{4})(?=\s*(?:metric|M\b))/gi)) if (METRIC[m[1]!]) return METRIC[m[1]!]!; return '';
}
/** A named package in a text (SOT23-5, SO-8, SMA, TSSOP20), or null. `loose`: a name that several bodies go by (QFN-32 is 4, 5 or 7 mm wide). */
export function packageIn(text: string): { name: string; loose: boolean } | null {
  for (const word of text.toUpperCase().split(/[\s,;/()|]+/).filter(Boolean)) {
    const w = word.replace(/_/g, '-'), tries = [w]; let m: RegExpExecArray | null;
    if ((m = /^SOT-?(\d{2,3})(?:-?(\d))?L?$/.exec(w))) tries.push(m[2] ? `SOT-${m[1]}-${m[2]}` : `SOT-${m[1]}`); if ((m = /^SC-?70(?:-?(\d))?L?$/.exec(w))) tries.push(m[1] ? `SC-70-${m[1]}` : 'SC-70');
    if ((m = /^(?:SOIC|SOP|SO|SOIC\.?N)-?(\d{1,2})(?:N|L)?$/.exec(w))) tries.push(`SOIC-${m[1]}`); if ((m = /^(TSSOP|MSOP|SSOP|TQFP|LQFP|QFN|DIP|SOD)-?(\d{1,3})(?:L)?(?:-.*)?$/.exec(w))) tries.push(`${m[1]}-${m[2]}`); if ((m = /^PDIP-?(\d{1,2})$/.exec(w))) tries.push(`DIP-${m[1]}`);
    if ((m = /^TO-?(\d{2,3})(?:-3)?$/.exec(w))) tries.push(`TO-${m[1]}`, m[1] === '252' ? 'DPAK' : '', m[1] === '263' ? 'D2PAK' : ''); if (/^DO-?214AC$/.test(w)) tries.push('SMA'); if (/^DO-?214AA$/.test(w)) tries.push('SMB'); if (/^DO-?214AB$/.test(w)) tries.push('SMC'); if ((m = /^DO-?(35|41)$/.exec(w))) tries.push(`DO-${m[1]}`);
    for (const t of tries) { const p = t ? packageNamed(t) : undefined; if (p) return { name: p.name, loose: /^(?:QFN|T?QFP|LQFP|SSOP)-/.test(p.name) }; }
  }
  return null;
}

/* ── offers ── */
export interface Fit { /** Pins that no pad has the number of. */ missing: string[]; /** Pads that no pin has the number of. */ spare: string[] }
export function fitOf(pins: readonly NeedPin[], pads: readonly string[]): Fit {
  const have = new Set(pads.map((p) => p.trim().toUpperCase()).filter(Boolean)), want = new Set(pins.map((p) => p.number.trim().toUpperCase()));
  return { missing: pins.filter((p) => !have.has(p.number.trim().toUpperCase())).map((p) => p.number), spare: [...have].filter((p) => !want.has(p)) };
}
/** How it was come by: the part's number, the package on the drawing, a size chosen for all, or a guess that has to be looked at. */
export type Why = 'number' | 'drawing' | 'usual' | 'guess';
/** A footprint as a library has it. */
export type Drawn = Omit<FootprintDef, 'params'>;
export interface Offer {
  footprint: Drawn; library: string; why: Why; /** In a few words, for the list. */ note: string; fit: Fit;
  /** Numbers for pins whose own were a guess: by the names of a known part's pins. */ numbers?: Map<string, string>;
  /** Good enough to be taken without being looked at one by one. */ sound: boolean;
  /** The whole part it is of. */ part?: PartPackage;
}
export interface Shelf { /** Libraries in reach, the project's own first. */ footprints: { library: string; list: readonly Drawn[] }[]; /** Symbols in reach that name their footprint. */ symbols: { name: string; footprints: string[] }[]; /** Whole parts: the user's own, or found in the world library. */ parts: { part: PartPackage; library: string }[]; /** The size of chip parts that don't say theirs. */ chip: string }

const pinsMatch = (n: Need, p: PartPackage): Map<string, string> | null => {
  // (pins with numbers keep them; those that the drawing only names, a supply written beside the part, take the known part's)
  if (!n.guessed) { const have = new Set(p.record.pins.map((q) => q.number)), out = new Map<string, string>(); for (const q of n.pins) { if (have.has(q.number)) continue; const same = p.record.pins.filter((x) => x.name.toUpperCase() === q.name.toUpperCase() && !n.pins.some((y) => y.number === x.number)); if (!q.name || same.length !== 1) return null; out.set(q.number, same[0]!.number); } return out.size ? out : null; }
  // Each pin by its name, where every name is there once
  const named = n.pins.filter((q) => q.name.trim()); if (named.length !== n.pins.length || n.pins.length !== p.record.pins.length) return null; const of = (s: string) => s.toUpperCase().replace(/[^A-Z0-9+-]/g, ''), by = new Map<string, string[]>(); for (const q of p.record.pins) by.set(of(q.name), [...(by.get(of(q.name)) ?? []), q.number]);
  const out = new Map<string, string>(); for (const q of named) { const l = by.get(of(q.name)); if (!l || l.length !== 1) return null; out.set(q.number, l[0]!); } return new Set(out.values()).size === out.size ? out : null;
};
const chipKinds: Partial<Record<Kind, string[]>> = { resistor: ['resistor'], capacitor: ['capacitor'], inductor: ['inductor', 'resistor'] };

/** A capacitor or an inductor that is likely larger than `size`: many microfarads for it, or an inductor that carries a supply. */
const bulky = (n: Need, size: string): boolean => (n.kind === 'capacitor' ? n.parts.some((p) => /^\d*E[LC]/i.test(p.ref)) || Number(/^(\d+(?:\.\d+)?)\s*[uµμ]/i.exec(n.value)?.[1] ?? 0) >= (size < '0603' ? 4.7 : size < '0805' ? 22 : 47) : n.kind === 'inductor' ? !n.parts.every((p) => /^\d*(?:FB|BD)/i.test(p.ref)) : false);
/** The size most of the drawing's chip parts have, for those that say none; '' where none says one. */
export function usualSize(needs: readonly Need[]): string {
  const n = new Map<string, number>(); for (const x of needs) if (x.kind === 'resistor' || x.kind === 'capacitor') { const s = x.notes.map(sizeIn).find(Boolean); if (s) n.set(s, (n.get(s) ?? 0) + x.parts.length); } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** A diode whose two pins are called A and K, on a footprint of the program's own with pads 1 and 2: its pad 1 is the cathode, as in every one of them. */
const polarOf = (n: Need, f: { library: string; footprint: Drawn }): Map<string, string> | undefined => { if ((n.kind !== 'led' && n.kind !== 'diode') || f.library !== STARTER_PCB_LIB || n.pins.length !== 2) return undefined; const a = n.pins.find((p) => /^A$/i.test(p.number)), k = n.pins.find((p) => /^[KC]$/i.test(p.number)); return a && k ? new Map([[k.number, '1'], [a.number, '2']]) : undefined; };

/** What a part may take, the likeliest first. */
export function offersFor(n: Need, s: Shelf): Offer[] {
  const out: Offer[] = [], named = (name: string) => { for (const l of s.footprints) { const f = l.list.find((x) => x.name.toLowerCase() === name.toLowerCase()); if (f) return { library: l.library, footprint: f }; } return null; };
  const add = (f: { library: string; footprint: Drawn } | null, why: Why, note: string, ok = true, numbers?: Map<string, string>, part?: PartPackage) => { if (!f || out.some((o) => o.library === f.library && o.footprint.name === f.footprint.name)) return; numbers ??= polarOf(n, f); const pins = numbers ? n.pins.map((p) => ({ ...p, number: numbers.get(p.number) ?? p.number })) : n.pins, fit = fitOf(pins, padNames(f.footprint.records)); out.push({ ...f, why, note, fit, ...(numbers ? { numbers } : {}), ...(part ? { part } : {}), sound: ok && !fit.missing.length && (!n.guessed || !!numbers || n.pins.length === 2) }); };
  // 1. The part itself, by its number
  const key = partKey(n.value), like = key.length >= 5 && !/^\d+[A-Z]{0,2}\d*$/.test(key);
  for (const { part, library } of s.parts) {
    if (reservedNumber(part.record.mpn)) continue; const k = partKey(part.record.mpn), same = like && k === key, near = like && !same && (partKey(part.record.device) === key || k.startsWith(key) || key.startsWith(k)); if (!same && !near) continue; const f = partFootprint(part); if (!f || !partSymbol(part)) continue;
    const numbers = pinsMatch(n, part) ?? undefined; add({ library, footprint: f }, same ? 'number' : 'guess', `${part.record.mpn}${part.record.package.name ? `, ${part.record.package.name}` : ''}${same ? '' : ': check the ending of its number'}`, same, numbers, part);
  }
  if (like) for (const y of s.symbols) if (partKey(y.name) === key) for (const name of y.footprints) add(named(name), 'number', /^[A-Z0-9][A-Z0-9,./+-]*$/i.test(n.value) ? 'By its number' : 'By its name');
  // 2. The package written beside it
  const said = [...n.notes, ...(n.value.match(/[\s/,(]\S+/g) ?? [])], sizes = [...new Set(said.map(sizeIn).filter(Boolean))], size = sizes[0] ?? '', pack = said.map(packageIn).find(Boolean) ?? null;
  for (const t of n.notes) add(named(t), 'drawing', `${t}, as the drawing names it`);
  const chip = (z: string, why: Why, note: string) => { const ok = why !== 'guess' && !(why === 'usual' && bulky(n, z)); if (n.kind === 'led') { if (z === '0603') add(named('LED 0603'), why, note, ok); return; } for (const kind of chipKinds[n.kind] ?? []) { const p = STARTER_PACKAGES.find((x) => x.kind === kind && x.name === z); if (p) { add(named(footprintName(p)), why, note, ok); return; } } };
  if (n.pins.length === 2) for (const z of sizes) chip(z, sizes.length > 1 ? 'guess' : 'drawing', sizes.length > 1 ? `${sizes.join(' and ')} both stand beside it` : `${z} on the drawing`);
  if (pack) add(named(pack.name), pack.loose ? 'guess' : 'drawing', `${pack.name} on the drawing${pack.loose ? ': check the size of its body' : ''}`, !pack.loose);
  // 3. Rows of pins
  if (n.kind === 'connector' && n.pins.length <= 80 && n.pins.every((p) => /^\d+$/.test(p.number))) { const c = n.pins.length, one = () => add(named(`HDR1X${c}`), 'guess', `${c} pins in a row, 2.54 mm: check the pitch`, false), two = () => { if (c > 3 && c % 2 === 0) add(named(`HDR2X${c / 2}`), 'guess', `${c} pins in two rows, 2.54 mm: check the pitch`, false); }; if (n.sides > 1) { two(); one(); } else { one(); two(); } }
  // 4. The size chosen for those that say none
  if (!out.length && s.chip && !size && !pack && n.pins.length === 2) chip(s.chip, 'usual', bulky(n, s.chip) ? `May be larger than ${s.chip}: check` : `${s.chip}, the size chosen`);
  const rank: Record<Why, number> = { number: 0, drawing: 1, usual: 2, guess: 3 }; return out.sort((a, b) => Number(b.sound) - Number(a.sound) || rank[a.why] - rank[b.why] || a.fit.missing.length - b.fit.missing.length);
}
/** The part numbers worth asking a library for: of parts that nothing sound was found for by number. */
export const worthAsking = (n: Need): boolean => !(n.kind in chipKinds) && partKey(n.value).length >= 5 && /[A-Z]/i.test(n.value) && /\d/.test(n.value) && !/^HEADER/i.test(n.value) && n.value.length <= 40;

/* ── put on the sheets ── */
export interface Taken { need: Need; offer: Offer }
/** The footprints chosen for the parts of one sheet, put on them: each change is handed to `add`, which makes it at once. What a part had stays beside it, no longer the current one. Gives back how many of its parts took one. */
export function putFootprints(doc: SchDocument, sheet: string, taken: readonly Taken[], add: (c: Change) => void): number {
  let n = 0;
  for (const { need, offer } of taken) for (const at of need.parts.flatMap((p) => p.at)) {
    if (at.sheet !== sheet) continue; const from = sharedOf(doc, at.index), name = offer.footprint.name, d = diffShared(from, { ...from, footprints: [...from.footprints.filter((f) => f.name.toLowerCase() !== name.toLowerCase()).map((f) => ({ ...f, current: false })), { name, description: offer.footprint.description ?? '', current: true, useLib: false, library: '' }] });
    if (offer.numbers) { for (const o of doc.objects.filter((x) => x.kind === 'pin' && x.owner === at.index)) { const n = o.kind === 'pin' ? offer.numbers.get(o.designator) : undefined; if (n !== undefined && o.kind === 'pin' && n !== o.designator) add(setProps(doc, o.index, { DESIGNATOR: n })); } if (doc.records[at.index + 1]?.bag?.has('KONIUMPINS')) add(setProps(doc, at.index, { KONIUMPINS: null })); }
    if (d && applyDelta(doc, at.index, d, add)) n++;
  }
  return n;
}
