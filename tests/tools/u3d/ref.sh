#!/bin/sh
# ref.sh in.idtf out.u3d: the reference U3D encoder run on an IDTF file (a scene as text).
#
# The encoder is the U3D sample software's library as MeshLab carries it: U3D_VENV names a Python virtual
# environment with pymeshlab installed (python3 -m venv DIR && DIR/bin/pip install pymeshlab), kept outside this
# repository. pymeshlab only saves meshes of its own: it writes an IDTF file to /tmp/<out>.idtf and has the library
# convert that. So the file wanted is put there first and made immutable (root, chattr): pymeshlab's own write
# fails quietly and the library converts this one. The library also wants the en_US.UTF-8 locale to exist
# (localedef -i en_US -f UTF-8 en_US.UTF-8).
here=$(dirname "$0"); venv=${U3D_VENV:?U3D_VENV: the virtual environment with pymeshlab}; out=$(realpath "$2"); tmp="/tmp/$(basename "$out").idtf"
chattr -i "$tmp" 2>/dev/null; rm -f "$tmp" "$out"; cp "$1" "$tmp"; chattr +i "$tmp"
U3D_LIBDIR=$(ls -d "$venv"/lib/python3*/site-packages/pymeshlab/lib | head -1) "$venv/bin/python" "$here/mk.py" "$out" > /dev/null 2>&1
chattr -i "$tmp"; rm -f "$tmp" "${out%.u3d}.tex"
[ -f "$out" ] && echo "made $(stat -c %s "$out") bytes" || { echo "no file"; exit 1; }
