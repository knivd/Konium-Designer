"""u3dread.py file.u3d: the base meshes of a U3D file read back with the standard's bit decoder
(ECMA-363, the bit encoding algorithm: a range coder with static and adaptive contexts)."""
import struct, sys, json
STATIC_FULL, MAX_RANGE = 0x400, 0x400 + 0x3FFF
HALF, NOT_HALF, QUARTER, NOT_3Q = 0x8000, 0x7FFF, 0x4000, 0x3FFF
SWAP8 = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15]
CONTEXT8 = 0
class Contexts:
    ELEPHANT, MAX_SYMBOL, GROW = 0x1FFF, 0xFFFF, 32
    def __init__(s): s.count = {}; s.cum = {}
    def dynamic(s, c): return c != CONTEXT8 and c < STATIC_FULL
    def add(s, c, sym):
        if not s.dynamic(c) or sym >= s.MAX_SYMBOL: return
        cnt, cum = s.count.get(c), s.cum.get(c)
        if cnt is None or len(cnt) <= sym:
            n = sym + s.GROW; nc, nm = [0] * n, [0] * n
            if cnt is None: nc[0] = 1; nm[0] = 1
            else: nc[:len(cnt)] = cnt; nm[:len(cum)] = cum
            cnt, cum = nc, nm; s.count[c], s.cum[c] = cnt, cum
        if cum[0] >= s.ELEPHANT:
            acc = 0
            for i in range(len(cum) - 1, -1, -1): cnt[i] >>= 1; acc += cnt[i]; cum[i] = acc
            cnt[0] += 1; cum[0] += 1
        cnt[sym] += 1
        for i in range(sym + 1): cum[i] += 1
    def freq(s, c, sym):
        if not s.dynamic(c): return 1
        cnt = s.count.get(c)
        if cnt is not None and sym < len(cnt): return cnt[sym]
        return 1 if sym == 0 and cnt is None else 0
    def cumfreq(s, c, sym):
        if not s.dynamic(c): return sym - 1
        cum = s.cum.get(c)
        if cum is None: return 0
        return cum[0] - cum[sym] if sym < len(cum) else cum[0]
    def total(s, c):
        if s.dynamic(c): cum = s.cum.get(c); return cum[0] if cum is not None else 1
        return 256 if c == CONTEXT8 else c - STATIC_FULL
    def symbol(s, c, f):
        if not s.dynamic(c): return f + 1
        cum = s.cum.get(c); r = 0
        if cum is not None and f != 0 and cum[0] >= f:
            for i in range(len(cum)):
                if s.cumfreq(c, i) <= f: r = i
                else: break
        return r
class Reader:
    def __init__(s, data): s.d = data; s.pos = 0; s.high = 0xFFFF; s.low = 0; s.under = 0; s.cm = Contexts()
    def bit(s, i): return (s.d[i >> 3] >> (i & 7)) & 1 if (i >> 3) < len(s.d) else 0
    def read_symbol(s, c):
        p = s.pos; code = s.bit(p); p += 1 + s.under
        for _ in range(15): code = (code << 1) | s.bit(p); p += 1
        total = s.cm.total(c); rng = s.high + 1 - s.low
        f = (total * (1 + code - s.low) - 1) // rng
        sym = s.cm.symbol(c, f)
        vc, vf = s.cm.cumfreq(c, sym), s.cm.freq(c, sym)
        low, high = s.low, s.high
        high = low - 1 + rng * (vc + vf) // total; low = low + rng * vc // total
        s.cm.add(c, sym)
        n = 0
        while (low & HALF) == (high & HALF): low = (low & NOT_HALF) << 1; high = ((high & NOT_HALF) << 1) | 1; n += 1
        if n > 0: n += s.under; s.under = 0
        while (low & QUARTER) == QUARTER and (high & QUARTER) == 0:
            sl, sh = low & HALF, high & HALF
            low = ((low & NOT_3Q) << 1) | sl; high = (((high & NOT_3Q) << 1) | 1) | sh; s.under += 1
        s.low, s.high = low, high; s.pos += n
        return sym
    def u8(s): v = s.read_symbol(CONTEXT8) - 1; return (SWAP8[v & 15] << 4) | SWAP8[v >> 4]
    def u16(s): a = s.u8(); return a | (s.u8() << 8)
    def u32(s): a = s.u16(); return a | (s.u16() << 16)
    def f32(s): return struct.unpack('<f', struct.pack('<I', s.u32()))[0]
    def string(s): n = s.u16(); return bytes(s.u8() for _ in range(n)).decode('utf-8', 'replace')
    def cu32(s, c):
        if c != CONTEXT8 and c < MAX_RANGE:
            sym = s.read_symbol(c)
            if sym != 0: return sym - 1
            v = s.u32(); s.cm.add(c, v + 1); return v
        return s.u32()
def base_meshes(b, declared):
    """The meshes of a file: positions, texture coordinates, and faces as (shading, three corners), a corner being
    [position index, (normal index,) (colour indices,) [a texture coordinate index for each layer of the face's shading]]."""
    out, at, shadings = [], 0, {}
    def walk(d, at, end):
        while at < end:
            t, ds, ms = struct.unpack_from('<III', d, at)
            if t == 0xFFFFFF14:
                r = d[at + 12: at + 12 + ds]; n = struct.unpack_from('<H', r, 0)[0]; p = 2 + n + 8; attr = struct.unpack_from('<I', r, 2 + n + 4)[0]
                p += (16 if attr & 1 else 0) + (24 if attr & 2 else 0); p = (p + 3) // 4 * 4 + 4
                walk(r, p, len(r))
            elif t == 0xFFFFFF31:
                r = d[at + 12: at + 12 + ds]; n = struct.unpack_from('<H', r, 0)[0]; declared[r[2:2 + n].decode()] = struct.unpack_from('<I', r, 2 + n + 4)[0]
                # (its shadings: for each, whether its faces carry colours of their own, and how many texture layers)
                q = 2 + n + 8 + 24; count = struct.unpack_from('<I', r, q)[0]; q += 4; described = []
                for _ in range(count):
                    attrs, layers = struct.unpack_from('<II', r, q); q += 8 + 4 * layers + 4; described.append((attrs, layers))
                shadings[r[2:2 + n].decode()] = described
            elif t == 0xFFFFFF3B:
                r = Reader(d[at + 12: at + 12 + ds]); name = r.string(); chain = r.u32()
                faces, npos, nnrm, ndiff, nspec, ntex = (r.u32() for _ in range(6))
                pos = [[r.f32() for _ in range(3)] for _ in range(npos)]
                nrm = [[r.f32() for _ in range(3)] for _ in range(nnrm)]
                diff = [[r.f32() for _ in range(4)] for _ in range(ndiff)]; spec = [[r.f32() for _ in range(4)] for _ in range(nspec)]; tex = [[r.f32() for _ in range(4)] for _ in range(ntex)]
                excl = declared.get(name, 0) & 1
                fs = []
                for _ in range(faces):
                    sh = r.cu32(1); f = []
                    for _ in range(3):
                        v = [r.cu32(STATIC_FULL + npos)]
                        if not excl: v.append(r.cu32(STATIC_FULL + nnrm))
                        attrs, layers = shadings.get(name, [])[sh] if sh < len(shadings.get(name, [])) else (0, 0)
                        if attrs & 1: v.append(r.cu32(STATIC_FULL + ndiff))
                        if attrs & 2: v.append(r.cu32(STATIC_FULL + nspec))
                        v.append([r.cu32(STATIC_FULL + ntex) for _ in range(layers)])
                        f.append(v)
                    fs.append((sh, f))
                out.append({'name': name, 'positions': pos, 'normals': nrm, 'texcoords': tex, 'layers': [l for _, l in shadings.get(name, [])], 'faces': fs, 'bitsRead': r.pos, 'bytes': ds})
            at += 12 + (ds + 3) // 4 * 4 + (ms + 3) // 4 * 4
    walk(b, 0, len(b))
    return out
def read_scene(b):
    """A U3D file as a scene, in the form idtf.py takes: nodes (name, parent, matrix, mesh, shaders), meshes (name, positions,
    faces, shading by the shader's place in the node's list, shadings; with pictures also texcoords, faceTex, textured),
    shaders (name, material, texture), materials, textures (name, width, height, declared: the bytes its declaration says,
    kind: its image type, count, compression and channels), and beside them `jpegs`: each picture's own bytes by its name."""
    class R:
        def __init__(s, d): s.d = d; s.p = 0
        def u8(s): s.p += 1; return s.d[s.p - 1]
        def u32(s): v = struct.unpack_from('<I', s.d, s.p)[0]; s.p += 4; return v
        def f32(s): v = struct.unpack_from('<f', s.d, s.p)[0]; s.p += 4; return v
        def str(s): n = struct.unpack_from('<H', s.d, s.p)[0]; v = s.d[s.p + 2:s.p + 2 + n].decode('utf-8'); s.p += 2 + n; return v
    nodes, mods, decl, shaders, materials, textures, jpegs = [], {}, {}, [], [], [], {}
    def walk(d, at, end):
        while at < end:
            t, ds, ms = struct.unpack_from('<III', d, at); r = R(d[at + 12: at + 12 + ds])
            if t == 0xFFFFFF14:
                r.str(); r.u32(); attr = r.u32(); r.p += (16 if attr & 1 else 0) + (24 if attr & 2 else 0); r.p = (r.p + 3) // 4 * 4; r.u32(); walk(r.d, r.p, len(r.d))
            elif t in (0xFFFFFF21, 0xFFFFFF22):
                name = r.str(); r.u32(); parent = r.str(); m = [r.f32() for _ in range(16)]
                nodes.append({'name': name, 'parent': parent, 'matrix': m, **({'mesh': r.str()} if t == 0xFFFFFF22 else {})})
            elif t == 0xFFFFFF45:
                name = r.str(); r.u32(); r.u32(); n = r.u32(); lists = []
                for _ in range(n): r.u32(); lists.append(r.str())
                mods[name] = lists
            elif t == 0xFFFFFF31:
                name = r.str(); r.u32(); r.u32(); [r.u32() for _ in range(6)]; sc = r.u32(); ids = []
                for _ in range(sc): r.u32(); layers = r.u32(); [r.u32() for _ in range(layers)]; ids.append((r.u32(), layers))
                decl[name] = ids
            elif t == 0xFFFFFF53:
                name = r.str(); r.p += 20; channels = r.u32(); r.u32(); s = {'name': name, 'material': r.str()}
                if channels & 1: s['texture'] = r.str()
                shaders.append(s)
            elif t == 0xFFFFFF54:
                name = r.str(); r.u32(); c = [[r.f32() for _ in range(3)] for _ in range(4)]
                materials.append({'name': name, 'ambient': c[0], 'diffuse': c[1], 'specular': c[2], 'emissive': c[3], 'reflectivity': r.f32(), 'opacity': r.f32()})
            elif t == 0xFFFFFF55:
                name = r.str(); h = r.u32(); w = r.u32(); kind = [r.u8(), r.u32(), r.u8(), r.u8()]; r.p += 2
                textures.append({'name': name, 'width': w, 'height': h, 'kind': kind, 'declared': r.u32()})
            elif t == 0xFFFFFF5C:
                name = r.str(); r.u32(); jpegs[name] = r.d[r.p:]
            at += 12 + (ds + 3) // 4 * 4 + (ms + 3) // 4 * 4
    walk(b, 0, len(b))
    for n in nodes:
        if mods.get(n['name']): n['shaders'] = mods[n['name']]
    meshes = []
    for m in base_meshes(b, {}):
        ids = decl.get(m['name'], [(0, 0)]); count = max(i for i, _ in ids) + 1
        textured = [False] * count
        for i, layers in ids: textured[i] = layers > 0
        sm = {'name': m['name'], 'positions': [v for p in m['positions'] for v in p], 'faces': [v[0] for _, f in m['faces'] for v in f], 'shading': [ids[sh][0] for sh, _ in m['faces']], 'shadings': count}
        if any(textured):
            sm['textured'] = textured; sm['texcoords'] = [v for t in m['texcoords'] for v in t[:2]]
            sm['faceTex'] = [(v[-1][0] if v[-1] else 0) for _, f in m['faces'] for v in f]
        meshes.append(sm)
    return {'nodes': nodes, 'meshes': meshes, 'shaders': shaders, 'materials': materials, 'textures': textures, 'jpegs': jpegs}
if __name__ == '__main__':
    for m in base_meshes(open(sys.argv[1], 'rb').read(), {}):
        print(m['name'], len(m['positions']), 'positions', [[round(v, 3) for v in p] for p in m['positions'][:8]])
        print('  faces', [(sh, [v[0] for v in f]) for sh, f in m['faces'][:16]], '…' if len(m['faces']) > 16 else '')
        print('  bits read', m['bitsRead'], 'of', m['bytes'] * 8)
