/**
 * Konium's version control Worker: the requests (handler.ts, share.ts), one Durable Object holding
 * the store's ledger (ledger.ts) in SQLite, and one for each design shared for review
 * (shareStore.ts), which deletes itself and its design when its time is up.
 */
import { DurableObject } from 'cloudflare:workers';
import { handle, type Env as HandlerEnv } from './handler';
import { LedgerLogic, type Room, type Taken } from './ledger';
import { shareBlob, shareRow } from './share';
import { ShareLogic, type Kept, type Note, type ShareInfo } from './shareStore';

interface Env extends HandlerEnv {
  LEDGER: DurableObjectNamespace<Ledger>;
  SHARES: DurableObjectNamespace<Share>;
}

export class Ledger extends DurableObject {
  private logic: LedgerLogic;
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.logic = new LedgerLogic(ctx.storage.sql);
  }
  team(team: string): number | null { return this.logic.team(team); }
  enter(team: string, bytes: number, now: number): void { this.logic.enter(team, bytes, now); }
  reserve(team: string, delta: number, maxTeam: number, maxStore: number, now: number): Room { return this.logic.reserve(team, delta, maxTeam, maxStore, now); }
  release(team: string, delta: number): void { this.logic.release(team, delta); }
  take(day: string, who: string, kind: string, limit: number, units?: number): Taken { return this.logic.take(day, who, kind, limit, units); }
  reserveShare(row: string, delta: number, maxShares: number, maxStore: number, now: number): Room { return this.logic.reserveShare(row, delta, maxShares, maxStore, now); }
  leave(team: string): void { this.logic.leave(team); }
  prune(beforeDay: string): void { this.logic.prune(beforeDay); }
}

/** One shared design. */
export class Share extends DurableObject<Env> {
  private logic: ShareLogic;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.logic = new ShareLogic(ctx.storage.sql);
  }
  info(now: number): ShareInfo | null { return this.logic.info(now); }
  owned(owner: string, now: number): boolean { return this.logic.owned(owner, now); }
  async keep(id: string, owner: string, bytes: number, until: number, now: number): Promise<Kept> { return this.wake(this.logic.keep(id, owner, bytes, until, now)); }
  async extend(owner: string, until: number, now: number): Promise<Kept> { return this.wake(this.logic.extend(owner, until, now)); }
  add(body: string, most: number, now: number): Note | null { return this.logic.add(body, most, now); }
  notes(after: number, most: number, bytes: number): Note[] { return this.logic.notes(after, most, bytes); }
  /** Everything of it deleted: the blob first, so that a failure leaves the share to be tried again. */
  async end(): Promise<void> {
    const id = this.logic.id();
    if (id) { await this.env.STORE.delete(shareBlob(id)); await this.env.LEDGER.get(this.env.LEDGER.idFromName('store')).leave(shareRow(id)); }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
  /** Its time is up (or was made longer meanwhile: then the alarm is set for that). */
  async alarm(): Promise<void> {
    const i = this.logic.info(Date.now());
    if (i) await this.ctx.storage.setAlarm(i.until + 1000); else await this.end();
  }
  private async wake(k: Kept): Promise<Kept> { if (k.ok) await this.ctx.storage.setAlarm(k.info.until + 1000); return k; }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env, fetch, env.LEDGER.get(env.LEDGER.idFromName('store')), Date.now(), (id) => env.SHARES.get(env.SHARES.idFromName(id)));
    } catch (e) {
      console.log(`vcs: ${(e as Error)?.stack ?? e}`);
      return new Response(JSON.stringify({ error: 'Konium\'s store had a problem: try again shortly' }), {
        status: 500, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
      });
    }
  },
};
