"""vrmlKicad.py BOARD.kicad_pcb MODEL.wrl OUTDIR: KiCad's own 3D renderer with and without the model.

A copy of the board gets the VRML file as the 3D model of its first footprint that has one
(KiCad reads a model's unit as a tenth of an inch), and that footprint's "do not populate" mark
is taken off so its model is drawn. `kicad-cli pcb render` draws the copy with the model and
without. The pictures differ only if KiCad's VRML reader took the file. Prints how many pixels
differ and the box they are in; exit 0 when the model shows. Needs kicad-cli 9 or later
(`pcb render`) and Pillow. The board: tests/fixtures/kicadWords/words.kicad_pcb."""
import subprocess, sys, os, re
from PIL import Image, ImageChops
board, model, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
src = open(board, encoding='utf-8').read().replace('(attr smd dnp)', '(attr smd)')
m = re.search(r'\(model "([^"]*)"', src)
if not m: print('the board has no footprint with a model'); sys.exit(1)
texts = {'bare': src.replace(m.group(0), '(model "/nonexistent/none.wrl"'), 'model': src.replace(m.group(0), f'(model "{os.path.abspath(model)}"')}
for name, text in texts.items():
    p = os.path.join(out, name + '.kicad_pcb'); open(p, 'w', encoding='utf-8').write(text)
    r = subprocess.run(['kicad-cli', 'pcb', 'render', '-o', os.path.join(out, name + '.png'), '--width', '1000', '--height', '700', '--rotate', '-45,0,30', '--background', 'opaque', p], capture_output=True, text=True, timeout=300)
    if r.returncode: print(name, 'render failed', r.stdout[-300:], r.stderr[-300:]); sys.exit(1)
a, b = (Image.open(os.path.join(out, n + '.png')).convert('RGB') for n in ('bare', 'model'))
diff = ImageChops.difference(a, b).convert('L').point(lambda v: 255 if v > 24 else 0)
n = sum(1 for v in diff.tobytes() if v)
print(f'pixels that differ: {n} of {a.size[0] * a.size[1]} ({100 * n / (a.size[0] * a.size[1]):.1f} %), in the box {diff.getbbox()}')
sys.exit(0 if n > 2000 else 2)
