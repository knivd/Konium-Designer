/**
 * The measurements, by one command:
 *
 *   npm run measure [-- --only speed,trips,sim --sizes 1000,10000 --no-write --through]
 *
 * Three things are measured (--only names the ones wanted), and kept in docs/measurements with a
 * page written from them (page.ts):
 *
 * Round trips: Konium's own designs through the program's own files and through KiCad's
 * (tripRun.ts), kept in trips.json. --through also prints, and does not keep, a design taken
 * through KiCad's files and back into the program's own.
 *
 * The SPICE simulator against ngspice (simRun.ts), kept in sim.json.
 *
 * Speed: the measuring boards of 1,000, 10,000, 50,000 and 200,000 objects, each heavy step timed
 * (tests/tools/measure/speed.ts), each board in a process of its own with 4 GB of memory to work in
 * (about what a browser gives a page) and --limit minutes at most (20). A board that runs out of
 * either is kept as failed, with the reason. The numbers are kept build by build in
 * docs/measurements/speed.json, and a step that takes half as long again as in the build before, on
 * a machine that compares, is named.
 *
 * The command ends with status 2 when a step is slower, a measuring board has violations, a round
 * trip changes or loses something, or the simulator is outside a limit: so that such a build is not
 * delivered unnoticed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { cpus } from 'node:os';
import { spawnSync } from 'node:child_process';
import { STEPS, comparable, pace, slower, type BoardSpeed, type BuildSpeed, type Machine, type Step } from './speed';
import { page, time as f, type SimKept, type TripsKept } from './page';
import { score } from './trips';
import { trips } from './tripRun';
import { LIMITS } from './simCompare';
import { REFERENCE_OPTIONS, simScores } from './simRun';

/** The machine the numbers are made on (kept with them: numbers of two machines are not set side by side). */
function machine(): Machine {
  const c = cpus();
  return { cpu: (c[0]?.model ?? 'unknown').replace(/\s+/g, ' ').trim(), cores: c.length, node: process.version, pace: pace() };
}

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const sizes = (arg('--sizes') ?? '1000,10000,50000,200000').split(',').map(Number).filter((n) => n > 0);
const file = arg('--out') ?? 'docs/measurements/speed.json';
const write = !process.argv.includes('--no-write');
const only = new Set((arg('--only') ?? 'speed,trips,sim').split(','));
const beside = (name: string) => file.replace(/[^/]*$/, name);
const kept1 = <T>(name: string): T | undefined => (existsSync(beside(name)) ? (JSON.parse(readFileSync(beside(name), 'utf8')) as T) : undefined);
const limit = Number(arg('--limit') ?? 20), MEMORY = 4096;
/** The build the numbers are of (--build: when another build's source is measured from its own folder). */
const named = arg('--build');

/** One board in its own process: its numbers, or why there are none. */
function one(size: number): BoardSpeed {
  const r = spawnSync(process.execPath, [`--max-old-space-size=${MEMORY}`, '--expose-gc', 'node_modules/.bin/vite-node', 'tests/tools/measure/one.ts', String(size)], { encoding: 'utf8', timeout: limit * 60_000, killSignal: 'SIGKILL', maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'inherit'] });   // (SIGKILL: the runner under the measuring holds a plain stop back until the step in hand is over)
  const line = (r.stdout ?? '').trim().split('\n').pop() ?? '';
  if (r.status === 0 && line.startsWith('{')) return JSON.parse(line) as BoardSpeed;
  const why = r.error && /ETIMEDOUT/.test(String(r.error)) ? `not done in ${limit} minutes` : r.signal === 'SIGABRT' || r.status === 134 ? `out of memory (${MEMORY / 1024} GB)` : `the measuring stopped (${r.signal ?? `status ${r.status}`})`;
  const none = Object.fromEntries(STEPS.map(([k]) => [k, 0])) as Record<Step, number>;
  return { size, objects: 0, components: 0, nets: 0, bytes: 0, violations: 0, ms: none, failed: why };
}

const build = named ?? (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version.replace(/^(\d+)\.(\d+)\.0$/, (_, y: string, n: string) => `${y}.${n.padStart(3, '0')}`);
const kept = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { builds: BuildSpeed[] }) : { builds: [] };
const m = machine();
console.log(`Konium Designer ${build}: speed on ${m.cpu}, ${m.cores} cores, Node ${m.node} (pace ${m.pace} ms)`);
const today = new Date().toISOString().slice(0, 10);
const now: BuildSpeed = { build, date: today, machine: m, boards: [] };
for (const size of only.has('speed') ? sizes : []) {
  console.log(`A board of ${size} objects...`);
  const b = one(size);
  if (b.failed) console.log(`  ${b.failed}`);
  now.boards.push(b);
}
if (only.has('speed')) console.log(['Objects', 'Parts', 'File', 'Memory', ...STEPS.map((s) => s[1])].join(' | '));
for (const b of now.boards) console.log(b.failed ? `${b.size} asked for | ${b.failed}` : [b.objects, b.components, `${(b.bytes / 1e6).toFixed(1)} MB`, b.heap ? `${b.heap} MB` : '', ...STEPS.map(([k]) => f(b.ms[k]))].join(' | '));
const dirty = now.boards.filter((b) => b.violations);
const failed = now.boards.filter((b) => b.failed);
if (dirty.length) console.log(`The design rule check found violations on a measuring board (${dirty.map((b) => `${b.size}: ${b.violations}`).join(', ')}): they are made clean, so this is a fault to look into`);

const before = [...kept.builds].filter((b) => b.build.localeCompare(build, undefined, { numeric: true }) < 0).pop();
const worse = before && only.has('speed') ? slower(before, now) : [];
if (only.has('speed') && before && !comparable(before.machine, m)) console.log(`Not set beside ${before.build}: that build was measured on another machine (${before.machine.cpu}, pace ${before.machine.pace} ms)`);
for (const w of worse) console.log(`SLOWER than ${before!.build}: ${w.step} on the board of ${w.size} objects, ${f(w.before)} then, ${f(w.now)} now`);

/* ─── Round trips ─── */
let tripsNow: TripsKept | undefined;
if (only.has('trips')) {
  console.log('Round trips...');
  const t = await trips((x) => console.log(x), process.argv.includes('--through'));
  tripsNow = { build, date: today, ...t };
  for (const x of t.trips) { const sc = score(x.rows); console.log(`${x.design} | ${x.trip} | ${sc.before} objects | ${sc.same} the same, ${sc.changed} changed, ${sc.lost} lost, ${sc.added} added | ${x.notes.join('; ')}`); }
}
const tripFaults = (tripsNow?.trips ?? []).filter((x) => { const sc = score(x.rows); return !x.rows.length || sc.changed || sc.lost || sc.added; });
for (const x of tripFaults) console.log(`NOT WHOLE: ${x.design}, ${x.trip}`);

/* ─── The simulator against ngspice ─── */
let simNow: SimKept | undefined;
if (only.has('sim')) {
  console.log('The simulator against ngspice...');
  const r = await simScores();
  simNow = { build, date: today, reference: r.reference, referenceOptions: REFERENCE_OPTIONS, limits: LIMITS, circuits: r.circuits, scores: r.scores, failed: r.failed };
  for (const x of r.scores.filter((y) => !y.ok)) console.log(`OUTSIDE: ${x.circuit} | ${x.card} | ${x.signal} | ${x.measures.map((q) => `${q.what} ${q.worst} ${q.unit} (limit ${q.limit})`).join(', ')}`);
  for (const x of r.failed) console.log(`NO ANSWER: ${x.circuit} | ${x.card} | ${x.why}`);
  console.log(`${r.reference}: ${r.scores.length} signals of ${r.circuits.length} circuits, ${r.scores.filter((y) => !y.ok).length} outside their limits, ${r.failed.length} without an answer (Konium ${r.times.reduce((a, x) => a + x.konium, 0)} ms, the reference ${r.times.reduce((a, x) => a + x.reference, 0)} ms)`);
}
const simFaults = simNow ? simNow.scores.filter((x) => !x.ok).length + simNow.failed.length : 0;

if (write) {
  mkdirSync(dirname(file), { recursive: true });
  // (in the order of the builds' numbers, whenever each was measured)
  const builds = only.has('speed') ? [...kept.builds.filter((b) => b.build !== build), now].sort((a, b) => a.build.localeCompare(b.build, undefined, { numeric: true })) : kept.builds;
  if (only.has('speed')) writeFileSync(file, `${JSON.stringify({ steps: Object.fromEntries(STEPS.map(([k, , what]) => [k, what])), builds }, null, 1)}\n`);
  if (tripsNow) writeFileSync(beside('trips.json'), `${JSON.stringify(tripsNow, null, 1)}\n`);
  if (simNow) writeFileSync(beside('sim.json'), `${JSON.stringify(simNow, null, 1)}\n`);
  if (file.endsWith('speed.json')) writeFileSync(beside('README.md'), page({ speed: builds, trips: tripsNow ?? kept1<TripsKept>('trips.json'), sim: simNow ?? kept1<SimKept>('sim.json'), memoryGb: MEMORY / 1024, limitMinutes: limit }));
  console.log(`Kept in ${dirname(file)}`);
}
if (failed.length) console.log(`No numbers for ${failed.map((b) => `${b.size} (${b.failed})`).join(', ')}`);
process.exit(worse.length || dirty.length || tripFaults.length || simFaults ? 2 : 0);
