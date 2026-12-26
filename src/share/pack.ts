/**
 * What is sealed and sent when a design is shared: one zip of its files, with a note at its head
 * saying what it is (konium-share.json). Opened again, it is somebody else's archive: names are
 * taken as names only, sizes are looked at before anything is unpacked, and the note's values are
 * checked and cut.
 */
import { unzipSync } from '../formats/inflate';
import { zipDeflated } from '../formats/zip';

export interface SharedFile { name: string; bytes: Uint8Array }
export interface ShareNote { project: string; by: string; note: string; app: string; made: number }
const HEAD = 'konium-share.json', FILES_MOST = 2000, UNPACKED_MOST = 600 * 1048576;

const cut = (v: unknown, n: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, n) : '');
export async function packDesign(files: SharedFile[], note: ShareNote): Promise<Uint8Array> {
  return zipDeflated([{ name: HEAD, bytes: new TextEncoder().encode(JSON.stringify({ v: 1, ...note })) }, ...files.map((f) => ({ name: f.name, bytes: f.bytes }))]);
}

/** The sizes a zip's directory gives, without unpacking anything. */
function sizes(b: Uint8Array): { files: number; bytes: number } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('The shared design is damaged');
  const files = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true), bytes = 0;
  for (let k = 0; k < files && p + 46 <= b.length; k++) { if (dv.getUint32(p, true) !== 0x02014b50) break; bytes += dv.getUint32(p + 24, true); p += 46 + dv.getUint16(p + 28, true) + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true); }
  return { files, bytes };
}

export function unpackDesign(b: Uint8Array): { files: SharedFile[]; note: ShareNote } {
  const s = sizes(b);
  if (s.files > FILES_MOST || s.bytes > UNPACKED_MOST) throw new Error('The shared design unpacks to more than can be opened here');
  const all = unzipSync(b, UNPACKED_MOST), head = all.find((f) => f.name === HEAD);
  let o: Record<string, unknown> = {};
  try { const v: unknown = head ? JSON.parse(new TextDecoder().decode(head.bytes)) : null; if (v && typeof v === 'object') o = v as Record<string, unknown>; } catch { /* no note: the files stand by themselves */ }
  const seen = new Set<string>();
  const files = all.flatMap((f) => {
    // A name is a file's name: no folders, no drive, none twice
    const name = cut(f.name.split(/[\\/]/).pop(), 200), k = name.toLowerCase();
    if (f === head || !name || name === '.' || name === '..' || seen.has(k)) return [];
    seen.add(k); return [{ name, bytes: f.bytes }];
  });
  if (!files.length) throw new Error('There are no documents in the shared design');
  return { files, note: { project: cut(o.project, 200), by: cut(o.by, 60), note: cut(o.note, 2000), app: cut(o.app, 40), made: typeof o.made === 'number' && Number.isFinite(o.made) ? o.made : 0 } };
}
