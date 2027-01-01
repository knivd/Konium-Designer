# Measurements

What Konium Designer does, measured: how long its heavy steps take, what comes back when a design is taken through a file format, and how its SPICE simulator's answers stand beside ngspice's. Every number here is made by one command, `npm run measure`, which also writes this page from the files beside it (`speed.json`, `trips.json`, `sim.json`). Nothing here is written by hand but how the numbers are made, and what is not measured.

- [Speed](#speed)
- [Round trips](#round-trips)
- [The simulator, against ngspice](#the-simulator-against-ngspice)

## Speed

What the program takes for its heavy steps on boards made for measuring, build by build.

### How the numbers are made

- **The boards** are made by rule (tests/tools/measure/board.ts), the same for every build, so that builds can be set side by side. A board is rows of one cell: an eight-lead part with a chip part on each lead, every lead routed to its chip part in three segments, the chip parts' other ends joined to ground through vias and to the supply, a ground pour over the bottom side and a supply pour over the top. Every board passes its own design rule check with no violation. An object is a pad, a track segment, a via, a line or an arc of a part's outline, or a text; poured copper is not counted.
- **The steps** are timed one by one, as computation alone, each the best of up to five runs:
  - Save: the board written as a .PcbDoc file.
  - Open: the file read, and the board made ready to draw (its objects, its nets, its first picture).
  - Redraw: the picture made again after an edit.
  - Design rule check: every rule checked over the whole board.
  - Pours: every polygon poured again.
  - 3D model: the board and its parts as a 3D model.
  - Gerber: every layer written as a Gerber file.
- **Memory** is what the board takes once it is open: its objects, its nets and its picture, the file's own bytes apart. Before 26.217 a board that opened fast enough to be timed more than once was counted that many times over; those numbers were wrong and are left out.
- **Each board is measured in a process of its own**, with 4 GB of memory to work in (about what a browser gives a page) and 20 minutes at most. A board that runs out of either has no numbers, and the table says which it ran out of.
- **The machine** is named with each build's numbers. Numbers from two machines are not set side by side; on a shared machine the same build measured twice differs by up to a third.

### What is not measured

- Drawing on the screen: a frame's time on a graphics card. The picture's making is measured (Open, Redraw), its painting is not.
- The schematic editor, the simulators and the routers.
- Designs as people draw them. The measuring boards are regular, and a design of the same size can be faster or slower in a step.
- Browsers. The steps are run as computation in Node, on the same engine Chrome has; a browser adds its own work, and other browsers have other engines.

### The numbers

#### A board of about 1,000 objects

| Build | Objects | Memory | Save | Open | Redraw | Design rule check | Pours | 3D model | Gerber |
|---|---|---|---|---|---|---|---|---|---|
| 26.215 | 946 |  | 2.0 ms | 51.4 ms | 6.2 ms | 133 ms | 47.9 ms | 6.0 ms | 77.4 ms |
| 26.216 | 946 |  | 2.7 ms | 53.4 ms | 4.9 ms | 34.4 ms | 55.2 ms | 4.5 ms | 57.7 ms |
| 26.217 | 946 | 7 MB | 1.9 ms | 60.8 ms | 7.0 ms | 26.7 ms | 45.2 ms | 4.3 ms | 51.6 ms |
| 26.218 | 946 | 6 MB | 2.4 ms | 75.2 ms | 6.7 ms | 22.3 ms | 30.6 ms | 5.3 ms | 45.2 ms |
| 26.219 | 946 | 7 MB | 2.2 ms | 52.9 ms | 5.6 ms | 22.6 ms | 36.7 ms | 5.3 ms | 46.8 ms |
| 26.220 | 946 | 6 MB | 1.8 ms | 77.4 ms | 5.6 ms | 38.8 ms | 40.1 ms | 4.2 ms | 58.9 ms |
| 26.221 | 946 | 6 MB | 1.8 ms | 41.4 ms | 4.9 ms | 23.5 ms | 29.8 ms | 3.8 ms | 42.7 ms |
| 26.222 | 946 | 7 MB | 2.0 ms | 54.2 ms | 5.7 ms | 21.9 ms | 44.3 ms | 5.2 ms | 44.1 ms |
| 26.223 | 946 | 6 MB | 1.9 ms | 63.9 ms | 5.9 ms | 31.8 ms | 25.5 ms | 4.2 ms | 46.2 ms |
| 26.224 | 946 | 7 MB | 1.9 ms | 57.2 ms | 7.2 ms | 31.8 ms | 47.9 ms | 6.1 ms | 72.0 ms |
| 26.225 | 946 | 7 MB | 3.2 ms | 67.3 ms | 11.8 ms | 31.6 ms | 30.1 ms | 5.4 ms | 52.6 ms |
| 26.226 | 946 | 7 MB | 2.6 ms | 70.2 ms | 5.3 ms | 21.0 ms | 33.9 ms | 4.2 ms | 62.7 ms |
| 26.227 | 946 | 6 MB | 2.2 ms | 76.0 ms | 4.2 ms | 20.2 ms | 33.2 ms | 3.9 ms | 40.5 ms |
| 26.228 | 946 | 7 MB | 2.0 ms | 52.6 ms | 4.9 ms | 23.1 ms | 29.8 ms | 3.9 ms | 47.0 ms |
| 26.229 | 946 | 6 MB | 2.2 ms | 66.5 ms | 5.8 ms | 31.5 ms | 31.4 ms | 4.4 ms | 52.2 ms |
| 26.230 | 946 | 7 MB | 2.2 ms | 58.4 ms | 7.0 ms | 31.0 ms | 39.0 ms | 5.1 ms | 62.4 ms |
| 26.231 | 946 | 6 MB | 2.3 ms | 55.5 ms | 5.3 ms | 30.8 ms | 42.5 ms | 4.6 ms | 57.3 ms |
| 26.232 | 946 | 6 MB | 1.6 ms | 79.6 ms | 10.6 ms | 36.3 ms | 39.2 ms | 7.7 ms | 53.9 ms |
| 26.233 | 946 | 6 MB | 3.0 ms | 63.9 ms | 7.4 ms | 23.1 ms | 36.1 ms | 4.5 ms | 54.3 ms |
| 26.234 | 946 | 6 MB | 2.2 ms | 60.5 ms | 8.2 ms | 21.1 ms | 37.3 ms | 5.2 ms | 56.2 ms |
| 26.235 | 946 | 7 MB | 3.2 ms | 58.2 ms | 6.4 ms | 24.0 ms | 42.4 ms | 5.8 ms | 65.2 ms |
| 26.236 | 946 | 6 MB | 2.7 ms | 62.6 ms | 6.6 ms | 34.2 ms | 47.0 ms | 5.5 ms | 66.4 ms |
| 26.237 | 946 | 6 MB | 2.2 ms | 38.2 ms | 6.9 ms | 24.1 ms | 29.0 ms | 4.5 ms | 45.7 ms |
| 26.238 | 946 | 6 MB | 2.7 ms | 50.2 ms | 5.8 ms | 23.8 ms | 33.3 ms | 4.1 ms | 50.7 ms |
| 26.239 | 946 | 6 MB | 2.4 ms | 71.6 ms | 6.4 ms | 21.8 ms | 34.7 ms | 3.8 ms | 46.7 ms |
| 26.240 | 946 | 6 MB | 1.8 ms | 52.5 ms | 7.0 ms | 29.5 ms | 40.0 ms | 5.4 ms | 55.6 ms |
| 26.241 | 946 | 7 MB | 4.1 ms | 93.1 ms | 8.4 ms | 47.7 ms | 66.1 ms | 8.0 ms | 101 ms |
| 26.242 | 946 | 7 MB | 2.7 ms | 65.6 ms | 6.6 ms | 33.3 ms | 41.4 ms | 5.3 ms | 64.9 ms |
| 26.243 | 946 | 7 MB | 2.5 ms | 70.7 ms | 5.7 ms | 30.5 ms | 33.7 ms | 4.5 ms | 56.4 ms |
| 26.244 | 946 | 6 MB | 2.3 ms | 59.4 ms | 6.5 ms | 29.8 ms | 35.1 ms | 4.6 ms | 55.2 ms |
| 26.245 | 946 | 7 MB | 2.2 ms | 51.3 ms | 5.3 ms | 28.7 ms | 35.7 ms | 5.8 ms | 52.8 ms |
| 26.246 | 946 | 6 MB | 4.2 ms | 88.7 ms | 6.5 ms | 33.1 ms | 65.0 ms | 9.3 ms | 96.8 ms |
| 26.247 | 946 | 6 MB | 3.2 ms | 159 ms | 12.8 ms | 41.4 ms | 64.5 ms | 6.4 ms | 84.7 ms |
| 26.248 | 946 | 6 MB | 3.3 ms | 63.7 ms | 13.8 ms | 36.2 ms | 50.0 ms | 9.5 ms | 102 ms |
| 26.249 | 946 | 6 MB | 2.8 ms | 88.3 ms | 8.9 ms | 49.7 ms | 59.6 ms | 8.1 ms | 101 ms |
| 26.250 | 946 | 6 MB | 3.6 ms | 98.8 ms | 14.9 ms | 56.3 ms | 51.7 ms | 6.4 ms | 63.8 ms |
| 26.251 | 946 | 6 MB | 4.0 ms | 102 ms | 9.2 ms | 51.8 ms | 73.1 ms | 8.8 ms | 119 ms |
| 26.252 | 946 | 6 MB | 2.8 ms | 97.3 ms | 7.9 ms | 49.6 ms | 71.6 ms | 8.3 ms | 99.3 ms |
| 26.254 | 946 | 6 MB | 4.6 ms | 91.5 ms | 18.1 ms | 50.9 ms | 52.1 ms | 7.0 ms | 105 ms |
| 26.255 | 946 | 6 MB | 2.2 ms | 67.6 ms | 5.2 ms | 27.3 ms | 39.1 ms | 4.7 ms | 60.5 ms |
| 26.256 | 946 | 6 MB | 1.7 ms | 51.9 ms | 4.7 ms | 22.6 ms | 32.5 ms | 4.5 ms | 59.0 ms |
| 26.257 | 946 | 7 MB | 2.0 ms | 50.4 ms | 4.6 ms | 19.8 ms | 32.1 ms | 6.2 ms | 46.0 ms |
| 26.258 | 946 | 6 MB | 1.7 ms | 50.1 ms | 5.6 ms | 23.0 ms | 29.6 ms | 3.1 ms | 39.4 ms |
| 26.259 | 946 | 6 MB | 2.2 ms | 54.2 ms | 7.6 ms | 35.7 ms | 42.8 ms | 6.0 ms | 74.9 ms |
| 26.260 | 946 | 6 MB | 1.7 ms | 54.4 ms | 8.6 ms | 26.7 ms | 49.3 ms | 5.1 ms | 68.5 ms |
| 26.261 | 946 | 7 MB | 1.4 ms | 47.6 ms | 5.6 ms | 20.0 ms | 26.9 ms | 4.2 ms | 45.8 ms |
| 26.262 | 946 | 7 MB | 2.6 ms | 84.5 ms | 8.0 ms | 40.1 ms | 53.7 ms | 6.5 ms | 89.6 ms |
| 26.263 | 946 | 7 MB | 4.4 ms | 77.8 ms | 7.5 ms | 38.5 ms | 51.5 ms | 6.0 ms | 76.7 ms |
| 26.265 | 946 | 7 MB | 2.1 ms | 77.2 ms | 7.1 ms | 42.2 ms | 51.2 ms | 7.1 ms | 84.1 ms |
| 26.266 | 946 | 7 MB | 3.6 ms | 68.1 ms | 9.9 ms | 30.5 ms | 46.5 ms | 5.1 ms | 62.5 ms |
| 26.267 | 946 | 7 MB | 1.7 ms | 59.5 ms | 7.5 ms | 28.6 ms | 39.1 ms | 5.0 ms | 60.5 ms |
| 26.268 | 946 | 7 MB | 3.7 ms | 74.9 ms | 10.0 ms | 36.8 ms | 48.3 ms | 6.1 ms | 72.2 ms |
| 26.269 | 946 | 7 MB | 3.2 ms | 78.7 ms | 11.5 ms | 36.3 ms | 64.2 ms | 8.7 ms | 79.5 ms |
| 26.271 | 946 | 7 MB | 2.1 ms | 65.3 ms | 7.9 ms | 27.4 ms | 40.1 ms | 5.5 ms | 66.5 ms |
| 26.272 | 946 | 7 MB | 1.8 ms | 65.5 ms | 5.8 ms | 32.3 ms | 41.5 ms | 5.3 ms | 57.5 ms |
| 26.273 | 946 | 7 MB | 2.2 ms | 65.3 ms | 6.2 ms | 31.4 ms | 41.9 ms | 4.9 ms | 57.7 ms |
| 26.274 | 946 | 7 MB | 2.2 ms | 72.0 ms | 10.1 ms | 33.6 ms | 52.7 ms | 5.6 ms | 93.0 ms |
| 26.275 | 946 | 7 MB | 1.9 ms | 59.3 ms | 5.6 ms | 30.6 ms | 36.9 ms | 4.9 ms | 54.3 ms |
| 26.276 | 946 | 7 MB | 1.9 ms | 46.8 ms | 5.2 ms | 26.2 ms | 30.1 ms | 4.7 ms | 52.3 ms |
| 26.278 | 946 | 7 MB | 2.3 ms | 59.4 ms | 6.1 ms | 27.8 ms | 32.5 ms | 5.7 ms | 47.2 ms |
| 26.279 | 946 | 7 MB | 2.6 ms | 62.0 ms | 5.0 ms | 24.6 ms | 26.7 ms | 4.6 ms | 52.2 ms |
| 26.280 | 946 | 7 MB | 1.9 ms | 65.7 ms | 5.6 ms | 26.4 ms | 32.1 ms | 6.6 ms | 54.5 ms |
| 26.281 | 946 | 7 MB | 1.9 ms | 64.6 ms | 7.9 ms | 28.6 ms | 42.7 ms | 5.6 ms | 53.3 ms |
| 26.282 | 946 | 7 MB | 1.9 ms | 48.1 ms | 5.7 ms | 26.8 ms | 34.6 ms | 5.8 ms | 60.9 ms |
| 27.001 | 946 | 7 MB | 1.9 ms | 59.7 ms | 8.5 ms | 27.8 ms | 35.1 ms | 5.0 ms | 56.0 ms |
| 27.002 | 946 | 7 MB | 2.0 ms | 63.6 ms | 5.1 ms | 25.2 ms | 36.5 ms | 5.0 ms | 53.2 ms |
| 27.003 | 946 | 7 MB | 2.2 ms | 48.4 ms | 4.8 ms | 24.4 ms | 33.1 ms | 4.1 ms | 48.6 ms |
| 27.004 | 946 | 7 MB | 1.7 ms | 54.7 ms | 4.7 ms | 24.5 ms | 32.2 ms | 4.7 ms | 49.1 ms |

#### A board of about 10,000 objects

| Build | Objects | Memory | Save | Open | Redraw | Design rule check | Pours | 3D model | Gerber |
|---|---|---|---|---|---|---|---|---|---|
| 26.215 | 10,032 | 61 MB | 13.4 ms | 3.39 s | 68.6 ms | 14.5 s | 989 ms | 44.1 ms | 1.20 s |
| 26.216 | 10,032 |  | 16.1 ms | 669 ms | 53.3 ms | 383 ms | 690 ms | 42.9 ms | 1.09 s |
| 26.217 | 10,032 | 59 MB | 15.3 ms | 593 ms | 60.5 ms | 409 ms | 808 ms | 53.3 ms | 1.06 s |
| 26.218 | 10,032 | 59 MB | 10.8 ms | 551 ms | 57.8 ms | 348 ms | 601 ms | 43.0 ms | 855 ms |
| 26.219 | 10,032 | 59 MB | 12.4 ms | 367 ms | 38.6 ms | 348 ms | 701 ms | 35.1 ms | 1.05 s |
| 26.220 | 10,032 | 59 MB | 10.8 ms | 463 ms | 47.9 ms | 303 ms | 448 ms | 40.1 ms | 875 ms |
| 26.221 | 10,032 | 59 MB | 8.2 ms | 390 ms | 39.0 ms | 310 ms | 531 ms | 31.3 ms | 862 ms |
| 26.222 | 10,032 | 59 MB | 10.4 ms | 439 ms | 56.5 ms | 349 ms | 714 ms | 39.8 ms | 932 ms |
| 26.223 | 10,032 | 59 MB | 13.3 ms | 460 ms | 51.3 ms | 413 ms | 710 ms | 35.1 ms | 1.07 s |
| 26.224 | 10,032 | 59 MB | 13.2 ms | 456 ms | 62.7 ms | 530 ms | 719 ms | 52.3 ms | 1.13 s |
| 26.225 | 10,032 | 59 MB | 17.0 ms | 699 ms | 62.5 ms | 443 ms | 797 ms | 50.4 ms | 937 ms |
| 26.226 | 10,032 | 59 MB | 15.2 ms | 411 ms | 44.4 ms | 380 ms | 638 ms | 45.6 ms | 989 ms |
| 26.227 | 10,032 | 59 MB | 10.8 ms | 382 ms | 54.9 ms | 358 ms | 496 ms | 39.3 ms | 904 ms |
| 26.228 | 10,032 | 59 MB | 12.3 ms | 362 ms | 44.1 ms | 325 ms | 522 ms | 28.7 ms | 836 ms |
| 26.229 | 10,032 | 59 MB | 8.0 ms | 494 ms | 52.9 ms | 443 ms | 760 ms | 60.5 ms | 1.05 s |
| 26.230 | 10,032 | 59 MB | 10.3 ms | 509 ms | 53.5 ms | 460 ms | 878 ms | 41.4 ms | 1.19 s |
| 26.231 | 10,032 | 59 MB | 10.0 ms | 563 ms | 52.4 ms | 523 ms | 750 ms | 65.4 ms | 1.17 s |
| 26.232 | 10,032 | 59 MB | 12.9 ms | 644 ms | 53.7 ms | 404 ms | 545 ms | 54.0 ms | 1.09 s |
| 26.233 | 10,032 | 59 MB | 16.2 ms | 433 ms | 77.8 ms | 358 ms | 737 ms | 35.9 ms | 1.40 s |
| 26.234 | 10,032 | 59 MB | 10.0 ms | 369 ms | 48.1 ms | 354 ms | 602 ms | 38.0 ms | 938 ms |
| 26.235 | 10,032 | 59 MB | 13.7 ms | 478 ms | 71.0 ms | 502 ms | 821 ms | 39.8 ms | 1.18 s |
| 26.236 | 10,032 | 59 MB | 15.1 ms | 544 ms | 55.6 ms | 354 ms | 751 ms | 36.5 ms | 884 ms |
| 26.237 | 10,032 | 59 MB | 9.8 ms | 351 ms | 38.1 ms | 349 ms | 517 ms | 36.2 ms | 810 ms |
| 26.238 | 10,032 | 59 MB | 8.6 ms | 429 ms | 50.9 ms | 327 ms | 504 ms | 32.9 ms | 877 ms |
| 26.239 | 10,032 | 59 MB | 10.4 ms | 449 ms | 69.3 ms | 424 ms | 650 ms | 36.8 ms | 949 ms |
| 26.240 | 10,032 | 59 MB | 11.5 ms | 531 ms | 56.5 ms | 410 ms | 522 ms | 50.3 ms | 1.14 s |
| 26.241 | 10,032 | 59 MB | 16.5 ms | 871 ms | 65.1 ms | 487 ms | 945 ms | 67.4 ms | 1.28 s |
| 26.242 | 10,032 | 59 MB | 13.6 ms | 646 ms | 82.5 ms | 547 ms | 711 ms | 42.5 ms | 1.06 s |
| 26.243 | 10,032 | 59 MB | 13.3 ms | 461 ms | 55.4 ms | 407 ms | 541 ms | 43.6 ms | 1.01 s |
| 26.244 | 10,032 | 59 MB | 11.0 ms | 517 ms | 52.5 ms | 398 ms | 517 ms | 52.0 ms | 968 ms |
| 26.245 | 10,032 | 59 MB | 9.6 ms | 442 ms | 49.7 ms | 391 ms | 479 ms | 40.1 ms | 924 ms |
| 26.246 | 10,032 | 59 MB | 19.8 ms | 863 ms | 80.4 ms | 726 ms | 1.01 s | 68.2 ms | 1.31 s |
| 26.247 | 10,032 | 59 MB | 21.0 ms | 965 ms | 123 ms | 704 ms | 1.65 s | 53.0 ms | 1.77 s |
| 26.248 | 10,032 | 59 MB | 20.0 ms | 911 ms | 96.2 ms | 677 ms | 1.03 s | 58.6 ms | 1.46 s |
| 26.249 | 10,032 | 59 MB | 19.6 ms | 899 ms | 99.3 ms | 759 ms | 1.10 s | 77.3 ms | 1.71 s |
| 26.250 | 10,032 | 59 MB | 19.3 ms | 761 ms | 72.8 ms | 717 ms | 1.03 s | 59.0 ms | 1.37 s |
| 26.251 | 10,032 | 59 MB | 16.4 ms | 639 ms | 91.6 ms | 694 ms | 895 ms | 65.7 ms | 1.36 s |
| 26.252 | 10,032 | 59 MB | 14.2 ms | 960 ms | 76.9 ms | 473 ms | 801 ms | 45.5 ms | 1.20 s |
| 26.254 | 10,032 | 59 MB | 18.0 ms | 899 ms | 91.1 ms | 756 ms | 1.09 s | 56.7 ms | 1.50 s |
| 26.255 | 10,032 | 59 MB | 9.1 ms | 347 ms | 43.1 ms | 301 ms | 820 ms | 53.0 ms | 756 ms |
| 26.256 | 10,032 | 59 MB | 7.2 ms | 360 ms | 63.4 ms | 309 ms | 454 ms | 41.9 ms | 954 ms |
| 26.257 | 10,032 | 59 MB | 10.3 ms | 385 ms | 46.0 ms | 360 ms | 555 ms | 33.1 ms | 1.09 s |
| 26.258 | 10,032 | 59 MB | 7.8 ms | 409 ms | 44.8 ms | 347 ms | 446 ms | 30.1 ms | 824 ms |
| 26.259 | 10,032 | 59 MB | 9.1 ms | 632 ms | 63.7 ms | 451 ms | 468 ms | 41.9 ms | 992 ms |
| 26.260 | 10,032 | 59 MB | 13.9 ms | 557 ms | 59.1 ms | 424 ms | 761 ms | 46.5 ms | 1.12 s |
| 26.261 | 10,032 | 59 MB | 8.4 ms | 321 ms | 40.0 ms | 336 ms | 545 ms | 31.3 ms | 736 ms |
| 26.262 | 10,032 | 62 MB | 15.7 ms | 664 ms | 71.9 ms | 567 ms | 822 ms | 49.2 ms | 1.20 s |
| 26.263 | 10,032 | 62 MB | 17.2 ms | 833 ms | 89.3 ms | 688 ms | 1.04 s | 65.5 ms | 1.30 s |
| 26.265 | 10,032 | 62 MB | 17.9 ms | 858 ms | 106 ms | 782 ms | 1.02 s | 56.9 ms | 1.36 s |
| 26.266 | 10,032 | 62 MB | 10.5 ms | 540 ms | 62.8 ms | 435 ms | 764 ms | 41.7 ms | 979 ms |
| 26.267 | 10,032 | 62 MB | 12.8 ms | 496 ms | 59.9 ms | 451 ms | 693 ms | 38.6 ms | 913 ms |
| 26.268 | 10,032 | 62 MB | 12.5 ms | 680 ms | 70.6 ms | 486 ms | 778 ms | 45.0 ms | 1.10 s |
| 26.269 | 10,032 | 62 MB | 14.1 ms | 790 ms | 104 ms | 641 ms | 1.08 s | 73.4 ms | 1.35 s |
| 26.271 | 10,032 | 62 MB | 13.3 ms | 533 ms | 51.9 ms | 403 ms | 581 ms | 56.4 ms | 996 ms |
| 26.272 | 10,032 | 62 MB | 10.8 ms | 467 ms | 54.4 ms | 408 ms | 526 ms | 38.7 ms | 922 ms |
| 26.273 | 10,032 | 62 MB | 12.4 ms | 567 ms | 64.6 ms | 488 ms | 748 ms | 44.4 ms | 1.05 s |
| 26.274 | 10,032 | 62 MB | 11.4 ms | 639 ms | 63.4 ms | 481 ms | 765 ms | 52.6 ms | 1.18 s |
| 26.275 | 10,032 | 62 MB | 11.2 ms | 471 ms | 58.3 ms | 462 ms | 654 ms | 39.4 ms | 957 ms |
| 26.276 | 10,032 | 62 MB | 10.3 ms | 398 ms | 47.1 ms | 349 ms | 440 ms | 34.6 ms | 758 ms |
| 26.278 | 10,032 | 62 MB | 10.6 ms | 462 ms | 53.2 ms | 393 ms | 703 ms | 34.7 ms | 861 ms |
| 26.279 | 10,032 | 62 MB | 8.1 ms | 456 ms | 49.6 ms | 387 ms | 471 ms | 46.2 ms | 817 ms |
| 26.280 | 10,032 | 62 MB | 10.3 ms | 429 ms | 62.5 ms | 403 ms | 575 ms | 41.0 ms | 974 ms |
| 26.281 | 10,032 | 62 MB | 14.3 ms | 726 ms | 53.6 ms | 480 ms | 814 ms | 43.2 ms | 1.07 s |
| 26.282 | 10,032 | 62 MB | 11.2 ms | 512 ms | 60.8 ms | 356 ms | 763 ms | 41.6 ms | 1.05 s |
| 27.001 | 10,032 | 62 MB | 14.1 ms | 517 ms | 51.4 ms | 405 ms | 763 ms | 49.2 ms | 972 ms |
| 27.002 | 10,032 | 62 MB | 11.9 ms | 453 ms | 52.7 ms | 415 ms | 743 ms | 35.2 ms | 873 ms |
| 27.003 | 10,032 | 62 MB | 11.5 ms | 452 ms | 47.3 ms | 383 ms | 511 ms | 35.4 ms | 893 ms |
| 27.004 | 10,032 | 62 MB | 10.4 ms | 495 ms | 46.4 ms | 395 ms | 536 ms | 49.2 ms | 941 ms |

#### A board of about 50,000 objects

| Build | Objects | Memory | Save | Open | Redraw | Design rule check | Pours | 3D model | Gerber |
|---|---|---|---|---|---|---|---|---|---|
| 26.215 | 50,978 | 298 MB | 91.1 ms | 126.3 s | 311 ms | 428.9 s | 15.3 s | 252 ms | 27.6 s |
| 26.216 | 50,978 | 293 MB | 72.8 ms | 3.80 s | 277 ms | 4.56 s | 4.76 s | 261 ms | 8.47 s |
| 26.217 | 50,978 | 292 MB | 96.0 ms | 3.04 s | 319 ms | 4.49 s | 4.70 s | 211 ms | 8.66 s |
| 26.218 | 50,978 | 292 MB | 66.2 ms | 2.92 s | 232 ms | 5.22 s | 4.16 s | 249 ms | 7.80 s |
| 26.219 | 50,978 | 292 MB | 85.5 ms | 3.03 s | 319 ms | 3.89 s | 5.01 s | 326 ms | 6.85 s |
| 26.220 | 50,978 | 292 MB | 60.3 ms | 2.37 s | 264 ms | 3.25 s | 4.35 s | 238 ms | 7.58 s |
| 26.221 | 50,978 | 292 MB | 70.1 ms | 2.54 s | 327 ms | 3.73 s | 4.36 s | 174 ms | 7.27 s |
| 26.222 | 50,978 | 292 MB | 76.8 ms | 2.50 s | 274 ms | 3.62 s | 4.79 s | 254 ms | 9.02 s |
| 26.223 | 50,978 | 292 MB | 71.4 ms | 3.12 s | 245 ms | 4.19 s | 3.91 s | 251 ms | 8.06 s |
| 26.224 | 50,978 | 292 MB | 76.8 ms | 2.75 s | 287 ms | 3.88 s | 4.32 s | 248 ms | 8.34 s |
| 26.225 | 50,978 | 292 MB | 115 ms | 3.06 s | 360 ms | 4.32 s | 4.31 s | 244 ms | 8.48 s |
| 26.226 | 50,978 | 292 MB | 96.7 ms | 3.00 s | 305 ms | 5.28 s | 4.44 s | 213 ms | 7.45 s |
| 26.227 | 50,978 | 292 MB | 69.0 ms | 2.82 s | 275 ms | 3.76 s | 3.86 s | 195 ms | 8.54 s |
| 26.228 | 50,978 | 292 MB | 82.9 ms | 2.60 s | 248 ms | 3.73 s | 3.60 s | 210 ms | 7.28 s |
| 26.229 | 50,978 | 292 MB | 67.9 ms | 4.03 s | 344 ms | 4.10 s | 4.62 s | 347 ms | 8.25 s |
| 26.230 | 50,978 | 292 MB | 82.0 ms | 3.15 s | 302 ms | 5.04 s | 3.99 s | 198 ms | 7.15 s |
| 26.231 | 50,978 | 292 MB | 100 ms | 3.23 s | 329 ms | 4.66 s | 4.44 s | 282 ms | 7.85 s |
| 26.232 | 50,978 | 292 MB | 89.7 ms | 2.82 s | 286 ms | 4.33 s | 4.14 s | 214 ms | 8.05 s |
| 26.233 | 50,978 | 292 MB | 93.6 ms | 2.60 s | 373 ms | 4.06 s | 4.89 s | 186 ms | 9.22 s |
| 26.234 | 50,978 | 292 MB | 78.2 ms | 2.81 s | 283 ms | 3.35 s | 4.00 s | 161 ms | 6.33 s |
| 26.235 | 50,978 | 292 MB | 96.3 ms | 3.07 s | 320 ms | 5.48 s | 5.18 s | 290 ms | 8.48 s |
| 26.236 | 50,978 | 292 MB | 102 ms | 2.70 s | 391 ms | 6.88 s | 5.27 s | 246 ms | 8.67 s |
| 26.237 | 50,978 | 292 MB | 77.0 ms | 2.52 s | 235 ms | 3.51 s | 3.62 s | 314 ms | 8.46 s |
| 26.238 | 50,978 | 292 MB | 73.4 ms | 2.19 s | 232 ms | 3.17 s | 3.97 s | 256 ms | 6.57 s |
| 26.239 | 50,978 | 292 MB | 88.6 ms | 2.63 s | 309 ms | 4.25 s | 4.48 s | 201 ms | 8.56 s |
| 26.240 | 50,978 | 292 MB | 61.6 ms | 2.80 s | 290 ms | 4.05 s | 3.79 s | 192 ms | 6.90 s |
| 26.241 | 50,978 | 292 MB | 110 ms | 4.08 s | 438 ms | 6.11 s | 5.13 s | 344 ms | 10.3 s |
| 26.242 | 50,978 | 292 MB | 78.2 ms | 3.46 s | 468 ms | 5.83 s | 4.46 s | 296 ms | 7.23 s |
| 26.243 | 50,978 | 292 MB | 78.3 ms | 3.03 s | 307 ms | 4.12 s | 4.17 s | 285 ms | 7.78 s |
| 26.244 | 50,978 | 292 MB | 59.5 ms | 3.01 s | 272 ms | 4.08 s | 4.05 s | 233 ms | 7.01 s |
| 26.245 | 50,978 | 292 MB | 85.6 ms | 2.82 s | 338 ms | 3.79 s | 3.89 s | 349 ms | 7.56 s |
| 26.246 | 50,978 | 292 MB | 86.7 ms | 5.03 s | 442 ms | 7.34 s | 6.15 s | 360 ms | 11.8 s |
| 26.247 | 50,978 | 292 MB | 240 ms | 5.29 s | 504 ms | 7.10 s | 7.63 s | 327 ms | 13.2 s |
| 26.248 | 50,978 | 292 MB | 71.7 ms | 5.39 s | 546 ms | 7.49 s | 6.64 s | 533 ms | 11.4 s |
| 26.249 | 50,978 | 292 MB | 144 ms | 5.32 s | 425 ms | 7.02 s | 5.84 s | 297 ms | 11.6 s |
| 26.250 | 50,978 | 292 MB | 129 ms | 3.97 s | 335 ms | 7.64 s | 4.97 s | 426 ms | 10.6 s |
| 26.251 | 50,978 | 292 MB | 105 ms | 4.01 s | 354 ms | 5.79 s | 5.69 s | 313 ms | 10.2 s |
| 26.252 | 50,978 | 292 MB | 80.1 ms | 4.01 s | 472 ms | 6.76 s | 5.36 s | 313 ms | 12.0 s |
| 26.254 | 50,978 | 292 MB | 86.4 ms | 4.08 s | 448 ms | 6.14 s | 6.20 s | 311 ms | 11.0 s |
| 26.255 | 50,978 | 292 MB | 77.5 ms | 2.76 s | 223 ms | 3.09 s | 4.08 s | 223 ms | 6.69 s |
| 26.256 | 50,978 | 292 MB | 68.4 ms | 2.46 s | 228 ms | 3.37 s | 3.27 s | 230 ms | 6.68 s |
| 26.257 | 50,978 | 292 MB | 82.7 ms | 2.78 s | 236 ms | 3.63 s | 3.88 s | 183 ms | 7.22 s |
| 26.258 | 50,978 | 292 MB | 63.0 ms | 2.82 s | 274 ms | 4.20 s | 3.37 s | 136 ms | 5.45 s |
| 26.259 | 50,978 | 292 MB | 69.7 ms | 3.19 s | 335 ms | 3.99 s | 5.19 s | 322 ms | 8.50 s |
| 26.260 | 50,978 | 292 MB | 82.4 ms | 3.03 s | 367 ms | 5.18 s | 4.30 s | 289 ms | 8.81 s |
| 26.261 | 50,978 | 292 MB | 68.4 ms | 1.89 s | 240 ms | 3.36 s | 3.08 s | 209 ms | 5.97 s |
| 26.262 | 50,978 | 308 MB | 95.3 ms | 3.75 s | 382 ms | 6.63 s | 5.44 s | 411 ms | 9.71 s |
| 26.263 | 50,978 | 308 MB | 98.1 ms | 4.16 s | 407 ms | 9.30 s | 5.57 s | 419 ms | 9.78 s |
| 26.265 | 50,978 | 308 MB | 101 ms | 3.98 s | 378 ms | 6.07 s | 5.44 s | 408 ms | 9.63 s |
| 26.266 | 50,978 | 308 MB | 123 ms | 2.88 s | 332 ms | 4.61 s | 4.04 s | 220 ms | 7.69 s |
| 26.267 | 50,978 | 308 MB | 65.7 ms | 2.91 s | 288 ms | 4.18 s | 3.71 s | 207 ms | 6.77 s |
| 26.268 | 50,978 | 308 MB | 84.2 ms | 3.39 s | 316 ms | 5.04 s | 4.32 s | 266 ms | 8.21 s |
| 26.269 | 50,978 | 308 MB | 107 ms | 3.76 s | 385 ms | 5.88 s | 5.64 s | 385 ms | 9.20 s |
| 26.271 | 50,978 | 308 MB | 62.4 ms | 2.76 s | 293 ms | 3.87 s | 3.97 s | 176 ms | 6.03 s |
| 26.272 | 50,978 | 308 MB | 93.5 ms | 3.08 s | 285 ms | 3.95 s | 3.43 s | 248 ms | 6.59 s |
| 26.273 | 50,978 | 308 MB | 76.4 ms | 3.58 s | 327 ms | 5.44 s | 4.81 s | 244 ms | 7.96 s |
| 26.274 | 50,978 | 308 MB | 91.7 ms | 3.36 s | 325 ms | 5.56 s | 4.29 s | 299 ms | 8.31 s |
| 26.275 | 50,978 | 310 MB | 72.6 ms | 3.14 s | 273 ms | 4.40 s | 3.46 s | 204 ms | 6.21 s |
| 26.276 | 50,978 | 310 MB | 52.9 ms | 2.23 s | 244 ms | 3.54 s | 3.31 s | 164 ms | 6.34 s |
| 26.278 | 50,978 | 310 MB | 105 ms | 2.85 s | 277 ms | 3.97 s | 3.94 s | 171 ms | 6.81 s |
| 26.279 | 50,978 | 310 MB | 66.5 ms | 2.58 s | 269 ms | 3.83 s | 3.57 s | 278 ms | 6.74 s |
| 26.280 | 50,978 | 310 MB | 79.7 ms | 3.26 s | 271 ms | 5.15 s | 3.86 s | 218 ms | 6.80 s |
| 26.281 | 50,978 | 310 MB | 79.6 ms | 3.06 s | 290 ms | 4.01 s | 4.32 s | 188 ms | 7.78 s |
| 26.282 | 50,978 | 310 MB | 75.5 ms | 3.04 s | 270 ms | 3.59 s | 4.36 s | 230 ms | 7.71 s |
| 27.001 | 50,978 | 310 MB | 111 ms | 3.15 s | 288 ms | 4.06 s | 4.34 s | 234 ms | 7.94 s |
| 27.002 | 50,978 | 310 MB | 80.6 ms | 3.14 s | 265 ms | 3.77 s | 4.05 s | 275 ms | 7.56 s |
| 27.003 | 50,978 | 310 MB | 77.0 ms | 2.56 s | 285 ms | 3.75 s | 4.01 s | 184 ms | 6.61 s |
| 27.004 | 50,978 | 310 MB | 82.7 ms | 2.87 s | 270 ms | 4.02 s | 4.03 s | 258 ms | 7.76 s |

#### A board of about 200,000 objects

| Build | Objects | Memory | Save | Open | Redraw | Design rule check | Pours | 3D model | Gerber |
|---|---|---|---|---|---|---|---|---|---|
| 26.215 | | | not done in 20 minutes | | | | | | |
| 26.216 | 201,074 | 1,150 MB | 909 ms | 15.7 s | 1.20 s | 32.4 s | 25.1 s | 1.38 s | 53.2 s |
| 26.217 | 201,074 | 1,149 MB | 907 ms | 17.0 s | 1.35 s | 32.0 s | 24.4 s | 942 ms | 51.5 s |
| 26.218 | 201,074 | 1,149 MB | 824 ms | 13.9 s | 1.06 s | 25.1 s | 20.9 s | 884 ms | 45.5 s |
| 26.219 | 201,074 | 1,149 MB | 770 ms | 14.3 s | 1.17 s | 25.8 s | 20.4 s | 1.14 s | 44.7 s |
| 26.220 | 201,074 | 1,149 MB | 855 ms | 16.2 s | 1.46 s | 30.6 s | 22.9 s | 1.22 s | 52.4 s |
| 26.221 | 201,074 | 1,149 MB | 804 ms | 16.3 s | 1.33 s | 28.3 s | 24.3 s | 1.08 s | 47.5 s |
| 26.222 | 201,074 | 1,149 MB | 882 ms | 14.1 s | 1.14 s | 29.1 s | 25.3 s | 1.28 s | 50.6 s |
| 26.223 | 201,074 | 1,149 MB | 811 ms | 14.1 s | 1.10 s | 29.4 s | 23.1 s | 1.23 s | 50.1 s |
| 26.224 | 201,074 | 1,149 MB | 1.04 s | 15.2 s | 1.20 s | 31.8 s | 24.3 s | 1.05 s | 50.7 s |
| 26.225 | 201,074 | 1,149 MB | 800 ms | 15.6 s | 1.02 s | 29.7 s | 22.7 s | 937 ms | 50.1 s |
| 26.226 | 201,074 | 1,149 MB | 765 ms | 14.5 s | 1.37 s | 31.1 s | 25.1 s | 1.02 s | 49.6 s |
| 26.227 | 201,074 | 1,149 MB | 812 ms | 14.8 s | 1.07 s | 29.0 s | 20.7 s | 717 ms | 43.4 s |
| 26.228 | 201,074 | 1,149 MB | 719 ms | 13.3 s | 965 ms | 24.2 s | 16.7 s | 756 ms | 35.3 s |
| 26.229 | 201,074 | 1,149 MB | 750 ms | 16.4 s | 1.16 s | 29.5 s | 23.8 s | 1.21 s | 52.8 s |
| 26.230 | 201,074 | 1,149 MB | 921 ms | 19.5 s | 1.43 s | 33.1 s | 22.8 s | 1.39 s | 49.7 s |
| 26.231 | 201,074 | 1,149 MB | 1.04 s | 20.7 s | 1.49 s | 41.1 s | 26.9 s | 1.40 s | 58.5 s |
| 26.232 | 201,074 | 1,149 MB | 796 ms | 16.8 s | 1.26 s | 30.0 s | 21.1 s | 1.07 s | 46.1 s |
| 26.233 | 201,074 | 1,149 MB | 996 ms | 18.1 s | 1.70 s | 36.8 s | 25.7 s | 1.64 s | 56.7 s |
| 26.234 | 201,074 | 1,149 MB | 798 ms | 14.2 s | 1.24 s | 28.7 s | 24.0 s | 908 ms | 48.7 s |
| 26.235 | 201,074 | 1,149 MB | 932 ms | 16.3 s | 1.26 s | 32.2 s | 24.4 s | 1.06 s | 48.9 s |
| 26.236 | 201,074 | 1,149 MB | 778 ms | 17.6 s | 1.23 s | 34.6 s | 22.9 s | 1.13 s | 53.7 s |
| 26.237 | 201,074 | 1,149 MB | 1.01 s | 12.7 s | 1.01 s | 24.0 s | 19.2 s | 729 ms | 43.0 s |
| 26.238 | 201,074 | 1,149 MB | 757 ms | 13.2 s | 1.12 s | 22.9 s | 19.5 s | 929 ms | 46.6 s |
| 26.239 | 201,074 | 1,149 MB | 945 ms | 16.5 s | 1.22 s | 28.3 s | 26.1 s | 1.14 s | 54.3 s |
| 26.240 | 201,074 | 1,149 MB | 742 ms | 15.2 s | 1.42 s | 30.7 s | 22.4 s | 1.07 s | 49.1 s |
| 26.241 | 201,074 | 1,149 MB | 1.05 s | 21.4 s | 1.56 s | 46.9 s | 30.1 s | 1.64 s | 59.7 s |
| 26.242 | 201,074 | 1,149 MB | 914 ms | 16.8 s | 1.26 s | 31.1 s | 21.7 s | 981 ms | 47.0 s |
| 26.243 | 201,074 | 1,149 MB | 757 ms | 16.9 s | 1.31 s | 30.1 s | 23.9 s | 952 ms | 43.4 s |
| 26.244 | 201,074 | 1,149 MB | 839 ms | 15.1 s | 1.21 s | 29.0 s | 21.1 s | 994 ms | 43.5 s |
| 26.245 | 201,074 | 1,149 MB | 979 ms | 14.6 s | 1.23 s | 30.1 s | 22.2 s | 1.39 s | 45.6 s |
| 26.246 | 201,074 | 1,149 MB | 974 ms | 21.4 s | 1.75 s | 45.5 s | 26.4 s | 1.55 s | 59.4 s |
| 26.247 | 201,074 | 1,149 MB | 1.09 s | 22.7 s | 1.56 s | 45.8 s | 29.3 s | 1.69 s | 58.2 s |
| 26.248 | 201,074 | 1,149 MB | 953 ms | 23.9 s | 1.82 s | 50.9 s | 30.2 s | 1.59 s | 63.1 s |
| 26.249 | 201,074 | 1,149 MB | 834 ms | 22.8 s | 1.37 s | 40.5 s | 28.7 s | 1.15 s | 63.3 s |
| 26.250 | 201,074 | 1,149 MB | 1.16 s | 23.5 s | 1.71 s | 49.6 s | 24.4 s | 1.05 s | 49.2 s |
| 26.251 | 201,074 | 1,149 MB | 882 ms | 20.6 s | 1.67 s | 44.7 s | 28.9 s | 1.58 s | 56.9 s |
| 26.252 | 201,074 | 1,149 MB | 1.26 s | 25.1 s | 2.11 s | 55.9 s | 30.5 s | 1.50 s | 60.5 s |
| 26.254 | 201,074 | 1,149 MB | 1.12 s | 24.4 s | 1.96 s | 56.2 s | 29.7 s | 2.00 s | 65.0 s |
| 26.255 | 201,074 | 1,149 MB | 951 ms | 14.1 s | 1.52 s | 25.9 s | 18.8 s | 1.11 s | 43.1 s |
| 26.256 | 201,074 | 1,149 MB | 694 ms | 14.9 s | 1.17 s | 28.2 s | 19.5 s | 779 ms | 43.5 s |
| 26.257 | 201,074 | 1,149 MB | 675 ms | 13.4 s | 1.14 s | 30.8 s | 21.5 s | 1.08 s | 47.6 s |
| 26.258 | 201,074 | 1,149 MB | 826 ms | 13.7 s | 1.06 s | 29.8 s | 23.6 s | 871 ms | 47.0 s |
| 26.259 | 201,074 | 1,149 MB | 722 ms | 16.2 s | 1.45 s | 31.0 s | 23.4 s | 999 ms | 48.1 s |
| 26.260 | 201,074 | 1,149 MB | 764 ms | 16.8 s | 1.22 s | 35.8 s | 23.9 s | 875 ms | 54.0 s |
| 26.261 | 201,074 | 1,149 MB | 607 ms | 11.2 s | 799 ms | 25.7 s | 18.7 s | 1.02 s | 36.2 s |
| 26.262 | 201,074 | 1,219 MB | 942 ms | 20.3 s | 1.59 s | 54.0 s | 27.4 s | 1.21 s | 59.4 s |
| 26.263 | 201,074 | 1,219 MB | 1.38 s | 21.0 s | 2.07 s | 52.7 s | 33.0 s | 1.44 s | 66.1 s |
| 26.265 | 201,074 | 1,219 MB | 1.02 s | 22.1 s | 1.54 s | 46.1 s | 27.2 s | 1.23 s | 58.4 s |
| 26.266 | 201,074 | 1,219 MB | 756 ms | 17.2 s | 1.35 s | 46.0 s | 26.4 s | 1.24 s | 56.0 s |
| 26.267 | 201,074 | 1,220 MB | 732 ms | 15.1 s | 1.15 s | 32.0 s | 20.5 s | 1.26 s | 43.6 s |
| 26.268 | 201,074 | 1,219 MB | 681 ms | 16.9 s | 1.34 s | 37.1 s | 23.2 s | 1.36 s | 50.0 s |
| 26.269 | 201,074 | 1,219 MB | 916 ms | 22.8 s | 1.87 s | 51.7 s | 30.6 s | 1.79 s | 66.7 s |
| 26.271 | 201,074 | 1,219 MB | 697 ms | 14.7 s | 1.14 s | 29.4 s | 22.2 s | 1.38 s | 45.5 s |
| 26.272 | 201,074 | 1,219 MB | 864 ms | 14.6 s | 1.14 s | 30.1 s | 18.2 s | 911 ms | 40.2 s |
| 26.273 | 201,074 | 1,219 MB | 768 ms | 17.7 s | 1.33 s | 38.6 s | 22.8 s | 1.32 s | 49.4 s |
| 26.274 | 201,074 | 1,219 MB | 806 ms | 18.9 s | 1.32 s | 35.7 s | 24.0 s | 1.47 s | 47.0 s |
| 26.275 | 201,074 | 1,230 MB | 674 ms | 14.1 s | 1.16 s | 31.3 s | 19.4 s | 901 ms | 41.1 s |
| 26.276 | 201,074 | 1,230 MB | 802 ms | 13.9 s | 1.09 s | 25.9 s | 19.7 s | 1.21 s | 43.0 s |
| 26.278 | 201,074 | 1,230 MB | 1.05 s | 14.8 s | 1.31 s | 33.6 s | 22.3 s | 1.05 s | 47.9 s |
| 26.279 | 201,074 | 1,230 MB | 941 ms | 15.2 s | 1.18 s | 28.2 s | 20.1 s | 969 ms | 40.2 s |
| 26.280 | 201,074 | 1,230 MB | 727 ms | 15.0 s | 1.19 s | 30.7 s | 21.0 s | 1.27 s | 44.0 s |
| 26.281 | 201,074 | 1,230 MB | 687 ms | 15.8 s | 1.22 s | 28.2 s | 21.2 s | 1.04 s | 48.1 s |
| 26.282 | 201,074 | 1,230 MB | 839 ms | 16.2 s | 1.39 s | 30.9 s | 21.3 s | 1.05 s | 49.2 s |
| 27.001 | 201,074 | 1,230 MB | 937 ms | 16.4 s | 1.23 s | 31.7 s | 23.2 s | 1.03 s | 49.9 s |
| 27.002 | 201,074 | 1,230 MB | 792 ms | 15.5 s | 1.23 s | 30.7 s | 23.0 s | 1.13 s | 47.6 s |
| 27.003 | 201,074 | 1,230 MB | 821 ms | 15.2 s | 1.10 s | 28.6 s | 22.1 s | 1.22 s | 46.9 s |
| 27.004 | 201,074 | 1,230 MB | 884 ms | 15.5 s | 1.13 s | 29.6 s | 22.8 s | 1.07 s | 47.4 s |

### The machines

| Build | Measured | Processor | Cores | Node | Pace |
|---|---|---|---|---|---|
| 26.215 | 2026-11-30 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 46.5 ms |
| 26.216 | 2026-11-30 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 47.2 ms |
| 26.217 | 2026-11-30 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 45 ms |
| 26.218 | 2026-12-06 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 37.4 ms |
| 26.219 | 2026-12-06 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 37.9 ms |
| 26.220 | 2026-12-06 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 38.1 ms |
| 26.221 | 2026-12-06 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 37 ms |
| 26.222 | 2026-12-06 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 38.1 ms |
| 26.223 | 2026-12-07 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 38.2 ms |
| 26.224 | 2026-12-07 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 39.1 ms |
| 26.225 | 2026-12-07 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 53.9 ms |
| 26.226 | 2026-12-07 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 38.7 ms |
| 26.227 | 2026-12-07 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 38.3 ms |
| 26.228 | 2026-12-07 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 37.6 ms |
| 26.229 | 2026-12-13 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 48.7 ms |
| 26.230 | 2026-12-13 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 50.3 ms |
| 26.231 | 2026-12-13 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 65.2 ms |
| 26.232 | 2026-12-13 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 68.8 ms |
| 26.233 | 2026-12-20 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 42.1 ms |
| 26.234 | 2026-12-20 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 41.8 ms |
| 26.235 | 2026-12-20 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 39.2 ms |
| 26.236 | 2026-12-20 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 39.6 ms |
| 26.237 | 2026-12-20 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 36.8 ms |
| 26.238 | 2026-12-20 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 40.4 ms |
| 26.239 | 2026-12-20 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.23.5 | 39.2 ms |
| 26.240 | 2026-12-21 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 50.1 ms |
| 26.241 | 2026-12-21 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 72.9 ms |
| 26.242 | 2026-12-21 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 52.6 ms |
| 26.243 | 2026-12-21 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 50.6 ms |
| 26.244 | 2026-12-21 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 51.3 ms |
| 26.245 | 2026-12-21 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.23.5 | 49.7 ms |
| 26.246 | 2026-12-22 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 66.2 ms |
| 26.247 | 2026-12-22 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 48.9 ms |
| 26.248 | 2026-12-22 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 67.7 ms |
| 26.249 | 2026-12-22 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 67.3 ms |
| 26.250 | 2026-12-22 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 50 ms |
| 26.251 | 2026-12-22 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 66.1 ms |
| 26.252 | 2026-12-22 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 54.2 ms |
| 26.254 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 69 ms |
| 26.255 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 50.2 ms |
| 26.256 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 37.7 ms |
| 26.257 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 54.7 ms |
| 26.258 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 49.6 ms |
| 26.259 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 48.7 ms |
| 26.260 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 38.5 ms |
| 26.261 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 36.6 ms |
| 26.262 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 61.1 ms |
| 26.263 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 61.7 ms |
| 26.265 | 2026-12-23 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 63.8 ms |
| 26.266 | 2026-12-24 | Intel(R) Xeon(R) Processor @ 2.60GHz | 2 | v22.24.0 | 48.4 ms |
| 26.267 | 2026-12-24 | Intel(R) Xeon(R) Processor @ 2.60GHz | 2 | v22.24.0 | 47.4 ms |
| 26.268 | 2026-12-24 | Intel(R) Xeon(R) Processor @ 2.60GHz | 2 | v22.24.0 | 52.1 ms |
| 26.269 | 2026-12-24 | Intel(R) Xeon(R) Processor @ 2.60GHz | 2 | v22.24.0 | 55.6 ms |
| 26.271 | 2026-12-25 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 49.4 ms |
| 26.272 | 2026-12-26 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 47.5 ms |
| 26.273 | 2026-12-26 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 48.7 ms |
| 26.274 | 2026-12-26 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 48.8 ms |
| 26.275 | 2026-12-27 | Intel(R) Xeon(R) Processor @ 2.80GHz | 2 | v22.24.0 | 47.3 ms |
| 26.276 | 2026-12-27 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 44.7 ms |
| 26.278 | 2026-12-27 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 36.1 ms |
| 26.279 | 2026-12-29 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 45.5 ms |
| 26.280 | 2026-12-29 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 44.6 ms |
| 26.281 | 2026-12-30 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 52.1 ms |
| 26.282 | 2026-12-30 | Intel(R) Xeon(R) Processor @ 2.30GHz | 2 | v22.24.0 | 37 ms |
| 27.001 | 2026-12-31 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 65.3 ms |
| 27.002 | 2027-01-01 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 45.4 ms |
| 27.003 | 2027-01-01 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 44.6 ms |
| 27.004 | 2027-01-01 | Intel(R) Xeon(R) Processor @ 2.10GHz | 2 | v22.24.0 | 45.2 ms |

Pace is the time the machine takes for a fixed piece of arithmetic (sorting 400,000 numbers and four million square roots): it tells machines apart, and a machine that is busy.

## Round trips

A design taken through a file format and back, and what comes back set beside what went in, object by object. Measured with build 27.004 on 2027-01-01.

### How the numbers are made

- **The designs** are Konium Designer's own, made by the program's own tools, so that anybody can make them again:
  - Demo: the demo project: three sheets and a two-layer board.
  - Showcase: the showcase project: four sheets and a routed six-layer board.
  - Measuring board: the measuring board of about 1,000 objects.
- **Its own files, read and written anew.** Each document (.SchDoc, .PcbDoc) is read, every part of it is written anew from what was read, and the result is read again. What was read the first time is set beside what was read the second: on a board its components, pads, tracks, arcs, vias, fills, texts, regions, 3D bodies, pours, nets, rules and shape; on a sheet every record with its place, its geometry, its text and its electrical settings. Lengths are compared to a micrometre. The file written is also written a second time and the two are compared byte by byte.
- **KiCad's files, read and written back.** The design as a KiCad project is read by the program and written back as a KiCad project, and the two projects are set side by side (tests/tools/kicadRoundTrip.ts): on the board its footprints, pads, footprint graphics and fields, tracks, arcs, vias, zones and graphics; in the schematics their symbols, wires, junctions, labels, texts and sheets; the symbols kept in the schematics; every value of the project's settings; and KiCad's own identifiers of its objects. The KiCad projects are ones this program wrote from the designs above.
- **To KiCad's files and back into the project.** The design is written as a KiCad project with itself beside it (Way back in the Export Wizard). KiCad's files are then written anew as another program might, their lists laid out otherwise and a symbol's pins and drawing in another order, with nothing changed; imported, the project is set beside what it was, object by object and file by file.
- **A row** counts the objects that went in, and of those the ones that came back the same, came back changed, or did not come back; and the ones that came back without having gone in.

### What is not measured

- Files written by KiCad itself or by the desktop software. Those are other people's designs, and none is this project's to publish. A file from another program holds kinds of things this program's own writing does not, so these numbers say nothing of such files.
- Whether KiCad opens what is written. There is no KiCad on the measuring machine: what is compared is file with file.
- A design of the program's own taken into KiCad's files and back without the project going along. That trip cannot come back whole and is known not to: a 3D body drawn in the program comes back as a linked model file, the board's outline comes back as lines on a mechanical layer beside the board's shape, sheets take KiCad's paper and their objects move with it, and the net labels of a design of flat sheets come back as power ports. The nets and what they join are held by the program's own tests.
- The other formats the program reads and writes.

### The numbers

#### Its own files, read and written anew

| Design | Objects | The same | Changed | Lost | Added | |
|---|---|---|---|---|---|---|
| Demo | 353 | 353 | 0 | 0 | 0 | files that come out byte for byte the same when written a second time: 4 of 4 |
| Showcase | 5,891 | 5,891 | 0 | 0 | 0 | files that come out byte for byte the same when written a second time: 5 of 5 |
| Measuring board | 1,102 | 1,102 | 0 | 0 | 0 | files that come out byte for byte the same when written a second time: 1 of 1 |

#### KiCad's files, read and written back

| Design | Objects | The same | Changed | Lost | Added | |
|---|---|---|---|---|---|---|
| Demo | 298 | 298 | 0 | 0 | 0 | net names kept: 3 of 3; KiCad's own identifiers (uuids) kept: 301 of 301; the board comes back where it was on its page; 1 warnings on the way |
| Showcase | 4,034 | 4,034 | 0 | 0 | 0 | net names kept: 139 of 139; KiCad's own identifiers (uuids) kept: 4,612 of 4,612; the board comes back where it was on its page; 1 warnings on the way |
| Measuring board | 784 | 784 | 0 | 0 | 0 | net names kept: 66 of 66; KiCad's own identifiers (uuids) kept: 978 of 978; the board comes back where it was on its page; 1 warnings on the way |

#### To KiCad's files and back into the project

| Design | Objects | The same | Changed | Lost | Added | |
|---|---|---|---|---|---|---|
| Demo | 353 | 353 | 0 | 0 | 0 | files that come back byte for byte: 4 of 4 |
| Showcase | 5,891 | 5,891 | 0 | 0 | 0 | files that come back byte for byte: 5 of 5 |
| Measuring board | 1,102 | 1,102 | 0 | 0 | 0 | files that come back byte for byte: 1 of 1 |

## The simulator, against ngspice

The SPICE simulator's answers set beside those of ngspice-45.2 for the same netlists, signal by signal. Measured with build 27.004 on 2027-01-01.

### How the numbers are made

- **The circuits** are Konium Designer's own, written for this (tests/tools/measure/simCircuits.ts): 22 of them, small enough to read, and between them of every kind of part the simulator takes (resistors, capacitors, inductors and coupled inductors, independent sources, the four controlled sources, behavioural sources, diodes, bipolar transistors, MOSFETs of level 1, JFETs, switches, subcircuits). The models are plain ones with their parameters written out in the netlist, so that both simulators work from the same numbers.
- **The reference** is ngspice itself, compiled to WebAssembly (the eecircuit-engine package), given the same netlist text. It is the yardstick, so it is run a thousand times tighter than it comes (`reltol=1e-6 vntol=1e-9 abstol=1e-13 chgtol=1e-16`): what is left between the two is then this simulator's own error. Konium Designer's simulator is run as it comes.
- **What is compared** in each kind of analysis, and the limit a difference is held to:
  - Operating point: each value, as a part of that value. Limit 0.01 %.
  - DC sweep: point by point, as a part of the largest value the signal takes in the sweep. Limit 0.01 %.
  - AC: at each frequency the gain in decibels and the phase in degrees. Limits 0.01 dB and 0.1 degrees.
  - Transient: the signal read at the reference's own time points, as a part of the signal's swing. A point counts as met when the reference's value lies within what the signal does one printing step either side of that moment: two simulators choose their own time steps, and an edge a few nanoseconds apart is not a difference in the answer. Limit 1 %.
  - An oscillator starts by itself, so its phase is its own: its frequency and its swing are compared, after it has settled. Limits 0.5 % and 1 %.
- **A build whose simulator moves past a limit** ends the command with a status that says so, so that it is not delivered unnoticed.

### What is not measured

- Makers' models of real parts. None is this project's to publish, and they lean on model kinds beyond the plain ones here.
- What the simulator does not take: MOSFET models above level 1 (a model of another level is taken as level 1, and the simulator says so), transmission lines, MESFETs. A netlist that holds one is told so line by line.
- The noise, pole-zero, transfer-function and Fourier analyses: they are run from the same operating point and the same device values, but their answers are not set beside the reference's here.
- Live Simulation as it runs. It works on this same simulator, stepping time as you watch: that stepping is not set beside the reference here.
- Speed. The two are not timed against each other: the reference runs here as WebAssembly at tolerances far tighter than it comes with.

### The numbers

49 analyses of 22 circuits, 104 signals, 158,108 points compared: every one within its limit.

| | Largest difference | In | Limit |
|---|---|---|---|
| Operating point | 0.0000835 % | MOSFET: its curves and an amplifier | 0.01 % |
| DC sweep | 0.000236 % | Differential pair with a current mirror | 0.01 % |
| AC, gain | 0.0000052 dB | At 85 degrees | 0.01 dB |
| AC, phase | 0.000018 degrees | JFET source follower | 0.1 degrees |
| Transient | 0.13 % | Switched inductor | 1 % |
| Oscillators, frequency | 0.051 % | Colpitts oscillator | 0.5 % |
| Oscillators, swing | 0.19 % | Astable multivibrator | 1 % |

#### The circuits

- **Divider and the four controlled sources.** A resistor network driving a voltage-controlled voltage source (E), a voltage-controlled current source (G), a current-controlled current source (F) and a current-controlled voltage source (H).
- **RC low-pass filter.** One resistor and one capacitor: the corner at 1.59 kHz, and the answer to a pulse.
- **Series RLC, ringing.** An underdamped resonant circuit at 5.03 kHz: its peak in frequency and its ringing after a step.
- **Coupled inductors.** A transformer of two coupled inductors (K = 0.98) into a load: its ratio over frequency and a sine through it.
- **Diode: its curve and a rectifier.** A diode swept forward and into breakdown, and the same diode as a half-wave rectifier with a smoothing capacitor.
- **Bridge rectifier and a Zener regulator.** Four diodes from a floating 50 Hz source, a reservoir capacitor, and a 5.1 V Zener diode fed through a resistor.
- **Common-emitter amplifier.** One NPN transistor with a bias divider, an emitter resistor bypassed by a capacitor, and coupling capacitors.
- **Differential pair with a current mirror.** Two NPN transistors on a tail current, loaded by a PNP mirror: its bias, and its output as one input is swept past the other.
- **Push-pull output stage.** An NPN and a PNP emitter follower with two diodes of bias, driving 100 ohms: its transfer curve and a 1 kHz sine.
- **MOSFET: its curves and an amplifier.** An N-channel MOSFET (level 1) swept in gate and drain, and the same as a common-source amplifier.
- **CMOS inverter.** A P-channel and an N-channel MOSFET: the transfer curve, and a pulse into a 100 fF load.
- **JFET source follower.** An N-channel JFET with its gate to ground through a resistor and a source resistor.
- **Active filter on a subcircuit.** A second-order Sallen-Key low-pass filter at 1 kHz round an amplifier given as a subcircuit (one pole, 1 MHz).
- **Transistor, the fuller model.** An NPN transistor with high-injection roll-off, leakage currents, both Early voltages and a substrate junction: its base and collector currents over five decades, its output curves, and its gain over frequency at 10 mA.
- **MOSFET with its bulk biased.** An N-channel MOSFET with series resistances and junction capacitances, its source lifted off its bulk by a resistor (the body effect): its curves, and its gain over frequency.
- **At 85 degrees.** A diode, two transistors (the plain model and the fuller one), an N-channel and a P-channel MOSFET and a JFET at 85 degrees Celsius: the temperature laws of their currents, and of their junctions' capacitances.
- **Behavioural sources.** Sources given by expressions: a product of two voltages, a limiter, and a current that follows a square law.
- **Switched inductor.** A voltage-controlled switch chopping 12 V into an inductor, a diode and a capacitor (a step-down converter, open loop, 100 kHz).
- **Power MOSFET (VDMOS): its curves and a switched load.** An N-channel power MOSFET given as a VDMOS model, swept in drain (through its body diode into forward conduction) and in gate; a P-channel one as a high-side switch; and the N-channel one switching 2 A into a resistor through a gate resistor (the gate's plateau is its gate-drain capacitance at work).
- **Astable multivibrator.** Two NPN transistors cross-coupled through capacitors: a free-running oscillator of about 700 Hz.
- **Colpitts oscillator.** One NPN transistor and a tank of an inductor and two capacitors: a sine of about 500 kHz.
- **CMOS ring oscillator.** Three inverters in a ring, each loaded with 1 pF: an oscillator whose period is the gates' delay.

#### Analysis by analysis

| Circuit | Analysis | Signals | Points | Largest difference | |
|---|---|---|---|---|---|
| Divider and the four controlled sources | `.op` | 8 | 8 | 0.0000016 % | within |
| Divider and the four controlled sources | `.dc V1 0 12 0.5` | 4 | 100 | under 0.000001 % | within |
| RC low-pass filter | `.ac dec 20 10 1meg` | 1 | 101 | gain under 0.000001 dB, phase under 0.000001 degrees | within |
| RC low-pass filter | `.tran 5u 4m` | 1 | 892 | under 0.000001 % | within |
| Series RLC, ringing | `.ac dec 40 100 100k` | 1 | 121 | gain under 0.000001 dB, phase under 0.000001 degrees | within |
| Series RLC, ringing | `.tran 2u 3m` | 2 | 3,676 | 0.017 % | within |
| Coupled inductors | `.ac dec 20 10 100k` | 1 | 81 | gain under 0.000001 dB, phase under 0.000001 degrees | within |
| Coupled inductors | `.tran 5u 3m` | 2 | 1,482 | 0.0042 % | within |
| Diode: its curve and a rectifier | `.dc VD -1 2 0.02` | 2 | 302 | 0.00002 % | within |
| Diode: its curve and a rectifier | `.tran 50u 60m` | 1 | 1,715 | 0.017 % | within |
| Bridge rectifier and a Zener regulator | `.tran 50u 80m` | 3 | 9,585 | 0.0028 % | within |
| Common-emitter amplifier | `.op` | 4 | 4 | 0.0000038 % | within |
| Common-emitter amplifier | `.ac dec 20 10 10meg` | 1 | 121 | gain under 0.000001 dB, phase 0.0000024 degrees | within |
| Common-emitter amplifier | `.tran 5u 4m` | 1 | 808 | 0.0012 % | within |
| Differential pair with a current mirror | `.op` | 4 | 4 | 0.0000047 % | within |
| Differential pair with a current mirror | `.dc V1 -0.1 0.1 0.002` | 2 | 202 | 0.000236 % | within |
| Push-pull output stage | `.dc V1 -8 8 0.1` | 1 | 161 | 0.0000022 % | within |
| Push-pull output stage | `.tran 5u 2m` | 1 | 413 | 0.0056 % | within |
| MOSFET: its curves and an amplifier | `.dc VDS 0 5 0.1 VG 1 3 0.5` | 1 | 255 | under 0.000001 % | within |
| MOSFET: its curves and an amplifier | `.op` | 3 | 3 | 0.0000835 % | within |
| MOSFET: its curves and an amplifier | `.ac dec 20 100 100meg` | 1 | 121 | gain 0.0000032 dB, phase 0.0000018 degrees | within |
| MOSFET: its curves and an amplifier | `.tran 1u 400u` | 1 | 408 | 0.016 % | within |
| CMOS inverter | `.dc V1 0 3.3 0.02` | 2 | 332 | 0.0000702 % | within |
| CMOS inverter | `.tran 20p 20n` | 1 | 1,814 | 0.031 % | within |
| JFET source follower | `.op` | 2 | 2 | 0.0000042 % | within |
| JFET source follower | `.ac dec 20 10 10meg` | 1 | 121 | gain under 0.000001 dB, phase 0.000018 degrees | within |
| JFET source follower | `.tran 5u 3m` | 1 | 609 | 0.0035 % | within |
| Active filter on a subcircuit | `.ac dec 30 10 1meg` | 1 | 151 | gain under 0.000001 dB, phase 0.0000027 degrees | within |
| Active filter on a subcircuit | `.tran 5u 4m` | 1 | 927 | 0.0000078 % | within |
| Transistor, the fuller model | `.dc VB 0.3 0.9 0.01` | 2 | 122 | under 0.000001 % | within |
| Transistor, the fuller model | `.dc VC 0 5 0.1 VB 0.6 0.8 0.05` | 1 | 255 | 0.0000057 % | within |
| Transistor, the fuller model | `.op` | 3 | 3 | 0.0000064 % | within |
| Transistor, the fuller model | `.ac dec 20 100 1g` | 1 | 141 | gain under 0.000001 dB, phase 0.0000032 degrees | within |
| MOSFET with its bulk biased | `.dc VG 0 5 0.05` | 2 | 202 | 0.0000324 % | within |
| MOSFET with its bulk biased | `.op` | 3 | 3 | 0.0000016 % | within |
| MOSFET with its bulk biased | `.ac dec 20 1k 10g` | 2 | 282 | gain under 0.000001 dB, phase under 0.000001 degrees | within |
| At 85 degrees | `.op` | 8 | 8 | 0.000038 % | within |
| At 85 degrees | `.dc V1 0 5 0.1` | 6 | 306 | 0.0000611 % | within |
| At 85 degrees | `.ac dec 10 1k 1g` | 6 | 366 | gain 0.0000052 dB, phase 0.000007 degrees | within |
| Behavioural sources | `.dc V1 -2 2 0.05` | 3 | 243 | under 0.000001 % | within |
| Behavioural sources | `.tran 2u 2m` | 3 | 3,024 | 0.01 % | within |
| Switched inductor | `.tran 50n 1.5m` | 1 | 75,013 | 0.13 % | within |
| Power MOSFET (VDMOS): its curves and a switched load | `.dc VDS -1 10 0.1 VG 3 6 1` | 1 | 444 | 0.0000919 % | within |
| Power MOSFET (VDMOS): its curves and a switched load | `.dc VG 0 6 0.05` | 1 | 121 | 0.0000032 % | within |
| Power MOSFET (VDMOS): its curves and a switched load | `.dc VGP 24 16 -0.1` | 1 | 81 | 0.0000455 % | within |
| Power MOSFET (VDMOS): its curves and a switched load | `.tran 5n 6u` | 2 | 4,304 | 0.0013 % | within |
| Astable multivibrator | `.tran 2u 12m` | 1 | 7,166 | frequency 0.000153 %, swing 0.19 % | within |
| Colpitts oscillator | `.tran 20n 600u` | 1 | 39,200 | frequency 0.051 %, swing 0.083 % | within |
| CMOS ring oscillator | `.tran 20p 60n` | 1 | 2,305 | frequency 0.043 %, swing 0.019 % | within |
