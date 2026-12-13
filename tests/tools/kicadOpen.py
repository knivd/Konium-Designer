#!/usr/bin/env python3
"""
The exports opened by the programs they are for (26.229).

Each project given is written by the built command-line tool as a KiCad project for KiCad 8 and
later, for KiCad 7 and for KiCad 6, and every file of each is opened by each KiCad found here that
should open it (a KiCad opens files of its own version and older ones, and refuses newer ones):
boards, schematics, symbol libraries and footprint libraries. A file a KiCad refuses fails the run.

    python3 -I tests/tools/kicadOpen.py dist/download/konium-cli.mjs demo/Demo.PrjPcb [more projects]

KiCad's own command-line tool does the opening: kicad-cli on the path, and any others named in
KICAD_CLIS (commands separated by commas: other versions unpacked beside the installed one). KiCad 7
was the first to have such a tool, so KiCad 6's files are opened here by KiCad 7 and later; KiCad 6
itself is a separate check by hand (its Python module for boards, its editor for schematics).

With --eagle-dtd <file> the EAGLE exports (for EAGLE 9, and for EAGLE 6 and 7) are also validated
against that format definition by xmllint. EAGLE's definition is CadSoft's and is not in this
repository; no EAGLE runs here.

Exit 0: every file opened. 1: a file was refused. 3: no KiCad is installed, nothing was opened.
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile

TYPES = [('kicad', 8), ('kicad7', 7), ('kicad6', 6)]


def run(cmd, timeout=300):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout + p.stderr)
    except subprocess.TimeoutExpired:
        return 124, 'timed out'


def kicads():
    """The KiCad command-line tools here, as (major version, version text, command)."""
    found = []
    names = ['kicad-cli'] + [c.strip() for c in os.environ.get('KICAD_CLIS', '').split(',') if c.strip()]
    for name in names:
        exe = shutil.which(name) or (name if os.path.isfile(name) else None)
        if not exe:
            continue
        code, out = run([exe, 'version'], 60)
        m = re.search(r'(\d+)\.(\d+)\.(\d+)', out)
        if code == 0 and m:
            found.append((int(m.group(1)), m.group(0), exe))
    return sorted(set(found))


def files_of(folder):
    boards, sheets, symbols, footprints = [], [], [], []
    for base, dirs, names in os.walk(folder):
        for d in dirs:
            if d.endswith('.pretty'):
                footprints.append(os.path.join(base, d))
        for n in names:
            p = os.path.join(base, n)
            if n.endswith('.kicad_pcb'):
                boards.append(p)
            elif n.endswith('.kicad_sch'):
                sheets.append(p)
            elif n.endswith('.kicad_sym'):
                symbols.append(p)
    return sorted(boards), sorted(sheets), sorted(symbols), sorted(footprints)


def last_words(out):
    lines = [l.strip() for l in out.splitlines() if l.strip() and 'deprecated' not in l and '--mode-multi' not in l]
    return ' | '.join(lines[-2:])[:300]


def open_all(exe, folder, work):
    """Every KiCad file of the folder opened by one KiCad: (opened, [refusals])."""
    boards, sheets, symbols, footprints = files_of(folder)
    ok, bad = 0, []

    def attempt(what, cmd, made, folder_out=None):
        nonlocal ok
        for stale in os.listdir(work):
            p = os.path.join(work, stale)
            shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
        if folder_out:
            os.makedirs(folder_out)  # (KiCad 10 does not make the folder its pictures go into)
        code, out = run(cmd)
        if code == 0 and made():
            ok += 1
        else:
            bad.append('%s: %s' % (os.path.relpath(what, folder), last_words(out)))

    for f in boards:
        o = os.path.join(work, 'board.svg')
        attempt(f, [exe, 'pcb', 'export', 'svg', '--layers', 'F.Cu', '-o', o, f], lambda: os.path.isfile(o) and os.path.getsize(o) > 0)
    for f in sheets:
        o = os.path.join(work, 'sheets.net')
        attempt(f, [exe, 'sch', 'export', 'netlist', '-o', o, f], lambda: os.path.isfile(o) and os.path.getsize(o) > 0)
    for f in symbols:
        o = os.path.join(work, 'symbols')
        attempt(f, [exe, 'sym', 'export', 'svg', '-o', o, f], lambda: os.path.isdir(o) and len(os.listdir(o)) > 0, o)
    for f in footprints:
        o = os.path.join(work, 'footprints')
        want = len([n for n in os.listdir(f) if n.endswith('.kicad_mod')])
        attempt(f, [exe, 'fp', 'export', 'svg', '-o', o, f], lambda: os.path.isdir(o) and len(os.listdir(o)) >= want, o)
    return ok, bad


def convert(tool, project, kind, out):
    """The project written as one export type into a folder (the tool run from the project's own folder)."""
    return subprocess.run(['node', tool, 'convert', os.path.basename(project), kind, '-o', out], cwd=os.path.dirname(project), capture_output=True, text=True, timeout=600).returncode


def main():
    args = sys.argv[1:]
    dtd = None
    if '--eagle-dtd' in args:
        i = args.index('--eagle-dtd')
        dtd = args[i + 1]
        del args[i:i + 2]
    if len(args) < 2:
        print(__doc__)
        return 2
    tool, projects = os.path.abspath(args[0]), [os.path.abspath(p) for p in args[1:]]
    found = kicads()
    if not found:
        print('No KiCad is installed here (kicad-cli is not on the path): nothing was opened.')
    else:
        print('KiCad here: ' + ', '.join(v for _, v, _ in found))
    failed = 0
    with tempfile.TemporaryDirectory(prefix='konium-open-') as tmp:
        work = os.path.join(tmp, 'work')
        os.makedirs(work)
        for project in projects:
            name = os.path.splitext(os.path.basename(project))[0]
            for kind, oldest in TYPES if found else []:
                out = os.path.join(tmp, name + '-' + kind)
                code = convert(tool, project, kind, out)
                if code != 0:
                    print('%s as %s: the export failed' % (name, kind))
                    failed += 1
                    continue
                for major, version, exe in found:
                    if major < max(oldest, 7):
                        continue
                    ok, bad = open_all(exe, out, work)
                    print('%s as %s, KiCad %s: %d opened, %d refused' % (name, kind, version, ok, len(bad)))
                    for b in bad:
                        print('    REFUSED ' + b)
                    failed += len(bad)
            if dtd:
                lint = shutil.which('xmllint')
                for kind in ['eagle', 'eagle7']:
                    out = os.path.join(tmp, name + '-' + kind)
                    convert(tool, project, kind, out)
                    for base, _, names in os.walk(out):
                        for n in sorted(names):
                            if not lint:
                                continue
                            code, said = run([lint, '--noout', '--nonet', '--dtdvalid', dtd, os.path.join(base, n)])
                            errors = [l for l in said.splitlines() if 'validity error' in l or 'parser error' in l]
                            head = open(os.path.join(base, n), encoding='utf8').read(400)
                            version = re.search(r'<eagle version="([^"]*)"', head)
                            print('%s as %s, %s (version %s): %s' % (name, kind, n, version.group(1) if version else '?', 'valid' if not errors else '%d errors: %s' % (len(errors), errors[0][:200])))
                            failed += 1 if errors else 0
                if not lint:
                    print('xmllint is not installed: the EAGLE files were not validated.')
    if not found:
        return 3
    print('Every file opened.' if not failed else '%d refused.' % failed)
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
