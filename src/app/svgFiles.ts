/**
 * Pages written as SVG files of their own (File › Export › SVG, and the command-line tool): the pages the
 * program prints (print.ts), each at its real size, in millimetres. The drawing is vectors and its texts are
 * text, in the fonts the document names, with Arial or another sans-serif where a program has not got them.
 */
import { mmOf, type Page } from './print';

export interface SvgFileOptions { /** A white page behind the drawing (else nothing: what is under it shows). */ paper?: boolean }

const n = (v: number): string => String(Math.round(v * 1000) / 1000);
/** What XML may not hold, whoever wrote it: control characters and halves of characters. */
// eslint-disable-next-line no-control-regex
const clean = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A page as a file: the size of what it shows, a title, and a white page behind it where asked. */
export function svgFile(p: Page, o: SvgFileOptions = {}): string {
  const w = mmOf(p.box.maxX - p.box.minX), h = mmOf(p.box.maxY - p.box.minY), m = /^<svg\b[^>]*?\sviewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"[^>]*>/.exec(p.svg);
  if (!m) throw new Error('nothing drawn');
  const [, x, y, vw, vh] = m, page = `<rect x="${x}" y="${y}" width="${vw}" height="${vh}"`, back = o.paper === false ? '' : `${page} fill="#ffffff"/>`;
  // (a sheet draws its own paper first: that goes too)
  let art = p.svg.slice(m[0].length);
  if (o.paper === false) { const at = art.indexOf(page); if (at >= 0 && at < 400) art = art.slice(0, at) + art.slice(art.indexOf('/>', at) + 2); }
  return clean(`<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" viewBox="${x} ${y} ${vw} ${vh}" width="${n(w)}mm" height="${n(h)}mm">\n<title>${esc(p.name)}</title>\n${back}${art}\n`);
}

/** The pages as files, each named after its document and what it shows. */
export function svgFiles(pages: Page[], stem: string, o: SvgFileOptions = {}): { name: string; text: string }[] {
  const taken = new Set<string>();
  return pages.map((p) => {
    let base = p.name.replace(/\.(schdoc|pcbdoc|schlib|pcblib)(?=$| - )/gi, '');
    if (!base.toLowerCase().startsWith(stem.toLowerCase())) base = `${stem} - ${base}`;
    base = base.replace(/[\\/:*?"<>|]+/g, '_').trim();
    let name = base;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base} ${k}`;
    taken.add(name.toLowerCase());
    return { name: `${name}.svg`, text: svgFile(p, o) };
  });
}
