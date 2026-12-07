/**
 * A PDF written by the program itself: the pages File › Print would print (print.ts), laid on
 * the paper Page Setup names, as vectors with their text as text (formats/pdf). Smart PDF and an
 * Output Job's PDF container save the file; the command-line tool writes it with no browser.
 */
import { mmOf, pageSetup, paperMm, type Page, type PageSetup } from './print';
import { notify } from './state';
import { pickSaveHandle, saveFile, saveFileAs } from '../platform/fs';
import { svgPdf, type PdfPage } from '../formats/pdf/svgPdf';
import { pdfFonts } from '../formats/pdf/fonts';

declare const __APP_VERSION__: string;

/** The pages on paper as printing lays them: Fit Document fills the printable area, a scaled print is the real size times the scale, centred. */
export function pagesOnPaper(pages: Page[], s: PageSetup = pageSetup): PdfPage[] {
  const [pw, ph] = paperMm(s);
  const area = { x: s.margin, y: s.margin, w: pw - 2 * s.margin, h: ph - 2 * s.margin };
  return pages.map(({ name, svg, box }) => {
    if (s.fit) return { name, svg, width: pw, height: ph, art: area };
    const w = mmOf(box.maxX - box.minX) * s.scale, h = mmOf(box.maxY - box.minY) * s.scale;
    return { name, svg, width: pw, height: ph, art: { x: (pw - w) / 2, y: (ph - h) / 2, w, h }, clip: area };
  });
}

/** The pages as a PDF file. */
export async function pagesPdf(pages: Page[], title: string, s: PageSetup = pageSetup): Promise<Uint8Array> {
  const version = typeof __APP_VERSION__ === 'string' ? ` ${__APP_VERSION__}` : '';
  return svgPdf(pagesOnPaper(pages, s), await pdfFonts(), { title, producer: `Konium Designer${version}` });
}

/** Save the pages as a PDF: where it goes is asked first, while the click still counts. */
export async function savePdf(pages: Page[], name: string): Promise<boolean> {
  if (!pages.length) { notify('Nothing to put into a PDF', 'error'); return false; }
  const target = await pickSaveHandle(name);
  if (target === null) return false;
  try {
    const bytes = await pagesPdf(pages, name.replace(/\.pdf$/i, ''));
    if (target) await saveFile(name, bytes, target); else await saveFileAs(name, bytes);
    notify(`${target?.name ?? name}: ${pages.length} page${pages.length === 1 ? '' : 's'} written`);
    return true;
  } catch (e) {
    notify(`Couldn't write ${name}: ${(e as Error).message}`, 'error');
    return false;
  }
}
