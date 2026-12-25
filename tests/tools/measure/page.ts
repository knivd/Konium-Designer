/**
 * The measurements as a page to read (docs/measurements/README.md), written by `npm run measure`
 * from the numbers it keeps beside it: speed.json (build by build), trips.json and sim.json (the
 * build last measured). Nothing on the page is written by hand but how the numbers are made and
 * what is not measured, which are said here.
 */
import { STEPS, type BuildSpeed } from './speed';
import { score, type Trip } from './trips';
import { LIMITS, type SimScore } from './simCompare';

export interface TripsKept { build: string; date: string; designs: { name: string; what: string }[]; trips: Trip[] }
export interface SimKept {
  build: string; date: string;
  /** The reference simulator as it names itself, and the options it is run with. */
  reference: string; referenceOptions: string;
  limits: typeof LIMITS;
  circuits: { name: string; what: string; parts: string }[];
  scores: SimScore[];
  failed: { circuit: string; card: string; why: string }[];
}
export interface PageInput { speed: BuildSpeed[]; trips?: TripsKept; sim?: SimKept; memoryGb: number; limitMinutes: number }

const n = (v: number) => v.toLocaleString('en-GB');
/** A step's time as it is read: milliseconds under a second, seconds from there. */
export const time = (v: number) => (v >= 10_000 ? `${(v / 1000).toFixed(1)} s` : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v < 100 ? v.toFixed(1) : Math.round(v)} ms`);
/** A difference as it is printed: three figures, and nothing smaller than a millionth told apart from nothing. */
export const small = (v: number) => (!Number.isFinite(v) ? 'no answer' : v < 1e-6 ? 'under 0.000001' : v >= 0.001 ? String(Number(v.toPrecision(2))) : v.toFixed(7).replace(/0+$/, ''));

/** Each run of the simulator comparison as one line: its signals, its points, and its worst difference of each kind. */
export function simRuns(sim: SimKept): { circuit: string; card: string; signals: number; points: number; worst: string; ok: boolean }[] {
  const out: ReturnType<typeof simRuns> = [];
  for (const s of sim.scores) {
    let r = out.find((x) => x.circuit === s.circuit && x.card === s.card);
    if (!r) out.push(r = { circuit: s.circuit, card: s.card, signals: 0, points: 0, worst: '', ok: true });
    r.signals++; r.points += s.points; r.ok &&= s.ok;
  }
  for (const r of out) {
    const of = sim.scores.filter((s) => s.circuit === r.circuit && s.card === r.card);
    const kinds = [...new Map(of.flatMap((s) => s.measures).map((m) => [m.what, m])).keys()];
    r.worst = kinds.map((k) => { const ms = of.flatMap((s) => s.measures.filter((m) => m.what === k)); const w = Math.max(...ms.map((m) => m.worst)); return `${k === 'value' ? '' : `${k} `}${small(w)}${ms[0]!.unit === '%' ? ' %' : ms[0]!.unit === 'dB' ? ' dB' : ' degrees'}`; }).join(', ');
  }
  return out;
}

/** The worst difference of each kind over every circuit, with the limit it is held to. */
export function simWorst(sim: SimKept): { what: string; worst: number; unit: string; limit: number; circuit: string }[] {
  const names: [SimScore['kind'], string, string][] = [['op', 'value', 'Operating point'], ['dc', 'value', 'DC sweep'], ['ac', 'gain', 'AC, gain'], ['ac', 'phase', 'AC, phase'], ['tran', 'value', 'Transient'], ['osc', 'frequency', 'Oscillators, frequency'], ['osc', 'swing', 'Oscillators, swing']];
  return names.flatMap(([kind, what, name]) => {
    const all = sim.scores.filter((s) => s.kind === kind).flatMap((s) => s.measures.filter((m) => m.what === what).map((m) => ({ m, s })));
    if (!all.length) return [];
    const w = all.reduce((a, b) => (b.m.worst > a.m.worst ? b : a));
    return [{ what: name, worst: w.m.worst, unit: w.m.unit === '%' ? '%' : w.m.unit === 'dB' ? 'dB' : 'degrees', limit: w.m.limit, circuit: w.s.circuit }];
  });
}

export function page(p: PageInput): string {
  const builds = p.speed;
  const sizes = [...new Set(builds.flatMap((b) => b.boards.map((x) => x.size)))].sort((a, b) => a - b);
  const out: string[] = [
    '# Measurements',
    '',
    'What Konium Designer does, measured: how long its heavy steps take, what comes back when a design is taken through a file format, and how its SPICE simulator\'s answers stand beside ngspice\'s. Every number here is made by one command, `npm run measure`, which also writes this page from the files beside it (`speed.json`, `trips.json`, `sim.json`). Nothing here is written by hand but how the numbers are made, and what is not measured.',
    '',
    '- [Speed](#speed)',
    '- [Round trips](#round-trips)',
    '- [The simulator, against ngspice](#the-simulator-against-ngspice)',
    '',
    '## Speed',
    '',
    'What the program takes for its heavy steps on boards made for measuring, build by build.',
    '',
    '### How the numbers are made',
    '',
    '- **The boards** are made by rule (tests/tools/measure/board.ts), the same for every build, so that builds can be set side by side. A board is rows of one cell: an eight-lead part with a chip part on each lead, every lead routed to its chip part in three segments, the chip parts\' other ends joined to ground through vias and to the supply, a ground pour over the bottom side and a supply pour over the top. Every board passes its own design rule check with no violation. An object is a pad, a track segment, a via, a line or an arc of a part\'s outline, or a text; poured copper is not counted.',
    '- **The steps** are timed one by one, as computation alone, each the best of up to five runs:',
    ...STEPS.map(([, name, what]) => `  - ${name}: ${what}.`),
    '- **Memory** is what the board takes once it is open: its objects, its nets and its picture, the file\'s own bytes apart. Before 26.217 a board that opened fast enough to be timed more than once was counted that many times over; those numbers were wrong and are left out.',
    `- **Each board is measured in a process of its own**, with ${p.memoryGb} GB of memory to work in (about what a browser gives a page) and ${p.limitMinutes} minutes at most. A board that runs out of either has no numbers, and the table says which it ran out of.`,
    '- **The machine** is named with each build\'s numbers. Numbers from two machines are not set side by side; on a shared machine the same build measured twice differs by up to a third.',
    '',
    '### What is not measured',
    '',
    '- Drawing on the screen: a frame\'s time on a graphics card. The picture\'s making is measured (Open, Redraw), its painting is not.',
    '- The schematic editor, the simulators and the routers.',
    '- Designs as people draw them. The measuring boards are regular, and a design of the same size can be faster or slower in a step.',
    '- Browsers. The steps are run as computation in Node, on the same engine Chrome has; a browser adds its own work, and other browsers have other engines.',
    '',
    '### The numbers',
    '',
  ];
  for (const size of sizes) {
    out.push(`#### A board of about ${n(size)} objects`, '', `| Build | Objects | Memory | ${STEPS.map((x) => x[1]).join(' | ')} |`, `|---|---|---|${STEPS.map(() => '---').join('|')}|`);
    for (const b of builds) {
      const x = b.boards.find((y) => y.size === size);
      if (!x) continue;
      out.push(x.failed ? `| ${b.build} | | | ${x.failed} |${STEPS.slice(1).map(() => ' ').join('|')}|` : `| ${b.build} | ${n(x.objects)} | ${x.heap ? `${n(x.heap)} MB` : ''} | ${STEPS.map(([k]) => time(x.ms[k])).join(' | ')} |`);
    }
    out.push('');
  }
  out.push('### The machines', '', '| Build | Measured | Processor | Cores | Node | Pace |', '|---|---|---|---|---|---|');
  for (const b of builds) out.push(`| ${b.build} | ${b.date} | ${b.machine.cpu} | ${b.machine.cores} | ${b.machine.node} | ${b.machine.pace} ms |`);
  out.push('', 'Pace is the time the machine takes for a fixed piece of arithmetic (sorting 400,000 numbers and four million square roots): it tells machines apart, and a machine that is busy.', '');

  if (p.trips) {
    const t = p.trips;
    out.push(
      '## Round trips',
      '',
      `A design taken through a file format and back, and what comes back set beside what went in, object by object. Measured with build ${t.build} on ${t.date}.`,
      '',
      '### How the numbers are made',
      '',
      '- **The designs** are Konium Designer\'s own, made by the program\'s own tools, so that anybody can make them again:',
      ...t.designs.map((d) => `  - ${d.name}: ${d.what}.`),
      '- **Its own files, read and written anew.** Each document (.SchDoc, .PcbDoc) is read, every part of it is written anew from what was read, and the result is read again. What was read the first time is set beside what was read the second: on a board its components, pads, tracks, arcs, vias, fills, texts, regions, 3D bodies, pours, nets, rules and shape; on a sheet every record with its place, its geometry, its text and its electrical settings. Lengths are compared to a micrometre. The file written is also written a second time and the two are compared byte by byte.',
      '- **KiCad\'s files, read and written back.** The design as a KiCad project is read by the program and written back as a KiCad project, and the two projects are set side by side (tests/tools/kicadRoundTrip.ts): on the board its footprints, pads, footprint graphics and fields, tracks, arcs, vias, zones and graphics; in the schematics their symbols, wires, junctions, labels, texts and sheets; the symbols kept in the schematics; every value of the project\'s settings; and KiCad\'s own identifiers of its objects. The KiCad projects are ones this program wrote from the designs above.',
      '- **To KiCad\'s files and back into the project.** The design is written as a KiCad project with itself beside it (Way back in the Export Wizard). KiCad\'s files are then written anew as another program might, their lists laid out otherwise and a symbol\'s pins and drawing in another order, with nothing changed; imported, the project is set beside what it was, object by object and file by file.',
      '- **A row** counts the objects that went in, and of those the ones that came back the same, came back changed, or did not come back; and the ones that came back without having gone in.',
      '',
      '### What is not measured',
      '',
      '- Files written by KiCad itself or by the desktop software. Those are other people\'s designs, and none is this project\'s to publish. A file from another program holds kinds of things this program\'s own writing does not, so these numbers say nothing of such files.',
      '- Whether KiCad opens what is written. There is no KiCad on the measuring machine: what is compared is file with file.',
      '- A design of the program\'s own taken into KiCad\'s files and back without the project going along. That trip cannot come back whole and is known not to: a 3D body drawn in the program comes back as a linked model file, the board\'s outline comes back as lines on a mechanical layer beside the board\'s shape, sheets take KiCad\'s paper and their objects move with it, and the net labels of a design of flat sheets come back as power ports. The nets and what they join are held by the program\'s own tests.',
      '- The other formats the program reads and writes.',
      '',
      '### The numbers',
      '',
    );
    for (const trip of [...new Set(t.trips.map((x) => x.trip))]) {
      out.push(`#### ${trip}`, '', '| Design | Objects | The same | Changed | Lost | Added | |', '|---|---|---|---|---|---|---|');
      for (const x of t.trips.filter((y) => y.trip === trip)) {
        const s = score(x.rows);
        out.push(`| ${x.design} | ${n(s.before)} | ${n(s.same)} | ${n(s.changed)} | ${n(s.lost)} | ${n(s.added)} | ${x.notes.join('; ')} |`);
      }
      out.push('');
      const differing = t.trips.filter((y) => y.trip === trip).flatMap((y) => y.rows.filter((r) => r.changed || r.lost || r.added).map((r) => `- ${y.design}, ${r.kind}: ${r.changed} changed, ${r.lost} lost, ${r.added} added${r.examples.length ? ` (${r.examples.slice(0, 2).join('; ')})` : ''}`));
      if (differing.length) out.push('What differs:', '', ...differing, '');
    }
  }

  if (p.sim) {
    const s = p.sim, runs = simRuns(s), L = s.limits;
    const within = runs.filter((r) => r.ok).length;
    out.push(
      '## The simulator, against ngspice',
      '',
      `The SPICE simulator's answers set beside those of ${s.reference} for the same netlists, signal by signal. Measured with build ${s.build} on ${s.date}.`,
      '',
      '### How the numbers are made',
      '',
      `- **The circuits** are Konium Designer's own, written for this (tests/tools/measure/simCircuits.ts): ${s.circuits.length} of them, small enough to read, and between them of every kind of part the simulator takes (resistors, capacitors, inductors and coupled inductors, independent sources, the four controlled sources, behavioural sources, diodes, bipolar transistors, MOSFETs of level 1, JFETs, switches, subcircuits). The models are plain ones with their parameters written out in the netlist, so that both simulators work from the same numbers.`,
      `- **The reference** is ngspice itself, compiled to WebAssembly (the eecircuit-engine package), given the same netlist text. It is the yardstick, so it is run a thousand times tighter than it comes (\`${s.referenceOptions.replace(/^\.options\s+/, '')}\`): what is left between the two is then this simulator's own error. Konium Designer's simulator is run as it comes.`,
      '- **What is compared** in each kind of analysis, and the limit a difference is held to:',
      `  - Operating point: each value, as a part of that value. Limit ${L.op} %.`,
      `  - DC sweep: point by point, as a part of the largest value the signal takes in the sweep. Limit ${L.dc} %.`,
      `  - AC: at each frequency the gain in decibels and the phase in degrees. Limits ${L.acDb} dB and ${L.acDeg} degrees.`,
      `  - Transient: the signal read at the reference's own time points, as a part of the signal's swing. A point counts as met when the reference's value lies within what the signal does one printing step either side of that moment: two simulators choose their own time steps, and an edge a few nanoseconds apart is not a difference in the answer. Limit ${L.tran} %.`,
      `  - An oscillator starts by itself, so its phase is its own: its frequency and its swing are compared, after it has settled. Limits ${L.oscFreq} % and ${L.oscSwing} %.`,
      '- **A build whose simulator moves past a limit** ends the command with a status that says so, so that it is not delivered unnoticed.',
      '',
      '### What is not measured',
      '',
      '- Makers\' models of real parts. None is this project\'s to publish, and they lean on model kinds beyond the plain ones here.',
      '- What the simulator does not take: MOSFET models above level 1 (a model of another level is taken as level 1, and the simulator says so), transmission lines, MESFETs. A netlist that holds one is told so line by line.',
      '- The noise, pole-zero, transfer-function and Fourier analyses: they are run from the same operating point and the same device values, but their answers are not set beside the reference\'s here.',
      '- Live Simulation as it runs. It works on this same simulator, stepping time as you watch: that stepping is not set beside the reference here.',
      '- Speed. The two are not timed against each other: the reference runs here as WebAssembly at tolerances far tighter than it comes with.',
      '',
      '### The numbers',
      '',
      `${runs.length} analyses of ${s.circuits.length} circuits, ${n(s.scores.length)} signals, ${n(s.scores.reduce((a, x) => a + x.points, 0))} points compared: ${within === runs.length && !s.failed.length ? 'every one within its limit' : `${within} within their limits, ${runs.length - within} outside${s.failed.length ? `, ${s.failed.length} without an answer` : ''}`}.`,
      '',
      '| | Largest difference | In | Limit |', '|---|---|---|---|',
      ...simWorst(s).map((w) => `| ${w.what} | ${small(w.worst)} ${w.unit} | ${w.circuit} | ${w.limit} ${w.unit} |`),
      '',
      '#### The circuits',
      '',
      ...s.circuits.map((c) => `- **${c.name}.** ${c.what}.`),
      '',
      '#### Analysis by analysis',
      '',
      '| Circuit | Analysis | Signals | Points | Largest difference | |', '|---|---|---|---|---|---|',
      ...runs.map((r) => `| ${r.circuit} | \`${r.card}\` | ${r.signals} | ${n(r.points)} | ${r.worst} | ${r.ok ? 'within' : '**outside**'} |`),
      '',
    );
    if (s.failed.length) out.push('Without an answer:', '', ...s.failed.map((f) => `- ${f.circuit}, \`${f.card}\`: ${f.why}`), '');
  }
  return out.join('\n');
}
