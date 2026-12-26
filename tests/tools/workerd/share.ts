/** What the program does with a shared design's service, for main.mjs: `f` reaches the version control Worker in Cloudflare's runtime. */
import { newOwnerSecret, newShareKey } from '../../../src/share/link';
import { extendShare, fetchNotes, fetchShare, sendNote, sendShare, shareInfo, stopShare } from '../../../src/platform/shareService';

const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
const no = async (p: Promise<unknown>): Promise<string> => p.then(() => 'taken', (e: Error) => e.message);
export async function shareFlow(f: typeof fetch, say: (step: string, right: boolean, what: string) => void, blobs: () => Promise<string[]>): Promise<void> {
  const k = newShareKey(), o = newOwnerSecret(), design = new Uint8Array(300_000).map((_, i) => (i * 7919) & 255), te = (s: string) => new TextEncoder().encode(s);
  say('a link that leads to nothing', (await no(shareInfo(k, f))).startsWith('There is no design here'), '');
  const i = await sendShare(k, o, design, 7, f); say('a design shared', i.version === 1 && Math.abs(i.until - Date.now() - 7 * 86_400_000) < 60_000, JSON.stringify(i));
  const got = await fetchShare(k, f); say('opened by its link, byte for byte', got.version === 1 && got.design.length === design.length && got.design.every((b, n) => b === design[n]), String(got.design.length));
  for (let n = 1; n <= 3; n++) await sendNote(k, te(`comment ${n}`), f);
  const l = await fetchNotes(k, 1, f); say('comments in order, after the one last seen', l.info.notes === 3 && l.list.map((x) => new TextDecoder().decode(x.data!)).join() === 'comment 2,comment 3', JSON.stringify(l.list.map((x) => x.n)));
  say('another\'s secret stops nothing', (await no(stopShare(k, newOwnerSecret(), f))).startsWith('Only whoever'), '');
  const v = await sendShare(k, o, te('a newer version of the design, quite another'), 7, f); say('a newer version under the same link', v.version === 2 && v.notes === 3, JSON.stringify(v));
  say('kept longer', (await extendShare(k, o, 90, f)).until > i.until, '');
  say('one blob in the bucket', (await blobs()).length === 1, (await blobs()).join());
  await stopShare(k, o, f); say('stopped: nothing left of it', (await blobs()).length === 0 && (await no(fetchNotes(k, 0, f))).startsWith('There is no design here'), '');
  say('the same link used anew starts empty', (await sendShare(k, o, design, 30, f)).notes === 0, '');
}
