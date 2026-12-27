/**
 * 26.278: Prompt to Gerbers in the Project menus, and the newest models in every list of models: each under the name of the
 * model it stands for now, the ones tried on datasheets' drawings for every job and the others for jobs in words.
 */
import { describe, expect, it } from 'vitest';
import { handle, resetModelCache, type AiEnv } from '../cloudflare/ai/src/handler';
import { StoreLogic, type Sql } from '../cloudflare/ai/src/store';
import { jobModel, withJobModel, type ServiceConfig } from '../src/ai/client';
import { followSuccessors, nameOf, newestModels, OFFERED_FAMILIES, type ListedModel } from '../src/ai/models';
import '../src/app/menus';
import { CONTEXT, MENUBAR, type MenuSpec } from '../src/app/menus/ad17.gen';
import { iconFor } from '../src/app/Toolbar';

function sqlite(): Sql {
  const { DatabaseSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:sqlite') as
    { DatabaseSync: new (p: string) => { prepare(q: string): { all(...b: unknown[]): Record<string, unknown>[] } } };
  const db = new DatabaseSync(':memory:');
  return { exec: (q, ...b) => { const rows = db.prepare(q).all(...b); return { toArray: () => rows }; } };
}

const DAY = 86_400, NOW = 1_800_000_000;
/** A model by its version, and the "latest" alias that stands for it. */
const real = (id: string, age: number, usd: [number, number], sees = true): ListedModel => ({ id, name: `Maker: ${id.split('/')[1]}`, created: NOW - age * DAY, pricing: { prompt: String(usd[0] / 1e6), completion: String(usd[1] / 1e6) }, architecture: { input_modalities: sees ? ['text', 'image'] : ['text'] } });
const alias = (id: string, of: ListedModel): ListedModel => ({ ...of, id: `~${id}-latest`, name: `Maker: ${id.split('/')[1]} Latest`, created: NOW - 400 * DAY, alias_target: { slug: of.id, name: of.name } });
const flash = real('google/flash-9', 5, [1.5, 7.5]), opus = real('anthropic/opus-9', 3, [4, 20]), small = real('anthropic/small-9', 20, [0.1, 0.5]), blind = real('openai/blind-9', 4, [0.2, 1], false),
  old = real('openai/old-3', 500, [0.4, 2]), dear = real('openai/dear-9', 2, [40, 160]), other = real('elsewhere/other-9', 6, [0.3, 1]);
const LIST: ListedModel[] = [flash, opus, small, blind, old, dear, other,
  alias('google/gemini-flash', flash), alias('google/gemini-lite', flash), alias('anthropic/claude-opus', opus), alias('anthropic/claude-small', small), alias('openai/gpt-blind', blind), alias('openai/gpt-old', old), alias('openai/gpt-dear', dear), alias('elsewhere/other', other)];

describe('the newest models (26.278)', () => {
  it('each family\'s newest under the name of the model it stands for: no model twice, none that takes no pictures, none left behind long ago', () => {
    const got = newestModels(LIST, { families: OFFERED_FAMILIES, makers: null, maxIn: Infinity, maxOut: Infinity });
    expect(got.map((x) => [x.m.id, nameOf(x.m), x.drawings])).toEqual([
      ['~anthropic/claude-small-latest', 'small-9', false], ['~elsewhere/other-latest', 'other-9', false], ['~google/gemini-flash-latest', 'flash-9', true],
      ['~anthropic/claude-opus-latest', 'opus-9', true], ['~openai/gpt-dear-latest', 'dear-9', false],
    ]);
    // The service: of three makers only, within its prices
    expect(newestModels(LIST, { families: OFFERED_FAMILIES, makers: ['anthropic', 'openai', 'google'], maxIn: 6, maxOut: 25 }).map((x) => x.m.id)).toEqual(['~anthropic/claude-small-latest', '~google/gemini-flash-latest', '~anthropic/claude-opus-latest']);
    // An alias that doesn't say what it stands for keeps its own name
    expect(nameOf({ id: '~a/b-latest', name: '~ B Latest' })).toBe('B Latest');
  });

  it('the service gives the models for every job, and apart from them the ones for jobs in words; a drawing never goes to one of those', async () => {
    resetModelCache();
    const used: string[] = [], survey = { maker: 'X', device: 'Y', description: 'Z', variants: [] };
    const fetchFn = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/models')) return new Response(JSON.stringify({ data: LIST }));
      used.push(JSON.parse(String(init!.body)).model); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(survey) } }], usage: { prompt_tokens: 1000, completion_tokens: 100, cost: 0.001 } }));
    }) as typeof fetch;
    const env: AiEnv = { OPENROUTER_KEY: 'k', IP_SALT: 's', JOBS_PER_DAY: '25', DAILY_BUDGET_USD: '1', DEFAULT_MODEL: '~google/gemini-flash-latest', MAX_PRICE_IN: '6', MAX_PRICE_OUT: '25' } as never, store = new StoreLogic(sqlite());
    const ask = (path: string, body?: unknown) => handle(new Request(`https://konium.app/api/ai${path}`, { method: body ? 'POST' : 'GET', headers: { origin: 'https://konium.app', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, store, fetchFn);
    const cfg = await (await ask('/config')).json() as ServiceConfig;
    expect(cfg.models.map((x) => [x.id, x.name, x.weight])).toEqual([['~google/gemini-flash-latest', 'flash-9', 1], ['~anthropic/claude-opus-latest', 'opus-9', 3]]);
    // (A job token is the cheapest model that does every job: one for words alone never makes the others dearer)
    expect(cfg.words!.map((x) => [x.id, x.name, x.weight])).toEqual([['~anthropic/claude-small-latest', 'small-9', 1]]);
    expect(cfg.defaults.model).toBe('~google/gemini-flash-latest');
    const words = await ask('/job', { job: 'survey', input: { pages: [{ page: 1, text: 'SOIC-8 package drawing', drawing: true }], pageCount: 1 }, model: '~anthropic/claude-small-latest' });
    expect([words.status, used.at(-1)]).toEqual([200, '~anthropic/claude-small-latest']);
    const seen = await ask('/job', { job: 'locate', input: { device: 'X', variant: { package: 'SO8', pins: 8 }, pictures: [{ page: 1, url: 'data:image/png;base64,iVBORw0KGgo=' }] }, model: '~anthropic/claude-small-latest' });
    expect([seen.status === 400, used.at(-1)]).toEqual([false, '~google/gemini-flash-latest']);
  });

  it('Prompt to Gerbers keeps a model of its own beside the one for every job, and that choice is left alone when a chosen model is replaced by its successor', () => {
    const chosen = withJobModel({ 'konium:model': '~google/gemini-flash-latest' }, 'konium', 'design', '~anthropic/claude-small-latest');
    expect(chosen).toEqual({ 'konium:model': '~google/gemini-flash-latest', 'konium:job-design': '~anthropic/claude-small-latest' });
    expect([jobModel('design', 'konium', chosen), jobModel('design', 'key', chosen)]).toEqual(['~anthropic/claude-small-latest', '']);
    expect(withJobModel(chosen, 'konium', 'design', '')).toEqual({ 'konium:model': '~google/gemini-flash-latest' });
    const after = followSuccessors(chosen, 'konium', [{ id: '~google/gemini-flash-latest' }] as never) as Record<string, string> | null;
    expect((after ?? chosen)['konium:job-design']).toBe('~anthropic/claude-small-latest');
  });
});

describe('Prompt to Gerbers in the menus (26.278)', () => {
  it('is first in every Project menu and in a project\'s own, with its icon', () => {
    const bars = Object.entries(MENUBAR).flatMap(([scope, bar]) => bar.filter((s): s is [string, MenuSpec[]] => Array.isArray(s) && s[0] === 'Proje&ct' && Array.isArray(s[1])).map((s) => [scope, s[1][0]] as const));
    expect(bars.length).toBe(8);
    for (const [scope, first] of bars) expect([scope, first]).toEqual([scope, ['Prompt to &Gerbers...', 'project.prompt']]);
    expect(JSON.stringify(CONTEXT.wm_project)).toContain('["Prompt to &Gerbers...","project.prompt"],0');
    expect(['project.prompt', 'ai.designBuilder', 'file.newFromWords'].map((c) => iconFor(c))).toEqual(['schBuilder', 'schBuilder', 'schBuilder']);
  });
});
