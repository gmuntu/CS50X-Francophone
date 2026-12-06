#!/usr/bin/env python3
"""Prépare le logo CGG+ Live pour l'animation d'accueil (à relancer si le logo change).

Entrée  : public/logos/cgg-live.svg (logo d'origine, vectorisé).
Sorties : public/brand/cgg-live-fond.svg  — le logo SANS les étoiles autour du guépard ni le « + »
                                            (ils sont redessinés à part et animés), texte en clair
                                            pour le fond sombre, métadonnées retirées.
          lib/accueil/cgg-etoiles.ts       — centre, taille et couleur de chaque étoile.
Usage   : python3 scripts/logos/preparer-cgg.py
"""
import re, json, pathlib

RACINE = pathlib.Path(__file__).resolve().parents[2]
SRC = RACINE / 'public/logos/cgg-live.svg'

# Étoiles autour du guépard : (x, y, largeur, hauteur) de la forme principale, en unités du logo (2288 × 1856).
ETOILES = [
    (862, 33, 70, 68), (1257, 3, 69, 65), (712, 101, 112, 118), (1535, 69, 60, 62), (1656, 111, 102, 117),
    (465, 138, 58, 58), (351, 233, 73, 79), (533, 168, 169, 183), (425, 307, 115, 132), (299, 363, 47, 51),
    (1760, 272, 106, 126), (1883, 423, 59, 64), (1865, 572, 74, 71), (213, 560, 124, 132), (378, 661, 81, 85),
    (293, 754, 66, 74), (1757, 715, 122, 133), (538, 877, 41, 47), (658, 851, 62, 66), (592, 964, 79, 84),
    (737, 904, 114, 121), (892, 1040, 49, 54), (1364, 850, 144, 147), (1587, 868, 106, 113), (1518, 989, 61, 63),
]
MARGE = 10
PLUS = (1010, 1220, 1300, 1490)      # zone du « + » entre « CGG » et « Live »
TEXTE_Y = 1150                        # en dessous : « CGG Live » et la ligne « Chromebook Plus + … »

def bbox(d):
    xs, ys = [], []
    x = y = sx = sy = 0.0
    for cmd, args in re.findall(r'([MmCcZz])([^MmCcZz]*)', d):
        n = [float(v) for v in re.findall(r'-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?', args)]
        if cmd == 'M':
            x, y = n[0], n[1]; sx, sy = x, y; xs.append(x); ys.append(y)
        elif cmd == 'm':
            x, y = x + n[0], y + n[1]; sx, sy = x, y; xs.append(x); ys.append(y)
        elif cmd in 'Cc':
            for i in range(0, len(n), 6):
                p = n[i:i + 6]
                if cmd == 'c': p = [p[0] + x, p[1] + y, p[2] + x, p[3] + y, p[4] + x, p[5] + y]
                xs += p[0::2]; ys += p[1::2]; x, y = p[4], p[5]
        else:
            x, y = sx, sy
    return min(xs), min(ys), max(xs), max(ys)

def couleur(h):
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return r, g, b

def sombre(h):
    r, g, b = couleur(h)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4

def dans(b, z):
    return b[0] >= z[0] and b[1] >= z[1] and b[2] <= z[2] and b[3] <= z[3]

def arrondir(d):
    return re.sub(r'(\d+\.\d)\d+', r'\1', d)

svg = SRC.read_text()
paths = re.findall(r'<path d="([^"]*)" fill="(#[0-9A-Fa-f]{6})"/>', svg)
zones = [(x - MARGE, y - MARGE, x + w + MARGE, y + h + MARGE) for x, y, w, h in ETOILES]
etoiles = [{'x': x + w / 2, 'y': y + h / 2, 'r': max(w, h) / 2, 'couleurs': {}} for x, y, w, h in ETOILES]
garde, retirees = [], 0
for d, f in paths:
    b = bbox(d)
    i = next((k for k, z in enumerate(zones) if dans(b, z)), None)
    if i is not None:
        aire = (b[2] - b[0]) * (b[3] - b[1])
        etoiles[i]['couleurs'][f] = etoiles[i]['couleurs'].get(f, 0) + aire
        retirees += 1
        continue
    if dans(b, PLUS):
        retirees += 1
        continue
    if b[1] >= TEXTE_Y and sombre(f):
        f = '#E8EEF6'   # texte en clair sur le fond sombre de l'accueil
    garde.append(f'<path d="{arrondir(d)}" fill="{f}"/>')

def couleur_principale(c):
    # la couleur la plus vive parmi les grandes formes de l'étoile
    tri = sorted(c.items(), key=lambda kv: -kv[1])[:3]
    def vif(h):
        r, g, b = couleur(h); return max(r, g, b) - min(r, g, b)
    return max(tri, key=lambda kv: vif(kv[0]))[0]

sortie = (RACINE / 'public/brand/cgg-live-fond.svg')
sortie.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2288 1856">' + ''.join(garde) + '</svg>\n')
donnees = [{'x': round(e['x']), 'y': round(e['y']), 'r': round(e['r']), 'c': couleur_principale(e['couleurs'])} for e in etoiles]
(RACINE / 'lib/accueil').mkdir(exist_ok=True)
(RACINE / 'lib/accueil/cgg-etoiles.ts').write_text(
    '// Généré par scripts/logos/preparer-cgg.py — étoiles autour du guépard (unités du logo 2288 × 1856).\n'
    'export const ETOILES_CGG: { x: number; y: number; r: number; c: string }[] = '
    + json.dumps(donnees).replace('{"', '{ "').replace('}', ' }') + ';\n')
print(f'{len(paths)} formes, {retirees} retirées, {len(garde)} gardées ; {sortie.stat().st_size // 1024} Ko')
