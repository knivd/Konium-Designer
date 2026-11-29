/**
 * Finding a part by what one would say of it (R22): "10k 0603" is the resistor, with 10k its value
 * and 0603 its package; "npn sot-223" the transistor in that package; "led 5 mm" the LED. The words
 * are held against a part's name and description, the packages its footprint models are for (by
 * the names they also go by: SO-8 finds SOIC-8), and, where it has a Value, a word that reads as
 * one. What is found is what is placed: the package made the one in use, the value typed in.
 */
import type { PropertyBag } from '../formats/altium/props';
import { SR } from './sch';
import { packageNamed } from './starter/catalogue';

/** What the words chose for a part: the footprint model (its place among the part's footprint models) and the value. */
export interface PartChoice { model?: number; footprint?: string; value?: string }

/** A value as it is written on a schematic: 10k, 4k7, 100n, 4.7u, 1M, 0R, 2.2. (0603 is a size, and 555 a part.) */
export const looksLikeValue = (w: string): boolean => /^(?:\d+(?:\.\d+)?[pnuµmkgr]\d*|\d+\.\d+)$/i.test(w);

const isFootprintModel = (b: PropertyBag): boolean => b.int('RECORD', -1) === SR.IMPLEMENTATION && (b.get('MODELTYPE') ?? '').toUpperCase() === 'PCBLIB';
const packageOf = (b: PropertyBag): string => (b.get('DESCRIPTION') ?? '').split(' (')[0]!.trim();
const squeeze = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The part, if the words find it, with what they chose for it; null if a word finds nothing of it. No words find every part. */
export function findPart(query: string, part: { libRef: string; description: string; bags: PropertyBag[] }, library = ''): PartChoice | null {
  // (the words keep their case: 1M is not 1m; only the comparing is in lower case)
  let q = ` ${query.replace(/\s+/g, ' ').trim()} `;
  if (q.trim() === '') return {};
  const low = () => q.toLowerCase();
  const out: PartChoice = {};
  // A package the part comes in, named whole (the longest name that is there): by its own name, its footprint's, or another it goes by
  const models = part.bags.filter(isFootprintModel);
  let best = '';
  models.forEach((m, i) => {
    const names = [packageOf(m), m.get('MODELNAME') ?? '', ...(packageNamed(packageOf(m) || (m.get('MODELNAME') ?? ''))?.also ?? [])];
    for (const n of names) {
      const c = squeeze(n);
      if (c.length > best.length && low().includes(` ${c} `)) { best = c; out.model = i; out.footprint = m.get('MODELNAME') ?? ''; }
    }
  });
  if (best) { const at = low().indexOf(` ${best} `); q = `${q.slice(0, at)} ${q.slice(at + best.length + 2)}`; }
  const hasValue = part.bags.some((b) => b.int('RECORD', -1) === SR.PARAMETER && (b.get('NAME') ?? '').toLowerCase() === 'value' && !b.has('OWNERINDEX'));
  const about = `${part.libRef} ${part.description} ${library}`.toLowerCase();
  for (const w of q.split(' ').filter(Boolean)) {
    if (hasValue && out.value === undefined && looksLikeValue(w) && !about.includes(w.toLowerCase())) { out.value = w; continue; }
    if (!about.includes(w.toLowerCase())) return null;
  }
  return out;
}

/** Every word in the text (a footprint's name and description, a record's key). */
export const wordsFind = (query: string, text: string): boolean => squeeze(query).split(' ').filter(Boolean).every((w) => text.toLowerCase().includes(w));

/** A part's records, as it is about to be placed, with the choice made: that footprint model the one in use, that value its Value. */
export function applyChoice(items: { bag: PropertyBag; owner: number }[], c: PartChoice | undefined): void {
  if (!c) return;
  if (c.model !== undefined) {
    let k = 0;
    for (const it of items) if (isFootprintModel(it.bag)) { if (k++ === c.model) it.bag.set('ISCURRENT', 'T'); else it.bag.delete('ISCURRENT'); }
  }
  if (c.value !== undefined) items.find((it) => it.owner === 0 && it.bag.int('RECORD', -1) === SR.PARAMETER && (it.bag.get('NAME') ?? '').toLowerCase() === 'value')?.bag.set('TEXT', c.value);
}
