/**
 * The routing situations drawn, before and after, into docs/routing with a page that lists them:
 *
 *   npm run routing-pictures [-- name,name]
 *
 * tests/push218.test.ts asks that every situation has its two pictures there, so a situation
 * added or changed is drawn again by this command before it is kept.
 *
 *   npm run routing-pictures -- --board name file.PcbDoc
 *
 * writes one situation's board to a file instead (the browser check opens it in the program and
 * makes the route there with the mouse).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { SITUATIONS, play } from './situations';
import { writePcbDoc } from '../../../src/formats/altium/pcbdoc';

const DIR = 'docs/routing';
const only = process.argv.includes('--board') ? [] : (process.argv.slice(2).find((a) => !a.startsWith('-')) ?? '').split(',').filter(Boolean);

async function main(): Promise<void> {
  const at = process.argv.indexOf('--board');
  if (at >= 0) {
    const s = SITUATIONS.find((x) => x.name === process.argv[at + 1]);
    if (!s || !process.argv[at + 2]) { console.error('--board name file.PcbDoc'); process.exit(1); }
    writeFileSync(process.argv[at + 2]!, writePcbDoc(await s.build()));
    return;
  }
  mkdirSync(DIR, { recursive: true });
  const rows: string[] = [];
  let failed = 0;
  for (const s of SITUATIONS) {
    if (only.length && !only.includes(s.name)) continue;
    const r = await play(s);
    writeFileSync(`${DIR}/${s.name}-before.svg`, r.svg[0] + '\n');
    writeFileSync(`${DIR}/${s.name}-after.svg`, r.svg[1] + '\n');
    const held = r.driven.stops.map((x) => x.why);
    const wrong = held.filter((w) => !s.stops || !w.includes(s.stops)).length + (s.stops && !held.length ? 1 : 0);
    if (wrong || r.violations.length) failed++;
    console.log(`${s.name.padEnd(12)} ${r.driven.moves} moves, the slowest ${r.driven.worstMs.toFixed(1)} ms; ${held.length ? `held: ${[...new Set(held)].join(', ')}` : 'no stop'}; ${r.violations.length} violations${wrong || r.violations.length ? '  <-- not as it should be' : ''}`);
    rows.push(`## ${s.title}\n\n| Before | After |\n|---|---|\n| ![before](${s.name}-before.svg) | ![after](${s.name}-after.svg) |\n\n${s.stops ? `The route is meant to be held here (${s.stops}).` : 'The route is made without a stop.'}\n`);
  }
  if (!only.length) {
    writeFileSync(`${DIR}/README.md`, [
      '# Routing situations',
      '',
      'Dense places where a route made by hand in Push Obstacles has to move what is in its way: each is a board of',
      "Konium's own, the way the cursor goes (the dashed line, a click at each turn), and the board before and after.",
      'They are kept as tests (`tests/push218.test.ts` plays every one of them) and drawn by `npm run routing-pictures`,',
      'which writes this page. Top layer red, bottom layer blue, pads and vias through the board grey.',
      '',
      'How the pushing works is told at the head of `src/model/shove.ts`.',
      '',
      ...rows,
    ].join('\n'));
  }
  if (failed) { console.error(`${failed} situation(s) not as they should be`); process.exit(2); }
}

void main();
