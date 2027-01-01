/**
 * 26.282: a design asked about from the command line and by an AI agent: its parts, what a pin is joined to, what differs
 * between two versions; a board made from blocks chosen by whoever asks; and the server that offers all of it, which reads
 * and writes where it was told and nowhere else.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import { openTarget } from '../src/cli/host';
import { clean, compareLooks, lookAt, trace, traceText } from '../src/cli/look';
import { HOW } from '../src/cli/make';
import { fenced, LEGACY, McpServer, MODERN, TOOLS, type Fence } from '../src/cli/mcp';
import { SKILL_NAME, skillText } from '../src/cli/skill';
import { compose } from '../src/design/compose';
import { compiled as compiledSheet } from '../src/design/check';
import { EXAMPLES } from '../src/design/examples';
import { blockLibrary } from '../src/design/library';
import { loadBlockParts } from '../src/design/parts';
import { demoFiles } from '../src/formats/synthetic/demo';
import { readPcbLib } from '../src/formats/altium/pcblib';

const demo = (dir = 'work') => memoryIo(Object.fromEntries(demoFiles().map((f) => [`${dir}/${f.name}`, f.bytes])));
const run = async (io: ReturnType<typeof memoryIo>, ...args: string[]): Promise<{ status: number; out: string }> => { const n = io.said.length, e = io.errors.length, status = await cli(args, io); return { status, out: [...io.said.slice(n), ...io.errors.slice(e)].join('\n') }; };
/** The example request "blocks how" shows. */
const REQUEST = JSON.parse(/\n(\{"name"[\s\S]*?\]\})\n/.exec(HOW)![1]!) as { name: string; uses: { block: string; values?: Record<string, unknown>; nets?: Record<string, string> }[] };
beforeAll(async () => { await loadBlockParts(); });

describe('a design asked about', () => {
  it('parts: all of them, or those that have every word; a word with a star is a designator', async () => {
    const io = demo();
    expect((await run(io, 'parts', 'work')).out).toContain('U1: LDO 3V3, LDO SOT-223, SOT-223 [Demo.SchDoc]');
    expect((await run(io, 'parts', 'work', '0805', 'cap')).out).toMatch(/^C1: .*\nC2: .*\n2 of 8 parts$/);
    expect((await run(io, 'parts', 'work', 'U1*')).out).toMatch(/3 of 8 parts$/);
    expect(JSON.parse((await run(io, 'parts', 'work', 'R1', '--json')).out)).toMatchObject({ from: 'schematic', all: 8, parts: [{ ref: 'R1', value: '1k', pins: 2 }] });
  });
  it('trace: a pin by its number or its name, a part, a net, nets by a pattern; what is reached through a resistor', async () => {
    const io = demo(), t = await openTarget(io, 'work'), l = lookAt(t);
    const [vout] = trace(l, 'U1.VOUT'); expect(vout).toMatchObject({ is: 'pin', pin: { pin: '2', type: 'Output', net: '+3V3', state: 'joined' } }); expect(trace(l, 'u1-2')).toMatchObject([{ is: 'pin', pin: { pin: '2' } }]);
    expect(traceText(trace(l, 'D1.A')[0]!)).toEqual(['D1.A, Passive, of Green: net NetD1_A (named by the program)', '  with R1.2', '  through R1 1k to +3V3: C2.1, U1.2 (VOUT), U1.4 (TAB)']);
    expect(trace(l, 'D1.A', 0)[0]).toMatchObject({ on: { beyond: [] } });
    // (a supply is not gone through: everything hangs on it)
    expect(trace(l, '+3V3')[0]).toMatchObject({ is: 'net', on: { named: true, beyond: [] } });
    expect(trace(l, 'U1')[0]).toMatchObject({ is: 'part', others: { 3: ['C1.1', 'J1.1 (VIN)'] } });
    expect(trace(l, 'V*')[0]).toMatchObject({ is: 'net', on: { net: 'VIN' } });
    expect(trace(l, 'U1.9')[0]).toMatchObject({ is: 'nothing', near: ['U1.1 GND', 'U1.2 VOUT', 'U1.3 VIN', 'U1.4 TAB'] });
    expect(trace(l, 'net:vin')[0]).toMatchObject({ is: 'net' }); expect(() => trace(l, ' ')).toThrow(/name a net/);
    expect((await run(io, 'trace', 'work', 'VIN', 'NOWHERE')).status).toBe(1);
    // What is on nothing is said as what it is
    expect(lookAt(t).parts.get('U101')!.pins.every((p) => p.state === 'open' && p.net === '')).toBe(true);
  });
  it('trace on the board goes by its pads, and says the same as the schematic', async () => {
    const io = demo(), t = await openTarget(io, 'work'), s = lookAt(t), b = lookAt(t, true);
    const pins = (l: typeof s, n: string) => l.nets.get(n)!.pins.map((p) => `${p.ref}.${p.pin}`).filter((p) => b.parts.has(p.split('.')[0]!));
    for (const n of b.nets.keys()) expect(pins(b, n), n).toEqual(pins(s, n));
    expect((await run(io, 'trace', 'work/Demo.PcbDoc', 'U1.3')).out).toContain('net VIN'); expect((await run(io, 'trace', 'work/Demo.PcbLib', 'U1')).status).toBe(2);
  });
  it('compare: the same is said to be the same; a value, a net\'s name and a moved pin are told, by the part', async () => {
    const sheet = (e: (a: { block: string; values?: Record<string, unknown>; nets?: Record<string, string> }[]) => void) => { const uses = structuredClone(REQUEST.uses); e(uses); return compose(uses as never).file!; };
    const io = memoryIo({ 'a/X.SchDoc': sheet(() => undefined), 'b/X.SchDoc': sheet((u) => { u[2]!.nets!.IO6 = 'VALVE_ON'; delete u[2]!.nets!.IO5; }), 'c/X.SchDoc': sheet((u) => { u[2]!.nets!.IO5 = 'PUMP'; u[4]!.nets!.OUT_ON = 'PUMP'; }) });
    const same = await run(io, 'compare', 'a/X.SchDoc', 'a/X.SchDoc'); expect(same).toEqual({ status: 0, out: 'The same parts, values and nets in both (schematic).' });
    const moved = await run(io, 'compare', 'a/X.SchDoc', 'b/X.SchDoc'); expect(moved.status).toBe(1); expect(moved.out).toMatch(/Pins on another net \(2\)\n {2}U2\.5 \(IO5\): VALVE_ON to \(nothing\)\n {2}U2\.6 \(IO6\): \(nothing\) to VALVE_ON/); expect(moved.out).not.toMatch(/Parts/);
    const named = await run(io, 'compare', 'a/X.SchDoc', 'c/X.SchDoc'); expect(named.out).toMatch(/Nets renamed \(1\)\n {2}VALVE_ON is PUMP/); expect(named.out).not.toMatch(/Pins on another net/);
    const a = lookAt(await openTarget(io, 'a/X.SchDoc')), b = structuredClone(a); b.parts.get('R1')!.value = '47k'; b.parts.delete('C1'); expect(compareLooks(a, b)).toMatchObject({ removed: [{ ref: 'C1' }], added: [], changed: [{ ref: 'R1', what: 'value', now: '47k' }] });
  });
  it('what a file says of itself is one line of plain text', () => { expect(clean('A\nB\u0007 \u202Ec\u2028d')).toBe('A B c d'); expect(clean('x'.repeat(500)).length).toBe(200); });
});

describe('a board made from blocks', () => {
  it('blocks: a line each with its chip, one in full by its name, its number or a word, and how they are joined', async () => {
    const io = memoryIo();
    expect((await run(io, 'blocks')).out).toMatch(/sensor-air: .* \[BME280\]/); expect((await run(io, 'blocks', 'bme280')).out).toMatch(/^sensor-air: /); expect((await run(io, 'blocks', 'nosuch')).out).toBe('No block has "nosuch" in it.');
    const how = (await run(io, 'blocks', 'how')).out; expect(how).toContain('How blocks are joined'); expect(how).toContain('"uses"'); expect(how).not.toMatch(/[–—]/);
  });
  it('the request it shows is a sound one: a project of four documents, a board without a fault, and the house\'s files', async () => {
    const io = memoryIo({ 'r.json': JSON.stringify(REQUEST) }), r = await run(io, 'make', 'r.json', '-o', 'out', '--json', '-q'), m = JSON.parse(r.out);
    expect([r.status, m.ready, m.faults, m.board.open, m.board.rule_faults]).toEqual([0, true, [], 0, 0]);
    expect([...io.files.keys()].filter((f) => /^out\/[^/]+$/.test(f)).sort()).toEqual(['PcbDoc', 'PcbLib', 'PrjPcb', 'SchDoc'].map((e) => `out/Garden Watering.${e}`)); expect([...io.files.keys()].some((f) => /-Gerber\.zip$/.test(f))).toBe(true);
    // What was written is a design the other commands find nothing wrong with
    expect((await run(io, 'erc', 'out')).status).toBe(0); expect((await run(io, 'drc', 'out')).status).toBe(0); expect((await run(io, 'trace', 'out', 'U2.IO5')).out).toContain('net VALVE_ON');
    expect(await run(io, 'make', 'r.json', '-o', 'out')).toMatchObject({ status: 2, out: expect.stringMatching(/are there already/) });
  }, 120000);
  it('a list with faults writes nothing, and each is said in words', async () => {
    const bad = structuredClone(REQUEST); bad.uses[2]!.nets = { ...bad.uses[2]!.nets, IO99: 'X' }; bad.uses.push({ block: 'knob' });
    const io = memoryIo({ 'r.json': JSON.stringify(bad), 'n.json': '{"name": "X"}', 'j.json': '{' }), r = await run(io, 'make', 'r.json', '-o', 'out'); expect(r.status).toBe(1); expect(r.out).toMatch(/There is no block "knob"/); expect(r.out).toMatch(/has no net "IO99"/); expect([...io.files.keys()].some((f) => f.startsWith('out/'))).toBe(false);
    expect((await run(io, 'make', 'n.json')).out).toMatch(/no "uses"/); expect((await run(io, 'make', 'j.json')).out).toMatch(/not JSON/);
  });
  it('its footprints are looked for by their names, and all of them are in the library beside the sheet', () => {
    for (const e of EXAMPLES) { const f = compose(e.asks).file!, has = new Set(readPcbLib(blockLibrary(f, 'X.PcbLib'), 'X.PcbLib').footprints.map((x) => x.name)); for (const c of compiledSheet(f, 'X.SchDoc').components) { expect(c.footprintLibrary, `${e.name} ${c.designator}`).toBeUndefined(); expect(has.has(c.footprint), `${e.name} ${c.designator} ${c.footprint}`).toBe(true); } }
  });
});

describe('the server for agents', () => {
  const meta = (v: string = MODERN[0]!) => ({ _meta: { 'io.modelcontextprotocol/protocolVersion': v, 'io.modelcontextprotocol/clientCapabilities': {} } });
  /** Paths as they are in memory, `..` taken out; a "link" leads where it says. */
  const real = (p: string): string => { const out: string[] = []; for (const x of p.replace(/^\/?link(?=\/|$)/, '/secret').split('/')) if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); return `/${out.join('/')}`; };
  const serve = (write?: string) => { const io = demo('/in/demo'); io.files.set('/secret/S.PrjPcb', new TextEncoder().encode('[Design]\n')); const f: Fence = { read: ['/in'], ...(write ? { write } : {}), real }, s = new McpServer(io, f); return { io, f, ask: async (method: string, params: object = {}, id: unknown = 1) => { const a = await s.line(JSON.stringify({ jsonrpc: '2.0', id, method, params })); return a === null ? null : JSON.parse(a); }, line: (t: string) => s.line(t) }; };
  const call = async (s: ReturnType<typeof serve>, name: string, args: object) => { const r = (await s.ask('tools/call', { name, arguments: args, ...meta() })).result; return { text: r.content[0].text as string, bad: r.isError as boolean }; };

  it('speaks the present protocol: every request by itself, and what it can\'t answer is said with the right number', async () => {
    const s = serve();
    expect((await s.ask('server/discover', meta())).result).toMatchObject({ resultType: 'complete', supportedVersions: [...MODERN, ...LEGACY], capabilities: { tools: {} }, instructions: expect.stringContaining('It writes nothing') });
    expect((await s.ask('tools/list', meta())).result).toMatchObject({ resultType: 'complete', ttlMs: expect.any(Number), cacheScope: 'private' });
    expect((await s.ask('tools/list', meta('1900-01-01'))).error).toEqual({ code: -32022, message: 'Unsupported protocol version', data: { supported: [...MODERN, ...LEGACY], requested: '1900-01-01' } });
    expect((await s.ask('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': MODERN[0] } })).error.code).toBe(-32602); expect((await s.ask('tools/list')).error.code).toBe(-32602);
    expect((await s.ask('resources/list', meta())).error.code).toBe(-32601); expect((await s.ask('tools/call', { name: 'rm', ...meta() })).error.code).toBe(-32602);
    expect(JSON.parse((await s.line('{'))!).error.code).toBe(-32700); expect(JSON.parse((await s.line('[]'))!).error.code).toBe(-32600); expect(await s.line('{"jsonrpc":"2.0","method":"notifications/initialized"}')).toBeNull(); expect(await s.line('')).toBeNull();
  });
  it('speaks the ones before it: a version it knows is taken, another gets the newest of them', async () => {
    const s = serve(); const a = (await s.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } })).result; expect(a).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'konium-designer' } }); expect(a.resultType).toBeUndefined();
    expect((await s.ask('tools/list')).result.tools.length).toBeGreaterThan(4); expect((await s.ask('ping')).result).toEqual({}); expect((await serve().ask('initialize', { protocolVersion: '2099-01-01' })).result.protocolVersion).toBe(LEGACY[0]);
  });
  it('offers what writes only where a folder to write into was given; each tool says what it takes', async () => {
    const names = async (w?: string) => (await serve(w).ask('tools/list', meta())).result.tools.map((t: { name: string }) => t.name);
    const quiet = ['konium_info', 'konium_parts', 'konium_trace', 'konium_compare', 'konium_check', 'konium_blocks']; expect(await names()).toEqual(quiet); expect(await names('/out')).toEqual([...quiet, 'konium_make', 'konium_schematic', 'konium_outputs', 'konium_convert']);
    expect((await serve().ask('tools/call', { name: 'konium_make', arguments: {}, ...meta() })).error.message).toMatch(/started without --write/);
    for (const t of TOOLS) { expect(t.name).toMatch(/^konium_[a-z]+$/); expect(t.description.length, t.name).toBeGreaterThan(60); expect(t.description).not.toMatch(/[–—]/); for (const r of t.required) expect(Object.keys(t.props)).toContain(r); }
  });
  it('answers: the designs there are, a trace, a check whose findings are no failure; long answers are cut and say so', async () => {
    const s = serve();
    expect(await call(s, 'konium_info', {})).toEqual({ bad: false, text: '/in/demo/Demo.PrjPcb' }); expect((await call(s, 'konium_trace', { design: 'demo', what: ['U1.VOUT'] })).text).toContain('net +3V3');
    expect(await call(s, 'konium_check', { design: 'demo', check: 'schematic' })).toMatchObject({ bad: false, text: expect.stringContaining('Multiple Top-Level Documents') });
    expect((await call(s, 'konium_blocks', { limit: 3 })).text).toMatch(/\.\.\. and \d+ more lines/);
    for (const [n, a, why] of [['konium_trace', { design: 'demo' }, /names? a net/], ['konium_trace', { design: 'demo', what: 'VIN', x: 1 }, /takes no "x"/], ['konium_parts', { design: 7 }, /"design" is missing/], ['konium_parts', { design: '--save' }, /can't begin with a -/], ['konium_info', { design: 'nothere' }, /no such file/]] as const) { const r = await call(s, n, a); expect(r.bad, r.text).toBe(true); expect(r.text).toMatch(why); }
  });
  it('reads in its folders and nowhere else, links and dots followed; a library outside is as one that is missing', async () => {
    const s = serve();
    for (const d of ['/secret', '/secret/S.PrjPcb', '../secret', '/in/../secret/S.PrjPcb', '/link', '/inside']) { const r = await call(s, 'konium_info', { design: d }); expect(r.bad, d).toBe(true); expect(r.text, d).toMatch(/outside the folders this server may read|no such file/); expect(r.text).not.toMatch(/S\.PrjPcb \(project\)/); }
    const io = fenced(s.io, s.f, []); expect(io.exists('/secret/S.PrjPcb')).toBe(false); expect(() => io.read('/secret/S.PrjPcb')).toThrow(/outside/); expect(() => io.write('/in/x', '')).toThrow(/writes nothing/);
  });
  it('writes into its folder and nowhere else', async () => {
    const s = serve('/out'), before = [...s.io.files.keys()];
    for (const folder of ['../in', '/in/demo', '/link', 'a/../../secret']) expect((await call(s, 'konium_convert', { design: 'demo', format: 'kicad', folder })).text, folder).toMatch(/outside the folder this server may write into/); expect([...s.io.files.keys()]).toEqual(before);
    expect((await call(s, 'konium_convert', { design: 'demo', format: 'kicad', folder: 'k' })).bad).toBe(false); expect([...s.io.files.keys()].some((f) => /^\/out\/k\/.*\.kicad_pcb$/.test(f))).toBe(true);
    const m = await call(s, 'konium_make', { request: REQUEST, sheet_only: true }); expect(m.bad, m.text).toBe(false); expect([...s.io.files.keys()]).toContain('/out/Garden Watering/Garden Watering.SchDoc');
    expect((await call(s, 'konium_trace', { design: '/out/Garden Watering', what: ['U2.5'] })).text).toContain('VALVE_ON');
    expect((await call(s, 'konium_make', { request: { ...REQUEST, name: '../../in/x' }, sheet_only: true })).text).not.toMatch(/^ {2}\/in/m); expect([...s.io.files.keys()].filter((f) => f.startsWith('/in/')).length).toBe(before.filter((f) => f.startsWith('/in/')).length);
  });
});

describe('the skill', () => {
  it('has the head agents look for, names commands there are, and is written with the tool beside it', async () => {
    const t = skillText('26.282'), head = /^---\nname: ([a-z-]+)\ndescription: (.+)\n---\n/.exec(t)!; expect(head[1]).toBe(SKILL_NAME); expect(head[2]!.length).toBeLessThan(1024); expect(head[2]).not.toMatch(/[<>]/); expect(t).not.toMatch(/[–—]/);
    for (const c of t.match(/`(info|parts|trace|compare|erc|drc|order|blocks|make|run) /g)!) expect((await run(memoryIo(), c.slice(1).trim(), 'nothere')).out).not.toMatch(/no such command/);
    const io = memoryIo(); expect(await cli(['skill', 'skills'], io, undefined, () => new Uint8Array([1, 2]))).toBe(0); expect([...io.files.keys()].sort()).toEqual([`skills/${SKILL_NAME}/SKILL.md`, `skills/${SKILL_NAME}/konium-cli.mjs`]); expect(await cli(['skill', 'skills'], io, undefined, () => new Uint8Array([1]))).toBe(2);
  });
});
