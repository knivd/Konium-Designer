/**
 * A component's parts on the project's other sheets. What an edit on one sheet did to a part
 * (src/model/schParts.ts) is made to the component's parts on the other sheets too, each sheet
 * in an undo step of its own (a closed sheet is opened without a tab change, as the project's
 * managers do), and a part that joined a component whose parts are all on other sheets takes
 * what they hold.
 */
import { SchEditor } from '../editors/sch/SchEditor';
import { partLetter } from '../model/sch';
import { applyDelta, diffShared, groupsOf, partIndex, partsOf, sharedOf, type PartsCarried } from '../model/schParts';
import { count, noun } from '../core/words';
import { notify, projects, type OpenDoc } from './state';
import { projectSheets } from './project';

export function wireSharedParts(od: OpenDoc, ed: SchEditor): void {
  ed.partsCarried.on((c) => { void carry(od, ed, c); });
}

async function carry(od: OpenDoc, ed: SchEditor, c: PartsCarried): Promise<void> {
  const p = od.projectId ? projects.value.find((x) => x.id === od.projectId) ?? null : null;
  const others = p ? projectSheets(p).filter((s) => s.name.toLowerCase() !== od.name.toLowerCase()) : [];
  const { openSheet } = await import('./hierarchy');
  for (const e of c.edits) {
    let there = 0;
    const sheets: string[] = [];
    for (const s of others) {
      const members = groupsOf(partsOf(s.doc)).get(e.group);
      if (!members?.length) continue;
      const se = openSheet(s.name, p, false)?.editor;
      if (!(se instanceof SchEditor)) continue;
      let n = 0;
      se.quietParts = true;
      try {
        se.undo.transact(`${e.designator}: as its part ${partLetter(e.from)}`, (tx) => {
          for (const m of members) { const i = partIndex(se.doc, m.unique); if (i !== undefined && applyDelta(se.doc, i, e.delta, tx.add)) n++; }
        });
      } finally { se.quietParts = false; }
      if (n) { there += n; sheets.push(s.name); se.invalidate(); }
    }
    const n = e.here + there;
    if (n) notify(`${e.designator}: its ${n === 1 ? 'other part' : `${n} other parts`} ${noun(n, 'was', 'were')} given the same${sheets.length ? ` (${count(there, 'part')} on ${sheets.join(', ')})` : ''}`);
  }
  for (const j of c.joins) {
    for (const s of others) {
      const m = groupsOf(partsOf(s.doc)).get(j.group)?.[0];
      if (!m) continue;
      const i = partIndex(ed.doc, j.unique);
      const d = i === undefined ? null : diffShared(sharedOf(ed.doc, i), m.shared);
      if (i !== undefined && d) {
        ed.quietParts = true;
        try { ed.undo.transact(`${m.designator}: as its other parts`, (tx) => { applyDelta(ed.doc, i, d, tx.add); }); } finally { ed.quietParts = false; }
        ed.invalidate();
        notify(`${m.designator}: this part took the footprint and parameters of its other parts (on ${s.name})`);
      }
      break;
    }
  }
}
