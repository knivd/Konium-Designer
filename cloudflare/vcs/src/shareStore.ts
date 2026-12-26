/**
 * One shared design (R34), in a Durable Object of its own: until when it is kept, whose it is, how
 * many times it was replaced, and what reviewers wrote about it. The design itself lies sealed in
 * the bucket; the notes come sealed too, with the key that is in the link and never comes here, so
 * nothing here says what they are about. When its time is up, everything of it is deleted.
 */
import type { Sql } from './ledger';

export interface ShareInfo { version: number; bytes: number; made: number; until: number; notes: number }
export interface Note { n: number; at: number; body: string }
export type Kept = { ok: true; info: ShareInfo; fresh: boolean } | { ok: false; why: 'owner' | 'none' };

export class ShareLogic {
  constructor(private sql: Sql) {}
  /** Has anything been put in? (Asking for a share that is not there must leave nothing behind: its tables are made with it.) */
  private there(): boolean { return this.sql.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'share'`).toArray().length > 0; }
  private make(): void {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS share (one INTEGER PRIMARY KEY CHECK (one = 1), id TEXT, owner TEXT, version INTEGER, bytes INTEGER, made INTEGER, until INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS notes (n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, body TEXT)`);
  }
  private row(): Record<string, unknown> | undefined { return this.there() ? this.sql.exec(`SELECT id, owner, version, bytes, made, until FROM share WHERE one = 1`).toArray()[0] : undefined; }
  /** Its number (its blob's folder), also when its time is up. */
  id(): string | null { const r = this.row(); return r ? String(r.id) : null; }
  private count(): number { return Number(this.sql.exec(`SELECT COUNT(*) AS n FROM notes`).toArray()[0]?.n ?? 0); }

  /** What it is; null when there is none, or its time is up (it is deleted at its next alarm). */
  info(now: number): ShareInfo | null {
    const r = this.row();
    return r && Number(r.until) > now ? { version: Number(r.version), bytes: Number(r.bytes), made: Number(r.made), until: Number(r.until), notes: this.count() } : null;
  }
  /** Is this its owner's secret (its hash)? */
  owned(owner: string, now: number): boolean { return !!owner && !!this.info(now) && String(this.row()!.owner) === owner; }
  /** A design put in: a new share, or its owner's newer version of it (its time stays as it is). */
  keep(id: string, owner: string, bytes: number, until: number, now: number): Kept {
    const had = this.info(now);
    if (had && !this.owned(owner, now)) return { ok: false, why: 'owner' };
    if (had) this.sql.exec(`UPDATE share SET version = version + 1, bytes = ? WHERE one = 1`, bytes);
    else {
      if (until <= now) return { ok: false, why: 'none' };
      // (one whose time was up and that had not been cleared yet makes way, with its notes)
      this.make(); this.clear();
      this.sql.exec(`INSERT INTO share (one, id, owner, version, bytes, made, until) VALUES (1, ?, ?, 1, ?, ?, ?)`, id, owner, bytes, now, until);
    }
    return { ok: true, info: this.info(now)!, fresh: !had };
  }
  /** Until when it is kept, set anew by its owner. */
  extend(owner: string, until: number, now: number): Kept {
    if (!this.info(now)) return { ok: false, why: 'none' };
    if (!this.owned(owner, now)) return { ok: false, why: 'owner' };
    this.sql.exec(`UPDATE share SET until = ? WHERE one = 1`, until);
    return { ok: true, info: this.info(now)!, fresh: false };
  }
  /** A note added at the end; null when there are as many as it takes, or it is there no more. */
  add(body: string, most: number, now: number): Note | null {
    if (!this.info(now) || this.count() >= most) return null;
    this.sql.exec(`INSERT INTO notes (at, body) VALUES (?, ?)`, now, body);
    const n = Number(this.sql.exec(`SELECT MAX(n) AS n FROM notes`).toArray()[0]!.n);
    return { n, at: now, body };
  }
  /** The notes after the `after`-th, in order, `most` of them and `bytes` long together at most. */
  notes(after: number, most: number, bytes: number): Note[] {
    if (!this.there()) return [];
    const out: Note[] = []; let size = 0;
    for (const r of this.sql.exec(`SELECT n, at, body FROM notes WHERE n > ? ORDER BY n LIMIT ?`, Math.max(0, Math.floor(after) || 0), most).toArray()) {
      const body = String(r.body); size += body.length;
      if (out.length && size > bytes) break;
      out.push({ n: Number(r.n), at: Number(r.at), body });
    }
    return out;
  }
  clear(): void { if (!this.there()) return; this.sql.exec(`DELETE FROM share`); this.sql.exec(`DELETE FROM notes`); }
}
