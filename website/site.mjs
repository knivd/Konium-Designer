/**
 * konium.app's website (26.169): its pages, written at build time by website/build.mjs into dist/
 * around the app, which lives at app/. Plain HTML and one style sheet: no framework, no outside
 * fonts or scripts but the visit count (Umami, at konium.app only).
 *
 * The copy says only what Konium Designer does (each claim from the app, its User Guide or its
 * tests), in plain words: no dashes for punctuation, no slogans. Altium Designer is named here (the
 * website is what search engines read), with the trademark line on every page. The guides
 * (website/guides.mjs, under guides/) are the pages for what people search for, and name Altium
 * Designer in their titles and headings; they are reached from the footer and from each other.
 */
import { readFileSync } from 'node:fs';
import { GUIDES } from './guides.mjs';

/**
 * The AI service's daily allowance for each user, in job tokens, as the service is set (its own
 * settings file, so that the page says what the service does; 25 where the file can't be read).
 */
export const AI_TOKENS = (() => {
  try { return Number(/^JOBS_PER_DAY\s*=\s*"(\d+)"/m.exec(readFileSync(new URL('../cloudflare/ai/wrangler.toml', import.meta.url), 'utf8'))?.[1]) || 25; } catch { return 25; }
})();

export const PAGES = [
  { path: 'index.html', nav: 'Home' },
  { path: 'features/index.html', nav: 'Features' },
  { path: 'formats/index.html', nav: 'Formats' },
  { path: 'download/index.html', nav: 'Install' },
  { path: 'whats-new/index.html', nav: "What's New" },
  { path: 'faq/index.html', nav: 'FAQ' },
  { path: 'support/index.html', nav: 'Support' },
  // The measurements: in the sitemap and the footer, and linked from where they are spoken of
  { path: 'measured/index.html' },
  // The guides: in the sitemap and the footer, not in the header
  { path: 'guides/index.html' },
  ...GUIDES.map((g) => ({ path: `guides/${g.slug}/index.html` })),
];

export const ORIGIN = 'https://konium.app/';
/** The picture a link to the site is shown with elsewhere (a JPEG of the size those previews use: not every one of them takes WebP). */
export const OG_IMAGE = { path: 'assets/img/og.jpg', w: 1200, h: 630, alt: 'Konium Designer\'s PCB editor with a six-layer board.' };
const UMAMI_ID = '6de8aa87-b1a0-4c34-a4de-53fcc2df39a2';
export const KOFI = 'https://ko-fi.com/konium';
/** Where the source is published (the app's About says the same: src/platform/distribution.ts). */
export const SOURCE = 'https://github.com/knivd/konium-designer';
/**
 * The documentation of other products that the FAQ's statements about them rest on. Every such
 * statement is made from the page linked beside it and no further; they were read on the date in
 * CHECKED and are read again before a release changes what is said.
 */
export const SOURCES = {
  kicadProject: 'https://docs.kicad.org/10.0/en/kicad/kicad.html',
  kicadPcb: 'https://docs.kicad.org/10.0/en/pcbnew/pcbnew.html',
  easyedaImport: 'https://prodocs.easyeda.com/en/import-export/import-altium-designer/',
  easyedaExport: 'https://prodocs.easyeda.com/en/import-export/export-altium-designer/',
  // The reference the simulator is measured against, and the package that carries it (named in that package's own description)
  ngspice: 'https://ngspice.sourceforge.io/',
  ngspiceWasm: 'https://github.com/eelab-dev/EEcircuit-engine',
  // What the home page says of Altium Designer, item by item (read on the date in CHECKED_ALTIUM)
  altiumSystem: 'https://www.altium.com/documentation/altium-designer/installation-management/system-requirements',
  altiumMac: 'https://www.altium.com/documentation/knowledge-base/altium-designer/run-altium-on-non-windows-platform',
  altiumAnalysis: 'https://www.altium.com/documentation/altium-designer/analyzing-pcb',
  altiumAnsys: 'https://www.altium.com/documentation/altium-designer/analyzing-pcb/ansys-codesigner',
  altiumSim: 'https://www.altium.com/documentation/altium-designer/circuit-simulation/configuring-running',
  altiumTools: 'https://www.altium.com/documentation/altium-designer/design-tools-interfacing',
  altiumMcad: 'https://www.altium.com/documentation/altium-codesigner/direct-ecad-mcad-design',
};
export const CHECKED = 'November 2026';
export const CHECKED_ALTIUM = 'December 2026';
const out = (url, text) => `<a href="${url}" rel="noopener">${text}</a>`;

/** Text for HTML. */
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Width and height of a WebP picture (its header), or null. */
export function webpSize(b) {
  if (!b || b.length < 30 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  const t = b.toString('ascii', 12, 16);
  if (t === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (t === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (t === 'VP8L') { const v = b.readUInt32LE(21); return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; }
  return null;
}

const ICON = `<svg class="mark" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="km" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#186553"/><stop offset="1" stop-color="#0a2c25"/></linearGradient><linearGradient id="kc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6d47a"/><stop offset="1" stop-color="#d4972a"/></linearGradient></defs><rect x="1" y="1" width="62" height="62" rx="14" fill="url(#km)"/><path d="M24 16V48M24 32L40 16M24 32L40 48" fill="none" stroke="url(#kc)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><g fill="url(#kc)"><circle cx="24" cy="16" r="6.5"/><circle cx="24" cy="32" r="6.5"/><circle cx="24" cy="48" r="6.5"/><circle cx="40" cy="16" r="6.5"/><circle cx="40" cy="48" r="6.5"/></g><g fill="#0a2c25"><circle cx="24" cy="16" r="2.8"/><circle cx="24" cy="32" r="2.8"/><circle cx="24" cy="48" r="2.8"/><circle cx="40" cy="16" r="2.8"/><circle cx="40" cy="48" r="2.8"/></g></svg>`;

/**
 * The home page's first script: Konium itself moved from here to app/ in 26.169. An app installed
 * before then (in a window of its own) and links made for the app (?debug, ?features=…) go on there.
 * An installed app that opened files here first hands them on, kept in the browser's storage for
 * the app to open (src/platform/fs.ts, LAUNCH_DB).
 */
export const REDIRECT = `<script>
    // Konium Designer itself is at app/: the installed app, and links made for the app, go on there
    (function () {
      var standalone = false;
      // (as the app itself tells: not fullscreen, which a browser tab is too once F11 is pressed)
      try { standalone = navigator.standalone === true || ['standalone', 'window-controls-overlay', 'minimal-ui'].some(function (m) { return matchMedia('(display-mode: ' + m + ')').matches; }); } catch (e) {}
      if (!standalone && !/[?&](debug|features)\\b/.test(location.search)) return;
      document.documentElement.style.visibility = 'hidden';
      var gone = false, go = function () { if (!gone) { gone = true; location.replace('app/' + location.search + location.hash); } };
      if (!standalone || !window.launchQueue || !window.indexedDB) { go(); return; }
      var called = false;
      window.launchQueue.setConsumer(function (p) {
        called = true;
        if (!p.files || !p.files.length) { go(); return; }
        try {
          var r = indexedDB.open('konium-launch', 1);
          r.onupgradeneeded = function () { r.result.createObjectStore('files'); };
          r.onsuccess = function () { var db = r.result, t = db.transaction('files', 'readwrite'); t.objectStore('files').put({ at: Date.now(), files: p.files }, 'handles'); t.oncomplete = function () { db.close(); go(); }; t.onerror = go; };
          r.onerror = go;
        } catch (e) { go(); }
      });
      setTimeout(function () { if (!called) go(); }, 400);
    })();
  </script>`;

/**
 * A file's address with the fingerprint of its contents (?v=…), as the build gives it: the style
 * sheet and the pictures are kept by browsers, by Cloudflare and by the site's worker under their
 * address, so a changed file needs a new one to be seen at once. No build (the tests): none.
 */
let ver = () => '';
const asset = (path) => { const v = ver(path); return v ? `${path}?v=${v}` : path; };

function layout({ page, title, description, body, depth, extraHead = '', home = false, rel = '../'.repeat(depth) }) {
  const url = ORIGIN + page.path.replace(/index\.html$/, '');
  const nav = PAGES.filter((p) => p.nav && p.path !== 'index.html').map((p) => `<a href="${rel}${p.path.replace(/index\.html$/, '')}"${p === page ? ' aria-current="page"' : ''}>${esc(p.nav)}</a>`).join('');
  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8" />
  ${home ? `${REDIRECT}\n  ` : ''}<meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="dark light" />
  <meta name="theme-color" content="#13201d" media="(prefers-color-scheme: dark)" />
  <meta name="theme-color" content="#f7f8f5" media="(prefers-color-scheme: light)" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Konium Designer" />
  <meta property="og:url" content="${url}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${ORIGIN}${OG_IMAGE.path}" />
  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="${OG_IMAGE.w}" />
  <meta property="og:image:height" content="${OG_IMAGE.h}" />
  <meta property="og:image:alt" content="${esc(OG_IMAGE.alt)}" />
  <meta property="og:locale" content="en_GB" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="icon" href="${rel}favicon.ico" sizes="48x48" />
  <link rel="icon" type="image/svg+xml" href="${rel}icon.svg" />
  <link rel="manifest" href="${rel}manifest.webmanifest" />
  <link rel="preload" href="${rel}assets/fonts/plex-condensed-400.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="${rel}${asset('assets/site.css')}" />
  <script defer src="https://cloud.umami.is/script.js" data-website-id="${UMAMI_ID}" data-domains="konium.app" data-exclude-hash="true"></script>${extraHead}
</head>
<body${home ? ' class="home"' : ''}>
  <header class="top">
    <div class="wrap top-row">
      <a class="brand" href="${rel || './'}" aria-label="Konium Designer, home">${ICON}<span>Konium Designer</span></a>
      <nav class="nav" aria-label="Pages">${nav}</nav>
      <a class="btn small primary install" href="${rel}app/?install">Install</a>
    </div>
  </header>
  <main>
${body}
  </main>
  <footer class="foot">
    <div class="wrap foot-row">
      <p>Konium Designer is free and made independently. Altium Designer is a trademark of Altium Ltd; Konium Designer is not affiliated with it. KiCad, PADS, EasyEDA, OrCAD, Allegro, EAGLE, DipTrace, Proteus, LTspice, gEDA, P-CAD, CADSTAR, CircuitStudio, CircuitMaker and SOLIDWORKS are their owners' trademarks.</p>
      <p><a href="${rel}download/">Install or download</a> <a href="${rel}whats-new/">What's New</a> <a href="${rel}measured/">Measured</a> <a href="${rel}guides/">Guides</a> <a href="${rel}support/">Contact</a> <a href="${rel}app/">Run it in a browser tab</a> <a href="${rel}llms.txt">llms.txt</a></p>
    </div>
  </footer>
  <script>
    if ('serviceWorker' in navigator) addEventListener('load', function () { navigator.serviceWorker.register('${rel}sw.js').catch(function () {}); });
    // Install: the browser's own offer when it makes one here (Chrome and Edge), else Konium Designer opened with its install window
    var offer = null;
    addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); offer = e; });
    addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a.install');
      if (!a || !offer) return;
      e.preventDefault(); offer.prompt(); offer.userChoice.then(function () { offer = null; });
    });
    // A picture this browser cannot show (the pictures are WebP): a short note takes its place. Without this
    // the picture's description, a sentence or three, fills its box as text beside the page's own
    function unseen(i) { var f = i.parentNode; if (f && /\bshot\b/.test(f.className) && !/\bunseen\b/.test(f.className)) f.className += ' unseen'; }
    addEventListener('error', function (e) { if (e.target && e.target.tagName === 'IMG') unseen(e.target); }, true);
    addEventListener('load', function () { var l = document.querySelectorAll('.shot img'); for (var k = 0; k < l.length; k++) if (l[k].complete && !l[k].naturalWidth) unseen(l[k]); });
  </script>
</body>
</html>
`;
}

/** A picture. first: the page's first, in view as it opens, so fetched at once and ahead of the rest (the others when they come near). */
const shot = (rel, src, alt, caption, size, cls = '', first = false) => {
  const s = size(src);
  return `<figure class="shot${cls ? ` ${cls}` : ''}"><img src="${rel}${asset(src)}" alt="${esc(alt)}"${s ? ` width="${s.w}" height="${s.h}"` : ''} ${first ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" />${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
};

/* ─── Home ─────────────────────────────────────────────────────────────────────────── */

/**
 * What the headline's "more" is: five things the program does, each with what Altium Designer's
 * documentation says on the same matter and the page that says it. Nothing is said of Altium
 * Designer beyond the page linked.
 */
export const MORE = [
  { h: 'Windows, macOS and Linux',
    k: 'It runs in Chrome or Edge on all three, and nothing is installed.',
    a: `Altium Designer's ${out(SOURCES.altiumSystem, 'system requirements')} list Windows 11 and Windows 10, 64-bit only. For a Mac, ${out(SOURCES.altiumMac, 'its knowledge base')} advises running Windows on it, by dual boot or in a virtual machine.` },
  { h: 'Thermal, EMC and antenna analysis',
    k: 'The board\'s temperature, EMC checks and a printed antenna\'s match, gain and pattern are worked out in the program, beside power and signal integrity.',
    a: `The part of Altium Designer's documentation on ${out(SOURCES.altiumAnalysis, 'analysing a board')} has three chapters: power networks, signal integrity, and ${out(SOURCES.altiumAnsys, 'Ansys CoDesigner')}, an interface that passes the board on to simulation tools.` },
  { h: 'Simulation that runs as you draw',
    k: 'Live Simulation shows the voltages and currents on the sheet while the circuit is drawn and changed. The full SPICE analyses are there as well.',
    a: `In Altium Designer ${out(SOURCES.altiumSim, 'an analysis is set up and then run')}, by its Run button or Simulate » Run Simulation (F9); after an operating point analysis has run, the computed values are shown as labels.` },
  { h: 'KiCad, both ways',
    k: 'It reads KiCad projects from version 6 on, and writes a design out as a KiCad project.',
    a: `Altium Designer's ${out(SOURCES.altiumTools, 'list of the design tools it works with')} gives KiCad as an import, up to KiCad version 8.x.` },
  { h: 'An enclosure round the board',
    k: 'The enclosure designer makes the box for the board in the same program, and exports it as STL, 3MF or STEP.',
    a: `Altium's ${out(SOURCES.altiumMcad, 'CoDesigner')} is an interface that passes the board to mechanical CAD, where the enclosure is taken to exist already.` },
];

function home(d) {
  const rel = '';
  const body = `
    <section class="hero">
      <div class="wrap">
        <div class="hero-text">
          <p class="hero-name">Konium Designer</p>
          <h1><span>Your Altium projects,</span> <span>and more than Altium.</span> <span class="hero-no">No licence. No subscription.</span></h1>
          <p class="hero-free"><strong>Free</strong> The whole program, for any use, work included. No account, no licence key, no adverts. <a href="#free">What free covers</a></p>
          <p class="lead">Open-source, multimodal EDA for PCB design: the schematic, the board, 3D, the enclosure, simulation and analysis are modes of one program. It opens, edits and saves your Altium Designer projects, schematics, boards and libraries in their own formats, with the menus, panels, dialogs and shortcut keys you already use. It feels like home.</p>
          <p class="actions"><a class="btn primary" href="app/">Open Konium Designer</a><a class="btn install" href="app/?install">Install it as an app</a><a class="btn" href="download/#file">Download as one file</a></p>
          <p class="fine">Version ${esc(d.version)}. Chrome or Edge on Windows, macOS or Linux. No account. It opens in a browser tab with nothing installed; installed as an app, it has a window of its own. Either way it works offline once it has been opened.</p>
          <p class="fine"><a href="download/">More on installing</a>, or see <a href="#more">what the "more" is</a>.</p>
        </div>
        ${shot(rel, 'assets/img/pcb-editor.webp', 'The PCB editor with Konium\'s six-layer showcase board: the Projects panel on the left listing the showcase project\'s four schematic sheets and its board, the routed board in the middle, and the layer tabs along the bottom.', 'Konium\'s showcase board, six layers, in the PCB editor.', d.size, 'hero-shot', true)}
      </div>
    </section>

    <section id="prompt">
      <div class="wrap">
        <div class="split">
          <div>
            <h2>Prompt to Gerbers</h2>
            <p class="lead">Say what you want to build. Get a schematic, a routed board and the files a board house asks for.</p>
            <ul class="ticks">
              <li><strong>The model picks, the program works it out.</strong> The AI model you choose picks from forty-one circuits drawn from makers' datasheets and says how they are joined. It never draws and never calculates a value.</li>
              <li><strong>Checked at every step.</strong> Supplies, pins and buses, then the design rules, then the board house's limits, then the files themselves. No files are offered while something is wrong.</li>
              <li><strong>Yours to change.</strong> What comes out is an ordinary project: a .SchDoc, a .PcbLib and a .PcbDoc, in the formats you already work with.</li>
            </ul>
            <p>Seventeen examples run without any AI. A chip that no circuit covers can become one: the AI reads its datasheet, and you compare the two before it is used. It is a first draft for an engineer, for boards those circuits cover: <a href="faq/#ai-design">what it can't do</a>.</p>
            <p><a href="features/#builder">How it works</a></p>
          </div>
          ${shot(rel, 'whats-new/26.278-design-board.webp', 'The Prompt to Gerbers panel beside a board it made for the RP2040: the chip in the middle, a USB-C socket at the left, two rows of labelled pins, and in the panel the button Write the Files.', 'A board for the RP2040 from the built-in examples: 34 parts, two layers, every connection routed by the program.', d.size)}
        </div>
      </div>
    </section>

    <section class="band" id="published">
      <div class="wrap">
        <div class="split reverse">
          <div>
            <h2>PDF to Schematic</h2>
            <p class="lead">A schematic somebody published, as a project you can work on. No redrawing by hand.</p>
            <ul class="ticks">
              <li><strong>Every page becomes a sheet.</strong> Drawn as the page is, with its parts, pins, wires, net names and supplies as real ones, and a library of its symbols.</li>
              <li><strong>PDFs, scans and pictures.</strong> A PDF that a schematic editor printed reads best. A scan is straightened and read letter by letter, and leaves more to correct.</li>
              <li><strong>It says where it was unsure.</strong> Each doubtful place is listed, and the page is shown beside the sheet at the same spot.</li>
            </ul>
            <p>The work is done on your own machine: nothing is sent, and no AI service is asked. Then Find Footprints offers a footprint for each part, and the sheets go on to a board. It is a reading, and has to be checked: <a href="faq/#pdf-schematic">how far to trust it</a>.</p>
            <p><a href="features/#published">How it works</a></p>
          </div>
          ${shot(rel, 'whats-new/27.004-page.webp', 'A published schematic and the sheet made of it, side by side: on the left the sheet of a motor controller in the schematic editor, its parts, wires and names as real ones, on the right the Original panel with the same part of the PDF\'s page.', 'A sheet redrawn from a PDF, beside the page it came from. Konium\'s own design.', d.size)}
        </div>
      </div>
    </section>

    <section id="more">
      <div class="wrap">
        <h2>More than Altium, item by item</h2>
        <p class="lead">Five things Konium Designer does, each beside what Altium Designer's own documentation says.</p>
        <div class="more-grid">
${MORE.map((m) => `          <article class="more-item"><h3>${m.h}</h3><p>${m.k}</p><p class="more-src">${m.a}</p></article>`).join('\n')}
          <article class="more-item more-note"><h3>How this was checked</h3><p>Each statement about Altium Designer is made from the page of its maker's documentation linked in it, and from nothing else. The pages were read in ${CHECKED_ALTIUM}.</p><p class="more-src">"More" is this list. Altium Designer in turn has what Konium Designer has not: its cloud workspace, Altium 365, for one.</p></article>
        </div>
      </div>
    </section>

    <section class="band" id="free">
      <div class="wrap narrow">
        <h2>Free</h2>
        <p>Konium Designer costs nothing: all of the program, for any use, work included. There is no account, no licence key, no trial period and no advert, and nothing in it is held back for payment. Its <a href="${SOURCE}">source is open</a> under the GNU General Public License.</p>
        <p><strong>What "free" does not cover</strong></p>
        <ul class="ticks">
          <li>The AI tools are optional, and off until you switch them on. Konium's own AI service is free within an allowance: ${AI_TOKENS} job tokens a day for each user (a job takes one or more, by the model chosen), and a daily budget for the whole service, which its author pays. When either is used up the service stops until the next day; nothing is charged. With your own key, your provider charges you. A model on your own computer costs nothing.</li>
          <li>What you order with its help, parts and boards, costs what its makers and suppliers charge. Konium Designer sells nothing and is paid nothing by them.</li>
        </ul>
        <p>If Konium Designer saves you time or money, a <a href="support/">donation</a> helps keep it going.</p>
      </div>
    </section>

    <section>
      <div class="wrap narrow">
        <h2>It runs on your computer</h2>
        <p>konium.app is where you get Konium Designer. The program itself runs inside your browser, on your own computer. Your projects are opened from your disk and saved back to it; they are not uploaded anywhere. Once it has been opened, it starts without a connection.</p>
        <div class="table-wrap"><table class="ways">
          <thead><tr><th scope="col">Run it</th><th scope="col">How</th><th scope="col">What you get</th></tr></thead>
          <tbody>
            <tr><th scope="row">As an app</th><td><a class="install" href="app/?install">Install it</a> from Chrome or Edge</td><td>A window of its own, started from the Start menu, apps menu or dock. .PrjPcb, .SchDoc, .PcbDoc, library and STEP files open in it from your computer. It takes new versions by itself when online.</td></tr>
            <tr><th scope="row">As one file</th><td><a href="download/#file">Konium-${esc(d.version)}.html</a></td><td>One HTML file of ${esc(d.mb)} MB to keep anywhere and open in Chrome or Edge. No internet needed, and it never changes by itself.</td></tr>
            <tr><th scope="row">In a browser tab</th><td><a href="app/">konium.app/app</a></td><td>Nothing to install. The browser keeps a copy, so after the first visit it opens offline too.</td></tr>
          </tbody>
        </table></div>
        <p>All three are the same program. It connects only for a short list of things: the version check and What's New, the AI tools and part searches when you use them, a bug report when you send one. The <a href="faq/#connections">FAQ</a> lists them all. Offline mode stops every one of them, and has the browser itself refuse any connection the program could make.</p>
      </div>
    </section>

    <section>
      <div class="wrap">
        <div class="split">
          <div>
            <h2>The files you already have</h2>
            <p>Konium Designer reads and writes the same files: projects (.PrjPcb), schematics and their templates (.SchDoc, .SchDot), boards (.PcbDoc), schematic and PCB libraries (.SchLib, .PcbLib), Output Jobs (.OutJob), Draftsman drawings (.PCBDwf), database libraries (.DbLib) and BOM documents (.BomDoc). It reads integrated libraries (.IntLib).</p>
            <p>Drop a project folder on the window and it opens as you know it. A project can go back and forth: start or change it here, open it in the desktop software, and bring it back.</p>
          </div>
          ${shot(rel, 'assets/img/schematic.webp', 'The showcase project\'s MCU sheet in the schematic editor: the microcontroller with its pins wired to net labels, a debug connector and a QSPI flash beside it.', 'The MCU sheet of the same project.', d.size)}
        </div>
      </div>
    </section>

    <section>
      <div class="wrap">
        <div class="split reverse">
          <div>
            <h2>What is in it</h2>
            <ul class="ticks">
              <li>Interactive routing that walks round obstacles or pushes whole bundles out of the way, differential pairs, length tuning by length or by time, path lengths and xSignals, and ActiveRoute.</li>
              <li><a href="features/#builder">Prompt to Gerbers</a>: a description in your own words becomes a schematic, a routed board and the board house's files.</li>
              <li><a href="features/#published">PDF to Schematic</a>: a published schematic, as a PDF, a scan or a picture, becomes a project.</li>
              <li>AI layout planning: a model plans placement and routing; a placer, the autorouter and the design rule check carry the plans out and measure them.</li>
              <li>Free-flowing routes: tracks at any angle that curve round what they pass, as well as 45° and 90° corners.</li>
              <li>Polygon pours, rooms, design rules and the design rule check.</li>
              <li>Gerber, Gerber X2, ODB++, IPC-2581, NC drill, pick and place, BOM, Smart PDF and Draftsman drawings.</li>
              <li>SPICE simulation, live on the sheet as you draw or as full analyses, with makers' models as they come, and signal integrity.</li>
              <li>Power, thermal and EMC analysis of the board, supply impedance, copper balance, and a field solver that gives each layer's track width for an impedance.</li>
              <li>Antenna analysis: a printed antenna's match, efficiency, gain and pattern, from the board's copper.</li>
              <li>3D with STEP models, export as STEP, glTF, VRML, IDF and 3D PDF, and an enclosure designer for 3D printing.</li>
              <li>Snippets and reuse blocks: a circuit kept with its layout and placed on another board in two steps.</li>
              <li>A starter library, there from the first start: generic parts found by words such as "10k 0603", and 224 footprints of the standard packages.</li>
              <li>A world parts library: a part found by its exact number, with its symbol and footprint, published by the people who use it and given to the public domain.</li>
              <li>Multi-board and harness design, requirements, diagrams, version control and scripting.</li>
              <li>Add-ons: scripts, component libraries and colour themes from the library, installed from inside the program.</li>
              <li>Import and export for KiCad, PADS, EasyEDA, OrCAD, Allegro, EAGLE and DipTrace, and Specctra files for Freerouting.</li>
              <li>Import of Proteus, LTspice, gEDA, P-CAD, CADSTAR, CircuitStudio, CircuitMaker and SOLIDWORKS PCB designs.</li>
              <li>A User Guide with pictures. F1 opens it at the section for what you are doing.</li>
              <li><a href="measured/">Measured</a>: its speed on large boards, its round trips and its simulator beside ngspice, in numbers anybody can make again.</li>
            </ul>
            <p><a href="features/">All the features</a> <span class="sep">or</span> <a href="formats/">the file formats</a></p>
          </div>
          ${shot(rel, 'assets/img/board-3d.webp', 'The showcase board in 3D Layout Mode, seen at an angle: the microcontroller, the FPGA, pin headers, buttons, electrolytic capacitors and a terminal block on the green board.', 'The board in 3D Layout Mode.', d.size)}
        </div>
      </div>
    </section>

`;
  return layout({
    page: PAGES[0], depth: 0, home: true, body,
    title: 'Konium Designer: Open-source multimodal advanced EDA for PCB design. Feels like home',
    description: 'Open-source multimodal advanced EDA for PCB design. Feels like home: it opens, edits and saves Altium Designer projects, schematics, boards and libraries with the menus and shortcut keys you know, and adds live simulation, thermal, EMC and antenna analysis and an enclosure designer. Free, with no licence and nothing to install.',
    extraHead: `\n  <script type="application/ld+json">${JSON.stringify(jsonLd(d))}</script>`,
  });
}

function jsonLd(d) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Konium Designer',
    alternateName: 'Konium',
    url: ORIGIN,
    softwareVersion: d.version,
    applicationCategory: 'DesignApplication',
    applicationSubCategory: 'Electronic design automation (EDA): schematic capture and PCB layout',
    operatingSystem: 'Web browser on Windows, macOS and Linux (installable; works offline)',
    inLanguage: 'en-GB',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
    downloadUrl: `${ORIGIN}download/`,
    screenshot: `${ORIGIN}assets/img/pcb-editor.webp`,
    description: 'Open-source multimodal advanced EDA for PCB design: schematic, board, 3D, enclosure, simulation and analysis in one program. Free software for engineers who work in Altium Designer, with the same menus, panels and shortcut keys. Opens, edits and saves Altium projects, schematics, boards and libraries. Runs in the browser on the user\'s own computer, installs as an app and works offline. Independent and not affiliated with Altium Ltd.',
    fileFormat: ['.PrjPcb', '.SchDoc', '.PcbDoc', '.SchLib', '.PcbLib', '.IntLib', '.DbLib', '.OutJob', '.PCBDwf', '.BomDoc', '.PrjMbd', '.MbsDoc', '.MbaDoc'],
  };
}

/* ─── Features ─────────────────────────────────────────────────────────────────────── */

/** Each part of Konium Designer: what it does, with a picture from the showcase or the demo project. */
export const FEATURES = [
  { id: 'schematic', h: 'Schematic capture', img: 'assets/img/schematic.webp', alt: 'The showcase project\'s MCU sheet in the schematic editor.',
    p: ['Parts, wires, buses, net labels, ports, sheet symbols and harnesses, with annotation, compile and the electrical rules check. Shift+drag copies what you press on.',
      'Double-click a sheet\'s title block to fill it in, for that sheet or for every sheet of the project, and to change its layout as a table: cells, rows, sizes, colours and a logo, without drawing. Ready-made templates, your own and the project\'s .SchDot files are in one list, and a template can also be opened and drawn as a document of its own.',
      'Update the PCB from the schematic, and the schematic from the PCB, through engineering change orders.'] },
  { id: 'pcb', h: 'PCB layout', img: 'assets/img/pcb-editor.webp', alt: 'The showcase board in the PCB editor.',
    p: ['Interactive routing that walks round obstacles or pushes them, differential pairs, length tuning, polygon pours, rooms, unions, design rules and the design rule check. The Layer Stack Manager, rigid-flex boards and Board Planning Mode.',
      'Push Obstacles pushes in full: tracks at the least pitch give way one behind another, vias move with their tracks on every layer they stand on, a differential pair is pushed as a pair, and multi-routing and pair routing push too. Lengths are tuned to a length or to a time in picoseconds: a net\'s delay is worked out from the layer stack by the field solver, through its vias as well. The same solver gives each layer\'s track width for an impedance, and the Width and Differential Pairs Routing rules keep it layer by layer, so a route changes width as it changes layer.',
      'A length tuning stays one object: selected, it has handles for its stretch and its height, and a double click opens its own properties. Reports › Measure Path Between Pads gives the length between two pads along the copper, which on a net with branches is not the net\'s length. xSignals keep such a path under a name, over one net or through series parts such as a resistor, and a Length or a Matched Lengths rule that names them checks it.',
      'Edit › Fillet Corners and Chamfer Corners round or cut the corners of tracks, arcs, polygons and the board\'s own shape, one at a click or all at once. Tools › Copper Balance sets each copper layer\'s share of copper beside the layer it faces across the stack, and brings the one that falls short up to its partner with a hatched pour.',
      'ActiveRoute routes the selected connections in one go on the layers you choose, optionally along a route guide you draw. For a whole board, Route › Auto Route › Export Specctra Design... writes it for Freerouting, and Import Specctra Session... brings its routes back.',
      'Design › Netlist › Load a Netlist brings a board to a netlist file from another tool, as an engineering change order. Tools › Calculators has the everyday sums (dividers, LED resistors, RC and LC, standard values) and the board\'s own: a track\'s width for a current by IPC-2221, a via, the spacing for a voltage and a track\'s impedance.'] },
  { id: 'reuse', h: 'Reuse: snippets, reuse blocks and device sheets', img: 'whats-new/26.245-reuse-board.webp', alt: 'A new project\'s board after Update PCB Document: a regulator with its two capacitors, placed and routed as on the board the reuse block was made from, and selected.',
    p: ['A snippet is a piece of a schematic or of a board kept under a name and placed again: select it, choose Tools › Convert › Create Snippet from selected objects, and it is in the Snippets panel with its picture, to be placed in any project. Snippets are schematic and board documents holding the piece alone (Name.SchDoc, Name.PcbDoc), kept in the browser or, in Chrome and Edge, in folders on disk.',
      'A reuse block is a circuit with its layout. Tools › Convert › Create Reuse Block from selected objects keeps the selected circuit with the components of its parts and their copper from the project\'s board. Placed on another schematic, it comes onto that board with Design › Update PCB Document as one line, Add Reuse Blocks: placed and routed as it was, under the new design\'s designators and nets.',
      'Device sheets, the ready-made sheets that many designs share, are placed from their folders and changed there: opened from the folder, edited and saved back, and the designs that use them follow.'] },
  { id: '3d', h: '3D and enclosures', img: 'whats-new/26.135-enclosure.webp', alt: 'The demo board\'s enclosure in the enclosure designer: a box with a lid, the board inside, the tools down the left and the box\'s settings on the right.',
    p: ['The board in 3D with STEP models, rigid-flex boards folded. A part placed from a library brings the STEP models of its bodies onto the board.',
      'For the mechanical side the board is written as STEP and STL, as glTF and VRML with the pictures of its two faces, and as an IDF pair. File › Export › 3D Picture gives a picture of the board with shadows, and File › Export › PDF3D a PDF with the board on its page as a 3D model, each component a part of it under its designator, for a reader that plays 3D in PDFs; a reader that does not shows a picture of the board.',
      'The enclosure designer makes a box for the board to be 3D printed: base and lid or two shells, press fit, snap catches or screws, standoffs, and openings found for the parts at the board\'s edge. It writes STL, 3MF and STEP.'] },
  { id: 'libraries', h: 'Libraries and the Component Builder', img: 'whats-new/26.281-builder.webp', alt: 'The Component Builder after reading a datasheet: a box of instructions for the footprint and one for the symbol, a table of the variants with tick boxes in the Footprint and Symbol columns, what will be sent, and one button that makes what is ticked. Beside it the page with the pin table.',
    p: ['Schematic symbols and PCB footprints, the Component Wizard and library reports. Database libraries read their Excel, CSV, Access or SQLite database in the browser. The IPC footprint wizard gives a footprint its package in 3D: the body, each lead, the balls of a BGA.',
      'The Component Builder makes a footprint and a symbol from a datasheet PDF: it reads the land pattern, measures it on the drawing and checks it against it, and lays out the pin table as a symbol. A long pin table is read a few pages at a time and what is still missing is said in numbers; a large part is drawn as a symbol in several parts, by function or as you ask. Say in your own words, before anything is made, what the footprint or the symbol should be, such as rounded pads, 100 mil pins or the supplies on the left: each request comes back as done, or with why it was not. It uses AI, which is off until you switch it on.'] },
  { id: 'outputs', h: 'Outputs and manufacturing', img: 'whats-new/26.089-draftsman.webp', alt: 'A Draftsman document for the demo board: assembly views, the fabrication view and the tables beside them.',
    p: ['Gerber, Gerber X2, ODB++ and IPC-2581, NC drill, pick and place, bills of materials, test points (IPC-D-356A), Smart PDF and Output Jobs. PDF files are written by the program itself, with text that can be searched and copied; sheets and boards also as SVG pictures. Gerber and drill files open in the CAM editor to be looked at and checked. A board\'s text is plotted as it is seen on the screen: TrueType text as its letters\' own outlines, filled, with inverted text and text frames.',
      'For the board house: Files For JLCPCB and Files For PCBWay write the Gerber and drill files as one zip, with the bill of materials and the placement list in the columns each house publishes. Tools › Panelise Board makes a panel of the board, held by tabs with mouse bites or parted by V-cuts, with rails, fiducials and tooling holes, to the figures the house publishes; every other row, column or board can lie the other way round.',
      'Ready to Order says whether a board can be sent off today. One press checks the schematic, the board against it, the routing, the design rules, what the house makes, the bill of materials, how the parts are turned and, when you ask for it, the suppliers\' stock; writes the house\'s files and reads them back, every hole and every pad; and answers in one list with a verdict.',
      'Part Rotations turns each part of the placement list from the zero its footprint was drawn at to the zero the assembly house counts from: pin 1 at the upper left, at the lower left, or as the part lies in its tape, as JLCPCB counts. Where it cannot tell, it says so and leaves the part as it is.',
      'For the bench: the interactive BOM, one HTML file that opens in any browser with no connection and shows where each line\'s parts sit on the board.',
      'Draftsman documents (.PCBDwf): fabrication and assembly drawings with board views, drill, layer stack and BOM tables and title blocks, opened, edited, printed and saved.'] },
  { id: 'import', h: 'Designs from other tools', img: 'whats-new/26.260-import-wizard.webp', alt: 'The Import Wizard over the demo board: CADSTAR Files chosen in the list of file types, and a schematic with its board ready to import.',
    p: ['File › Import Wizard brings in designs from KiCad, PADS, EasyEDA, OrCAD, Allegro, EAGLE, DipTrace, Proteus, LTspice, gEDA, P-CAD, CADSTAR, CircuitStudio, CircuitMaker and SOLIDWORKS PCB, and boards as IPC-2581. A schematic and its board become one project, with libraries of the parts and footprints they use, and the board\'s nets have the names they have on the sheets. What could not be taken as it was is named in the Messages panel.',
      'File › Export Wizard goes the other way: a project for KiCad, PADS, EasyEDA, EAGLE, DipTrace, or OrCAD and Allegro, or a board as a GenCAD file for test and assembly systems. <a href="../formats/">Formats</a> has every file type, and what comes back unchanged from a round trip.'] },
  { id: 'bom', h: 'BOM documents', img: 'whats-new/26.113-bom-supply.webp', alt: 'The demo project\'s BOM document grouped by comment and footprint for a quantity of 100, with suppliers, stock and prices.',
    p: ['ActiveBOM documents with part choices for each line: from the parts\' parameters, by hand, or searched for in a public copy of JLCPCB\'s parts list or at Digi-Key and Mouser, and with a key of your own at Farnell, Newark, element14, TME, Arrow and LCSC. Stock and price breaks where given, the cost for a production quantity, BOM checks and JLCPCB\'s assembly BOM. Prices are shown in the currency you choose, one of 31: Digi-Key gives its own prices in 26 of them, and the rest are converted at the European Central Bank\'s rates of the day and marked so.'] },
  { id: 'simulation', h: 'Simulation and signal integrity', img: 'whats-new/26.184-live.webp', alt: 'A 555 timer flashing an LED in Live Simulation: the wires coloured by voltage with dots moving along them, the LED lit, test points reading out on the sheet, the palette of parts as their symbols on the right, and the scope drawing the output and the timing capacitor along the bottom.',
    p: ['Live Simulation runs the schematic as a circuit while you draw it: the wires take the colour of their voltage, dots move with the current, monitors read out the voltage and current at any point you click, switches are thrown with a click, values are turned with a slider, and scopes side by side draw what you choose against time, as a spectrum or as the circuit\'s frequency response. A palette of 77 parts and sources, shown as their symbols and each set by a few plain values (a diode\'s forward voltage, a transistor\'s beta, a source\'s amplitude, offset and frequency), is there to sketch with, by mouse or by single keys; voltmeters, ammeters, lamps, LEDs and a seven-segment display read out on the sheet, and a speaker is played through the computer\'s sound; and 55 example circuits, from Ohm\'s law to a counter on a display and a 555 timer playing a tone, open ready to run. A part worked beyond its rating is ringed on the sheet, Solve for a value finds the value of a part that gives a reading you ask for, and a selection of a real design runs as a sketch of its own with its supplies given by their names.',
      'The full analyses are SPICE in the browser, on the same simulator: operating point, transient with Fourier, DC sweep, AC and transfer function analyses of the schematic, with the waveforms in SimView. A maker\'s model is taken as it comes: a model picked out of a library file of many (.lib), a power MOSFET as a VDMOS model with its gate charge and its body diode, and sources written with POLY. Its answers are measured against ngspice, analysis by analysis: the numbers are on the Measured page.',
      'Signal integrity screens every net for overshoot, undershoot, flight time and slope from the board\'s copper and layer stack, suggests terminations and tries them, and draws reflections and crosstalk as waveforms.'] },
  { id: 'analysis', h: 'Power, thermal and EMC analysis', img: 'whats-new/26.177-thermal.webp', alt: 'The demo board with the Thermal Analysis panel beside it: the board coloured by temperature, red at the regulator through yellow to blue-green at the far end, a read-out of the temperature beside the cursor, and the hottest place and the part\'s junction temperature under Results.',
    p: ['Power analysis works out a supply net at direct current from the board\'s copper: the voltage each load is left with, the current in every track, copper area and via, tracks and vias against IPC-2221, and the copper coloured by voltage drop or current density. Thermal analysis gives the temperature the board settles at from what each part dissipates, with junction temperatures and the warm-up over time.',
      'The EMC check finds where a signal\'s return current has no easy way back: tracks over gaps and splits in the copper under them, layer changes, supply pins with no capacitor near, ground copper far from a via. Set the Vias puts in the vias that are missing beside layer changes and in ground copper, where the design rules leave room. Supply impedance draws what a load sees against frequency with the capacitors and the planes, and estimates the noise a switching regulator conducts back. The field solver gives a track\'s impedance from its cross-section. All of them are estimates to design by, worked out in the browser.'] },
  { id: 'antenna', h: 'Antenna analysis', img: 'whats-new/26.180-antenna.webp', alt: 'A board with an inverted F antenna at its end and the Antenna Analysis panel beside it: the copper coloured by the current on it, red on the antenna and blue over the ground, and in the panel the impedance and S11 at 2450 MHz, the S11 chart with its dip at 2435 MHz, and the Smith chart.',
    p: ['An antenna drawn in the board\'s copper, such as an inverted F, a meander, a patch or a printed dipole, is worked out from the copper itself: Maxwell\'s equations are stepped in time through the board and the air round it. You pick the pad the antenna is fed at and its ground and give the frequency.',
      'The results are the impedance and S11 across the band, on a chart and on a Smith chart, the parts that would match it, the share of the power it radiates, its gain, and its pattern in three cuts and as a shape to turn. The current on the copper is laid over the board. The run uses the graphics card where the browser has one: a model the size of the example board\'s took 3 seconds on the graphics of an Intel Core Ultra 9 288V and 19 seconds on its processor. It is an estimate to design by: the parts, an enclosure and cables are not in the model.'] },
  { id: 'multiboard', h: 'Multi-board and harness design',
    p: ['Multi-board projects with their schematic of modules and connections, where every pin the boards share is listed with its nets and checked, and the boards\' assembly in 3D.',
      'Harness projects with wiring diagrams and layout drawings, and the wire list with each wire\'s ends, cable and length along the bundles.'] },
  { id: 'requirements', h: 'Requirements', img: 'whats-new/26.139-requirements.webp', alt: 'A requirements document in the demo project: requirements under sections, with their priority, status and verification.',
    p: ['A project\'s requirements under sections, each with its identifier, priority, status, source and verification, linked to parts, nets, sheets or the board. Checks against the design (layers, board size, part heights, cost, temperature, tracks, holes, rules) pass or fail as the design changes. Import and export with Excel and CSV.'] },
  { id: 'starter', h: 'The starter library', img: 'whats-new/26.215-starter.webp', alt: 'The Libraries panel beside a schematic with 10k 0603 typed in its search field: the resistor, the capacitor and the inductor are listed, the resistor is drawn in the preview, and the Place button names its value and its footprint.',
    p: ['A first design needs no library file. Konium Designer comes with 170 generic symbols, one for each kind of part (resistors, capacitors, diodes, transistors, amplifiers, regulators, gates, switches, headers and connectors), and 224 footprints of the standard packages, each part among them with its 3D body: chip sizes from 0201 to 2512, SOD, SOT, SOIC, TSSOP, QFP and QFN, DIP, TO-92 and TO-220, pin headers, JST XH and PH. A part is found by what you would say of it: "10k 0603" is the resistor, placed with that value and that footprint. Its value and its package are changed in its properties, and a package with its own order of pins says which pad each pin is on.',
      'Every footprint is drawn from a maker\'s own package drawing, named in its description, with lands by IPC-7351B or as the maker recommends. The footprints are published in the parts library by Konium Designer and stand there as any part does: Unverified until two people have compared a footprint with its sheet, Proven when a board built with it works. Until a footprint is confirmed, compare it with the datasheet of the part you will solder. The libraries are public domain (CC0 1.0).'] },
  { id: 'parts', h: 'The parts library', img: 'whats-new/26.210-parts.webp', alt: 'The Parts panel beside a schematic: a part number at the top, the shelf with one part, and the part\'s card with its maker, symbol, footprint and checks, and the Place and Publish buttons.',
    p: ['Type an exact manufacturer\'s part number and get the part: its schematic symbol, its footprint with a 3D body, and a record of its pins and of the datasheet it was read from. The world library is online at konium.app and filled by the people who use Konium Designer; taking a part needs no sign-in, and every part is given to the public domain (CC0 1.0), so it can be used in any design.',
      'A part nobody has made yet is built from its datasheet by the Component Builder and published with a sign-in by email. Each part says where it stands: Unverified as published, Confirmed when two other people have compared it with its datasheet, Proven when a board built with it works. Every part has a public page, and the library is a public Git repository that holds every revision. It is as large as what has been published to it: konium.app/parts lists the parts.'] },
  { id: 'diagrams', h: 'Diagrams', img: 'whats-new/26.123-diagrams.webp', alt: 'A diagram in the demo project, the Shapes panel open at its Electrical library.',
    p: ['Block diagrams, flowcharts and circuit sketches beside the design, with shape libraries (circuit symbols among them), connectors, layers and formatted labels. Blocks can link to the project\'s schematic sheets. .drawio and Visio (.vsdx) files open and save.'] },
  { id: 'vcs', h: 'Version control', img: 'whats-new/26.142-compare.webp', alt: 'Two versions of the demo board side by side, the differences coloured and listed below.',
    p: ['A project kept as a Git repository in its own folder, readable by any Git tool, and shared with a team: in Konium\'s store, sealed with the team\'s key before it leaves the browser, or on the team\'s own Git server. Commit, update, history, soft locks, and two versions of a schematic or board compared side by side.'] },
  { id: 'review', h: 'Sharing a design for review', img: 'whats-new/26.273-comments.webp', alt: 'A regulator board shared for review: numbered pins at the regulator, at a capacitor and on a track, and beside the board the Comments panel with what three people wrote.',
    p: ['File › Share for Review puts a project behind a link. Whoever has the link opens the design in a browser, with no account and nothing to install, looks at its sheets, its board and the board in 3D, and writes comments pinned to a part, a net or a place. They come in as numbered pins where they are meant; you answer them, mark them resolved and put a newer version behind the same link.',
      'The documents and the comments are sealed in the browser before they are sent, with a key that is only in the link, so konium.app keeps something it can\'t read. A link lasts 7, 30 or 90 days and can be stopped at any time. Whoever has the link has the files: it is for the people who should see the design, and for nobody else.'] },
  { id: 'scripting', h: 'Scripting', img: 'whats-new/26.146-scripts.webp', alt: 'The demo board with the Scripts panel beside it, a script that places a via fence along the selected tracks.',
    p: ['Short JavaScript scripts that work on the board, the footprint or the schematic sheet in front: parts placed by a rule and renumbered, stitching vias and tracks added, a parameter given to every part of a kind, reports and CSV files for manufacturers. Scripts run in a sandbox with no network, and every change they make is one step to undo. The command-line tool runs the same scripts with no window.'] },
  { id: 'addons', h: 'Add-ons: scripts, libraries and colour themes', img: 'whats-new/26.248-add-ons.webp', alt: 'The Add-ons panel beside the demo board: published scripts, component libraries and colour themes, and the card of the script chosen, Hole sizes in use.',
    p: ['Tools › Add-ons lists the scripts, component libraries and colour themes that people have published to the library, and installs them in the browser. A script\'s whole text is shown before it is installed, and it runs in the sandbox every script runs in: no network, no files, one Undo. A component library is looked into first, each symbol and footprint drawn. A colour theme shows its colours and is applied in one press.',
      'Yours go out from the same places: a script from the Scripts panel, a library or a theme from the Add-ons panel, signed in by email and given to the public domain. Published again, an add-on is a new revision, offered to those who have it; nothing updates by itself. Its publisher can take it out again. Each has a page at konium.app/parts/add-ons.',
      'Nobody checks an add-on but its author, and the program says so where it is installed. The first eight, five scripts and three colour themes, are Konium Designer\'s own.'] },
  { id: 'commandline', h: 'The command-line tool', img: 'whats-new/26.228-cli.webp', alt: 'What the command-line tool printed when it was run on the showcase project: the fabrication files it wrote, a board house\'s set, the rule check\'s result and a panel of the board.',
    p: ['Konium Designer without its window, for a script or a build server: one file, built from the same source as the program and run with Node. It writes a project\'s fabrication and assembly files, its PDFs and its Output Job\'s containers; runs the electrical and design rule checks and ends with a status a build can stop on; converts a design between the formats the program reads and writes; makes a panel of the board; and runs scripts.',
      'It takes a .PrjPcb project, a board or a sheet alone, or another tool\'s files, which are imported first. The file is on the Install page with its checksum.',
      'An AI agent of your own can use it as a skill or as an MCP server. It follows a pin over all sheets to what it is joined to, tells what changed between two versions, runs the checks, redraws a published schematic, and makes a board from the circuit blocks of Prompt to Gerbers. The tool makes no connections and reads only the folders you name. A <a href="../guides/ai-agent-altium/">guide</a> has the steps.'] },
  { id: 'builder', h: 'Prompt to Gerbers: from a description to a board', img: 'whats-new/26.278-design-board.webp', alt: 'The Prompt to Gerbers panel beside a board it made for the RP2040: the chip in the middle, a USB-C socket at the left, a row of labelled pins along the top and another along the bottom, and ground poured round the tracks. In the panel: 34 parts on two layers, every connection routed, nothing in the way of an order, and the button Write the Files.',
    p: ['Prompt to Gerbers takes what you want to build in your own words, asks up to three questions when something decides the design, and makes the schematic, the board and the board house\'s files in one run, in the project you choose. It stops where something is wrong, and says what.',
      'The model never draws and never reckons. It picks from forty-one circuits that were each drawn from its makers\' datasheets (supplies, a charger, three microcontrollers, CAN, RS-485, RS-232, sensors, motor drivers, memories and more) and says how they are joined. The program works out the values, adds up what every supply gives and takes, checks the pins of the microcontroller and draws the sheet. Every part says why it is there and, where a datasheet asks for it, in which section.',
      'The board is placed as the makers ask, routed on two layers, or on four where two are not enough, and checked as Ready to Order does it. No files are offered while a connection is open or a rule is broken. Seventeen examples work without any AI.',
      'A chip that none of them covers can become a circuit of your own. The model reads its datasheet and says what every pin is joined to, which parts stand about it and on which page it read that. The program looks for the quoted words on those pages, checks the circuit and draws it. You compare the two, and only then is it used.',
      'It is for boards that these circuits cover, and what they can\'t do is listed. It has nothing for mains voltage, and the model is told to refuse anything a life depends on. Read the sheet and the notes before you order: a design that passes every check can still be the wrong one for you.'] },
  { id: 'published', h: 'PDF to Schematic: a published schematic, redrawn', img: 'whats-new/27.004-scan.webp', alt: 'A scanned page, grey and a little askew, in the Original panel at the right, and the sheet redrawn from it at the left: the same parts, values and wires, straight and in the usual colours. The status bar counts the places to look at.',
    p: ['A chip maker\'s reference design, a board somebody published, an old drawing of your own of which only the print is left: PDF to Schematic makes a project of it. Every page chosen becomes a sheet, with the parts, pins, wires, net names, supplies, buses and sheet symbols where the page has them, and a library of the symbols as they are drawn. Colours and fonts are those of any other sheet here.',
      'A PDF that a schematic editor printed is read by its lines and its text. A scan or a picture is cleaned, put straight and followed line by line, and its words are read by a small network that is part of the program. Nothing is sent, and no AI service is asked. A page takes seconds, or some minutes where it is a dense scan.',
      'What it was unsure of is listed in Messages, each entry with its place: pins without numbers, names beside no wire, words that were hard to read and what else they may be. The Original panel shows the page beside the sheet and follows it.',
      'Tools › Find Footprints then offers what a drawing seldom says: a footprint for each part, by its number, by the package written beside it, or by the size you choose for chip parts, with the pins that would have no pad. What is a guess is never ticked for you.',
      'It is a reading, not the original design. Compare it with the page before you make a board from it, and mind the licence of what you redraw.'] },
  { id: 'layout', h: 'AI layout planning and routing', img: 'whats-new/26.195-smart-router.webp', alt: 'The Smart Router panel beside the example board it has routed by a plan: the classes in the order they were routed, each marked routed, and the result of the run.',
    p: ['The Layout Planner has the AI model you chose plan where a board\'s parts go: what belongs together, what sits at an edge, what must be close to which pin, each with its reason. A placer puts every part in its place by that plan and marks what was met.',
      'The Smart Router has the model plan the routing: net classes with their widths, layers, vias and order, the via, pours and differential pairs. The plan becomes the board\'s own classes and design rules, the autorouter carries it out, and the design rule check measures the result. The model is never asked for coordinates, every step can be undone, and Plan, Place and Route runs both with a stop at each stage.',
      'Routes can be free-flowing: the direct way at any angle, curved in arcs round the pads and vias they pass. It is a routing style for the autorouter, the Smart Router and routes placed by hand, and Route › Make Free-Flowing reshapes routes that are already there.',
      'The autorouter and the Smart Router look after the signals\' return paths: they go round gaps in the planes and pours, keep a signal over one net\'s copper, and set a via of the ground beside a layer change that needs one. When they are done, they say how many nets still run over gaps.',
      'A plan can ask for an impedance: the field solver works out the width that has it on each layer of the board\'s own stack, and a pair\'s gap where the width would be out of bounds, and the rules keep them layer by layer. Supplies come to a pin by way of the capacitor beside it, and the nets of a bus are made of one length once everything is routed.'] },
  { id: 'ai', h: 'AI tools', img: 'whats-new/26.089-ai-adviser.webp', alt: 'The Design Adviser panel beside the demo board, with its review of the board.',
    p: ['The Design Adviser reviews the schematic and the board before they are made, each part against its own datasheet. The Component Builder reads datasheets, and the Requirements Adviser reviews requirements.',
      'AI is off until you switch it on. You choose the Konium service (free within a daily allowance), your own key with OpenRouter or another provider, or a model on your own computer. What a job sends is shown before it goes.'] },
  { id: 'windows', h: 'Windows and the User Guide', img: 'whats-new/26.168-document-windows.webp', alt: 'Two Konium Designer windows side by side: the demo schematic on the left, the board on the right.',
    p: ['Window › Open In New Window puts a document in a second window, so the schematic can sit on one monitor and the board on the other, with one undo and clipboard and cross-probing between them.',
      'Help › User Guide has seven chapters with pictures, from getting started to file formats. F1 opens it at the section for what you are doing.'] },
];

function features(d) {
  const rel = '../';
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>Features</h1>
      <p class="lead">What Konium Designer does. The pictures are of Konium's own sample projects.</p>
      <p class="toc">${FEATURES.map((f) => `<a href="#${f.id}">${esc(f.h)}</a>`).join('')}</p>
    </div></section>
${FEATURES.map((f, i) => `    <section id="${f.id}" class="feature"><div class="wrap ${f.img ? `split${i % 2 ? ' reverse' : ''}` : 'narrow'}">
      <div>
        <h2>${esc(f.h)}</h2>
        ${f.p.map((t) => `<p>${esc(t)}</p>`).join('\n        ')}
      </div>
      ${f.img ? shot(rel, f.img, f.alt, '', d.size, '', i === 0) : ''}
    </div></section>`).join('\n')}
`;
  return layout({ page: PAGES[1], depth: 1, body, title: 'Features: Konium Designer', description: 'Schematic capture, PCB layout, 3D and enclosures, libraries, manufacturing outputs, BOMs, simulation, signal integrity, power, thermal, EMC and antenna analysis, multi-board and harness design, requirements, diagrams, version control and scripting in Konium Designer.' });
}

/* ─── Formats ──────────────────────────────────────────────────────────────────────── */

/** Other design tools: what Konium Designer reads, what it writes, and what comes back. */
export const TOOLS = [
  ['KiCad', 'Version 6 and later: projects, schematics, boards and libraries', 'Files for KiCad 8 and later, for KiCad 7 or for KiCad 6', 'Unchanged objects come back setting for setting, with their identifiers. A project of yours that goes to KiCad can take itself along (Way back in the Export Wizard): what is changed in KiCad comes back into it, and all else is as it was.'],
  ['PADS', 'PADS Logic and PADS Layout ASCII files', 'PADS ASCII files', 'Unchanged, the file PADS wrote, byte for byte. Changed, that file with the changes written in (parts moved, nets rerouted, texts, drawings, copper and pours), in its own units and format version.'],
  ['EasyEDA', 'Standard and Pro projects and libraries', 'Standard source files, or a Pro project (.epro)', 'Read back in, a Pro export keeps every part, net, pad, via, pour and routed length. Not yet tried in EasyEDA Pro itself.'],
  ['OrCAD Capture', 'Designs and libraries (.dsn, .olb)', 'ASCII files that Cadence\'s translators read', 'Unchanged, the file Capture wrote, byte for byte.'],
  ['Allegro and OrCAD PCB Editor', 'Boards (.brd)', 'ASCII files that Cadence\'s translators read', 'Unchanged, the file Allegro wrote, byte for byte.'],
  ['EAGLE', 'Version 6 and later: schematics, boards and libraries (.sch, .brd, .lbr)', 'Files for EAGLE 9 and Fusion, or for EAGLE 6 and 7', 'Unchanged, the files EAGLE wrote, byte for byte. A board with parts moved or nets rerouted is EAGLE\'s own file with those changes written in.'],
  ['DipTrace', 'XML files: schematics (.dchxml), boards (.dipxml), component and pattern libraries', 'DipTrace XML files', 'Unchanged, the files DipTrace wrote, byte for byte. Read back in, an export keeps every net, part, pad, via, pour and routed length. Not yet tried in DipTrace itself.'],
  ['Proteus', 'Projects of Proteus 8 and 9 (.pdsprj), Proteus 7 schematics (.dsn), boards alone (.lyt), libraries of devices and packages (.lib)', '', ''],
  ['LTspice', 'Schematics of LTspice IV and later (.asc) with their simulation set-up, and symbols (.asy)', '', ''],
  ['gEDA and Lepton EDA', 'Schematics and symbols (.sch, .sym), and the boards and footprints of gEDA PCB and pcb-rnd (.pcb, .fp)', '', ''],
  ['P-CAD', 'Schematics, boards and libraries (.sch, .pcb, .lib, .lia), as P-CAD 2004 saves them or as ASCII', '', ''],
  ['CADSTAR', 'Archives of schematics (.csa) and boards (.cpa), and libraries (.lib)', '', ''],
  ['CircuitStudio, CircuitMaker and SOLIDWORKS PCB', 'Projects with their boards (.CSPcbDoc, .CMPcbDoc, .SWPcbDoc), which open in place', 'The board as a .PcbDoc beside the original', ''],
  ['Fabmaster', 'The text files Allegro and OrCAD PCB Editor write of a board for test and assembly programs (.txt, .fab)', '', ''],
  ['GenCAD', '', 'The board as a GenCAD 1.4 file (.cad), for in-circuit test, inspection and assembly systems', 'Not yet tried in a test or assembly system itself.'],
  ['IPC-2581', 'Revisions A to C: the board with its layers, stack-up, parts, nets and copper, and its footprints', 'IPC-2581 files (a fabrication output)', ''],
  ['Specctra autorouters (Freerouting)', 'Sessions (.ses): the router\'s routes', 'Designs (.dsn)', 'Each pin goes where Freerouting\'s own code places it. A full round through Freerouting has yet to be tried.'],
  ['EDIF', 'EDIF 2 0 0 schematics and netlists (.edf, .edn, .edif, .eds) from OrCAD, Mentor xDX Designer, Cadence, FPGA tools and others', 'The schematics as one EDIF 2 0 0 file (.edf)', ''],
  ['Protel boards of the 1990s', 'Boards saved as Protel PCB 2.8 ASCII (.pcb), and PCB 5.0 binary boards. The binary boards before those (PCB 3.0 and 4.0), binary schematics and .ddb design databases are not read: save them from Altium Designer as .PcbDoc and .SchDoc first', 'Saved as .PcbDoc', ''],
  ['Netlists', 'Onto a board (Design › Netlist › Load a Netlist): Protel, Tango, PADS, Telesis, KiCad, P-CAD, MultiWire and EDIF netlists', 'Of a project or a sheet: the Protel netlist (.NET), EDIF for PCB, P-CAD and MultiWire', 'Each of the four comes back as written.'],
];

function formats(d) {
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>Formats and round trips</h1>
      <p class="lead">Konium Designer works in Altium Designer's file formats. Designs from other tools come in through File › Import Wizard as projects in those formats, and go out through File › Export Wizard. What comes back from a round trip is <a href="../measured/#round-trips">measured</a>.</p>
    </div></section>

    <section><div class="wrap narrow">
      <h2>Its own files</h2>
      <p>Opened, edited and saved as they are:</p>
      <ul class="ticks cols">
        <li>Projects: .PrjPcb</li>
        <li>Schematics: .SchDoc</li>
        <li>PCBs: .PcbDoc</li>
        <li>Libraries: .SchLib, .PcbLib</li>
        <li>Integrated libraries: .IntLib (read)</li>
        <li>Database libraries: .DbLib, .DbLink</li>
        <li>Output Jobs: .OutJob</li>
        <li>Draftsman documents: .PCBDwf</li>
        <li>BOM documents: .BomDoc</li>
        <li>Multi-board: .PrjMbd, .MbsDoc, .MbaDoc</li>
        <li>Harness: .PrjHar, .WirDoc, .LdrDoc</li>
      </ul>
    </div></section>

    <section><div class="wrap">
      <h2 class="narrow-h">Other design tools</h2>
      <div class="table-wrap"><table class="formats">
        <thead><tr><th scope="col">Tool</th><th scope="col">Reads</th><th scope="col">Writes</th><th scope="col">Read and written back</th></tr></thead>
        <tbody>
${TOOLS.map(([t, r, w, n]) => `          <tr><th scope="row">${esc(t)}</th><td>${esc(r) || '<span class="muted">No</span>'}</td><td>${esc(w) || '<span class="muted">No</span>'}</td><td>${esc(n)}</td></tr>`).join('\n')}
        </tbody>
      </table></div>
      <p class="narrow-p muted">"Not yet tried" means the files have been checked by reading them back into Konium Designer and against the tool's own format, but not yet by opening them in that tool.</p>
    </div></section>

    <section><div class="wrap narrow">
      <h2>Manufacturing and other files</h2>
      <div class="table-wrap"><table class="plain">
        <tbody>
          <tr><th scope="row">Fabrication</th><td>Gerber, Gerber X2, ODB++, IPC-2581, NC drill, test points (IPC-D-356A, text, CSV)</td></tr>
          <tr><th scope="row">Assembly</th><td>Pick and place, GenCAD, bills of materials, JLCPCB assembly BOM, Smart PDF, Draftsman drawings</td></tr>
          <tr><th scope="row">Pictures</th><td>Schematics and boards as SVG files at their real size; the board in 3D as PNG</td></tr>
          <tr><th scope="row">3D</th><td>STEP models read and placed; boards written as STEP, STL, glTF, VRML, IDF and 3D PDF (U3D); enclosures as STL, 3MF and STEP</td></tr>
          <tr><th scope="row">Simulation</th><td>SPICE netlists (.nsx, .cir), models and subcircuits (.mdl, .ckt), results (.sdf)</td></tr>
          <tr><th scope="row">Diagrams</th><td>.DgmDoc (Konium Designer's own); .drawio and Visio .vsdx opened and saved; PNG and SVG export</td></tr>
          <tr><th scope="row">Requirements</th><td>.ReqDoc (Konium Designer's own); Excel and CSV in and out; the compliance report as HTML</td></tr>
        </tbody>
      </table></div>
    </div></section>
`;
  return layout({ page: PAGES[2], depth: 1, body, title: 'Formats and round trips: Konium Designer', description: '.PrjPcb, .SchDoc and .PcbDoc files opened and saved as they are; KiCad, EAGLE, Proteus, LTspice, P-CAD, CADSTAR, PADS, OrCAD, Allegro and more read or written, and what comes back unchanged.' });
}

/* ─── Download ─────────────────────────────────────────────────────────────────────── */

function download(d) {
  const file = `Konium-${d.version}.html`;
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>Install and download</h1>
      <p class="lead">Konium Designer runs on your computer. Install it as an app, or keep it as one file; you can also try it in a browser tab. It is the same program each way, and your projects stay on your computer.</p>
    </div></section>

    <section id="install"><div class="wrap narrow">
      <h2>As an app</h2>
      <p>Installed, Konium Designer has a window of its own, starts from the Start menu, apps menu or dock, and opens .PrjPcb, .SchDoc, .PcbDoc, library and STEP files from your computer. It works offline and takes new versions by itself.</p>
      <p class="actions"><a class="btn primary install" href="../app/?install">Install Konium Designer</a></p>
      <p>The button asks your browser to install it, or opens Konium Designer with its install window. You can also use the browser's own Install:</p>
      <ul class="ticks">
        <li>Chrome: the install icon at the right of the address bar, or the ⋮ menu › Cast, save and share › Install page as app.</li>
        <li>Edge: the install icon in the address bar, or the ⋯ menu › Apps › Install this site as an app.</li>
      </ul>
    </div></section>

    <section id="file" class="band"><div class="wrap narrow">
      <h2>As one file</h2>
      <p>The whole program in one HTML file. Keep it anywhere, open it in Chrome or Edge, and it runs with no internet. It never changes by itself; when you are online and a newer version is out, it says so.</p>
      <p class="actions"><a class="btn" href="../app/index.html" download="${esc(file)}">Download ${esc(file)}</a></p>
      <p class="fine">${esc(d.mb)} MB. Version ${esc(d.version)}.</p>
      <h3>Check the file</h3>
      <p>Its SHA-256 checksum:</p>
      <p><code class="hash">${esc(d.sha256)}</code></p>
      <div class="table-wrap"><table class="plain">
        <tbody>
          <tr><th scope="row">Windows (PowerShell)</th><td><code>Get-FileHash ${esc(file)}</code></td></tr>
          <tr><th scope="row">macOS</th><td><code>shasum -a 256 ${esc(file)}</code></td></tr>
          <tr><th scope="row">Linux</th><td><code>sha256sum ${esc(file)}</code></td></tr>
        </tbody>
      </table></div>
      <p>The checksum of each public release is also on the <a href="../whats-new/">What's New</a> page.</p>
    </div></section>
${d.cli ? `
    <section id="cli"><div class="wrap narrow">
      <h2>The command-line tool</h2>
      <p>Konium Designer without its window, for a script or a build server. It writes a project's fabrication files and PDFs, runs the electrical and design rule checks, converts between formats, makes a panel of the board and runs scripts. It is one file, built from the same source as the program, and runs with Node 22 or later on Windows, macOS and Linux.</p>
      <p class="actions"><a class="btn" href="konium-cli.mjs" download="konium-cli.mjs">Download konium-cli.mjs</a></p>
      <p class="fine">${esc(d.cli.mb)} MB. Version ${esc(d.version)}.</p>
      <div class="table-wrap"><table class="plain">
        <tbody>
          <tr><th scope="row">A project's fabrication files</th><td><code>node konium-cli.mjs outputs Board.PrjPcb</code></td></tr>
          <tr><th scope="row">A board house's files</th><td><code>node konium-cli.mjs outputs Board.PrjPcb jlcpcb</code></td></tr>
          <tr><th scope="row">The design rule check</th><td><code>node konium-cli.mjs drc Board.PrjPcb</code></td></tr>
          <tr><th scope="row">A panel of the board</th><td><code>node konium-cli.mjs panel Board.PrjPcb jlcpcb</code></td></tr>
          <tr><th scope="row">What a pin is joined to</th><td><code>node konium-cli.mjs trace Board.PrjPcb U3.PA9</code></td></tr>
          <tr><th scope="row">What changed since the last version</th><td><code>node konium-cli.mjs compare Old.PrjPcb New.PrjPcb</code></td></tr>
          <tr><th scope="row">A skill for your AI agent</th><td><code>node konium-cli.mjs skill &lt;folder&gt;</code></td></tr>
          <tr><th scope="row">Everything it does</th><td><code>node konium-cli.mjs --help</code></td></tr>
        </tbody>
      </table></div>
      <p>Its SHA-256 checksum:</p>
      <p><code class="hash">${esc(d.cli.sha256)}</code></p>
    </div></section>
` : ''}
    <section id="tab"><div class="wrap narrow">
      <h2>In a browser tab</h2>
      <p>To try it first, open <a href="../app/">konium.app/app</a>. Nothing is installed. The browser keeps a copy of the program, so after the first visit it also opens without a connection, and it takes each new version when online.</p>
    </div></section>

    <section id="browsers"><div class="wrap narrow">
      <h2>Browsers</h2>
      <p>Chrome and Edge on Windows, macOS and Linux give the full experience: Konium Designer opens a project's folder, saves files back where they came from and keeps its recent lists. In other browsers you choose a project's whole folder to open it, and saving downloads the file.</p>
    </div></section>

    <section id="moved"><div class="wrap narrow">
      <h2>If you used konium.app before</h2>
      <p>Konium Designer used to open at konium.app itself and is now at konium.app/app. An installed app moves there by itself. Your settings, recent projects and local history are kept by the browser for konium.app, so the app at its new address has them.</p>
    </div></section>
`;

  return layout({ page: PAGES[3], depth: 1, body, title: 'Install and download: Konium Designer', description: `Konium Designer ${d.version}: install it as an app from Chrome or Edge, download it as one HTML file with its SHA-256 checksum, or try it in a browser tab. Works offline. The command-line tool for build servers is here too.` });
}

/* ─── What's New ───────────────────────────────────────────────────────────────────── */

function whatsNew(d) {
  const rel = '../';
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>What's New</h1>
      <p class="lead">Every public release, the newest first. Each entry covers everything since the release before it. The same log is on the Home page inside Konium Designer.</p>
    </div></section>
${d.releases.map((r) => `    <section class="release" id="v${esc(r.version)}"><div class="wrap narrow">
      <h2><span class="ver">${esc(r.version)}</span> ${esc(r.title)}</h2>
      ${r.sha256 ? `<p class="fine">SHA-256 of Konium-${esc(r.version)}.html: <code class="hash">${esc(r.sha256)}</code></p>` : ''}
      <ul class="items">
${r.items.map((i) => `        <li><p>${esc(i.text)}</p>${i.image && !/^https?:/i.test(i.image) ? shot(rel, i.image, i.alt || '', '', d.size) : ''}</li>`).join('\n')}
      </ul>
    </div></section>`).join('\n')}
`;
  return layout({ page: PAGES[4], depth: 1, body, title: "What's New: Konium Designer", description: `Konium Designer's release log, from ${d.releases.at(-1)?.version ?? ''} to ${d.releases[0]?.version ?? ''}: what each public release added, with pictures and checksums.` });
}

/* ─── FAQ ──────────────────────────────────────────────────────────────────────────── */

/** Every connection Konium Designer can make: the User Guide's table (Reference › Network connections), word for word but its markup. */
export const CONNECTIONS = [
  ['Updates', 'A little after starting, then every few hours.', 'konium.app', 'A request for the version number, without cookies or referrer. Nothing about you or your files.', "Untick Check konium.app for updates and What's New."],
  ["What's New", 'When the Home page shows it.', 'konium.app', 'A request for the release log and its pictures.', 'The same switch.'],
  ['Donation note', 'Only on the rare start that asks for a donation.', 'konium.app', "A request for the day's wording of the ask. konium.app has it written once a day by a small AI model through OpenRouter, from fixed facts: nothing about you or your files goes to either.", 'Offline on (the ask then keeps its own words).'],
  ['Visit count', 'Only at konium.app itself; never in a downloaded copy, nor when a link to a shared design is opened.', "cloud.umami.is (Umami, which counts the website's visits)", 'The page visited, with no cookies and nothing that identifies you.', 'The same switch.'],
  ['Offline files', 'A copy at konium.app, or installed from it: when it is loaded, and about once a day when the browser itself looks for newer offline files.', 'konium.app', "A request for a newer version of Konium Designer's offline files.", "The same switch keeps the version you have. The browser's own daily look cannot be switched off from a page; a downloaded copy has none."],
  ['AI jobs: Konium service', "Only when you start a job, and when an AI tool's panel or Preferences › System › AI asks the service for its models and today's allowance.", 'konium.app, then OpenRouter (openrouter.ai), then the company OpenRouter has run the chosen model: its maker (Anthropic, Google, OpenAI) or a host of it.', 'What the job needs (a datasheet, the design as text, or your description of a board), shown before it goes. konium.app keeps nothing of your design and counts your IP address only as a salted hash, for the daily allowance; companies that train on what they are sent are left out.', 'Choose Off on Preferences › System › AI (the default).'],
  ['AI jobs: your own key', "Only when you start a job, when an AI tool's panel asks for the models and their prices, and when you press Load Models or Test on Preferences › System › AI.", 'Straight from your browser, not through konium.app: OpenRouter (openrouter.ai), which passes the job to the company that runs the model; or the address you gave for another provider (api.openai.com, for one).', 'The same, with your key. The key is kept in this browser only and goes nowhere else.', 'The same.'],
  ['AI jobs: a local model', 'The same.', 'The address you gave: a model server on your computer or your network.', 'The same. Nothing leaves your computer or network.', 'The same.'],
  ['Datasheets for the AI tools', "When an AI tool looks for a part's datasheet on the web, and when it fetches one.", 'Looking for it is an AI job (the rows above) with a web search that OpenRouter makes. Fetching it: konium.app, then the website the datasheet is on.', "To look for it: the part number, its maker and its description. To fetch it: the datasheet's address and the part number.", 'AI Off, or give the datasheet as a file.'],
  ['Shared AI results', 'With Konium service, when you accept what was read from a datasheet that came from the web (never one opened from your computer).', 'konium.app', "What was read and accepted, kept by the datasheet's fingerprint for the next person. Nothing of your design.", 'Untick Share what I accept, and use what others accepted.'],
  ['Supplier data: JLCPCB', "When you look parts up in JLCPCB's list in a BOM document or update their supplier data, and when you press Ask for stock in Ready to Order.", "jlcsearch.tscircuit.com: a public copy of JLCPCB's parts list kept by tscircuit, not JLCPCB itself.", 'The part number or value searched for.', "Don't search."],
  ['Supplier data: Digi-Key and Mouser', "When you search Digi-Key or Mouser in a BOM document or update their parts' supplier data, and when you press Ask for stock in Ready to Order.", 'konium.app, then Digi-Key (api.digikey.com) or Mouser (api.mouser.com).', 'The part number or words searched for, and the currency to give Digi-Key\'s prices in; Digi-Key or Mouser gets only those, from konium.app. Answers are kept a day; your IP address is counted only as a salted hash, for the daily limit.', "Don't search."],
  ['Supplier data: with your own key', 'When you search a supplier in a BOM document, update its parts\' supplier data or press Ask for stock in Ready to Order, after giving a key of your own for it, and when you press Keep and Test on Preferences › Data Management › Suppliers.', 'konium.app, which passes it on, then that supplier: Digi-Key (api.digikey.com), Mouser (api.mouser.com), Farnell, Newark and element14 (api.element14.com), TME (api.tme.eu), Arrow (api.arrow.com) or LCSC (ips.lcsc.com).', 'The part number or words searched for, the currency for the prices, and your key for that supplier. konium.app keeps neither the key nor the answer; your IP address is counted only as a salted hash, for a daily limit.', 'Give no key, or press Forget there.'],
  ['Exchange rates', "When a BOM document has a price that its supplier gives in another currency than the document's, at most twice a day.", "konium.app, which reads them from the European Central Bank's website (www.ecb.europa.eu).", "A request for the day's rates. Nothing about you, the parts or the prices.", "Set the document's Currency to the one the prices are in, or network activity off (the last rates are kept)."],
  ["World parts library", "When you look a part number up in the world library (Tools › Parts), when you open its Publish window (which asks whether the library is there, and who is signed in), when you sign in, when you publish or review a part, and when you show or use a company's library (Company Library, in Tools › Parts).", "konium.app, then the library's public repository at GitHub (github.com). The sign-in link is mailed to you by Cloudflare's mail service, which konium.app runs on. A company's own parts are kept by the service itself, in no repository; whether a company's domain carries its record is asked of a public DNS resolver (cloudflare-dns.com) by the service.", "Looking up: the part number (a number the library does not have is counted, without who asked for it). Signing in: your email address, kept by the service to sign you in and to reach you about your parts, and never published. Publishing: the part (its record, its symbol and its footprint; of the datasheet only its link and its fingerprint), the name you chose to show, and this copy's version. A company's library: the company's domain, the addresses you let in or put out, and the parts you publish to it, which only its members can fetch. Nothing of your designs.", "Don't look a part up, sign in or publish; the library is asked nothing until you press."],
  ["Add-ons", "When the Add-ons panel is shown (Tools › Add-ons), which reads the library's list; when you choose a colour theme there, read a script through or look inside a component library, which fetches it; and when you publish one of yours, signed in as for a part.", "konium.app, then the library's public repository at GitHub (github.com).", "Reading and installing: the name of the add-on asked for. Publishing: the script's text, the component library's files or the theme's colours, its name, the line you wrote about it, the name you chose to show, and this copy's version. Nothing of your designs.", "Keep the Add-ons panel closed: the library is asked for its list only while it is shown."],
  ['Bug reports and messages', 'When you press Send.', "konium.app, then the author's mailbox. A bug report is also filed in the author's private repository at GitHub (github.com), where the author and the AI assistant that helps build Konium Designer (Claude, by Anthropic) read it. A message to the author is mailed only.", 'What you write and attach, and the diagnostics if Include diagnostics is ticked.', "Don't send. A report written offline waits in the browser and goes once it can."],
  ['Version control', 'For a project under version control: when you commit, update or open it, and every few minutes while it is open.', "Konium's store at konium.app (kept in Cloudflare's storage), or your team's own Git server (GitHub, GitLab, Bitbucket or your own) through the relay at konium.app/api/git unless you change it.", "To the store: the project's versions, sealed with your team's key first (konium.app never has the key). To your own server: what Git sends, with your sign-in; the relay passes it on and keeps nothing.", 'On Preferences › Data Management › Version Control: Look for them every 0 minutes checks only when you update; Reached through can go straight to a server that allows it, or through another relay.'],
  ['Share for review', 'When you share a design (File › Share for Review), replace, extend or stop a share, or open a link you were given; and, while the Comments panel shows such a design, every half minute and when you write a comment.', 'Konium\'s store at konium.app (kept in Cloudflare\'s storage), and from there whoever has the link.', 'The documents you ticked and the comments, sealed first with the key in the link (konium.app never has the key), and until when to keep them. Your IP address is counted only as a salted hash, for the daily limits.', 'Don\'t share, and open no such link; close the Comments panel. A share of yours is stopped under File › Share for Review, on its Links tab.'],
  ['Download', 'When you click Download Konium-<version>.html in Help › Get Konium Designer on This Computer... (in a browser tab).', 'The site the page came from (konium.app).', 'A request for the page itself, to save as one file.', 'Network activity off saves the copy the browser keeps for offline use, if there is one.'],
  ['Links you click', "When you click a link that leads out of Konium Designer: Chip in... in Help › Support Konium Designer or on the donation ask, a part's page in a BOM document, a datasheet's address, a board house's page in Design › Fab-House Profile, the Gydel icon beside the menus, Source Code in Help › About, a page of the website, a link in one of your own documents.", "Your browser opens the page in a new tab: ko-fi.com (donations, paid to Ko-fi there), lcsc.com and the Digi-Key and Mouser websites (parts), the datasheet's website, the board house's website, gydel.games, github.com (the source code), konium.app, or wherever your document's link leads.", 'Nothing from Konium Designer. The website sees a visit from your browser, as from any link.', "Don't click. Network activity off does not stop these: the click is yours."],
];

export const FAQ = [
  // The three that are asked with an edge: answered with one. The rest of the page only informs.
  { id: 'ai-slop', blunt: true, q: 'Is this "AI slop"?',
    a: ['<strong>Yes, AI wrote this code.</strong> If that alone settles your opinion, stop reading here: nothing below will change a mind made up before the evidence. An opinion formed before trying something is not a review, it is a reflex.',
      `For everyone else, the evidence. An electronics engineer directs the work and decides what ships; the AI writes the code. Every build has to pass more than 2,000 automated tests and more than 800 checks made in a real browser before it goes out. What it does is <a href="../measured/">measured and published</a>: its speed on boards of up to 200,000 objects, what comes back from a round trip, and its simulator's answers beside ngspice's. ${out(SOURCE, 'The source is public')}, tests and measuring included, so none of this has to be taken on trust. Bug reports are read every day, and their fixes go into the next builds.`,
      'Try it, break it, <a href="../support/">report it</a>.'] },
  { id: 'kicad', blunt: true, q: "What does it do that KiCad doesn't?",
    a: [`It works on Altium Designer's files as they are. It opens a .PrjPcb with its .SchDoc and .PcbDoc files, you edit them with the menus and keys you already know, and it saves them back as the same files. KiCad ${out(SOURCES.kicadProject, 'imports an Altium Designer project')} into its own format, and the ${out(SOURCES.kicadPcb, "outputs its PCB editor's manual lists")} are fabrication and exchange files (Gerber, drill, IPC-2581, ODB++, STEP and the like), with no Altium Designer format among them. If the people you work with send .PcbDoc and expect .PcbDoc back, that is the whole difference.`,
      `It needs no installing: one file in a browser tab, working offline. KiCad is ${out(SOURCES.kicadProject, 'a desktop program')} for Windows, Linux and macOS.`,
      `And it has built in what the ${out(SOURCES.kicadPcb, "KiCad PCB editor's manual")} has no chapter for: an autorouter (that manual covers interactive routing, and Specctra files to and from an outside autorouter), analysis of a supply's voltage drop, of the board's temperature and of its supply impedance, EMC checks, antenna analysis, and an enclosure designer for the board.`,
      `If KiCad already does what you need, keep using it. Konium Designer is not out to replace it: it is for the desk where the files are Altium Designer's. Checked against KiCad 10's documentation in ${CHECKED}.`] },
  { id: 'free-eda', blunt: true, q: 'There are free EDA tools already. Why another?',
    a: [`Because those are built round file formats of their own: hand them an Altium Designer project and they convert it. KiCad imports it (the answer above). EasyEDA Pro ${out(SOURCES.easyedaImport, 'imports Altium Designer files saved as ASCII')}, and its documentation says binary files are not supported for the time being; ${out(SOURCES.easyedaExport, 'its export writes ASCII files')} without the board's rules or its copper pours, and advises against exporting and importing back repeatedly, because detail is lost. Konium Designer converts nothing: the Altium Designer file is the file it works on.`,
      `So it competes with neither. If your designs live in KiCad or EasyEDA, stay there; Konium Designer <a href="../formats/">reads and writes their files</a> for the day a design has to cross over. If the designs you are sent, or your own archive, are Altium Designer files, and you want to open, change and return them on any computer with Chrome or Edge and without an Altium Designer licence, this is the tool for that. Checked against EasyEDA Pro's documentation in ${CHECKED}.`] },
  { id: 'online', q: 'Does Konium Designer only work online?',
    a: ['No. It runs in your browser, on your computer, and works without a connection. Opened at <a href="../app/">konium.app/app</a> once, it opens offline afterwards; installed as an app, it works offline; downloaded as one HTML file, it never needs the internet. konium.app is where it comes from, and where its optional services are (the AI tools, part searches, bug reports).'] },
  { id: 'build-server', q: 'Can it make my fabrication files on a build server?',
    a: ['Yes. The command-line tool is Konium Designer without its window: one file run with Node that writes a project\'s Gerber, drill, placement and BOM files, its PDFs and its Output Job\'s containers, runs the electrical and design rule checks and ends with a status a build can stop on. It reads the same .PrjPcb, .SchDoc and .PcbDoc files, and other tools\' files as the program imports them. It is on the <a href="../download/#cli">Install page</a>.'] },
  { id: 'agents', q: 'Can my own AI agent work with my designs?',
    a: ['Yes, through the command-line tool, as a skill or as an MCP server. The agent can follow nets, list parts, compare two versions, run the checks and make a board from the circuit blocks of Prompt to Gerbers. It is your agent with its own account: the tool makes no connections, reads only the folders you name, and writes only into a folder you give it for that. What the agent reads of a design goes to whoever runs its model, so choose the agent accordingly.', 'It can be wrong. The tool says what is drawn, and the agent says what it makes of that. The <a href="../guides/ai-agent-altium/">guide</a> has the steps.'] },
  { id: 'pdf-schematic', q: 'Can it turn a PDF of a schematic into a real one?',
    a: ['Yes. PDF to Schematic redraws the pages as the sheets of a project, with real parts, wires and net names and a library of the symbols. It runs on your computer and asks no AI service.',
      'How far to trust it depends on the page. Konium Designer\'s own eighteen example designs, printed to PDF and read back, come back as the same circuit, all but two pins of one of them whose numbers the print hides. The same designs printed on A4 and scanned in colour at 300 dots to the inch come back with 98% of their pins, and about nine in ten on the right net; scanned in grey, with 97% and about 86%. A good start, and work left to do. Drawings made by hand are not read. Whatever the source, go through the list of doubtful places and compare each sheet with its page before you order a board.'] },
  { id: 'ai-layout', q: 'Does the AI lay out my board for me?',
    a: ['It plans, and tools you can check carry the plans out. The Layout Planner asks the model you chose where the parts should go and why; a placer then places them and shows what the plan asked against what was met. The Smart Router asks the model how the nets should be routed (widths, layers, order, pours); the plan becomes ordinary net classes and design rules, the autorouter routes by them, and the design rule check measures the result. The model never gives coordinates and every step can be undone. How good a plan is depends on the model, so read it before you carry it out.'] },
  { id: 'ai-design', q: 'Can it design a whole board from a description?',
    a: ['Yes, as long as its circuits cover it. Prompt to Gerbers has the model you chose pick from forty-one circuits drawn from datasheets and say how they are joined; the program works out the values, checks the supplies, the pins and the buses, draws the schematic, places and routes the board, and writes the board house\'s files when every check passes. What the circuits can\'t do is said and left to you.',
      'What it isn\'t: an engineer. The model can misread what you mean, so read the schematic and the list of what was assumed. The boards are checked by the design rules and by reading the files back, not by building them: order a few, and measure them.'] },
  { id: 'files', q: 'Where are my files kept?',
    a: ['On your computer. Konium Designer opens projects from your disk and saves them back there, in the same formats. Nothing is uploaded unless you send it yourself: a bug report, an AI job, a design you share for review, or a project you share through version control.'] },
  { id: 'connections', q: 'What does it connect to?',
    a: ['Only for the things below; your files are never sent anywhere by themselves. To names every party what goes reaches, in order: the address your browser asks, then whoever that passes it on to. Help › About lists the connections too, each marked as allowed or stopped. To switch them all off, untick Allow Konium Designer to use network activity in Preferences › System › Network Activity (Offline): the browser itself then refuses every connection the page tries.', "konium.app's own services (AI, parts, reports and version control) run on Cloudflare, which also carries the requests to this website."], table: true },
  { id: 'ai', q: 'Does it use AI?',
    a: ['Only if you switch it on, in Preferences › System › AI. It is off to begin with, and then nothing is sent anywhere. With it on, you choose where jobs go: the Konium service (free within a daily allowance; it passes jobs to the chosen model through OpenRouter and excludes providers that train on what they are sent), your own key, or a model on your own computer, where nothing leaves it. Each job shows what it will send before it goes.'] },
  { id: 'cost', q: 'Is it really free? Do I need an account?',
    a: ['It is free: all of the program, for any use, work included, with no account, no licence key, no trial period and no adverts. Its source is open. It is supported by donations, which help pay for the AI service.',
      `Two things "free" does not cover. The AI tools are optional: Konium's own AI service is free within a daily allowance (${AI_TOKENS} job tokens for each user, and a daily budget for the whole service) and stops until the next day when that is used up, while your own key is charged by your provider and a model on your own computer costs nothing. And what you order with its help, parts and boards, costs what its makers and suppliers charge: Konium Designer sells nothing.`] },
  { id: 'altium', q: 'Can I open Altium Designer files without Altium Designer?',
    a: ['Yes. Konium Designer opens .PrjPcb, .SchDoc, .PcbDoc, .SchLib and .PcbLib files, shows them as they look there and saves them back in the same formats. It reads integrated libraries (.IntLib) too. See <a href="../formats/">Formats</a>.'] },
  { id: 'familiar', q: 'Will it feel familiar?',
    a: ['That is what it is made for: the menus, panels, dialogs and shortcut keys are the ones you know, so you can work as you do in the desktop software.'] },
  { id: 'affiliated', q: 'Is Konium Designer made by Altium?',
    a: ['No. Konium Designer is independent and not affiliated with Altium Ltd.'] },
  { id: 'other-tools', q: 'Can it import designs from KiCad, EAGLE, Proteus, LTspice, OrCAD and other tools?',
    a: ['Yes. File › Import Wizard brings in designs from KiCad, PADS, EasyEDA, OrCAD, Allegro, EAGLE, DipTrace, Proteus, LTspice, gEDA, P-CAD, CADSTAR, CircuitStudio, CircuitMaker and SOLIDWORKS PCB as projects of its own.', 'File › Export Wizard writes a project for the first seven of them. <a href="../formats/">Formats</a> says what each one reads and writes, and what comes back unchanged.'] },
  { id: 'library', q: 'Does it come with a library of parts?',
    a: ['Yes, a starter library, there from the first start: 170 generic symbols (a resistor, a capacitor, a transistor, an amplifier, a gate, a header and so on, one for each kind of part) and 224 footprints of the standard packages, from 0201 chips to DIP-40, pin headers and JST connectors. It is there to get a first board done without hunting for library files. It is not a catalogue of manufacturers\' parts: a specific part comes from the parts library by its number, or is built from its datasheet by the Component Builder. USB, card and RJ45 sockets are symbols only, since each maker\'s socket has its own footprint.',
      'How far to trust it: every footprint is drawn from a maker\'s package drawing, which its description names, and is published in the parts library by Konium Designer as Unverified. It becomes Confirmed when two people have compared it with its sheet, and Proven when a board built with it works; its page at konium.app/parts says where it stands today. Until a footprint is confirmed, compare it with the datasheet of the part you will solder before you order boards.'] },
  { id: 'browsers', q: 'Which browsers and computers does it run on?',
    a: ['Chrome and Edge on Windows, macOS and Linux, with whole project folders. Other browsers work with a project\'s folder chosen to open it, and saving downloads the file.'] },
  { id: 'updates', q: 'How do I get new versions?',
    a: ['In a browser tab or installed, Konium Designer looks for a newer version a little after it starts and then every few hours, and offers to reload into it. A downloaded file never changes; when you are online it tells you a newer version is out, and you download that one. With updates switched off, an installed copy stays on the version it has.'] },
  { id: 'source', q: 'Is the source code available?',
    a: [`Yes. Konium Designer is free software under the GNU General Public License, version 3 or later, and its source is at ${out(SOURCE, SOURCE.replace('https://', ''))}: the program, its tests and the services behind konium.app. It is built from scratch by its author, with AI tools (the first question on this page says how). Reports of faults are welcome there; changes from outside are not taken in yet.`] },
  { id: 'moved', q: 'Konium Designer used to open at konium.app. Where is it?',
    a: ['At <a href="../app/">konium.app/app</a>. An app installed from konium.app moves there by itself, and your settings, recent projects and local history come with it, since the browser keeps them for konium.app.'] },
];

function faq(d) {
  const table = `<div class="table-wrap"><table class="conn">
          <thead><tr><th scope="col">Connection</th><th scope="col">When</th><th scope="col">To</th><th scope="col">What goes</th><th scope="col">To stop it</th></tr></thead>
          <tbody>
${CONNECTIONS.map((c) => `            <tr><th scope="row">${c.slice(0, 1).map(esc)}</th>${c.slice(1).map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('\n')}
          </tbody>
        </table></div>`;
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>Questions</h1>
    </div></section>
    <section><div class="wrap narrow faq">
${FAQ.map((f) => `      <div class="qa${f.blunt ? ' blunt' : ''}" id="${f.id}">
        <h2>${esc(f.q)}</h2>
        ${f.a.map((t) => `<p>${t}</p>`).join('\n        ')}${f.table ? `\n        ${table}` : ''}
      </div>`).join('\n')}
    </div></section>
`;
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.join(' ').replace(/<[^>]+>/g, '') } })) };
  return layout({ page: PAGES[5], depth: 1, body, extraHead: `\n  <script type="application/ld+json">${JSON.stringify(ld)}</script>`, title: 'Questions: Konium Designer', description: 'Is it AI slop? What does it do that KiCad does not? Does Konium Designer only work online, where are files kept, what does it connect to, which browsers, and is the source available.' });
}

/* ─── Support ──────────────────────────────────────────────────────────────────────── */

/** The topics of Help › Contact the Author (src/app/dialogs/Contact.tsx TOPICS). */
export const TOPICS = ['A question or a comment', 'A security problem, reported privately', 'Something else'];

function support(d) {
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>Support and contact</h1>
    </div></section>

    <section id="donate"><div class="wrap narrow">
      <h2>Donate</h2>
      <p>Konium Designer is free and has no adverts. Donations help pay for its development and for the free AI service. They go through Ko-fi.</p>
      <p class="actions"><a class="btn primary" href="${KOFI}" rel="noopener">Donate on Ko-fi</a></p>
    </div></section>

    <section id="bugs" class="band"><div class="wrap narrow">
      <h2>Report a bug</h2>
      <p>Use Help › Report a Bug in Konium Designer. It can attach screenshots and files, or the document you have open, and diagnostics (the version, the browser, the open documents' names, recent errors), which you can read before you send them. Your name and address are optional.</p>
    </div></section>

    <section id="contact"><div class="wrap narrow">
      <h2>Write to the author</h2>
      <p>A question, a comment, or a security problem you would rather report privately than in public. Your message goes to the author only, and your address is used only to answer you.</p>
      <form class="contact" novalidate>
        <label>Your name <span class="muted">(optional)</span><input name="name" type="text" maxlength="100" autocomplete="name" /></label>
        <label>Your email<input name="email" type="email" maxlength="254" autocomplete="email" required /></label>
        <label>About<select name="topic">${TOPICS.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
        <label>Your message<textarea name="text" rows="7" maxlength="20000" required></textarea></label>
        <label class="trap" aria-hidden="true">Leave this empty<input name="website" type="text" tabindex="-1" autocomplete="off" /></label>
        <p class="form-row"><button class="btn primary" type="submit">Send</button> <span class="status" role="status"></span></p>
      </form>
    </div></section>
`;
  const script = `
  <script>
    // The message goes to konium.app's report service as Help › Contact the Author sends it (kind=contact)
    addEventListener('DOMContentLoaded', function () {
      var f = document.querySelector('form.contact'); if (!f) return;
      var status = f.querySelector('.status'), button = f.querySelector('button');
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var data = new FormData(f);
        if (!String(data.get('email') || '').trim()) { status.textContent = 'An email address is needed, to answer you.'; return; }
        if (!String(data.get('text') || '').trim()) { status.textContent = 'Write your message.'; return; }
        data.append('kind', 'contact'); data.append('version', 'website');
        button.disabled = true; status.textContent = 'Sending...';
        fetch('../api/report', { method: 'POST', body: data }).then(function (r) { return r.json().catch(function () { return { error: 'The server answered ' + r.status }; }); })
          .then(function (j) { if (j && j.ok) { f.reset(); status.textContent = 'Sent. Thank you.'; } else { status.textContent = (j && j.error) || 'It could not be sent.'; } })
          .catch(function () { status.textContent = 'konium.app could not be reached. Try again later.'; })
          .then(function () { button.disabled = false; });
      });
    });
  </script>`;
  return layout({ page: PAGES[6], depth: 1, body, extraHead: script, title: 'Support and contact: Konium Designer', description: 'Donate to Konium Designer on Ko-fi, report a bug from inside the app, or write to its author.' });
}

/* ─── Guides ───────────────────────────────────────────────────────────────────────── */

/** A guide's text as HTML: escaped, its [label](path) links made (path from the site's root). */
/* ─── Measured ─────────────────────────────────────────────────────────────────────── */

const count = (v) => v.toLocaleString('en-GB');
/** A step's time as it is read: milliseconds under a second, seconds from there. */
export const spell = (v) => (v >= 10_000 ? `${(v / 1000).toFixed(1)} s` : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v < 100 ? v.toFixed(1) : Math.round(v)} ms`);
/** A day as it is read (30 November 2026), from the day as it is kept (2026-11-30). */
export const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** A difference as it is read: two figures, and nothing under a millionth told apart from nothing. */
export const slight = (v) => (!Number.isFinite(v) ? 'no answer' : v < 1e-6 ? 'under 0.000001' : v >= 0.001 ? String(Number(v.toPrecision(2))) : v.toFixed(7).replace(/0+$/, ''));
const STEP_NAMES = [['open', 'Open'], ['redraw', 'Redraw'], ['drc', 'Design rule check'], ['pours', 'Pours'], ['model3d', '3D model'], ['gerber', 'Gerber'], ['save', 'Save']];
const SIM_KINDS = [['op', 'value', 'Operating point'], ['dc', 'value', 'DC sweep'], ['ac', 'gain', 'AC, gain'], ['ac', 'phase', 'AC, phase'], ['tran', 'value', 'Transient'], ['osc', 'frequency', 'Oscillators, frequency'], ['osc', 'swing', 'Oscillators, swing']];
const unit = (u) => (u === '%' ? '%' : u === 'dB' ? 'dB' : 'degrees');

/**
 * The measurements (docs/measurements, made by npm run measure), as a page. Every number is read
 * from d.measured: the page says nothing the kept files do not.
 */
function measured(d) {
  const m = d.measured;
  if (!m) throw new Error('the measurements are not given (docs/measurements)');
  const rel = '../';
  const now = m.speed.builds[m.speed.builds.length - 1], first = m.speed.builds[0];
  const done = now.boards.filter((b) => !b.failed);
  const speedRows = done.map((b) => `          <tr><th scope="row">${count(b.objects)}</th><td>${b.heap ? `${count(b.heap)} MB` : ''}</td>${STEP_NAMES.map(([k]) => `<td>${spell(b.ms[k])}</td>`).join('')}</tr>`).join('\n');
  // Beside the first build measured, where that is another build: what the work on speed came to
  const then = first !== now ? done.filter((b) => b.size >= 10_000).map((b) => {
    const o = first.boards.find((x) => x.size === b.size);
    if (!o) return '';
    const was = (k) => (o.failed ? esc(o.failed) : spell(o.ms[k]));
    return `          <tr><th scope="row">${count(b.objects)}</th><td>${was('open')}</td><td>${spell(b.ms.open)}</td><td>${o.failed ? 'no number' : was('drc')}</td><td>${spell(b.ms.drc)}</td><td>${o.failed ? 'no number' : was('gerber')}</td><td>${spell(b.ms.gerber)}</td></tr>`;
  }).filter(Boolean).join('\n') : '';
  const sum = (rows) => rows.reduce((t, r) => ({ before: t.before + r.before, same: t.same + r.same, changed: t.changed + r.changed, lost: t.lost + r.lost, added: t.added + r.added }), { before: 0, same: 0, changed: 0, lost: 0, added: 0 });
  const tripTable = (trip) => `      <h3>${esc(trip)}</h3>
      <div class="table-wrap"><table class="num">
        <thead><tr><th scope="col">Design</th><th scope="col">Objects</th><th scope="col">The same</th><th scope="col">Changed</th><th scope="col">Lost</th><th scope="col">Added</th><th scope="col" class="words">Also</th></tr></thead>
        <tbody>
${m.trips.trips.filter((t) => t.trip === trip).map((t) => { const s = sum(t.rows); return `          <tr><th scope="row">${esc(t.design)}</th><td>${count(s.before)}</td><td>${count(s.same)}</td><td>${count(s.changed)}</td><td>${count(s.lost)}</td><td>${count(s.added)}</td><td class="words">${esc(t.notes.join('; '))}</td></tr>`; }).join('\n')}
        </tbody>
      </table></div>`;
  const sim = m.sim;
  const runs = [];
  for (const s of sim.scores) { let r = runs.find((x) => x.circuit === s.circuit && x.card === s.card); if (!r) runs.push(r = { circuit: s.circuit, card: s.card, signals: 0, points: 0, ok: true, of: [] }); r.signals++; r.points += s.points; r.ok = r.ok && s.ok; r.of.push(s); }
  const worstOf = (of) => [...new Set(of.flatMap((s) => s.measures.map((q) => q.what)))].map((k) => { const qs = of.flatMap((s) => s.measures.filter((q) => q.what === k)); return `${k === 'value' ? '' : `${k} `}${slight(Math.max(...qs.map((q) => q.worst)))} ${unit(qs[0].unit)}`; }).join(', ');
  const worst = SIM_KINDS.flatMap(([kind, what, name]) => {
    const all = sim.scores.filter((s) => s.kind === kind).flatMap((s) => s.measures.filter((q) => q.what === what).map((q) => ({ q, s })));
    if (!all.length) return [];
    const w = all.reduce((a, b) => (b.q.worst > a.q.worst ? b : a));
    return [`          <tr><th scope="row">${name}</th><td>${slight(w.q.worst)} ${unit(w.q.unit)}</td><td>${w.q.limit} ${unit(w.q.unit)}</td><td class="words">${esc(w.s.circuit)}</td></tr>`];
  }).join('\n');
  const within = runs.filter((r) => r.ok).length, whole = within === runs.length && !sim.failed.length;
  const points = sim.scores.reduce((t, s) => t + s.points, 0);
  const tight = sim.referenceOptions.replace(/^\.options\s+/, '');
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>Measured</h1>
      <p class="lead">How long Konium Designer takes on large boards, what comes back when a design goes through a file format, and how its SPICE simulator's answers stand beside ngspice's. Every number on this page is made by one command from the published source, and the page is written from what that command keeps: nothing here is typed in by hand.</p>
      <nav class="toc" aria-label="On this page"><a href="#speed">Speed</a><a href="#round-trips">Round trips</a><a href="#simulator">The simulator</a><a href="#again">Make the numbers again</a></nav>
    </div></section>

    <section id="speed"><div class="wrap narrow">
      <h2>Speed on large boards</h2>
      <p>Boards made by rule for measuring, from about ${count(Math.min(...done.map((b) => b.size)))} to about ${count(Math.max(...done.map((b) => b.size)))} objects, each heavy step timed by itself. Build ${esc(now.build)}, measured on ${day(now.date)} on a machine with ${now.machine.cores} cores (${esc(now.machine.cpu)}).</p>
      <div class="table-wrap"><table class="num">
        <thead><tr><th scope="col">Objects</th><th scope="col">Memory</th>${STEP_NAMES.map(([, h]) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
        <tbody>
${speedRows}
        </tbody>
      </table></div>
${then ? `      <p>The same boards in build ${esc(first.build)}${first.machine.cpu === now.machine.cpu && first.machine.cores === now.machine.cores ? ', on the same machine' : `, measured on ${esc(first.machine.cpu)}`}, before the work this measuring led to:</p>
      <div class="table-wrap"><table class="num">
        <thead>
          <tr><th scope="col" rowspan="2">Objects</th><th scope="colgroup" colspan="2">Open</th><th scope="colgroup" colspan="2">Design rule check</th><th scope="colgroup" colspan="2">Gerber</th></tr>
          <tr>${[0, 1, 2].map(() => `<th scope="col">${esc(first.build)}</th><th scope="col">${esc(now.build)}</th>`).join('')}</tr>
        </thead>
        <tbody>
${then}
        </tbody>
      </table></div>
` : ''}      <h3>How the numbers are made</h3>
      <ul class="ticks">
        <li>A board is rows of one cell: an eight-lead part with a chip part on each lead, every lead routed, the far ends joined to ground through vias and to the supply, a ground pour over the bottom side and a supply pour over the top. Every board passes its own design rule check. An object is a pad, a track segment, a via, a line or an arc of a part's outline, or a text; poured copper is not counted.</li>
        <li>Open is the file read and the board made ready to draw. Redraw is the picture made again after an edit. Design rule check is every rule over the whole board. Pours is every polygon poured again. Gerber is every layer written. Each is timed as computation alone, the best of up to five runs.</li>
        <li>Memory is what the open board takes: its objects, its nets and its picture.</li>
        <li>Each board is measured in a process of its own with 4 GB of memory, about what a browser gives a page.</li>
      </ul>
      <h3>What is not measured</h3>
      <ul class="ticks">
        <li>Drawing on the screen: a frame's time on a graphics card. The picture's making is measured, its painting is not.</li>
        <li>Browsers. The steps run as computation in Node, on the JavaScript engine Chrome has; a browser adds its own work, and other browsers have other engines.</li>
        <li>Designs as people draw them. The measuring boards are regular, and a design of the same size can be faster or slower in a step.</li>
        <li>The schematic editor, the simulators and the routers.</li>
      </ul>
    </div></section>

    <section id="round-trips" class="band"><div class="wrap narrow">
      <h2>Round trips, object by object</h2>
      <p>A design taken through a file format and back, and what comes back set beside what went in. Measured with build ${esc(m.trips.build)} on ${day(m.trips.date)}. The designs are Konium Designer's own, made by its own tools: ${m.trips.designs.map((x) => esc(x.what)).join('; ')}.</p>
${[...new Set(m.trips.trips.map((t) => t.trip))].map(tripTable).join('\n')}
      <h3>How the numbers are made</h3>
      <ul class="ticks">
        <li>Its own files: each .SchDoc and .PcbDoc is read, every part of it is written anew from what was read, and the result is read again. The two readings are compared: on a board its components, pads, tracks, arcs, vias, fills, texts, regions, 3D bodies, pours, nets, rules and shape; on a sheet every record with its place, its geometry, its text and its electrical settings. Lengths are compared to a micrometre.</li>
        <li>KiCad's files: the design as a KiCad project is read by the program and written back as a KiCad project, and the two projects are compared file with file: the board's footprints, pads, tracks, vias, zones and graphics, the schematics' symbols, wires, junctions, labels and sheets, the symbols kept in them, and every value of the project's settings. The KiCad projects are ones Konium Designer wrote from the designs above.</li>
        <li>To KiCad's files and back into the project: the design is written as a KiCad project with itself beside it (Way back in the Export Wizard). KiCad's files are then written anew as another program might, their lists laid out otherwise and a symbol's pins and drawing in another order, with nothing changed; imported, the project is set beside what it was, object by object and file by file.</li>
      </ul>
      <h3>What is not measured</h3>
      <ul class="ticks">
        <li>Files written by KiCad itself or by Altium Designer. Those are other people's designs, and none is this project's to publish. A file from another program holds kinds of things Konium Designer's own writing does not, so these numbers say nothing of such files.</li>
        <li>Whether KiCad opens what is written. There is no KiCad on the measuring machine: what is compared is file with file.</li>
        <li>A design of Konium Designer's own taken into KiCad's files and back without the project going along. That trip cannot come back whole and is known not to: a 3D body drawn in the program comes back as a linked model file; the board's outline comes back as lines on a mechanical layer beside the board's shape; sheets take KiCad's paper and their objects move with it; and the net labels of a design of flat sheets come back as power ports.</li>
        <li>The other formats on the <a href="${rel}formats/">Formats</a> page.</li>
      </ul>
    </div></section>

    <section id="simulator"><div class="wrap narrow">
      <h2>The simulator, beside ngspice</h2>
      <p>The SPICE simulator's answers set beside those of ${out(SOURCES.ngspice, 'ngspice')} (${esc(sim.reference.replace(/^ngspice-/, 'version '))}) for the same netlists, signal by signal. Measured with build ${esc(sim.build)} on ${day(sim.date)}: ${runs.length} analyses of ${sim.circuits.length} circuits, ${count(sim.scores.length)} signals, ${count(points)} points compared, ${whole ? 'every one within its limit' : `${within} analyses within their limits, ${runs.length - within} outside${sim.failed.length ? `, ${sim.failed.length} without an answer` : ''}`}.</p>
      <div class="table-wrap"><table class="num">
        <thead><tr><th scope="col">Analysis</th><th scope="col">Largest difference</th><th scope="col">Limit</th><th scope="col" class="words">In the circuit</th></tr></thead>
        <tbody>
${worst}
        </tbody>
      </table></div>
      <h3>How the numbers are made</h3>
      <ul class="ticks">
        <li>The circuits are Konium Designer's own, written for this and small enough to read: between them they hold every kind of part the simulator takes (resistors, capacitors, inductors and coupled inductors, independent, controlled and behavioural sources, diodes, bipolar transistors, MOSFETs of level 1, power MOSFETs as VDMOS models, JFETs, switches, subcircuits). The models are plain ones with their parameters written out in the netlist, so that both simulators work from the same numbers.</li>
        <li>The reference is ngspice itself, compiled to WebAssembly (the ${out(SOURCES.ngspiceWasm, 'eecircuit-engine')} package), given the same netlist text. It is the yardstick, so it is run a thousand times tighter than it comes (<code>${esc(tight)}</code>): what is left between the two is then Konium Designer's own error. Konium Designer's simulator is run as it comes.</li>
        <li>An operating point is compared as a part of each value; a DC sweep point by point as a part of the signal's largest value; an AC analysis in decibels and degrees at each frequency; a transient at the reference's own time points as a part of the signal's swing, a point counting as met when the reference's value lies within what the signal does one printing step either side of that moment. An oscillator starts by itself, so its frequency and its swing are compared and not its phase.</li>
      </ul>
      <h3>What is not measured</h3>
      <ul class="ticks">
        <li>Makers' models of real parts. None is this project's to publish, and they lean on model kinds beyond the plain ones here.</li>
        <li>What the simulator does not take: MOSFET models above level 1 (a model of another level is taken as level 1, and the simulator says so), transmission lines and MESFETs.</li>
        <li>The noise, pole-zero, transfer-function and Fourier analyses. They work from the same operating point and the same device values, but their answers are not set beside the reference's here.</li>
        <li>Live Simulation as it runs. It works on this same simulator, stepping time as you watch: that stepping is not set beside the reference here.</li>
        <li>Speed. The two simulators are not timed against each other.</li>
      </ul>
      <details class="more">
        <summary>The ${sim.circuits.length} circuits, analysis by analysis</summary>
        <div class="table-wrap"><table class="num">
          <thead><tr><th scope="col">Circuit</th><th scope="col" class="left">Analysis</th><th scope="col">Signals</th><th scope="col">Points</th><th scope="col" class="words">Largest difference</th></tr></thead>
          <tbody>
${runs.map((r) => `            <tr><th scope="row">${esc(r.circuit)}</th><td class="left"><code>${esc(r.card)}</code></td><td>${r.signals}</td><td>${count(r.points)}</td><td class="words">${esc(worstOf(r.of))}${r.ok ? '' : ' <strong>(outside its limit)</strong>'}</td></tr>`).join('\n')}
          </tbody>
        </table></div>
        <ul class="ticks">
${sim.circuits.map((c) => `          <li><strong>${esc(c.name)}.</strong> ${esc(c.what)}.</li>`).join('\n')}
        </ul>
      </details>
    </div></section>

    <section id="again" class="band"><div class="wrap narrow">
      <h2>Make the numbers again</h2>
      <p>The measuring is part of ${out(SOURCE, 'the published source')}. With Node installed:</p>
      <pre><code>git clone ${SOURCE}.git
cd konium-designer
npm ci
npm run measure</code></pre>
      <p>The command makes the boards and the designs, runs every step, and writes what it finds into ${out(`${SOURCE}/tree/main/docs/measurements`, 'docs/measurements')}, with the same numbers as a page to read. It ends with a status that says so when a step has become slower, a round trip changes or loses something, or the simulator is outside a limit, so that such a build is not released unnoticed. On another machine the times will be other times; the round trips and the simulator's differences should be the same.</p>
    </div></section>
`;
  return layout({ page: PAGES.find((p) => p.path === 'measured/index.html'), depth: 1, body, title: 'Measured: speed, round trips and the simulator beside ngspice, in numbers | Konium Designer', description: `Konium Designer measured: boards of up to ${count(Math.max(...done.map((b) => b.size)))} objects timed step by step, round trips through its own and KiCad's files scored object by object, and its SPICE simulator set beside ngspice on ${sim.circuits.length} circuits. Made by one command from the published source.` });
}

const guideText = (t, rel) => esc(t).replace(/`([^`]+)`/g, (_, t) => `<code${t.length < 30 ? ' class="whole"' : ''}>${t}</code>`).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, path) => (/^https:/.test(path) ? out(path, label) : `<a href="${rel}${path}">${label}</a>`));

const guideBlock = (b, rel, d) => {
  if (b.h2) return `<h2>${esc(b.h2)}</h2>`;
  if (b.p) return `<p>${b.label ? `<strong>${esc(b.label)}</strong> ` : ''}${guideText(b.p, rel)}</p>`;
  if (b.steps) return `<ol class="steps">\n${b.steps.map((t) => `          <li>${guideText(t, rel)}</li>`).join('\n')}\n        </ol>`;
  if (b.list) return `<ul class="ticks">\n${b.list.map((t) => `          <li>${guideText(t, rel)}</li>`).join('\n')}\n        </ul>`;
  if (b.table) return `<div class="table-wrap"><table class="formats">
          <thead><tr>${b.table.head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>
${b.table.rows.map(([first, ...rest]) => `            <tr><th scope="row">${esc(first)}</th>${rest.map((c) => `<td>${guideText(c, rel)}</td>`).join('')}</tr>`).join('\n')}
          </tbody>
        </table></div>`;
  if (b.roundTrip) {
    // The Formats page's own rows for these tools: what is read, what is written, and what comes back
    const rows = TOOLS.filter(([t]) => b.roundTrip.includes(t));
    return `<div class="table-wrap"><table class="formats">
          <thead><tr><th scope="col">Tool</th><th scope="col">Reads</th><th scope="col">Writes</th><th scope="col">Read and written back</th></tr></thead>
          <tbody>
${rows.map(([t, r, w, n]) => `            <tr><th scope="row">${esc(t)}</th><td>${esc(r)}</td><td>${esc(w)}</td><td>${esc(n)}</td></tr>`).join('\n')}
          </tbody>
        </table></div>${rows.some(([, , , n]) => /Not yet tried/.test(n)) ? `\n        <p class="muted">"Not yet tried" means the files have been checked by reading them back into Konium Designer and against the tool's own format, but not yet by opening them in that tool.</p>` : ''}`;
  }
  return b.shot ? shot(rel, b.shot[0], b.shot[1], esc(b.shot[2]), d.size, b.dialog ? 'dialog' : '') : '';
};

const guidePath = (g) => `guides/${g.slug}/index.html`;
const guideTitle = (g) => `${g.title ?? g.h1}: Konium Designer`;

function guide(g, d) {
  const rel = '../../';
  const page = PAGES.find((p) => p.path === guidePath(g));
  const url = `${ORIGIN}guides/${g.slug}/`;
  // Its picture after the first part (how to open it)
  const second = g.blocks.findIndex((b, i) => i > 0 && b.h2);
  const blocks = g.img && second > 0 ? [...g.blocks.slice(0, second), { shot: g.img }, ...g.blocks.slice(second)] : g.blocks;
  const body = `
    <section class="page-head guide-head"><div class="wrap narrow">
      <p class="crumbs"><a href="${rel}">Konium Designer</a> <span aria-hidden="true">›</span> <a href="../">Guides</a></p>
      <h1>${esc(g.h1)}</h1>
      <p class="lead">${guideText(g.lead, rel)}</p>
      <p class="actions"><a class="btn primary install" href="${rel}app/?install">Install Konium Designer</a><a class="btn" href="${rel}app/">Try it in a browser tab</a></p>
    </div></section>

    <section><div class="wrap narrow guide">
        ${blocks.map((b) => guideBlock(b, rel, d)).join('\n        ')}
    </div></section>

    <section class="band"><div class="wrap narrow">
      <h2>Get Konium Designer</h2>
      <p>It is free, with no account. Install it from Chrome or Edge, keep it as one file, or try it in a browser tab. Version ${esc(d.version)}.</p>
      <p class="actions"><a class="btn primary install" href="${rel}app/?install">Install Konium Designer</a><a class="btn" href="${rel}download/#file">Download as one file</a></p>
      <p class="fine"><a href="${rel}download/">More on installing</a>, <a href="${rel}features/">what it does</a>, and <a href="${rel}faq/">questions</a>.</p>
    </div></section>

    <section><div class="wrap narrow">
      <h2>More guides</h2>
      <ul class="ticks">
${g.related.map((slug) => GUIDES.find((x) => x.slug === slug)).map((x) => `        <li><a href="../${x.slug}/">${esc(x.h1)}</a></li>`).join('\n')}
        <li><a href="../">All the guides</a></li>
      </ul>
    </div></section>
`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Konium Designer', ORIGIN], ['Guides', `${ORIGIN}guides/`], [g.h1, url]].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) },
    { '@context': 'https://schema.org', '@type': 'TechArticle', headline: g.h1, description: g.description, inLanguage: 'en-GB', url, about: { '@type': 'SoftwareApplication', name: 'Konium Designer', url: ORIGIN }, publisher: { '@type': 'Organization', name: 'Konium Designer', url: ORIGIN } },
  ];
  return layout({ page, depth: 2, body, title: guideTitle(g), description: g.description, extraHead: `\n  <script type="application/ld+json">${JSON.stringify(ld)}</script>` });
}

function guides() {
  const rel = '../';
  const item = (g) => `        <li><a href="${g.slug}/">${esc(g.h1)}</a><p>${esc(g.description)}</p></li>`;
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>Guides</h1>
      <p class="lead">How to open, view and convert Altium Designer files with Konium Designer, on Windows, macOS and Linux.</p>
    </div></section>

    <section><div class="wrap narrow guide">
      <h2>Opening Altium Designer files</h2>
      <ul class="guides">
${GUIDES.filter((g) => !g.converter && !g.importer).map(item).join('\n')}
      </ul>
      <h2>Converting between Altium Designer and other tools</h2>
      <ul class="guides">
${GUIDES.filter((g) => g.converter).map(item).join('\n')}
      </ul>
      <h2>Bringing designs in from other tools</h2>
      <ul class="guides">
${GUIDES.filter((g) => g.importer).map(item).join('\n')}
      </ul>
      <p><a href="${rel}formats/">Formats</a> has every file type Konium Designer reads and writes.</p>
    </div></section>
`;
  return layout({ page: PAGES.find((p) => p.path === 'guides/index.html'), depth: 1, body, title: 'Guides: open and convert Altium Designer files with Konium Designer', description: 'How to open .PcbDoc and .SchDoc files without Altium Designer, view them free, use them on macOS and Linux, convert to and from KiCad, EAGLE, OrCAD and others, and bring in Proteus, LTspice and P-CAD designs.' });
}

/** Every page of the website: [path, html]. d: { version, sha256, mb, releases, size(path) → {w, h} | null }. */
export function renderSite(d) {
  ver = d.ver ?? (() => '');
  return [
    ['index.html', home(d)],
    ['features/index.html', features(d)],
    ['formats/index.html', formats(d)],
    ['download/index.html', download(d)],
    ['whats-new/index.html', whatsNew(d)],
    ['faq/index.html', faq(d)],
    ['support/index.html', support(d)],
    ['measured/index.html', measured(d)],
    ['guides/index.html', guides()],
    ...GUIDES.map((g) => [guidePath(g), guide(g, d)]),
  ];
}

/**
 * The page for an address the site doesn't have (the server's ErrorDocument, .htaccess): its links
 * from the site's root, since it is shown at any address. Not one of PAGES: not in the sitemap, and
 * not for search engines.
 */
export function notFound(d) {
  ver = d.ver ?? (() => '');
  const body = `
    <section class="page-head"><div class="wrap narrow">
      <h1>This page is not here</h1>
      <p class="lead">The address may be mistyped, or the page may have moved.</p>
      <p class="actions"><a class="btn primary" href="/">Konium Designer's home page</a><a class="btn" href="/app/">Open Konium Designer</a></p>
      <ul class="ticks">
${PAGES.filter((p) => p.nav && p.path !== 'index.html').map((p) => `        <li><a href="/${p.path.replace(/index\.html$/, '')}">${esc(p.nav)}</a></li>`).join('\n')}
        <li><a href="/guides/">Guides</a></li>
      </ul>
    </div></section>
`;
  return layout({ page: { path: '404.html' }, depth: 0, rel: '/', body, title: 'Page not found: Konium Designer', description: 'This address is not a page of konium.app. Konium Designer, free schematic and PCB design software, is at konium.app.', extraHead: '\n  <meta name="robots" content="noindex" />' })
    .replace(/\n  <link rel="canonical"[^\n]*/, '').replace(/\n  <meta property="og:url"[^\n]*/, '');
}

/**
 * The site's worker as it is sent out (public/sw.js as the build finds it): its cache named for
 * this upload too (fingerprint: of every file of the website), and the pages and style sheet it
 * keeps at once (more: their addresses from the site's root).
 */
export function stampWorker(source, fingerprint, more) {
  const cache = /const CACHE = '(konium-site-v\d+\.\d+)';/, list = 'const MORE = [];';
  if (!cache.test(source) || !source.includes(list)) throw new Error('website: sw.js has no CACHE or MORE to stamp');
  return source.replace(cache, (_, name) => `const CACHE = '${name}-${fingerprint}';`).replace(list, `const MORE = ${JSON.stringify(more.map((m) => `./${m}`))};`);
}

/** The sitemap: the pages, at their canonical addresses (llms.txt is found where it always is, not here). */
export const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${PAGES.map((p) => `  <url><loc>${ORIGIN}${p.path.replace(/index\.html$/, '')}</loc></url>`).join('\n')}
</urlset>
`;
