import { schStorage, storedFile, type StoredFile } from '../../formats/altium/schdoc';
import type { SchDocument } from '../../model/sch';
import { inflateRawSync } from '../../formats/inflate';
import { pictureType, type PictureFile } from '../../formats/picture';

/**
 * Pictures embedded in a schematic (Place › Drawing Tools › Graphic with Embed Image): the
 * Storage stream keeps each file zlib-compressed. Its file is there at once (what a print or an
 * SVG takes); drawing it on screen waits for the browser to read it, and `ready` runs then.
 * Linked (not embedded) pictures stay placeholders.
 */
type Entry = HTMLImageElement | 'pending' | 'failed';
/** By the sheet's store (a picture added to it gives it a new one), or by the sheet that has none. */
const decoded = new WeakMap<object, Map<string, { img: HTMLImageElement | null; file?: PictureFile; waiting?: Set<() => void> }>>();
const stores = new WeakMap<object, StoredFile[]>();

/** The picture of an image record: its file (at once), and its drawing once the browser has read it (`ready` runs then). */
export function embeddedPicture(doc: SchDocument, fileName: string, ready: () => void): { img: HTMLImageElement | null; file?: PictureFile } {
  const at = doc.cfb ?? doc;
  let m = decoded.get(at);
  if (!m) { m = new Map(); decoded.set(at, m); }
  let e = m.get(fileName);
  if (!e) {
    let files = stores.get(at);
    if (!files) { files = schStorage(doc); stores.set(at, files); }
    e = { img: null };
    m.set(fileName, e);
    try {
      const f = storedFile(files, fileName), bytes = f && inflateRawSync(f.data.subarray(2)), type = bytes && pictureType(bytes);
      if (bytes && type) e.file = { type, bytes };
    } catch { /* not a picture that can be read: a crossed box */ }
    if (e.file && typeof Image !== 'undefined') {
      const was = e, waiting = (e.waiting = new Set()), url = URL.createObjectURL(new Blob([e.file.bytes as BlobPart], { type: e.file.type })), img = new Image();
      img.src = url;
      img.decode().then(() => { was.img = img; }, () => { was.file = undefined; }).finally(() => { URL.revokeObjectURL(url); was.waiting = undefined; for (const f of waiting) f(); });
    }
  }
  e.waiting?.add(ready);
  return e;
}

/**
 * Linked pictures (Place › Graphic, Embed Image off): the file picked this session, by its
 * FILENAME, so the sheet shows it; a linked picture from elsewhere stays a crossed box.
 */
const linked = new Map<string, Entry>();
export function linkImage(fileName: string, bytes: Uint8Array, ready: () => void): void {
  const type = pictureType(bytes);
  if (!type || typeof Image === 'undefined') { linked.set(fileName.toLowerCase(), 'failed'); return; }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const img = new Image();
  linked.set(fileName.toLowerCase(), 'pending');
  img.onload = () => { linked.set(fileName.toLowerCase(), img); ready(); };
  img.onerror = () => linked.set(fileName.toLowerCase(), 'failed');
  img.src = url;
}
export function linkedImage(fileName: string): HTMLImageElement | null {
  const e = linked.get(fileName.toLowerCase()) ?? linked.get(fileName.split(/[\\/]/).pop()!.toLowerCase());
  return e && typeof e !== 'string' ? e : null;
}
/** The picture's own width / height, when known (Keep Aspect). */
export function imageAspect(fileName: string): number | null {
  const i = linkedImage(fileName);
  return i && i.naturalHeight ? i.naturalWidth / i.naturalHeight : null;
}
