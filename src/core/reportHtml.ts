/**
 * Every page Konium Designer writes (a report, a print) is a page of text and pictures, and this
 * tells the browser so: nothing in it may run as a script, and nothing may be fetched from
 * outside it. Such a page is opened by the program and so has the program's own standing in the
 * browser; whatever a file's own words turn out to hold, they stay words.
 */
import { sha256Base64 } from './sha256';

export const NO_SCRIPT = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:">`;

/**
 * The one kind of page that is there to run a script (the interactive BOM): the program's own
 * script alone may run, known to the browser by its SHA-256, and nothing may be fetched. A design's
 * words lie in the page as data and stay data, whatever they hold.
 */
export const ownScriptOnly = (script: string): string => `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${sha256Base64(script)}'">`;

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** A report as an HTML page: its title, then the text as it is (Preferences › PCB Editor › Reports › Format: HTML). */
export const reportHtml = (title: string, text: string): string =>
  `<!doctype html>\n<html lang="en-GB"><head><meta charset="utf-8">${NO_SCRIPT}<title>${esc(title)}</title></head><body>\n<h1>${esc(title)}</h1>\n<pre>${esc(text)}</pre>\n</body></html>\n`;
