"""cases.py OUTDIR: the scenes tests/u3d237.test.ts writes, as JSON and as IDTF, each IDTF encoded by the reference
encoder (ref.sh, which needs U3D_VENV); prints each file's size and SHA-256, which the test holds this program's writer to.
A scene: nodes (name, parent, matrix, mesh, shaders), meshes (name, positions, faces, shading, shadings; with pictures also
texcoords, faceTex, textured), shaders (name, material, texture), materials, textures (name, width, height, rgb: rows from the top).
A texture is given to the encoder as a TGA; the JPEG the encoder makes of it is taken out of its file and kept in the JSON
(base64) in place of the pixels, so that the test hands this program's writer the same picture."""
import base64, json, os, struct, subprocess, sys
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
from idtf import idtf, images, write_tga
class Lcg:
    """The same numbers as tests/u3d237.test.ts draws: x = (x * 1103515245 + 12345) mod 2^31."""
    def __init__(s, seed): s.x = seed
    def next(s): s.x = (s.x * 1103515245 + 12345) & 0x7fffffff; return s.x
def mesh(name, seed, nv, nf, shadings=1):
    g = Lcg(seed)
    pos = [((g.next() >> 8) % 100001 - 50000) / 1000 for _ in range(nv * 3)]
    faces, shading = [], []
    for _ in range(nf):
        f = []
        while len(f) < 3:
            i = (g.next() >> 8) % nv
            if i not in f: f.append(i)
        faces += f; shading.append((g.next() >> 8) % shadings)
    return {'name': name, 'positions': pos, 'faces': faces, 'shading': shading, 'shadings': shadings}
def mat(name, d, opacity=1.0): return {'name': name, 'ambient': [0.2, 0.2, 0.2], 'diffuse': d, 'specular': [0.1, 0.1, 0.1], 'emissive': [0.0, 0.0, 0.0], 'reflectivity': 0.1, 'opacity': opacity}
box = {'name': 'BoxRes', 'positions': [0, 0, 0, 10, 0, 0, 10, 6, 0, 0, 6, 0, 0, 0, 2, 10, 0, 2, 10, 6, 2, 0, 6, 2], 'faces': [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7], 'shading': [0] * 12, 'shadings': 1}
cases = {}
cases['one'] = {'nodes': [{'name': 'Box', 'parent': '', 'mesh': 'BoxRes'}], 'meshes': [box], 'shaders': [], 'materials': []}
two = [dict(box, name='J1 mesh', shading=[0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 1], shadings=2), mesh('U1 mesh', 7, 9, 20, 3)]
cases['parts'] = {
    'nodes': [{'name': 'Demo', 'parent': ''}, {'name': 'J1', 'parent': 'Demo', 'matrix': [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1], 'mesh': 'J1 mesh', 'shaders': ['Black', 'Gold']}, {'name': 'U1', 'parent': 'Demo', 'mesh': 'U1 mesh', 'shaders': ['Black', 'Tin', 'Gold']}],
    'meshes': two, 'shaders': [{'name': 'Black', 'material': 'Black'}, {'name': 'Gold', 'material': 'Gold'}, {'name': 'Tin', 'material': 'Tin'}],
    'materials': [mat('Black', [0.1, 0.1, 0.11]), mat('Gold', [0.83, 0.66, 0.3]), mat('Tin', [0.8, 0.8, 0.82], 0.5)]}
cases['many'] = {'nodes': [{'name': 'M', 'parent': '', 'mesh': 'MRes', 'shaders': [f'S{k}' for k in range(40)]}], 'meshes': [mesh('MRes', 11, 5000, 12000, 40)],
                 'shaders': [{'name': f'S{k}', 'material': 'Grey'} for k in range(40)], 'materials': [mat('Grey', [0.5, 0.5, 0.5])]}
cases['large'] = {'nodes': [{'name': 'L', 'parent': '', 'mesh': 'LRes', 'shaders': ['A', 'B', 'C']}], 'meshes': [mesh('LRes', 13, 20000, 30000, 3)],
                  'shaders': [{'name': n, 'material': 'Grey'} for n in 'ABC'], 'materials': [mat('Grey', [0.5, 0.5, 0.5])]}
# A board in small: a box whose top and bottom carry a picture each and whose sides are plain (two shadings), and a part beside it
def picture(name, w, h, seed):
    g = Lcg(seed); return {'name': name, 'width': w, 'height': h, 'rgb': [(g.next() >> 8) % 256 for _ in range(w * h * 3)]}
faces = dict(box, name='PCB mesh', shading=[1, 1, 0, 0, 2, 3, 2, 3, 2, 3, 2, 3], shadings=4, textured=[True, True, False, False],
             texcoords=[0, 0, 1, 0, 1, 1, 0, 1, 0.25, 0.5, 0.75, 0.125], faceTex=[0, 2, 1, 0, 3, 2, 0, 1, 2, 0, 2, 3] + [0] * 24)
cases['faces'] = {
    'nodes': [{'name': 'Board', 'parent': ''}, {'name': 'PCB', 'parent': 'Board', 'mesh': 'PCB mesh', 'shaders': ['Top', 'Bottom', 'Edge', 'Copper']}, {'name': 'U1', 'parent': 'Board', 'mesh': 'U1 mesh', 'shaders': ['Edge', 'Copper', 'Edge']}],
    'meshes': [faces, mesh('U1 mesh', 7, 9, 20, 3)],
    'shaders': [{'name': 'Top', 'material': 'White', 'texture': 'Top face'}, {'name': 'Bottom', 'material': 'White', 'texture': 'Bottom face'}, {'name': 'Edge', 'material': 'Edge'}, {'name': 'Copper', 'material': 'Copper'}],
    'materials': [mat('White', [1.0, 1.0, 1.0]), mat('Edge', [0.78, 0.72, 0.52]), mat('Copper', [0.83, 0.66, 0.3])],
    'textures': [picture('Top face', 8, 4, 3), picture('Bottom face', 4, 4, 5)]}
def tga_of(case):
    return lambda t: write_tga(os.path.join(out, f'{case}-{t["name"].replace(" ", "-")}.tga'), t['width'], t['height'], t['rgb'])
import hashlib
for name, sc in cases.items():
    open(os.path.join(out, name + '.idtf'), 'w').write(idtf(sc, tga_of(name)))
    r = subprocess.run([os.path.join(here, 'ref.sh'), os.path.join(out, name + '.idtf'), os.path.join(out, name + '.u3d')], capture_output=True, text=True)
    u = os.path.join(out, name + '.u3d')
    if sc.get('textures') and os.path.exists(u):
        made = images(open(u, 'rb').read())
        sc = dict(sc, textures=[{'name': t['name'], 'width': t['width'], 'height': t['height'], 'jpeg': base64.b64encode(made.get(t['name'], b'')).decode()} for t in sc['textures']])
    json.dump(sc, open(os.path.join(out, name + '.json'), 'w'))
    print(name, r.stdout.strip(), r.stderr.strip()[-100:], hashlib.sha256(open(u, 'rb').read()).hexdigest() if os.path.exists(u) else '')
