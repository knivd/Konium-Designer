/**
 * The Import Wizard's file types (AD's Select Type of Files to Import): which files each takes,
 * what it lists of them to choose from, and the import itself — AD projects, documents and
 * libraries, and a report. File › Open and drops route files they recognise here too.
 */
import { addDocument, docBaseName, iniSet, newPrjPcb, readPrjPcb, renameDocument, writePrjPcb } from './altium/prjpcb';
import { SISTER_BOARD, madeNote, presentBoards, presentDocuments } from './altium/sisters';
import { WAY_BACK } from './kicad/back';
import { importKicad, kicadContents, KICAD_FILE } from './kicad/project';
import { convertIpc2581, ipcFootprintLibrary } from './ipc2581read';
import { convertPadsLayout, isPadsLayout } from './pads/layout';
import { convertPadsLogic, isPadsLogic } from './pads/logic';
import { padsText } from './pads/ascii';
import { importEasyeda, listEasyeda, takesEasyeda } from './easyeda/import';
import { importCadence, listCadence, takesBrd, takesOrcad } from './cadenceImport';
import { importEagle, listEagle, takesEagle } from './eagle/import';
import { importDipTrace, listDipTrace, takesDipTrace } from './diptrace/import';
import { importProteus, listProteus, takesProteus } from './proteus/import';
import { alongGeda, importGeda, listGeda, takesGeda } from './geda/import';
import { importCadstar, listCadstar, takesCadstar } from './cadstar/import';
import { importFabmaster, listFabmaster, takesFabmaster } from './fabmaster/import';
import { importPcad, listPcad, takesPcad } from './pcad/import';
import { alongLtspice, importLtspice, listLtspice, takesLtspice } from './ltspice/import';
import { isProtelAscii } from './protel/pcbAscii';
import { convertProtelAscii } from './protel/convert';
import { importEdif, listEdif, takesEdif } from './edif/import';
import { vsdxToDiagram } from './vsdx';
import { isDrawio } from './drawio';
import { featureOn } from '../core/release';
import { breathe } from '../core/breathe';

export interface ImportFile { path: string; bytes: Uint8Array }
export interface ImportedDoc { name: string; bytes: Uint8Array }
export interface ImportedProject { name: string; prj: ImportedDoc; documents: ImportedDoc[]; /** Exported from here and come back: whether anything was changed on the way. */ back?: 'changed' | 'as it was' }
export interface ImportMessage { level: 'info' | 'warn' | 'error'; source: string; message: string; /** Information somebody asked for by importing (what was changed in KiCad): listed with the warnings. */ shown?: boolean }
export interface ImportResult { projects: ImportedProject[]; libraries: ImportedDoc[]; messages: ImportMessage[] }
export interface ImportOptions { only?: Set<string>; progress?: (step: string) => void; /** OrCAD: the part field a part's footprint comes from (Preferences › Schematic › Orcad), before PCB Footprint. */ orcadFootprintField?: string }
/** One thing to import, as the wizard lists it. */
export interface ImportItem { path: string; kind: string; /** What it lacks (the wizard is shown for it, and says it in red). */ note?: string; /** What is good to know of it. */ says?: string }

export interface Importer {
  id: string;
  /** As the wizard's type list names it. */
  label: string;
  note: string;
  /** Extensions for the file selector. */
  exts: `.${string}`[];
  /** Whether a file is this type's (by name, then by its first bytes). */
  takes(name: string, head: string): boolean;
  /** What the files hold to import. */
  list(files: { path: string; bytes?: Uint8Array }[]): ImportItem[];
  run(files: ImportFile[], opts?: ImportOptions): Promise<ImportResult>;
  /** Files that go with this type's own when they come together, and are something else on their own (a model file). */
  along?: { exts: `.${string}`[]; takes(name: string): boolean };
  /** Offered only while this holds (a feature of a later release). */
  on?: () => boolean;
}

const td = new TextDecoder();
export const headOf = (b: Uint8Array): string => td.decode(b.subarray(0, 4096));
const stemOf = (p: string) => (p.split('/').pop() ?? p).replace(/\.[^.]+$/, '');
const yieldNow = breathe;

/** A board import's project: the PcbDoc and its PcbLib. */
export function boardProject(name: string, pcb: ImportedDoc, lib?: ImportedDoc): ImportedProject {
  const prj = newPrjPcb(`${name}.PrjPcb`);
  const documents = [pcb, ...(lib ? [lib] : [])];
  for (const d of documents) addDocument(prj, d.name);
  return { name, prj: { name: `${name}.PrjPcb`, bytes: writePrjPcb(prj) }, documents };
}

const kicad: Importer = {
  id: 'kicad', label: 'KiCad Design Files and Libraries',
  note: 'KiCad 6 and later: projects (.kicad_pro with their schematics and board), symbol libraries (.kicad_sym), footprint libraries (.pretty folders). Add Folder takes a project\'s folder with its sheets.',
  exts: ['.kicad_pro', '.kicad_sch', '.kicad_pcb', '.kicad_sym', '.kicad_mod', '.kicad_dru', '.kicad_prl'],
  takes: (name) => KICAD_FILE.test(name),
  list(files) {
    const c = kicadContents(files);
    const have = new Set(files.map((f) => f.path.replace(/\\/g, '/').toLowerCase()));
    const lone = (p: string) => !['.kicad_sch', '.kicad_pcb'].some((e) => have.has(p.replace(/\.kicad_pro$/i, e).toLowerCase()));
    return [
      ...c.projects.map((p) => ({ path: p, kind: 'Project', ...(lone(p) ? { note: 'its schematic and board are missing: Add Folder' } : have.has(p.replace(/\.kicad_pro$/i, '.konium').toLowerCase()) ? { says: 'exported from here: what was changed in KiCad comes back into the project' } : {}) })), ...c.schematics.map((p) => ({ path: p, kind: 'Schematic' })),
      ...c.boards.filter((b) => !c.schematics.includes(b.replace(/\.kicad_pcb$/i, '.kicad_sch'))).map((p) => ({ path: p, kind: 'PCB' })),
      ...c.symbolLibs.map((p) => ({ path: p, kind: 'Symbol library' })), ...c.footprintLibs.map((p) => ({ path: p, kind: 'Footprint library' })),
    ];
  },
  run: (files, opts) => importKicad(files, opts),
  along: { exts: ['.konium'], takes: (name) => WAY_BACK.test(name) },
};

const ipc: Importer = {
  id: 'ipc2581', label: 'IPC-2581 Files',
  note: 'IPC-2581 (revisions A to C) from Allegro, OrCAD PCB, PADS, Xpedition, Zuken, KiCad and others: the board — layers and stack-up, components, nets, pads, vias, tracks, copper — and its footprints. No design rules or pour settings travel in IPC-2581.',
  exts: ['.xml', '.cvg'],
  takes: (name, head) => /\.cvg$/i.test(name) || (/\.xml$/i.test(name) && /<IPC-2581\b/.test(head)),
  list: (files) => files.filter((f) => /\.cvg$/i.test(f.path) || (f.bytes ? /<IPC-2581\b/.test(headOf(f.bytes)) : /\.xml$/i.test(f.path))).map((f) => ({ path: f.path, kind: 'Board' })),
  async run(files, opts = {}) {
    const out: ImportResult = { projects: [], libraries: [], messages: [] };
    for (const f of files) {
      if (opts.only && !opts.only.has(f.path)) continue;
      if (!/<IPC-2581\b/.test(headOf(f.bytes))) continue;
      opts.progress?.(`${stemOf(f.path)}: board`);
      await yieldNow();
      try {
        const r = convertIpc2581(td.decode(f.bytes), f.path.split('/').pop() ?? f.path);
        out.projects.push(boardProject(r.name, { name: `${r.name}.PcbDoc`, bytes: r.bytes }, r.footprints.length ? { name: `${r.name}.PcbLib`, bytes: ipcFootprintLibrary(r.footprints, `${r.name}.PcbLib`) } : undefined));
        out.messages.push({ level: 'info', source: r.name, message: `Board: ${r.stats.layers} copper layers, ${r.stats.components} components, ${r.stats.pads} pads, ${r.stats.vias} vias, ${r.stats.tracks} tracks and arcs, ${r.stats.nets} nets; ${r.footprints.length} footprints` });
        for (const w of r.warnings) out.messages.push({ level: 'warn', source: r.name, message: w });
      } catch (e) { out.messages.push({ level: 'error', source: stemOf(f.path), message: `Not imported: ${(e as Error).message}` }); }
    }
    return out;
  },
};

/** PADS's ASCII files: Logic's schematics (*PADS-LOGIC…, .txt) and Layout's boards (!PADS-POWERPCB…, .asc). */
const padsKind = (head: string): 'logic' | 'layout' | null => (isPadsLogic(head) ? 'logic' : isPadsLayout(head) ? 'layout' : null);
const pads: Importer = {
  id: 'pads', label: 'PADS ASCII Design Files',
  note: 'PADS Logic and PADS Layout ASCII exports (PADS 2005 to VX, and PowerLogic and PowerPCB before them): schematics (.txt) with their part types as a schematic library, boards (.asc) with their decals as a PCB library. A schematic and a board of the same name are one project.',
  exts: ['.asc', '.txt'],
  takes: (name, head) => /\.(asc|txt)$/i.test(name) && !!padsKind(head),
  list: (files) => files.flatMap((f) => {
    const k = f.bytes ? padsKind(headOf(f.bytes)) : /\.asc$/i.test(f.path) ? 'layout' : null;
    return k ? [{ path: f.path, kind: k === 'logic' ? 'Schematic' : 'PCB' }] : [];
  }),
  async run(files, opts = {}) {
    const out: ImportResult = { projects: [], libraries: [], messages: [] };
    // A schematic and a board of one name (in one folder): one project
    const groups = new Map<string, { name: string; logic?: ImportFile; layout?: ImportFile }>();
    for (const f of files) {
      if (opts.only && !opts.only.has(f.path)) continue;
      const k = padsKind(headOf(f.bytes));
      if (!k) continue;
      const key = f.path.replace(/\\/g, '/').replace(/\.[^./]+$/, '').toLowerCase();
      const g = groups.get(key) ?? { name: stemOf(f.path) };
      g[k] = f;
      groups.set(key, g);
    }
    for (const g of groups.values()) {
      const documents: ImportedDoc[] = [];
      const prj = newPrjPcb(`${g.name}.PrjPcb`);
      try {
        if (g.logic) {
          opts.progress?.(`${g.name}: schematics`);
          await yieldNow();
          const r = convertPadsLogic(padsText(g.logic.bytes), `${g.name}.txt`, g.layout ? `${g.name}.PcbLib` : '', g.logic.bytes);
          documents.push(...r.sheets, { name: `${g.name}.SchLib`, bytes: r.library });
          // PADS joins nets by name across its sheets
          iniSet(prj, 'Design', 'HierarchyMode', '3');
          out.messages.push({ level: 'info', source: g.name, message: `Schematics: ${r.stats.sheets} sheet${r.stats.sheets === 1 ? '' : 's'}, ${r.stats.parts} parts, ${r.stats.nets} named nets; ${r.stats.symbols} symbols` });
          for (const w of r.warnings) out.messages.push({ level: 'warn', source: g.name, message: w });
        }
        if (g.layout) {
          opts.progress?.(`${g.name}: board`);
          await yieldNow();
          const r = convertPadsLayout(padsText(g.layout.bytes), `${g.name}.asc`, g.layout.bytes);
          documents.push({ name: `${g.name}.PcbDoc`, bytes: r.bytes });
          if (r.footprints.length) documents.push({ name: `${g.name}.PcbLib`, bytes: ipcFootprintLibrary(r.footprints, `${g.name}.PcbLib`) });
          out.messages.push({ level: 'info', source: g.name, message: `Board: ${r.stats.layers} copper layers, ${r.stats.components} components, ${r.stats.pads} pads, ${r.stats.vias} vias, ${r.stats.tracks} tracks and arcs, ${r.stats.nets} nets; ${r.footprints.length} decals` });
          for (const w of r.warnings) out.messages.push({ level: 'warn', source: g.name, message: w });
        }
        for (const d of documents) addDocument(prj, d.name);
        out.projects.push({ name: g.name, prj: { name: `${g.name}.PrjPcb`, bytes: writePrjPcb(prj) }, documents });
      } catch (e) { out.messages.push({ level: 'error', source: g.name, message: `Not imported: ${(e as Error).message}` }); }
    }
    return out;
  },
};

/** EasyEDA's Standard JSON documents and backups, and Pro's projects and libraries. */
const easyeda: Importer = {
  id: 'easyeda', label: 'EasyEDA Design Files and Libraries',
  note: 'EasyEDA Standard: schematics and boards (.json, as File › Export › EasyEDA saves them) and project backups (.zip). EasyEDA Pro: projects (.epro, .epro2, a project\'s .zip), each board — its schematic and its PCB — a project, and libraries (.elibz, .elibz2) and lone footprints and symbols (.efoo, .esym).',
  exts: ['.json', '.zip', '.epro', '.epro2', '.elibz', '.elibz2', '.efoo', '.esym'],
  takes: takesEasyeda,
  list: listEasyeda,
  run: importEasyeda,
};

/** OrCAD Capture's designs and libraries, with Allegro boards of the same name (dropped together: one project). */
const orcad: Importer = {
  id: 'orcad', label: 'OrCAD Designs and Libraries Files',
  note: 'OrCAD Capture designs (.dsn, 16.0 and later; flat and hierarchical) as schematics with their parts as a schematic library, and Capture libraries (.olb). An Allegro or OrCAD PCB Editor board (.brd) of the design\'s name — or the only board added with the only design — is the design\'s PCB, in one project.',
  exts: ['.dsn', '.olb', '.brd'],
  takes: (name, head) => takesOrcad(name, head) || takesBrd(name, head),
  list: (files) => listCadence(files),
  run: importCadence,
};
const allegro: Importer = {
  id: 'allegro', label: 'Allegro Design Files',
  note: 'Allegro and OrCAD PCB Editor boards (.brd, 16.0 to 19): layers, components with their padstacks, nets, tracks, vias, dynamic shapes as polygon pours with their copper, keep-outs, drawings and text, the physical constraint sets as rules; the symbols as a PCB library. Older boards: save them again in 16.0 or later, or export IPC-2581.',
  exts: ['.brd'],
  takes: takesBrd,
  list: (files) => listCadence(files),
  run: importCadence,
};

const eagle: Importer = {
  id: 'eagle', label: 'EAGLE Design Files and Libraries',
  note: 'EAGLE 6 and later, and Fusion Electronics\' EAGLE files: schematics (.sch), boards (.brd) and libraries (.lbr). A schematic and a board of one name are one project: its sheets with the SchLib of its devices, the board with the PcbLib of its packages, pads sized by the board\'s design rules, polygons poured. Exported back to EAGLE unchanged, they are the files EAGLE wrote. EAGLE 5 and earlier saved binary files: save them again in EAGLE 6 or later.',
  exts: ['.sch', '.brd', '.lbr'],
  takes: takesEagle,
  list: (files) => listEagle(files),
  run: importEagle,
};

const diptrace: Importer = {
  id: 'diptrace', label: 'DipTrace XML Files',
  note: 'DipTrace\'s XML files (File › Export › DipTrace XML in Schematic Capture and PCB Layout, Library › Export › DipXML in its library editors): schematics (.dchxml), boards (.dipxml), component libraries (.elixml) and pattern libraries. A schematic and a board of one name are one project: its sheets with the SchLib of its components, the board with the PcbLib of its patterns, copper pours poured. Exported back to DipTrace unchanged, they are the files DipTrace wrote. DipTrace\'s own binary files (.dch, .dip, .eli): export them as DipTrace XML first.',
  exts: ['.dchxml', '.dipxml', '.elixml', '.libxml', '.dch', '.dip', '.eli'],
  takes: takesDipTrace,
  list: (files) => listDipTrace(files),
  run: importDipTrace,
};

const proteus: Importer = {
  id: 'proteus', label: 'Proteus Design Files',
  note: 'Proteus 8 and 9 projects (.pdsprj), schematics and board together, Proteus 7 schematics (.DSN), boards alone (.LYT) and libraries (.LIB): the sheets with their parts, wires, labels and drawings, sub-circuits as sheet symbols with their sheets; the board with its parts, pads, tracks, vias, zones as polygon pours, edge, drawings and rules, its nets named as on the sheets; and libraries of the symbols and footprints. A library of devices becomes a schematic library, one of packages a footprint library. The connections are the file\'s own, and the sheets are compared with them.',
  exts: ['.pdsprj', '.dsn', '.lyt', '.lib'],
  takes: takesProteus,
  list: (files) => listProteus(files),
  run: importProteus,
};

const edif: Importer = {
  id: 'edif', label: 'EDIF Files',
  note: 'EDIF 2 0 0 schematics and netlists (.edf, .edn, .edif, .eds; told by their content under any name) from OrCAD, Mentor, Cadence, FPGA tools and others: the pages as SchDocs with the SchLib of their cells, parts placed and turned as drawn, nets as their wires with their names; a pin EDIF joins to a net that no wire reaches gets a net label of it. A netlist with no drawings: its parts as boxes in rows, each pin\'s net named at it.',
  exts: ['.edf', '.edn', '.edif', '.eds'],
  takes: takesEdif,
  list: (files) => listEdif(files),
  run: importEdif,
};

/** Diagrams from other tools: .drawio files (the same XML as Konium's own) and Visio drawings, each a .DgmDoc. */
const diagram: Importer = {
  id: 'diagram', label: 'Diagram Files',
  note: 'Diagrams from other tools as Konium Designer diagrams (.DgmDoc): .drawio files as they are (every page, shape and connector), and Visio drawings (.vsdx): their pages, shapes (rectangles and ellipses as such, any other outline as a drawing of its own), groups, connectors glued to their shapes, text, fill and line.',
  exts: ['.drawio', '.vsdx'],
  on: () => featureOn('diagrams'),
  takes: (name) => /\.(drawio|vsdx)$/i.test(name),
  list: (files) => files.filter((f) => /\.(drawio|vsdx)$/i.test(f.path)).map((f) => ({ path: f.path, kind: 'Diagram' })),
  run: async (files) => {
    const r: ImportResult = { projects: [], libraries: [], messages: [] };
    for (const f of files) {
      const base = f.path.split('/').pop()!.replace(/\.[^.]+$/, '');
      try {
        if (/\.vsdx$/i.test(f.path)) {
          const { xml, notes } = vsdxToDiagram(f.bytes);
          r.libraries.push({ name: `${base}.DgmDoc`, bytes: new TextEncoder().encode(xml) });
          for (const n of notes) r.messages.push({ level: 'warn', source: f.path, message: n });
        } else if (isDrawio(f.bytes)) r.libraries.push({ name: `${base}.DgmDoc`, bytes: f.bytes });
        else r.messages.push({ level: 'error', source: f.path, message: 'Not a diagram file' });
      } catch (e) { r.messages.push({ level: 'error', source: f.path, message: (e as Error).message }); }
    }
    return r;
  },
};

/** Boards in the text format of the 1990s' programs (PCB FILE 6: saved today as PCB 2.8 ASCII). */
const pcb28: Importer = {
  id: 'pcb28', label: 'PCB 2.8 ASCII Files',
  note: 'Boards in the text format the programs of the 1990s wrote and the desktop software still saves as PCB 2.8 ASCII (.pcb, first line PCB FILE 6): the components with their pads, outlines and strings, the tracks, arcs, fills, vias and nets. The file says no shape for the board: it is the closed outline drawn on the keep-out layer, or on Mechanical 1.',
  exts: ['.pcb'],
  takes: (_name, head) => isProtelAscii(head),
  list: (files) => files.flatMap((f) => (!f.bytes || isProtelAscii(headOf(f.bytes)) ? [{ path: f.path, kind: 'PCB' }] : [])),
  async run(files, opts = {}) {
    const out: ImportResult = { projects: [], libraries: [], messages: [] };
    for (const f of files) {
      if ((opts.only && !opts.only.has(f.path)) || !isProtelAscii(headOf(f.bytes))) continue;
      const name = stemOf(f.path);
      try {
        opts.progress?.(`${name}: board`);
        await yieldNow();
        let text: string;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(f.bytes); } catch { text = new TextDecoder('windows-1252').decode(f.bytes); }
        const r = convertProtelAscii(text, `${name}.pcb`);
        out.projects.push(boardProject(name, { name: `${name}.PcbDoc`, bytes: r.bytes }));
        for (const m of r.messages) out.messages.push({ level: m.level, source: name, message: m.message });
      } catch (e) { out.messages.push({ level: 'error', source: name, message: `Not imported: ${(e as Error).message}` }); }
    }
    return out;
  },
};

/** LTspice's schematics, ready to simulate. */
const ltspice: Importer = {
  id: 'ltspice', label: 'LTspice Schematics',
  note: 'LTspice schematics (.asc) of LTspice IV and later: each a project of its sheet, ready to simulate, with its symbols as a schematic library, its analyses as the simulation set-up, and its other directives (.param, .model, .step) in a model file. A block\'s schematic becomes a sheet of its own. Add the symbols (.asy) of makers\' parts and their models (.lib, .sub) with the schematic; LTspice\'s general symbols are known without their files.',
  exts: ['.asc', '.asy'],
  takes: takesLtspice, along: alongLtspice,
  list: (files) => listLtspice(files),
  run: importLtspice,
};

/** gEDA's and Lepton EDA's schematics and symbols, gEDA PCB's boards and footprints. */
const geda: Importer = {
  id: 'geda', label: 'gEDA and Lepton EDA Files',
  note: 'Schematics (.sch) and symbols (.sym) of gEDA and Lepton EDA, boards (.pcb) and footprints (.fp) of gEDA PCB and pcb-rnd. A schematic is a project of its sheets, the pages that a gsch2pcb project file lists together, with its board when that is given too. Symbols kept in the schematic and gEDA\'s general ones need no files; add the others (.sym) with it. From pcb-rnd, save the board in the gEDA PCB format.',
  exts: ['.sch', '.sym', '.pcb', '.fp'],
  takes: takesGeda, along: alongGeda,
  list: (files) => listGeda(files),
  run: importGeda,
};

/** P-CAD's schematics, boards and libraries, binary and text. */
const pcad: Importer = {
  id: 'pcad', label: 'P-CAD Files',
  note: 'Schematics (.sch), boards (.pcb) and libraries (.lib, .lia) of P-CAD, as they are saved or as ASCII. A schematic is a project of its sheets, with a library of its symbols; the board of its name, given with it, goes in the same project. A library is a schematic library and a PCB library. When a saved file does not open, save it as ASCII in P-CAD and import that.',
  exts: ['.sch', '.pcb', '.lib', '.lia'],
  takes: takesPcad,
  list: (files) => listPcad(files),
  run: importPcad,
};

/** CADSTAR's archives of schematics and boards, and its libraries. */
const cadstar: Importer = {
  id: 'cadstar', label: 'CADSTAR Files',
  note: 'Archives of CADSTAR: a schematic (.csa) and a board (.cpa), the text files it exchanges designs in (its own .scm and .pcb are binary, and are not read). A schematic is a project of its sheets, with a library of its symbols; the board given with it goes in the same project. Libraries of symbols (.csa), footprints (.cpa) and parts (.lib) given together are one library.',
  exts: ['.csa', '.cpa', '.lib'],
  takes: takesCadstar,
  list: (files) => listCadstar(files),
  run: importCadstar,
};

/** What Allegro writes of a board for test and assembly. */
const fabmaster: Importer = {
  id: 'fabmaster', label: 'Fabmaster Files',
  note: 'Boards as Allegro and OrCAD PCB Editor write them for test and assembly programs (a text file, usually named cds2f_ and the board\'s name, whose first line begins A!REFDES). A way in for boards of versions whose .brd is not read here. The parts with their pads, the tracks, vias, shapes and drawings come in; the file has no constraints, so the rules are this program\'s usual ones.',
  exts: ['.txt', '.fab'],
  takes: takesFabmaster,
  list: (files) => listFabmaster(files),
  run: importFabmaster,
};

/** Boards of the programs made from the desktop software's own source; File › Open opens them in place. */
const sisters: Importer = {
  id: 'sisters', label: 'CircuitStudio, CircuitMaker and SOLIDWORKS PCB Files',
  note: 'Boards of CircuitStudio (.CSPcbDoc), CircuitMaker (.CMPcbDoc) and SOLIDWORKS PCB (.SWPcbDoc), as .PcbDoc boards with everything they hold. Choose the project (.PrjPcb) and its sheets with the board and they stay one project; the sheets and the libraries of these programs are read as they are. The files themselves are not changed.',
  exts: ['.CSPcbDoc', '.CMPcbDoc', '.SWPcbDoc'],
  takes: (name) => SISTER_BOARD.test(name),
  list: (files) => files.filter((f) => SISTER_BOARD.test(f.path)).map((f) => ({ path: f.path, kind: 'PCB' })),
  along: { exts: ['.PrjPcb', '.SchDoc', '.SchLib', '.PcbLib'], takes: (name) => /\.(prjpcb|schdoc|schlib|pcblib)$/i.test(name) },
  async run(files, opts = {}) {
    const out: ImportResult = { projects: [], libraries: [], messages: [] };
    const { files: all, made } = presentBoards(files.filter((f) => !SISTER_BOARD.test(f.path) || !opts.only || opts.only.has(f.path)).map((f) => ({ ...f, name: docBaseName(f.path) })));
    for (const m of made) out.messages.push({ level: m.unknown ? 'warn' : 'info', source: m.to, message: madeNote(m) });
    const boards = new Set(made.map((m) => m.to)), at = (dir: string, d: string) => { const want = `${dir}${d}`.toLowerCase(); return all.find((f) => f.path.toLowerCase() === want) ?? all.find((f) => f.name.toLowerCase() === docBaseName(d).toLowerCase()); };
    const used = new Set<ImportFile>();
    for (const f of all) {
      if (!/\.prjpcb$/i.test(f.name)) continue;
      const prj = readPrjPcb(f.bytes, f.name), dir = f.path.slice(0, f.path.length - f.name.length), documents: ImportedDoc[] = [];
      if (!presentDocuments(prj, (d) => boards.has(docBaseName(d)) && !!at(dir, d))) continue;
      for (const d of [...prj.documents]) {
        const x = at(dir, d);
        if (!x || documents.some((q) => q.name === x.name)) continue;
        if (d !== x.name) renameDocument(prj, d, x.name);
        documents.push({ name: x.name, bytes: x.bytes }); used.add(x);
      }
      out.projects.push({ name: stemOf(f.name), prj: { name: f.name, bytes: writePrjPcb(prj) }, documents });
    }
    for (const f of all) if (boards.has(f.name) && !used.has(f)) out.projects.push(boardProject(stemOf(f.name), { name: f.name, bytes: f.bytes }));
    return out;
  },
};

export const IMPORTERS: Importer[] = [kicad, ipc, pads, easyeda, proteus, ltspice, geda, pcad, cadstar, sisters, orcad, allegro, fabmaster, eagle, diptrace, edif, pcb28, diagram];
/** The importers offered now. */
export const importersOn = () => IMPORTERS.filter((i) => !i.on || i.on());
export const importerFor = (name: string, bytes: Uint8Array): Importer | undefined => { const head = headOf(bytes); return importersOn().find((i) => i.takes(name, head)); };
/** Every extension an importer takes (for File › Open's selector). */
export const IMPORT_EXTS = [...new Set(IMPORTERS.flatMap((i) => i.exts))];
