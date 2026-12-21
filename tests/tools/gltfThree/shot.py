"""shot.py DIR file.glb OUT.png [top|bottom]: a glTF file drawn by three.js, another program's reading of it.

DIR is a folder outside this repository with the npm package three installed in it (node_modules/three);
this folder's page.html is copied there and the folder served on a local port for the page's modules.
Prints the size three.js finds (metres, Y up) and the names of the parts, and saves the picture, seen
from above or from below."""
import sys, os, shutil, subprocess, time, json
from playwright.sync_api import sync_playwright
d, f, out = sys.argv[1:4]; view = sys.argv[4] if len(sys.argv) > 4 else 'top'
shutil.copy(f, os.path.join(d, 'model.glb'))
shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'page.html'), os.path.join(d, 'page.html'))
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '4188', '--bind', '127.0.0.1'], cwd=d, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page(viewport={'width': 1000, 'height': 700})
        errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.goto(f'http://127.0.0.1:4188/page.html?f=model.glb&v={view}')
        pg.wait_for_function('window.__done !== undefined', timeout=60000)
        print(json.dumps(pg.evaluate('window.__done')), errs[:3])
        pg.wait_for_timeout(500)
        pg.screenshot(path=out)
        b.close()
finally:
    srv.terminate()
