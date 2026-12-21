"""media9.py MODELDIR WORKDIR: a 3D PDF's views against the ones LaTeX's media9 package writes.

MODELDIR is what pdf3d.py wrote for the PDF (model.u3d, model.json). The same model is set in a LaTeX
document with media9, once for each of the PDF's views, with that view's camera given the way media9 takes
one (where it looks from, at what, how far: 3Dc2c, 3Dcoo, 3Droo); pdflatex makes the PDF and the camera
matrices media9 wrote are read out of it and compared with this program's. Prints one line of JSON: for each
view its name, the greatest difference of the twelve numbers, and whether the camera stands in the same place
and looks the same way (the first three of the twelve, the camera's left, differ by their sign where a view
is turned half round about its line of sight, as this program's view from below is by choice).
Exit 0 when every view's camera stands and looks the same, 3 when pdflatex or media9 is not installed."""
import json, os, re, shutil, subprocess, sys
model, work = sys.argv[1], sys.argv[2]
if not shutil.which('pdflatex') or subprocess.run(['kpsewhich', 'media9.sty'], capture_output=True, text=True).stdout.strip() == '':
    print(json.dumps({'error': 'pdflatex with media9 is not installed'})); sys.exit(3)
os.makedirs(work, exist_ok=True)
shutil.copy(os.path.join(model, 'model.u3d'), os.path.join(work, 'model.u3d'))
views = json.load(open(os.path.join(model, 'model.json')))['views']
g = lambda a: ' '.join('%.6f' % x for x in a)
tex = ['\\pdfcompresslevel=0 \\pdfobjcompresslevel=0', '\\documentclass{article}', '\\usepackage[a4paper,landscape,margin=1cm]{geometry}', '\\usepackage{media9}', '\\begin{document}']
for v in views:
    c, d = v['c2w'], v['distance']
    looks, eye = c[6:9], c[9:12]
    tex += ['\\includemedia[width=6cm,height=4cm,activate=pageopen,3Dtoolbar,3Daac=%s,3Dlights=CAD,3Dc2c=%s,3Dcoo=%s,3Droo=%.6f]{}{model.u3d}' % (('%g' % v['fov']), g([-x for x in looks]), g([eye[k] + looks[k] * d for k in range(3)]), d), '\\newpage']
tex += ['\\end{document}', '']
open(os.path.join(work, 'views.tex'), 'w').write('\n'.join(tex))
r = subprocess.run(['pdflatex', '-interaction=nonstopmode', 'views.tex'], cwd=work, capture_output=True, text=True, timeout=300)
pdf = os.path.join(work, 'views.pdf')
if not os.path.exists(pdf): print(json.dumps({'error': 'pdflatex made no file', 'log': r.stdout[-300:]})); sys.exit(2)
theirs = [[float(x) for x in t.split()] for t in re.findall(r'/C2W\s*\[([^\]]*)\]', open(pdf, 'rb').read().decode('latin1'))]
out, ok = [], len(theirs) == len(views)
for v, t in zip(views, theirs):
    c = v['c2w']
    # (the camera's up and the way it looks, and where it stands; its left follows from the first two but for a half turn)
    stands = max(abs(a - b) for a, b in zip(c[6:], t[6:])) < 1e-3
    same = max(abs(a - b) for a, b in zip(c, t))
    half = max(abs(a + b) for a, b in zip(c[:6], t[:6])) < 1e-3
    out.append({'name': v['name'], 'difference': round(same, 6), 'stands_and_looks_the_same': stands, 'turned_half_round': bool(same >= 1e-3 and half)})
    ok = ok and stands and (same < 1e-3 or half)
print(json.dumps({'views': out, 'media9': len(theirs)}))
sys.exit(0 if ok else 1)
