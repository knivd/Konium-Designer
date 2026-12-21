"""idfKicad.py BOARD.emn [OUTDIR]: an IDF pair read by KiCad's own IDF reader, and where it puts each part.

`idf2vrml` (installed with KiCad) reads the board file and the library file beside it and writes
VRML. Its file is read back here: each placed part's box on the board (millimetres, as the
reader placed it) is set beside the box worked out from the two IDF files by the rule of the
specification's section 3.12 (the origin moved to its place; on the bottom, flipped around its
local Y axis; then turned, positive angles anticlockwise in the part's own axes). A line a part;
exit 0 when the reader took the files, the counts agree and no box differs by more than 0.01 mm.
"""
import math, os, re, shutil, subprocess, sys, tempfile

emn = os.path.abspath(sys.argv[1])
out = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else tempfile.mkdtemp(prefix='idf-')
os.makedirs(out, exist_ok=True)
stem = os.path.splitext(os.path.basename(emn))[0]
for ext in ('.emn', '.emp'):
    shutil.copy(os.path.splitext(emn)[0] + ext, os.path.join(out, 'board' + ext))
r = subprocess.run(['idf2vrml', '-f', 'board.emn'], cwd=out, capture_output=True, text=True, timeout=300)
wrl = os.path.join(out, 'board.wrl')
if r.returncode or not os.path.exists(wrl):
    print('idf2vrml did not take the files:', (r.stdout + r.stderr)[-600:]); sys.exit(1)


def fields(line):
    return [a or b for a, b in re.findall(r'"([^"]*)"|(\S+)', line)]


def sections(path):
    name, rows, got = None, [], []
    for line in open(path, encoding='utf-8', errors='replace').read().splitlines():
        t = line.strip()
        if not t: continue
        if t.startswith('.END_'): got.append((name, rows)); name, rows = None, []
        elif t.startswith('.'): name, rows = fields(t)[0], []
        elif name: rows.append(fields(t))
    return got


# What the two files say
board, lib = sections(os.path.join(out, 'board.emn')), sections(os.path.join(out, 'board.emp'))
head = next(rows for n, rows in board if n == '.HEADER')
per = 1.0 if head[1][1].upper() == 'MM' else 0.0254
outline = next(rows for n, rows in board if n == '.BOARD_OUTLINE')
thickness = float(outline[0][0]) * per
packages = {}
for n, rows in lib:
    if n in ('.ELECTRICAL', '.MECHANICAL'):
        k = 1.0 if rows[0][2].upper() == 'MM' else 0.0254
        packages[(rows[0][0], rows[0][1])] = (float(rows[0][3]) * k, [(float(p[1]) * k, float(p[2]) * k) for p in rows[1:]])
placed = []
rows = next((rows for n, rows in board if n == '.PLACEMENT'), [])
for a, b in zip(rows[0::2], rows[1::2]):
    h, pts = packages[(a[0], a[1])]
    x, y, turn, bottom = float(b[0]) * per, float(b[1]) * per, math.radians(float(b[3])), b[4].upper() == 'BOTTOM'
    world = []
    for px, py in pts:
        if bottom: px, turn_ = -px, -turn      # flipped around its local Y axis: its own anticlockwise is clockwise from above
        else: turn_ = turn
        world.append((x + px * math.cos(turn_) - py * math.sin(turn_), y + px * math.sin(turn_) + py * math.cos(turn_)))
    xs, ys = [p[0] for p in world], [p[1] for p in world]
    z = (-thickness / 2 - h, -thickness / 2) if bottom else (thickness / 2, thickness / 2 + h)
    placed.append((a[2], (min(xs), min(ys), max(xs), max(ys)), z))

# What KiCad's reader made of them: each placement is a Transform with its translation and rotation about a
# shape defined once (DEF) and used again (USE)
text = open(wrl, encoding='utf-8', errors='replace').read()
shapes, got = {}, []
for m in re.finditer(r'Transform \{\s*translation ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)\s*rotation ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)\s*children \[\s*(DEF (\S+) Transform|USE (\S+))', text):
    tx, ty, tz, ax, ay, az, ang = (float(m.group(i)) for i in range(1, 8))
    name = m.group(9) or m.group(10)
    if m.group(9):
        end = text.find('\nTransform {\ntranslation', m.end())
        block = text[m.end(): end if end > 0 else len(text)]
        pts = []
        for pm in re.finditer(r'point \[([^\]]*)\]', block):
            v = [float(t) for t in re.findall(r'-?\d+\.?\d*(?:e-?\d+)?', pm.group(1))]
            pts += [tuple(v[i:i + 3]) for i in range(0, len(v) - 2, 3)]
        shapes[name] = pts
    n = math.sqrt(ax * ax + ay * ay + az * az) or 1.0
    ax, ay, az = ax / n, ay / n, az / n
    c, s = math.cos(ang), math.sin(ang)
    world = []
    for px, py, pz in shapes.get(name, []):
        d = ax * px + ay * py + az * pz                      # Rodrigues' rotation about the axis
        cx, cy, cz = ay * pz - az * py, az * px - ax * pz, ax * py - ay * px
        world.append((tx + px * c + cx * s + ax * d * (1 - c), ty + py * c + cy * s + ay * d * (1 - c), tz + pz * c + cz * s + az * d * (1 - c)))
    if world:
        xs, ys, zs = [p[0] for p in world], [p[1] for p in world], [p[2] for p in world]
        got.append(((min(xs), min(ys), max(xs), max(ys)), (min(zs), max(zs))))

# The reader writes the parts in an order of its own: each part of the files is set beside the nearest of the
# reader's that no other part has taken
worst, bad, free = 0.0, len(got) != len(placed), list(range(len(got)))
for ref, box, z in placed:
    def apart(i):
        return max(max(abs(a - b) for a, b in zip(box, got[i][0])), max(abs(a - b) for a, b in zip(z, got[i][1])))
    if not free: print(f'{ref}: not in the reader\'s file'); bad = True; continue
    i = min(free, key=apart); d = apart(i); free.remove(i)
    worst = max(worst, d)
    print(f'{ref}: {"bottom" if z[1] < 0 else "top"}, box {tuple(round(v, 3) for v in box)}, the reader\'s {tuple(round(v, 3) for v in got[i][0])}, z {tuple(round(v, 3) for v in got[i][1])}, apart {d:.4f} mm')
    if d > 0.01: bad = True
print(f'{len(placed)} parts in the IDF files, {len(got)} placed by KiCad\'s reader; the furthest apart {worst:.4f} mm; {len(shapes)} outlines')
sys.exit(1 if bad else 0)
