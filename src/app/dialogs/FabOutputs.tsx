/**
 * File › Fabrication Outputs › IPC-2581 Files and ODB++ Files, File › Export › STEP 3D, and the
 * PCB 3D Print: their setup dialogs [est: AD17's options trimmed to what Konium writes]; OK
 * writes the files into "Project Outputs for <project>" (or downloads them).
 */
import { useState } from 'preact/hooks';
import { Dialog, Grid } from '../Dialog';
import { closeDialog } from './index';
import { activeProject } from '../project';
import { log, notify } from '../state';
import { deliverOutputs } from './Outputs';
import { forOutput } from '../../model/duplicates';
import { plottableLayers } from '../../formats/gerber/gerber';
import { ipc2581 } from '../../formats/ipc2581';
import { odbArchive } from '../../formats/odb';
import { exportStep, leftOutWords } from '../../formats/step/write';
import { parseStep } from '../../formats/step/parse';
import { tessellateStep } from '../../formats/step/tessellate';
import { writeStl } from '../../formats/stl';
import { scene3dFile, standInWords, type VrmlUnit } from '../../formats/scene3d';
import { exportColours, jpegFaces, paintedFaces } from '../../render/gl3d/exportFaces';
import { locale } from '../../core/locale';
import { exportIdf } from '../../formats/idf/write';
import { pdf3dFile } from '../../formats/u3d';
import { boardPoster } from '../../render/gl3d/boardPicture';
import { Row } from './pcbFields';
import type { ModelFiles } from '../../render/gl3d/stepBodies';
import { layerName, type LayerId } from '../../model/layers';
import type { PcbDocument } from '../../model/pcb';
import { saveFileAs } from '../../platform/fs';
import type { PcbEditor } from '../../editors/pcb/PcbEditor';

interface LayerRow { layer: LayerId; on: boolean }
const usedLayers = (doc: PcbDocument) => new Set(doc.prims.flatMap((p) => ('layer' in p && p.kind !== 'body' ? [p.layer] : [])));
const initialRows = (doc: PcbDocument): LayerRow[] => { const used = usedLayers(doc); return plottableLayers(doc).map((layer) => ({ layer, on: layer <= 32 || (layer >= 39 && layer <= 54) || used.has(layer) })); };

function LayerList({ doc, rows, set }: { doc: PcbDocument; rows: LayerRow[]; set: (r: LayerRow[]) => void }) {
  const used = usedLayers(doc);
  return (
    <fieldset class="out-layers"><legend>Layers</legend>
      <Grid
        cols={[
          { label: 'Layer Name', width: 'minmax(160px, 1fr)', get: (r: LayerRow) => <span class={used.has(r.layer) ? '' : 'muted'}>{doc.board.layerNames.get(r.layer) ?? layerName(r.layer)}</span> },
          { label: 'Export', width: '60px', align: 'center', get: (r) => <input type="checkbox" aria-label={`Export ${layerName(r.layer)}`} checked={r.on} onChange={() => set(rows.map((x) => (x === r ? { ...x, on: !x.on } : x)))} /> },
        ]}
        rows={rows} />
      <div class="out-layer-buttons">
        <button class="btn" onClick={() => set(rows.map((r) => ({ ...r, on: true })))}>All On</button>
        <button class="btn" onClick={() => set(rows.map((r) => ({ ...r, on: false })))}>All Off</button>
        <button class="btn" onClick={() => set(rows.map((r) => ({ ...r, on: r.layer <= 32 || used.has(r.layer) })))}>Used On</button>
      </div>
    </fieldset>
  );
}

const footer = (ok: () => void) => <><span class="spacer" /><button class="btn default" onClick={ok}>OK</button><button class="btn" onClick={closeDialog}>Cancel</button></>;

export function Ipc2581Dialog({ ed }: { ed: PcbEditor }) {
  const doc = ed.doc;
  const [rows, setRows] = useState(() => initialRows(doc));
  const [mode, setMode] = useState<'FULL' | 'FABRICATION' | 'ASSEMBLY'>('FULL');
  const ok = () => {
    closeDialog();
    const text = ipc2581(forOutput(doc), { mode, layers: rows.filter((r) => r.on).map((r) => r.layer) });
    void deliverOutputs(activeProject(), doc.name, 'IPC-2581 Files', [{ name: `${doc.name.replace(/\.pcbdoc$/i, '')}.xml`, text }]);
  };
  return (
    <Dialog title="IPC-2581 Configuration" width={560} height={520} onClose={closeDialog} onAccept={() => { ok(); return false; }} class="outputs" footer={footer(ok)}>
      <div class="out-page">
        <fieldset class="in-line"><legend>Contents</legend>
          {([['FULL', 'Full (fabrication, assembly and BOM)'], ['FABRICATION', 'Fabrication'], ['ASSEMBLY', 'Assembly']] as const).map(([v, l]) =>
            <label key={v} class="out-check"><input type="radio" name="ipc-mode" checked={mode === v} onChange={() => setMode(v)} />{l}</label>)}
          <p class="muted small">Revision B, millimetres from the board's relative origin; nets, packages, components and the stackup included.</p>
        </fieldset>
        <LayerList doc={doc} rows={rows} set={setRows} />
      </div>
    </Dialog>
  );
}

export function OdbSetupDialog({ ed }: { ed: PcbEditor }) {
  const doc = ed.doc;
  const [rows, setRows] = useState(() => initialRows(doc));
  const ok = () => {
    closeDialog();
    void odbArchive(forOutput(doc), { layers: rows.filter((r) => r.on).map((r) => r.layer) }).then((a) =>
      deliverOutputs(activeProject(), doc.name, 'ODB++ Files', [{ name: a.name, text: '', bytes: a.bytes }]));
  };
  return (
    <Dialog title="ODB++ Setup" width={520} height={520} onClose={closeDialog} onAccept={() => { ok(); return false; }} class="outputs" footer={footer(ok)}>
      <div class="out-page">
        <p class="muted">An ODB++ (version 7) job packed as a .tgz: the layers chosen, the drill layer, the profile, components and nets.</p>
        <LayerList doc={doc} rows={rows} set={setRows} />
      </div>
    </Dialog>
  );
}

/** The board's models: those embedded, and those it links to that Konium finds (by name, in the project's folder and the model folders). */
export async function boardModels(ed: PcbEditor): Promise<ModelFiles> {
  const all: ModelFiles = new Map(ed.modelFiles());
  for (const [id, path] of ed.linkedModelNames()) {
    if (all.has(id) || !path) continue;
    const data = await ed.findModel(path).catch(() => null);
    if (data) all.set(id, { name: path.split(/[\\/]/).pop() ?? path, data, checksum: '' });
  }
  return all;
}

/**
 * File › Export › STEP 3D, and Konium's own STL 3D, glTF 3D and VRML 3D: the board (drilled, its
 * cut-outs), the bodies and their models (embedded or linked), from the board's origin. A STEP
 * file keeps models exact; an STL is the same assembly's triangles (no colours or parts: one
 * mesh, for printing or an enclosure's design); glTF and VRML are the board as 3D Layout Mode
 * shows it, each part named, the faces with their pictures.
 */
export type Export3dFormat = 'step' | 'stl' | 'gltf' | 'vrml' | 'idf' | 'pdf3d';
const EXPORT3D_LABEL: Record<Export3dFormat, string> = { step: 'STEP', stl: 'STL', gltf: 'glTF', vrml: 'VRML', idf: 'IDF', pdf3d: 'PDF3D' };
export function StepExportDialog({ ed, format = 'step' }: { ed: PcbEditor; format?: Export3dFormat }) {
  const doc = ed.doc;
  const selected = ed.moveSet().components;
  const [which, setWhich] = useState<'all' | 'selected'>('all');
  const [holes, setHoles] = useState(true);
  // glTF and VRML: the faces' pictures; glTF: one binary file or text; VRML: the unit
  const [faces, setFaces] = useState(true);
  const [size, setSize] = useState(format === 'vrml' ? 512 : 2048);
  const [binary, setBinary] = useState(true);
  const [unit, setUnit] = useState<VrmlUnit>('mm');
  const [thou, setThou] = useState(false);
  const label = EXPORT3D_LABEL[format];
  const scene = format === 'gltf' || format === 'vrml';
  /** The formats whose board carries the pictures of its faces. */
  const pictured = scene || format === 'pdf3d';
  const ok = async () => {
    closeDialog();
    const components = which === 'selected' ? new Set(selected) : undefined;
    if (format === 'idf') {
      // Two files, into the project's outputs as the fabrication files go
      try {
        const r = exportIdf(doc, { units: thou ? 'thou' : 'mm', components, holes });
        if (!r.parts && doc.board.outline.length < 3) throw new Error('the board has no shape and no parts');
        if ((await deliverOutputs(activeProject(), doc.name, 'IDF Files', [r.board, r.library])) === false) return;
        // (one note at a time is shown: what was written and what was simplified in one, and in Messages with where it went)
        const what = `${r.board.name} and ${r.library.name} written: ${r.parts} ${r.parts === 1 ? 'part' : 'parts'} of ${r.packages} ${r.packages === 1 ? 'outline' : 'outlines'}, ${r.holes} ${r.holes === 1 ? 'hole' : 'holes'}, ${r.cutouts} ${r.cutouts === 1 ? 'cut-out' : 'cut-outs'}.`;
        log(doc.name, [what, ...r.notes].map((message) => ({ level: 'info' as const, message })), 'Output Generator: IDF Files');
        notify([what, ...r.notes].join(' '), 'ok', r.notes.length ? 8000 : undefined);
      } catch (e) { notify(`Couldn't write the IDF files: ${(e as Error).message}`, 'error'); }
      return;
    }
    notify(format === 'pdf3d' ? 'Writing the 3D PDF…' : `Writing the ${label} file…`);
    if (format === 'pdf3d') {
      try {
        const models = await boardModels(ed);
        // The poster: the board's picture from the side the model opens on (none where the browser draws no 3D)
        const poster = await boardPoster(doc, models).catch(() => undefined);
        // The faces' pictures, inside the model as JPEGs (none where the browser has no canvas to paint them on)
        const pictures = faces ? await jpegFaces(doc, size).catch(() => ({})) : {};
        const r = await pdf3dFile(doc, { models, holes, components, colours: exportColours(), poster, pictures });
        await saveFileAs(r.name, r.bytes);
        const pictured = Object.keys(pictures).length;
        const what = `${r.name} written: ${r.scene.parts.length} ${r.scene.parts.length === 1 ? 'part' : 'parts'}, ${r.scene.triangles.toLocaleString(locale())} triangles${pictured ? `, ${pictured === 2 ? 'both faces' : 'one face'} with ${pictured === 2 ? 'their pictures' : 'its picture'}` : ''}${poster ? '' : '; without the page\'s picture (this browser draws no 3D)'}.`;
        const left = r.scene.leftOut.length ? [standInWords(r.scene.leftOut)] : [];
        log(doc.name, [...[what, ...r.scene.notes].map((message) => ({ level: 'info' as const, message })), ...left.map((message) => ({ level: 'warn' as const, message }))], 'Output Generator: PDF3D');
        notify([what, ...r.scene.notes, ...left].join(' '), left.length ? 'error' : 'ok', r.scene.notes.length || left.length ? 8000 : undefined);
      } catch (e) { notify(`Couldn't write the 3D PDF: ${(e as Error).message}`, 'error'); }
      return;
    }
    try {
      if (scene) {
        const r = await scene3dFile(doc, format === 'vrml' ? 'vrml' : binary ? 'glb' : 'gltf', {
          models: await boardModels(ed), holes, components, colours: exportColours(), unit, maxTexture: size,
          textures: faces ? paintedFaces(doc, size, format === 'gltf') : undefined,
        });
        await saveFileAs(r.name, r.bytes);
        // (one note at a time is shown: what was written and what was simplified in one; all of it in Messages)
        const what = `${r.name} written: ${r.scene.parts.length} ${r.scene.parts.length === 1 ? 'part' : 'parts'}, ${r.scene.triangles.toLocaleString(locale())} triangles.`;
        const left = r.scene.leftOut.length ? [standInWords(r.scene.leftOut)] : [];
        log(doc.name, [...[what, ...r.scene.notes].map((message) => ({ level: 'info' as const, message })), ...left.map((message) => ({ level: 'warn' as const, message }))], `Output Generator: ${label} 3D`);
        notify([what, ...r.scene.notes, ...left].join(' '), left.length ? 'error' : 'ok', r.scene.notes.length || left.length ? 8000 : undefined);
        return;
      }
      const leftOut: string[] = [];
      const text = await exportStep(doc, { models: await boardModels(ed), holes, components, leftOut });
      const stem = doc.name.replace(/\.(pcbdoc|pcblib)$/i, '');
      let bytes: Uint8Array = new TextEncoder().encode(text);
      if (format === 'stl') {
        const m = tessellateStep(parseStep(text));
        if (!m.meshes.length) throw new Error('nothing to write');
        bytes = writeStl(stem, m.meshes);
      }
      const name = `${stem}.${format}`;
      await saveFileAs(name, bytes);
      notify(`${name} written`);
      if (leftOut.length) notify(`${name}: ${leftOutWords(leftOut)}`, 'error');
    } catch (e) { notify(`Couldn't write the ${label} file: ${(e as Error).message}`, 'error'); }
  };
  const says: Record<Export3dFormat, string> = {
    step: 'AP214, millimetres from the board\'s origin: the board and each component a part; STEP models (embedded, or linked and found) kept exact.',
    stl: 'Binary STL, millimetres from the board\'s origin: the board and every body as one mesh of triangles.',
    gltf: 'glTF 2.0, in metres with Y up as the format has it: the board as 3D Layout Mode shows it and each component a named part, for viewers, renderers and the web. STEP models are written as triangles in their colours.',
    idf: 'IDF 3.0: a board file (.emn) with the outline and its arcs, the cut-outs, the holes and where each part stands, and a library file (.emp) with each part\'s outline and height, written into the project\'s outputs. A part is one outline at one height, as the format has them: the hull of its 3D bodies, as tall as the tallest.',
    pdf3d: 'A PDF with the board as a 3D model on its page (U3D, an A4 page on its side), each component a part of it under its designator, for a reader that plays 3D in PDFs, as Adobe Acrobat Reader does once 3D content is allowed there; a reader that plays no 3D shows the board\'s picture. The faces\' pictures go into the model as JPEGs: a larger size keeps small lettering sharp and makes a larger file.',
    vrml: 'VRML 97, from the board\'s origin with Z up: the board and each component a named part, STEP models as triangles in their colours. A picture is written into the file as text, nine characters a pixel, so a small one keeps the file small; a reader that takes no pictures shows the faces in the solder mask\'s colour.',
  };
  return (
    <Dialog title={`Export ${label}`} width={pictured || format === 'idf' ? 460 : 420} onClose={closeDialog} onAccept={() => { void ok(); return false; }} footer={footer(() => void ok())}>
      <fieldset class="pd-group"><legend>Components</legend>
        <label class="pd-radio"><input type="radio" name="step-which" checked={which === 'all'} onChange={() => setWhich('all')} /> All components</label>
        <label class="pd-radio"><input type="radio" name="step-which" checked={which === 'selected'} disabled={!selected.length} onChange={() => setWhich('selected')} /> Selected components only ({selected.length})</label>
      </fieldset>
      <fieldset class="pd-group"><legend>Board</legend>
        <label class="pd-radio"><input type="checkbox" checked={holes} onChange={() => setHoles(!holes)} /> {format === 'idf' ? 'Drilled holes' : 'Drill holes through the board'}</label>
        {pictured && <label class="pd-radio"><input type="checkbox" checked={faces} onChange={() => setFaces(!faces)} /> Pictures on its faces (copper, solder mask, silkscreen)</label>}
        {pictured && <Row label="Picture Size"><select aria-label="Picture Size" value={size} disabled={!faces} onChange={(e) => setSize(Number((e.target as HTMLSelectElement).value))}>
          {(format === 'vrml' ? [256, 512, 1024] : [1024, 2048, 4096]).map((n) => <option key={n} value={n}>{n} pixels</option>)}</select></Row>}
      </fieldset>
      {format === 'gltf' && <fieldset class="pd-group"><legend>File</legend>
        <label class="pd-radio"><input type="radio" name="gltf-kind" checked={binary} onChange={() => setBinary(true)} /> One binary file (.glb)</label>
        <label class="pd-radio"><input type="radio" name="gltf-kind" checked={!binary} onChange={() => setBinary(false)} /> Text, with its data inside it (.gltf)</label>
      </fieldset>}
      {format === 'vrml' && <fieldset class="pd-group"><legend>File</legend>
        <Row label="Units"><select aria-label="Units" value={unit} onChange={(e) => setUnit((e.target as HTMLSelectElement).value as VrmlUnit)}>
          <option value="mm">Millimetres</option><option value="m">Metres</option><option value="in">Inches</option><option value="tenths">Tenths of an inch (a model for KiCad)</option></select></Row>
      </fieldset>}
      {format === 'idf' && <fieldset class="pd-group"><legend>File</legend>
        <Row label="Units"><select aria-label="Units" value={thou ? 'thou' : 'mm'} onChange={(e) => setThou((e.target as HTMLSelectElement).value === 'thou')}>
          <option value="mm">Millimetres</option><option value="thou">Thousandths of an inch</option></select></Row>
      </fieldset>}
      <p class="muted small">{says[format]}</p>
    </Dialog>
  );
}
