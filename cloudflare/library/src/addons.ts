/**
 * Add-ons in the library (R28): scripts, component libraries and colour themes published from
 * Konium Designer, kept in the library's repository beside the parts and given to the public domain
 * as they are.
 *
 * GET  /addons                          { commit, addons, licence }: every add-on's entry, as of that commit
 * GET  /addon/<kind>/<key>/<file>?c=    an add-on's own file (script.js, theme.json, library.SchLib, library.PcbLib) or its entry, at that commit
 * POST /addon  { kind, name, summary, text, licence, author, app }   (signed in) publishes one, or a new revision of one's own;
 *              a component library has `files` in place of `text`: [{ part, called, size, holds, sha, pass }], each sent before
 *              by POST /blob?kind=schlib|pcblib (handler.ts), as a part's files are
 * POST /addon/withdraw  { kind, key }   (signed in) takes one of one's own out: its folder and its entry in the list
 *
 * The repository is the truth: the list is `addons/index.json` there, written in the same commit
 * as the add-on it lists, so nothing is kept here but the counts for the limits. An add-on taken
 * out of the repository by hand (its folder, and its lines in the list) is gone from the program's
 * list within a minute.
 *
 * What a sender can't do: choose a path (it is made here from the kind and the name); send anything
 * but text of the kind's own form (a script is checked as plain text, a theme is read and written
 * again field by field); take another's name (an add-on is published again only by whoever
 * published it); write a commit message of their own. A script is never run here, and is passed
 * on as plain text that no browser takes for a page or a program.
 */
import {
  ADDON_ENTRY, ADDON_FILE, ADDON_INDEX, ADDON_KEY, ADDON_KINDS, ADDON_LICENCE, ADDONS_MOST, KIND_NAMES, LIBRARY_ORDER, LIBRARY_PARTS, MAX_INDEX, MAX_SCRIPT,
  addonFolder, addonIndexText, addonKey, addonName, addonSummary, contentProblems, contentText, describedProblems, readAddonFiles, readAddonIndex, scriptRunsOn, sha256Hex,
  type AddonEntry, type AddonFile, type AddonKind, type LibraryPart,
} from '../../../src/model/addons';
import { forMessage, shownName } from '../../../src/model/worldLibrary';
import { jsonUpTo } from '../../body';
import type { Contributor, Taken } from './store';

/** What the add-ons need of the service around them (handler.ts gives it). */
export interface AddonTools {
  fetchFn: typeof fetch; now: number; stamp: string; day: string;
  repo: string; branch: string;
  reply(body: object, status?: number): Response;
  cors: Record<string, string>;
  rawUrl(ref: string, path: string): string;
  gh(method: string, path: string, body?: BodyInit): Promise<Response>;
  ghJson(method: string, path: string, body?: object): Promise<Record<string, unknown>>;
  /** One more of a kind today for whoever asks (by where they ask from, or by who they are), if the limit allows. */
  take(who: string, kind: string, limit: number): Promise<Taken>;
  client(): Promise<string>;
  /** The name (git's) of a library file sent before, when its pass is this contributor's, for this kind and this length. */
  sentFile(uid: string, part: LibraryPart, size: number, v: unknown): Promise<string | null>;
  limits: { fetch: number; publish: number };
}

/** The list as last read, for a minute (for each way of reaching GitHub: the tests' stand-ins each have their own). */
const MEMO_MS = 60_000;
interface Memo { at: number; where: string; commit: string; list: AddonEntry[] }
const memos = new WeakMap<typeof fetch, Memo>();

const isCommit = (s: string): boolean => /^[0-9a-f]{40}$/.test(s);

async function headOf(t: Pick<AddonTools, 'branch' | 'ghJson'>): Promise<string> {
  const head = String((((await t.ghJson('GET', `/git/ref/heads/${t.branch}`)).object ?? {}) as { sha?: string }).sha ?? '');
  if (!isCommit(head)) throw new Error('the repository named no commit');
  return head;
}

/** The list as a commit has it (none yet: an empty list). */
async function indexAt(t: Pick<AddonTools, 'fetchFn' | 'rawUrl'>, commit: string): Promise<AddonEntry[]> {
  // (called by itself, not as t's own: Cloudflare's fetch refuses to be called as a member of something else, "Illegal invocation")
  const { fetchFn } = t, res = await fetchFn(t.rawUrl(commit, ADDON_INDEX));
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`the list: ${res.status}`);
  if (Number(res.headers.get('Content-Length') ?? 0) > MAX_INDEX) throw new Error('the list is too long');
  const text = await res.text();
  if (text.length > MAX_INDEX) throw new Error('the list is too long');
  return readAddonIndex(JSON.parse(text));
}

/** An add-on's own files in the repository, by name. */
const filesOf = (e: Pick<AddonEntry, 'kind' | 'files'>): string[] => (e.kind === 'library' ? (e.files ?? []).map((f) => LIBRARY_PARTS[f.part]) : [ADDON_FILE[e.kind]]);
const allFiles = (kind: AddonKind): string[] => (kind === 'library' ? LIBRARY_ORDER.map((p) => LIBRARY_PARTS[p]) : [ADDON_FILE[kind]]);

export async function listed(t: Pick<AddonTools, 'fetchFn' | 'now' | 'repo' | 'branch' | 'rawUrl' | 'ghJson'>): Promise<Memo> {
  const where = `${t.repo}@${t.branch}`, had = memos.get(t.fetchFn);
  if (had && had.where === where && t.now >= had.at && t.now - had.at < MEMO_MS) return had;
  const commit = await headOf(t);
  const memo = { at: t.now, where, commit, list: had && had.where === where && had.commit === commit ? had.list : await indexAt(t, commit) };
  memos.set(t.fetchFn, memo);
  return memo;
}

/** The requests that need no sign-in; null when the path is none of them. */
export async function addonPublic(t: AddonTools, req: Request, url: URL, path: string): Promise<Response | null> {
  if (req.method === 'GET' && path === '/addons') {
    if (!(await t.take(await t.client(), 'fetch', t.limits.fetch)).ok) return t.reply({ error: `That's today's ${t.limits.fetch} look-ups in the library from here: the count starts again tomorrow (UTC)` }, 429);
    try {
      const m = await listed(t);
      return t.reply({ commit: m.commit, addons: m.list, licence: ADDON_LICENCE });
    } catch (e) {
      console.log(`library: add-ons: ${(e as Error).message}`);
      return t.reply({ error: 'The list of add-ons couldn\'t be read from the repository: try again shortly' }, 502);
    }
  }
  const file = /^\/addon\/([a-z]+)\/([^/]+)\/([^/]+)$/.exec(path);
  if (req.method === 'GET' && file) {
    const kind = ADDON_KINDS.find((k) => k === file[1]), key = file[2]!, name = file[3]!;
    if (!kind || !ADDON_KEY.test(key)) return t.reply({ error: 'Not an add-on' }, 400);
    if (!allFiles(kind).includes(name) && name !== ADDON_ENTRY) return t.reply({ error: 'Not an add-on\'s file' }, 404);
    const c = url.searchParams.get('c') ?? '', at = isCommit(c);
    const { fetchFn } = t, res = await fetchFn(t.rawUrl(at ? c : t.branch, `${addonFolder(kind, key)}/${name}`));
    if (!res.ok) return t.reply({ error: 'That add-on isn\'t in the library' }, 404);
    // (passed on as it is, and as nothing a browser would run or show as a page: a script here is text to be read)
    return new Response(res.body, { headers: {
      ...t.cors, 'Content-Type': name === ADDON_ENTRY || kind === 'theme' ? 'application/json' : kind === 'library' ? 'application/octet-stream' : 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'default-src \'none\'; sandbox', 'Cache-Control': at ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
    } });
  }
  return null;
}

export interface AddonPublisher { uid: string; by: string; contributor: Contributor | null; keepName(name: string): Promise<void> }

interface TreeFile { path: string; mode: '100644'; type: 'blob'; content?: string; sha?: string | null }

/**
 * One commit on the branch's head: `make` says, from the list as it stands there, what to write and
 * what the list becomes, or answers in place of it. Tried again on the new head when something else
 * went into the repository meanwhile.
 */
async function commitOnHead(t: AddonTools, make: (list: AddonEntry[], head: string) => Promise<Response | { files: TreeFile[]; next: AddonEntry[]; message: string; author: { name: string; email: string }; done(commit: string): Promise<Response> }>): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const head = await headOf(t);
    const m = await make(await indexAt(t, head), head);
    if (m instanceof Response) return m;
    const base = String((((await t.ghJson('GET', `/git/commits/${head}`)).tree ?? {}) as { sha?: string }).sha ?? '');
    const tree = await t.ghJson('POST', '/git/trees', { base_tree: base, tree: [{ path: ADDON_INDEX, mode: '100644', type: 'blob', content: addonIndexText(m.next) }, ...m.files] });
    const commit = String((await t.ghJson('POST', '/git/commits', { message: m.message, tree: tree.sha, parents: [head], author: { ...m.author, date: t.stamp } })).sha ?? '');
    const moved = await t.gh('PATCH', `/git/refs/heads/${t.branch}`, JSON.stringify({ sha: commit, force: false }));
    if (moved.ok) {
      memos.set(t.fetchFn, { at: t.now, where: `${t.repo}@${t.branch}`, commit, list: readAddonIndex({ addons: m.next }) });
      return m.done(commit);
    }
    // Not a fast-forward: something else went into the repository meanwhile, so the list is read again
    if (moved.status !== 422 && moved.status !== 409) throw new Error(`GitHub PATCH /git/refs: ${moved.status} ${(await moved.text()).slice(0, 160)}`);
  }
  throw new Error('the repository was busy');
}
const written = (path: string, content: string): TreeFile => ({ path, mode: '100644', type: 'blob', content });
const gone = (path: string): TreeFile => ({ path, mode: '100644', type: 'blob', sha: null });
const mailOf = (by: string): string => `${by}@parts.konium.app`;

/** POST /addon: an add-on published, or one's own published again. */
export async function addonPublish(t: AddonTools, req: Request, who: AddonPublisher): Promise<Response> {
  const body = await jsonUpTo<{ kind?: unknown; name?: unknown; summary?: unknown; text?: unknown; files?: unknown; licence?: unknown; author?: unknown; app?: unknown }>(req, MAX_SCRIPT * 2 + 8192);
  if (body === 'long') return t.reply({ error: 'That is too long for the library' }, 413);
  if (body === 'bad' || !body || typeof body !== 'object') return t.reply({ error: 'Not an add-on' }, 400);
  const kind = ADDON_KINDS.find((k) => k === body.kind);
  if (!kind) return t.reply({ error: 'Not an add-on of a kind the library takes' }, 400);
  const word = KIND_NAMES[kind].one.toLowerCase();
  const problems = [...describedProblems(body.name, body.summary), ...(kind === 'library' ? [] : contentProblems(kind, body.text))];
  if (problems.length) return t.reply({ error: `This ${word} can't be published as it is`, problems }, 400);
  if (body.licence !== ADDON_LICENCE) return t.reply({ error: 'The library takes add-ons given to the public domain (CC0 1.0) only' }, 400);
  const name = addonName(body.name), summary = addonSummary(body.summary), key = addonKey(name), folder = addonFolder(kind, key);

  // What it is made of: a text in the commit itself, or the files sent before it
  const own: TreeFile[] = [];
  let content: Pick<AddonEntry, 'size' | 'sha256' | 'runsOn' | 'files'>;
  if (kind === 'library') {
    const sent = Array.isArray(body.files) ? body.files as { part?: unknown; size?: unknown; sha?: unknown }[] : [];
    const files: AddonFile[] | null = readAddonFiles(sent.map((f) => (f && typeof f === 'object' ? { ...f, git: f.sha } : f)));
    if (!files) return t.reply({ error: 'A component library is a symbol library, a footprint library, or both' }, 400);
    for (const f of files) {
      const sha = await t.sentFile(who.uid, f.part, f.size, sent.find((x) => x.part === f.part));
      if (sha !== f.git) return t.reply({ error: 'The library\'s files must be sent again: their passes ran out' }, 400);
      own.push({ path: `${folder}/${LIBRARY_PARTS[f.part]}`, mode: '100644', type: 'blob', sha });
    }
    content = { size: files.reduce((n, f) => n + f.size, 0), sha256: '', files };
  } else {
    const text = contentText(kind, body.text as string, name);
    own.push(written(`${folder}/${ADDON_FILE[kind]}`, text));
    content = { size: new TextEncoder().encode(text).byteLength, sha256: await sha256Hex(text), ...(kind === 'script' ? { runsOn: scriptRunsOn(text) } : {}) };
  }
  const same = (e: AddonEntry): boolean => e.name === name && e.summary === summary && e.sha256 === content.sha256 && JSON.stringify(e.files ?? null) === JSON.stringify(content.files ?? null);
  const author = body.author === undefined ? (who.contributor?.name ?? '') : shownName(body.author);
  const app = typeof body.app === 'string' && /^[\w.]{1,20}$/.test(body.app) ? body.app : '';
  const url = `https://github.com/${t.repo}/tree/${t.branch}/${folder}`;
  let counted = false;

  try {
    return await commitOnHead(t, async (list, head) => {
      const had = list.find((e) => e.kind === kind && e.key === key);
      if (had && had.by !== who.by) return t.reply({ error: `There is a ${word} called ${had.name} in the library already, published by ${had.author || had.by}: give yours another name`, entry: had }, 409);
      if (had && same(had)) return t.reply({ ok: true, unchanged: true, entry: had, commit: head, url });
      if (!had && list.length >= ADDONS_MOST) return t.reply({ error: 'The library holds as many add-ons as it can for now' }, 507);
      if (!counted) {
        if (!(await t.take(who.uid, 'addon', t.limits.publish)).ok) return t.reply({ error: `That's today's ${t.limits.publish} add-ons published: the count starts again tomorrow (UTC)` }, 429);
        counted = true;
      }
      const entry: AddonEntry = { kind, key, name, summary, by: who.by, author, published: t.stamp, revision: (had?.revision ?? 0) + 1, licence: ADDON_LICENCE, app, ...content };
      return {
        next: [...list.filter((e) => e !== had), entry],
        files: [written(`${folder}/${ADDON_ENTRY}`, `${JSON.stringify(entry, null, 1)}\n`), ...own,
          // (a file the earlier revision had and this one has not)
          ...(had ? filesOf(had).filter((f) => !filesOf(entry).includes(f)).map((f) => gone(`${folder}/${f}`)) : [])],
        // (the add-on's own words go into the message on one line, with nothing a repository's site reads as a mention or a reference)
        message: `${had ? 'Update' : 'Add'} ${word}: ${forMessage(name)}${had ? `, revision ${entry.revision}` : ''}\n\nPublished from Konium Designer${app ? ` ${app}` : ''} by ${author ? `${forMessage(author)} (${who.by})` : who.by}, under ${ADDON_LICENCE}.\n`,
        author: { name: forMessage(author) || who.by, email: mailOf(who.by) },
        done: async (commit) => { await who.keepName(author); return t.reply({ ok: true, entry, commit, url }); },
      };
    });
  } catch (e) {
    console.log(`library: add-on: ${(e as Error).message}`);
    return t.reply({ error: `The repository didn't take the ${word}: try again shortly` }, 502);
  }
}

/** POST /addon/withdraw: one of one's own taken out of the library. Its history stays in the repository, and copies installed stay where they are. */
export async function addonWithdraw(t: AddonTools, req: Request, who: AddonPublisher): Promise<Response> {
  const body = await jsonUpTo<{ kind?: unknown; key?: unknown }>(req, 1024);
  const kind = body && typeof body === 'object' ? ADDON_KINDS.find((k) => k === body.kind) : undefined, key = body && typeof body === 'object' && typeof body.key === 'string' ? body.key : '';
  if (!kind || !ADDON_KEY.test(key)) return t.reply({ error: 'Not an add-on' }, 400);
  const word = KIND_NAMES[kind].one.toLowerCase(), folder = addonFolder(kind, key);
  try {
    return await commitOnHead(t, async (list) => {
      const had = list.find((e) => e.kind === kind && e.key === key);
      if (!had) return t.reply({ error: `That ${word} isn't in the library` }, 404);
      if (had.by !== who.by) return t.reply({ error: `${had.name} was published by ${had.author || had.by}: only they can take it out` }, 403);
      return {
        next: list.filter((e) => e !== had),
        files: [ADDON_ENTRY, ...filesOf(had)].map((f) => gone(`${folder}/${f}`)),
        message: `Take out ${word}: ${forMessage(had.name)}\n\nTaken out by ${who.by}, who published it.\n`,
        author: { name: forMessage(had.author) || who.by, email: mailOf(who.by) },
        done: async (commit) => t.reply({ ok: true, commit }),
      };
    });
  } catch (e) {
    console.log(`library: add-on taken out: ${(e as Error).message}`);
    return t.reply({ error: `The repository didn't take the change: try again shortly` }, 502);
  }
}
