/**
 * The faces the program carries, read on the spot: Arimo, the metric twin of Arial, and Tinos, the
 * twin of Times New Roman, regular and bold, each in its Latin, Latin Extended, Cyrillic and Greek
 * parts (fonts.ts has the same files for a PDF). Unpacked the first time they are asked for.
 */
import { faces as packed } from 'virtual:pdffonts';
import { inflateRawSync } from '../inflate';
import { readTtf, type TtfFont } from './ttf';

export type FaceName = 'sans' | 'sansBold' | 'serif' | 'serifBold';
const read = new Map<FaceName, TtfFont[]>();

export function ownFace(name: FaceName): TtfFont[] {
  let got = read.get(name);
  if (!got) {
    // (gzip as Node writes it: ten bytes of head, no name, eight bytes of tail)
    got = packed[name].map((b64) => { const bin = atob(b64), z = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) z[i] = bin.charCodeAt(i); return readTtf(inflateRawSync(z.subarray(10, z.length - 8))); });
    read.set(name, got);
  }
  return got;
}
