# Format status

**Verified** = checked against an independent implementation or real Altium output.
**Cross-checked** = our read order matches KiCad's open-source Altium importer (facts only; our own code).
**Self-consistent** = our reader and writer agree, from public descriptions; not yet checked on
real files. Nothing below is "verified" against Altium itself until the corpus runner passes and
edited files open cleanly in a licensed Altium.

| Item | Status | Notes |
|---|---|---|
| CFB container read/write | Verified | olefile + LibreOffice .xls/.doc; DIFAT; valid red-black directory |
| Schematic record framing (u32: size + kind byte) | Self-consistent | |
| Property bags, %UTF8% twins, cp1252 | Self-consistent | Lossless for unmodified bags |
| Schematic coordinates `X*100000 + X_FRAC` | Cross-checked (KiCad importer) | X in 10 mil steps |
| Sheet sizes by SHEETSTYLE | Cross-checked (KiCad importer) | Table in `model/sch.ts` |
| Font SIZE → drawn text | Cross-checked (KiCad importer) | A font of SIZE n has an em of n × 9 mil (measured on the desktop software's own prints; capitals about 6 mil a point); scalable in Preferences |
| Text ORIENTATION 2 / 3 | Cross-checked (KiCad importer) | Drawn upright (0° / 90°) with horizontal justification flipped |
| Text anchor | Visual match | Bottom of the character cell (GDI), not the baseline; switchable in Preferences |
| Sheet record's KONIUMPDF (Konium's own) | Ours | `page;k;x;y;file`: the page of a PDF the sheet was redrawn from, sheet units (10 mil) for a point of the page, and where the page's lower left corner lies; the file is a document of the project. Other programs leave it alone |
| Overlines `R\S\T\` | Implemented | Character followed by `\` gets a bar |
| Pin PINCONGLOMERATE bits | Cross-checked (KiCad importer) | orient 0–1, hidden 2, show name 3, show designator 4, locked 6 |
| OWNERINDEX = index after header (0-based) | Cross-checked (KiCad importer) | Removal renumbers it |
| Power port STYLE 0–10 geometry | Cross-checked (KiCad importer) | `editors/sch/powerPort.ts`; ISCROSSSHEETCONNECTOR drawn as off-sheet connector (python-altium) |
| Pin SYMBOL_INNER / INNEREDGE / OUTEREDGE / OUTER | Values cross-checked (KiCad); dot and clock sizes from python-altium; other IEEE marks estimated | `editors/sch/symbols.ts`, compare with `Symbols.SchDoc` in Altium |
| Pin Direction triangles, pin name/designator margins | Option names from Altium docs; sizes estimated | Preferences › Schematic |
| Port STYLE / IOTYPE / ALIGNMENT, vertical ports run upward | Cross-checked (KiCad importer) | Point depth = height / 2 (python-altium) |
| Sheet entry SIDE, DISTANCEFROMTOP (100 mil units + _FRAC1) | Cross-checked (KiCad importer, python-altium) | Outline 200 × 100 mil (python-altium) |
| Junction SIZE, automatic junctions | Smallest = Ø40 mil (python-altium); larger sizes estimated | Automatic junctions aren't stored by Altium; drawn where ≥ 3 connections meet |
| No ERC | python-altium | Thin cross ±30 mil |
| SchLib binary pin records | Decoded (layout as KiCad's importer documents it); PinFrac / PinWideText not read yet | Written by `writeSchLib` |
| PCB text-record streams (Board6, Nets6, Components6 …) | Self-consistent | |
| PCB primitive framing (tag + N subrecords) | Self-consistent | Pads 6, Texts 2, others 1 |
| Tracks6 / Arcs6 / Vias6 / Fills6 / Texts6 / Pads6 field offsets | Cross-checked (KiCad importer); renders a real board | `formats/altium/pcbLayouts.ts` — one table drives read and patch |
| Layer ids V6 / V7 / V8 | Provisional | `model/layers.ts` |
| Texts6 extended fields (comment/designator flags, TrueType font, WideStrings index) | Cross-checked (KiCad importer) | Hidden per component NAMEON / COMMENTON |
| Texts6 inverted and frame fields: inverted 110, its border 111 (i32), the box's width 124 and height 128 (i32), the text's place in it 132 (1 to 9: left, centre, right by top, middle, bottom), frame 230 | From public boards with their own programs' Gerber files (26.262) | A text of several lines always has the frame flag. An inverted text without it is boxed by its border; with it the box is the frame's, the text the border in from its side |
| How a text is drawn from its record: a TrueType height is the font's Windows cell (ascent and descent together), the position its baseline and first ink, no kerning; a stroke text's unit is a sixth of its height; a frame's lines stand on their own lowest ink, a fifth of a capital's height between them, folded at spaces | From the same boards: 4,147 of 4,305 stroke texts with every stroke within 0.25 mil | `model/textShapes.ts`, `formats/gerber/stroke.ts`, `formats/gerber/strokeGrid.ts` |
| WideStrings6 (u32 count header; entries u32 index, u32 byte length with the NUL, UTF-16LE) | Cross-checked (KiCad importer); byte layout as AD17 boards | Unicode text for Texts6 (index at TEXT offset 115). AD17 gives every text an entry; a new text (index 0xFFFFFFFF) is given the next one when Texts6 is written |
| Regions6 (f64 vertices) / ShapeBasedRegions6 (shape vertices with arcs) | Cross-checked (KiCad importer); 170 AD boards: the same regions in both, in the same order | Poured copper drawn; cutouts and cavities outlined. Each region taken once (Regions6's); its ShapeBasedRegions6 twin written back as read while the region is unchanged, made again from it (straight edges) after an edit |
| Design Rule Checker Options6 (one text record: RULESETTOCHECK and ONLINERULESETTOCHECK as rule kind numbers, MAXVIOLATIONCOUNT, REPORTDRILLEDSMTPADS, REPORTINVALIDMULTILAYERPADS, VERIFYSHORTINGCOPPER, REPORTBROKENPLANES, REPORTDEADCOPPER with DEADCOPPERMINAREA in internal units squared, REPORTSTARVEDTHERMALS with MINSTARVEDCOPPERPERCENT) | 160 AD boards | Rules To Check per board; AD 20–24's commonest sets are the defaults for boards without it; the Report Options as warnings |
| Rules6 keys of rarer kinds: MaximumViaCount LIMIT (VIACOUNT, MAXVIACOUNT read too), PermittedLayers TOP LAYER_V5 / BOTTOM LAYER_V5, BackDrilling MAXSTUBLENGTH / USETOPBACKDRILL / USEBOTTOMBACKDRILL / HOLEOVERSIZE, Creepage DISTANCE / IGNOREINTERNALLAYERS / APPLYTOPOLYGONPOUR, ReturnPath GAP / EXCLUDEPADORVIASVOIDS, testpoint usage VALID (0 required, 1 prohibited, 2 don't care) / ALLOWMULTIPLE | no AD board in the corpus has them [est: AD's API property names, other readers] | Checked by DRC |
| Assembly testpoint marks: Pads6 subrecord 5 bytes 118 / 119, Vias6 bytes 207 / 208 (records of 246 bytes or more), bit 0x01, top / bottom | no sample [est] | Assembly Testpoint Style and Usage |
| WaivedViolations (text records: RULEINDEX into Rules6, PRIM1KIND / PRIM1INDEX, PRIM2KIND / PRIM2INDEX — Track, Arc, Pad, Via, Fill, Text, Region, PolyRegion, Component, Net, DifferentialPair, Board — CREATEDAT, AUTHORTITLE, COMMENT) | 12 AD boards; their waived violations are the ones Konium finds | Waived violations left out of DRC; kept verbatim on save [est: indices after an edit that renumbers primitives] |
| Rules6 ([2-byte prefix][u32 len][props] per rule; the prefix is the rule kind's number: Clearance 0, Width 2, MatchedLengths 4, PlaneConnect 6, RoutingTopology 7 … UnpouredPolygon 62) | Cross-checked (KiCad importer skips the same 2 bytes); kind numbers as real boards | Re-framed byte-identically; new and changed rules written with their kind's number; rewritten only after Design › Rules changes. Keys: RULEKIND, NAME, PRIORITY, ENABLED, SCOPE1/2EXPRESSION, NETSCOPE, GAP, MINLIMIT, PREFEREDWIDTH (sic), MAXLIMIT … |
| Classes6 (KIND 0 = net class, members M0…Mn) | Cross-checked (KiCad importer) | Used by InNetClass() scopes |
| Components6 written by the ECO (SOURCEDESIGNATOR, SOURCEUNIQUEID \ID, PATTERN, X/Y, ROTATION " 9.00000000000000E+0001") | Self-consistent | Key set modelled on Altium's; check a board updated here in Altium |
| Board6 for a new board (2300 keys, as AD17 writes them): a primitive header; FILENAME, KIND, VERSION 5.01, DATE, TIME, origin and grids; the board shape as a polygon (vertices with the closing copy, POUROVERSTYLE 2, POURINDEX -1); sheet; PLANE1–16NETNAME; V9 master stack, substack, stack entries (with the substack's {GUID}CONTEXT / USEDBYPRIMS) and cache (system layers, the stack, spare mid-layers and planes, drill guide, keep-out, mechanical 1–16, drill drawing, mechanical 17–32); V8 master stack, substack and entries; TOP… / BOTTOM… masks; legacy LAYER1–82 (top overlay / paste / solder NEXT = 1, bottom ones PREV = 32) and LAYERV7_0–15; LAYERPAIR0 in the substack; TOGGLELAYERS (82 digits); place markers, routing directions, last widths; five layer sets; view, GR0 grid and snap options; UNIQUEID. AD ends the value before each RECORD=Board with a CR | Key for key as a board saved by AD17, but the 2D / 3D view configurations and impedance formulas | AD17 crashed on a thinner Board6 ("Access violation … loading section Board6"). Layer Stack Manager keeps the V9 cache (a layer joining the stack moves to the end, as AD17 does) and the All / Signal / Plane layer sets in step. A library header (Library/Data) carries the same layer system, grids and layer sets: with only a few layer names AD17 showed one layer tab and multi-layer pads without copper or holes. Konium's earlier thin library headers are replaced on saving |
| PcbDoc FileHeader: u32 19 then "PCB 5.0 Bi" in UTF-16 (24 bytes, as AD writes it); FileHeaderSix: u32 + Pascal "PCB 6.0 Binary File", f64 5.01 | Byte-identical to AD17 boards | Without them AD17 says "File type not recognised"; the demo board writes both, Board6 VERSION=5.01, and AD17's empty streams |
| PcbLib FileHeader: u32 + Pascal "PCB 6.0 Binary Library File", f64 5.01, u32 + Pascal 8-letter id; a footprint's empty WideStrings is one empty text record | Byte-identical to AD17 libraries (but the id) | Without it AD17 shows one empty PCBCOMPONENT_1; new libraries, the demo and Make Integrated Library write it |
| PCB booleans TRUE / FALSE (not T / F); ROTATION as " 0.00000000000000E+0000" | Seen in real boards | Nets6, Polygons6 and the demo written so |
| New primitives' first subrecord: byte 1 = 0x0c, byte 2 flags, net u16, polygon u16, component u16, bytes 9–12 0xFF; a via on the multi-layer (byte 0) with its 32 per-layer diameters at 74; pads' middle subrecords [0], [04 7c 26 7c 30], [0]; regions' header … component, u32 0xFFFFFFFF, u8 0, u16 holes, 2 zeros | As AD17 boards | Records kept at Konium's lengths (AD17 opens them) |
| PcbLib Library/ComponentParamsTOC (Header count 1; Data one text record, a line per footprint: Name=…\|Pad Count=…\|Height=<mils>\|Description=…) | As AD17 libraries | Written with every library |
| ComponentBodies6 / MODEL records (tag 12, one subrecord: region-style header, props, u32 count, f64 pairs) | Cross-checked (KiCad importer) | Decoded as `body` primitives (V7_LAYER, STANDOFFHEIGHT, OVERALLHEIGHT, BODYPROJECTION, BODYCOLOR3D, BODYOPACITY3D, MODEL.MODELTYPE, IDENTIFIER); drawn, edited, written. IDENTIFIER is comma-separated character codes. New bodies: extruded (type 0) and cylinder (2: MODEL.CYLINDER.RADIUS / HEIGHT) as AD writes them; sphere (3: MODEL.SPHERE.RADIUS) [est]. Generic (STEP) bodies stay behind when a footprint goes onto a board (their Models entry isn't copied yet) |
| Keepout flag (byte 2 of the first subrecord = 2: tracks, arcs, fills, regions, texts) | Cross-checked (KiCad importer) | Read, set by Place › Keepout and the keepout conversions |
| Region KIND 1 (Polygon Pour Cutout) | Cross-checked (KiCad importer) | Drawn outlined; pours leave it empty |
| Board6 snap and sheet options: ELECTRICALGRIDENABLED / RANGE / USEALLLAYERS / SNAPTOBO, DISPLAYUNIT (0 metric, 1 imperial), DESIGNATORDISPLAYMODE, SHEETX / Y / WIDTH / HEIGHT, SHOWSHEET, LOCKSHEET | Seen in real boards (AD 14–24) | Board Options reads and writes them; DISPLAYUNIT codes [est: from three boards] |
| Components6 NAMEAUTOPOSITION / COMMENTAUTOPOSITION (0 manual; 1–9 top / centre / bottom of left, centre, right) | Matches real boards (1 = designator top-left, 3 = comment bottom-left) | Written by Position Component Text |
| RECORD 45 PCB Library: USECOMPONENTLIBRARY=T (Use footprint from component library); MODELDATAFILE0 = a Library name (Test.PcbLib) or a Library path (K:\…\Footprints.PcbLib, told apart by its separator), written just before MODELDATAFILEENTITY0; neither = Any | Confirmed with files saved by AD17 | The PCB Model dialog reads and writes all four; compile carries the library, and Update PCB looks for the footprint only in a library of that file name |
| RECORD 41 parameters owned by RECORD 48 (a model's parameters: Kind, SubKind, Netlist …) | Seen in real schematics | Never drawn |
| RECORD 43 ORIENTATION for a Parameter Set: the way its stem points — 0 left, 1 down (circle up, AD17's PCB Rule), 2 right, 3 up; the name beyond the circle. STYLE absent = Large, 1 = Tiny (the only two) | Confirmed with files saved by AD17 | Tiny drawn at half size [est: scale] |
| Schematic DISPLAY_UNIT: 0 mils, 1 mm, 4 Dxp Defaults, 7 Auto-Metric | Confirmed with files saved by AD17 | 2 in, 3 cm, 5 m, 6 Auto-Imperial [est: the dialog's order] |
| Board6 layer stack: legacy LAYERnPREV / NEXT / NAME / COPTHICK / DIELTYPE / DIELCONST / DIELHEIGHT / DIELMATERIAL and TOP… / BOTTOM… (solder masks); LAYER_V8_i… and V9_STACK_LAYERi_… entries in stack order (NAME, LAYERID, COPTHICK, COMPONENTPLACEMENT 0/1/2, PULLBACKDISTANCE, DIEL…, COVERLAY_EXPANSION, substack CONTEXT keys); DIELTYPE 1 Core, 2 Prepreg, 3 Surface Material; planes 0x01010000 + n, dielectrics 0x01040000 + n | Seen in real boards (AD 14–24) | Layer Stack Manager writes all three in step; read and written back unchanged on four real boards; V9 STACKCUSTOMDATA (AD 19+) left as it was. Adding as AD17 does (a file it saved): "Signal Layer N", 1.417 mil, components Not Allowed; "Dielectric N", Dk 4.2, no material; LAYERSTACKSTYLE 0 Layer Pairs re-types the dielectrics (cores 10 mil, prepregs 5 mil); new layers numbered in stack order on OK |
| Board6 layer names: LAYERnNAME (legacy ids), LAYERV7_iNAME, LAYER_V8_iNAME / V9_CACHE_LAYERiNAME | Seen in real boards | Mechanical layers renamed in all the places present |
| PcbLib: Library/Data (props, u32 count, pascal names), per-footprint Parameters / Data (name subrecord + mixed records) / WideStrings | Cross-checked (KiCad importer) | Footprints matched by PATTERN; names over 31 characters need SectionKeys (not written yet) |
| Polygons6 (pour definitions: LAYER, NET, HATCHSTYLE, POUROVER TRUE / FALSE with POUROVERSTYLE 1 = all same-net objects [est: 0 none, 2 same-net polygons], REMOVEDEAD, AREATHRESHOLD in units² (2500 sq mil = 250000000000.000000), NAME as comma-separated character codes, vertices KINDn / VXn / VYn / CXn / CYn / SAn / EAn / Rn with a closing copy of vertex 0) | Cross-checked (KiCad importer); key forms as AD17–AD20 boards | AD17 refuses a plain-text NAME ("'GND_L2_P000' is not a valid integer value"). Read and rewritten when a pour changes; boards from Konium before 26.026 are put right on saving; poured copper is Regions6 / Tracks6 records owned by the polygon index, recomputed by Konium's engine (Clipper) — compare a repour here with Altium's |
| Owner indices (component u16 at offset 7, polygon u16 at offset 5) on deletion | Self-consistent | Removing a component or pour renumbers every later owner index, including ComponentBodies6 |
| SHELVED, RESTORELAYER, RESTORENET, IGNOREVIOLATIONS on Polygons6 | Seen in real boards | Shelved pours keep their outline and no copper |
| Models … | Preserved verbatim | |
| Gerber RS-274X output (Altium extensions, Layer_Physical_Order / Layer_Color headers) | Validated with gerbonara | No Altium reference files compared yet |
| Dimensions6 ([u16 kind][u32 len][props] per dimension; DIMENSIONKIND 1 linear … 10 radial diameter; REFERENCES_COUNT / REFERENCEn POINTX / POINTY / PRIM (index in its stream) / OBJECTID (1 arc, 2 pad, 3 via, 4 track, 6 fill) / OBJECTSTRING / ANCHOR (1 start or centre, 2 end); X1 / Y1, X2 / Y2, TEXTX / TEXTY (the last click), ANGLE (not on angular), RADIUS and SECTOR (angular), HEIGHT; TEXTn X / Y / ANGLE / MIRROR; LX … HY; TEXTHEIGHT, TEXTLINEWIDTH, TEXTGAP, TEXTPOSITION, TEXTFORMAT ('10', '10mm', '10 (mm)'; angular '%d°'), TEXTDIMENSIONUNIT (Mils … Degrees), TEXTPRECISION, TEXTPREFIX / SUFFIX; LINEWIDTH, ARROWSIZE / LINEWIDTH / LENGTH / POSITION, EXTENSIONOFFSET / LINEWIDTH / PICKGAP) | Read from real AD boards; linear, datum and angular checked stroke for stroke against an AD17 print of the same board | The value is computed, never stored. As AD prints them: arrowheads ARROWSIZE along and a third of it across; the pick gap starts at the edge of the object picked (a track's width, a pad's shape or hole); extension lines run EXTENSIONOFFSET past the line (datum lines stop on it); Auto text is centred on its box (advance plus the stroke width each way), so the ink sits a sixth of the height plus the stroke width back and the stroke width below; the line or arc breaks the text gap plus the stroke width either side of the ink. Linear X1 / Y1 is the line's start; datum X1 / Y1 the first line's start, its lines reaching TEXTY; angular X1 / Y1 the vertex, its arms REFERENCE0–1 and 2–3, the arc at RADIUS on the click's side, the text along the tangent. An arm picked as one point twice has no direction: AD shows 180° there, and the arc is kept where its text lies. SECTOR numbering, X2 / Y2 and radial, leader, baseline and center layouts are [est] |
| Drill Drawing / Drill Guide plots (.GD1 / .GG1) and prints | Checked against an AD17 Drill Drawing/Guides print (one 10 mm hole) | Prints take the board's Board6 DRILLSYMBOLASENUM (0 graphic) and DRILLSYMBOLSIZE (200000 = 20 mil in a new AD17 board) and every mechanical layer in use; Gerber setups their own (50 mil). The first graphic symbol is a square of the symbol size, a tenth of it wide; the guide is a cross half the hole across, 5 mil wide. Other symbols and their order, the guide for other sizes, the table at .Legend (Symbol, Hit Count, Tool Size, Plated, Hole Type, totals) [est] |
| BOM document (.BomDoc, ActiveBOM): one record a line, CR LF, ANSI — BOM (CURRENCY, PRODUCTIONQUANTITY; Konium's own KONIUMCURRENCY=True when dollars were chosen, not only never changed), GeneralOptions (NOTFITTED, INCLUDEDBPARAMETERS …), SortOrderOptions (SORTORDER=Column=Up), GroupOrderOptions, VisibleOrderOptions (VISIBLEORDER=Column=width!…), CheckGroupCompParamsOptions, LineNumberingOptions (STARTVALUE, INCREMENT), Catalog; then per line a CatalogItem (ITEMTYPE, UNIQUEID = library\\design item, DESIGNITEMID, ITEMSOURCE, LINENUMBER, SELECTEDPARAMETERSHASH = comment,description, COMPONENTPARAMETERS), its PartChoice records (MANUFACTURER, MANUFACTURERPARTNO, SUPPLIER, SUPPLIERPARTNO, AVAILABLEQUANTITY, CURRENCY, LIFECYCLESTATUS, SUPPLIERURL, PRICECOUNT with Pn / Qn / Ln price breaks) and PartChoiceGroups | Read from AD's own (examples with supplier data); unchanged documents save byte-identical | PARTCHOICETYPE=MANUAL for a choice added in Konium, KONIUMJLCLIBRARY (JLCPCB's Basic / Preferred / Extended), GROUPORDER's form ("!" between columns), the column "Design Item ID" for LibRef and VARIANTNAME on the BOM record [est]. Konium's INI BOM documents (26.043–26.091) are read and saved as AD's |
| Diagrams (.drawio, draw.io): mxfile › diagram (name, id) › mxGraphModel › root › mxCell (id, parent, value, style "name;key=value;", vertex / edge, source, target) or UserObject / object (label, id, custom properties) holding one; mxGeometry (x, y, width, height in the parent's frame; relative for edge labels, Array as="points", mxPoint as="sourcePoint" / "targetPoint" / "offset"); compressed pages: base64 of raw DEFLATE of encodeURIComponent(XML) | Read from 100 of draw.io's own example diagrams, all saved byte-identical unchanged | A changed compressed page is written plain (mxfile compressed="false"); a block's linked sheet is the UserObject property koniumSheet |
| Output Job (.OutJob): INI, CR LF, blank line between sections and at the end; [OutputJobFile]; [OutputGroup1] with TargetOutputMedium, OutputMediumM / _Type (Printer, Publish, GeneratedFiles, Multimedia), per output OutputType / Name / Category / DocumentPath / VariantName / Enabled / Enabled_OutputMediumM (its place in container M) / Default / PageOptions / ConfigurationN_NameK / _ItemK; [PublishSettings]; [GeneratedFilesSettings] | Read from 25 AD OutJobs (PW-Sat2, NCAR, USB-C Explorer) | Unchanged jobs save byte-identical; edits rewrite only the output group, unknown keys kept. OutputEnabledN follows the target container. Config records mapped: GerberView (Plot.Set / Mirror.Set with 32-bit layer ids, or PlotXxxPlot), DrillView, PickPlaceView, PcbPrintView / PcbPrintOut / PcbPrintLayer, the BOM's VisibleOrder / GroupOrder. Type names Test Points, Mask, Plane, Composite Drill Guide, Protel, SimpleBOM and DDSymbolKind 1 / 2 are [est] |
| IPC-D-356A netlist (Test Point Report) | Written to the standard's fixed columns | 317 / 327 records, CUST 0 / 1 units, NNAME aliases for long nets; test access from the Pads6 / Vias6 test point flags (byte 1 0x80 top, byte 2 0x01 bottom, as KiCad's importer reads them) |
| Protel netlist (.NET) | AD's layout | [designator, footprint, comment, three blank lines] per component, (net, DES-PIN …) per net, CR LF |
| Gerber .RUL rules export | Matches AD17-era exports beside their boards (PW-Sat2) | 'DRC Rules Export File for PCB: <path>', then the enabled ShortCircuit (Allowed=0 / 1), Clearance, Width, SolderMaskExpansion and MinimumAnnularRing rules in the board's order as RuleKind=…\|RuleName=…\|Scope=Board\|Minimum=<mils, two places> |
| Status Report.Txt (output generation) | Matches AD17-era reports (PW-Sat2, USB-C Explorer) | Output: / Type  : / From  : (Project [x.PrjPcb], or Variant [[No Variations]] of … for outputs that take a variant) / '   Generated File[…]' each, two blank lines, Files Generated, Documents Printed, a blank line, 'Finished Output Generation At hh:mm:ss On <short date>', CR LF. Several outputs in one run: a blank line between them [est] |
| Electrical Rules Check report (Output Job) | AD's setup documents the columns (Class, Document, Message) | HTML in the form of AD's Design Rule Verification Report; title, file name 'Electrical Rules Check - <project>.html' and layout [est] |
| Excellon output (M48, ;FILE_FORMAT, ;TYPE, TZ/LZ) | Validated with gerbonara | |
| New-file templates (blank SchDoc, synthetic records) | Unvalidated | Prefer cloning a real record as template |

## Proteus (read only)

Worked out from files of Proteus 7.7 and 8.0 to 9.0, and checked against Proteus's own prints of two designs and screen pictures of two more; little-endian, not compressed. Lengths in 10 nm (2,540 a thou), Y up, turns in tenths of a degree anticlockwise, a mirror (1 left to right, 2 top to bottom) before the turn. "name" is a length byte and the text (Proteus 9, file version 907: two bytes; a text shown on a sheet or a board: four), "text0" ends in a zero.

| Part | Layout | Standing |
|---|---|---|
| Project (.pdsprj) | ZIP: PROJECT.XML (ENCODING, TITLE, DOCNO, REV, AUTHOR; TIMESTAMP RELEASE and FILEVER), ROOT.DSN, ROOT.CDB, ROOT.LYT, scripts | Seen in every sample |
| Schematic header | "ISIS SCHEMATIC FILE" 1A 00; title at 0x15; u16 release at 0xA7, u16 file version at 0xA9 (707 / 750 for 7.7; 800 and more from 8.0); from 0x3DC: u16 count and the drawing styles (name, u8, style), u16 count and the text styles; before version 800 u32 count of scripts | The title's neighbours are leftovers of a template |
| Drawing style | u32 size (itself in), u8 line, u32 width, u32 colour (0x00BBGGRR), u8 fill (0 solid, 1 none), u32 ink, u32 paper, u8, u8 follows (a bit a setting: the design's style of the name gives it), text0 name | Bits 1, 2, 4, 8, 16 confirmed by parts drawn otherwise |
| Symbols, then devices | FFFE (FFFB from 907), then name, u32 date (from 907 also u32, two names and a byte), drawing … until an empty name. Drawing: u32 size, u32 count, u32 1, items. Device: name, u32 date, u32 size, u32 offset of its text, u16 pins, u16 states, u16 1, u16 1, drawing, pins, the states' drawings, u32 length and the text (properties and *PINOUT blocks). A name in brackets is a packaging alone | Every device of 197 designs read to its last byte |
| Item | u32 size, u32 size2, u8 kind, u8 2, style, then: 0 line (two points), 1 box (place, turn, mirror, width, height), 2 circle, 3 cubic curve, 4 text (place, turn, mirror, just, u16, height, width, 36 bytes of font, text0), 6 and 8 placed symbol or mark, 7 path (u32 points, box, u16, points, a pair of bytes a point: 0 begin, 1 line, 2 curve; how many of the kind follow) | Justification: 1 right, 2 centre, 4 top, 8 middle |
| Pin | u8 type (passive, input, output, I/O, tristate, pull-up, pull-down, power), u8 shown (2 the pin, 4 its name, 8 its number), u16, place, turn, mirror, text0 symbol, text0 name ($…$ a bar), text0 number. The symbol's $MKRNODE says where it is joined | Checked against 29,000 wire ends |
| Sheet | "ISIS CIRCUIT FILE" 1A 00, 6 bytes, i32 width, i32 height, u16, "OBJECT DATA" 00, objects, FF. Objects by their first byte (bit 7 aside): 0 and 8 part, 1 dot, 2 note, 5 sub-circuit, 6 a device's pin by itself (u32 size, a pin's record), 0x10 terminal, 0x20 drawing, 0x21 picture (a DIB), 0x28 graph, 0x30 to 0x37 probes, 0x38 to 0x3F generators | A wire stands behind the first object joined to it; objects give its place in the file |
| Part | texts: designator, value, a third, properties (u32 length, the text where it is longer than shown; none from 907), u16 pins, name device, place, turn, mirror, id (u16; u32 from version 814), 7, 9 or 9 bytes with the flags (1 a circuit inside, 8 not simulated, 16 not on the board), u32 a pin | Flags checked against the lists of parts |
| Table of sheets | u32 before the first sheet gives its place: u16 count; from version 800 u32 id; name, u16, u32 place. Before 800, each sheet's parts with their pins' names and numbers follow | |
| Parts and sheets (ROOT.CDB) | u32 version (2, 3, 5, 7, 9), modules (id, sheet, name, u8 inside a part, object, u32 root), u32 1, sheets (id, circuit, module, title, order, u32), parts (id, sheet, u32 from version 3, object, designator, pins as name and number, u32 length and data, 8 bytes); then the physical parts with their packages | The physical list is not read |
| Text as shown | u8 FF, name text, place, turn, mirror, u16 justification, style: u32 size, i32 height, i32 width, u32 colour, u8 (bit 0: shown), 3 bytes, text0 font, text0 style's name | The bit checked on boards against Proteus's own prints |

The board (ROOT.LYT, .LYT), of Proteus 8.0 to 9.0; lengths, places and drawings as in the schematic. Its file version is a byte, 600 less than the schematic's: 200, 205, 214, 217, 221, 226, 230 and 247 seen; in Proteus 9.0 it is 107. From 247 on a layer takes 8 bytes and its number after the copper is another.

| Part | Layout | Standing |
|---|---|---|
| Header | "PCB LAYOUT FILE" 1A 00, u16 release, u8 1, u8 file version, 4 bytes; the work area at 0x19 (two corners), the origin at 0x29; "LAYOUT TECHNOLOGY DATA" 1A 00 at 0x8C; thickness at 0xA0; the pen of texts at 0x210 (0x390 from 247) | A release below 800 is refused: none was seen |
| Layers | 0 top copper, 1 to 14 inner, 15 bottom copper, 16 and 17 silk, 18 and 19 mask ("resist"), 20 and 21 paste ("mask"), 22 to 25 mechanical, 26 rip-up, 27 keep-out, 28 board edge, 29 drill, 30 occupancy. From 247: 24 to 35 mechanical, 36 to 41 silk, mask, paste, 56 rip-up, 57 keep-out, 59 edge, 61 drill, by a table in the header that pairs the layers; 62 occupancy [est]. Names in fields of 25 bytes from "Top Copper" on; from 221 a stack-up instead: u32 count, then u8 kind (0 mask, 1 copper, more: insulation), name material, u32 thickness, u8 layer, name, f32 permittivity, f32 | The stack-up has no fixed place: found by reading whole |
| Styles | Drawing and text styles as in the schematic; then as text ";PS" with a line a pad style (NAME,KIND,width,height,hole,mask gap,drill mark,flags,corner radius; kinds CPAD, SPAD, DPAD, ECPAD, CSMPAD, RSMPAD, CVIA, SVIA; PSMPAD with its points on lines of "+"; STACK,HOLE or SLOT or SMT with a style's name for each of 20 layers), "*", ";TS" with NAME,width, "*" | Flags: 1 covered by the mask, 4 no paste, by the styles that have them [est]; a slot's third length not read [est] |
| Net classes, rules | u32 count, name, trace style, via style, 68 bytes (71 from 226; from 247 101, a name and 6; in 9.0 106); u32 count, name, layer (below zero: all), name class, 1 byte (2 from 221, 5 in 9.0), five gaps: pads, pad to track, tracks, graphics, edge (one more from 226) | |
| Packages | FFFE, then name, u32 date, u32 size, u32 offset of its text, u16 1, u16 version, u16 pads, 14 bytes, 8 drawings (12 from version 805, 18 from 847; an empty one is u32 4), pads (layer, place, turn, 14 bytes, 8 bytes name, text0 style), u32 length and its own pad styles, u32 length and its properties; 00. The drawings: 0 and 1 silk, 2 keep-out, 3 occupancy (4 and 5 from 847) | Every package of 41 boards read to its last byte; the other drawings are nearly always empty |
| Symbols, then what is placed | FFFE, symbols as in the schematic, 8 bytes, objects by their first byte until FF: 0 part, 1 zone, 2 lone pad, 3 drawing (u32 layer, place, item), 4 a mark of the rule check, 6 dimension; then the vias (each after a u32, 0 ends them), then 16 lists of tracks (each after its u32 count of segments, 0 ends a list) | Every board read to where its list of missing connections begins |
| Pad placed | i32 layer (below zero: the layers of its lower 16 bits), u16 style by its place in the list, u8, place, turn, 7 bytes (9 from 247) and u32 (2 bytes alone in 200), u32 count and the names of its nets ("NAME=CLASS"; "{NC}", "{VOID}": none) | Places agree with the package's pads placed (mirrored, then turned) on 1,600 parts |
| Part placed | place, turn, mirror, u32 id, name package, texts reference and value, u32 count, pads, 1 byte (2 from 217) | Mirrored: on the bottom side |
| Zone | u8 layer, outline (u32 size, path as an item's), name net, trace style of its boundary, of its reliefs, i32 gap, i32, 14 bytes (16 in 214, 17 from 226, 18 in 9.0; the fourth: relieved), then its copper as poured: pieces with holes along the boundary's middle (each after 5 bytes in 9.0, before that a number for each behind them), reliefs, joints | A pour with this gap and pen covers the same ground |
| Track | u8 layer, u8 style (u16 from 221), two i32, 11 bytes (12 from 214; the sixth: has a net), segments + 1 points, i32 -1 (twice in 214), a byte from 217, name net | |
| Missing connections | At the end: u32 count, two u32 and a byte each | Not read; the count is what a check of the imported board finds unrouted, on all boards but three with parts whose pads of one number Proteus joins inside |

Libraries of devices and of packages (.LIB), of the one version seen (400), from ten of them. (The .IDX beside one has the descriptions and categories the library browser shows; it is not needed.)

| Part of a library | What it is | Note |
|---|---|---|
| Header | "DEVICE LIBRARY" or "PACKAGE LIBRARY" and 1A, to 16 bytes; u32 400, u32 entries there is room for, u32 entries in use, u32 | |
| Table, from 0x20 | 80 bytes an entry: name (64 bytes, zero-ended), u32 place, u32 date, two u32 | Past the entries in use the table keeps old ones: not to be read |
| Device, package | At its place, from its length on, as a design or a board has it, without the name and the date | A package has its pads' styles in its text |
| Pins' drawings | Not in the library: a device names them | A pin is 200 thou long, $PINSHORT 100 |

## LTspice (read only)

Plain text, a record a line; one byte a letter in the Windows page (IV), UTF-16 without a mark (XVII) or UTF-8 (24 on). From KiCad's description of the format for developers (dev-docs.kicad.org, Import formats, LTspice), and checked here on 209 schematics: 2,682 parts, whose pins fall on wire ends, and 18 netlists written by LTspice for them, whose nets are the same. Units of a sixteenth of a grid step (here 100 mil), Y down.

| Record | What it is | Note |
|---|---|---|
| WIRE x y x y | A wire's two ends | Joined where an end or a pin lies on it; two that cross are not |
| FLAG x y name, IOPIN x y In/Out/BiDir | A net's name at a point; a port's direction | 0 and GND: ground. $G_…: one net in every block |
| SYMBOL name x y turn | A part | R90 a quarter clockwise as seen; M90 turned over left to right, then a quarter anticlockwise |
| WINDOW n x y just size | Where an attribute stands: 0 the name, 3 Value, 123 Value2, 38 SpiceModel, 39 and 40 SpiceLine | In the part's own frame; size 0 in a schematic hides it |
| SYMATTR name value | An attribute, the symbol's own unless given | The netlist's line: Prefix and name, the nodes by SpiceOrder, SpiceModel, Value, Value2, SpiceLine, SpiceLine2; with Prefix X and a SpiceModel that is a file, the file is brought in and Value2 is the subcircuit |
| TEXT x y just size !… or ;… | A directive, or words | \\n a new line; sizes 0 to 7: 0.625, 1, 1.5, 2, 2.5, 3.5, 5, 7 times |
| LINE, RECTANGLE, CIRCLE, ARC | Drawings: Normal or Wide, two corners, an arc's two ends, a line style | An arc goes anticlockwise from its first end; in a schematic its ends are the other way about |
| PIN x y just offset, PINATTR | In a symbol: a pin, its PinName and SpiceOrder | A stroke before the name: a bar over it |

A symbol with no Prefix, and a schematic of its name beside it, is a block.

## gEDA and Lepton EDA schematics (read only)

Plain text, a record a line, the version first (`v 20130925 2`); thousandths of an inch, Y up. From the project's own description of its file format, and checked here against its netlister on 164 schematics.

| Record | What it is | Note |
|---|---|---|
| N x y x y | A net's segment | Joined where an end or a pin lies on it; two that cross are not |
| U x y x y | A bus | |
| C x y selectable angle mirror name | A symbol | Turned over first, then a quarter at a time anticlockwise. `EMBEDDED…` with its objects in `[ ]` after it: these are where they are on the sheet, not in the symbol's own frame |
| P x y x y colour type end | A pin | `end` says which of its two ends joins; files before 2002 have none |
| T x y colour size visible show angle align lines | Words, on the lines that follow; `name=value` is an attribute | align 0 lower left, 1 middle left, 2 upper left, 3 to 8 the same for centre and right; capitals of a 10 point text are 131 thou high; `\_ \_` a bar over what is between |
| { } | The attributes of the object before | |
| L, B, V, A, H, G | Line, box, circle, arc, path, picture | A box and a picture by their lower left corner; H has lines of path data after it, G its file's name and, when kept in, its bytes in base64 up to a full stop |

What the attributes mean: `refdes`; `slot` with `slotdef=n:pins` in the order of `pinseq`; `net=NAME:pins` joins pins to a net by name, undrawn ones too; `netname` on a net; both join over all the pages of a design. `source=` names a part's own schematic, where a part whose `refdes` is a pin's `pinlabel` is that pin. `graphical=1`: no part. A name inside a block is its own there, unless `mangle-netname-attribute` is false in the settings.

## gEDA PCB boards and footprints (read only)

Commands with their values in [ ] or ( ), and what belongs to one in ( ) after it. From the program's own manual ("File Formats") and checked against pcb-rnd. A length with no unit is in hundredths of a thousandth of an inch in [ ], in thousandths in ( ); X to the right, Y down.

| Command | What it is | Note |
|---|---|---|
| PCB name w h; Groups; Layer(n name type) | The board's size; which layers are one sheet of copper, `c` and `s` (or `t`, `b`) for its sides; a layer | With no type: by its name (outline, route, silk), the last two the silks, the lower side's first |
| Element flags desc name value mx my tx ty dir scale | A part at its mark; `desc` its footprint | 11 values since 2004; 9, 8 and 7 before, with no mark and its pins from the board's corner. No turn is written |
| Pin x y size clearance mask drill name number flags; Pad x1 y1 x2 y2 … | A pin; a pad as the line it is drawn by | `clearance` is twice the gap; `mask` the opening's size, 0 for none. Files with none: a gap of 15 thousandths, an opening 3 wider all round |
| Via, Line, Arc | | An arc's angles from the left, anticlockwise; a via's `from` and `to` layers since 2017 |
| Polygon(flags) ([x y] … Hole(…)) | `clearpoly`: things keep it off | A line without `clearline` runs into it; a pin joins by `thermal(layer style)`, the layer from 0: none or X at 45°, + or t straight, S solid |
| Text x y dir scale | By its upper left corner; 100 is capitals 40 thousandths high | `onsolder`: turned over top to bottom |
| NetList (Net name style (Connect "R1-2")) | The nets, by pins only | Copper carries none |

## P-CAD schematics (read only)

**Text** (`ACCEL_ASCII "name"`, `PCAD_ASCII`, `TangoPRO_ASCII`): lists in brackets, each opening with its name, capitals or not; `;` opens a remark; lengths in the heading's `fileUnits` (mil, mm, in) unless they say another; X to the right, Y up. From P-CAD's own ASCII manual.

**Binary**: worked out here from files of P-CAD 2004. Blocks: `49 49 02 04`, u16, the packed length (u16), a stream of PKWARE's Data Compression Library (literals not coded, a dictionary of 1 KB), 32,767 bytes when unpacked. The first opens with the program's name and version up to the first section's mark. Then records: a byte for what one is, a u16 for its length, its values; no record is parted between two blocks.

| Record | What it is | Values |
|---|---|---|
| FF, 00, FD | The end of a block; the end of a list; a section, its number (u16) | 100 sheets, 200 text styles, 300 parts, 600 nets, 700 the title sheet and the design's particulars, 800 what is on the sheets |
| 04, 02, 03 | A point (two i32, hundredths of a micrometre); an object's foot; the box round it | The foot: net (u16), a byte, seen, turned over, …, at 12 its sheet (u16) |
| 2E, 53 | A sheet: number, a byte, name; the sheets' order: place and number, for each | Sheet 0 is shown on every sheet |
| 41, 0C, 82, 1D, 17, 80 | A part: its kind; its kind's heading (homogeneous, pins, prefix, 1 for a power part, library, gates); a gate's symbol; its designator, then its pattern; a pin (number, name, gate, pin in the symbol, …, type); a pad's pin | A pin of gate 0 is in no symbol and joins the net of its name |
| 22, 1D | A net; its index and name | |
| 42, 43 | A wire, a bus: whether the name is seen; then 08 (width), two points, the name (0E), the foot | |
| 4B, 40, 2F | A port: net, type 1 to 24, turn; a bus entry: turn, bus; a junction | A port's odd types have their pin upright; 1 to 8 a rectangle, pointed left, right, both ways, 9 to 16 the same with two pins, 17 to 24 lines and no outline. An entry's point is on the bus, its wire's end 100 thousandths away |
| 0E, 0F, 19 | A text: words, turn, justify, style; an attribute and a field, by name, their text after them | Justify: 0 left, 1 centre, 2 right, and 4 for the middle, 8 for the top |
| 08, 0A, 0B and 05 | A line, an arc (centre, from, to), an area | |
| 1C | A symbol: name, part, turn, …, gate; its foot; its pins (2C), its drawing, its attributes, each list closed by 00 | All of it as it lies on the sheet |
| 2C | A pin: number in the symbol, length, the marks at its ends, turn, number seen, name seen | Its point is where it leaves the body; it joins `length` further along its turn |

### P-CAD boards

The text's lists are P-CAD's manual's. The binary file has the records above, and:

| Section or record | What it is | Values |
|---|---|---|
| 100: 1B, 53 | A layer: number, kind (0 signal, 1 plane, 2 neither), at 24 its name; the layers from the top down: number and place, for each | 1 top, 2 bottom, 3 the board's edge, 4 and 5 masks, 6 and 7 silks, 8 and 9 pastes, 10 and 11 assembly. Clearances are the layer's attributes |
| 200: 14, 300: 15 | A pad's and a via's style: hole, its shift (x, y), whether the board's swell is used, its own, the first and last layer, plated | After it 1D (index, name) and an 01 for each layer |
| 01 | A shape: kind, width, height, a layer's kind and number (0: all of the kind), a spoke's width | Kinds 0 ellipse, 1 oval, 2 rectangle, 3 rounded, 4 to 7 thermals, 8 direct, 9 none, 10 polygon |
| 500 | Kinds of part: as in a schematic's 300, with no designators | |
| 600: 36 | The board's swells of mask, paste and planes | |
| 1100, 1200 | Nets; the title sheet and the design's particulars | |
| 1300: 97, 95 | A part: pattern, kind (index in 500), turn, the names of its graphics; its point and foot; then its pads and vias, its drawing and its attributes (RefDes among them), all as they lie on the board, on the layers of the side they are on | A part is turned and then turned over |
| 06, 07 | A pad: number, style, pin, turn, name; a via: a zero, style | The net is in the foot; 0 is a pad of no part's |
| 0D, 88, 86, 87 | A pour: pattern, pen, spacing, distance, thermal kind, spoke; its outline (05 and the points), what rounds each corner (87), the outline again (0B), the foot; then its copper as it was poured last (a short 0D, 4E, 4F) | |
| 09 | A line of a net that is not routed | |

### P-CAD libraries (.lib)

Pages of 1,024 bytes. The first: "VALIDAT1" letter by letter between numbers, the fourth number (at 12) the page the tree begins at, "TangoPRO Library V2.0" at 0x5C. The others count from 0 after it: first child, next, previous, -1 (i32 each), the level (u16; 0 a leaf), how many entries, the bytes left (two u16), then a packed stream as above. An entry: a byte for its length, then its key and its data. A leaf's keys: the kind (1 a pattern, 4 a symbol, 7 a component; 2, 5, 8 their names by number; 3, 6, 9 their numbers by name), the piece (128 added to a block's last), the block (from 1, i32), the object's number in hexadecimal (8 characters). The pieces of a block, one after the other, are records as in a design, closed by FF; a symbol and a pattern bring the styles of their texts, pads and vias before what is in them.

| Record | What it is |
|---|---|
| 88, 86 | An area with rounded corners, as a pour's outline |
| 13 | A keep-out, an area after it |
| 2A, 2B | The points a part is glued and picked at |

A stroke style's letters: capitals are 0.656 of its height, their feet 0.19 of it above the text's lower edge.

Turns are in tenths of a degree, anticlockwise. A symbol is turned first and then turned over from left to right; here it is the other way about. In words, `~` opens and closes a bar.

## Boards of CircuitStudio, CircuitMaker and SOLIDWORKS PCB (.CSPcbDoc, .CMPcbDoc, .SWPcbDoc)

Read by `src/formats/altium/sisters.ts`. Worked out from public boards of all three. A compound file like a .PcbDoc: `FileHeaderSix` says `CircuitStudio PCB 6.0 Binary File`, `CircuitMaker …` or, for SOLIDWORKS PCB, `PCBWorks …`; `FileHeader` is the same as a .PcbDoc's. Each storage (its `Header` a count, its `Data` the records) has the name of a storage of a .PcbDoc turned into 30 hexadecimal figures, the same in every file of one program and different in each. Violation markers and `PrimitiveParameters` keep their names. The records are a .PcbDoc's.

What a storage is, by its `Data`:

| Begins with | It is |
|---|---|
| The tag of a drawn thing (1 to 6) and records of that tag to the end | Arcs6, Pads6, Vias6, Tracks6, Texts6, Fills6; two or three strings that begin "This is a version 6" are Texts, for older programs |
| 11, 12 | Regions, component bodies. Where corners and holes of 16 bytes each fill the record exactly it is Regions6 or ComponentBodies6, else the copy with arcs (ShapeBased…); with `OBJECTKIND=BoardRegion` or a `LAYERSTACKID`, BoardRegions |
| A length and `|`, or two bytes before them | Properties: by a key only its kind has (`RULEKIND`, `DIMENSIONKIND`, `POSITIVENETNAME`, `UNIONTYPE`, `HATCHSTYLE`, `PATTERN`, `SUPERCLASS`, `VISIBLE` …) |
| 0, then a length | WideStrings6 |
| A length and letters of two bytes | EmbeddedFonts6 |
| A length of 43 or so, then 0x4B | Connections6: what is not routed yet, worked out anew |

Net names are in capitals on these boards whatever the sheets have.

## GenCAD 1.4 (.cad)

Written by `src/formats/gencad.ts`. Lines of a keyword and its words, in sections `$NAME` to `$ENDNAME`: `HEADER` (version, unit, origin), `BOARD` (thickness, edge, `CUTOUT`s), `PADS` (a shape: `ROUND`, `RECTANGULAR`, `FINGER`, `OCTAGON`, `POLYGON`, its hole, its lines), `PADSTACKS` (a pad for each layer), `ARTWORKS`, `SHAPES` (footprints: outline, `INSERT` TH or SMD, `HEIGHT`, `PIN`s), `COMPONENTS`, `DEVICES`, `SIGNALS` (a net's `NODE`s), `TRACKS` (widths), `LAYERS` (`DEFINE` a layer's name, `LAYERSET`s), `ROUTES` (by net: `TRACK`, `LAYER`, then `LINE`, `ARC`, `CIRCLE`; `VIA`, `TESTPAD`, `PLANE`), `MECH` (`HOLE`).

- Inches, Y up, turns anticlockwise. An `ARC` has its first end, its second and its centre, and runs anticlockwise.
- Layers are `TOP`, `INNER1` and on, `BOTTOM`, `SOLDERMASK_TOP`, `SOLDERPASTE_TOP`, `SILKSCREEN_TOP` and the same of the bottom, `ALL`.
- A part on the lower side has `SHAPE name MIRRORX FLIP`: its shape is reflected across the X axis and then turned by `ROTATION`, and its pins change sides.

## Fabmaster files of Allegro (cds2f_name.txt)

Read by `src/formats/fabmaster/read.ts`. Worked out from public files, two of them beside the .brd they were written from.

Lines of text, `!` after every field. `A!` names the fields of the list that follows; `J!` says the board's file, the date, the drawing's box, the accuracy, the unit (`mils`, `millimeters`, `inches`, …) and the number of layers of copper; `S!` is a record. The lists, by the fields that tell them:

| List | Its fields |
|---|---|
| Parts | `REFDES`, `COMP_CLASS`, `COMP_PART_NUMBER`, `COMP_DEVICE_LABEL`, `SYM_NAME`, `SYM_MIRROR`, `SYM_ROTATE`, `SYM_X`, `SYM_Y`, `COMP_VALUE` … |
| Pins' nets | `NET_NAME`, `REFDES`, `PIN_NUMBER`, `PIN_NAME` |
| Pads | `PAD_NAME`, `LAYER`, `PADSHAPE1`, `PADWIDTH`, `PADHGHT`, `PADXOFF`, `PADYOFF`, then the same of the thermal and the clearing. A record for each layer of copper from the top down, `internal_pad_def` (the usual inner one), then `~TSM`, `~BSM` (mask), `~TPM`, `~BPM` (paste) and others. In `~DRILL`'s record `PADSHAPE1` is the hole, the next two the drill figure's size, which is the slot's where `APADSHAPE1` says a slot; `PADSHAPENAME` is `P` or `N`, plated or not |
| Pins | `SYM_NAME`, `SYM_MIRROR`, `PIN_NUMBER`, `PIN_X`, `PIN_Y`, `PAD_STACK_NAME`, `REFDES`, `PIN_ROTATION` (in the symbol) |
| Vias | `VIA_X`, `VIA_Y`, `PAD_STACK_NAME`, `NET_NAME` |
| Drawings | `CLASS` (not in the list of what is in the parts' symbols), `SUBCLASS`, `GRAPHIC_DATA_NAME`, `RECORD_TAG`, `GRAPHIC_DATA_1` to `9`, `NET_NAME` or `REFDES` |
| Pads' own shapes | The same with `PAD_SHAPE_NAME`, `PAD_STACK_NAME`, `REFDES`, `PIN_NUMBER`: the edge of a pad as it lies on the board, for each pin and layer |

- `RECORD_TAG` is the thing's number, the piece's, and for a shape 0 for its edge, 1 and on for its voids.
- `LINE`: two ends, a width. `ARC`: two ends, its centre, radius, width, `CLOCKWISE` or `COUNTERCLOCKWISE`; its ends in one place are a circle. `RECTANGLE`: two corners, 1 where it is filled. `TEXT`: place, turn, mirrored, `LEFT`, `CENTER` or `RIGHT`, then in one field the font's number, 0, height, width, 0, the space between letters, the lines' and the pen, then the words. Others are figures by their middle and size.
- Class `ETCH` is copper, with nets. `BOUNDARY` is the edge of a dynamic shape, which says no net: it is that of the copper inside it. `BOARD GEOMETRY` has `DESIGN_OUTLINE` or `OUTLINE`, and `CUTOUT`.
- A part with `SYM_MIRROR` is turned over from left to right first and then turned.

## CADSTAR archives (.csa, .cpa, .lib)

Read by `src/formats/cadstar/`. Worked out from public archives with the prints and Gerber files CADSTAR made of them; the names of the nodes are explained on KiCad's page about the format.

Text in Windows-1252: a tree of brackets, `(NAME value value (NAME …))`; strings in `"`, a backslash before a letter for a line's end, a quote or itself. The root is `CADSTARSCM` or `CADSTARPCB`; its `HEADER` has `FORMAT` (`DESIGN`, `SCHEMATIC`, `LAYOUT`, `LIBRARY` or `SYMBOL`; the last number is the archive's version), the program (`GENERATOR`) and `RESOLUTION`. Lengths are in hundredths of a micrometre, Y up; angles in thousandths of a degree, tenths before version 9.

| Node | What it is |
|---|---|
| `ASSIGNMENTS` | Styles by their codes (`CODEDEFS`: `LINECODE`, `TEXTCODE`, `HATCHCODE`, `COPPERCODE`, `ROUTECODE`, `PADCODE`, `VIACODE`, `SPACINGCODE`), a board's layers (`LAYERDEFS`), what is shown (`SETTINGS`) |
| `LAYER` | `ELEC`, `POWER`, `JUMPERLAYER`, `NONELEC` (its number: the layer of copper it goes with), `DOC`, `ALLLAYER` and others. What a `NONELEC` layer is for is in `LASUBTYP`, or in its name |
| `LIBRARY` › `SYMDEF` | A symbol or a footprint: `FIGURE`, `TERMINAL` or `PAD`, `TEXT`, `TEXTLOC` and `ATTRLOC` for the words that are the part's; its own zero is the point after its name |
| `PARTS` › `PART` | `PARTDEFINITION` with its gates (`GATEDEFINITION`: the symbol of each) and pins (`PARTDEFINITIONPIN`: `PINTERM` its gate and place, `PINNAME`, `PINLABEL`, `PINSIGNAL`, `PINTYPE`) |
| `SHEETS`, `SCHEMATIC`; `LAYOUT` | What is drawn. An item names its sheet; `ALL_SHEETS` and `NO_SHEET` are none in particular and none |

| Shape | Values |
|---|---|
| `PT x y` | A corner: a straight line to it |
| `CWARC`, `ACWARC` | An arc from the last corner: its centre, its end |
| `CWSEMI`, `ACWSEMI` | Half a circle to its end |
| `OPENSHAPE`, `OUTLINE`, `SOLID`, `HATCHED` | A line; a ring; an area; one that is hatched. `CUTOUT` is a hole in it |

- An item with `MIRROR` is turned over from left to right first and then turned (`ORIENT`, anticlockwise).
- A text's height is 24 parts, of which capitals stand from the fifth upwards. With no `ALIGN` its place is the foot of its first line, on the left.
- Schematic: a `SYMBOL` is a part's (`COMP`, `PARTREF`, `GATE`) or has a `SYMBOLVARIANT`: `GLOBALSIGNAL` (a supply), `SIGNALREF` (to another sheet), `TESTPOINT`. A net's places are `TERM` (a symbol's), `JPT` (a joint), `DANGLER` (a loose end), `BUSTERM` (the place on the bus, then the wire's end) and `BLOCKTERM`; a `CONN` joins two of them, with a `PATH` where it is not straight. A net with no `SIGNAME` has a number, `SIGNUM`, and is shown as `$` and the number. A `BLOCK` is the box of a sheet below (`CHILD`) or stands on that sheet (`PARENT`); a `CLONE` says nothing new.
- A pad's or via's code: a shape, its size and for a long one how much longer it is to the left and to the right; `DRILL`, with a slot's length and turn and its shift; a shape for a layer (`PADREASSIGN`, `VIAREASSIGN`; a size of 0 is none). A via has no opening of the mask unless it says one. A pad smaller than its hole is a bare hole.
- `SPACINGCODE X_Y`: the least distance between two kinds of thing (`T` track, `P` pad, `V` via, `C` copper, `H` hole, `B` the board's edge). `SPCCLASSSPACE` is between two classes of net; the one between no class and no class goes before the codes.
- `TEMPLATE`: a copper area and how it is poured (`POURING`). `COPPER` with `POURED` is the copper it was poured with: its shape is larger all round by half its pen's width.
- `AREA`: its `USAGE` says what is kept out of it (`NO_TRACKS`, `NO_VIAS`) and what goes there. Copper areas keep out of one with `NO_TRACKS` as well.

The parts library (.lib) is lines of text; `&` at a line's end goes on with the next.

| Line | What it is |
|---|---|
| `.name (number) :version ;about` | A part begins; the line after it is its footprint |
| `*STM`, `*PLB`, `*PNM` | Its designator's letters; its pins' words, by their numbers; its pads' names |
| `$`, `%`, `@`, `~` | An attribute: its name, its text in brackets |
| A name, then `id.place!type …` | A symbol of it; its pins in the symbol's order |
| `/NET id.place …` | Pins in no symbol, on a net |
| `#`, `+` | The file's format; the folders parts are listed in |

## The way back from KiCad (.konium)

Written beside a KiCad project by `src/formats/kicad/back.ts`; Konium Designer's own. A ZIP:

| Entry | What it is |
|---|---|
| `notes.json` | `konium` (1, the format's version), `name` (the KiCad project's), `global` (net labels go everywhere in the design), `madeRoot` (the root sheet made to hold several top sheets), `project` (the project file's name), `documents` (name and entry of each) |
| … `sheets` | a sheet each: its document, its KiCad file, `ids` (KiCad's uuid: the object's number in the document), `frame` (the page's top left in the sheet's units) |
| … `board` | its document, `links` (KiCad's uuids, a 3D model as footprint, path and number: the board's primitives by storage and place, `C:` a component, `P:` a polygon, `D:` a dimension; several for several), `layers` (KiCad's layer names: the board's layers), `frame` |
| `konium/project`, `konium/1` … | the project file and the documents, as saved |
| `kicad/…` | KiCad's project, schematics and board as they were written |

Read as any file from outside: names without a path, numbers within the document, or it is passed over and KiCad's files are imported alone.

## First corpus pass checklist

1. Run `tests/tools/corpus.ts` on a spread of projects (old Summer 09 → current, small → large).
2. Any `DIFF` on unmodified round-trip is a framing bug — fix before anything else.
3. For PcbDoc: `declared` ≠ `decoded` points at a layout problem in that storage.
4. Open each PcbDoc in Konium and Altium side by side; compare pads, arcs, texts.
5. Place a track in Konium, save, open in Altium, run DRC: the first real write test.
