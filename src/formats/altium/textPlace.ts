/**
 * Where a board's text stands, said twice. Records of 252 bytes (AD17's later builds and those since)
 * have, after the anchor every record has, a second point: the point of the text's box that it is set
 * by (its justification: the middle of the box in most records seen, its lower left corner in the
 * others) with a flag before it; where the flag is off, the point is the anchor again. Measured on
 * some 1,200 texts of four boards. The desktop software places the text by the second point, so a text
 * moved, set or written by its anchor alone stood where it had been, or at the board's zero.
 */
import { TEXT, get, put } from './pcbLayouts';
import { PCB_TAG, type PcbRawRecord } from './framing';

const NOT_SET = -0x80000000;
export const hasPlace = (s: Uint8Array): boolean => s.length >= TEXT.placedLen;
const at = (s: Uint8Array) => ({ x: get(s, TEXT.x)!, y: get(s, TEXT.y)! }), point = (s: Uint8Array) => ({ x: get(s, TEXT.placeX)!, y: get(s, TEXT.placeY)! });

/** The text set by its anchor: the flag off and the second point the anchor. */
export function settleText(s: Uint8Array): void {
  if (!hasPlace(s)) return;
  put(s, TEXT.placed, 0); put(s, TEXT.placeX, get(s, TEXT.x)!); put(s, TEXT.placeY, get(s, TEXT.y)!);
  // (two numbers not used here, not set in every record seen)
  if (!get(s, TEXT.unset1) && !get(s, TEXT.unset2)) { put(s, TEXT.unset1, NOT_SET); put(s, TEXT.unset2, NOT_SET); }
}

/** A text's record edited: the second point follows its anchor, or, where its box can have changed with it, gives way to it. */
export function followText(before: PcbRawRecord, after: PcbRawRecord): void {
  const a = before.subs[0]!, b = after.subs[0]!;
  if (!hasPlace(b)) return;
  if (!hasPlace(a)) { settleText(b); return; }
  const p = point(a), q = point(b); if (p.x !== q.x || p.y !== q.y) return;   // (moved with it, or set)
  const same = (from: number, to: number) => { for (let i = from; i < to; i++) if (a[i] !== b[i]) return false; return true; };
  const words = (r: PcbRawRecord) => r.wide ?? String.fromCharCode(...(r.subs[1] ?? []).slice(0, 256));
  const alike = same(TEXT.height.off, TEXT.isComment.off) && same(TEXT.fontType.off, TEXT.wideIndex.off) && same(TEXT.invRect.off, TEXT.invOffset.off + 4) && a[TEXT.frame.off] === b[TEXT.frame.off] && words(before) === words(after);
  if (!alike) { settleText(b); return; }
  const from = at(a), to = at(b);
  if (from.x !== to.x || from.y !== to.y) { put(b, TEXT.placeX, p.x + to.x - from.x); put(b, TEXT.placeY, p.y + to.y - from.y); }
}

/** Whether the second point can be the text's: the anchor where the flag is off, else a point of its box (or as near to it as a letter is high). */
export function placeHolds(s: Uint8Array): boolean {
  if (!hasPlace(s)) return true;
  const a = at(s), p = point(s), dx = p.x - a.x, dy = p.y - a.y;
  if (!get(s, TEXT.placed)) return dx === 0 && dy === 0;
  const r = (-(get(s, TEXT.rotation) ?? 0) * Math.PI) / 180, h = get(s, TEXT.height)!, v = dx * Math.sin(r) + dy * Math.cos(r), u = (dx * Math.cos(r) - dy * Math.sin(r)) * (get(s, TEXT.mirrored) ? -1 : 1);
  return u >= -h && v >= -h && u <= Math.abs(get(s, TEXT.invWidth)!) + h && v <= Math.abs(get(s, TEXT.invHeight)!) + h;
}

/** The records of a changed board or library as they are written: none whose second point is another text's. */
export const placedTexts = (records: PcbRawRecord[]): PcbRawRecord[] => records.map((r) => {
  if (r.tag !== PCB_TAG.TEXT || placeHolds(r.subs[0]!)) return r;
  const subs = r.subs.slice(); subs[0] = subs[0]!.slice(); settleText(subs[0]);
  return { ...r, subs };
});
