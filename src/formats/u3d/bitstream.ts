/**
 * U3D's bit stream (ECMA-363, "Bit Encoding Algorithm"): every value of a block, plain or
 * compressed, goes through one range coder with 16-bit bounds. A plain byte is a symbol of a
 * fixed context of 256 equal chances, its bits swapped end for end, so while nothing compressed
 * has been written the stream is the bytes themselves, the lowest first. A compressed value is a
 * symbol of a context: a static one (a range: every value below it equally likely, used for an
 * index into a list of known length) or an adaptive one that counts what it has seen, with
 * symbol 0 as the escape that says "new: the value follows in full".
 *
 * Written from the standard's description and checked against the reference encoder of the
 * U3D sample software: what this writes for a mesh is, byte for byte, what that writes
 * (tests/u3d237.test.ts, tests/tools/u3d).
 */

/** Contexts at and above this are static: the range is the context less this. */
export const STATIC_FULL = 0x400;
/** The widest static range that is still coded: at or past it a value is written in full. */
export const MAX_RANGE = STATIC_FULL + 0x3fff;
const CONTEXT8 = 0;
const HALF = 0x8000, NOT_HALF = 0x7fff, QUARTER = 0x4000;
const SWAP8 = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15];
/** An adaptive context's counts are halved once their sum reaches this. */
const ELEPHANT = 0x1fff;
const MAX_SYMBOL = 0xffff, GROW = 32;

/** The adaptive contexts' histograms: how often each symbol came, and the sums from each symbol up. */
class Contexts {
  private count = new Map<number, number[]>();
  private cum = new Map<number, number[]>();
  private dynamic(c: number): boolean { return c !== CONTEXT8 && c < STATIC_FULL; }
  add(c: number, symbol: number): void {
    if (!this.dynamic(c) || symbol >= MAX_SYMBOL) return;
    let cnt = this.count.get(c), cum = this.cum.get(c);
    if (!cnt || !cum || cnt.length <= symbol) {
      const n = symbol + GROW, nc = new Array<number>(n).fill(0), nm = new Array<number>(n).fill(0);
      if (!cnt || !cum) { nc[0] = 1; nm[0] = 1; } else { for (let i = 0; i < cnt.length; i++) { nc[i] = cnt[i]!; nm[i] = cum[i]!; } }
      cnt = nc; cum = nm;
      this.count.set(c, cnt); this.cum.set(c, cum);
    }
    if (cum[0]! >= ELEPHANT) {
      let acc = 0;
      for (let i = cum.length - 1; i >= 0; i--) { cnt[i] = cnt[i]! >> 1; acc += cnt[i]!; cum[i] = acc; }
      cnt[0] = cnt[0]! + 1; cum[0] = cum[0]! + 1;
    }
    cnt[symbol] = cnt[symbol]! + 1;
    for (let i = 0; i <= symbol; i++) cum[i] = cum[i]! + 1;
  }
  frequency(c: number, symbol: number): number {
    if (!this.dynamic(c)) return 1;
    const cnt = this.count.get(c);
    if (cnt && symbol < cnt.length) return cnt[symbol]!;
    return symbol === 0 && !cnt ? 1 : 0;
  }
  cumulative(c: number, symbol: number): number {
    if (!this.dynamic(c)) return symbol - 1;
    const cum = this.cum.get(c);
    if (!cum) return 0;
    return symbol < cum.length ? cum[0]! - cum[symbol]! : cum[0]!;
  }
  total(c: number): number {
    if (this.dynamic(c)) return this.cum.get(c)?.[0] ?? 1;
    return c === CONTEXT8 ? 256 : c - STATIC_FULL;
  }
}

export class BitWriter {
  private bytes: number[] = [];
  private cur = 0; private n = 0;
  private high = 0xffff; private low = 0; private underflow = 0;
  private contexts = new Contexts();
  private compressed = false;

  private bit(b: number): void {
    this.cur |= (b & 1) << this.n;
    if (++this.n === 8) { this.bytes.push(this.cur); this.cur = 0; this.n = 0; }
  }
  /** A symbol of a context into the coder; true when it had to go as the escape (the value then follows in full). */
  private symbol(context: number, value: number): boolean {
    let symbol = value + 1;
    const total = this.contexts.total(context);
    let cum = this.contexts.cumulative(context, symbol), freq = this.contexts.frequency(context, symbol);
    if (freq === 0) { symbol = 0; cum = this.contexts.cumulative(context, 0); freq = this.contexts.frequency(context, 0); }
    const escape = symbol === 0;
    const range = this.high + 1 - this.low;
    this.high = this.low - 1 + Math.floor((range * (cum + freq)) / total);
    this.low = this.low + Math.floor((range * cum) / total);
    this.contexts.add(context, symbol);
    let bit = this.low >> 15;
    while ((this.high & HALF) === (this.low & HALF)) {
      this.high = ((this.high & NOT_HALF) << 1) | 1;
      this.bit(bit);
      while (this.underflow > 0) { this.underflow--; this.bit(~bit & 1); }
      this.low = (this.low & NOT_HALF) << 1;
      bit = this.low >> 15;
    }
    // The bounds have closed in on the middle from both sides: their second bits are taken out and owed
    while ((this.high & QUARTER) === 0 && (this.low & QUARTER) === QUARTER) {
      this.high = (((this.high & NOT_HALF) << 1) | HALF | 1) & 0xffff;
      this.low = (this.low << 1) & NOT_HALF;
      this.underflow++;
    }
    return escape;
  }

  u8(v: number): void { const x = v & 0xff; this.symbol(CONTEXT8, (SWAP8[x & 15]! << 4) | SWAP8[x >> 4]!); }
  u16(v: number): void { this.u8(v); this.u8(v >> 8); }
  u32(v: number): void { this.u16(v & 0xffff); this.u16((v >>> 16) & 0xffff); }
  f32(v: number): void { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v, true); this.u32(b.getUint32(0, true)); }
  string(s: string): void { const b = new TextEncoder().encode(s); this.u16(b.length); for (const c of b) this.u8(c); }
  /** A value by a context; in full where the context is too wide to be coded, or where the value is new to an adaptive one. */
  compressedU32(context: number, v: number): void {
    this.compressed = true;
    if (context !== CONTEXT8 && context < MAX_RANGE) {
      if (this.symbol(context, v)) { this.u32(v); this.contexts.add(context, v + 1); }
    } else this.u32(v);
  }
  /** To the next multiple of four bytes from the start (the place of a block's parts inside it). */
  alignTo4(): void { while (this.n !== 0 || this.bytes.length % 4) this.bit(0); }
  /**
   * The block's data. Where compressed values were written the coder is emptied by eight zero bytes
   * (as the reference encoder's blocks end) and the last byte filled out.
   */
  data(): Uint8Array {
    if (this.compressed) { this.u32(0); this.u32(0); }
    while (this.n !== 0) this.bit(0);
    return Uint8Array.from(this.bytes);
  }
}
