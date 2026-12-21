"""reencode.py file.u3d [OUTDIR]: a U3D file this program wrote, encoded again by the reference encoder.

The file is read back (its nodes, shaders, materials and textures from their blocks; its meshes with the standard's
bit decoder, u3dread.py), written out as IDTF text (idtf.py), and given to the reference encoder (ref.sh; U3D_VENV).
Prints what was read and whether the two files are the same, byte for byte. Exit 0 when they are.

A file with pictures cannot come out the same to the byte: the reference encoder takes a picture as a TGA and makes its own
JPEG of it. So each picture is decoded (Pillow) and handed over as a TGA, and the two files are then compared block by
block with the pictures' own bytes, their byte counts and the file's size left out. Exit 0 when all the rest is the same."""
import io, os, struct, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
from u3dread import read_scene
from idtf import idtf, write_tga
src = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else tempfile.mkdtemp(prefix='u3d-')
os.makedirs(out, exist_ok=True)
b = open(src, 'rb').read()
scene = read_scene(b); jpegs = scene.pop('jpegs')
nodes, shaders, materials, textures, meshes = scene['nodes'], scene['shaders'], scene['materials'], scene['textures'], scene['meshes']
faces_all = sum(len(m['shading']) for m in meshes)
def tga(t):
    # (the picture decoded and written as a TGA the encoder takes)
    from PIL import Image
    im = Image.open(io.BytesIO(jpegs[t['name']])).convert('RGB')
    return write_tga(os.path.join(out, t['name'].replace(' ', '-') + '.tga'), im.size[0], im.size[1], list(im.tobytes()))
g = lambda v: f'{v:.9g}'      # nine digits: a single-precision number read back to the same bits
idtf_path = os.path.join(out, 'again.idtf'); open(idtf_path, 'w').write(idtf(scene, tga, g))
print(f'read: {len(nodes)} nodes ({sum(1 for n in nodes if "mesh" in n)} models), {len(meshes)} meshes with {sum(len(m["positions"]) // 3 for m in meshes)} positions and {faces_all} faces, {len(shaders)} shaders, {len(materials)} materials, {len(textures)} pictures')
ref = os.path.join(out, 'again.u3d')
r = subprocess.run([os.path.join(here, 'ref.sh'), idtf_path, ref], capture_output=True, text=True)
if not os.path.exists(ref): print('the reference encoder made no file:', (r.stdout + r.stderr)[-300:]); sys.exit(2)
a = open(ref, 'rb').read()
if a == b: print(f'the reference encoder writes the same file: {len(a)} bytes, byte for byte'); sys.exit(0)
def parts(d):
    """A file's blocks, a chain's own blocks after it, with what a re-encoded picture changes left out."""
    found = []
    def go(d, at, end):
        while at < end:
            t, ds, ms = struct.unpack_from('<III', d, at); body = d[at + 12: at + 12 + ds]
            if t == 0x00443355: found.append((t, body[:12] + body[20:]))                           # (not the file's size)
            elif t == 0xFFFFFF14:
                n = struct.unpack_from('<H', body, 0)[0]; attr = struct.unpack_from('<I', body, 2 + n + 4)[0]
                p = 2 + n + 8 + (16 if attr & 1 else 0) + (24 if attr & 2 else 0); p = (p + 3) // 4 * 4 + 4
                found.append((t, body[:p])); go(body, p, len(body))
            elif t == 0xFFFFFF55: found.append((t, body[:-4]))                                     # (not the picture's byte count)
            elif t == 0xFFFFFF5C: n = struct.unpack_from('<H', body, 0)[0]; found.append((t, body[:2 + n + 4]))   # (not the picture)
            else: found.append((t, body))
            at += 12 + (ds + 3) // 4 * 4 + (ms + 3) // 4 * 4
    go(d, 0, len(d)); return found
pa, pb = parts(a), parts(b)
if textures and pa == pb:
    print(f'the reference encoder writes the same file but for the pictures\' own bytes: {len(pb)} blocks, byte for byte ({len(textures)} pictures, re-encoded: {sum(len(v) for v in jpegs.values())} bytes here)'); sys.exit(0)
i = next((k for k in range(min(len(pa), len(pb))) if pa[k] != pb[k]), min(len(pa), len(pb)))
print(f'different: this program\'s {len(b)} bytes in {len(pb)} blocks, the reference\'s {len(a)} in {len(pa)}, first at block {i} (type {pb[i][0]:#x})' if i < len(pb) else f'different: {len(pb)} blocks here, {len(pa)} there'); sys.exit(1)
