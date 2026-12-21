"""idtf.py: a scene as IDTF text (what the reference encoder takes), a picture as a TGA for it, and the JPEGs of a U3D file.

A scene: nodes (name, parent, matrix, mesh, shaders), meshes (name, positions, faces, shading, shadings; with pictures also
texcoords, faceTex, textured), shaders (name, material, texture), materials, textures (name, width, height)."""
import os, struct
I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
def f6(v): return f'{v:.6f}'
def idtf(sc, tga=lambda t: '', f6=f6):
    """`tga`: where a texture's picture is, as a TGA file; `f6`: how a number is written."""
    o = ['FILE_FORMAT "IDTF"', 'FORMAT_VERSION 100', '']
    for n in sc['nodes']:
        m = n.get('matrix', I)
        o += [f'NODE "{"MODEL" if "mesh" in n else "GROUP"}" {{', f'\tNODE_NAME "{n["name"]}"', '\tPARENT_LIST {', '\t\tPARENT_COUNT 1', '\t\tPARENT 0 {', f'\t\t\tPARENT_NAME "{n["parent"] or "<NULL>"}"', '\t\t\tPARENT_TM {']
        o += ['\t\t\t\t' + ' '.join(f6(m[r * 4 + c]) for c in range(4)) for r in range(4)] + ['\t\t\t}', '\t\t}', '\t}']
        if 'mesh' in n: o += [f'\tRESOURCE_NAME "{n["mesh"]}"']
        o += ['}', '']
    if sc['shaders']:
        o += ['RESOURCE_LIST "SHADER" {', f'\tRESOURCE_COUNT {len(sc["shaders"])}']
        for k, s in enumerate(sc['shaders']):
            o += [f'\tRESOURCE {k} {{', f'\t\tRESOURCE_NAME "{s["name"]}"', f'\t\tSHADER_MATERIAL_NAME "{s["material"]}"', f'\t\tSHADER_ACTIVE_TEXTURE_COUNT {1 if s.get("texture") else 0}']
            if s.get('texture'): o += ['\t\tSHADER_TEXTURE_LAYER_LIST {', '\t\t\tTEXTURE_LAYER 0 {', f'\t\t\t\tTEXTURE_NAME "{s["texture"]}"', '\t\t\t}', '\t\t}']
            o += ['\t}']
        o += ['}', '', 'RESOURCE_LIST "MATERIAL" {', f'\tRESOURCE_COUNT {len(sc["materials"])}']
        for k, m in enumerate(sc['materials']):
            o += [f'\tRESOURCE {k} {{', f'\t\tRESOURCE_NAME "{m["name"]}"'] + [f'\t\tMATERIAL_{key.upper()} ' + ' '.join(f6(v) for v in m[key]) for key in ('ambient', 'diffuse', 'specular', 'emissive')]
            o += [f'\t\tMATERIAL_REFLECTIVITY {f6(m["reflectivity"])}', f'\t\tMATERIAL_OPACITY {f6(m["opacity"])}', '\t}']
        o += ['}', '']
    if sc.get('textures'):
        o += ['RESOURCE_LIST "TEXTURE" {', f'\tRESOURCE_COUNT {len(sc["textures"])}']
        for k, t in enumerate(sc['textures']): o += [f'\tRESOURCE {k} {{', f'\t\tRESOURCE_NAME "{t["name"]}"', f'\t\tTEXTURE_PATH "{tga(t)}"', '\t}']
        o += ['}', '']
    o += ['RESOURCE_LIST "MODEL" {', f'\tRESOURCE_COUNT {len(sc["meshes"])}']
    for k, m in enumerate(sc['meshes']):
        P = [m['positions'][i:i + 3] for i in range(0, len(m['positions']), 3)]; F = [m['faces'][i:i + 3] for i in range(0, len(m['faces']), 3)]; n = len(F)
        o += [f'\tRESOURCE {k} {{', f'\t\tRESOURCE_NAME "{m["name"]}"', '\t\tMODEL_TYPE "MESH"', '\t\tMESH {', f'\t\t\tFACE_COUNT {n}', f'\t\t\tMODEL_POSITION_COUNT {len(P)}', f'\t\t\tMODEL_BASE_POSITION_COUNT {len(P)}', f'\t\t\tMODEL_NORMAL_COUNT {3 * n}',
              '\t\t\tMODEL_DIFFUSE_COLOR_COUNT 0', '\t\t\tMODEL_SPECULAR_COLOR_COUNT 0', f'\t\t\tMODEL_TEXTURE_COORD_COUNT {len(m.get("texcoords", [])) // 2}', '\t\t\tMODEL_BONE_COUNT 0', f'\t\t\tMODEL_SHADING_COUNT {m["shadings"]}', '\t\t\tMODEL_SHADING_DESCRIPTION_LIST {']
        pictured = m.get('textured') or [False] * m['shadings']; T = m.get('faceTex', [])
        for j in range(m['shadings']):
            o += [f'\t\t\t\tSHADING_DESCRIPTION {j} {{', f'\t\t\t\t\tTEXTURE_LAYER_COUNT {1 if pictured[j] else 0}']
            if pictured[j]: o += ['\t\t\t\t\tTEXTURE_COORD_DIMENSION_LIST {', '\t\t\t\t\t\tTEXTURE_LAYER 0\tDIMENSION: 2', '\t\t\t\t\t}']
            o += [f'\t\t\t\t\tSHADER_ID {j}', '\t\t\t\t}']
        o += ['\t\t\t}', '\t\t\tMESH_FACE_POSITION_LIST {'] + [f'\t\t\t\t{a} {b} {c}' for a, b, c in F] + ['\t\t\t}', '\t\t\tMESH_FACE_NORMAL_LIST {'] + [f'\t\t\t\t{3 * i} {3 * i + 1} {3 * i + 2}' for i in range(n)] + ['\t\t\t}', '\t\t\tMESH_FACE_SHADING_LIST {']
        o += [f'\t\t\t\t{s}' for s in m['shading']] + ['\t\t\t}']
        if any(pictured):
            o += ['\t\t\tMESH_FACE_TEXTURE_COORD_LIST {']
            for i in range(n):
                o += [f'\t\t\t\tFACE {i} {{'] + ([f'\t\t\t\t\tTEXTURE_LAYER 0 TEX_COORD: {T[3 * i]} {T[3 * i + 1]} {T[3 * i + 2]}'] if pictured[m['shading'][i]] else []) + ['\t\t\t\t}']
            o += ['\t\t\t}']
        o += ['\t\t\tMODEL_POSITION_LIST {'] + ['\t\t\t\t' + ' '.join(f6(v) for v in p) for p in P] + ['\t\t\t}', '\t\t\tMODEL_NORMAL_LIST {'] + ['\t\t\t\t0.000000 0.000000 1.000000'] * (3 * n) + ['\t\t\t}']
        if any(pictured): o += ['\t\t\tMODEL_TEXTURE_COORD_LIST {'] + [f'\t\t\t\t{f6(m["texcoords"][2 * i])} {f6(m["texcoords"][2 * i + 1])} 0.000000 0.000000' for i in range(len(m['texcoords']) // 2)] + ['\t\t\t}']
        o += ['\t\t\tMODEL_BASE_POSITION_LIST {'] + [f'\t\t\t\t{j}' for j in range(len(P))] + ['\t\t\t}', '\t\t}', '\t}']
    o += ['}', '']
    for n in sc['nodes']:
        if n.get('shaders'):
            o += ['MODIFIER "SHADING" {', f'\tMODIFIER_NAME "{n["name"]}"', '\tPARAMETERS {', f'\t\tSHADER_LIST_COUNT {len(n["shaders"])}', '\t\tSHADING_GROUP {']
            for j, s in enumerate(n['shaders']): o += [f'\t\t\tSHADER_LIST {j} {{', '\t\t\t\tSHADER_COUNT 1', '\t\t\t\tSHADER_NAME_LIST {', f'\t\t\t\t\tSHADER 0 NAME: "{s}"', '\t\t\t\t}', '\t\t\t}']
            o += ['\t\t}', '\t}', '}', '']
    return '\n'.join(o)
def write_tga(path, w, h, rgb):
    """A picture (red green blue a pixel, the rows from the top) as a TGA of 24 bits, the rows from the bottom up, blue first:
    the encoder writes a TGA's rows last first into its JPEG whatever the TGA's flag says, so this one comes out upright."""
    rows = [bytes(c for x in range(w) for c in (rgb[(y * w + x) * 3 + 2], rgb[(y * w + x) * 3 + 1], rgb[(y * w + x) * 3])) for y in range(h)]
    open(path, 'wb').write(struct.pack('<BBBHHBHHHHBB', 0, 0, 2, 0, 0, 0, 0, 0, w, h, 24, 0) + b''.join(reversed(rows)))
    return path
def images(b):
    """The JPEG of each texture of a U3D file, by the texture's name."""
    found, at = {}, 0
    while at < len(b):
        t, ds, ms = struct.unpack_from('<III', b, at)
        if t == 0xFFFFFF5C:
            d = b[at + 12: at + 12 + ds]; n = struct.unpack_from('<H', d, 0)[0]; found[d[2:2 + n].decode()] = d[2 + n + 4:]
        at += 12 + (ds + 3) // 4 * 4 + (ms + 3) // 4 * 4
    return found
