# Speed, measured

What Konium Designer takes for its heavy steps on boards made for measuring, build by build. The numbers are made by one command, `npm run measure`, which also writes this page from `speed.json` beside it. Nothing here is written by hand.

## How the numbers are made

- **The boards** are made by rule (tests/tools/measure/board.ts), the same for every build, so that builds can be set side by side. A board is rows of one cell: an eight-lead part with a chip part on each lead, every lead routed to its chip part in three segments, the chip parts' other ends joined to ground through vias and to the supply, a ground pour over the bottom side and a supply pour over the top. Every net is joined and no design rule is broken. A board's objects are all its primitives: pads, tracks, vias, arcs, texts, the parts' 3D bodies and the poured copper.
- **The steps** are timed one by one, as computation alone, each the best of up to five runs:
  - Save: the board written as a .PcbDoc file.
  - Open: the file read, and the board made ready to draw (its objects, its nets, its first picture).
  - Redraw: the picture made again after an edit.
  - Design rule check: every rule checked over the whole board.
  - Pours: every polygon poured again.
  - 3D model: the board and its parts as a 3D model.
  - Gerber: every layer written as a Gerber file.
- **Memory** is what the open board takes: its objects, its nets and its picture, the file's own bytes apart.
- **Each board is measured in a process of its own**, with 4 GB of memory to work in (about what a browser gives a page) and 20 minutes at most. A board that runs out of either has no numbers, and the table says which it ran out of.
- **The machine** is named with each build's numbers. Numbers from two machines are not set side by side; on a shared machine the same build measured twice differs by up to a third.

## What is not measured here

- Drawing on the screen: a frame's time on a graphics card. The picture's making is measured (Open, Redraw), its painting is not.
- The schematic editor, the simulators and the routers.
- Designs as people draw them. The measuring boards are regular, and a design of the same size can be faster or slower in a step.

## The numbers

### A board of about 1,000 objects

| Build | Objects | Memory | Save | Open | Redraw | Design rule check | Pours | 3D model | Gerber |
|---|---|---|---|---|---|---|---|---|---|
| 26.215 | 946 | 31 MB | 2.0 ms | 51.4 ms | 6.2 ms | 133 ms | 47.9 ms | 6.0 ms | 77.4 ms |
| 26.216 | 946 | 34 MB | 2.7 ms | 53.4 ms | 4.9 ms | 34.4 ms | 55.2 ms | 4.5 ms | 57.7 ms |

### A board of about 10,000 objects

| Build | Objects | Memory | Save | Open | Redraw | Design rule check | Pours | 3D model | Gerber |
|---|---|---|---|---|---|---|---|---|---|
| 26.215 | 10,032 | 61 MB | 13.4 ms | 3393 ms | 68.6 ms | 14.5 s | 989 ms | 44.1 ms | 1199 ms |
| 26.216 | 10,032 | 119 MB | 16.1 ms | 669 ms | 53.3 ms | 383 ms | 690 ms | 42.9 ms | 1086 ms |

### A board of about 50,000 objects

| Build | Objects | Memory | Save | Open | Redraw | Design rule check | Pours | 3D model | Gerber |
|---|---|---|---|---|---|---|---|---|---|
| 26.215 | 50,978 | 298 MB | 91.1 ms | 126.3 s | 311 ms | 428.9 s | 15.3 s | 252 ms | 27.6 s |
| 26.216 | 50,978 | 293 MB | 72.8 ms | 3798 ms | 277 ms | 4555 ms | 4764 ms | 261 ms | 8470 ms |

### A board of about 200,000 objects

| Build | Objects | Memory | Save | Open | Redraw | Design rule check | Pours | 3D model | Gerber |
|---|---|---|---|---|---|---|---|---|---|
| 26.215 | | | not done in 20 minutes | | | | | | |
| 26.216 | 201,074 | 1,150 MB | 909 ms | 15.7 s | 1200 ms | 32.4 s | 25.1 s | 1383 ms | 53.2 s |

## The machines

| Build | Measured | Processor | Cores | Node | Pace |
|---|---|---|---|---|---|
| 26.215 | 2026-11-30 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 46.5 ms |
| 26.216 | 2026-11-30 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 47.2 ms |

Pace is the time the machine takes for a fixed piece of arithmetic (sorting 400,000 numbers and four million square roots): it tells machines apart, and a machine that is busy.
