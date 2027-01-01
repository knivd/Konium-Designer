/**
 * The command-line tool: the program's work without its window, for a build server or a script.
 *
 *   node konium-cli.mjs outputs Board.PrjPcb gerber drill placement bom
 *   node konium-cli.mjs drc Board.PrjPcb          (exit status 1 when there are violations)
 *   node konium-cli.mjs convert Board.PrjPcb kicad
 *
 * It is built from the program's own source (vite.cli.config.ts): a design is held as a project
 * whose documents are all closed (host.ts), and the functions the menus call are called on it.
 * What it writes is therefore what File › Fabrication Outputs, an Output Job, Project › Compile,
 * Tools › Design Rule Check and the Export Wizard write.
 */
import { applyScript, snapshot } from '../scripting/board';
import { applySheetScript, sheetSnapshot } from '../scripting/sheet';
import { scriptSpeaksOf } from '../scripting/sandbox';
import { runScriptCode } from './script';
import { mm } from '../core/units';
import { readPcbDoc, writePcbDoc } from '../formats/altium/pcbdoc';
import { PANEL_HOUSES, buildPanel, panelName, panelSetup, type PanelSetup } from '../model/panel';
import { effect } from '@preact/signals';
import { messages as appMessages, toast } from '../app/state';
import { compileOptions, projectSheets } from '../app/project';
import { compileProject } from '../model/compile';
import { boardHouseFiles, containerOutputs, containerPdfName, interactiveBomFile, outputFiles, outputPages, outputVariantName, statusEntry } from '../app/outjobRun';
import { FAB_HOUSES } from '../model/fabSets';
import { defaultOrder, orderReport, orderVerdict, runOrder } from '../app/orderRun';
import { STATE_WORDS } from '../formats/orderReport';
import { footprintFinder } from '../app/eco';
import { pagesPdf } from '../app/pdfExport';
import { svgFiles } from '../app/svgFiles';
import { PAPERS, pageSetup } from '../app/print';
import { outputFolder } from '../app/dialogs/Outputs';
import { bomFile } from '../app/dialogs/Bom';
import { reportHtml } from '../app/dialogs/Drc';
import { projectForExport } from '../app/exportFiles';
import { newOutput, outJobMedia, OUTPUT_KINDS as JOB_KINDS, type OutJobDocument, type OutJobOutput } from '../formats/altium/outjob';
import { docBaseName } from '../formats/altium/prjpcb';
import { load, save } from '../formats/registry';
import { EXPORTERS, packed } from '../formats/exporters';
import { statusReport, type StatusEntry } from '../formats/reports';
import { zip } from '../formats/zip';
import type { OutputFile } from '../formats/gerber/gerber';
import { bomItems, buildBom, defaultBomSetup } from '../model/bom';
import { readVariants, variantComponents, type Variant } from '../model/variants';
import { drcRules, runDrc } from '../model/drc';
import { drcSettings } from '../model/drcOptions';
import { isCopper } from '../model/layers';
import { UNITS_PER_MM } from '../core/units';
import { boardOfTarget, openTarget, UsageError, type Target } from './host';
import { compareLooks, comparedBoards, comparedText, compiled, lookAt, nothingChanged, partsLike, trace, traceText } from './look';
import { blocksText, madeText, makeDesign } from './make';
import { readPdf, readText } from './schematic';
import { SKILL_NAME, skillText } from './skill';
import { baseOf, dirOf, joinPath, stemOf, type Io } from './io';

declare const __APP_VERSION__: string;
export const CLI_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** The netlist output's type name as an Output Job file has it. */
const NETLIST_TYPE = JOB_KINDS.find((k) => k.category === 'Netlist')!.types[0]![0];
/** The kinds `outputs` takes, each the Output Job type the program writes it as. */
export const OUTPUT_KINDS: Record<string, { type: string; name: string; category: string; print?: boolean; svg?: boolean; own?: 'ibom' | 'house' }> = {
  gerber: { type: 'Gerber', name: 'Gerber Files', category: 'Fabrication' },
  'gerber-x2': { type: 'Gerber X2', name: 'Gerber X2 Files', category: 'Fabrication' },
  drill: { type: 'NC Drill', name: 'NC Drill Files', category: 'Fabrication' },
  placement: { type: 'Pick Place', name: 'Generates pick and place files', category: 'Assembly' },
  bom: { type: 'BOM_PartType', name: 'Bill of Materials', category: 'Report' },
  'simple-bom': { type: 'SimpleBOM', name: 'Simple BOM', category: 'Report' },
  netlist: { type: NETLIST_TYPE, name: 'Netlist (.NET)', category: 'Netlist' },
  ipc2581: { type: 'IPC2581', name: 'IPC-2581 Files', category: 'Fabrication' },
  odb: { type: 'ODB', name: 'ODB++ Files', category: 'Fabrication' },
  step: { type: 'ExportSTEP', name: 'Export STEP', category: 'Export' },
  gltf: { type: 'ExportGLTF', name: 'Export glTF', category: 'Export' },
  vrml: { type: 'ExportVRML', name: 'Export VRML', category: 'Export' },
  idf: { type: 'ExportIDF', name: 'Export IDF', category: 'Export' },
  pdf3d: { type: 'PDF3D', name: 'PDF3D', category: 'Documentation' },
  testpoints: { type: 'Test Points', name: 'Test Point Report', category: 'Fabrication' },
  'drc-report': { type: 'Design Rules Check', name: 'Design Rules Check', category: 'Validation' },
  'erc-report': { type: 'Electrical Rules Check', name: 'Electrical Rules Check', category: 'Validation' },
  // Prints, each written as a PDF
  'schematic-pdf': { type: 'Schematic Print', name: 'Schematic Prints', category: 'Documentation', print: true },
  'pcb-pdf': { type: 'PCB Print', name: 'PCB Prints', category: 'Documentation', print: true },
  'assembly-pdf': { type: 'Assembly', name: 'Assembly Drawings', category: 'Assembly', print: true },
  'drill-pdf': { type: 'Drill', name: 'Drill Drawing', category: 'Fabrication', print: true },
  'final-pdf': { type: 'Final', name: 'Final Artwork Prints', category: 'Fabrication', print: true },
  'mask-pdf': { type: 'Mask', name: 'Mask Set', category: 'Fabrication', print: true },
  'plane-pdf': { type: 'Plane', name: 'Power-Plane Set', category: 'Fabrication', print: true },
  // The same pages as SVG files, one a page
  ...Object.fromEntries(([['schematic', 'Schematic Print', 'Schematic Prints'], ['pcb', 'PCB Print', 'PCB Prints'], ['assembly', 'Assembly', 'Assembly Drawings'], ['drill', 'Drill', 'Drill Drawing'], ['final', 'Final', 'Final Artwork Prints'], ['mask', 'Mask', 'Mask Set'], ['plane', 'Plane', 'Power-Plane Set']] as const)
    .map(([k, type, name]) => [`${k}-svg`, { type, name, category: 'Documentation', print: true, svg: true }])),
  // Konium Designer's own: the interactive BOM page, and a board house's files in one go
  ibom: { type: 'Interactive BOM', name: 'Interactive BOM', category: 'Assembly', own: 'ibom' },
  ...Object.fromEntries(FAB_HOUSES.map((h) => [h.id === 'generic' ? 'board-house' : h.id, { type: h.id, name: `Files For ${h.label}`, category: 'Fabrication', own: 'house' as const }])),
};
const COLOURS = ['colour', 'grey', 'mono'] as const;
const DEFAULT_KINDS = ['gerber', 'drill', 'placement', 'bom'];
const BOM_FORMATS = ['xlsx', 'csv', 'txt', 'html'] as const;

export const HELP = `Konium Designer ${CLI_VERSION}, command-line tool

  node konium-cli.mjs <command> <design> [options]

Commands
  outputs <design> [kinds]    Write fabrication and assembly files. Kinds: ${Object.keys(OUTPUT_KINDS).join(', ')}.
                              With none: ${DEFAULT_KINDS.join(', ')}.
  outjob <project> [job]      Run the Folder Structure and PDF containers of an Output Job, as Generate content does.
  erc <design>                Compile the schematics and list what is wrong. Exit status 1 when there are errors.
  drc <design>                Run the design rule check on the board. Exit status 1 when there are violations.
  order <design> [house]      Everything that decides whether the design can be ordered, in one go: the schematic, the
                              board against it, routing, design rules, what the house makes, the bill, how the parts
                              are turned, and the house's files written and read back. Writes the files and a report.
                              House: ${FAB_HOUSES.map((h) => h.id).join(', ')}. Exit status 1 when something has to be put
                              right first. No supplier is asked for stock: the tool makes no connections.
  convert <design> <format>   Write the design in another format: ${EXPORTERS.map((e) => e.id).join(', ')};
                              prjpcb writes the project and its documents (.PrjPcb, .SchDoc, .PcbDoc).
  panel <design> [house]      Make a panel of the board, <board>-Panel.PcbDoc, beside it: copies in rows and columns,
                              held by tabs with mouse bites or parted by V-cuts, with rails, fiducials and
                              tooling holes. House: ${PANEL_HOUSES.map((h) => h.id).join(', ')} (its published figures).
  run <design> <script.js>    Run a script on the design's board, or on its schematic sheets when the script works on
                              a sheet: what it prints is said, the files it makes are written, and its changes are
                              saved to the document only with --save.
  info <design>               Say what a project or a document holds.
  parts <design> [words]      List the parts: designator, value, part, footprint. With words, those that have every
                              one of them in what they are called; a word with a * is held against designators (R*).
  trace <design> <what> ...   Say what a net (SDA), a part (U1) or a pin of one (U1.5, U1.PA3) is joined to, over all
                              sheets, and what is reached from there through a resistor, a ferrite, a fuse or a jumper.
  compare <older> <newer>     Say what differs between two versions: parts, values, footprints, nets, and the pins that
                              are on another net now. Exit status 1 when something does.
  blocks [words]              The circuit blocks a design can be made of; "blocks how" tells how they are joined.
  make <request.json>         Make a design from blocks chosen in the request, as Prompt to Gerbers does once a model has
                              chosen them: a project with its sheet, its board placed and routed, and the board house's
                              files when nothing stands in the way. No model is asked. Exit status 1 with a fault.
  schematic <file>            Redraw a published schematic: a project with a sheet for each page, drawn as published, and a
                              library of its symbols, from a PDF, a scan or a picture (.pdf, .png, .jpg). Says what it
                              was unsure of. It is read here: no AI service is asked.
  mcp [folder ...]            Serve these to an AI agent over the Model Context Protocol, on standard input and output.
                              It reads in the folders named (without one: the folder it is started in), and writes
                              nothing without --write.
  skill <folder>              Write a skill for AI agents into the folder: ${SKILL_NAME}/SKILL.md with a copy of this
                              file beside it.
  licences                    The notices of the software built into this file.

A design is a .PrjPcb project, a folder with one in it, a .PcbDoc or a .SchDoc, or another
tool's files (KiCad, PADS, EasyEDA, Proteus, LTspice, gEDA, P-CAD, CADSTAR, CircuitStudio, CircuitMaker, SOLIDWORKS PCB, OrCAD, Allegro, Fabmaster, EAGLE, DipTrace, EDIF, IPC-2581),
which are imported first.

Options
  -o, --out <folder>      Where the files go. Without it: the project's output folder
                          ("Project Outputs for <name>") beside the design.
  --zip                   outputs, outjob: one .zip in place of the files.
  --variant <name>        outputs, order: the assembly variant the placement file and the BOM are made for.
  --bom-format <format>   outputs: ${BOM_FORMATS.join(', ')} (xlsx without it).
  --container <name>      outjob: that container alone.
  --paper <name>          PDFs: ${Object.keys(PAPERS).join(', ')} (A4 without it); --portrait turns it upright.
  --colours <set>         PDFs: ${COLOURS.join(', ')} (colour without it).
  --report <file>         drc: write the report (.html) as well.
  --bare                  order: bare boards, with no parts on them.
  --columns <n>           panel: boards across (2 without it); --rows <n>: boards up (2 without it).
  --turn rows|columns|boards  panel: every other row, column or board turned by 180 degrees.
  --vcut                  panel: V-cuts in place of tabs with mouse bites.
  --gap <mm>              panel: the space between boards.
  --rails <mm>            panel: the top and bottom rails' width (0 for none); --side-rails <mm>: left and right.
  --no-fiducials          panel: no fiducials; --no-tooling: no tooling holes; --no-bites: tabs without mouse bites.
  --on <document>         run: the document the script runs on (a .PcbDoc or .SchDoc of the project by its name).
  --save                  run: write the documents the script changed back to their files.
  --warnings-as-errors    erc: a warning fails the check too; order: so does a thing to look at.
  --board                 parts, trace, compare: ask the board and not the schematic.
  --through <n>           trace: how many parts of two pins to go on through (1 without it, 0 for none).
  --sheet-only            make: the schematic and its footprints, without a board.
  --pages <list>          schematic: the pages to read, 1,3-5 (every schematic among them without it); --list: only say
                          what the pages are.
  --names project|sheet   schematic: a net's name joins over all sheets, or on its own sheet only (as the program that
                          made the PDF has it, without this).
  --footprints <size>     schematic: give the parts footprints, those that are sure: by part number, by the package written
                          beside them, and this size (0603) for chip parts that say none; none leaves those.
  --replace               make, schematic, skill: write over what is there.
  --write <folder>        mcp: offer the tools that write files as well, into this folder and nowhere else.
  --json                  erc, drc, order, info, parts, trace, compare, make, schematic: the result as JSON on standard output.
  -q, --quiet             Say nothing but errors.
  -h, --help              This text.
  -V, --version           The version.

Exit status: 0 done; 1 a check found something, or an output could not be made; 2 the command
or a file was not understood.

Konium Designer is free software under the GNU General Public License, version 3 or later,
with no warranty. Copyright (C) 2026 Konstantin Dimitrov. https://konium.app
`;

interface Options {
  out?: string; zip: boolean; variant?: string; bomFormat: (typeof BOM_FORMATS)[number]; container?: string; report?: string;
  paper?: string; portrait: boolean; colours?: (typeof COLOURS)[number];
  warningsAsErrors: boolean; json: boolean; quiet: boolean;
  /** order: bare boards. */
  bare: boolean;
  /** panel: what is said over the house's figures. */
  panel: Partial<PanelSetup>;
  /** run: the document to run on, and whether its changes are saved. */
  on?: string; saveChanges: boolean;
  /** parts, trace, compare: the board asked; trace: how far on. */
  board: boolean; through: number;
  /** make. */
  sheetOnly: boolean; replace: boolean;
  /** schematic. */
  pages?: string; list: boolean; names?: 'project' | 'sheet'; footprints?: string;
  /** mcp: the folder files may be written to. */
  write?: string;
}

/** The commands that work on a design. */
const COMMANDS = ['outputs', 'outjob', 'erc', 'drc', 'order', 'convert', 'panel', 'run', 'info', 'parts', 'trace', 'compare', 'make', 'schematic', 'skill'];

/** The words after the command, and the options among them. */
export function parseArgs(args: string[]): { words: string[]; opts: Options; help: boolean; version: boolean } {
  const opts: Options = { zip: false, bomFormat: 'xlsx', portrait: false, warningsAsErrors: false, json: false, quiet: false, bare: false, panel: {}, saveChanges: false, board: false, through: 1, sheetOnly: false, list: false, replace: false };
  const number = (flag: string, text: string, least: number): number => { const v = Number(text); if (!Number.isFinite(v) || v < least) throw new UsageError(`${flag}: ${text} is not a number of ${least} or more`); return v; };
  const words: string[] = [];
  let help = false, version = false;
  const value = (i: number, flag: string): string => { const v = args[i + 1]; if (v === undefined || v.startsWith('-')) throw new UsageError(`${flag} needs a value`); return v; };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const [flag, inline] = a.startsWith('--') && a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, undefined];
    const take = () => inline ?? value(i++, flag);
    switch (flag) {
      case '-o': case '--out': opts.out = take(); break;
      case '--zip': opts.zip = true; break;
      case '--variant': opts.variant = take(); break;
      case '--bom-format': { const f = take().toLowerCase(); if (!BOM_FORMATS.includes(f as Options['bomFormat'])) throw new UsageError(`--bom-format: ${f} is not one of ${BOM_FORMATS.join(', ')}`); opts.bomFormat = f as Options['bomFormat']; break; }
      case '--container': opts.container = take(); break;
      case '--report': opts.report = take(); break;
      case '--paper': { const want = take(), name = Object.keys(PAPERS).find((k) => k.toLowerCase() === want.toLowerCase()); if (!name) throw new UsageError(`--paper: ${want} is not one of ${Object.keys(PAPERS).join(', ')}`); opts.paper = name; break; }
      case '--portrait': opts.portrait = true; break;
      case '--colours': case '--colors': { const c = take().toLowerCase(); if (!COLOURS.includes(c as (typeof COLOURS)[number])) throw new UsageError(`--colours: ${c} is not one of ${COLOURS.join(', ')}`); opts.colours = c as (typeof COLOURS)[number]; break; }
      case '--warnings-as-errors': opts.warningsAsErrors = true; break;
      case '--columns': opts.panel.columns = Math.floor(number(flag, take(), 1)); break;
      case '--rows': opts.panel.rows = Math.floor(number(flag, take(), 1)); break;
      case '--turn': { const t = take().toLowerCase(); if (!['none', 'rows', 'columns', 'boards'].includes(t)) throw new UsageError(`--turn: ${t} is not one of none, rows, columns, boards`); opts.panel.turn = t as PanelSetup['turn']; break; }
      case '--vcut': opts.panel.join = 'vcut'; break;
      case '--gap': { const g = mm(number(flag, take(), 0)); opts.panel.gapX = g; opts.panel.gapY = g; break; }
      case '--rails': opts.panel.railsY = mm(number(flag, take(), 0)); break;
      case '--side-rails': opts.panel.railsX = mm(number(flag, take(), 0)); break;
      case '--no-fiducials': opts.panel.fiducials = false; break;
      case '--no-tooling': opts.panel.tooling = false; break;
      case '--no-bites': opts.panel.bites = false; break;
      case '--on': opts.on = take(); break;
      case '--save': opts.saveChanges = true; break;
      case '--board': opts.board = true; break;
      case '--through': opts.through = Math.min(4, Math.floor(number(flag, take(), 0))); break;
      case '--sheet-only': opts.sheetOnly = true; break;
      case '--replace': opts.replace = true; break;
      case '--pages': opts.pages = take(); break;
      case '--list': opts.list = true; break;
      case '--footprints': opts.footprints = take().toLowerCase(); break;
      case '--names': { const n = take().toLowerCase(); if (n !== 'project' && n !== 'sheet') throw new UsageError(`--names: ${n} is not one of project, sheet`); opts.names = n; break; }
      case '--write': opts.write = take(); break;
      case '--bare': opts.bare = true; break;
      case '--json': opts.json = true; break;
      case '-q': case '--quiet': opts.quiet = true; break;
      case '-h': case '--help': help = true; break;
      case '-V': case '--version': version = true; break;
      default:
        if (a.startsWith('-') && a.length > 1) throw new UsageError(`${a}: no such option`);
        words.push(a);
    }
  }
  return { words, opts, help, version };
}

const enc = new TextEncoder();
const bytesOf = (f: OutputFile): Uint8Array => f.bytes ?? enc.encode(f.text);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Where a command's files go: the folder asked for, else the project's output folder beside the design. */
const outDir = (t: Target, o: Options): string => o.out ?? joinPath(t.dir, ...outputFolder(t.project, t.project.name));

/** Write a command's files: into the folder, or as one .zip beside it. */
function deliver(io: Io, t: Target, o: Options, files: OutputFile[], what: string): string {
  const dir = outDir(t, o);
  if (o.zip) {
    const path = /\.zip$/i.test(dir) ? dir : `${dir.replace(/[\\/]+$/, '')}${what ? ` - ${what}` : ''}.zip`;
    io.write(path, zip(files.map((f) => ({ name: f.name, bytes: bytesOf(f) }))));
    return path;
  }
  for (const f of files) io.write(joinPath(dir, f.name), bytesOf(f));
  return dir;
}

const variantOf = (t: Target, name: string | undefined): Variant | null => {
  if (!name) return null;
  const v = readVariants(t.project.prj).find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!v) throw new UsageError(`${t.project.name} has no variant called ${name}`);
  return v;
};

/** A BOM in a format other than the Output Job's .xlsx: the same lines, written as asked. */
function bomIn(t: Target, format: Options['bomFormat'], variant: Variant | null, notes: string[]): OutputFile[] {
  const res = compiled(t);
  if (!res) { notes.push('Bill of Materials: nothing to compile'); return []; }
  const base = stemOf(t.project.name), setup = defaultBomSetup();
  return [bomFile(`Bill of Materials for ${t.project.name}`, base, format, setup.columns, buildBom(bomItems(variantComponents(res.components, variant)), setup))];
}

/** The interactive BOM page, or a board house's files. */
function ownOutput(t: Target, own: 'ibom' | 'house', house: string, variant: Variant | null, notes: string[]): OutputFile[] {
  const b = boardOfTarget(t);
  if (!b) { notes.push(`${own === 'ibom' ? 'Interactive BOM' : `Files For ${house}`}: no PCB document to take the data from`); return []; }
  return own === 'ibom' ? [interactiveBomFile(t.project, b, variant)] : boardHouseFiles(t.project, b, house, notes, variant);
}

/** A print output as SVG files: each of its pages at its real size. */
async function drawn(t: Target, out: OutJobOutput, notes: string[]): Promise<OutputFile[]> {
  const pages = await outputPages(t.project, out, notes);
  if (!pages.length && !notes.some((x) => x.startsWith(`${out.name}:`))) notes.push(`${out.name}: no pages to write`);
  return svgFiles(pages, stemOf(t.project.name));
}

/** Print outputs as one PDF file: their pages on the paper asked for. */
async function printed(t: Target, outs: OutJobOutput[], name: string, notes: string[]): Promise<OutputFile[]> {
  const pages = [];
  for (const out of outs) pages.push(...(await outputPages(t.project, out, notes)));
  if (!pages.length) { if (!notes.some((x) => outs.some((o) => x.startsWith(`${o.name}:`)))) notes.push(`${outs.map((o) => o.name).join(', ')}: no pages to print`); return []; }
  return [{ name, text: '', bytes: await pagesPdf(pages, name.replace(/\.pdf$/i, '')) }];
}

async function cmdOutputs(io: Io, t: Target, kinds: string[], o: Options, say: (s: string) => void): Promise<number> {
  const wanted = kinds.length ? kinds.map((k) => k.toLowerCase()) : DEFAULT_KINDS;
  const unknown = wanted.filter((k) => !OUTPUT_KINDS[k]);
  if (unknown.length) throw new UsageError(`${unknown.join(', ')}: not ${unknown.length === 1 ? 'a kind' : 'kinds'} of output (${Object.keys(OUTPUT_KINDS).join(', ')})`);
  const variant = variantOf(t, o.variant);
  const notes: string[] = [], files: OutputFile[] = [], entries: StatusEntry[] = [];
  let failed = 0;
  for (const k of wanted) {
    const def = OUTPUT_KINDS[k]!, out = newOutput(def.type, def.name, def.category, '', !!def.print);
    const made = def.svg ? await drawn(t, out, notes) : def.print ? await printed(t, [out], `${stemOf(t.project.name)} - ${def.name}.pdf`, notes)
      : def.own ? ownOutput(t, def.own, def.type, variant, notes)
      : k === 'bom' && o.bomFormat !== 'xlsx' ? bomIn(t, o.bomFormat, variant, notes) : await outputFiles(t.project, out, notes, variant);
    if (!made.length) failed++;
    else say(`${def.name}: ${made.map((f) => f.name).join(', ')}`);
    entries.push(statusEntry(t.project, out, made.map((f) => f.name)));
    // (the houses' sets each hold the board's one Gerber zip: written once)
    for (const f of made) if (!files.some((x) => x.name === f.name)) files.push(f);
  }
  for (const n of notes) io.err(n);
  if (files.length) {
    const where = deliver(io, t, o, [...files, { name: 'Status Report.Txt', text: statusReport(entries, 0) }], 'Outputs');
    say(`${plural(files.length, 'file')} written to ${where}`);
  }
  return failed ? 1 : 0;
}

async function cmdOutJob(io: Io, t: Target, jobName: string | undefined, o: Options, say: (s: string) => void): Promise<number> {
  const p = t.project;
  const jobs = p.prj.documents.map(docBaseName).filter((n) => /\.outjob$/i.test(n));
  // (a job of the folder that the project does not list is taken by its name too)
  const name = jobName ? [...jobs, ...[...p.files.values()].map((f) => f.name)].find((n) => n.toLowerCase() === baseOf(jobName).toLowerCase() || stemOf(n).toLowerCase() === jobName.toLowerCase()) : jobs[0];
  const f = name ? p.files.get(name.toLowerCase()) : undefined;
  if (!f) throw new UsageError(jobName ? `${p.name} has no Output Job called ${jobName}` : `${p.name} has no Output Job`);
  const job = load(f.bytes, f.name) as OutJobDocument;
  if (job.kind !== 'OutJob') throw new UsageError(`${f.name}: not an Output Job`);
  const media = outJobMedia(job).filter((m) => !o.container || m.name.toLowerCase() === o.container.toLowerCase());
  if (o.container && !media.length) throw new UsageError(`${f.name} has no container called ${o.container}`);
  const variants = readVariants(p.prj);
  const variantFor = (out: OutJobOutput): Variant | null => { const n = outputVariantName(job, out); return n ? variants.find((v) => v.name === n) ?? null : null; };
  const notes: string[] = [], files: OutputFile[] = [], entries: StatusEntry[] = [];
  let failed = 0, ran = 0;
  for (const m of media) {
    const outs = containerOutputs(job, m.m);
    if (m.type === 'Publish') {
      // A PDF container: its outputs' pages as one PDF
      if (!outs.length) continue;
      ran++;
      const name = containerPdfName(p, f.name, job, m);
      const made = await printed(t, outs, name, notes);
      if (!made.length) failed++;
      else say(`${m.name}: ${name}`);
      entries.push({ name: m.name, type: 'PDF', files: made.map((x) => x.name), from: `Project [${p.name}]` });
      files.push(...made);
      continue;
    }
    if (m.type !== 'GeneratedFiles') {
      // A print job goes to a printer, from the program
      if (outs.length) notes.push(`${m.name}: a print job (${plural(outs.length, 'output')}); it is printed from the program`);
      continue;
    }
    for (const out of outs) {
      ran++;
      const made = await outputFiles(p, out, notes, variantFor(out));
      if (!made.length) failed++;
      else say(`${m.name}, ${out.name}: ${made.map((x) => x.name).join(', ')}`);
      entries.push(statusEntry(p, out, made.map((x) => x.name), job));
      files.push(...made);
    }
  }
  for (const n of notes) io.err(n);
  if (!ran) { io.err(`${f.name}: no output is enabled in ${o.container ? `the container ${o.container}` : 'a Folder Structure or PDF container'}`); return 1; }
  if (files.length) {
    const where = deliver(io, t, o, [...files, { name: 'Status Report.Txt', text: statusReport(entries, 0) }], stemOf(f.name));
    say(`${plural(files.length, 'file')} written to ${where}`);
  }
  return failed ? 1 : 0;
}

function cmdErc(io: Io, t: Target, o: Options, say: (s: string) => void): number {
  const res = compiled(t);
  if (!res) throw new UsageError(`${t.project.name}: no schematic to compile`);
  const errors = res.messages.filter((m) => m.level === 'error'), warnings = res.messages.filter((m) => m.level === 'warn');
  const failed = errors.length > 0 || (o.warningsAsErrors && warnings.length > 0);
  if (o.json) {
    io.out(JSON.stringify({ project: t.project.name, components: res.components.length, nets: res.nets.length, errors: errors.length, warnings: warnings.length, passed: !failed,
      messages: res.messages.filter((m) => m.level !== 'info').map((m) => ({ level: m.level === 'warn' ? 'warning' : m.level, sheet: m.sheet, kind: m.kind ?? '', message: m.message })) }, null, 1));
    return failed ? 1 : 0;
  }
  for (const m of [...errors, ...warnings]) io.err(`${m.level === 'error' ? (m.fatal ? 'Fatal error' : 'Error') : 'Warning'}: ${m.sheet}: ${m.message}`);
  say(`${t.project.name}: ${plural(res.components.length, 'component')}, ${plural(res.nets.length, 'net')}; ${plural(errors.length, 'error')}, ${plural(warnings.length, 'warning')}`);
  return failed ? 1 : 0;
}

function cmdDrc(io: Io, t: Target, o: Options, say: (s: string) => void): number {
  const b = boardOfTarget(t);
  if (!b) throw new UsageError(`${t.project.name}: no PCB document to check`);
  const t0 = Date.now(), r = runDrc(b), ms = Date.now() - t0;
  const byRule = new Map<string, number>();
  for (const v of r.violations) byRule.set(v.rule, (byRule.get(v.rule) ?? 0) + 1);
  if (o.report) io.write(o.report, reportHtml(b.name, drcRules(b), new Set(drcRules(b).map((x) => x.bag.get('RULEKIND') ?? '')), r, ms, new Date(), drcSettings(b).subNet));
  if (o.json) {
    io.out(JSON.stringify({ board: b.name, violations: r.violations.length, waived: r.waived?.length ?? 0, passed: !r.violations.length, rules: Object.fromEntries(byRule), notes: r.notes,
      list: r.violations.map((v) => ({ kind: v.kind, rule: v.rule, message: v.message, x_mm: +(v.at.x / UNITS_PER_MM).toFixed(4), y_mm: +(v.at.y / UNITS_PER_MM).toFixed(4) })) }, null, 1));
    return r.violations.length ? 1 : 0;
  }
  for (const v of r.violations) io.err(`Violation: ${v.rule}: ${v.message}`);
  for (const n of r.notes) io.err(`Note: ${n}`);
  say(`${b.name}: ${plural(r.violations.length, 'violation')}${byRule.size ? ` (${[...byRule].map(([k, n]) => `${k}: ${n}`).join('; ')})` : ''}${r.waived?.length ? `, ${r.waived.length} waived` : ''}; ${r.stats.rules} rules checked`);
  if (o.report) say(`Report written to ${o.report}`);
  return r.violations.length ? 1 : 0;
}

/** order: every check that decides whether it can be ordered, and the house's files. */
async function cmdOrder(io: Io, t: Target, house: string | undefined, o: Options, say: (s: string) => void): Promise<number> {
  const b = boardOfTarget(t);
  if (!b) throw new UsageError(`${t.project.name}: no PCB document to order`);
  const id = (house ?? 'jlcpcb').toLowerCase();
  if (!FAB_HOUSES.some((h) => h.id === id)) throw new UsageError(`${house}: not a board house (${FAB_HOUSES.map((h) => h.id).join(', ')})`);
  const v = variantOf(t, o.variant), made = runOrder(t.project, b, { ...defaultOrder(), house: id, assembly: !o.bare, variant: v?.name ?? '' }, footprintFinder(t.project));
  // (no connections from here: whether the parts are in stock is for the program to ask)
  const r = { ...made, rows: made.rows.filter((x) => x.id !== 'stock') }, end = orderVerdict(r.rows, new Set()), failed = end.stops > 0 || (o.warningsAsErrors && end.looks > 0);
  const where = deliver(io, t, o, [...r.files, await orderReport(r, new Set())], 'Order');
  if (o.json) {
    io.out(JSON.stringify({ board: b.name, house: id, ready: end.go, passed: !failed, checks: r.rows.map((x) => ({ check: x.id, state: x.state, says: x.says, findings: x.findings.map((f) => f.message) })), notes: r.notes, files: r.files.map((f) => f.name) }, null, 1));
    return failed ? 1 : 0;
  }
  for (const x of r.rows) {
    say(`${STATE_WORDS[x.state].padEnd(12)} ${x.title}: ${x.says}`);
    if (x.state !== 'pass') for (const f of x.findings) io.err(`${x.title}: ${f.message}`);
  }
  for (const n of r.notes) io.err(n);
  say(`${b.name}: ${end.says}. ${plural(r.files.length, 'file')} and the report written to ${where}`);
  return failed ? 1 : 0;
}

/** panel: the board's panel as a board of its own, beside it. */
function cmdPanel(io: Io, t: Target, house: string | undefined, o: Options, say: (s: string) => void): number {
  const b = boardOfTarget(t);
  if (!b) throw new UsageError(`${t.project.name}: no PCB document to make a panel of`);
  const id = (house ?? 'generic').toLowerCase();
  if (!PANEL_HOUSES.some((h) => h.id === id)) throw new UsageError(`${house}: not a board house (${PANEL_HOUSES.map((h) => h.id).join(', ')})`);
  const name = panelName(b.name);
  // (made in a copy read anew, as the program makes it: the board is left as it is)
  const copy = readPcbDoc(writePcbDoc(b), name);
  const made = buildPanel(copy, panelSetup(id, o.panel));
  for (const n of made.notes.slice(1)) io.err(n);
  if (!made.plan.outline.length) return 1;
  const dir = o.out ?? t.dir;
  io.write(joinPath(dir, name), writePcbDoc(copy));
  say(`${name}: ${made.notes[0]}`);
  say(`1 file written to ${dir}`);
  return 0;
}

/**
 * run: a script on the board, or on each schematic sheet when it is a sheet's script. What it printed is said, its
 * files are written with the outputs, its changes are made on the document and saved when --save says so.
 */
async function cmdRun(io: Io, t: Target, path: string | undefined, o: Options, say: (s: string) => void): Promise<number> {
  if (!path) throw new UsageError('run: name the script (a .js file) after the design');
  if (!io.exists(path) || io.isDir(path)) throw new UsageError(`${path}: no such script`);
  const code = new TextDecoder().decode(io.read(path)).replace(/^\uFEFF/, '');
  const p = t.project, speaks = scriptSpeaksOf(code);
  const docs = p.prj.documents.map(docBaseName).filter((n) => p.files.has(n.toLowerCase()) && /\.(pcbdoc|schdoc)$/i.test(n));
  const boards = docs.filter((n) => /\.pcbdoc$/i.test(n)), sheets = docs.filter((n) => /\.schdoc$/i.test(n));
  let on: string[];
  if (o.on) {
    on = docs.filter((n) => n.toLowerCase() === o.on!.toLowerCase());
    if (!on.length) throw new UsageError(`--on: ${o.on} is not a board or a sheet of ${p.name} (${docs.join(', ') || 'it has none'})`);
  } else on = speaks.sheet && !speaks.board ? sheets : boards.slice(0, 1);
  if (!on.length) throw new UsageError(`${p.name}: ${speaks.sheet && !speaks.board ? 'no schematic sheet' : 'no PCB document'} to run the script on`);
  const canSave = t.from === 'project' || t.from === 'document';
  if (o.saveChanges && !canSave) throw new UsageError('--save writes to a .PcbDoc or .SchDoc: convert the design first (convert <design> prjpcb)');
  let compiled: ReturnType<typeof compileProject> | null = null;
  const files: OutputFile[] = [];
  let failed = 0, unsaved = 0;
  for (const name of on) {
    const f = p.files.get(name.toLowerCase())!, d = load(f.bytes, f.name);
    if (d.kind !== 'PcbDoc' && d.kind !== 'SchDoc') { io.err(`${name}: not a board or a sheet`); failed++; continue; }
    if (d.kind === 'SchDoc' && !compiled) { try { compiled = compileProject(projectSheets(p), compileOptions(p)); } catch { compiled = null; } }
    const r = await runScriptCode(code, d.kind === 'PcbDoc' ? snapshot(d, 'board', new Set()) : sheetSnapshot(d, new Set(), compiled));
    for (const line of r.log) say(line);
    if (r.type === 'error') { io.err(`${name}: ${r.line ? `line ${r.line}: ` : ''}${r.message}. Nothing was changed.`); failed++; continue; }
    let done;
    try { done = d.kind === 'PcbDoc' ? applyScript(d, r.ops, { add: (c) => c.apply() }) : applySheetScript(d, r.ops, { add: (c) => c.apply() }); }
    catch (e) { io.err(`${name}: ${(e as Error).message}. Nothing was changed.`); failed++; continue; }
    for (const file of r.files) { const at = files.findIndex((x) => x.name === file.name); if (at >= 0) files.splice(at, 1); files.push({ name: file.name, text: file.text }); }
    if (!done.changed) say(`${name}: nothing changed`);
    else if (o.saveChanges) { io.write(joinPath(t.dir, f.path ?? f.name), save(d)); say(`${name}: ${done.summary}; saved`); }
    else { unsaved++; say(`${name}: ${done.summary}; not saved`); }
  }
  if (unsaved) say(`${plural(unsaved, 'document')} changed and not saved: --save writes ${unsaved === 1 ? 'it' : 'them'}`);
  if (files.length) say(`${plural(files.length, 'file')} written to ${deliver(io, t, o, files, 'Script')}`);
  return failed ? 1 : 0;
}

async function cmdConvert(io: Io, t: Target, format: string | undefined, o: Options, say: (s: string) => void): Promise<number> {
  const id = (format ?? '').toLowerCase();
  const p = t.project, dir = o.out ?? joinPath(t.dir, `${stemOf(p.name)} (${id})`);
  if (id === 'prjpcb') {
    // The project as Konium Designer holds it: its project file and its documents
    const names = p.prj.documents.map(docBaseName).filter((n) => p.files.has(n.toLowerCase()));
    io.write(joinPath(dir, p.name), save(p.prj));
    for (const n of names) io.write(joinPath(dir, n), p.files.get(n.toLowerCase())!.bytes);
    say(`${plural(names.length + 1, 'file')} written to ${dir}`);
    return 0;
  }
  const ex = EXPORTERS.find((e) => e.id === id);
  if (!ex) throw new UsageError(`${format ?? 'convert'}: name the format to write (${EXPORTERS.map((e) => e.id).join(', ')}, prjpcb)`);
  const ep = await projectForExport(p);
  if (!ep || (!ep.sheets.length && !ep.board && !ep.schLibs.length && !ep.pcbLibs.length)) throw new UsageError(`${p.name}: nothing in it to write`);
  const r = await packed(ex.run(ep));
  for (const m of r.messages) if (m.level !== 'info') io.err(`${m.level === 'error' ? 'Error' : 'Warning'}: ${m.source}: ${m.message}`);
  for (const f of r.files) io.write(joinPath(dir, f.path), f.bytes);
  if (r.files.length) say(`${ex.label}: ${plural(r.files.length, 'file')} written to ${dir}`);
  return r.files.length ? 0 : 1;
}

function cmdInfo(io: Io, t: Target, o: Options): number {
  const p = t.project, b = boardOfTarget(t), res = compiled(t);
  const count = (k: string) => (b ? b.prims.filter((x) => x.kind === k).length : 0);
  const xs = b ? b.board.outline.map((v) => v.x) : [], ys = b ? b.board.outline.map((v) => v.y) : [];
  const mm = (a: number[]) => (a.length ? +((Math.max(...a) - Math.min(...a)) / UNITS_PER_MM).toFixed(2) : 0);
  const info = {
    project: p.name, read_as: t.from,
    documents: p.prj.documents.map(docBaseName).map((n) => ({ name: n, found: p.files.has(n.toLowerCase()) })),
    variants: readVariants(p.prj).map((v) => v.name),
    schematic: res ? { sheets: projectSheets(p).length, components: res.components.length, nets: res.nets.length, errors: res.messages.filter((m) => m.level === 'error').length, warnings: res.messages.filter((m) => m.level === 'warn').length } : null,
    board: b ? { name: b.name, width_mm: mm(xs), height_mm: mm(ys), copper_layers: b.board.copperStack.filter(isCopper).length, components: b.components.length, nets: b.nets.length,
      pads: count('pad'), vias: count('via'), tracks: count('track'), arcs: count('arc'), polygons: b.polygons.length, rules: b.rules.length } : null,
  };
  if (o.json) { io.out(JSON.stringify(info, null, 1)); return 0; }
  io.out(`${info.project} (${info.read_as})`);
  for (const d of info.documents) io.out(`  ${d.name}${d.found ? '' : '  (not found)'}`);
  if (info.variants.length) io.out(`Variants: ${info.variants.join(', ')}`);
  if (info.schematic) io.out(`Schematic: ${plural(info.schematic.sheets, 'sheet')}, ${plural(info.schematic.components, 'component')}, ${plural(info.schematic.nets, 'net')}; ${plural(info.schematic.errors, 'error')}, ${plural(info.schematic.warnings, 'warning')}`);
  if (info.board) io.out(`Board: ${info.board.name}, ${info.board.width_mm} x ${info.board.height_mm} mm, ${plural(info.board.copper_layers, 'copper layer')}, ${plural(info.board.components, 'component')}, ${plural(info.board.nets, 'net')}, ${plural(info.board.pads, 'pad')}, ${plural(info.board.vias, 'via')}, ${plural(info.board.tracks, 'track')}, ${plural(info.board.polygons, 'polygon')}, ${plural(info.board.rules, 'rule')}`);
  return 0;
}

/** parts: the parts, or those like the words given. */
function cmdParts(io: Io, t: Target, words: string[], o: Options): number {
  const l = lookAt(t, o.board), hit = partsLike(l, words);
  if (o.json) { io.out(JSON.stringify({ project: t.project.name, from: l.from, all: l.parts.size, parts: hit.map(({ uid: _u, pins, ...p }) => ({ ...p, pins: pins.length })) }, null, 1)); return 0; }
  for (const p of hit) io.out(`${p.ref}: ${[p.value, p.part && p.part !== p.value ? p.part : '', p.footprint].filter(Boolean).join(', ') || '(nothing said of it)'}${p.sheet ? ` [${p.sheet}]` : ''}`);
  if (!o.quiet) io.out(words.length ? `${hit.length} of ${plural(l.parts.size, 'part')}` : plural(l.parts.size, 'part'));
  return 0;
}

/** trace: what each thing named is joined to. Status 1 when one of them is not there. */
function cmdTrace(io: Io, t: Target, words: string[], o: Options): number {
  if (!words.length) throw new UsageError('trace: name a net, a part (U1) or a pin of one (U1.5, U1.PA3) after the design');
  const l = lookAt(t, o.board), r = words.flatMap((w) => trace(l, w, o.through)), missing = r.some((x) => x.is === 'nothing');
  if (o.json) io.out(JSON.stringify({ project: t.project.name, from: l.from, traced: r }, null, 1)); else for (const x of r) for (const line of traceText(x)) io.out(line);
  return missing ? 1 : 0;
}

/** compare: what differs between two versions of a design. Status 1 when something does. */
async function cmdCompare(io: Io, a: Target, path: string | undefined, o: Options): Promise<number> {
  if (!path) throw new UsageError('compare: name both versions, the older one first');
  const b = await openTarget(io, path), bare = o.board || !compiled(a) || !compiled(b), c = compareLooks(lookAt(a, bare), lookAt(b, bare)), pa = boardOfTarget(a), pb = boardOfTarget(b), boards = pa && pb ? comparedBoards(pa, pb) : null, same = nothingChanged(c) && !(boards && boards.added + boards.removed + boards.changed);
  if (o.json) { const slim = (l: typeof c.added) => l.map(({ uid: _u, pins, ...p }) => ({ ...p, pins: pins.length })); io.out(JSON.stringify({ older: a.project.name, newer: b.project.name, same, ...c, added: slim(c.added), removed: slim(c.removed), board: boards }, null, 1)); return same ? 0 : 1; }
  for (const line of comparedText(c)) io.out(line);
  if (boards) { io.out(boards.added + boards.removed + boards.changed ? `On the board: ${boards.added} added, ${boards.removed} removed, ${boards.changed} changed` : 'The boards are the same.'); for (const x of boards.list.slice(0, o.board ? 1000 : 40)) io.out(`  ${x}`); if (!o.board && boards.list.length > 40) io.out(`  and ${boards.list.length - 40} more (--board lists them)`); }
  return same ? 0 : 1;
}

/** make: a design from a request that names its blocks. */
async function cmdMake(io: Io, path: string, o: Options, say: (s: string) => void): Promise<number> {
  if (!io.exists(path) || io.isDir(path)) throw new UsageError(`${path}: no such request (a .json file; "blocks how" tells what it looks like)`);
  let request: unknown; try { request = JSON.parse(new TextDecoder().decode(io.read(path)).replace(/^\uFEFF/, '')); } catch (e) { throw new UsageError(`${path}: not JSON (${(e as Error).message})`); }
  let at = '';
  const m = await makeDesign(io, request, o.out ?? joinPath(dirOf(path), stemOf(String((request as { name?: unknown } | null)?.name ?? '').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || path)), { sheetOnly: o.sheetOnly, replace: o.replace }, (s) => { const stage = s.replace(/:.*$/, ''); if (!o.quiet && stage !== at) io.err(`${stage}...`); at = stage; });
  if (o.json) io.out(JSON.stringify(m, null, 1)); else for (const l of madeText(m)) (m.faults.length ? io.err : say)(l);
  return m.faults.length || (m.board && !m.ready) ? 1 : 0;
}

/** schematic: a published schematic redrawn. */
async function cmdSchematic(io: Io, path: string, o: Options, say: (s: string) => void): Promise<number> {
  const r = await readPdf(io, path, o.out, { pages: o.pages, list: o.list, replace: o.replace, names: o.names, footprints: o.footprints }, (s) => { if (!o.quiet) io.err(`${s}...`); });
  if (o.json) io.out(JSON.stringify(r, null, 1)); else for (const l of readText(r)) say(l);
  return 0;
}

/** skill: the folder an agent's skill is, with this very file in it. */
function cmdSkill(io: Io, dir: string, o: Options, self: () => Uint8Array | null, say: (s: string) => void): number {
  const at = joinPath(dir, SKILL_NAME), me = self();
  if (io.exists(at) && !o.replace) throw new UsageError(`${at} is there already: --replace writes over it`);
  if (!me) throw new UsageError('skill: the built file (konium-cli.mjs) writes it');
  io.write(joinPath(at, 'SKILL.md'), skillText(CLI_VERSION)); io.write(joinPath(at, 'konium-cli.mjs'), me);
  say(`2 files written to ${at}`); return 0;
}

/**
 * Run the tool on its arguments (those after the script's name). Gives the exit status. `notices`
 * is the text `licences` prints (the built file carries it; main.ts reads it there).
 */
export async function cli(args: string[], io: Io, notices: () => string = () => '', self: () => Uint8Array | null = () => null): Promise<number> {
  // What the program would show as a toast or put into Messages is said on standard error
  const seen = new Set<unknown>();
  const stop = [
    effect(() => { const t = toast.value; if (t && !seen.has(t)) { seen.add(t); if (t.kind === 'error') io.err(t.text); } }),
    effect(() => { for (const m of appMessages.value) if (!seen.has(m)) { seen.add(m); if (m.level !== 'info') io.err(`${m.level === 'error' ? 'Error' : 'Warning'}: ${m.doc ? `${m.doc}: ` : ''}${m.message}`); } }),
  ];
  try {
    const { words, opts, help, version } = parseArgs(args);
    const say = (s: string) => { if (!opts.quiet && !opts.json) io.out(s); };
    const [command, design, ...rest] = words;
    if (version) { io.out(`Konium Designer ${CLI_VERSION}`); return 0; }
    if (help || !command || command === 'help') { io.out(HELP); return command || help ? 0 : 2; }
    if (command === 'licences' || command === 'licenses') { io.out(notices() || 'The notices are in the built file (konium-cli.mjs), at its end.'); return 0; }
    if (command === 'blocks') { for (const l of blocksText(words.slice(1))) io.out(l); return 0; }
    if (command === 'mcp') throw new UsageError('mcp: the built file (konium-cli.mjs) serves it');
    if (!COMMANDS.includes(command)) throw new UsageError(`${command}: no such command (${COMMANDS.join(', ')}, blocks, mcp, licences; --help says more)`);
    if (command === 'skill') { if (!design) throw new UsageError('skill: name the folder your agent keeps its skills in'); return cmdSkill(io, design, opts, self, say); }
    if (command === 'make') { if (!design) throw new UsageError('make: name the request (a .json file; "blocks how" tells what it looks like)'); return await cmdMake(io, design, opts, say); }
    if (command === 'schematic') { if (!design) throw new UsageError('schematic: name the PDF or the picture'); return await cmdSchematic(io, design, opts, say); }
    if (!design) throw new UsageError(`${command}: name the project, document or folder`);
    // The paper and colours PDFs are written on (the program's Page Setup)
    Object.assign(pageSetup, { paper: opts.paper ?? 'A4', orientation: opts.portrait ? 'portrait' : 'landscape', fit: true, scale: 1, colours: opts.colours ?? 'colour', margin: 10 });
    const t = await openTarget(io, design);
    for (const m of t.messages) if (m.level === 'error') io.err(`Error: ${m.source}: ${m.message}`);
    if (t.from !== 'project' && t.from !== 'document') say(`${baseOf(design)}: imported (${t.from})${t.messages.some((m) => m.level === 'warn') ? `, ${plural(t.messages.filter((m) => m.level === 'warn').length, 'warning')}` : ''}`);
    switch (command) {
      case 'outputs': return await cmdOutputs(io, t, rest, opts, say);
      case 'outjob': return await cmdOutJob(io, t, rest[0], opts, say);
      case 'erc': return cmdErc(io, t, opts, say);
      case 'drc': return cmdDrc(io, t, opts, say);
      case 'order': return await cmdOrder(io, t, rest[0], opts, say);
      case 'convert': return await cmdConvert(io, t, rest[0], opts, say);
      case 'panel': return cmdPanel(io, t, rest[0], opts, say);
      case 'run': return await cmdRun(io, t, rest[0], opts, say);
      case 'parts': return cmdParts(io, t, rest, opts);
      case 'trace': return cmdTrace(io, t, rest, opts);
      case 'compare': return await cmdCompare(io, t, rest[0], opts);
      default: return cmdInfo(io, t, opts);
    }
  } catch (e) {
    if (e instanceof UsageError) { io.err(e.message); return 2; }
    io.err(`${(e as Error).message || e}`);
    return 2;
  } finally {
    for (const s of stop) s();
  }
}
