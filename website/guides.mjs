/**
 * konium.app's guides: one page for each thing people search for when they have a file and no
 * tool for it ("open a .PcbDoc without Altium Designer", "convert KiCad to Altium"). They name
 * Altium Designer in their titles and headings, as the searches do; the other pages keep their copy.
 *
 * Every claim is Konium Designer's own, from its User Guide (Getting started › Opening projects and
 * files, Importing designs from other tools; Outputs › Exporting to other design tools; Reference ›
 * Files, Sharing files both ways) or the Formats page's table: tests/website169.test.ts holds the
 * converter pages to those. Plain words, no dashes for punctuation.
 *
 * Text is plain, with [label](path) for a link to a page of the site (path from the site's root).
 * Blocks: { h2 }, { p } (with a label in bold before it, if given), { steps: [] }, { list: [] },
 * { table: { head, rows } }, { shot: [picture, alt, caption] }, and on a
 * converter page { roundTrip: [tools] }, the Formats table's rows for those tools.
 */

const RUN = 'Open [konium.app/app](app/) in Chrome or Edge on Windows, macOS or Linux, or [install Konium Designer](download/) first.';
const LOCAL = 'Konium Designer is a program that runs inside your browser, on your own computer. It reads the file from your disk and nothing is uploaded. Once it has been opened or installed it also works with no connection. The [FAQ](faq/#connections) lists everything it can connect to.';

/* ─── Opening files ────────────────────────────────────────────────────────────────── */

const openPcbDoc = {
  slug: 'open-pcbdoc',
  h1: 'Open a .PcbDoc file without Altium Designer',
  short: 'Open a .PcbDoc board',
  description: 'A .PcbDoc file is an Altium Designer board. Konium Designer opens it free in your browser on Windows, macOS or Linux, in 2D and 3D. The file stays on your computer.',
  lead: 'A .PcbDoc file is a circuit board designed in Altium Designer. Konium Designer opens it with no licence and no account, shows it as it looks there, and can edit it and save it back in the same format.',
  img: ['assets/img/pcb-editor.webp', 'A six-layer board open in Konium Designer\'s PCB editor: the Projects panel on the left, the routed board in the middle and the layer tabs along the bottom.', 'A .PcbDoc open in the PCB editor.'],
  blocks: [
    { h2: 'How to open it' },
    { steps: [RUN, 'Drop the .PcbDoc file on the window, or choose File › Open... (Ctrl+O).', 'The board opens in the PCB editor.'] },
    { p: 'To have the board together with its schematics, drop the whole project folder instead, or open its .PrjPcb file.' },
    { h2: 'What you can do with the board' },
    { list: [
      'Look at it layer by layer: the layer tabs along the bottom bring a layer to the front, and Single Layer Mode shows one at a time.',
      'See it in 3D: press 3 for 3D Layout Mode, and 2 to come back.',
      'Measure it: Ctrl+M measures the distance between two points.',
      'With the project open, Tools › Cross Probe goes from a part on the schematic to the same part on the board, and back.',
      'Print it or make a PDF. Printing goes through the browser\'s print dialog, where Save as PDF makes the file.',
      'Make manufacturing files from it: Gerber, Gerber X2, ODB++, IPC-2581, NC drill, pick and place and a bill of materials.',
      'Write the board as STEP or STL, or the design for KiCad, PADS, EasyEDA, EAGLE, DipTrace, OrCAD and Allegro.',
      'Edit it and save it as a .PcbDoc again, binary or ASCII.',
    ] },
    { h2: 'Which .PcbDoc files open' },
    { p: 'Binary and ASCII .PcbDoc files both open. A board saved by an older or a newer version of the format opens with a File Format Change Report, which lists what changed between the versions that matters to the board.' },
    { p: 'Saving rewrites only what you changed. The parts of the file Konium Designer did not change are written back as they were read.' },
    { h2: 'Your board stays on your computer' },
    { p: LOCAL },
  ],
  related: ['open-schdoc', 'altium-viewer', 'altium-to-kicad'],
};

const openSchDoc = {
  slug: 'open-schdoc',
  h1: 'Open a .SchDoc file without Altium Designer',
  short: 'Open a .SchDoc schematic',
  description: 'A .SchDoc file is an Altium Designer schematic. Konium Designer opens it free in your browser on Windows, macOS or Linux. The file stays on your computer.',
  lead: 'A .SchDoc file is a schematic sheet drawn in Altium Designer. Konium Designer opens it with no licence and no account, shows it as it was drawn, and can edit it and save it back in the same format.',
  img: ['assets/img/schematic.webp', 'A schematic sheet open in Konium Designer: a microcontroller with its pins wired to net labels, a debug connector and a flash memory beside it.', 'A .SchDoc open in the schematic editor.'],
  blocks: [
    { h2: 'How to open it' },
    { steps: [RUN, 'Drop the .SchDoc file on the window, or choose File › Open... (Ctrl+O).', 'The sheet opens in the schematic editor.'] },
    { p: 'A design usually has several sheets. To have them all, with the board, drop the whole project folder instead, or open its .PrjPcb file.' },
    { h2: 'What you can do with the sheet' },
    { list: [
      'Read it as it was drawn: parts, wires, buses, net labels, ports, sheet symbols and harnesses.',
      'Print it or make a PDF. Printing goes through the browser\'s print dialog, where Save as PDF makes the file.',
      'With the project open, compile it, run the electrical rules check and get a bill of materials (Reports › Bill of Materials).',
      'With the project open, Tools › Cross Probe goes from a part on the sheet to the same part on the board.',
      'Edit it and save it as a .SchDoc again. Saving loses nothing: records Konium Designer does not draw are kept.',
      'Write it for another tool with File › Export Wizard: KiCad, PADS, EasyEDA, EAGLE, DipTrace, OrCAD or EDIF.',
    ] },
    { h2: 'Which .SchDoc files open' },
    { p: 'Binary and ASCII sheets are both read. A sheet opened from ASCII is saved as ASCII.' },
    { p: 'Older sheets keep their text in the Windows code page of the computer that wrote them, Cyrillic or Central European for example. Konium Designer tells the page from the text itself, and the Messages panel says which it took.' },
    { p: 'Schematic libraries (.SchLib) open in the schematic library editor. Integrated libraries (.IntLib) open read-only.' },
    { h2: 'Your schematic stays on your computer' },
    { p: LOCAL },
  ],
  related: ['open-pcbdoc', 'altium-viewer', 'altium-to-kicad'],
};

const viewer = {
  slug: 'altium-viewer',
  h1: 'A free viewer for Altium Designer files',
  short: 'A free viewer for Altium Designer files',
  title: 'Free viewer for Altium Designer files',
  description: 'Read Altium Designer schematics and check boards in 2D and 3D with no licence. Konium Designer opens them free in your browser, and nothing is uploaded.',
  lead: 'To read a schematic, check a board or see it in 3D you do not need a licence. Konium Designer opens Altium Designer projects, schematics, boards and libraries in your browser, free and with no account. Nothing is uploaded.',
  img: ['assets/img/board-3d.webp', 'A board in Konium Designer\'s 3D Layout Mode, seen at an angle, with its parts as 3D models.', 'A board in 3D Layout Mode.'],
  blocks: [
    { h2: 'What it opens' },
    { table: { head: ['File', 'What it is', 'In Konium Designer'], rows: [
      ['.PrjPcb', 'PCB project', 'Opens with its documents in the Projects panel.'],
      ['.SchDoc', 'Schematic sheet', 'Opens in the schematic editor, binary or ASCII.'],
      ['.PcbDoc', 'Board', 'Opens in the PCB editor, in 2D and 3D, binary or ASCII.'],
      ['.SchLib, .PcbLib', 'Schematic and PCB libraries', 'Open in the library editors.'],
      ['.IntLib', 'Integrated library', 'Opens read-only.'],
      ['.OutJob', 'Output job', 'Opens in the output job editor.'],
      ['.PCBDwf', 'Draftsman document', 'Opens with its views and tables.'],
      ['.BomDoc', 'BOM document', 'Opens with its lines and part choices.'],
    ] } },
    { p: 'Multi-board and harness projects open too. [Formats](formats/) has the whole list.' },
    { h2: 'How to open a project' },
    { steps: [RUN, 'Drop the project\'s folder on the window. Or choose File › Open Project..., pick the .PrjPcb file, and confirm its folder when the browser asks.', 'The project appears in the Projects panel, and its first schematic and its board open.'] },
    { p: 'A single file opens the same way: drop it on the window, or choose File › Open... (Ctrl+O).' },
    { h2: 'Looking at a design' },
    { list: [
      'Layers: the layer tabs along the bottom of the board bring a layer to the front, and Single Layer Mode shows one at a time.',
      '3D: press 3 for 3D Layout Mode, and 2 to come back.',
      'Distances: Ctrl+M measures between two points.',
      'From schematic to board: Tools › Cross Probe finds a part on the other document.',
      'Paper: print, or save a PDF from the browser\'s print dialog.',
      'Parts: Reports › Bill of Materials lists them.',
    ] },
    { h2: 'More than a viewer' },
    { p: 'Konium Designer is a full editor. A reviewer can correct a value, move a part or add a note, and save the file in the same format for whoever sent it. A manufacturer can make Gerber, NC drill and pick and place files from the board. Saving rewrites only what was changed.' },
    { h2: 'Your files stay on your computer' },
    { p: LOCAL },
  ],
  related: ['open-pcbdoc', 'open-schdoc', 'altium-on-mac-and-linux'],
};

const alternative = {
  slug: 'altium-alternative',
  h1: 'A free alternative to Altium Designer',
  short: 'A free alternative to Altium Designer',
  title: 'A free alternative to Altium Designer that works in its files',
  description: 'Free schematic and PCB design software that opens, edits and saves Altium Designer files, with the same menus and shortcut keys. Windows, macOS and Linux.',
  lead: 'Konium Designer is schematic capture and PCB layout software that works in Altium Designer\'s own file formats, with the same menus, panels, dialogs and shortcut keys. It is free and runs on Windows, macOS and Linux. It is independent, and not made by Altium.',
  img: ['assets/img/pcb-editor.webp', 'Konium Designer\'s PCB editor with a six-layer board: the Projects panel on the left, the board in the middle and the layer tabs along the bottom.', 'Konium Designer\'s PCB editor.'],
  blocks: [
    { h2: 'Who it is for' },
    { list: [
      'Engineers who know Altium Designer and need to work where they have no licence: at home, on a second computer, on macOS or Linux.',
      'People who are sent Altium Designer projects by clients or colleagues and need to open, check or change them.',
      'People learning PCB design who expect to work in Altium Designer later.',
    ] },
    { h2: 'What carries over' },
    { list: [
      'Your files. Projects (.PrjPcb), schematics (.SchDoc), boards (.PcbDoc), libraries (.SchLib, .PcbLib), Output Jobs, Draftsman drawings and BOM documents open, are edited and are saved in their own formats. Integrated libraries (.IntLib) are read.',
      'Your work. A project can go back and forth: start or change it in Konium Designer, open it in Altium Designer, and bring it back. Saving rewrites only what you changed.',
      'Your habits. The menus, single-letter shortcuts, default shortcut keys and toolbars follow the same layout, with the panels and dialogs you know.',
    ] },
    { h2: 'What is in it' },
    { list: [
      'Schematic capture with annotation, compile and the electrical rules check.',
      'PCB layout with interactive routing, differential pairs, length tuning, polygon pours, design rules and the design rule check.',
      'Gerber, Gerber X2, ODB++, IPC-2581, NC drill, pick and place, BOM, Smart PDF and Draftsman drawings.',
      '3D with STEP models, SPICE simulation and signal integrity.',
      'Import and export for KiCad, PADS, EasyEDA, OrCAD, Allegro, EAGLE and DipTrace; import of Proteus, LTspice, gEDA, P-CAD, CADSTAR, CircuitStudio, CircuitMaker and SOLIDWORKS PCB designs.',
    ] },
    { p: '[Features](features/) describes each part, with pictures.' },
    { h2: 'What is different' },
    { list: [
      'It runs inside a browser, Chrome or Edge, installed as an app or kept as one HTML file. It is not a Windows program.',
      'It is made by one author and is much younger. It does not do everything Altium Designer does. A file it cannot edit yet opens read-only, and it says so.',
      'It works with files on your computer and has its own version control. It does not connect to Altium\'s online services.',
      'Its source code is public, under the GNU General Public License (version 3 or later).',
      'It has AI tools, which are off until you switch them on.',
    ] },
    { h2: 'Beside other free tools' },
    { p: 'KiCad, EasyEDA and others are free too, each with its own file formats and its own way of working. Konium Designer is for people who want to stay in Altium Designer\'s files and habits. It reads and writes those tools\' files as well: see [Formats](formats/).' },
  ],
  related: ['altium-viewer', 'altium-on-mac-and-linux', 'altium-to-kicad'],
};

const macLinux = {
  slug: 'altium-on-mac-and-linux',
  h1: 'Open and edit Altium Designer files on macOS and Linux',
  short: 'Altium Designer files on macOS and Linux',
  title: 'Altium Designer files on macOS and Linux',
  description: 'Altium Designer is a Windows program. Konium Designer opens, edits and saves the same files in Chrome or Edge on macOS and Linux. Free, no virtual machine.',
  lead: 'Altium Designer is a Windows program. Konium Designer runs in Chrome or Edge on macOS and Linux as well as on Windows, and opens, edits and saves the same projects, schematics, boards and libraries. It is free.',
  img: ['assets/img/schematic.webp', 'A schematic sheet open in Konium Designer.', 'The same program on Windows, macOS and Linux.'],
  blocks: [
    { h2: 'How to start' },
    { steps: [
      'Open [konium.app/app](app/) in Chrome or Edge.',
      'To keep it as an app, [install it](download/). It then has a window of its own, starts from the apps menu or the dock, and works offline.',
      'Drop a project folder on the window, or choose File › Open Project... and pick the .PrjPcb file.',
    ] },
    { p: 'There is no virtual machine and no Windows to install: Konium Designer is the same program on all three systems.' },
    { h2: 'Browsers' },
    { p: 'Chrome and Edge give the full experience: Konium Designer opens a project\'s folder, saves files back where they came from and keeps its recent lists. In other browsers you choose a project\'s whole folder to open it, and saving downloads the file.' },
    { h2: 'With no internet' },
    { p: 'Installed, it works offline. It can also be [downloaded as one HTML file](download/#file) that opens in Chrome or Edge with no connection at all.' },
    { h2: 'With colleagues on Windows' },
    { p: 'The files are the same ones, not copies or conversions. A project edited on a Mac or a Linux computer opens in Altium Designer on Windows, and comes back. Saving rewrites only what you changed.' },
    { h2: 'Your files stay on your computer' },
    { p: LOCAL },
  ],
  related: ['altium-viewer', 'altium-alternative', 'open-pcbdoc'],
};

/* ─── Converters ───────────────────────────────────────────────────────────────────── */

const importSteps = (choose, add) => [
  RUN,
  `Choose File › Import Wizard. Under Select Type of Files to Import, choose ${choose}.`,
  add ?? 'Click Add Folder... to take the design\'s folder with everything it uses, or Add Files... for single files.',
  'Under Output Folder, click Browse... to choose where the converted project is saved. Left empty, the project opens unsaved.',
  'Click Import. The project opens, and the import\'s report goes to the Messages panel.',
];
const exportSteps = (type) => [
  RUN,
  'Open the Altium Designer project: drop its folder on the window, or choose File › Open Project... and pick the .PrjPcb file.',
  `Choose File › Export Wizard. Under Select Type of Files to Export, choose ${type}.`,
  'Under What to Export, tick Schematics, PCB and Libraries as wanted.',
  'Under Output Folder, click Browse... to choose a folder, where the files go in a folder named after the project. Left empty, they download as one zip.',
  'Click Export. The Messages panel lists what was written and anything left out.',
];
const RESULT = 'The converted project is in Altium Designer\'s formats: a .PrjPcb project with its .SchDoc schematics and its .PcbDoc board, and .SchLib and .PcbLib libraries beside it. Dropping the files on the window does the same as the wizard.';
const FREE = 'It is free, with no account, and it runs on your own computer, so the design is not uploaded anywhere.';

/**
 * A converter page. tools: the Formats table's rows for it, shown under "There and back";
 * imports: [Import Wizard type, what comes in, the files], and exports: [Export Wizard type, what
 * is written], each as the User Guide's tables have them (Reference › Files).
 */
const converter = ({ slug, name, pic, tools, toFirst = false, description, lead, choose, add, imports, exports, before, after, more = [], related }) => ({
  slug, converter: true, name, tools, imports, exports,
  h1: toFirst ? `Convert Altium to ${name}, and ${name} to Altium` : `Convert ${name} to Altium, and Altium to ${name}`,
  short: toFirst ? `Altium to ${name}, and back` : `${name} to Altium, and back`,
  title: toFirst ? `Convert Altium to ${name} and ${name} to Altium` : `Convert ${name} to Altium and Altium to ${name}`,
  description,
  lead: `${lead} ${FREE}`,
  blocks: [
    ...(toFirst ? ['out', 'in'] : ['in', 'out']).flatMap((dir) => dir === 'in' ? [
      { h2: `${name} to Altium` },
      ...(before ? [{ p: before }] : []),
      { steps: importSteps(choose ?? imports[0][0], add) },
      { shot: [`assets/img/import-${pic}.webp`, `Konium Designer's Import Wizard with ${imports[0][0]} chosen in the list of file types, the note under the list saying what is taken from them, the Files to Import list with its Add Folder... and Add Files... buttons, and the Output Folder field.`, `File › Import Wizard, with ${imports[0][0]} chosen.`], dialog: true },
      ...imports.map(([type, what, files]) => ({ label: imports.length > 1 ? `${type}.` : 'What comes in.', p: `${what} The files: ${files}.` })),
      { p: RESULT },
    ] : [
      { h2: `Altium to ${name}` },
      { steps: exportSteps(exports.map(([type]) => type).join(' or ')) },
      ...exports.map(([type, what]) => ({ label: exports.length > 1 ? `${type}.` : 'What is written.', p: what })),
      ...(after ? [{ p: after }] : []),
    ]),
    { h2: 'There and back' },
    { roundTrip: tools },
    { h2: 'Good to know' },
    { list: ['3D models are linked by name: add their folder in Preferences › PCB Editor › Models.', ...more, 'Other tools convert the same way: [Formats](formats/) lists them all.'] },
  ],
  related,
});

const kicad = converter({
  slug: 'altium-to-kicad', pic: 'kicad', name: 'KiCad', toFirst: true, tools: ['KiCad'],
  description: 'Convert an Altium Designer project to KiCad 6, 7 or 8 files, or a KiCad 6 or later project to .PrjPcb, .SchDoc and .PcbDoc files. Free, on your own computer.',
  lead: 'Konium Designer converts both ways. It writes an Altium Designer project as KiCad files, for KiCad 8 and later, for KiCad 7 or for KiCad 6, and it reads KiCad 6 and later projects and saves them as .PrjPcb, .SchDoc and .PcbDoc files.',
  add: 'Click Add Folder... and choose the KiCad project\'s folder, so that its sheets come with it.',
  imports: [['KiCad Design Files and Libraries', 'KiCad 6 and later: projects with their schematics and board, symbol libraries, footprint libraries (.pretty folders). A project that was exported from here with its .konium file comes back as it was, with what was changed in KiCad.', '.kicad_pro, .kicad_sch, .kicad_pcb, .kicad_sym, .kicad_mod']],
  exports: [['KiCad Project (KiCad 8 and later)', 'KiCad 8 files, which KiCad 8 and later open: the project with its net classes and design rules, the schematics, the board, symbol libraries of the symbols placed and of each schematic library, a footprint library (.pretty) of the board\'s and the PCB libraries\' footprints, the library tables and the 3D models the board uses. Dimensions go as KiCad\'s own where it has the kind, else as lines and texts; an extruded 3D body goes as a STEP file of its shape. Harnesses and directives are left out. With Way back ticked, the project itself goes along in a .konium file, and what is changed in KiCad comes back into it. A board that was read from KiCad goes back on the page it had, where it was on it; a board made here is centred on a page that fits it. A project read from KiCad 9 or 10 keeps what those versions added and then needs that KiCad or later (the report says so): for an older KiCad choose the KiCad 7 type.'], ['KiCad Project (KiCad 7) and (KiCad 6)', 'The same project in the file version of KiCad 7 or of KiCad 6. KiCad refuses a file of a version newer than itself, so choose the oldest KiCad that must open the files. What the older version has no place for is written with what it has or left out, and the report lists it: KiCad 7 keeps no nets on copper drawings; KiCad 6 also has no text boxes (they are written as texts), no net class directives, no pictures on a board, and only lines on a sheet (rectangles, circles and arcs become polylines).']],
  more: ['A KiCad project file opened on its own opens the wizard, so that you can add its folder.', 'With Way back ticked in the Export Wizard, a project that somebody works on in KiCad comes back as the project it was, with what was changed in KiCad done to it: import the folder it went as.'],
  related: ['open-pcbdoc', 'eagle-to-altium', 'easyeda-to-altium'],
});

const eagle = converter({
  slug: 'eagle-to-altium', pic: 'eagle', name: 'EAGLE', tools: ['EAGLE'],
  description: 'Convert EAGLE 6 and later schematics, boards and libraries to Altium Designer files, or an Altium project to EAGLE 6, 7 or 9 files. Free, on your own computer.',
  lead: 'Konium Designer converts both ways. It reads EAGLE 6 and later schematics, boards and libraries and saves them as .SchDoc, .PcbDoc and library files, and it writes an Altium Designer project as EAGLE files, for EAGLE 9 and Fusion or for EAGLE 6 and 7.',
  imports: [['EAGLE Design Files and Libraries', 'EAGLE 6 and later: schematics, boards and libraries. A schematic and a board of one name become one project.', '.sch, .brd, .lbr']],
  exports: [['EAGLE Design Files (EAGLE 9, Fusion)', 'EAGLE 9 XML, which EAGLE 9 and Fusion Electronics open: the schematic (.sch) and board (.brd) of one name, and a library (.lbr) of the devices and packages they use. Harnesses, images and directives are left out. Files read from EAGLE and unchanged are written as they were; a board where only parts were moved and nets rerouted keeps the rest of EAGLE\'s file.'], ['EAGLE Design Files (EAGLE 6 and 7)', 'The same files marked as EAGLE 6\'s, for EAGLE 6 and EAGLE 7, which refuse a file of a newer version. Nothing in the files is newer than EAGLE 6\'s format. A schematic or board read from EAGLE 8 or later is written anew.']],
  more: ['EAGLE 5 and earlier saved binary files, which are not read: save them again in EAGLE 6 or later first.'],
  related: ['altium-to-kicad', 'easyeda-to-altium', 'open-pcbdoc'],
});

const easyeda = converter({
  slug: 'easyeda-to-altium', pic: 'easyeda', name: 'EasyEDA', tools: ['EasyEDA'],
  description: 'Convert EasyEDA Standard and Pro projects to Altium Designer files, or an Altium Designer project to EasyEDA files. Free, on your own computer.',
  lead: 'Konium Designer converts both ways. It reads EasyEDA Standard and Pro projects and libraries and saves them as .SchDoc, .PcbDoc and library files, and it writes an Altium Designer project as EasyEDA Standard source files or as an EasyEDA Pro project.',
  imports: [['EasyEDA Design Files and Libraries', 'EasyEDA Standard schematics, boards and project backups; EasyEDA Pro projects (each board a project), libraries, footprints and symbols.', '.json, .zip, .epro, .epro2, .elibz, .elibz2, .efoo, .esym']],
  exports: [
    ['EasyEDA Source Files', 'EasyEDA Standard source files (.json): the schematics as one schematic, and the board. Harnesses, images and directives are left out.'],
    ['EasyEDA Pro Project', 'An EasyEDA Pro project (.epro): a page for each sheet, the board, and the symbols, footprints and devices they use; every wire named by its net, power ports as net flags, ports as net ports, pours with their poured copper. Harnesses, images and directives are left out.'],
  ],
  after: 'EasyEDA Pro imports the .epro file with File › Import › EasyEDA Professional.',
  related: ['altium-to-kicad', 'eagle-to-altium', 'open-pcbdoc'],
});

const orcad = converter({
  slug: 'orcad-allegro-to-altium', pic: 'orcad', name: 'OrCAD and Allegro', tools: ['OrCAD Capture', 'Allegro and OrCAD PCB Editor'],
  description: 'Convert OrCAD Capture designs and Allegro boards to Altium Designer files, or an Altium Designer project to ASCII files Cadence\'s importers read. Free.',
  lead: 'Konium Designer converts both ways. It reads OrCAD Capture designs and Allegro boards and saves them as .SchDoc and .PcbDoc files, and it writes an Altium Designer project in the ASCII form that Cadence\'s own importers read.',
  choose: 'OrCAD Designs and Libraries Files for Capture designs and libraries, Allegro Design Files for boards, or Fabmaster Files for the text files Allegro writes of a board',
  imports: [
    ['OrCAD Designs and Libraries Files', 'OrCAD Capture designs (16.0 and later) with their parts as a schematic library, and Capture libraries. A board of the design\'s name becomes its PCB.', '.dsn, .olb, .brd'],
    ['Allegro Design Files', 'Allegro and OrCAD PCB Editor boards, 16.0 to 19: layers, components, nets, tracks, vias, shapes as polygon pours, keep-outs, drawings and text, constraint sets as rules, and the symbols as a PCB library.', '.brd'],
    ['Fabmaster Files', 'Boards as Allegro and OrCAD PCB Editor write them for test and assembly programs (a text file, usually named cds2f_ and the board\'s name). Of use where the .brd itself is of a version that is not read, or only this file was sent. The parts come in with their pads (each layer\'s shape, slots, shapes of their own, mask and paste), the tracks and arcs, vias, dynamic shapes as polygons with the copper they are poured with, other shapes, the board\'s edge and cutouts, route and via keep-outs, and the drawings and texts of every class on layers of their names. The file does not hold the constraints: the board has this program\'s usual rules.', '.txt, .fab'],
  ],
  exports: [['OrCAD and Allegro (ASCII Files)', 'The project, its sheet tree, every schematic and the board in ASCII form, for the importers in OrCAD Capture and PCB Editor 17.2 and later. Embedded images and 3D models aren\'t carried.']],
  related: ['pads-to-altium', 'altium-to-kicad', 'open-pcbdoc'],
});

const pads = converter({
  slug: 'pads-to-altium', pic: 'pads', name: 'PADS', tools: ['PADS'],
  description: 'Convert PADS Logic and PADS Layout ASCII files to Altium Designer files, or an Altium Designer project to PADS ASCII files. Free, on your own computer.',
  lead: 'Konium Designer converts both ways. It reads PADS Logic and PADS Layout ASCII files and saves them as .SchDoc and .PcbDoc files, and it writes an Altium Designer project as PADS ASCII files.',
  before: 'Konium Designer reads PADS\'s ASCII exports, not its own design files: export the schematic and the board from PADS as ASCII first.',
  more: ['ASCII files from PADS 2005 to VX are read, and from PowerLogic and PowerPCB before them.'],
  imports: [['PADS ASCII Design Files', 'PADS Logic and PADS Layout ASCII exports: schematics with their part types as a schematic library, boards with their decals as a PCB library. A schematic and a board of the same name become one project.', '.asc, .txt']],
  exports: [['PADS ASCII Design Files', 'PADS Logic (.txt) and PADS Layout (.asc) ASCII files for PADS 9.x and later. Harnesses, images and directives are left out.']],
  related: ['orcad-allegro-to-altium', 'altium-to-kicad', 'open-pcbdoc'],
});

const diptrace = converter({
  slug: 'diptrace-to-altium', pic: 'diptrace', name: 'DipTrace', tools: ['DipTrace'],
  description: 'Convert DipTrace XML files to Altium Designer files, or an Altium Designer project to DipTrace XML files. Free, on your own computer.',
  lead: 'Konium Designer converts both ways. It reads DipTrace\'s XML files and saves them as .SchDoc, .PcbDoc and library files, and it writes an Altium Designer project as DipTrace XML files.',
  before: 'DipTrace\'s own binary files (.dch, .dip, .eli) are not read. Export them as DipTrace XML first: File › Export › DipTrace XML in Schematic Capture and PCB Layout, and Library › Export › DipXML in its library editors.',
  imports: [['DipTrace XML Files', 'DipTrace\'s XML export (File › Export › DipTrace XML; Library › Export › DipXML for libraries): schematics, boards, component and pattern libraries. A schematic and a board of one name become one project; DipTrace\'s binary files are named, not read.', '.dchxml, .dipxml, .elixml, .libxml']],
  exports: [['DipTrace XML Files', 'DipTrace XML: the schematic (.dchxml), the board (.dipxml) and a component library (.elixml) of the components and patterns they use; files read from DipTrace and unchanged are written as they were. Harnesses, images and directives are left out.']],
  related: ['eagle-to-altium', 'altium-to-kicad', 'open-pcbdoc'],
});

/**
 * A page for a tool whose designs come in and are not written back. brings: what comes in, each a
 * sentence of the User Guide's table for it (Reference › Files); tools: its rows of the Formats table.
 */
const importer = ({ slug, name, pic, h1, short, description, lead, before, choose, add, imports, brings, tools, more = [], related }) => ({
  slug, importer: true, name, tools, imports, brings, h1: h1 ?? `Convert ${name} to Altium`, short: short ?? `${name} to Altium`, description, lead: `${lead} ${FREE}`,
  blocks: [
    { h2: 'How to convert' },
    ...(before ? [{ p: before }] : []),
    { steps: importSteps(choose ?? imports[0][0], add) },
    { shot: [`assets/img/import-${pic}.webp`, `Konium Designer's Import Wizard with ${imports[0][0]} chosen in the list of file types, the note under the list saying what is taken from them, the Files to Import list with its Add Folder... and Add Files... buttons, and the Output Folder field.`, `File › Import Wizard, with ${imports[0][0]} chosen.`], dialog: true },
    { p: RESULT },
    { h2: 'What comes in' },
    { list: brings },
    { p: `The files: ${imports.map(([, ext]) => ext).join(', ')}. Not written back: a design from there goes on as Altium Designer files.` },
    { h2: 'Good to know' },
    { list: [...more, 'What could not be taken as it was is named in the Messages panel, so that you know where to look.', 'Other tools\' designs come in the same way: [Formats](formats/) lists them all.'] },
  ],
  related,
});

const proteus = importer({
  slug: 'proteus-to-altium', pic: 'proteus', name: 'Proteus', tools: ['Proteus'],
  description: 'Convert Proteus 7, 8 and 9 designs and libraries to Altium Designer files: schematics, board and footprints from .pdsprj, .dsn, .lyt and .lib. Free.',
  lead: 'Konium Designer reads Proteus projects, schematics, boards and libraries as Proteus saves them, and saves them as .PrjPcb, .SchDoc, .PcbDoc and library files.',
  imports: [['Proteus Design Files', '.pdsprj, .dsn, .lyt, .lib']],
  brings: [
    'The connections and the pin numbers are the file\'s own, and names join as they do in Proteus: a power terminal\'s in the whole design, any other in its sheet or sub-circuit.',
    'The simulator\'s probes and generators are drawn as they are, its graphs left out.',
    'The board comes with its parts, pads of every style (polygons and pad stacks too), tracks, vias, drawings, texts and dimensions, its edge as the board shape, its stack-up, its net classes and clearances as rules, a footprint library, and the boxes that Proteus shows its parts as in 3D.',
    'A zone is a polygon pour with its gap, relief and narrowest width, poured again here; an empty zone is a cutout.',
    'A library of packages becomes a footprint library; add both files together and the symbols look for their footprints in it.',
  ],
  more: ['Proteus takes pads of one number in a part for joined inside it: the Messages panel names those parts.'],
  related: ['eagle-to-altium', 'altium-to-kicad', 'open-pcbdoc'],
});

const ltspice = importer({
  slug: 'ltspice-to-altium', pic: 'ltspice', name: 'LTspice', tools: ['LTspice'],
  description: 'Convert LTspice schematics (.asc) to Altium Designer .SchDoc files, with their simulation set-up, and run them in Konium Designer. Free, on your own computer.',
  lead: 'Konium Designer reads LTspice schematics and saves them as .SchDoc sheets that can be simulated, and that a board can be made from.',
  imports: [['LTspice Schematics', '.asc, .asy']],
  add: 'Click Add Files... and choose the schematic, with the symbols (.asy) and models (.lib, .sub) of any maker\'s parts it uses; or Add Folder... for the folder that holds them.',
  brings: [
    'Parts, wires, net names, ports, drawings and texts come in where they were; a block\'s own schematic, given with it, is a sheet of its own.',
    'The .tran, .ac, .dc, .noise and .tf directives become the simulation set-up.',
    'The others (.param, .func, .model, .step, .ic) are kept in a model file, which a box on the sheet brings in.',
    'LTspice\'s general symbols need no files.',
    'LTspice\'s logic parts, its plain and universal amplifiers and its 555 have stand-ins of Konium Designer\'s own.',
    'Not simulated: transmission lines, .meas, and the parts that Messages names.',
  ],
  more: ['LTspice keeps the models of its transistors and diodes in lists of its own: add standard.bjt, standard.dio, standard.mos or standard.jft too when Messages says that a model is missing.', 'Design › Simulate › Mixed Sim runs it, with the set-up it came with.'],
  related: ['open-schdoc', 'altium-alternative', 'proteus-to-altium'],
});

const geda = importer({
  slug: 'geda-to-altium', pic: 'geda', name: 'gEDA and Lepton EDA', tools: ['gEDA and Lepton EDA'],
  description: 'Convert gEDA and Lepton EDA schematics, and gEDA PCB or pcb-rnd boards, to Altium Designer files. Free, and it runs on your own computer.',
  lead: 'Konium Designer reads the schematics and symbols of gEDA and Lepton EDA and the boards and footprints of gEDA PCB, and saves them as .SchDoc, .PcbDoc and library files.',
  imports: [['gEDA and Lepton EDA Files', '.sch, .sym, .pcb, .fp']],
  brings: [
    'A schematic is a project of its sheet with a schematic library of its parts: the slots of a package are the units of one component, and supplies that a symbol has by name (net=Vcc:14) are hidden pins.',
    'Nets, buses, net names, power symbols, attributes, drawings, texts and pictures come in where they were.',
    'A board of the schematic\'s name, given with it, is in the same project, its nets named as on the sheets.',
    'The file says no net on its tracks, vias and polygons: they get the net of the pins they join.',
    'Polygons become polygon pours, their thermals Polygon Connect Style rules, and their distances clearance rules.',
  ],
  more: ['Symbols kept in the schematic and the general ones of gEDA need no files: add the others (.sym) with the schematic.', 'pcb-rnd\'s boards are read when they are saved in gEDA PCB\'s format.'],
  related: ['altium-to-kicad', 'eagle-to-altium', 'open-pcbdoc'],
});

const pcad = importer({
  slug: 'pcad-to-altium', pic: 'pcad', name: 'P-CAD', tools: ['P-CAD'],
  description: 'Convert P-CAD schematics, boards and libraries, saved as binary or ASCII, to Altium Designer files: .SchDoc, .PcbDoc, .SchLib and .PcbLib. Free.',
  lead: 'Konium Designer reads P-CAD schematics, boards and libraries, as P-CAD saves them or as ASCII, and saves them as .SchDoc, .PcbDoc and library files.',
  imports: [['P-CAD Files', '.sch, .pcb, .lib, .lia']],
  brings: [
    'A schematic is a project of its sheets with a schematic library of its parts: the gates of a package are the units of one component, and supply pins that no symbol shows are hidden pins.',
    'Wires, buses, ports, net names, power symbols, attributes, drawings, texts and the title block come in where they were, and nets keep their names.',
    'A board comes with its parts, pads (of a shape of their own too), tracks, vias, copper pours, cutouts, keep-outs, planes, texts, clearances and net classes as rules, and a PCB library; a plane cut into pieces is a signal layer with a polygon for each.',
    'The board of a schematic\'s name, given with it, is in the same project, its nets named as on the sheets, and Messages names what differs between the two.',
    'A library gives a schematic library of its components and a PCB library of its patterns; a component whose pins have other numbers than the pads has a pin map.',
  ],
  more: ['Saved files were checked with P-CAD 2004; when one of another version does not open, save it as ASCII in P-CAD and import that.'],
  related: ['cadstar-to-altium', 'orcad-allegro-to-altium', 'open-pcbdoc'],
});

const cadstar = importer({
  slug: 'cadstar-to-altium', pic: 'cadstar', name: 'CADSTAR', tools: ['CADSTAR'],
  description: 'Convert CADSTAR archives, schematics (.csa) and boards (.cpa), and CADSTAR libraries to Altium Designer files. Free, on your own computer.',
  lead: 'Konium Designer reads CADSTAR\'s archives, a schematic (.csa) and a board (.cpa), and its libraries, and saves them as .SchDoc, .PcbDoc and library files.',
  before: 'CADSTAR\'s own .scm and .pcb files are binary and are not read: make the archives of them in CADSTAR first.',
  imports: [['CADSTAR Files', '.csa, .cpa, .lib']],
  brings: [
    'A schematic is a project of its sheets with a schematic library of its parts: the gates of a part are the units of one component, supplies are power ports, references from sheet to sheet are ports, and blocks are sheet symbols.',
    'The board given with it goes in the same project: layers, pad and via shapes with their mask and paste openings, slots, parts on both sides, tracks and arcs, texts, dimensions, drawings, copper areas as polygons with the copper they are poured with in the file, areas with no tracks or vias as keep-outs, spacing and route codes as rules.',
    'Libraries given together (symbols .csa, footprints .cpa, parts .lib) make one schematic library and one PCB library.',
    'Checked with archives of CADSTAR 8 to 2020.',
  ],
  related: ['pcad-to-altium', 'pads-to-altium', 'open-pcbdoc'],
});

const sisters = importer({
  slug: 'circuitstudio-circuitmaker-solidworks-pcb', pic: 'sisters', name: 'CircuitStudio, CircuitMaker and SOLIDWORKS PCB', tools: ['CircuitStudio, CircuitMaker and SOLIDWORKS PCB'],
  h1: 'Open CircuitStudio, CircuitMaker and SOLIDWORKS PCB files as Altium files', short: 'CircuitStudio, CircuitMaker and SOLIDWORKS PCB',
  description: 'Open .CSPcbDoc, .CMPcbDoc and .SWPcbDoc boards without their programs and save them as .PcbDoc, Altium Designer\'s own format. Free, on your own computer.',
  lead: 'Konium Designer opens the projects of CircuitStudio, CircuitMaker and SOLIDWORKS PCB, and saves their boards as .PcbDoc files.',
  choose: 'CircuitStudio, CircuitMaker and SOLIDWORKS PCB Files',
  before: 'With a whole project there is nothing to import: open its .PrjPcb or its folder with File › Open Project..., and its board opens as a .PcbDoc of the same name. For boards on their own, or files picked one by one, there is the wizard:',
  imports: [['CircuitStudio, CircuitMaker and SOLIDWORKS PCB Files', '.CSPcbDoc, .CMPcbDoc, .SWPcbDoc']],
  brings: [
    'Boards of these three programs, with everything they hold: layers and stack, parts, nets, copper, polygons as they are poured, rules, classes, texts, 3D models.',
    'Save writes that .PcbDoc beside the board it came from, which is not changed, and the project then lists the .PcbDoc.',
    'These programs keep net names in capitals on the board: Design › Update PCB takes Vin on a sheet and VIN on the board for one net.',
  ],
  more: ['Their schematics and libraries (.SchDoc, .SchLib, .PcbLib) are in Altium Designer\'s own formats and open as they are.'],
  related: ['open-pcbdoc', 'open-schdoc', 'altium-viewer'],
});

/* ─── An agent of one's own ─────────────────────────────────────────────────────────── */

const agent = {
  slug: 'ai-agent-altium',
  h1: 'Let an AI agent read Altium Designer files',
  short: 'Let an AI agent read Altium files',
  title: 'Let an AI agent read Altium files',
  description: 'Give your AI agent a tool for .PrjPcb, .SchDoc and .PcbDoc files: trace pins and nets, compare versions, run the checks. Free, on your own computer.',
  lead: 'A .SchDoc is a binary file, and an AI agent can make little of it by itself. Konium Designer\'s command-line tool answers its questions: what a pin is joined to, which parts there are, what changed since the last version. It can make a board as well.',
  img: ['whats-new/26.282-agents.webp', 'A terminal with four commands and their answers: a microcontroller\'s pin followed through a resistor to a connector, chips found by their package, and two versions of a board compared.', 'What the tool answers. An agent gets the same.'],
  blocks: [
    { h2: 'What it is for' },
    { list: [
      'Firmware: does the pin setup in the code agree with the schematic? The agent traces each pin and lays the two side by side.',
      'Bring-up and repair: where does pin 7 of this connector go? A net is followed over all sheets, and on through a series resistor, a ferrite, a fuse or a jumper.',
      'Review: what changed between two versions? Parts, values, nets, and every pin that is on another net now.',
      'A first draft: a board from a description, out of circuit blocks drawn from makers\' datasheets.',
    ] },
    { h2: 'What you need' },
    { p: 'An AI agent that runs on your computer, Node 22 or later, and one file: [konium-cli.mjs](download/#cli). It opens Altium Designer projects, sheets and boards, and imports the files of KiCad, EAGLE, OrCAD, Allegro and others. No licence and no account.' },
    { h2: 'As a skill' },
    { p: 'A skill is a folder with instructions that the agent reads when a task calls for them. The tool writes it, with a copy of itself inside. Name the folder your agent keeps its skills in:' },
    { table: { head: ['Agent', 'Command'], rows: [
      ['Claude Code', '`node konium-cli.mjs skill ~/.claude/skills` ([where its skills are kept](https://code.claude.com/docs/en/skills))'],
      ['Codex', '`node konium-cli.mjs skill ~/.agents/skills` ([where its skills are kept](https://learn.chatgpt.com/docs/build-skills?surface=cli))'],
      ['Others', 'The folder is in the agent\'s own documentation.'],
    ] } },
    { p: 'Then ask in your own words: "Which pins of the microcontroller does this board use, and does board.h agree?"' },
    { h2: 'As an MCP server' },
    { p: 'Agents that take tools over the Model Context Protocol start the server themselves. Most have a settings file with an entry like this, with your own paths:' },
    { p: '`{"mcpServers": {"konium": {"command": "node", "args": ["C:/Tools/konium-cli.mjs", "mcp", "C:/Projects"]}}}`' },
    { p: 'In Claude Code it is one command ([its documentation](https://code.claude.com/docs/en/mcp)): `claude mcp add konium -- node /tools/konium-cli.mjs mcp /projects`' },
    { h2: 'A board from a description' },
    { p: 'The agent picks from forty-one circuit blocks and names them in a list. The program works out the values, draws the schematic, places and routes the board, checks it and writes the board house\'s files. A list with a fault in it makes nothing: the agent is told what is wrong. Over MCP this needs a folder to write into: `--write C:/Boards` at the end.' },
    { shot: ['whats-new/26.282-make.webp', 'A terminal: a request for a garden watering controller becomes a board of 30 parts on two layers, with every connection routed, eight checks and the files for the board house.', 'A request in, a checked board out. The notes on the blocks are left out of the picture.'] },
    { h2: 'What stays where it is' },
    { p: 'The tool makes no connections. As a server it reads only the folders you name, and writes nothing without a folder for that. What the agent reads of your design goes to whoever runs its model, as everything else it reads does.' },
    { h2: 'What it can\'t do' },
    { list: [
      'Judge a design. It says what is drawn, and the agent says what it makes of that. Either can be wrong.',
      'Build what the blocks don\'t cover. There is nothing for mains voltage, and nothing a person\'s life may depend on.',
      'Replace a look before you order: read the schematic, and open the Gerber files in a second viewer.',
    ] },
  ],
  related: ['open-schdoc', 'altium-viewer', 'altium-to-kicad'],
};

/* ─── A schematic that is only there as a PDF ────────────────────────────────────────── */

const published = {
  slug: 'pdf-schematic-to-altium',
  h1: 'Turn a PDF schematic into an Altium Designer project',
  short: 'PDF schematic to Altium',
  title: 'PDF schematic to Altium Designer',
  description: 'Redraw a published schematic (a PDF, a scan or a picture) as .SchDoc sheets with real parts, wires and nets. Free, in the browser, on your own computer.',
  lead: 'A reference design comes as a PDF, and the usual way to use it is to draw it again by hand. Konium Designer does the drawing: every page becomes a .SchDoc sheet in a .PrjPcb project, with a .SchLib of its symbols. You do the checking.',
  img: ['whats-new/27.004-page.webp', 'A published schematic and the sheet made of it, side by side: on the left the sheet of a motor controller in the schematic editor, its parts, wires and names as real ones, on the right the Original panel with the same part of the PDF\'s page.', 'The sheet, and the page it was made from beside it.'],
  blocks: [
    { h2: 'Redraw it' },
    { steps: [
      'Open [Konium Designer](app/) and click PDF to Schematic at the top of the window, or drop the file on the window. It takes a .pdf, a .png or a .jpg.',
      'Tick the pages you want. The schematics among them are ticked already.',
      'Click Redraw. The project opens with its first sheet. Nothing is sent anywhere, and no AI service is asked.',
    ] },
    { h2: 'Check it' },
    { p: 'The Messages panel lists what the reader was unsure of. Double-click an entry: the sheet goes to the place, and the Original panel shows the same place on the page. Look above all at pin numbers, at where wires join or only cross, and at net names, as one wrong letter makes two nets of one.' },
    { table: { head: ['The page', 'What to expect'], rows: [
      ['A PDF that a schematic editor printed', 'The best case: lines are lines, and text is text.'],
      ['A PDF whose letters were turned into lines', 'The drawing is exact, and the words are read letter by letter.'],
      ['A scan, or a picture of a page', 'Most of it, with words to correct. Colour and 300 dots to the inch or more help.'],
      ['A drawing made by hand', 'Not read.'],
    ] } },
    { h2: 'Give the parts footprints' },
    { p: 'A drawing seldom says which footprint a part has. Tools › Find Footprints lists the parts that have none, with what each may take and why: its number, the package written beside it, or the size you choose for chip parts. What is a guess is never ticked for you. Then Design › Update PCB Document takes the parts to a board.' },
    { shot: ['whats-new/27.004-footprints.webp', 'The Find Footprints window over a schematic: kinds of part with their value, pins, footprint and the reason for it, the sure ones ticked. At the right the footprint of the line chosen is drawn, with its library and the words Every pin has a pad.', 'Find Footprints: the sure ones are ticked, the rest waits for a look.'] },
    { h2: 'What comes out' },
    { p: 'An ordinary project in Altium Designer\'s formats: .SchDoc sheets with real components, wires, net labels, power ports and sheet symbols, and a .SchLib. Save it, go on in Konium Designer, or open it in Altium Designer. From a command line it is `node konium-cli.mjs schematic Board.pdf --footprints 0603`.' },
    { h2: 'What it can\'t do' },
    { list: [
      'Know more than the page shows. Hidden supply pins, parameters and footprints are not in a print unless it says them.',
      'Be taken on trust. It is a reading: compare every sheet with its page before you order a board.',
      'Give you the right to the design. Mind the licence of what you redraw.',
    ] },
  ],
  related: ['open-schdoc', 'ai-agent-altium', 'altium-alternative'],
};

export const GUIDES = [openPcbDoc, openSchDoc, published, viewer, agent, alternative, macLinux, kicad, eagle, easyeda, orcad, pads, diptrace, proteus, ltspice, geda, pcad, cadstar, sisters];
