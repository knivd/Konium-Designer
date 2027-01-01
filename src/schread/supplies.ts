/** Supply pins that a drawing has in words alone, beside the part: GND=0V;VCC=+3V3, or VCC=14, GND=7. */
import { boxOf } from './shape';
import type { PageRead, PartRead, TextRead } from './types';

export interface Supply { number: string; name: string; net: string }
const SUPPLY = /^(?:[ADP]?V(?:CC|DD|SS|EE|BAT|REF|IO|IN|DDA|DDIO|SSA|BUS|S|M|PP)?[A-Z]?\d{0,2}|[ADPS]?GND[A-Z]?\d{0,2}|V[+-]|[+-]VS?|PWR|PAD|EP|0V)$/i, PAIR = /^([A-Z0-9+-][A-Z0-9_+.-]{0,11}) ?[=:] ?([A-Z0-9+-][A-Z0-9_+.\/-]{0,23})$/i;

/** The pins such a text names; null where it is no such text. */
export function suppliesIn(text: string): Supply[] | null {
  const parts = text.trim().split(/ ?[;,] ?| {2,}/).filter(Boolean); if (!parts.length) return null; const out: Supply[] = [];
  for (const p of parts) {
    const m = PAIR.exec(p); if (!m) return null; const a = m[1]!, b = m[2]!, no = (s: string) => /^\d{1,3}$/.test(s);
    if (SUPPLY.test(a) && no(b)) out.push({ number: b, name: a, net: a }); else if (no(a) && !no(b)) out.push({ number: a, name: b, net: b }); else if (SUPPLY.test(a) && !no(b)) out.push({ number: '', name: a, net: b }); else return null;
  }
  // (one alone may be a note of another kind: VIN=12V)
  return new Set(out.map((x) => x.name.toUpperCase())).size === out.length && (out.length > 1 || /GND|VCC|VDD|VSS/i.test(out[0]!.name)) ? out : null;
}

const extent = (t: TextRead) => { const up = Math.round(t.angle / 90) % 2 !== 0; return boxOf([t.at, { x: t.at.x + (up ? -t.size * 0.7 : t.width), y: t.at.y + (up ? t.width : t.size * 0.7) }]); };
/** Gives the parts of a page the supply pins that are written beside them, as hidden pins on the nets they name, and says so. */
export function supplyPins(page: PageRead): void {
  const given = new Map<string, string>();
  const put = (t: TextRead, p: PartRead) => { const l = suppliesIn(t.text)!, had = new Set(p.pins.map((q) => q.number)), whole = p.whole ?? p.designator; if (p.supplies || l.some((s) => s.number && had.has(s.number)) || (whole && given.get(whole) === t.text)) return; if (whole) given.set(whole, t.text); p.supplies = l; const none = l.filter((s) => !s.number); page.doubts.push({ at: t.at, kind: 'pin', what: `${p.designator || 'A part'}: its supply pins are only written beside it (${t.text}); they are hidden pins on those nets here${none.length ? `, and the drawing gives no numbers for ${none.map((s) => s.name).join(', ')}` : ''}` }); };
  for (const p of page.parts) for (const t of [...p.notes, ...p.texts]) if (suppliesIn(t.text)) put(t, p);
  for (const t of page.texts) {
    if (page.border.texts.has(t) || !suppliesIn(t.text)) continue; const b = extent(t); let best: PartRead | null = null, near = 26;
    for (const p of page.parts) { if (p.pins.length < 3 && !/^(?:U|IC|N|A)\d/i.test(p.designator)) continue; const d = Math.hypot(Math.max(0, b.x0 - p.box.x1, p.box.x0 - b.x1), Math.max(0, b.y0 - p.box.y1, p.box.y0 - b.y1)); if (d < near) { near = d; best = p; } }
    if (best) put(t, best);
  }
}
