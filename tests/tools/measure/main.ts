/**
 * The measurements, by one command:
 *
 *   npm run measure [-- --sizes 1000,10000 --no-write]
 *
 * Speed: the measuring boards of 1,000, 10,000, 50,000 and 200,000 objects, each heavy step timed
 * (tests/tools/measure/speed.ts), each board in a process of its own with 4 GB of memory to work in
 * (about what a browser gives a page) and --limit minutes at most (20). A board that runs out of
 * either is kept as failed, with the reason. The numbers are kept build by build in
 * docs/measurements/speed.json, and a step that takes half as long again as in the build before, on
 * a machine that compares, is named: the command then ends with status 2, so that a slower build is
 * not delivered unnoticed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { cpus } from 'node:os';
import { spawnSync } from 'node:child_process';
import { STEPS, comparable, pace, slower, type BoardSpeed, type BuildSpeed, type Machine, type Step } from './speed';

/** The machine the numbers are made on (kept with them: numbers of two machines are not set side by side). */
function machine(): Machine {
  const c = cpus();
  return { cpu: (c[0]?.model ?? 'unknown').replace(/\s+/g, ' ').trim(), cores: c.length, node: process.version, pace: pace() };
}

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const sizes = (arg('--sizes') ?? '1000,10000,50000,200000').split(',').map(Number).filter((n) => n > 0);
const file = arg('--out') ?? 'docs/measurements/speed.json';
const write = !process.argv.includes('--no-write');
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

const build = named ?? (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version.replace(/\.0$/, '');
const kept = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { builds: BuildSpeed[] }) : { builds: [] };
const m = machine();
console.log(`Konium Designer ${build}: speed on ${m.cpu}, ${m.cores} cores, Node ${m.node} (pace ${m.pace} ms)`);
const now: BuildSpeed = { build, date: new Date().toISOString().slice(0, 10), machine: m, boards: [] };
for (const size of sizes) {
  console.log(`A board of ${size} objects...`);
  const b = one(size);
  if (b.failed) console.log(`  ${b.failed}`);
  now.boards.push(b);
}
const f = (n: number) => (n >= 10_000 ? `${(n / 1000).toFixed(1)} s` : `${n < 100 ? n.toFixed(1) : Math.round(n)} ms`);
console.log(['Objects', 'Parts', 'File', 'Memory', ...STEPS.map((s) => s[1])].join(' | '));
for (const b of now.boards) console.log(b.failed ? `${b.size} asked for | ${b.failed}` : [b.objects, b.components, `${(b.bytes / 1e6).toFixed(1)} MB`, b.heap ? `${b.heap} MB` : '', ...STEPS.map(([k]) => f(b.ms[k]))].join(' | '));
const dirty = now.boards.filter((b) => b.violations);
const failed = now.boards.filter((b) => b.failed);
if (dirty.length) console.log(`The design rule check found violations on a measuring board (${dirty.map((b) => `${b.size}: ${b.violations}`).join(', ')}): they are made clean, so this is a fault to look into`);

const before = [...kept.builds].filter((b) => b.build.localeCompare(build, undefined, { numeric: true }) < 0).pop();
const worse = before ? slower(before, now) : [];
if (before && !comparable(before.machine, m)) console.log(`Not set beside ${before.build}: that build was measured on another machine (${before.machine.cpu}, pace ${before.machine.pace} ms)`);
for (const w of worse) console.log(`SLOWER than ${before!.build}: ${w.step} on the board of ${w.size} objects, ${f(w.before)} then, ${f(w.now)} now`);
/** The kept numbers as a page to read (docs/measurements/README.md): how they are made, then a table for each size of board, a row a build. */
function page(builds: BuildSpeed[]): string {
  const sizes = [...new Set(builds.flatMap((b) => b.boards.map((x) => x.size)))].sort((a, b) => a - b);
  const n = (v: number) => v.toLocaleString('en-GB');
  const out: string[] = [
    '# Speed, measured',
    '',
    'What Konium Designer takes for its heavy steps on boards made for measuring, build by build. The numbers are made by one command, `npm run measure`, which also writes this page from `speed.json` beside it. Nothing here is written by hand.',
    '',
    '## How the numbers are made',
    '',
    '- **The boards** are made by rule (tests/tools/measure/board.ts), the same for every build, so that builds can be set side by side. A board is rows of one cell: an eight-lead part with a chip part on each lead, every lead routed to its chip part in three segments, the chip parts\' other ends joined to ground through vias and to the supply, a ground pour over the bottom side and a supply pour over the top. Every net is joined and no design rule is broken. A board\'s objects are all its primitives: pads, tracks, vias, arcs, texts, the parts\' 3D bodies and the poured copper.',
    '- **The steps** are timed one by one, as computation alone, each the best of up to five runs:',
    ...STEPS.map(([, name, what]) => `  - ${name}: ${what}.`),
    '- **Memory** is what the open board takes: its objects, its nets and its picture, the file\'s own bytes apart.',
    `- **Each board is measured in a process of its own**, with ${MEMORY / 1024} GB of memory to work in (about what a browser gives a page) and ${limit} minutes at most. A board that runs out of either has no numbers, and the table says which it ran out of.`,
    '- **The machine** is named with each build\'s numbers. Numbers from two machines are not set side by side; on a shared machine the same build measured twice differs by up to a third.',
    '',
    '## What is not measured here',
    '',
    '- Drawing on the screen: a frame\'s time on a graphics card. The picture\'s making is measured (Open, Redraw), its painting is not.',
    '- The schematic editor, the simulators and the routers.',
    '- Designs as people draw them. The measuring boards are regular, and a design of the same size can be faster or slower in a step.',
    '',
    '## The numbers',
    '',
  ];
  for (const size of sizes) {
    out.push(`### A board of about ${n(size)} objects`, '', `| Build | Objects | Memory | ${STEPS.map((x) => x[1]).join(' | ')} |`, `|---|---|---|${STEPS.map(() => '---').join('|')}|`);
    for (const b of builds) {
      const x = b.boards.find((y) => y.size === size);
      if (!x) continue;
      out.push(x.failed ? `| ${b.build} | | | ${x.failed} |${STEPS.slice(1).map(() => ' ').join('|')}|` : `| ${b.build} | ${n(x.objects)} | ${x.heap ? `${n(x.heap)} MB` : ''} | ${STEPS.map(([k]) => f(x.ms[k])).join(' | ')} |`);
    }
    out.push('');
  }
  out.push('## The machines', '', '| Build | Measured | Processor | Cores | Node | Pace |', '|---|---|---|---|---|---|');
  for (const b of builds) out.push(`| ${b.build} | ${b.date} | ${b.machine.cpu} | ${b.machine.cores} | ${b.machine.node} | ${b.machine.pace} ms |`);
  out.push('', 'Pace is the time the machine takes for a fixed piece of arithmetic (sorting 400,000 numbers and four million square roots): it tells machines apart, and a machine that is busy.', '');
  return out.join('\n');
}

if (write) {
  mkdirSync(dirname(file), { recursive: true });
  // (in the order of the builds' numbers, whenever each was measured)
  const builds = [...kept.builds.filter((b) => b.build !== build), now].sort((a, b) => a.build.localeCompare(b.build, undefined, { numeric: true }));
  writeFileSync(file, `${JSON.stringify({ steps: Object.fromEntries(STEPS.map(([k, , what]) => [k, what])), builds }, null, 1)}\n`);
  if (file.endsWith('speed.json')) writeFileSync(file.replace(/speed\.json$/, 'README.md'), page(builds));
  console.log(`Kept in ${file}`);
}
if (failed.length) console.log(`No numbers for ${failed.map((b) => `${b.size} (${b.failed})`).join(', ')}`);
process.exit(worse.length || dirty.length ? 2 : 0);
