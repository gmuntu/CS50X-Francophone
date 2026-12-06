#!/usr/bin/env python3
"""Redessine le logo SavoirIA (cerveau en circuit sur un livre ouvert) pour l'animation d'accueil.

Le logo d'origine (public/logos/savoiria-icone.svg) n'a que 3 grandes formes pleines : impossible d'y faire
« passer le courant ». Ici, chaque piste est une LIGNE (centre de la piste d'origine, relevé sur une grille),
chaque rond de connexion est à part, et le livre aussi. Unités du logo d'origine (2048 × 2048).
Sortie : lib/accueil/savoiria-traces.ts. Usage : python3 scripts/logos/preparer-savoiria.py
« C » après un point = angle vif (la ligne n'y est pas arrondie).
"""
import json, pathlib

RACINE = pathlib.Path(__file__).resolve().parents[2]
C = 'C'

# ---- Pistes. debut/duree : moment où le courant les parcourt (secondes, depuis l'arrivée du courant).
PISTES = [
    # Gauche du cerveau : le courant entre par le point le plus à gauche du contour, puis monte et descend.
    ('gauche', 0.00, 0.55, [(205, 998), (207, 920), (226, 880), (262, 851), (300, 800), (322, 780), (308, 745), (303, 680),
                             (312, 610), (335, 560), (370, 525), (408, 505), (418, 480), (430, 410), (446, 345), (478, 298),
                             (530, 270), (600, 248, C)]),
    ('gauche', 0.00, 0.75, [(205, 998), (207, 1075), (226, 1140), (268, 1200), (320, 1250), (330, 1300), (337, 1380), (346, 1440),
                             (365, 1480), (395, 1510), (450, 1545), (520, 1580), (568, 1605, C), (585, 1640), (600, 1690),
                             (620, 1745), (650, 1795), (700, 1835), (760, 1872), (830, 1893), (895, 1882), (945, 1845),
                             (975, 1790), (985, 1730), (985, 1420)]),
    ('gauche', 0.15, 0.25, [(322, 780, C), (345, 795), (395, 828), (440, 860), (450, 890), (450, 1045)]),
    ('gauche', 0.28, 0.12, [(408, 505, C), (549, 505)]),
    ('gauche', 0.08, 0.25, [(320, 1250, C), (371, 1216), (450, 1176), (512, 1146), (545, 1128), (570, 1101), (627, 1062)]),
    ('gauche', 0.25, 0.10, [(544, 1132, C), (544, 1289)]),
    ('gauche', 0.35, 0.18, [(568, 1605, C), (600, 1572), (640, 1530), (678, 1490)]),
    ('gauche', 0.55, 0.22, [(600, 248, C), (640, 268), (700, 318), (752, 358), (775, 395), (780, 428)]),
    ('gauche', 0.22, 0.25, [(484, 672), (525, 704), (553, 735, C), (553, 945, C), (725, 947)]),
    # Le grand « S » : 3 pistes.
    ('s', 0.55, 0.55, [(600, 248, C), (650, 205), (698, 166), (760, 132), (814, 124), (880, 140), (935, 190), (962, 260),
                       (964, 330), (964, 465, C), (900, 478), (830, 500), (760, 545), (710, 610), (685, 690), (682, 770),
                       (698, 860), (728, 930), (760, 980), (800, 1015), (870, 1048), (950, 1060), (1100, 1062), (1140, 1085),
                       (1157, 1130), (1148, 1172), (1115, 1205), (1075, 1217), (773, 1217)]),
    ('s', 0.62, 0.10, [(800, 1571, C), (800, 1437)]),
    ('s', 0.72, 0.60, [(835, 1350), (860, 1335), (900, 1323), (1100, 1323), (1150, 1310), (1200, 1285), (1240, 1240), (1257, 1175),
                       (1252, 1100), (1225, 1030), (1170, 985), (1100, 960), (1000, 958), (910, 950), (840, 915), (795, 860),
                       (778, 790), (780, 720), (800, 660), (840, 615), (900, 590), (1000, 586), (1084, 585, C), (1084, 330),
                       (1088, 260), (1110, 190), (1165, 140), (1245, 125), (1330, 140), (1400, 185), (1480, 250), (1545, 300)]),
    ('s', 0.95, 0.60, [(1259, 694), (1000, 694), (940, 700), (905, 730), (895, 770), (905, 815), (945, 845), (1000, 848),
                       (1100, 850), (1190, 880), (1260, 925), (1305, 945, C), (1340, 995), (1370, 1070), (1386, 1150),
                       (1384, 1240), (1356, 1320), (1300, 1380), (1220, 1420), (1130, 1436), (1095, 1450)]),
    # Droite du cerveau.
    ('droite', 1.18, 0.20, [(1084, 585, C), (1180, 585), (1205, 568), (1274, 505, C), (1274, 399)]),
    ('droite', 1.30, 0.18, [(1305, 945, C), (1380, 880), (1444, 825), (1468, 810)]),
    ('droite', 1.45, 0.18, [(1510, 735), (1508, 585), (1490, 560), (1440, 520), (1385, 478)]),
]

# ---- Ronds de connexion (LED) : centre et moment où ils s'allument.
RONDS = [((598, 505), 0.40), ((544, 1338), 0.35), ((724, 1217), 1.10), ((800, 1620), 0.55), ((800, 1388), 0.70),
         ((1308, 694), 0.92), ((1274, 350), 1.38), ((1510, 784), 1.48), ((1510, 1018), 1.60)]
RAYON = 49

# ---- Livre : dessiné depuis la reliure vers les bords (la lumière s'y répand).
LIVRE = [
    [(1090, 1440, C), (1090, 1932)],
    [(615, 1745), (540, 1715), (410, 1664), (256, 1625), (100, 1610), (66, 1590, C), (66, 662, C), (243, 662)],
    [(1095, 1880), (1120, 1810), (1190, 1690), (1280, 1590), (1357, 1510), (1446, 1434), (1515, 1385, C), (1695, 1315, C),
     (1695, 365, C), (1680, 352), (1600, 368), (1520, 398), (1440, 438), (1385, 478)],
    [(1510, 1067, C), (1510, 1385)],
    [(1180, 1790), (1280, 1705), (1408, 1620), (1536, 1555), (1664, 1510), (1805, 1478), (1835, 1455, C), (1835, 509, C), (1766, 509)],
    [(1100, 1925), (1229, 1818), (1370, 1741), (1498, 1690), (1638, 1651), (1792, 1619), (1958, 1606), (1981, 1590, C),
     (1981, 662, C), (1914, 662)],
]
# Zones des pages (lueur douce qui s'y répand).
PAGES = [
    [(1100, 1925), (1100, 1455), (1220, 1425), (1330, 1360), (1510, 1385), (1510, 560), (1700, 350), (1835, 505), (1981, 660),
     (1981, 1606), (1640, 1650), (1370, 1741)],
    [(66, 662), (200, 662), (205, 998), (320, 1250), (350, 1440), (450, 1545), (600, 1690), (620, 1745), (410, 1664), (256, 1625), (66, 1606)],
]

def chemin(points):
    """Lignes douces (Catmull-Rom) ; les points marqués C restent des angles vifs."""
    pts = [(p[0], p[1]) for p in points]
    vif = [len(p) > 2 for p in points]
    morceaux, debut = [], 0
    for i in range(1, len(pts)):
        if vif[i] or i == len(pts) - 1:
            morceaux.append(pts[debut:i + 1]); debut = i
    d = f'M{pts[0][0]} {pts[0][1]}'
    for m in morceaux:
        if len(m) == 2:
            d += f'L{m[1][0]} {m[1][1]}'; continue
        for i in range(len(m) - 1):
            p0 = m[i - 1] if i > 0 else m[i]
            p1, p2 = m[i], m[i + 1]
            p3 = m[i + 2] if i + 2 < len(m) else m[i + 1]
            c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
            c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
            d += 'C' + ' '.join(f'{v:.0f}' for v in (*c1, *c2, *p2))
    return d

donnees = {
    'pistes': [{'zone': z, 'debut': a, 'duree': b, 'd': chemin(p)} for z, a, b, p in PISTES],
    'ronds': [{'x': x, 'y': y, 'debut': t} for (x, y), t in RONDS],
    'rayon': RAYON,
    'livre': [chemin(p) for p in LIVRE],
    'pages': ['M' + 'L'.join(f'{x} {y}' for x, y in p) + 'Z' for p in PAGES],
}
sortie = RACINE / 'lib/accueil/savoiria-traces.ts'
sortie.write_text('// Généré par scripts/logos/preparer-savoiria.py — logo SavoirIA redessiné en pistes (unités 2048 × 2048).\n'
                  'export const SAVOIRIA = ' + json.dumps(donnees, ensure_ascii=False, indent=1) + ' as const;\n')
print(len(PISTES), 'pistes,', len(RONDS), 'ronds,', len(LIVRE), 'lignes du livre')
