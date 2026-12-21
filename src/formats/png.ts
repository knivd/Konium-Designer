/**
 * A PNG written from pixels: 8 bits a channel, red, green, blue and alpha, rows from the top.
 * Enough for the pictures of a board's faces that go into an exported 3D file, where there is
 * no canvas to ask (the command line) or its own encoder is not wanted.
 */
import { crc32 } from './zip';
import { deflate } from './pdf/pdfDoc';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export async function encodePng(rgba: Uint8Array, width: number, height: number): Promise<Uint8Array> {
  if (width < 1 || height < 1 || rgba.length < width * height * 4) throw new Error('encodePng: the pixels do not fill the picture');
  const row = width * 4 + 1, raw = new Uint8Array(row * height);
  // (each row with filter 0, "none": the faces are flat colours, which the compression takes well as they are)
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * row + 1);
  const head = new Uint8Array(13), dv = new DataView(head.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height);
  head[8] = 8; head[9] = 6; head[10] = 0; head[11] = 0; head[12] = 0;
  const parts = [new Uint8Array(SIGNATURE), chunk('IHDR', head), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
