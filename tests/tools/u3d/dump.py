"""dump.py file.u3d: the blocks of a U3D file and the plain fields of the ones known here."""
import struct, sys
b = open(sys.argv[1], 'rb').read()
class R:
    def __init__(s, d): s.d = d; s.p = 0
    def u8(s): v = s.d[s.p]; s.p += 1; return v
    def u16(s): v = struct.unpack_from('<H', s.d, s.p)[0]; s.p += 2; return v
    def u32(s): v = struct.unpack_from('<I', s.d, s.p)[0]; s.p += 4; return v
    def i32(s): v = struct.unpack_from('<i', s.d, s.p)[0]; s.p += 4; return v
    def u64(s): v = struct.unpack_from('<Q', s.d, s.p)[0]; s.p += 8; return v
    def f32(s): v = struct.unpack_from('<f', s.d, s.p)[0]; s.p += 4; return round(v, 5)
    def f64(s): v = struct.unpack_from('<d', s.d, s.p)[0]; s.p += 8; return v
    def str(s): n = s.u16(); v = s.d[s.p:s.p + n].decode('utf-8', 'replace'); s.p += n; return v
def block(d, at, depth=0):
    t, ds, ms = struct.unpack_from('<III', d, at)
    r = R(d[at + 12: at + 12 + ds]); pad = '  ' * depth
    print(f'{pad}{t:#010x} data {ds} meta {ms}', end=' ')
    if t == 0x00443355:
        print('FILE HEADER', 'version', struct.unpack_from('<hh', r.d, 0), 'profile', hex(struct.unpack_from('<I', r.d, 4)[0]), 'declSize', struct.unpack_from('<I', r.d, 8)[0], 'fileSize', struct.unpack_from('<Q', r.d, 12)[0], 'charEnc', struct.unpack_from('<I', r.d, 20)[0], 'rest', r.d[24:].hex())
    elif t == 0xFFFFFF14:
        name = r.str(); typ = r.u32(); attr = r.u32()
        if attr & 1: print('sphere', [r.f32() for _ in range(4)], end=' ')
        if attr & 2: print('box', [r.f32() for _ in range(6)], end=' ')
        r.p = (r.p + 3) // 4 * 4
        n = r.u32(); print(f'MODIFIER CHAIN {name!r} type {typ} attrs {attr} modifiers {n}')
        p = r.p
        for _ in range(n):
            p = block(r.d, p, depth + 1)
    elif t == 0xFFFFFF15: print('PRIORITY UPDATE', r.u32())
    elif t in (0xFFFFFF21, 0xFFFFFF22, 0xFFFFFF23, 0xFFFFFF24):
        name = r.str(); n = r.u32(); parents = []
        for _ in range(n): parents.append((r.str(), [r.f32() for _ in range(16)]))
        kind = {0xFFFFFF21: 'GROUP NODE', 0xFFFFFF22: 'MODEL NODE', 0xFFFFFF23: 'LIGHT NODE', 0xFFFFFF24: 'VIEW NODE'}[t]
        print(kind, repr(name), 'parents', parents, end=' ')
        if t == 0xFFFFFF22: print('resource', repr(r.str()), 'visibility', r.u32(), end=' ')
        print('left', r.d[r.p:].hex())
    elif t == 0xFFFFFF31:
        name = r.str(); chain = r.u32()
        attrs = r.u32(); counts = [r.u32() for _ in range(6)]; sc = r.u32(); sh = []
        for _ in range(sc):
            a = r.u32(); layers = r.u32(); dims = [r.u32() for _ in range(layers)]; orig = r.u32(); sh.append((a, layers, dims, orig))
        print('CLOD MESH DECLARATION', repr(name), 'chain', chain, 'attrs', attrs, 'faces/pos/nrm/diff/spec/tex', counts, 'shadings', sh, 'minRes', r.u32(), 'maxRes', r.u32(), 'quality', [r.u32() for _ in range(3)], 'iq', [r.f32() for _ in range(5)], 'params', [r.f32() for _ in range(3)], 'bones', r.u32(), 'left', r.d[r.p:].hex())
    elif t == 0xFFFFFF45:
        name = r.str(); chain = r.u32(); attrs = r.u32(); n = r.u32(); lists = []
        for _ in range(n): k = r.u32(); lists.append([r.str() for _ in range(k)])
        print('SHADING MODIFIER', repr(name), 'chain', chain, 'attrs', attrs, lists, 'left', r.d[r.p:].hex())
    elif t == 0xFFFFFF53:
        name = r.str(); print('LIT TEXTURE SHADER', repr(name), 'attrs', r.u32(), 'alphaRef', r.f32(), 'alphaFn', hex(r.u32()), 'blendFn', hex(r.u32()), 'passFlags', r.u32(), 'channels', r.u32(), 'alphaChannels', r.u32(), 'material', repr(r.str()), 'left', r.d[r.p:].hex())
    elif t == 0xFFFFFF54:
        name = r.str(); print('MATERIAL', repr(name), 'attrs', hex(r.u32()), 'ambient', [r.f32() for _ in range(3)], 'diffuse', [r.f32() for _ in range(3)], 'specular', [r.f32() for _ in range(3)], 'emissive', [r.f32() for _ in range(3)], 'reflectivity', r.f32(), 'opacity', r.f32(), 'left', r.d[r.p:].hex())
    elif t in (0xFFFFFF3B, 0xFFFFFF3C):
        name = r.str(); chain = r.u32()
        print('BASE MESH' if t == 0xFFFFFF3B else 'PROGRESSIVE MESH', repr(name), 'chain', chain, 'next', [r.u32() for _ in range(6)] if t == 0xFFFFFF3B else [r.u32() for _ in range(2)], 'bytes left', len(r.d) - r.p)
    elif t == 0xFFFFFF55:
        name = r.str(); h = r.u32(); w = r.u32(); kind = r.u8(); n = r.u32(); images = []
        for _ in range(n): images.append({'compression': r.u8(), 'channels': hex(r.u8()), 'attrs': r.u16(), 'bytes': r.u32()})
        print('TEXTURE DECLARATION', repr(name), f'{w} x {h}', 'type', hex(kind), images, 'left', r.d[r.p:].hex())
    elif t == 0xFFFFFF5C:
        name = r.str(); print('TEXTURE CONTINUATION', repr(name), 'image', r.u32(), 'bytes', len(r.d) - r.p, 'begins', r.d[r.p:r.p + 4].hex())
    else: print('?', r.d[:48].hex())
    return at + 12 + (ds + 3) // 4 * 4 + (ms + 3) // 4 * 4
at = 0
while at < len(b): at = block(b, at)
