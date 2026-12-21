/**
 * A 3D body that is a STEP model names its model by an id; the model itself is in its file's
 * model storage: embedded, listed in Models/Data with its compressed file as Models/<n>; linked,
 * listed in ModelsNoEmbed/Data (in a library both are under Library/). When such a body goes
 * from one file to another (a footprint from a library onto a board, a component copied to
 * another board), its model goes with it: its listing as it stands, under the same id, and its
 * file. A model the board already lists under that id is not put in again, so a footprint
 * placed a hundred times brings its model once.
 *
 * (Before 26.239 a footprint's STEP bodies were left behind when it was placed, because their
 * models were: only extruded, cylinder and sphere bodies, which are complete in themselves,
 * came onto the board.)
 */
import { cfbFind, cfbPut, cfbStream, type CfbEntry } from '../formats/cfb/cfb';
import { PropertyBag } from '../formats/altium/props';
import { PCB_TAG, type PcbRawRecord } from '../formats/altium/framing';
import { REGION } from '../formats/altium/pcbLayouts';
import type { Change } from '../core/undo';

/** A model as a file lists it. */
export interface ListedModel {
  id: string; name: string;
  /** Its listing as the file has it, with its length before it. */
  record: Uint8Array;
  embedded: boolean;
  /** Its file, compressed as it is stored (an embedded model's). */
  data?: Uint8Array;
}

/** A listing's records: a length, then KEY=VALUE|… */
function split(data: Uint8Array | undefined): Uint8Array[] {
  const out: Uint8Array[] = [];
  let o = 0;
  while (data && o + 4 <= data.length) {
    const len = data[o]! | (data[o + 1]! << 8) | (data[o + 2]! << 16) | (data[o + 3]! << 24);
    if (len <= 0 || o + 4 + len > data.length) break;
    out.push(data.subarray(o, o + 4 + len));
    o += 4 + len;
  }
  return out;
}
const join = (parts: Uint8Array[]): Uint8Array => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const count = (n: number): Uint8Array => { const h = new Uint8Array(4); new DataView(h.buffer).setUint32(0, n, true); return h; };
const idOf = (record: Uint8Array): string => (PropertyBag.parse(record.subarray(4)).get('ID') ?? '').toUpperCase();
const storageOf = (embedded: boolean, prefix: string): string => `${prefix}${embedded ? 'Models' : 'ModelsNoEmbed'}`;

/** What was read of a file's listings, by the listing read (a file that is edited gets new listings). */
const read = new WeakMap<Uint8Array, Map<string, ListedModel>>();

/** The models a file lists, by id: the embedded ones with their files, then the linked ones. `prefix`: 'Library/' in a library. */
export function listedModels(root: CfbEntry, prefix = ''): Map<string, ListedModel> {
  const out = new Map<string, ListedModel>();
  for (const embedded of [true, false]) {
    const storage = storageOf(embedded, prefix), data = cfbStream(root, `${storage}/Data`);
    if (!data) continue;
    let found = read.get(data);
    if (!found) {
      found = new Map();
      split(data).forEach((record, i) => {
        const bag = PropertyBag.parse(record.subarray(4)), id = (bag.get('ID') ?? '').toUpperCase();
        if (!id || found!.has(id)) return;
        const file = embedded ? cfbStream(root, `${storage}/${i}`) : undefined;
        if (embedded && !file) return;                             // (listed, its file gone: nothing to bring)
        found!.set(id, { id, name: bag.get('NAME') ?? '', record, embedded, data: file });
      });
      read.set(data, found);
    }
    for (const [id, m] of found) if (!out.has(id)) out.set(id, m);
  }
  return out;
}

/**
 * The model a body's record names: its id for a body that is a STEP model, null for a body that
 * is complete in itself (extruded, cylinder, sphere), undefined where the record cannot be read.
 */
export function stepModelId(rec: PcbRawRecord): string | null | undefined {
  const s = rec.subs[0];
  if (!s || s.length < REGION.propsAt + 4) return undefined;
  try {
    const len = new DataView(s.buffer, s.byteOffset, s.byteLength).getUint32(REGION.propsAt, true) & 0x00ffffff;
    const bag = PropertyBag.parse(s.subarray(REGION.propsAt + 4, REGION.propsAt + 4 + len));
    return bag.int('MODEL.MODELTYPE') === 1 ? (bag.get('MODELID') ?? '').toUpperCase() : null;
  } catch { return undefined; }
}

/** The models the STEP bodies among some records name, as their file lists them (those it does list). */
export function modelsOf(records: Iterable<PcbRawRecord>, root: CfbEntry | undefined, prefix = ''): ListedModel[] {
  if (!root) return [];
  let listed: Map<string, ListedModel> | null = null;
  const out = new Map<string, ListedModel>();
  for (const rec of records) {
    if (rec.tag !== PCB_TAG.MODEL) continue;
    const id = stepModelId(rec);
    if (!id || out.has(id)) continue;
    const m = (listed ??= listedModels(root, prefix)).get(id);
    if (m) out.set(id, m);
  }
  return [...out.values()];
}

/** Whether a footprint's record goes onto a board: all do but a body whose STEP model does not come with it. */
export function goesOnBoard(rec: PcbRawRecord, models: ReadonlySet<string>): boolean {
  if (rec.tag !== PCB_TAG.MODEL) return true;
  const id = stepModelId(rec);
  return id === null || (id !== undefined && models.has(id));
}

/** Models put into a board's file, as an undoable change. One the file lists already (by its id) is left as it is. */
export function carryModels(root: CfbEntry, models: readonly ListedModel[]): Change {
  type Undo = { storage: string; data: Uint8Array | undefined; head: Uint8Array | undefined; files: number[] };
  let undo: Undo[] = [];
  return {
    apply() {
      undo = [];
      for (const embedded of [true, false]) {
        const mine = models.filter((m) => m.embedded === embedded);
        if (!mine.length) continue;
        const storage = storageOf(embedded, ''), data = cfbStream(root, `${storage}/Data`), head = cfbStream(root, `${storage}/Header`);
        const list = split(data), have = new Set(list.map(idOf)), files: number[] = [];
        for (const m of mine) {
          if (have.has(m.id)) continue;
          have.add(m.id);
          if (embedded && m.data) { cfbPut(root, `${storage}/${list.length}`, m.data); files.push(list.length); }
          list.push(m.record);
        }
        if (list.length === split(data).length) continue;
        cfbPut(root, `${storage}/Data`, join(list));
        cfbPut(root, `${storage}/Header`, count(list.length));
        undo.push({ storage, data, head, files });
      }
    },
    revert() {
      for (const u of undo) {
        cfbPut(root, `${u.storage}/Data`, u.data ?? new Uint8Array(0));
        cfbPut(root, `${u.storage}/Header`, u.head ?? count(0));
        const st = cfbFind(root, u.storage);
        if (st) st.children = st.children.filter((c) => !u.files.includes(Number(c.name)) || !/^\d+$/.test(c.name));
      }
      undo = [];
    },
  };
}
