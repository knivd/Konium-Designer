"""pdf3d.py file.pdf [OUTDIR]: what a 3D PDF written by this program holds.

Finds the page's 3D annotation, its view and its 3D stream; inflates the stream (a U3D file) and reads it back
(u3dread.py: its nodes, shaders, materials and pictures from their blocks, its meshes with the standard's bit
decoder). Prints one line of JSON (with the poster's size, if the page has a picture). Exit 0 when the
annotation, its view and its stream are there and the U3D file reads back whole: every index of a face within
its list, every picture a shader names declared and there as a JPEG of the bytes declared.

With OUTDIR, written there: model.u3d; model.json (the scene and its views, for view.py to draw); each picture
as a JPEG by its name; poster.ppm (the page's picture)."""
import json, os, re, struct, sys, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from u3dread import read_scene
pdf = open(sys.argv[1], 'rb').read()
dest = sys.argv[2] if len(sys.argv) > 2 else ''
if dest: os.makedirs(dest, exist_ok=True)
out = {'pdf': len(pdf), 'version': pdf[:8].decode('latin1').strip()}
def obj(n):
    m = re.search(rb'\n%d 0 obj\n' % n, pdf)
    return pdf[m.end(): pdf.index(b'\nendobj', m.end())] if m else b''
def stream(n):
    body = obj(n); m = re.match(rb'<< (.*?) /Length (\d+) /Filter /FlateDecode >>\nstream\n', body, re.S)
    return (m.group(1).decode('latin1'), zlib.decompress(body[m.end(): m.end() + int(m.group(2))])) if m else ('', b'')
annot = re.search(rb'<< /Type /Annot /Subtype /3D /Rect \[([^\]]*)\] .*?/3DD (\d+) 0 R /3DV (\d+) 0 R /3DA << ([^>]*) >> .*?/AP << /N (\d+) 0 R >> >>', pdf, re.S)
if not annot: print(json.dumps({**out, 'error': 'no 3D annotation'})); sys.exit(1)
out['rect'] = [float(v) for v in annot.group(1).split()]
out['activation'] = annot.group(4).decode('latin1')
out['on_page'] = bool(re.search(rb'/Type /Page [^>]*/Annots \[\d+ 0 R\]', pdf))
def view_of(n):
    view = obj(n).decode('latin1')
    c2w = re.search(r'/C2W \[([^\]]*)\] /CO ([\d.]+)', view); name = re.search(r'/XN \(([^)]*)\)', view)
    return {'name': name.group(1) if name else '', 'c2w': [float(v) for v in c2w.group(1).split()], 'distance': float(c2w.group(2)), 'fov': float(re.search(r'/FOV ([\d.]+)', view).group(1))} if c2w else None
out['view'] = view_of(int(annot.group(3)))
head, u3d = stream(int(annot.group(2)))
out['stream'] = head
# (the views the reader lists, in their order: the stream's /VA; the first is the one the model opens in)
listed = re.search(r'/VA \[([^\]]*)\]', head)
out['views'] = [v for v in (view_of(int(n)) for n in re.findall(r'(\d+) 0 R', listed.group(1) if listed else '')) if v]
form, drawn = stream(int(annot.group(5)))
image = re.search(r'/Im (\d+) 0 R', form)
ihead, pixels = stream(int(image.group(1))) if image else ('', b'')
size = re.search(r'/Width (\d+) /Height (\d+)', ihead)
out['poster'] = {'form': re.search(r'/BBox \[([^\]]*)\]', form).group(1) if form else '', 'image': [int(size.group(1)), int(size.group(2))] if size else None, 'bytes': len(pixels)}
out['u3d'] = len(u3d)
ok = u3d[:4] == b'U3D\x00' and struct.unpack_from('<Q', u3d, 24)[0] == len(u3d)
scene = read_scene(u3d); jpegs = scene.pop('jpegs')
nodes, meshes = scene['nodes'], scene['meshes']
lo, hi = [1e30] * 3, [-1e30] * 3
pictured, spans = 0, []
for m in meshes:
    p, t = m['positions'], m.get('texcoords', [])
    for k in range(len(p)): lo[k % 3] = min(lo[k % 3], p[k]); hi[k % 3] = max(hi[k % 3], p[k])
    ok = ok and all(0 <= v < len(p) // 3 for v in m['faces'])
    if m.get('textured'):
        with_picture = [f for f in range(len(m['shading'])) if m['textured'][m['shading'][f]]]
        pictured += len(with_picture)
        ok = ok and all(0 <= m['faceTex'][3 * f + k] < len(t) // 2 for f in with_picture for k in range(3))
        spans += [(t[i], t[i + 1]) for i in range(0, len(t), 2)]
pictures = []
for t in scene['textures']:
    data = jpegs.get(t['name'], b'')
    pictures.append({'name': t['name'], 'width': t['width'], 'height': t['height'], 'bytes': len(data), 'declared': t['declared'],
                     'jpeg24': t['kind'] == [0x0E, 1, 1, 0x0E], 'jpeg': data[:3] == b'\xff\xd8\xff' and data[-2:] == b'\xff\xd9'})
    if dest: open(os.path.join(dest, t['name'].replace(' ', '-') + '.jpg'), 'wb').write(data)
named = [s['texture'] for s in scene['shaders'] if s.get('texture')]
ok = ok and all(p['jpeg'] and p['jpeg24'] and p['declared'] == p['bytes'] for p in pictures) and all(any(p['name'] == n for p in pictures) for n in named)
out['nodes'] = [n['name'] for n in nodes]
out['models'] = [n['name'] for n in nodes if 'mesh' in n]
out['meshes'] = len(meshes)
out['faces'] = sum(len(m['shading']) for m in meshes)
out['positions'] = sum(len(m['positions']) // 3 for m in meshes)
out['box'] = [[round(v, 3) + 0 for v in lo], [round(v, 3) + 0 for v in hi]]
out['pictures'] = pictures
out['pictured_faces'] = pictured
out['texcoords'] = [len(spans), [round(min(u for u, _ in spans), 4), round(min(v for _, v in spans), 4)], [round(max(u for u, _ in spans), 4), round(max(v for _, v in spans), 4)]] if spans else [0]
out['whole'] = bool(ok and out['on_page'] and out['view'] and len(meshes) == len(out['models']))
if dest:
    open(os.path.join(dest, 'model.u3d'), 'wb').write(u3d)
    json.dump({**scene, 'view': out['view'], 'views': out['views'], 'rect': out['rect']}, open(os.path.join(dest, 'model.json'), 'w'))
    # (the poster as a picture to look at: a PPM, which needs no library to write)
    if size: open(os.path.join(dest, 'poster.ppm'), 'wb').write(b'P6\n%d %d\n255\n' % (int(size.group(1)), int(size.group(2))) + pixels)
print(json.dumps(out))
sys.exit(0 if out['whole'] else 1)
