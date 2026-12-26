/**
 * The world parts library's own records, in its Durable Object's SQLite (one object for the whole
 * service). The parts themselves are in the public Git repository; here are only:
 * - counts for the limits (fetches, sign-in mails, publications), by hour or day;
 * - sign-ins under way (the ticket the app waits with, a hash of the code in the mailed link);
 * - contributors: the address each signed in with (kept here alone, never published), the name
 *   they chose to show, and when;
 * - an index of the parts published through this service (which commit holds each, its standing,
 *   who published it), so that a part is found without asking GitHub. Lost, it fills again from
 *   the repository, which is the truth;
 * - the part numbers looked for that are not here (their keys: letters and digits alone), with how
 *   often and between which days, so that the parts most wanted are made first. Who asked is not
 *   kept: only which of 48 boxes the asker falls into for that part, enough to tell one person
 *   asking often from several, and not enough to tell who.
 */

/** The part of SQLite this needs (Durable Objects' ctx.storage.sql; node:sqlite in tests). */
export interface Sql { exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] } }

export interface Taken { ok: boolean; left: number }
export interface SignIn { id: string; uid: string; email: string; code: string; until: number; confirmed: boolean }
/** `client`: where this contributor last signed in from (the hash the limits use), so that strangers asking for links in their name cannot keep them out. */
export interface Contributor { uid: string; email: string; name: string; since: number; client: string }
/** A part in the index: the library's note about it, the commit that holds this revision, and whose it is. */
export interface Indexed {
  key: string; mpn: string; status: string; by: string; name: string; published: string; revision: number; licence: string; app: string; commit: string; uid: string;
  /** What has been said of this revision (who checked it, who built it, what was found wrong), as JSON; '' for nothing. */
  more?: string;
}
/** A part as a list shows it. */
export interface Listed { key: string; mpn: string; status: string; by: string; name: string; published: string }
/** A part number looked for and not found: how often (once a day for each asker), from how many places at least, and the days of the first and the last time. */
export interface Wanted { key: string; times: number; askers: number; first: string; last: string }
/** How many askers' boxes a wanted part has; how many wanted parts are kept; and for how many days one that nobody asks for again is. */
export const ASKER_BOXES = 48, WANTED_MOST = 20_000, WANTED_DAYS = 180;
/** The most one list holds (a sitemap's size; past it the sitemap becomes several). */
export const LIST_MOST = 20_000;

export class LibraryStoreLogic {
  constructor(private sql: Sql) {
    sql.exec(`CREATE TABLE IF NOT EXISTS counts (period TEXT, who TEXT, kind TEXT, n INTEGER, PRIMARY KEY (period, who, kind))`);
    sql.exec(`CREATE TABLE IF NOT EXISTS signins (id TEXT PRIMARY KEY, uid TEXT, email TEXT, code TEXT, until INTEGER, confirmed INTEGER)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS contributors (uid TEXT PRIMARY KEY, email TEXT, name TEXT, since INTEGER, last INTEGER, client TEXT)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS parts (key TEXT PRIMARY KEY, mpn TEXT, status TEXT, by TEXT, name TEXT, published TEXT, revision INTEGER, licence TEXT, app TEXT, commit_sha TEXT, uid TEXT, more TEXT)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS wanted (key TEXT PRIMARY KEY, times INTEGER, boxes TEXT, first TEXT, last TEXT)`);
    // (a table made before the approval step has no column for what is said of a part)
    try { sql.exec(`ALTER TABLE parts ADD COLUMN more TEXT`); } catch { /* it has one */ }
  }

  /** One more of a kind in a period (an hour, a day) for someone, if the limit allows. */
  take(period: string, who: string, kind: string, limit: number): Taken {
    const n = Number(this.sql.exec(`SELECT n FROM counts WHERE period = ? AND who = ? AND kind = ?`, period, who, kind).toArray()[0]?.n ?? 0);
    if (n + 1 > limit) return { ok: false, left: Math.max(0, limit - n) };
    this.sql.exec(`INSERT INTO counts (period, who, kind, n) VALUES (?, ?, ?, 1) ON CONFLICT (period, who, kind) DO UPDATE SET n = n + 1`, period, who, kind);
    return { ok: true, left: limit - n - 1 };
  }

  startSignIn(s: SignIn): void {
    this.sql.exec(`INSERT INTO signins (id, uid, email, code, until, confirmed) VALUES (?, ?, ?, ?, ?, 0)`, s.id, s.uid, s.email, s.code, s.until);
  }
  signIn(id: string): SignIn | null {
    const r = this.sql.exec(`SELECT id, uid, email, code, until, confirmed FROM signins WHERE id = ?`, id).toArray()[0];
    return r ? { id: String(r.id), uid: String(r.uid), email: String(r.email), code: String(r.code), until: Number(r.until), confirmed: Number(r.confirmed) === 1 } : null;
  }
  confirmSignIn(id: string): void { this.sql.exec(`UPDATE signins SET confirmed = 1 WHERE id = ?`, id); }
  endSignIn(id: string): void { this.sql.exec(`DELETE FROM signins WHERE id = ?`, id); }

  contributor(uid: string): Contributor | null {
    const r = this.sql.exec(`SELECT uid, email, name, since, client FROM contributors WHERE uid = ?`, uid).toArray()[0];
    return r ? { uid: String(r.uid), email: String(r.email), name: String(r.name ?? ''), since: Number(r.since), client: String(r.client ?? '') } : null;
  }
  /** A contributor seen: made the first time; the name kept when one is given, and where they signed in from when that is said. */
  keepContributor(uid: string, email: string, name: string | null, now: number, client: string | null = null): void {
    this.sql.exec(`INSERT INTO contributors (uid, email, name, since, last, client) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (uid) DO UPDATE SET last = excluded.last, email = excluded.email${name === null ? '' : ', name = excluded.name'}${client === null ? '' : ', client = excluded.client'}`,
      uid, email, name ?? '', now, now, client ?? '');
  }

  part(key: string): Indexed | null {
    const r = this.sql.exec(`SELECT * FROM parts WHERE key = ?`, key).toArray()[0];
    return r ? {
      key: String(r.key), mpn: String(r.mpn), status: String(r.status), by: String(r.by), name: String(r.name ?? ''), published: String(r.published),
      revision: Number(r.revision), licence: String(r.licence), app: String(r.app ?? ''), commit: String(r.commit_sha ?? ''), uid: String(r.uid ?? ''), more: String(r.more ?? ''),
    } : null;
  }
  keepPart(p: Indexed): void {
    this.sql.exec(`INSERT INTO parts (key, mpn, status, by, name, published, revision, licence, app, commit_sha, uid, more) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (key) DO UPDATE SET mpn = excluded.mpn, status = excluded.status, by = excluded.by, name = excluded.name, published = excluded.published,
      revision = excluded.revision, licence = excluded.licence, app = excluded.app, commit_sha = excluded.commit_sha, uid = excluded.uid, more = excluded.more`,
    p.key, p.mpn, p.status, p.by, p.name, p.published, p.revision, p.licence, p.app, p.commit, p.uid, p.more ?? '');
    // (here now: nobody has to ask for it any more)
    this.sql.exec(`DELETE FROM wanted WHERE key = ?`, p.key);
  }

  /** A part number looked for that is not here, by an asker of box `box` (0 to ASKER_BOXES - 1). */
  want(key: string, box: number, day: string): void {
    const r = this.sql.exec(`SELECT times, boxes FROM wanted WHERE key = ?`, key).toArray()[0];
    const boxes = (r ? String(r.boxes) : '').padEnd(ASKER_BOXES, '0').split(''); boxes[Math.max(0, Math.min(ASKER_BOXES - 1, Math.floor(box) || 0))] = '1';
    if (!r) {
      // Full: those asked for once, longest ago, make room (a flood of made-up numbers pushes out itself)
      const n = Number(this.sql.exec(`SELECT COUNT(*) AS n FROM wanted`).toArray()[0]?.n ?? 0);
      if (n >= WANTED_MOST) this.sql.exec(`DELETE FROM wanted WHERE key IN (SELECT key FROM wanted ORDER BY times ASC, last ASC, key ASC LIMIT ?)`, n - WANTED_MOST + 1);
      this.sql.exec(`INSERT INTO wanted (key, times, boxes, first, last) VALUES (?, 1, ?, ?, ?)`, key, boxes.join(''), day, day);
    } else this.sql.exec(`UPDATE wanted SET times = ?, boxes = ?, last = ? WHERE key = ?`, Number(r.times) + 1, boxes.join(''), day, key);
  }
  /** The parts most asked for, by `askers` different askers at least: those from the most askers first. */
  wanted(askers: number, limit: number): Wanted[] {
    return this.sql.exec(`SELECT key, times, LENGTH(REPLACE(boxes, '0', '')) AS askers, first, last FROM wanted WHERE LENGTH(REPLACE(boxes, '0', '')) >= ? ORDER BY askers DESC, times DESC, last DESC, key ASC LIMIT ?`, Math.max(1, Math.round(askers) || 1), Math.max(1, Math.min(LIST_MOST, Math.round(limit) || 1))).toArray()
      .map((r) => ({ key: String(r.key), times: Number(r.times), askers: Number(r.askers), first: String(r.first), last: String(r.last) }));
  }
  /** How many parts the index holds. */
  partCount(): number { return Number(this.sql.exec(`SELECT COUNT(*) AS n FROM parts`).toArray()[0]?.n ?? 0); }
  /** The parts published last, the newest first: what the library's public list and its sitemap show. */
  latest(limit: number): Listed[] {
    return this.sql.exec(`SELECT key, mpn, status, by, name, published FROM parts ORDER BY published DESC, key ASC LIMIT ?`, Math.max(1, Math.min(LIST_MOST, Math.round(limit) || 1))).toArray()
      .map((r) => ({ key: String(r.key), mpn: String(r.mpn), status: String(r.status), by: String(r.by), name: String(r.name ?? ''), published: String(r.published) }));
  }

  /** Periods long past, sign-ins that ran out, and wanted parts that nobody has asked for in half a year: forgotten. */
  prune(beforePeriod: string, now: number): void {
    this.sql.exec(`DELETE FROM counts WHERE period < ?`, beforePeriod);
    this.sql.exec(`DELETE FROM signins WHERE until < ?`, now);
    this.sql.exec(`DELETE FROM wanted WHERE last < ?`, new Date(now - WANTED_DAYS * 86_400_000).toISOString().slice(0, 10));
  }
}
