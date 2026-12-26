/**
 * What reviewers write on a shared design (R34): comments pinned to a place of a document, to the
 * part or the net that lies there, or to the design as a whole; answers under them; and marks that
 * one is resolved, open again, or taken back by whoever wrote it. The service keeps it all as one
 * list of sealed entries, added to at its end and never changed, so two people writing at the same
 * time lose nothing: the comments as they stand are worked out from the list here.
 *
 * An entry comes from whoever has the link, so nothing in one is believed: every value is checked
 * and cut to a length, and what is not an entry is left out. A name is what its writer typed. Whose
 * a comment is goes by a random number each browser gives itself; it is there so that the program
 * offers to take back only one's own, not to prove anything among people who share a link.
 */
import type { Vec2 } from '../core/geom';
import { count } from '../core/words';

export const TEXT_MOST = 4000, NAME_MOST = 60, DOC_MOST = 200, REF_MOST = 120, COORD_MOST = 4e9;

/** Where a comment is pinned: a document's place, and the part or the net it was put on. */
export interface Anchor {
  doc: string; x: number; y: number;
  part?: string;
  /** How far from the part's own place it was put, so that it goes along when a newer version has the part elsewhere. */
  dx?: number; dy?: number;
  net?: string;
}
export interface Writer { who: string; name: string }
export type Entry =
  | { t: 'new'; id: string; by: Writer; text: string; at: Anchor | null; ver: number }
  | { t: 'answer'; id: string; to: string; by: Writer; text: string }
  | { t: 'done' | 'open' | 'gone'; to: string; by: Writer };

export interface Answer { id: string; by: Writer; text: string; when: number }
export interface Comment {
  id: string;
  /** Its number, by the order they were written in: 1, 2, 3 … (it stays the same whatever is taken back). */
  no: number;
  by: Writer; text: string; when: number; at: Anchor | null;
  /** The version of the design it was written on. */
  ver: number;
  answers: Answer[];
  done: { by: Writer; when: number } | null;
}

export const newId = (): string => [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('');
const ID = /^[0-9a-f]{16}$/;
/** Text as it may be shown: no control characters but the line's end, `most` characters. */
const said = (v: unknown, most: number): string => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, most) : '');
const line = (v: unknown, most: number): string => said(v, most * 2).replace(/\s+/g, ' ').slice(0, most);
const place = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= COORD_MOST ? Math.round(v) : null);
const writer = (v: unknown): Writer | null => { const w = v as { who?: unknown; name?: unknown } | null; return w && typeof w === 'object' && typeof w.who === 'string' && ID.test(w.who) ? { who: w.who, name: line(w.name, NAME_MOST) } : null; };
function anchor(v: unknown): Anchor | null {
  const a = v as Record<string, unknown> | null;
  if (!a || typeof a !== 'object') return null;
  const doc = line(a.doc, DOC_MOST), x = place(a.x), y = place(a.y);
  if (!doc || x === null || y === null) return null;
  const part = line(a.part, REF_MOST), net = line(a.net, REF_MOST), dx = place(a.dx), dy = place(a.dy);
  return { doc, x, y, ...(part ? { part, ...(dx !== null && dy !== null ? { dx, dy } : {}) } : net ? { net } : {}) };
}

/** An entry as it goes: text in JSON. */
export const entryBytes = (e: Entry): Uint8Array => new TextEncoder().encode(JSON.stringify({ v: 1, ...e }));
/** An entry read, or null when it is none. */
export function readEntry(b: Uint8Array): Entry | null {
  let o: Record<string, unknown>;
  try { o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)) as Record<string, unknown>; } catch { return null; }
  if (!o || typeof o !== 'object' || o.v !== 1) return null;
  const by = writer(o.by), id = typeof o.id === 'string' && ID.test(o.id) ? o.id : null, to = typeof o.to === 'string' && ID.test(o.to) ? o.to : null;
  if (!by) return null;
  if (o.t === 'new') { const text = said(o.text, TEXT_MOST), ver = place(o.ver) ?? 0; return id && text ? { t: 'new', id, by, text, at: anchor(o.at), ver: Math.max(0, ver) } : null; }
  if (o.t === 'answer') { const text = said(o.text, TEXT_MOST); return id && to && text ? { t: 'answer', id, to, by, text } : null; }
  return (o.t === 'done' || o.t === 'open' || o.t === 'gone') && to ? { t: o.t, to, by } : null;
}

/** The comments as the entries leave them, in the order they were written. */
export function comments(entries: { entry: Entry; at: number }[]): Comment[] {
  const all = new Map<string, Comment>(), answers = new Map<string, { a: Answer; of: Comment }>(); let no = 0;
  for (const { entry: e, at } of entries) {
    if (e.t === 'new') { if (!all.has(e.id) && !answers.has(e.id)) all.set(e.id, { id: e.id, no: ++no, by: e.by, text: e.text, when: at, at: e.at, ver: e.ver, answers: [], done: null }); continue; }
    if (e.t === 'answer') { const c = all.get(e.to); if (c && !all.has(e.id) && !answers.has(e.id)) { const a = { id: e.id, by: e.by, text: e.text, when: at }; c.answers.push(a); answers.set(e.id, { a, of: c }); } continue; }
    const c = all.get(e.to);
    if (e.t === 'gone') {
      // One's own only
      if (c) { if (c.by.who === e.by.who) all.delete(e.to); }
      else { const r = answers.get(e.to); if (r && r.a.by.who === e.by.who) { r.of.answers = r.of.answers.filter((a) => a !== r.a); answers.delete(e.to); } }
    } else if (c) c.done = e.t === 'done' ? { by: e.by, when: at } : null;
  }
  return [...all.values()];
}

/** Where a comment's pin stands now: with its part when that is there (`partAt`), else where it was put. */
export function pinAt(a: Anchor, partAt: (designator: string) => Vec2 | null): Vec2 {
  const p = a.part && a.dx !== undefined && a.dy !== undefined ? partAt(a.part) : null;
  return p ? { x: p.x + a.dx!, y: p.y + a.dy! } : { x: a.x, y: a.y };
}

/** The review as a text to keep: every comment with its answers and how it stands. */
export function reviewText(o: { project: string; list: Comment[]; when: Date; stamp: (ms: number) => string }): string {
  const where = (c: Comment) => (c.at ? `${c.at.doc}${c.at.part ? `, ${c.at.part}` : c.at.net ? `, net ${c.at.net}` : ''}` : 'the whole design');
  const block = (t: string, pad: string) => t.split('\n').map((l) => pad + l).join('\r\n');
  const open = o.list.filter((c) => !c.done).length;
  return [`Review of ${o.project}`, o.stamp(o.when.getTime()), `${count(o.list.length, 'comment')}, ${open} open`, '',
    ...o.list.flatMap((c) => [`${c.no}. ${c.by.name || 'Somebody'}, ${o.stamp(c.when)}, ${where(c)}${c.done ? ` (resolved by ${c.done.by.name || 'somebody'}, ${o.stamp(c.done.when)})` : ''}`, block(c.text, '   '),
      ...c.answers.flatMap((a) => [`   ${a.by.name || 'Somebody'}, ${o.stamp(a.when)}:`, block(a.text, '      ')]), ''])].join('\r\n');
}
