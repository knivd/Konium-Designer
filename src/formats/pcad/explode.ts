/**
 * The packing of P-CAD's binary files: blocks, each `II`, 2, 4, a u16, the packed length (u16) and a stream of
 * PKWARE's Data Compression Library, as Mark Adler's description of it has it: a bit 0 and a byte, or a bit 1
 * and a length and a distance back, both in fixed codes, the low bits first.
 */

/** Code lengths written as runs: the low four bits a length, the high four how many more of it. */
function codes(runs: number[]): { count: number[]; symbol: number[] } {
  const lens = runs.flatMap((r) => Array<number>((r >> 4) + 1).fill(r & 15)), count = Array<number>(16).fill(0), at = Array<number>(17).fill(0), symbol: number[] = [];
  for (const l of lens) count[l]!++;
  count[0] = 0;
  for (let i = 1; i < 16; i++) at[i + 1] = at[i]! + count[i]!;
  lens.forEach((l, i) => { symbol[at[l]!++] = i; });
  return { count, symbol };
}
const LENGTH = codes([2, 35, 36, 53, 38, 23]), DISTANCE = codes([2, 20, 53, 230, 247, 151, 248]);
const BASE = [3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264], MORE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];
const END = 519, MOST = 1 << 22;

/** One stream, from `at`: what it holds. Throws when it is not one, or runs past the end. */
export function explode(d: Uint8Array, at: number, end = d.length): Uint8Array {
  const dict = d[at + 1]!;
  if (d[at] !== 0 || !(dict >= 4 && dict <= 6)) throw new Error('packed in a way that is not known');
  let pos = (at + 2) * 8, out = new Uint8Array(65_536), n = 0;
  const last = end * 8;
  const bit = (): number => { if (pos >= last) throw new Error('cut short'); const b = (d[pos >> 3]! >> (pos & 7)) & 1; pos++; return b; };
  const bits = (k: number): number => { let v = 0; for (let i = 0; i < k; i++) v |= bit() << i; return v; };
  const code = (t: { count: number[]; symbol: number[] }): number => {
    let c = 0, first = 0, index = 0;
    for (let l = 1; l < 16; l++) {
      c |= bit() ^ 1;
      const k = t.count[l]!;
      if (c < first + k) return t.symbol[index + c - first]!;
      index += k; first = (first + k) << 1; c <<= 1;
    }
    throw new Error('packed in a way that is not known');
  };
  for (;;) {
    let len = 1, back = 0, byte = 0;
    if (bit()) {
      const s = code(LENGTH);
      len = BASE[s]! + bits(MORE[s]!);
      if (len === END) return out.subarray(0, n);
      const k = len === 2 ? 2 : dict;
      back = (code(DISTANCE) << k) + bits(k) + 1;
      if (back > n) throw new Error('packed in a way that is not known');
    } else byte = bits(8);
    if (n + len > out.length) { if (n + len > MOST) throw new Error('unpacks to too much'); const more = new Uint8Array(out.length * 2 + len); more.set(out); out = more; }
    if (!back) out[n++] = byte; else for (let i = 0; i < len; i++, n++) out[n] = out[n - back]!;
  }
}

export const isPacked = (d: Uint8Array): boolean => d.length > 10 && d[0] === 0x49 && d[1] === 0x49 && d[2] === 2 && d[3] === 4 && d[8] === 0 && d[9]! >= 4 && d[9]! <= 6;
/** A file's blocks unpacked. */
export function unpack(d: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let total = 0;
  for (let p = 0; p + 8 <= d.length;) {
    if (d[p] !== 0x49 || d[p + 1] !== 0x49 || d[p + 2] !== 2 || d[p + 3] !== 4) { if (!out.length) throw new Error('not a P-CAD file'); break; }
    const n = d[p + 6]! | (d[p + 7]! << 8), b = explode(d, p + 8, Math.min(d.length, p + 8 + n)).slice();
    total += b.length;
    if (total > 1 << 28) throw new Error('unpacks to too much');
    out.push(b);
    p += 8 + n;
  }
  return out;
}
