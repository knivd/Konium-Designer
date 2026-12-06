"""
The README's clip (docs/readme/clip.webp): about ten seconds of the program at work, made from the
app itself: the built-in demo project, a routing situation of Konium's own (tests/tools/push) and
one of Live Simulation's examples, never anything else. Run from the repository's root against the
built app served at http://localhost:4173/app/ (vite preview):

    python3 tests/tools/readmeClip.py [docs/readme/clip.webp]

Five scenes: the demo project's schematic, its board, a route pushed through a bundle of tracks,
the board turned round in 3D, and Live Simulation running its timer. Each frame is a picture of
the window at 1040 x 660; the clip is an animated WebP that plays round and round.
"""
import io
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(__file__))
import helpPictures as hp  # noqa: E402
from PIL import Image  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join("docs", "readme", "clip.webp")
hp.W, hp.H = 1040, 660
ED = "window.konium.state.active.value.editor"
TO_SCREEN = """([x, y]) => { const ed = window.konium.state.active.value.editor; const r = ed.viewport.host.getBoundingClientRect(); const s = ed.viewport.cam.toScreen({ x, y }); return [r.left + s.x, r.top + s.y]; }"""

frames, times = [], []


def frame(pg, ms):
    """The window as it is now, shown for `ms` milliseconds."""
    frames.append(Image.open(io.BytesIO(pg.screenshot())).convert("RGB"))
    times.append(ms)


with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    ctx, pg = hp.fresh(b)

    # 1. The demo project: its schematic, then its board
    hp.demo(pg, "Demo.SchDoc")
    pg.wait_for_timeout(800)
    hp.rest_mouse(pg)
    frame(pg, 1100)
    hp.tab(pg, "Demo.PcbDoc", 1800)
    frame(pg, 1000)

    # 2. A route pushed through six tracks at the least pitch (Push Obstacles), the way a hand would lay it
    with tempfile.TemporaryDirectory() as tmp:
        board = os.path.join(tmp, "bundle.PcbDoc")
        subprocess.run(["npx", "vite-node", "tests/tools/push/main.ts", "--", "--board", "bundle", board], check=True, capture_output=True, timeout=240)
        data = list(open(board, "rb").read())
    pg.evaluate("(b) => window.konium.openBatch([{ name: 'Push Obstacles.PcbDoc', bytes: new Uint8Array(b) }])", data)
    pg.wait_for_timeout(1500)
    pg.evaluate("window.konium.prefs.set({ pcbRoutingMode: 'push', pcbAllowViaPushing: true })")
    pg.evaluate(f"{ED}.viewport.fitBox({{ minX: 20500000, minY: 24500000, maxX: 43500000, maxY: 33500000 }})")
    pg.wait_for_timeout(500)
    mil = lambda x, y: pg.evaluate(TO_SCREEN, [x * 10000, y * 10000])  # noqa: E731
    way = [(1800, 2700), (2300, 2960), (3000, 3000), (3700, 3040), (4200, 2700)]
    x, y = mil(*way[0])
    pg.mouse.move(x, y)
    pg.evaluate("window.konium.run('route.interactive')")
    pg.mouse.click(x, y)
    pg.keyboard.press("1")
    frame(pg, 400)
    for (ax, ay), (bx, by) in zip(way, way[1:]):
        for k in range(1, 7):
            x, y = mil(ax + (bx - ax) * k / 6, ay + (by - ay) * k / 6)
            pg.mouse.move(x, y)
            pg.wait_for_timeout(40)
            frame(pg, 90)
        pg.mouse.click(x, y)
    pg.keyboard.press("Escape")
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(300)
    hp.rest_mouse(pg)
    frame(pg, 900)

    # 3. The demo board in 3D, turned round
    hp.tab(pg, "Demo.PcbDoc", 800)
    pg.evaluate("window.konium.run('view.mode3d')")
    pg.wait_for_timeout(3000)
    for k in range(22):
        pg.evaluate(f"(() => {{ const v = {ED}.view3d; v.yaw = ({-60 + k * 6}) * Math.PI / 180; v.pitch = 55 * Math.PI / 180; v.fit(); }})()")
        pg.wait_for_timeout(120)
        frame(pg, 100 if k < 21 else 700)
    pg.evaluate("window.konium.run('view.mode2d')")
    pg.wait_for_timeout(600)

    # 4. Live Simulation: the timer example flashing its LED, the scope drawing
    pg.evaluate("window.konium.liveExample('timer')")
    pg.wait_for_timeout(3500)
    pin = pg.locator("button[aria-label='Pin Live Simulation']")   # (the panel beside the sheet, not over it)
    if pin.count():
        pin.first.click()
        pg.wait_for_timeout(600)
    pg.evaluate(f"{ED}.fitObjects()")
    pg.wait_for_timeout(2500)
    hp.rest_mouse(pg)
    for k in range(24):
        frame(pg, 110 if k < 23 else 900)
        pg.wait_for_timeout(60)
    ctx.close()
    b.close()

os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
frames[0].save(OUT, "WEBP", save_all=True, append_images=frames[1:], duration=times, loop=0, quality=55, method=4, minimize_size=True)
print(f"{OUT}: {len(frames)} frames, {sum(times) / 1000:.1f} s, {os.path.getsize(OUT) // 1024} KB")
