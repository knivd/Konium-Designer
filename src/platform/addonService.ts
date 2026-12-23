/**
 * The program's side of the add-ons in the library (R28): the list of scripts, component libraries
 * and colour themes, one's files, publishing one, and taking one's own out. It talks to the same service as the parts do
 * (konium.app/api/library), under the same switch (network activity) and the same sign-in.
 *
 * Nothing fetched is trusted: the list is rebuilt entry by entry (model/addons.ts), and a file is
 * taken only when it is as long as the list says, has the fingerprint the list gives, and passes
 * the checks its kind passes before it is published.
 */
import {
  ADDON_FILE, ADDON_LICENCE, LIBRARY_PARTS, MAX_INDEX, MAX_LIBRARY, MAX_SCRIPT, MAX_THEME, contentProblems, describedProblems, gitBlobHex, libraryCalled, libraryFileProblems,
  readAddon, readAddonIndex, sha256Hex, type AddonEntry, type LibraryPart, type TextKind,
} from '../model/addons';
import { JSON_HEAD, LibraryError, answer, askLibrary, base64, bytesUpTo, mine } from './libraryService';

export interface AddonList { commit: string; addons: AddonEntry[] }
export interface PublishedAddon { entry: AddonEntry; commit: string; url: string; unchanged: boolean }

/** Every add-on the library lists, as of the commit named. */
export async function addonList(f: typeof fetch = fetch): Promise<AddonList> {
  const res = await askLibrary(f, '/addons', { headers: { Accept: 'application/json' } });
  // (a service deployed before the add-ons answers "Not here")
  if (res.status === 404) throw new LibraryError('The library on this service has no add-ons yet', 404);
  if (!res.ok) await answer(res);
  const bytes = await bytesUpTo(res, MAX_INDEX + 4096, 'list of add-ons');
  let v: unknown;
  try { v = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new LibraryError('The library\'s list of add-ons could not be read'); }
  const commit = typeof (v as { commit?: unknown })?.commit === 'string' && /^[0-9a-f]{40}$/.test((v as { commit: string }).commit) ? (v as { commit: string }).commit : '';
  return { commit, addons: readAddonIndex(v) };
}

/** An add-on's own file as text, held to what the list says of it. */
export async function addonText(e: AddonEntry, commit: string, f: typeof fetch = fetch): Promise<string> {
  if (e.kind === 'library') throw new LibraryError(`${e.name} is a component library, not a text`);
  const res = await askLibrary(f, `/addon/${e.kind}/${e.key}/${ADDON_FILE[e.kind]}${commit ? `?c=${commit}` : ''}`);
  if (!res.ok) await answer(res);
  const most = e.kind === 'script' ? MAX_SCRIPT : MAX_THEME;
  const bytes = await bytesUpTo(res, most, e.kind === 'script' ? 'script' : 'colour theme');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new LibraryError(`${e.name}: what the library sent is not text`); }
  if (bytes.byteLength !== e.size || (await sha256Hex(text)) !== e.sha256) throw new LibraryError(`${e.name}: what the library sent is not what its list says, so it was not taken. Read the list again and try once more`);
  const problems = contentProblems(e.kind, text);
  if (problems.length) throw new LibraryError(`${e.name} can't be used as it is`, 0, problems);
  return text;
}

/** One of a component library's files: which it is, what it is called, how many symbols or footprints it holds. */
export interface LibraryFile { part: LibraryPart; called: string; bytes: Uint8Array; holds: number }

/** A component library's files, each held to its length and to git's name for its content. */
export async function addonFiles(e: AddonEntry, commit: string, f: typeof fetch = fetch): Promise<LibraryFile[]> {
  const out: LibraryFile[] = [];
  for (const file of e.files ?? []) {
    const res = await askLibrary(f, `/addon/library/${e.key}/${LIBRARY_PARTS[file.part]}${commit ? `?c=${commit}` : ''}`);
    if (!res.ok) await answer(res);
    const bytes = await bytesUpTo(res, MAX_LIBRARY, 'library');
    if (bytes.byteLength !== file.size || (await gitBlobHex(bytes)) !== file.git) throw new LibraryError(`${e.name}: what the library sent is not what its list says, so it was not taken. Read the list again and try once more`);
    const problems = libraryFileProblems(file.part, bytes);
    if (problems.length) throw new LibraryError(`${e.name} can't be used as it is`, 0, problems);
    out.push({ part: file.part, called: file.called, bytes, holds: file.holds });
  }
  if (!out.length) throw new LibraryError(`${e.name} has no files in the library`);
  return out;
}

/** What is published: a text (a script, a colour theme), or a component library's files. */
export type AddonContent = { kind: TextKind; text: string } | { kind: 'library'; files: LibraryFile[] };
export type Publishing = { name: string; summary: string } & AddonContent;

/** What stands in the way of publishing, before anything is sent. */
export function addonProblems(a: Publishing): string[] {
  if (a.kind !== 'library') return [...describedProblems(a.name, a.summary), ...contentProblems(a.kind, a.text)];
  const none = !a.files.length ? ['Choose a symbol library, a footprint library, or both'] : [];
  return [...describedProblems(a.name, a.summary), ...none, ...a.files.flatMap((x) => [...libraryFileProblems(x.part, x.bytes), ...(x.holds ? [] : [`${x.called} is empty`])])];
}

/** Publish an add-on (or a new revision of one's own) as the one signed in. */
export async function publishAddon(a: Publishing, o: { agreed: boolean; author?: string; app?: string },
  f: typeof fetch = fetch, now = Date.now()): Promise<PublishedAddon> {
  if (!o.agreed) throw new LibraryError('An add-on is published only when it is given to the public domain');
  const problems = addonProblems(a);
  if (problems.length) throw new LibraryError('This can\'t be published as it is', 0, problems);
  // A library's files go first, one after the other, as GitHub's own requests; the service passes each on and gives back a pass for it
  let content: object;
  if (a.kind === 'library') {
    const files: object[] = [];
    for (const x of a.files) {
      const s = await mine<{ sha?: unknown; pass?: unknown }>(f, `/blob?kind=${x.part === 'sch' ? 'schlib' : 'pcblib'}`, { method: 'POST', headers: JSON_HEAD, body: `{"content":"${base64(x.bytes)}","encoding":"base64"}` }, now);
      files.push({ part: x.part, called: libraryCalled(x.part, x.called), size: x.bytes.byteLength, holds: x.holds, sha: String(s.sha ?? ''), pass: String(s.pass ?? '') });
    }
    content = { files };
  } else content = { text: a.text };
  const r = await mine<{ entry?: unknown; commit?: unknown; url?: unknown; unchanged?: unknown }>(f, '/addon', {
    method: 'POST', headers: JSON_HEAD,
    body: JSON.stringify({ kind: a.kind, name: a.name, summary: a.summary, ...content, licence: ADDON_LICENCE, ...(o.author === undefined ? {} : { author: o.author }), app: o.app ?? '' }),
  }, now);
  const entry = readAddon(r.entry);
  if (!entry) throw new LibraryError('The library\'s answer could not be read');
  const url = typeof r.url === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/tree\/[\w./-]+$/.test(r.url) ? r.url : '';
  return { entry, commit: typeof r.commit === 'string' && /^[0-9a-f]{40}$/.test(r.commit) ? r.commit : '', url, unchanged: r.unchanged === true };
}

/** Take one of one's own out of the library. */
export async function withdrawAddon(e: Pick<AddonEntry, 'kind' | 'key'>, f: typeof fetch = fetch, now = Date.now()): Promise<void> {
  await mine(f, '/addon/withdraw', { method: 'POST', headers: JSON_HEAD, body: JSON.stringify({ kind: e.kind, key: e.key }) }, now);
}
