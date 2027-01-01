/**
 * What some PDFs say of their own schematic, beside the drawing: a bookmark for every component with its pins, and hidden text over
 * every pin (`PI…`), designator (`CO…`), net name (`NL…`) and port (`PO…`), so that a click on the bookmark finds the place. It is
 * the drawing program's own word on which pin is whose, so it goes before anything told by look.
 */
import type { Ink, Run } from './ink';
import type { Box } from './types';

export interface Marks { pins: { des: string; pin: string; box: Box }[]; parts: { des: string; box: Box }[]; labels: { key: string; box: Box }[]; ports: { key: string; box: Box }[] }
/** The bookmarks' components and pins, by the letters their marks have. */
export interface MarkIndex { parts: Map<string, string>; pins: Map<string, { des: string; pin: string }[]>; /** The nets it lists, with their pins (U1-5). */ nets: { name: string; pins: { des: string; pin: string }[] }[] }

/** A name as the marks spell it: letters and digits, everything else a nought. */
export const spelt = (s: string): string => s.replace(/[^A-Za-z0-9]/g, '0');

/** Whether a designator is that of a component or of one of its parts (U3 and U3F, U3:B). */
export const ofPart = (whole: string, des: string): boolean => !!whole && (whole === des || (des.startsWith(whole) && des.length <= whole.length + 3 && !/^\d/.test(des.slice(whole.length))));

export function markIndex(bookmarks: { title: string; level: number }[]): MarkIndex {
  const parts = new Map<string, string>(), pins: MarkIndex['pins'] = new Map(); let under = -1, des = '';
  for (const b of bookmarks) {
    const t = b.title.trim(); if (under >= 0 && b.level <= under) under = -1;
    if (under < 0) { if (/^(?:Components|Bauteile|Composants|Componentes|Компоненты|元件|器件|コンポーネント)$/i.test(t)) under = b.level; continue; }
    if (b.level === under + 1) { des = t; parts.set(spelt(des), des); }
    else if (b.level === under + 2 && des) {
      // (one part of a component, U3F, has its pins under the component's own name: U3-5)
      const own = [0, 1, 2, 3].map((n) => des.slice(0, des.length - n)).find((d) => d && ofPart(d, des) && t.startsWith(`${d}-`)); if (!own) continue;
      const pin = t.slice(own.length + 1), k = `${spelt(own)}0${spelt(pin)}`, l = pins.get(k) ?? []; if (!l.some((x) => x.des === own && x.pin === pin)) l.push({ des: own, pin }); pins.set(k, l);
    }
  }
  // The nets, each with its pins (Nets › VCC › Pins › U1-5): the program's own netlist
  const nets: MarkIndex['nets'] = []; under = -1; let net: MarkIndex['nets'][number] | null = null, inPins = false;
  for (const b of bookmarks) {
    const t = b.title.trim(); if (under >= 0 && b.level <= under) { under = -1; net = null; } if (under < 0) { if (/^(?:Nets|Netze|Netz|Réseaux|Redes|Цепи|网络|ネット)$/i.test(t)) under = b.level; continue; }
    if (b.level === under + 1) { net = { name: t, pins: [] }; nets.push(net); inPins = false; } else if (b.level === under + 2) inPins = /^(?:Pins|Anschlüsse|Broches|Pines|Выводы|管脚|引脚|ピン)$/i.test(t);
    else if (b.level === under + 3 && net && inPins) {
      const m = /^(.+)-([^-]+)$/.exec(t); if (!m || net.pins.some((x) => x.des === m[1] && x.pin === m[2])) continue; const p = { des: m[1]!, pin: m[2]! }; net.pins.push(p);
      // (some print the nets and not the components)
      const k = `${spelt(p.des)}0${spelt(p.pin)}`, l = pins.get(k) ?? []; if (!l.some((x) => x.des === p.des && x.pin === p.pin)) { l.push(p); pins.set(k, l); }
    }
  }
  return { parts, pins, nets };
}

const boxed = (r: Run): Box => { const up = Math.abs(Math.sin(r.angle * Math.PI / 180)) > 0.7; return up ? { x0: r.at.x - 0.8 * r.size, y0: r.at.y, x1: r.at.x + 0.2 * r.size, y1: r.at.y + r.width } : { x0: r.at.x, y0: r.at.y - 0.25 * r.size, x1: r.at.x + r.width, y1: r.at.y + 0.8 * r.size }; };

/** Takes the marks out of a page's text. */
export function takeMarks(ink: Ink, index: MarkIndex): { ink: Ink; marks: Marks | null } {
  const mine = ink.runs.filter((r) => r.hidden && /^Cour/i.test(r.font)); if (mine.length < 3) return { ink, marks: null };
  const marks: Marks = { pins: [], parts: [], labels: [], ports: [] }, seen = new Set<string>(), late: { rest: string; box: Box }[] = [];
  for (const r of mine) for (const w of r.text.split(' ')) {
    const m = /^(PI|CO|NL|PO)(.+)$/.exec(w); if (!m) continue; const box = boxed(r), id = `${w}|${Math.round(box.x0 * 2)}|${Math.round(box.y0 * 2)}`; if (seen.has(id)) continue; seen.add(id); const rest = m[2]!;
    if (m[1] === 'CO') marks.parts.push({ des: index.parts.get(rest) ?? rest, box }); else if (m[1] === 'NL') marks.labels.push({ key: rest, box }); else if (m[1] === 'PO') marks.ports.push({ key: rest, box }); else late.push({ rest, box });
  }
  const gap = (a: Box, b: Box) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
  const nearest = (l: { des: string; pin: string }[], box: Box) => l.map((x) => ({ x, d: Math.min(1e6, ...marks.parts.filter((p) => ofPart(x.des, p.des)).map((p) => gap(p.box, box))) })).sort((a, b) => a.d - b.d)[0]!.x;
  for (const { rest, box } of late) {
    const l = index.pins.get(rest); if (l) { const x = l.length > 1 ? nearest(l, box) : l[0]!; marks.pins.push({ ...x, box }); continue; }
    // No bookmark: the longest designator on the page that it begins with
    const own = marks.parts.filter((p) => rest.startsWith(`${spelt(p.des)}0`) && rest.length > spelt(p.des).length + 1).map((p) => ({ des: p.des, pin: rest.slice(spelt(p.des).length + 1) })); if (own.length) marks.pins.push({ ...(own.length > 1 ? nearest(own, box) : own[0]!), box });
  }
  if (!marks.pins.length && !marks.parts.length && !marks.labels.length) return { ink, marks: null };
  // (without the components' own marks there is too little to go by: they are only taken out of the text)
  if (!marks.parts.length) { const gone = new Set(mine); return { ink: { ...ink, runs: ink.runs.filter((r) => !gone.has(r)) }, marks: null }; }
  // (told twice, a hair apart)
  marks.pins = marks.pins.filter((p, i) => !marks.pins.some((o, k) => k < i && o.des === p.des && o.pin === p.pin && gap(o.box, p.box) < 1));
  const drop = new Set(mine); return { ink: { ...ink, runs: ink.runs.filter((r) => !drop.has(r)) }, marks };
}
