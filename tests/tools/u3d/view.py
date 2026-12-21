"""view.py DIR MODELDIR OUT.png [first|<a view's name>|under]: a 3D PDF's model drawn by three.js, another program's drawing of it.

MODELDIR is what pdf3d.py wrote for the PDF (model.json and the pictures). DIR is a folder outside this
repository with the npm package three installed in it (node_modules/three): this folder's view.html and
the model are copied there and the folder served on a local port for the page's modules. `first` is the
PDF's own first view, from where its matrix puts the camera; a name the PDF gives a view (Top, Bottom,
Front, Back, Left, Right) is that view of the PDF's; `under` is this page's own look straight up at the underside.
(This is not Adobe's reader: it shows what was written, read by the rules this program takes the format to have.)"""
import sys, os, shutil, subprocess, time, json
from playwright.sync_api import sync_playwright
d, model, out = sys.argv[1:4]; view = sys.argv[4] if len(sys.argv) > 4 else 'first'
dest = os.path.join(d, 'u3d'); shutil.rmtree(dest, ignore_errors=True); os.makedirs(dest)
for f in os.listdir(model):
    if f == 'model.json' or f.endswith('.jpg'): shutil.copy(os.path.join(model, f), os.path.join(dest, f))
shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'view.html'), os.path.join(d, 'view.html'))
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '4189', '--bind', '127.0.0.1'], cwd=d, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page(viewport={'width': 1000, 'height': 700})
        errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(f'http://127.0.0.1:4189/view.html?v={view}')
        pg.wait_for_function('window.__done !== undefined', timeout=60000)
        print(json.dumps(pg.evaluate('window.__done')), errs[:3])
        pg.wait_for_timeout(500)
        pg.locator('canvas').screenshot(path=out)
        b.close()
finally:
    srv.terminate()
