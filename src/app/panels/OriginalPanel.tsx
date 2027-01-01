/**
 * Original: the page of the PDF that the sheet in front was redrawn from (File › PDF to Schematic), at the same place and as large as
 * the sheet is seen, so that the two can be compared. It moves with the sheet. What was picked in Messages is ringed.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { ColourIcon } from '../icons';
import { active, activeScope, tick } from '../state';
import { commands } from '../../core/commands';
import { markedPlace, originalOf, pdfOf } from '../schematicPdf';
import { EmptyState } from './kv';
import { SCH_UNIT } from '../../core/units';
import type { DrawnPdf } from '../../schread/pdf';

export function OriginalPanel() {
  void tick.value; const od = active.value, o = originalOf(od), box = useRef<HTMLDivElement>(null), at = useRef<HTMLCanvasElement>(null), [says, setSays] = useState(''), marked = markedPlace.value;
  const id = od && o ? `${od.id}|${o.file}|${o.page}` : '';
  useEffect(() => {
    const c = at.current, b = box.current; if (!od || !o || !c || !b) return; let live = true, pdf: DrawnPdf | null = null, was = '', still = 0, drawing = false; setSays('');
    const from = pdfOf(od, o); if (!from) { setSays(`${o.file} is not with this project.`); return; } from.then((p) => { if (live) pdf = p; }, (e: Error) => { if (live) setSays(e.message); });
    // The middle of the sheet's window and its scale, as a place on the page
    const look = () => {
      const v = od.editor?.viewport; if (!live || !pdf || !v || drawing) return; const w = b.clientWidth, h = b.clientHeight; if (w < 20 || h < 20) return; const cam = v.cam, m = markedPlace.value, key = [cam.cx, cam.cy, cam.scale, cam.width, cam.height, w, h, m?.at.x, m?.at.y].join();
      if (key === was) return; if (key !== c.dataset.next) { c.dataset.next = key; still = performance.now(); return; } if (performance.now() - still < 90) return;
      const dpr = window.devicePixelRatio || 1, fit = Math.min(1, w / cam.width, h / cam.height), k = cam.scale * SCH_UNIT * o.k * fit, X = (cam.cx / SCH_UNIT - o.x) / o.k, Y = (cam.cy / SCH_UNIT - o.y) / o.k; if (!(k > 0) || k > 400) return;
      const own = document.createElement('canvas'); own.width = Math.round(w * dpr); own.height = Math.round(h * dpr); drawing = true;
      void (async () => {
        // (the picture is counted from the page's upper edge)
        const s = await pdf.size(o.page); await pdf.draw(o.page, own, k * dpr, X - w / 2 / k, s.height - Y - h / 2 / k); if (!live) return;
        c.width = own.width; c.height = own.height; const g = c.getContext('2d')!; g.drawImage(own, 0, 0);
        if (m && m.doc === od.name) { const px = (w / 2 + (m.at.x - cam.cx) * cam.scale * fit) * dpr, py = (h / 2 - (m.at.y - cam.cy) * cam.scale * fit) * dpr; g.strokeStyle = '#d4371c'; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(px, py, 16 * dpr, 0, 2 * Math.PI); g.stroke(); }
        was = key;
      })().catch((e: Error) => { if (live) setSays(e.message); }).finally(() => { drawing = false; });
    };
    const timer = window.setInterval(look, 60); return () => { live = false; clearInterval(timer); };
  }, [id, marked]);
  if (!o) return (
    <EmptyState icon="partsFileIn" title="No original page" action={<button class="btn default" onClick={() => commands.run('file.schematicFromPdf', activeScope.value)}>PDF to Schematic...</button>}>
      A sheet redrawn from a PDF or a picture shows the page that it came from here, at the same place, to compare the two.
    </EmptyState>
  );
  return (
    <div class="original">
      <div class="original-head"><ColourIcon name="schPdf" /><span class="original-name" title={o.file}>{o.file}</span><span class="muted">Page {o.page}</span></div>
      <div class="original-page" ref={box}>{says ? <p class="muted small iw-empty">{says}</p> : <canvas ref={at} aria-label={`Page ${o.page} of ${o.file}, where the sheet is seen`} />}</div>
    </div>
  );
}
