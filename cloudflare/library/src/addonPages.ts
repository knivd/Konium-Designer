/**
 * The add-ons' public pages (R28), beside the parts' (pages.ts) and made in their manner: a list
 * at konium.app/parts/add-ons and a page for each add-on at /parts/add-ons/<kind>/<its key>. A
 * page says what the library's own files say: what the add-on does, who published it, and what it
 * is made of: a script's whole text, a colour theme's colours, a component library's files by
 * name. It is there so that an add-on can be found, and read, before the program is opened.
 *
 * Everything on a page is somebody else's words: a script is shown as text and is never run, a
 * colour is one only as `#rrggbb`, and there is no script on a page at all.
 */
import { count } from '../../../src/core/words';
import { layerName } from '../../../src/model/layerNames';
import { ADDON_KINDS, KIND_NAMES, type AddonEntry, type AddonKind, type ColourTheme } from '../../../src/model/addons';
import { LICENCE_NAME, LICENCE_URL } from '../../../src/model/worldLibrary';
import { day, esc, shell } from './pages';

export const addonPath = (e: Pick<AddonEntry, 'kind' | 'key'>): string => `/parts/add-ons/${e.kind}/${e.key}`;
const WORKS_ON = { board: 'a board or a footprint', sheet: 'a schematic sheet', both: 'a board or a schematic sheet', '': 'no document: it only prints' } as const;
const size = (n: number): string => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const FOOT = `The add-ons in this library are published by their authors and given to the public domain (<a href="${LICENCE_URL}" rel="license">${esc(LICENCE_NAME)}</a>). They are checked by nobody else: read a script through before you run it, and compare a footprint with its datasheet before you build with it.`;
const CRUMB = { path: '/parts/add-ons', name: 'Add-ons' };
const ABOUT: Record<AddonKind, string> = {
  script: 'A script for Konium Designer: it runs in the program\'s sandbox, on the document in front, with no network and no files, and Undo takes back what it changed.',
  library: 'A component library for Konium Designer: schematic symbols, PCB footprints or both, in .SchLib and .PcbLib files.',
  theme: 'A colour theme for Konium Designer: the colours of the board\'s layers and of the editors.',
};
/** A colour setting's name in words: pcbDrcMarkerColour is "PCB DRC marker colour". */
const colourName = (key: string): string => {
  const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/\bpcb\b/g, 'PCB').replace(/\bdrc\b/g, 'DRC').replace(/^sch\b/, 'schematic').replace(/ (pcb|sch)$/i, (_, w: string) => (w.toLowerCase() === 'pcb' ? ', PCB' : ', schematic'));
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const by = (e: AddonEntry): string => `${esc(e.author || e.by)}${e.author ? ` <small>(${esc(e.by)})</small>` : ''}`;

/** An add-on's page. `text` and `theme` are null where its own file could not be read: the page then says what the entry says. */
export function addonPage(o: { entry: AddonEntry; text: string | null; theme: ColourTheme | null; site: string; files: string }): string {
  const e = o.entry, kind = KIND_NAMES[e.kind].one;
  const swatch = (c: string, label: string) => `<li><span class="sw" style="background:${/^#[0-9a-f]{6}$/i.test(c) ? c : 'none'}"></span>${esc(label)} <small>${esc(c)}</small></li>`;
  const inside = e.kind === 'script' ? `<h2>The script</h2>
${o.text === null ? '<p>The script\'s text could not be read just now.</p>' : `<pre>${esc(o.text)}</pre>`}`
    : e.kind === 'theme' ? `<h2>Its colours</h2>
${o.theme === null ? '<p>The theme could not be read just now.</p>' : `<ul class="sws">\n${[
    ...Object.entries(o.theme.layers).sort(([a], [b]) => Number(a) - Number(b)).map(([k, c]) => swatch(c, layerName(Number(k)))),
    ...Object.entries(o.theme.colours).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, c]) => swatch(c, colourName(k))),
  ].join('\n')}\n</ul>`}`
      : `<h2>Its files</h2>
<table><tr><th>File</th><th>Holds</th><th>Size</th></tr>
${(e.files ?? []).map((f) => `<tr><td>${esc(f.called)}</td><td>${esc(count(f.holds, f.part === 'sch' ? 'symbol' : 'footprint'))}</td><td>${size(f.size)}</td></tr>`).join('\n')}
</table>`;
  const body = `<h1>${esc(e.name)}<span class="chip">${esc(kind)}</span></h1>
${e.summary ? `<p class="lead">${esc(e.summary)}</p>\n` : ''}<p>${esc(ABOUT[e.kind])}</p>
<p><a class="btn" href="${esc(o.site)}/app/?addon=${encodeURIComponent(`${e.kind}/${e.key}`)}">Open in Konium Designer</a><a href="${esc(o.files)}" rel="nofollow">Its files in the library's repository</a></p>
${e.kind === 'script' ? `<dl><dt>Works on</dt><dd>${esc(WORKS_ON[e.runsOn ?? ''])}</dd></dl>\n` : ''}${inside}
<h2>Who and when</h2>
<p>Published by ${by(e)}${day(e.published) ? ` on ${day(e.published)}` : ''}, revision ${esc(e.revision)}${e.app ? `, from Konium Designer ${esc(e.app)}` : ''}. Given to the public domain (<a href="${LICENCE_URL}" rel="license">${esc(LICENCE_NAME)}</a>).</p>`;
  return shell({
    title: `${e.name}: ${kind.toLowerCase()} (Konium Designer add-on)`, description: `${e.summary || e.name}. ${ABOUT[e.kind]} Free to use (${LICENCE_NAME}).`,
    canonical: `${o.site}${addonPath(e)}`, body, site: o.site, crumb: CRUMB, foot: FOOT,
  });
}

/** The list of them, by kind, the latest of each kind first. */
export function addonsIndex(o: { addons: AddonEntry[]; site: string }): string {
  const kinds = ADDON_KINDS.map((k) => ({ k, list: o.addons.filter((e) => e.kind === k).sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : 0)) }));
  const body = `<h1>Add-ons for Konium Designer</h1>
<p class="lead">${esc(count(o.addons.length, 'add-on'))}: scripts, component libraries and colour themes, published by their authors and free to use for anything.</p>
<p>They are installed from inside the program (Tools &rsaquo; Add-ons), and a script, a library or a theme of yours is published from there too.</p>
<p><a class="btn" href="${esc(o.site)}/app/?addon">Open Konium Designer</a><a href="${esc(o.site)}/parts/">The parts library</a></p>
${kinds.map(({ k, list }) => `<h2>${esc(KIND_NAMES[k].many)}</h2>
${list.length ? `<table class="adds"><tr><th>Name</th><th>What it does</th><th>Published</th></tr>
${list.map((e) => `<tr><td><a href="${esc(o.site)}${addonPath(e)}">${esc(e.name)}</a></td><td>${esc(e.summary)}</td><td>${day(e.published)} by ${esc(e.author || e.by)}</td></tr>`).join('\n')}
</table>` : '<p>None published yet.</p>'}`).join('\n')}`;
  return shell({
    title: 'Add-ons: scripts, libraries and colour themes (Konium Designer)', description: 'Scripts, component libraries and colour themes for Konium Designer, installed from inside the program and given to the public domain by their authors.',
    canonical: `${o.site}/parts/add-ons`, body, site: o.site, foot: FOOT,
  });
}
