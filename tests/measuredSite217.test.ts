/**
 * 26.217, R23: the website's Measured page (website/site.mjs) is written from what npm run measure
 * keeps in docs/measurements, and says nothing those files do not: every time, every count and
 * every difference on it is one of theirs, read as the page reads them.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { PAGES, SOURCE, SOURCES, day, renderSite, sitemap, slight, spell } from '../website/site.mjs';
import { small, time, type SimKept, type TripsKept } from './tools/measure/page';
import { score } from './tools/measure/trips';
import type { BuildSpeed } from './tools/measure/speed';
import speedKept from '../docs/measurements/speed.json';
import tripsKept from '../docs/measurements/trips.json';
import simKept from '../docs/measurements/sim.json';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const site = renderSite({ version: '26.217', sha256: 'ab'.repeat(32), mb: '11.1', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured }) as [string, string][];
const html = site.find(([f]) => f === 'measured/index.html')![1];
const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const n = (v: number) => v.toLocaleString('en-GB');

describe('the website\'s Measured page (R23, 26.217)', () => {
  const builds = (speedKept as unknown as { builds: BuildSpeed[] }).builds, now = builds[builds.length - 1]!;
  const trips = tripsKept as unknown as TripsKept, sim = simKept as unknown as SimKept;

  it('is a page of the site: in the sitemap, linked from every page\'s foot, from the home page, the FAQ and Formats, and in llms.txt', () => {
    expect(PAGES.map((p: { path: string }) => p.path)).toContain('measured/index.html');
    expect(sitemap()).toContain('<loc>https://konium.app/measured/</loc>');
    for (const [f, page] of site) expect(page, f).toMatch(/<a href="(\.\.\/)*measured\/">Measured<\/a>/);
    const of = (p: string) => site.find(([f]) => f === p)![1];
    expect(of('index.html')).toContain('<a href="measured/">Measured</a>: its speed on large boards');
    expect(of('faq/index.html')).toContain('<a href="../measured/">measured and published</a>');
    expect(of('formats/index.html')).toContain('<a href="../measured/#round-trips">measured</a>');
    expect(llms).toContain('https://konium.app/measured/');
    expect(html).toContain('<title>Measured: speed, round trips and the simulator beside ngspice, in numbers | Konium Designer</title>');
  });

  it('reads times and differences as the measurements\' own page does', () => {
    for (const v of [0.4, 4.94, 53.4, 669, 1086, 3798, 9999, 15_700, 428_900]) expect(spell(v), String(v)).toBe(time(v));
    for (const v of [0, 3.2e-7, 0.0000052, 0.000236, 0.0031, 0.127, 2.5, Infinity]) expect(slight(v), String(v)).toBe(small(v));
    expect([spell(669), spell(1086), spell(3798), spell(15_700)]).toEqual(['669 ms', '1.09 s', '3.80 s', '15.7 s']);
    expect(day('2026-11-30')).toBe('30 November 2026');
  });

  it('gives the newest build\'s speed, every board and every step, and the first build\'s beside it', () => {
    expect(text).toContain(`Build ${now.build}, measured on ${day(now.date)}`);
    for (const b of now.boards) {
      expect(b.failed, String(b.size)).toBeUndefined();
      const row = [n(b.objects), `${n(b.heap!)} MB`, ...(['open', 'redraw', 'drc', 'pours', 'model3d', 'gerber', 'save'] as const).map((k) => spell(b.ms[k]))].join(' ');
      expect(text, String(b.size)).toContain(row);
    }
    const first = builds[0]!;
    expect(first.build).toBe('26.215');
    // (said to be on the same machine only when it was: the first build's processor is named when the newest was measured on another)
    const same = first.machine.cpu === now.machine.cpu && first.machine.cores === now.machine.cores;
    expect(text).toContain(`The same boards in build ${first.build}, ${same ? 'on the same machine' : `measured on ${first.machine.cpu}`}, before the work this measuring led to:`);
    const big = first.boards.find((b) => b.size === 50_000)!, bigNow = now.boards.find((b) => b.size === 50_000)!;
    expect(text).toContain(`${n(bigNow.objects)} ${spell(big.ms.open)} ${spell(bigNow.ms.open)} ${spell(big.ms.drc)} ${spell(bigNow.ms.drc)} ${spell(big.ms.gerber)} ${spell(bigNow.ms.gerber)}`);
    // (a board the first build had no numbers for says why, and claims no numbers)
    const none = first.boards.find((b) => b.failed);
    if (none) expect(text).toContain(`${none.failed} ${spell(now.boards.find((b) => b.size === none.size)!.ms.open)} no number`);
  });

  it('gives every round trip as it was scored, and says what was not measured', () => {
    for (const t of trips.trips) {
      const s = score(t.rows);
      expect(text, `${t.design} ${t.trip}`).toContain(`${t.design} ${n(s.before)} ${n(s.same)} ${n(s.changed)} ${n(s.lost)} ${n(s.added)} ${t.notes.join('; ')}`);
    }
    expect(text).toContain('Whether KiCad opens what is written. There is no KiCad on the measuring machine');
    expect(text).toContain('Files written by KiCad itself or by Altium Designer.');
    expect(text).toContain('That trip cannot come back whole and is known not to');
  });

  it('gives the simulator\'s largest differences beside ngspice, with their limits, and names the reference and where it is from', () => {
    expect(text).toContain(`(version ${sim.reference.replace('ngspice-', '')})`);
    const runs = new Set(sim.scores.map((s) => `${s.circuit}|${s.card}`)).size;
    expect(text).toContain(`${runs} analyses of ${sim.circuits.length} circuits, ${n(sim.scores.length)} signals, ${n(sim.scores.reduce((a, s) => a + s.points, 0))} points compared, every one within its limit.`);
    const worst = (kind: string, what: string) => Math.max(...sim.scores.filter((s) => s.kind === kind).flatMap((s) => s.measures.filter((m) => m.what === what).map((m) => m.worst)));
    expect(text).toContain(`Operating point ${slight(worst('op', 'value'))} % ${sim.limits.op} %`);
    expect(text).toContain(`AC, gain ${slight(worst('ac', 'gain'))} dB ${sim.limits.acDb} dB`);
    expect(text).toContain(`Transient ${slight(worst('tran', 'value'))} % ${sim.limits.tran} %`);
    expect(text).toContain(`Oscillators, frequency ${slight(worst('osc', 'frequency'))} % ${sim.limits.oscFreq} %`);
    for (const c of sim.circuits) expect(text, c.name).toContain(`${c.name}. ${c.what}.`);
    expect(html).toContain(`<a href="${SOURCES.ngspice}" rel="noopener">ngspice</a>`);
    expect(html).toContain(`<a href="${SOURCES.ngspiceWasm}" rel="noopener">eecircuit-engine</a>`);
    expect(text).toContain(sim.referenceOptions.replace('.options ', ''));
    expect(text).toContain('Makers\' models of real parts.');
    expect(text).toContain('Live Simulation as it runs. It works on this same simulator');
  });

  it('says how to make the numbers again, from the published source', () => {
    expect(html).toContain(`git clone ${SOURCE}.git`);
    expect(text).toContain('npm run measure');
    expect(html).toContain(`<a href="${SOURCE}/tree/main/docs/measurements" rel="noopener">docs/measurements</a>`);
  });
});
