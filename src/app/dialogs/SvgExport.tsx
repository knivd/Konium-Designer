import { useMemo, useState } from 'preact/hooks';
import { count } from '../../core/words';
import { PcbEditor } from '../../editors/pcb/PcbEditor';
import { PcbLibEditor } from '../../editors/pcb/PcbLibEditor';
import { SchEditor } from '../../editors/sch/SchEditor';
import { jobFor, type PrintJobKind } from '../../model/printouts';
import { printJobPages } from '../../render/pcbPrint';
import { saveFileAs } from '../../platform/fs';
import { projectSheets } from '../project';
import { documentPages, pageSetup, type Page, type PageSetup } from '../print';
import { notify, projects, type OpenDoc } from '../state';
import { svgFiles } from '../svgFiles';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { deliverOutputs } from './Outputs';

type What = 'this' | 'sheets' | PrintJobKind;

/** File › Export SVG: the document in front as SVG files, one a page. */
export function SvgExportDialog({ od }: { od: OpenDoc }) {
  const ed = od.editor!, board = ed instanceof PcbEditor && !(ed instanceof PcbLibEditor) ? ed.doc : null, project = projects.value.find((p) => p.id === od.projectId) ?? null;
  const sheets = useMemo(() => (ed instanceof SchEditor && !ed.libraryMode ? projectSheets(project) : []), [ed, project]);
  const [what, setWhat] = useState<What>(board ? 'pcb' : 'this'), [colours, setColours] = useState<PageSetup['colours']>('colour'), [paper, setPaper] = useState(true);
  const choices: { id: What; label: string; pages: number }[] = board
    ? ([['pcb', 'The board as File › Print prints it'], ['final', 'A page for each layer, as the Final prints set them up'], ['assembly', 'Assembly drawings, a page for each side']] as const).map(([id, label]) => ({ id, label, pages: jobFor(board, id).printouts.length }))
    : [{ id: 'this' as const, label: ed instanceof SchEditor && !ed.libraryMode ? 'This sheet' : 'What the editor shows', pages: 1 }, ...(sheets.length > 1 ? [{ id: 'sheets' as const, label: 'Every sheet of the project', pages: sheets.length }] : [])];
  const pagesOf = (): Page[] => {
    const s: PageSetup = { ...pageSetup, colours };
    if (board) return printJobPages(board, jobFor(board, what as PrintJobKind), colours).map((p) => ({ ...p, name: `${od.name} - ${p.name}` }));
    return what === 'sheets' ? documentPages(sheets.map((x) => ({ name: x.name, ed: new SchEditor(x.doc) })), s) : documentPages([{ name: od.name, ed }], s);
  };
  const ok = async (): Promise<void> => {
    closeDialog();
    try {
      const files = svgFiles(pagesOf(), od.name.replace(/\.\w+$/, ''), { paper });
      if (!files.length) { notify('Nothing to write as SVG', 'error'); return; }
      // One page is saved where the file selector says; several go into the project's outputs
      if (files.length === 1) { const h = await saveFileAs(files[0]!.name, new TextEncoder().encode(files[0]!.text)); if (h !== null) notify(`${h?.name ?? files[0]!.name} written`, 'ok'); } else await deliverOutputs(project, od.name, 'SVG Drawings', files);
    } catch (e) { notify(`Couldn't write the SVG: ${(e as Error).message}`, 'error'); }
  };
  return (
    <Dialog title="Export SVG" width={440} onClose={closeDialog} onAccept={() => { void ok(); return false; }}
      footer={<><span class="spacer" /><button class="btn default" onClick={() => void ok()}>OK</button><button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <fieldset class="pd-group"><legend>Pages</legend>
        {choices.map((c) => <label key={c.id} class="pd-radio"><input type="radio" name="svg-what" checked={what === c.id} onChange={() => setWhat(c.id)} /> {c.label}{c.pages > 1 ? ` (${count(c.pages, 'page')})` : ''}</label>)}
      </fieldset>
      <fieldset class="pd-group"><legend>Colour Set</legend>
        {(['mono', 'colour', 'grey'] as const).map((c) => <label key={c} class="pd-radio"><input type="radio" name="svg-colours" checked={colours === c} onChange={() => setColours(c)} /> {c === 'mono' ? 'Mono' : c === 'colour' ? 'Colour' : 'Grey'}</label>)}
      </fieldset>
      <fieldset class="pd-group"><legend>Page</legend>
        <label class="pd-radio"><input type="checkbox" checked={paper} onChange={() => setPaper(!paper)} /> White page behind the drawing</label>
      </fieldset>
      <div class="muted small">One file for each page, at its real size, in vectors.</div>
    </Dialog>
  );
}
