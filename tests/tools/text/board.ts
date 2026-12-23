/**
 * A board of this program's own with every kind of text: the three stroke fonts, TrueType text, frames,
 * inverted text, a barcode, small letters, accents and Cyrillic. The tests and the browser check open it.
 */
import { encodeText, readPcbDoc } from '../../../src/formats/altium/pcbdoc';
import type { PcbRawRecord } from '../../../src/formats/altium/framing';
import { newPcbDocBytes } from '../../../src/formats/altium/newBoard';
import { TEXT, put } from '../../../src/formats/altium/pcbLayouts';
import { frameLines } from '../../../src/model/textShapes';
import { addPrimRecords } from '../../../src/model/pcbEdit';
import { L, type LayerId } from '../../../src/model/layers';
import type { PcbDocument } from '../../../src/model/pcb';
import { mil } from '../../../src/core/units';

export interface Sample { text: string; x: number; y: number; h: number; layer?: LayerId; stroke?: number; /** A stroke font: 1 Default, 2 Sans Serif, 3 Serif. */ font?: number; /** A TrueType font. */ tt?: string; bold?: boolean; italic?: boolean; rotation?: number; mirrored?: boolean;
  /** A frame: its size (mil) and where the text stands in it. */ frame?: [w: number, h: number, place: number]; /** Inverted, with this border (mil). */ inverted?: number }

/** A text's record, as long as today's boards have it (252 bytes). */
export function textRecord(t: Sample): PcbRawRecord {
  const rec = encodeText({ layer: t.layer ?? L.TOP_OVERLAY, at: { x: mil(t.x), y: mil(t.y) }, height: mil(t.h), strokeWidth: mil(t.stroke ?? t.h / 8), text: t.text, rotation: t.rotation, mirrored: t.mirrored,
    ...(t.tt ? { trueType: { name: t.tt, bold: t.bold, italic: t.italic, inverted: t.inverted !== undefined } } : {}) }, { tag: 5, subs: [new Uint8Array(252)] } as PcbRawRecord);
  const s = rec.subs[0]!;
  // (the flags of a new text, unlocked)
  s.set(encodeText({ layer: L.TOP, at: { x: 0, y: 0 }, height: 1, text: '' }).subs[0]!.subarray(1, 3), 1);
  put(s, TEXT.component, 0xffff); put(s, TEXT.net, 0xffff);
  if (t.font) put(s, TEXT.font, t.font);
  if (t.inverted !== undefined) put(s, TEXT.invMargin, mil(t.inverted));
  frameLines(rec, t.text);
  if (t.frame) { put(s, TEXT.frame, 1); put(s, TEXT.invRect, 1); put(s, TEXT.invWidth, mil(t.frame[0])); put(s, TEXT.invHeight, mil(t.frame[1])); put(s, TEXT.invPlace, t.frame[2]); }
  return rec;
}

export const SAMPLES: Sample[] = [
  { text: 'Default: the quick brown fox 0123456789', x: 1200, y: 4650, h: 90, stroke: 10 },
  { text: 'Sans Serif: the quick brown fox 0123456789', x: 1200, y: 4400, h: 90, stroke: 10, font: 2 },
  { text: 'Serif: the quick brown fox 0123456789', x: 1200, y: 4150, h: 90, stroke: 8, font: 3 },
  { text: 'ÄÖÜ éñč Ω µF ±5% Ø3 25°C', x: 1200, y: 3850, h: 90, stroke: 10 },
  { text: 'Български текст: Щъркел ЖЮЯ', x: 1200, y: 3600, h: 90, stroke: 10 },
  { text: 'Arial Regular 3V3', x: 1200, y: 3250, h: 180, tt: 'Arial' },
  { text: 'Times Bold 5 V', x: 1200, y: 2950, h: 180, tt: 'Times New Roman', bold: true },
  { text: 'RESET', x: 3700, y: 3230, h: 170, tt: 'Arial', bold: true, inverted: 25 },
  { text: 'OUT', x: 4900, y: 3190, h: 170, tt: 'Arial', bold: true, inverted: 0, frame: [700, 220, 5] },
  { text: 'First line\nSecond, set\nto the left', x: 1200, y: 2200, h: 90, stroke: 10 },
  { text: 'To the\nright, in\na frame', x: 2600, y: 2200, h: 90, stroke: 10, frame: [900, 420, 7] },
  { text: 'A sentence folded at the width of its frame', x: 3800, y: 2100, h: 150, tt: 'Arial', frame: [1100, 560, 4] },
  { text: 'BOTTOM', x: 6700, y: 1300, h: 170, tt: 'Arial', bold: true, layer: L.BOTTOM_OVERLAY, mirrored: true },
  { text: 'Turned', x: 6500, y: 2300, h: 120, stroke: 14, rotation: 90 },
];

export function textBoard(samples: Sample[] = SAMPLES): PcbDocument {
  const doc = readPcbDoc(newPcbDocBytes('Text.PcbDoc'), 'Text.PcbDoc');
  addPrimRecords(doc, samples.map((t) => ({ storage: 'Texts6', rec: textRecord(t) }))).apply();
  return doc;
}
