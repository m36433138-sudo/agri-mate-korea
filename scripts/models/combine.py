"""콤바인 전체 3D 모형을 만든다 (YH6115 · YH6140, src/assets/models/combine6115.glb.gz · combine6140.glb.gz).

실행:  v/bin/python scripts/models/combine.py <나올 파일.glb> [6140]   (v는 front_axle.py 머리말의 가상환경. 뒤에 6140을 붙이면 YH6140)
줄이기: yr8d.py 머리말과 같다.

근거
- 부품책 0CNP6-M05021(YH6115 · YH7115 본체 · 엔진 · 커터 · 어태치먼트)과 0CNP7 YH6140 / YH7140의 그림. 그림 하나에 조각 하나.
- 겉모습과 자리는 옆에서 찍은 실물 사진에서 재고(전장 · 전폭 · 전고와 크롤러 크기는 얀마가 밝힌 제원), 속은 분해된 기계 사진과 여러 부품이 같이 나오는 그림을 보고
  비율로 맞췄다. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- YH6140은 예취부 말고는 배치가 같다(부품번호로 두 책을 견줬다). 다른 것은 겉 커버뿐: 탱크 커버가 온통 희고 아래가 회색 경사판, 엔진실 커버에 위쪽 망이 하나 더 있다.
- 예취부는 자세한 모형(yh6115.py)을 부위마다 하나로 묶고 바깥에서 보이는 면만 남긴 것이다.

좌표: x 뒤, y 위, z 왼쪽 (yh6115.py와 같은 원점). 왼쪽에 탈곡부, 오른쪽에 캐빈 · 엔진 · 그레인탱크가 있다.
이름: 묶음_그림 번호. 그림 번호는 YH6115의 첫 번호이고 엔진 · 커터 · 어태치먼트는 앞에 E · K · A, YH6115에 없는 것은 b와 YH6140 번호 (src/lib/combineWhole3d.ts와 같아야 한다).
"""
import math
import os
import pickle
import sys

import cadquery as cq
import numpy as np

import yh6115 as head
from soup import *  # noqa: F403
from yh6115 import around, disc, flange, gon, hexbolt, loop, pill, ribs, sheet, slab, sprocket

NEW = "6140" in sys.argv[2:]
RED, REDD, WHITE, BLACK, FRAME = head.RED, head.REDD, head.WHITE, head.BLACK, head.FRAME
CASE, IRON, DARK, STEEL, BLADE = head.CASE, head.IRON, head.DARK, head.STEEL, head.BLADE
TINE, RUBBER, GOLD, LAMP, AMBER, CHAIN, GREY, PLATE = head.TINE, head.RUBBER, head.GOLD, head.LAMP, head.AMBER, head.CHAIN, head.GREY, head.PLATE
GLASS, MESHC, BODY, YELLOW, BLUE = (0.20, 0.27, 0.31), (0.33, 0.31, 0.28), (0.21, 0.225, 0.255), (0.88, 0.66, 0.12), (0.16, 0.30, 0.58)
WIRE, BRASS, HOT, SILVER = (0.16, 0.16, 0.17), (0.78, 0.62, 0.30), (0.62, 0.52, 0.42), (0.80, 0.82, 0.84)

mesh, nodes, made, bar_ = {}, [], {}, bar


def put(unit, *raws, fig=None):
    unit = "engine" if NEW and unit == "engparts" else unit   # YH6140은 엔진 책이 등록되어 있지 않아 엔진 한 묶음으로 둔다
    if NEW and unit == "binder":   # 어태치먼트 책도 없다
        return
    name = f"{unit}_{fig}" if fig else unit
    made[name] = made.get(name, 0) + 1
    if made[name] > 1:
        name = f"{name}-{made[name]}"
    mesh[name] = join(*raws)
    nodes.append((name, name, None))


def bar(a, b, w, h, color, up=(0, 1, 0)):
    """각관. up이 길이 방향과 나란하면 다른 쪽을 위로 본다."""
    d = np.asarray(b, float) - np.asarray(a, float)
    if np.linalg.norm(np.cross(d / np.linalg.norm(d), up)) < 0.05:
        up = (1, 0, 0) if abs(d[0]) < np.linalg.norm(d) * 0.7 else (0, 1, 0)
    return bar_(a, b, w, h, color, up)


def side(points, z0, z1, color):
    """옆에서 본 윤곽 (x, y)을 z0..z1 두께로."""
    return slab(points, min(z0, z1), max(z0, z1), color, "z")


def flat(points, y0, y1, color):
    """위에서 본 윤곽 (x, z)을 y0..y1 두께로."""
    return slab(points, y0, y1, color)


def front(points, x0, x1, color):
    """앞에서 본 윤곽 (z, y)을 x0..x1 두께로."""
    r = slab(points, 0, x1 - x0, color, "z")           # (z, y, x) → (x, y, z)
    return Raw(r.p[:, ::-1] + (x0, 0, 0), r.n[:, ::-1], r.c, r.t[:, ::-1])


def loft(rows, color, caps=True):
    """닫힌 단면들을 이은 모양. 단면마다 점 수가 같아야 한다. 바깥이 앞면이 되게 스스로 고친다."""
    g = np.array([[*r, r[0]] for r in rows], float)
    s = surf(g, lambda i, j: color)
    mid = np.array([np.mean(r, axis=0) for r in rows]).mean(0)
    a = s.p[s.t]
    vol = np.einsum("ij,ij->i", np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), a.mean(1) - mid).sum()
    if vol < 0:
        s = Raw(s.p, -s.n, s.c, s.t[:, ::-1])
    out = [s]
    if caps:
        for r, other in ((rows[0], rows[1]), (rows[-1], rows[-2])):
            p = np.asarray(r, float)
            n = np.cross(p[1] - p[0], p[2] - p[0]) + 1e-9
            for i in range(2, len(p) - 1):
                n = n + np.cross(p[i] - p[0], p[i + 1] - p[0])
            n /= np.linalg.norm(n)
            if n @ (p.mean(0) - np.mean(other, axis=0)) < 0:
                p, n = p[::-1], -n
            out.append(Raw(p, np.tile(n, (len(p), 1)), color, [(0, i, i + 1) for i in range(1, len(p) - 1)]))
    return join(out)


def belt(wheels, z, w=16, t=10, color=RUBBER, n=12):
    """바퀴들(x, y, 반지름)을 감은 벨트: 바깥 껍질."""
    pts = [(x + (r + t / 2) * math.cos(a), y + (r + t / 2) * math.sin(a)) for x, y, r in wheels for a in np.arange(n * 2) * math.pi / n]
    h = convex(pts)
    return join([bar((*a, z), (*b, z), w, t, color, np.cross((0, 0, 1), (*(np.asarray(b) - a), 0))) for a, b in zip(h, h[1:] + h[:1])])


def convex(points):
    p = sorted(set((round(x, 2), round(y, 2)) for x, y in points))
    half = []
    for row in (p, p[::-1]):
        h = []
        for q in row:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (q[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0]) <= 0:
                h.pop()
            h.append(q)
        half += h[:-1]
    return half


def pulley(x, y, r, z0, z1, color=IRON, grooves=1, hub=None, n=26, axis=(0, 0, 1), at=None):
    """벨트 풀리: 홈이 있는 바퀴와 허브."""
    w = (z1 - z0) / grooves
    prof = [(0, z0 + w * 0.12), (r * 0.8, z0 + w * 0.12), (r * 0.82, z0)]
    for i in range(grooves):
        a = z0 + w * i
        prof += [(r, a), (r, a + w * 0.12), (r * 0.9, a + w * 0.5), (r, a + w * 0.88)]
    prof += [(r, z1), (r * 0.82, z1), (r * 0.8, z1 - w * 0.12), (0, z1 - w * 0.12)]
    c = (x, y, 0) if at is None else at
    h = hub or max(16, r * 0.24)
    return join(spin(prof, color, c, axis, n), drum(h, z0 - 6, z1 + 8, STEEL, c, axis, 14))


def vloop(points, z, pitch, w, h, color, **k):
    """옆에서 본 길 (x, y)을 도는 체인."""
    return loop([(x, y) for x, y in points], -z, pitch, w, h, color, **k).turn((1, 0, 0), -90)


def screw(a, b, r, pitch, color, core=None, n=14, t=3):
    """오거: 축과 나사 날개."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ln = np.linalg.norm(b - a)
    d = (b - a) / ln
    u = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0)); u /= np.linalg.norm(u)
    v = np.cross(d, u)
    k = max(8, int(ln / pitch * n))
    core = core or r * 0.28
    th = np.arange(k + 1) * 2 * math.pi / n
    s = np.linspace(0, ln, k + 1)
    ring = np.cos(th)[:, None] * u + np.sin(th)[:, None] * v
    inner, outer = a + d * s[:, None] + ring * core * 0.9, a + d * s[:, None] + ring * r
    g = np.stack([inner, outer], 1)
    f = surf(g, lambda i, j: color)
    back = Raw(f.p + d * t, -f.n, f.c, f.t[:, ::-1])
    return join(sweep([a, b], core, STEEL, 10), f, back)


def shell(points, z0, z1, color, t=4):
    """옆에서 본 꺾인 선 (x, y)을 z0..z1로 민 얇은 판 (덮개, 홈통)."""
    return join([sheet([(*a, z0), (*b, z0), (*b, z1), (*a, z1)], color, t) for a, b in zip(points, points[1:])])


def nut(x, y, z, s=1, r=9, color=GOLD):
    return hexbolt((x, y, z), (0, 0, s), r, 8, color)


# ══ 예취부: 자세한 모형을 부위마다 하나로 ══════════════════════════════════
HEAD = {
    "hcover": "topcover sidecover lamps sidebox", "hdivider": "divider rdivider sideguide", "hpick": "pickl pickc pickr pickchain pickshaft pickcase pickspeed",
    "hframe": "frame topframe", "hcutter": "knifel knifer crankl crankr", "hdrive": "input icase tcase lcase rcase column leftlow lowdrive vertdrive rakedrive auxdrive",
    "hstar": "starl starcl starcr starr framel framecl framecr framer rakecase", "hlow": "lowr lowc lowl lowguide", "hupper": "upr upc upl guider guidec guidel holdguide", "htail": "vert vertguide aux auxframe link",
}


def keep(r, ok):
    """가운데가 ok인 삼각형만."""
    t = r.t[ok(r.p[r.t].mean(1))]
    used = np.unique(t)
    at = np.zeros(len(r.p), int); at[used] = np.arange(len(used))
    return Raw(r.p[used], r.n[used], r.c[used], at[t])


def bundle():
    """예취부 묶음들. 보이는 면을 고르는 데 오래 걸려서 MODEL_CACHE에 한 번 적어 두고 다시 쓴다."""
    memo = os.path.join(os.environ.get("MODEL_CACHE", ""), f"combine-head{'6140' if NEW else ''}.pkl")
    if os.environ.get("MODEL_CACHE") and os.path.exists(memo):
        return pickle.load(open(memo, "rb"))
    out = {}
    for key, units in HEAD.items():                    # 캐빈 바닥 위와 발판 속으로 들어가는 곳은 뺀다
        r = skin(join([r for name, r in head.mesh.items() if name.split("-")[0] in units.split()]), 4.5)
        out[key] = keep(r, lambda m: ~((m[:, 0] > 470) & (m[:, 2] < 40) & (m[:, 1] > 960)))
    if os.environ.get("MODEL_CACHE"):
        pickle.dump(out, open(memo, "wb"))
    return out


for key, r in bundle().items():
    put(key, r)

# ══ 캐빈 ══════════════════════════════════════════════════════════
R0, L0 = -1080.0, 40.0                                 # 캐빈의 오른쪽 · 왼쪽 벽
A0, A1, A2 = (178, 2540), (420, 1640), (372, 1040)     # 앞기둥: 위, 유리 아래 끝, 바닥
CURVE = [(1235, 1700), (1150, 1640), (1040, 1560), (960, 1420), (890, 1230), (862, 1080)]   # 엔진실 커버를 따라가는 뒤 아래 선


def roof(s, up, color, z0=R0 - 24, z1=L0 + 30, c=46):
    """(x, 위 y, 아래 y)들로 만든 지붕: 위 모서리를 깎았다."""
    return loft([[(x, lo, z0), (x, hi - c * k, z0), (x, hi, z0 + c * 1.6), (x, hi, z1 - c * 1.6), (x, hi - c * k, z1), (x, lo, z1)] for x, hi, lo, k in [(x, h + up, l, 1) for x, h, l in s]], color)


ROOF = [(20, 2606, 2590), (52, 2648, 2584), (150, 2664, 2566), (700, 2712, 2590), (1180, 2744, 2604), (1390, 2750, 2520), (1450, 2660, 2500), (1540, 2520, 2486)]
lamp = lambda z: [disc(64, -26, 18, BLACK, (40, 2560, z), (-1, -0.25, 0), 18), disc(52, 18, 24, LAMP, (40, 2560, z), (-1, -0.25, 0), 18)]
put("roof", roof(ROOF, 0, RED), *[q for z in (-900, -700, -340, -140) for q in lamp(z)], loft([[(x, y0, z0), (x, y1, z0), (x, y1, z1), (x, y0, z1)] for x, y0, y1, z0, z1 in ((44, 2500, 2590, -980, -60), (160, 2520, 2590, -1060, 20), (240, 2550, 2592, -1060, 20))], BLACK),
    *[bar((x, 2752 - (1390 - x) * 0.09, -760), (x + 4, 2752 - (1390 - x) * 0.09, -280), 26, 8, REDD) for x in (520, 900)], fig="297")
put("roof", block(170, 1330, 2500, 2590, R0 + 30, L0 - 30, PLATE, 20), block(300, 900, 2462, 2502, -900, -140, GREY, 18), *[block(x, x + 130, 2452, 2466, z, z + 90, DARK) for x in (360, 640) for z in (-820, -310)], disc(46, 2440, 2464, LAMP, (560, 0, -520), n=16), fig="298")


def post(a, b, z, w=54, d=60, color=BLACK):
    return bar((*a, z), (*b, z), w, d, color, (1, 0, 0) if abs(a[0] - b[0]) < abs(a[1] - b[1]) else (0, 1, 0))


fr = []
STEP = [(372, 1046), (850, 1046), (882, 1392), (1200, 1424)]   # 바닥은 앞이 낮고, 엔진 위(의자 밑)에서 한 단 높다
for z in (R0 + 27, L0 - 27):
    fr += [post(A0, A1, z, 50, 62), post(A1, A2, z, 50, 74), post((517, 2570), (520, 1070), z, 50, 60), post((1160, 2590), (1160, 1420), z, 54, 74), post((180, 2540), (1200, 2580), z, 50, 70), post((420, 1640), (520, 1660), z, 44, 50)]
    fr += [post(a, b, z, 50, 60) for a, b in zip(STEP, STEP[1:])]
fr += [bar((x, y, R0 + 10), (x, y, L0 - 10), 60, 60, BLACK) for x, y in ((178, 2545), (1160, 2560), (1160, 1720), (1170, 1424), (372, 1050), (425, 1630))]
fr += [sheet([(*a, R0 + 20), (*b, R0 + 20), (*b, L0 - 20), (*a, L0 - 20)], PLATE, 8) for a, b in zip(STEP, STEP[1:])]
fr += [side([(410, 1060), (520, 1060), (520, 1630), (440, 1630)], L0 - 14, L0 - 6, BLACK), side([(520, 1060), (840, 1060), (872, 1404), (1150, 1430), (1150, 1660), (520, 1640)], L0 - 12, L0 - 4, BLACK), *[bar((450, 1046, z), (450, 990, z), 60, 60, FRAME) for z in (-980, -80)]]
put("cabframe", *fr, fig="299")
put("cabframe", *[g for x, y in ((450, 946), (1200, 1330)) for z in (-980, -80) for g in (disc(54, y, y + 44, RUBBER, (x, 0, z), n=16, c=8), disc(66, y - 12, y, FRAME, (x, 0, z), n=16), disc(12, y - 26, y + 64, STEEL, (x, 0, z), n=8))], *[bar((x, y, -1040), (x, y, -20), 70, 26, FRAME) for x, y in ((450, 926), (1200, 1306))], fig="308")


def pane(points, z, color=GLASS, t=5):
    return side(points, z - t / 2, z + t / 2, color)


put("cabglass", pane([(555, 1690), (1130, 1690), (1130, 2520), (555, 2510)], L0 - 8), *[bar((*a, L0 - 3), (*b, L0 - 3), 12, 26, RUBBER, (1, 0, 0) if a[0] == b[0] else (0, 1, 0)) for a, b in (((550, 1690), (550, 2515)), ((1135, 1690), (1135, 2525)), ((840, 1690), (840, 2520)), ((550, 1690), (1135, 1690)), ((550, 2515), (1135, 2525)))],
    block(800, 830, 2030, 2110, L0 - 2, L0 + 14, BLACK, 4), pane([(250, 2500), (480, 2520), (480, 1690), (455, 1690)], L0 - 10), fig="301")
put("cabglass", block(1158, 1163, 1770, 2500, R0 + 60, -560, GLASS), block(1158, 1163, 1770, 2500, -520, L0 - 60, GLASS), block(1150, 1172, 1740, 2520, -556, -524, BLACK), *[block(1190, 1198, y, y + 250, R0 + 20, R0 + 180, PLATE) for y in (1760, 2020, 2280)], block(1168, 1176, 1460, 1690, -900, -140, PLATE), fig="302")
gl = [(160, 2520), (398, 1650)]
put("cabglass", loft([[(x - 0, y, z) for x, y, z in ((p[0] + 26 * abs(z) , p[1], R0 + 30 + (L0 - R0 - 60) * (z + 1) / 2) for z in np.linspace(-1, 1, 9))] + [(p[0] + 26 * abs(z) + 6, p[1], R0 + 30 + (L0 - R0 - 60) * (z + 1) / 2) for z in np.linspace(1, -1, 9)] for p in gl], GLASS),
    pane([(250, 2500), (480, 2520), (480, 1690), (455, 1690)], R0 + 10), sweep([(300, 1668, -560), (250, 1980, -500)], 9, BLACK, 7), bar((250, 1700, -250), (195, 2240, -430), 10, 22, BLACK), fig="303")

door = [(548, 2545), (1128, 2560), (1128, 1650), (1010, 1540), (935, 1400), (865, 1180), (838, 1090), (548, 1090)]
dc = np.mean(door, axis=0)
inset = lambda k: [tuple(dc + (np.asarray(p) - dc) * k) for p in door]
df = [bar((*a, R0 - 4), (*b, R0 - 4), 34, 46, BLACK, np.cross((0, 0, 1), (*(np.asarray(b) - a), 0))) for a, b in zip(inset(0.965), inset(0.965)[1:] + inset(0.965)[:1])]
put("cabdoor", *df, bar((548, 1790, R0 - 4), (1128, 1800, R0 - 4), 34, 60, BLACK), *[block(1090, 1190, y - 26, y + 26, R0 - 34, R0 - 14, BLACK, 5) for y in (2440, 1950)], bar((900, 2560, R0 - 22), (1140, 2520, R0 - 22), 12, 16, STEEL), fig="315")
put("cabdoor", *[bar((*a, R0 + 20), (*b, R0 + 20), 12, 16, RUBBER, np.cross((0, 0, 1), (*(np.asarray(b) - a), 0))) for a, b in zip(inset(0.92), inset(0.92)[1:] + inset(0.92)[:1])], fig="316")
put("cabdoor", pane([(580, 1826), (1100, 1826), (1100, 2526), (580, 2514)], R0 - 14), pane([(580, 1124), (822, 1124), (912, 1390), (990, 1550), (1090, 1650), (1090, 1764), (580, 1764)], R0 - 14), *[sweep([(1020, 2010, R0 - 26), (1020, 2010, R0 - 60), (880, 2010, R0 - 60)], 8, BLACK, 7)], fig="317")
put("cabdoor", block(590, 690, 1560, 1780, R0 - 30, R0 - 16, BLACK, 6), tube([(640, 1750, R0 - 30), (640, 1750, R0 - 66), (640, 1590, R0 - 66), (640, 1590, R0 - 30)], 13, SILVER, 20, 10), block(600, 670, 1580, 1760, R0 + 20, R0 + 60, DARK, 6), fig="318")

put("cabtrim", loft([[(x0, y, R0 + 6), (x0 - 40, y, R0 + 160), (x0 - 62, y, -520), (x0 - 40, y, L0 - 160), (x0, y, L0 - 4), (x0 + 30, y, L0 - 4), (x0 + 30, y, R0 + 6)] for x0, y in ((330, 990), (352, 1240), (404, 1610), (410, 1636))], BLACK), side([(330, 1090), (520, 1090), (520, 640), (420, 620), (330, 760)], R0 - 6, R0 + 34, BLACK),
    side([(430, 1100), (520, 1100), (520, 1640), (430, 1640)], R0 - 6, R0 + 20, BLACK), bar((540, 1046, R0 - 8), (430, 1046, R0 - 8), 20, 90, BLACK), block(300, 312, 1400, 1450, -580, -460, SILVER, 4), block(470, 500, 1010, 1040, R0 - 12, R0 - 4, AMBER), fig="304")
put("cabtrim", block(1196, 1206, 1440, 1700, R0 + 100, L0 - 60, PLATE), side([(560, 1060), (840, 1060), (900, 1300), (1000, 1520), (1120, 1650), (1120, 1700), (560, 1100)], R0 + 34, R0 + 40, PLATE), block(560, 1140, 2470, 2482, -1000, -920, PLATE), fig="305")
put("cabtrim", *[block(1206, 1218, 1440, 2540, z, z + 40, RUBBER) for z in (R0 + 16, L0 - 60)], block(1206, 1218, 2500, 2540, R0 + 16, L0 - 20, RUBBER), fig="306")
put("cabtrim", *[disc(62, 2430, 2452, DARK, (1010, 0, z), n=18, c=6) for z in (-900, -160)], block(960, 1090, 2380, 2440, -620, -430, DARK, 6), block(954, 962, 2392, 2428, -610, -440, GREY), sweep([(1180, 2560, L0 - 40), (1240, 3000, L0 - 20)], 4, BLACK, 6), fig="307")
put("cabtrim", bar((505, 1700, L0 - 60), (520, 1960, L0 - 90), 60, 26, DARK), block(490, 530, 1800, 1930, L0 - 120, L0 - 96, GREY, 5), fig="330")
put("cabtrim", bar((1120, 1700, R0 + 66), (1120, 2150, R0 + 66), 40, 12, DARK), disc(22, 0, 8, GREY, (1096, 1900, R0 + 66), (-1, 0, 0), 14), fig="332")

mir = lambda c, s: loft([[(c[0] + dx, c[1] + a * 165 * k, c[2] + b * 96 * k) for a, b in ((-1, -0.8), (-0.86, -1), (0.86, -1), (1, -0.8), (1, 0.8), (0.86, 1), (-0.86, 1), (-1, 0.8))] for dx, k in ((-34, 0.7), (-20, 0.96), (14, 1))], BLACK)
put("mirror", mir((210, 1990, R0 - 210), 1), sheet([(226, 1845, R0 - 292), (226, 2135, R0 - 292), (226, 2135, R0 - 128), (226, 1845, R0 - 128)], SILVER), tube([(300, 2420, R0), (250, 2430, R0 - 200), (205, 2300, R0 - 210), (205, 1840, R0 - 210)], 11, BLACK, 60, 8),
    mir((-60, 1560, 720), 1), sheet([(-44, 1415, 638), (-44, 1705, 638), (-44, 1705, 802), (-44, 1415, 802)], SILVER), tube([(60, 1270, 640), (-70, 1300, 700), (-78, 1560, 720)], 12, BLACK, 60, 8), fig="296")
put("mirror", block(560, 760, 730, 900, -300, -120, TINE, 20), disc(34, 900, 926, DARK, (610, 0, -210), n=14), hose([(700, 890, -150), (720, 960, -60), (640, 1010, -40)], 6, RUBBER, 12, 6, 16), fig="300")

# ══ 크롤러 · 섀시 ═════════════════════════════════════════════════════
TZ, TW = 575.0, 500.0                                  # 크롤러 가운데 · 너비
FS, RI = (1000.0, 372.0, 186.0), (2830.0, 292.0, 172.0)   # 스프로킷(앞), 아이들러(뒤)
RX = [1190, 1390, 1650, 1850, 2050, 2250, 2480, 2660]  # 트랙롤러 8개 (둘씩 이퀄라이저에)
RY = 142.0
track = head.smooth(convex([(FS[0] + FS[2] * math.cos(a), FS[1] + FS[2] * math.sin(a)) for a in np.linspace(0, 6.28, 40)] + [(RI[0] + RI[2] * math.cos(a), RI[1] + RI[2] * math.sin(a)) for a in np.linspace(0, 6.28, 40)]
                           + [(RX[0] + 90 * math.cos(a), RY + 90 * math.sin(a)) for a in np.linspace(3.2, 4.8, 9)] + [(RX[-1] + 90 * math.cos(a), RY + 90 * math.sin(a)) for a in np.linspace(4.6, 6.2, 9)]), 92)
tr = []
mid = track.mean(0)
for i, a in enumerate(track):
    b = track[(i + 1) % len(track)]
    d = (b - a) / np.linalg.norm(b - a)
    n = np.array((-d[1], d[0]))
    n = n if n @ (a - mid) > 0 else -n
    up = (*n, 0)
    p, q = np.array((*(a + n * 14), TZ)), np.array((*(b + n * 14), TZ))
    tr.append(bar(p, q, TW, 26, RUBBER, up))
    m = (p + q) / 2
    tr += [bar(m + np.array((*n, 0)) * 32 - np.array((*d, 0)) * 17 + (0, 0, s * TW / 4 + s * 4), m + np.array((*n, 0)) * 32 + np.array((*d, 0)) * 17 + (0, 0, s * TW / 4 + s * 4), TW / 2 - 8, 40, RUBBER, up) for s in ((1,) if i % 2 else (-1,))]
    tr.append(bar(m + np.array((*n, 0)) * 26 - np.array((*d, 0)) * 14, m + np.array((*n, 0)) * 26 + np.array((*d, 0)) * 14, TW, 22, RUBBER, up))
    tr += [bar(m - np.array((*n, 0)) * 26 - np.array((*d, 0)) * 16 + (0, 0, s * 40), m - np.array((*n, 0)) * 26 + np.array((*d, 0)) * 16 + (0, 0, s * 40), 26, 30, RUBBER, up) for s in (-1, 1)]
put("crawler", both(*tr), fig="289")

teeth = [(q * math.cos(a), q * math.sin(a)) for i in range(11) for a, q in ((2 * math.pi * (i + k) / 11, FS[2] * f) for k, f in ((-0.34, 0.8), (-0.16, 0.99), (0.16, 0.99), (0.34, 0.8)))]
sp = [side([(FS[0] + x, FS[1] + y) for x, y in teeth], TZ - 17, TZ + 17, IRON), drum(92, TZ - 40, TZ + 34, DARK, (*FS[:2], 0), n=24, c=8), drum(46, TZ + 34, TZ + 74, STEEL, (*FS[:2], 0), n=6)]
sp += [nut(FS[0] + 72 * math.cos(a), FS[1] + 72 * math.sin(a), TZ + 34, 1, 11) for a in np.arange(8) * math.pi / 4]
put("wheels", both(*sp), fig="287")


def roller(x, y, r, z0, z1, color=IRON, n=22):
    """가운데가 파인 바퀴 한 쌍."""
    m, w = (z0 + z1) / 2, (z1 - z0) * 0.26
    c = (x, y, 0)
    return join(spin([(0, z0 + 16), (r * 0.45, z0 + 16), (r * 0.72, z0 + 6), (r * 0.86, z0), (r, z0), (r, z0 + w), (r * 0.5, z0 + w + 14), (r * 0.5, z1 - w - 14), (r, z1 - w), (r, z1), (r * 0.86, z1), (r * 0.72, z1 - 6), (r * 0.45, z1 - 16), (0, z1 - 16)], color, c, n=n), drum(r * 0.3, z1 - 16, z1 + 6, STEEL, c, n=12))


put("wheels", both(roller(RI[0], RI[1], RI[2], TZ - 105, TZ + 105, IRON, 28), *[bar((RI[0], RI[1], TZ + s * 128), (2480, 330, TZ + s * 128), 16, 90, FRAME) for s in (-1, 1)], bar((2470, 330, TZ), (2700, 312, TZ), 90, 80, FRAME), drum(24, TZ - 140, TZ + 140, STEEL, (*RI[:2], 0), n=12)), fig="283")
put("wheels", both(*[roller(x, RY, 88, TZ - 100, TZ + 100) for x in (RX[0], RX[-1])]), fig="284")
put("wheels", both(*[roller(x, RY, 88, TZ - 100, TZ + 100) for x in RX[1:-1]], *[g for a, b in ((1, 2), (3, 4), (5, 6)) for g in (side([(RX[a] - 40, RY + 18), (RX[a] - 30, RY - 26), (RX[b] + 30, RY - 26), (RX[b] + 40, RY + 18), ((RX[a] + RX[b]) / 2 + 50, RY + 96), ((RX[a] + RX[b]) / 2 - 50, RY + 96)], TZ - 30, TZ + 30, FRAME), drum(26, TZ - 60, TZ + 60, STEEL, ((RX[a] + RX[b]) / 2, RY + 66, 0), n=12))]), fig="285")
put("wheels", both(*[roller(x, 420, 58, TZ - 70, TZ + 70, IRON, 18) for x in (1560, 2230)], *[bar((x, 420, 300), (x, 420, TZ - 60), 40, 40, FRAME) for x in (1560, 2230)]), fig="288")
put("wheels", both(*[side([(x - 190 * s, 262), (x - 150 * s, 206), (x + 60 * s, 214), (x + 160 * s, 262), (x + 120 * s, 286), (x - 120 * s, 292)], TZ - 26, TZ + 26, BLACK) for x, s in ((1330, 1), (2560, -1))]), fig="286")
put("trackframe", both(bar((1150, 300, TZ), (2530, 300, TZ), 110, 130, FRAME), side([(1060, 372), (1080, 300), (1200, 236), (1330, 240), (1330, 366), (1180, 420)], TZ - 40, TZ + 40, FRAME), bar((2400, 330, TZ), (2560, 330, TZ), 130, 116, DARK), *[disc(34, TZ - 70, TZ + 70, STEEL, (x, 262, 0), (0, 0, 1), 14) for x in (1520, 1950, 2365)],
                       *[bar((x, 340, 330), (x, 340, TZ - 40), 90, 60, FRAME) for x in (1300, 2350)]), fig="281")
arm = lambda x, s: join(disc(48, 255, 360, FRAME, (x, 470, 0), (0, 0, 1), 18), side([(x - 30, 430), (x + 30, 510), (x + 150 * s, 420), (x + 160 * s, 340), (x + 110 * s, 330)], 280, 330, FRAME), drum(24, -200, 300, STEEL, (x, 470, 0), n=14))
put("swing", both(arm(1300, 1), arm(2350, 1), *[side([(x - 34, 480), (x + 34, 480), (x + 24, 640), (x - 24, 640)], 196, 226, IRON) for x in (1300, 2350)]), fig="290")


def cylinder(a, b, r, color=BLACK, rod=0.42, k=0.6):
    """유압 실린더: 통과 봉, 양 끝 고리."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    m = a + (b - a) * k
    s = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (0, 0, 1)); s /= np.linalg.norm(s)
    return join(sweep([a + d * r * 0.6, m], r, color, 16), sweep([m - d * 14, m], r * 1.14, color, 16), sweep([m, b - d * r * 0.6], r * rod, SILVER, 12), *[drum(r * 0.72, -r * 0.7, r * 0.7, color, p, s, 14) for p in (a, b)], sweep([a + d * r * 1.6 + s * r, a + d * r * 1.6 + s * r * 1.7], r * 0.3, BRASS, 8))


put("swing", both(cylinder((1330, 610, 211), (1700, 600, 211), 36), cylinder((2380, 610, 211), (2750, 600, 211), 36), *[block(x - 30, x + 30, 560, 640, 180, 244, FRAME) for x in (1730, 2780)]), fig="291")

ch = [bar((470, 600, s * 270), (3470, 600, s * 270), 60, 90, FRAME) for s in (-1, 1)] + [bar((1180, 610, z), (3470, 610, z), 50, 60, FRAME) for z in (-1040, 1000)]
ch += [bar((x, 604, -1040), (x, 604, 1000), 60, 60, FRAME) for x in (1200, 1500, 1900, 2300, 2700, 3100, 3440)] + [bar((x, 600, -1040), (x, 600, 280), 70, 70, FRAME) for x in (480, 860)] + [bar((480, 600, -1040), (1200, 600, -1040), 60, 60, FRAME)]
ch += [side([(700, 560), (700, 760), (780, 980), (900, 1010), (960, 940), (900, 760), (1000, 640), (1000, 560)], z, z + 16, FRAME) for z in (-720, -560, 316)] + [bar((x, 480, s * 270), (x, 560, s * 270), 120, 90, FRAME) for x in (1300, 2350) for s in (-1, 1)]
ch += [flat([(1220, -1020), (1880, -1020), (1880, -300), (1220, -300)], 636, 642, FRAME), bar((3480, 600, -1040), (3480, 600, 1000), 30, 110, FRAME)]
put("chassis", *ch, fig="275")
put("chassis", *[sheet([(860, 560, s * 290), (860, 540, s * 1010), (3100, 540, s * 1010), (3100, 560, s * 290)], RUBBER, 6) for s in (-1, 1)], *[bar((x, 552, s * 300), (x, 540, s * 1010), 40, 10, FRAME) for x in (1100, 1900, 2700) for s in (-1, 1)], bar((3130, 560, -1030), (3130, 420, -1030), 10, 60, RUBBER), fig="279")
put("chassis", *[bar((940, 540, s * 250), (1060, 540, s * 250), 90, 110, IRON) for s in (-1, 1)], *[disc(74, s * 206, s * 294, IRON, (1000, 372, 0), (0, 0, 1), 20) if s > 0 else disc(74, -294, -206, IRON, (1000, 372, 0), (0, 0, 1), 20) for s in (1, -1)], *[nut(1000 + dx, 470, s * 300, s, 12) for dx in (-50, 50) for s in (-1, 1)], fig="280")
po = [bar((1235, 640, z), (1235, 1980, z), 70, 70, FRAME) for z in (8,)] + [bar((3440, 640, 0), (3440, 2060, 0), 80, 80, FRAME), bar((1235, 1960, 10), (3440, 2040, 0), 60, 70, FRAME), bar((1240, 640, -1030), (1240, 1000, -1030), 50, 60, FRAME)]
po += [bar((1240, 1960, 0), (1240, 1960, -980), 50, 60, FRAME), bar((1240, 1960, -980), (1240, 1720, -1010), 50, 50, FRAME), *[tube([(1300, 1960, -120), (1300, 2060, -160), (1300, 2060, -720), (1300, 1960, -760)], 16, FRAME, 60, 8)], side([(1190, 1500), (1280, 1500), (1280, 1620), (1190, 1620)], -20, -12, FRAME)]
put("bodyframe", *po, fig="294")

# ══ 겉 커버: 엔진실, 그레인탱크, 왼쪽 옆 ═════════════════════════════════════
SC = (1326.0, 1220.0) if not NEW else (1390.0, 1150.0)  # 회전스크린 가운데
SR = 366.0
if NEW:
    EC = [(1840, 640), (1840, 1930), (1290, 1930), (1190, 1720), (1040, 1430), (930, 1180), (905, 1000), (980, 760), (1100, 660), (1240, 640)]
else:
    EC = [(1800, 650), (1800, 1440), (1735, 1500), (1500, 1712), (1270, 1720), (1140, 1690), (1030, 1590), (950, 1430), (880, 1200), (846, 1040), (846, 716)]


def rim(points, z, h, color, top=0.0):
    """겉 커버: 윤곽을 안으로 조금 들인 볼록한 판 (바깥이 오른쪽)."""
    p = np.asarray(points, float); c = p.mean(0)
    k = lambda f: [(*(c + (q - c) * f), 0) for q in p]
    rows = [[(x, y, z + dz) for x, y, _ in k(f)] for f, dz in ((1, h), (1, h * 0.3), (0.975, 0))]
    return loft(rows, color, False), rows[-1]


def disc_hole(points, z, c, r, color, n=40):
    """바깥 윤곽과 둥근 구멍 사이를 채운 판 (오른쪽을 본다)."""
    p = [np.asarray(q[:2], float) for q in points]
    ring = []
    for i in range(n):                                 # 각도마다 바깥 윤곽과 만나는 곳
        a = 2 * math.pi * i / n
        d = np.array((math.cos(a), math.sin(a)))
        best = None
        for u, v in zip(p, p[1:] + p[:1]):
            m = np.array([d, u - v]).T
            if abs(np.linalg.det(m)) < 1e-9:
                continue
            t, s = np.linalg.solve(m, u - c)
            if t > 0 and -1e-6 <= s <= 1 + 1e-6:
                best = max(best or 0, t)
        ring.append((c + d * r, c + d * best))
    for q in p:                                        # 모서리가 잘리지 않게
        a = math.atan2(*(q - c)[::-1]) % (2 * math.pi)
        ring.append((c + (q - c) / np.linalg.norm(q - c) * r, q))
    ring.sort(key=lambda x: math.atan2(*(x[0] - c)[::-1]) % (2 * math.pi))
    out = []
    for (a, b), (e, f) in zip(ring, ring[1:] + ring[:1]):
        out.append(sheet([(*a, z), (*b, z), (*f, z), (*e, z)], color, 5))
    return join(out)


ec, edge = rim(EC, -1100, 34, WHITE)
lowred = [] if NEW else [side([(1800, 640), (1800, 780), (846, 712), (846, 640)], -1112, -1096, RED), bar((1700, 700, -1113), (1520, 692, -1113), 3, 24, YELLOW, (0, 1, 0))]
window = [side([(1720, 1880), (1330, 1880), (1140, 1560), (1190, 1530), (1390, 1560), (1600, 1500), (1700, 1430)], -1108, -1100, MESHC)] if NEW else []
put("enginecover", ec, disc_hole(edge, -1100, np.array(SC), SR + 8, WHITE), spin([(SR + 10, -1112), (SR + 26, -1106), (SR + 26, -1098), (SR + 6, -1092), (SR + 10, -1112)], WHITE, (*SC, 0), n=44, soft=True), *lowred, *window,
    side([(1240, 700), (1230, 1880), (1290, 1880), (1300, 700)], -1066, -1050, PLATE), *[bar((1810, y, -1060), (1810, y, -1010), 40, 60, FRAME) for y in (900, 1300)], fig="295")

if NEW:
    TOPL = [(3440, 2100), (2200, 2330), (1880, 2380), (1240, 2420)]
    SKIN = [(3440, 880), (3440, 2100), (2200, 2330), (1880, 2380), (1852, 2380), (1852, 880)]
    tc = [side(SKIN, -1106, -1090, WHITE), loft([[(x, y, -1098), (x, y + 60, -1060), (x, y + 60, -1040), (x, y - 10, -1040)] for x, y in TOPL[:3]], WHITE), side([(1836, 1945), (1836, 2390), (1420, 2430), (1270, 1945)], -1106, -1090, WHITE), side([(1750, 2010), (1750, 2310), (1500, 2330), (1380, 2010)], -1110, -1104, (0.62, 0.52, 0.38)),
          sheet([(3420, 880, -1100), (1860, 880, -1100), (1860, 640, -960), (3340, 640, -960)], GREY, 5), *[sheet([(x, 868, -1100), (x + 40, 868, -1100), (x + 40, 660, -978), (x, 660, -978)], (0.6, 0.62, 0.64), 16) for x in (2100, 2700, 3100)], *[tube([(x, 800, -1066), (x, 790, -1100), (x + 130, 720, -1056), (x + 130, 730, -1020)], 8, SILVER, 20, 8) for x in (2160,)],
          bar((3420, 1240, -1108), (1860, 1240, -1108), 4, 10, GREY), block(2080, 2200, 1340, 1480, -1112, -1104, DARK, 3), side([(1990, 2010), (1880, 2010), (1880, 2050), (1990, 2050)], -1122, -1104, RED)]
else:
    band = [(3403, 2086), (3403, 2372), (3000, 2524), (2790, 2612), (2180, 2604), (1700, 2562), (1352, 2486), (1352, 2282)]
    skinp = [(3503, 1472), (3433, 2086), (1352, 2282), (1352, 1770), (1500, 1735), (1760, 1505), (1845, 1420), (1845, 1312)]
    lowp = [(3503, 1420), (1845, 1262), (1845, 760), (3440, 872)]
    tc = [side(band, -1102, -1088, RED), loft([[(x, y - 6, -1096), (x, y + 6, -1070), (x, y + 6, -1040), (x, y - 14, -1040)] for x, y in band[1:7]], RED), side(skinp, -1104, -1090, WHITE), side(lowp, -1104, -1090, WHITE), side([(3500, 1470), (3500, 1422), (1845, 1264), (1845, 1310)], -1098, -1088, GREY),
          side([(3440, 868), (1845, 756), (1845, 640), (3420, 640)], -1106, -1090, RED), block(2050, 2180, 1450, 1590, -1108, -1102, DARK, 3), *[block(x, x + 100, 1090, 1150, -1108, -1102, GREY, 4) for x in (2130, 3010)], *[block(x + 14, x + 86, 1100, 1128, -1110, -1106, DARK) for x in (2130, 3010)]]
put("tankcover", *tc, fig="346")
put("tankcover", side([(3448, 700), (3448, 2050), (3520, 1960), (3540, 1300), (3500, 700)], -1096, -1080, WHITE), front([(-1080, 900), (-1080, 2060), (-820, 2060), (-700, 1700), (-640, 1000), (-760, 900)], 3462, 3474, WHITE), block(3470, 3520, 1720, 2060, 20, 130, RED, 8), block(3520, 3530, 1760, 2030, 40, 110, AMBER, 3),
    *[bar((3478, y, -1070), (3478, y, -700), 50, 14, SILVER) for y in (1080, 1640)], block(3476, 3500, 1200, 1300, -1000, -860, DARK, 5), fig="353")

# 왼쪽 옆: 흰 커버(위)와 빨간 커버(아래)
LZ = 1040.0
upc = [(1230, 1330), (1290, 1236), (1410, 1130), (1500, 1120), (3280, 1480), (3330, 1560), (3330, 1880), (3260, 1910), (1660, 1640), (1420, 1560), (1290, 1450)]
c0 = np.mean(upc, axis=0)
lc = [loft([[(*(c0 + (np.asarray(q) - c0) * f), z) for q in upc] for f, z in ((1, LZ - 60), (1, LZ - 14), (0.972, LZ + 6), (0.93, LZ + 12))], WHITE), *[block(x, x + 76, y, y + 66, LZ + 8, LZ + 18, GREY, 4) for x, y in ((1420, 1330), (1830, 1420), (1900, 1520), (2870, 1650))], bar((1860, 1240, LZ + 13), (1840, 1660, LZ + 13), 8, 4, GREY, (0, 0, 1))]
if NEW:
    lc += [bar((x, 1360 + (x - 2000) * 0.2, LZ + 14), (x + 60, 1700 + (x - 2000) * 0.16, LZ + 14), 26, 10, WHITE, (0, 0, 1)) for x in (2060, 2280, 2500, 2720, 2940)]
lc += [side([(1250, 1200), (1340, 700), (3330, 700), (3330, 1470), (1510, 1100), (1400, 1112)], LZ - 34, LZ - 18, RED), side([(2260, 720), (2268, 720), (2268, 1240), (2260, 1240)], LZ - 18, LZ - 14, REDD), *[side([(x, 900), (x + 220, 900), (x + 220, 1090 + d), (x, 1040 + d)], LZ - 18, LZ - 14, REDD) for x, d in ((1860, 0), (2360, 90))],
       disc(26, LZ - 18, LZ - 8, STEEL, (3230, 1330, 0), (0, 0, 1), 16), bar((1330, 684, LZ + 10), (3380, 684, LZ + 10), 40, 40, BLACK), *[bar((x, 684, LZ - 60), (x, 684, LZ + 10), 40, 30, BLACK) for x in (1400, 2300, 3300)]]
put("leftcover", *lc, fig="152")
put("leftcover", bar((1290, 690, 985), (1290, 1290, 985), 40, 60, FRAME), bar((3350, 690, 985), (3350, 1880, 985), 40, 70, FRAME), side([(2220, 700), (2300, 700), (2290, 1260), (2240, 1260)], 960, 976, FRAME), bar((1300, 1180, 985), (3350, 1560, 985), 26, 40, FRAME), fig="151")

# ══ 탈곡부 ═══════════════════════════════════════════════════════
HOLE = (0.055, 0.06, 0.07)
DY, DZ, DR = 1560.0, 480.0, 214.0                      # 탈곡통 축(앞뒤로 누운) 높이 · 자리 · 반지름
ZL, ZR = 930.0, 62.0                                   # 탈곡부 왼쪽 · 오른쪽 벽
yc = lambda x: 1250 + (x - 1250) * 0.182               # 피드체인이 올라가는 선
arcz = lambda r, a, b, n=14: [(DZ + r * math.cos(math.radians(t)), DY + r * math.sin(math.radians(t))) for t in np.linspace(a, b, n)]   # (z, y)
ax = lambda r, x0, x1, color, y=DY, z=DZ, n=30, c=0.0: drum(r, x0, x1, color, (0, y, z), (1, 0, 0), n, c)

lb = [side([(1252, 650), (1252, 1240), (3350, 1240), (3350, 900), (2900, 650)], ZL - 6, ZL, BODY), side([(1252, 650), (1252, 1240), (3350, 1240), (3350, 900), (2900, 650)], ZR - 6, ZR, BODY)]
lb += [drum(r, s * -3, s * 3, HOLE, (x, y, z), (0, 0, 1), 26) for x, y, r in ((1560, 850, 150), (2130, 800, 105), (1950, 760, 60), (2560, 790, 60)) for z, s in ((ZL + 1, 1),)]
lb += [side(gon((1450, 1010), 150, 4), ZR - 9, ZR - 5, HOLE), *[disc(66, -4, 0, HOLE, (x, 800, ZR - 5), (0, 0, 1), 20) for x in (1950, 2280, 2560)], *[disc(82, -7, -3, IRON, (x, 800, ZR - 2), (0, 0, 1), 20) for x in (1950, 2280, 2560)]]
lb += [bar((x, 645, z), (x, 1245, z), 46, 60, BODY) for x in (1275, 2330, 3325) for z in (ZL - 26, ZR + 22)] + [bar((1252, y, z), (3350, y, z), 30, 26, BODY) for y in (656, 1236) for z in (ZL - 16, ZR + 12)]
lb += [sheet([(1300, 700, ZR + 4), (1300, 700, ZL - 8), (1720, 1040, ZL - 8), (1720, 1040, ZR + 4)], BODY), sheet([(2060, 740, ZR + 4), (2060, 740, ZL - 8), (2380, 880, ZL - 8), (2380, 880, ZR + 4)], BODY), sheet([(2620, 750, ZR + 4), (2620, 750, ZL - 8), (3100, 980, ZL - 8), (3100, 980, ZR + 4)], BODY)]
put("threshbody", *lb, fig="130")
plate_f = [(150, 1240), (90, 1500), (110, 1700), (260, 1850), (430, 1880), (640, 1840), (760, 1700), (790, 1560), (820, 1330), (820, 1240)]
ub = [front(plate_f, 1300, 1312, BODY), front([(80, 1240), (80, 1850), (820, 1850), (880, 1700), (880, 1240)], 2596, 2608, BODY), side([(1312, 1240), (1312, 1850), (2596, 1850), (2596, 1240)], ZR - 6, ZR, BODY)]
ub += [bar((1312, 1846, ZR + 30), (2700, 1846, ZR + 30), 60, 50, BODY), bar((1312, 1262, 850), (2700, 1262, 850), 60, 40, BODY), bar((1312, 1262, ZR + 24), (2700, 1262, ZR + 24), 50, 40, BODY), drum(74, -4, 4, HOLE, (1300, DY, DZ), (1, 0, 0), 24), bar((1330, 1850, 420), (1330, 1940, 420), 70, 60, BODY)]
ub += [bar((x, *arcz(268, t, t)[0][::-1]), (x, *arcz(268, t + 15, t + 15)[0][::-1]), 34, 14, BODY, (1, 0, 0)) for x in (1330, 2570) for t in range(-190, 5, 15)]
put("threshbody", *ub, fig="131")
put("threshbody", bar((1262, 1240, 880), (1262, 700, 960), 50, 60, FRAME), bar((1262, 1240, 880), (1262, 1240, 560), 44, 50, FRAME), flange((1262, 690, 965), (0, 1, 0), 110, 12, FRAME, (1, 0, 0)), side([(1240, 1200), (1400, 1240), (1400, 1262), (1240, 1262)], 830, 842, FRAME), fig="132")
put("threshbody", *[sheet(q, BODY, 5) for q in ([(2610, 1850, ZR), (3050, 1910, ZR), (3050, 1600, ZR), (2610, 1500, ZR)], [(2610, 1850, 860), (3050, 1910, 780), (3050, 1640, 780), (2610, 1500, 860)], [(2610, 1500, ZR), (3050, 1600, ZR), (3050, 1640, 780), (2610, 1500, 860)], [(3050, 1910, ZR), (3050, 1600, ZR), (3050, 1640, 780), (3050, 1910, 780)])], fig="133")
put("threshbody", *[sheet(q, BODY, 5) for q in ([(3100, 980, ZR + 6), (3100, 980, ZL - 10), (3440, 760, ZL - 10), (3440, 760, ZR + 6)], [(3356, 660, ZR + 6), (3356, 1500, ZR + 6), (3356, 1500, 500), (3356, 1240, 640), (3356, 660, 640)])], bar((3350, 660, ZL - 10), (3350, 1600, ZL - 10), 44, 40, BODY), fig="134")
put("threshbody", bar((3370, 1240, ZR + 10), (3370, 1920, ZR + 10), 60, 70, FRAME), bar((3370, 1900, ZR), (3370, 1900, ZL), 60, 60, FRAME), side([(2700, 1240), (2700, 1500), (3340, 1500), (3340, 1240)], ZR - 6, ZR, BODY), block(3090, 3250, 1300, 1440, ZR - 24, ZR - 8, PLATE, 4), bar((2660, 1880, ZL - 30), (3370, 1900, ZL - 30), 40, 50, FRAME), fig="135")
put("threshbody", *[block(x, x + 170, 1390, 1500, ZR - 62, ZR - 8, BLACK, 8) for x in (2100, 2380)], *[block(x + 40, x + 130, 1370, 1392, ZR - 50, ZR - 20, GREY, 3) for x in (2100, 2380)], fig="136")
put("threshbody", *[flange((x, 650, z), (0, 1, 0), 90, 14, IRON, (1, 0, 0)) for x in (1275, 2330, 3325) for z in (ZL - 26, ZR + 22)], bar((3420, 650, 840), (3420, 1000, 840), 60, 60, FRAME), fig="129")
scr = [sweep([(x0, *arcz(250, t, t)[0][::-1]), (x1, *arcz(250, t, t)[0][::-1])], 5, GOLD, 6) for t in range(-184, 6, 9) for x0, x1 in ((1330, 2570),)]
scr += [sweep([(x, y, z) for z, y in arcz(250, -186, 4, 16)], 7, GOLD, 6) for x in np.linspace(1335, 2565, 15)]
put("threshbody", *scr, fig="140")
arc_ = lambda x0, x1, r0, r1, a, b, color, n=8: join(*[sheet([(x0, *arcz(r0, t, t)[0][::-1]), (x1, *arcz(r1, t, t)[0][::-1]), (x1, *arcz(r1, t2, t2)[0][::-1]), (x0, *arcz(r0, t2, t2)[0][::-1])], color, 4) for t, t2 in zip(np.linspace(a, b, n + 1), np.linspace(a, b, n + 1)[1:])])
put("threshbody", arc_(1180, 1298, 330, 262, -120, 0, STEEL), fig="141")
put("threshbody", sheet([(1190, 1560, 850), (1296, 1560, 800), (1296, 1880, 780), (1190, 1880, 850)], STEEL), sheet([(1190, 1880, 850), (1296, 1880, 780), (1296, 1880, 500), (1190, 1880, 500)], STEEL), bar((1200, 1560, 854), (1200, 1900, 854), 14, 14, FRAME), fig="142")

lf = [(1230, 1180), (1230, 1300), (1420, 1330), (3340, 1690), (3420, 1690), (3420, 1600), (3300, 1560), (2300, 1360), (1500, 1190)]
put("threshleft", side(lf, 886, 896, BODY), side(lf, 962, 972, BODY), *[bar((x, yc(x) - 20, 890), (x, yc(x) - 20, 968), 40, 60, BODY) for x in (1300, 1900, 2500, 3100, 3380)], sheet([(1500, 1160, 984), (2300, 1330, 984), (2300, 1180, 984), (1500, 1040, 984)], BODY), fig="137")
put("threshleft", sweep([(1290, 1120, 968), (2360, 1230, 968)], 10, STEEL, 8), bar((2350, 1160, 968), (2350, 1300, 968), 14, 40, STEEL), bar((1300, 1080, 968), (1300, 1180, 968), 14, 40, STEEL), cylinder((1420, 1080, 968), (1700, 1130, 968), 14, GOLD, 0.6), fig="138")
put("threshleft", *[spin([(172, -10), (258, -10), (262, -4), (262, 4), (258, 10), (172, 10), (172, -10)], IRON, (x, DY, DZ), (1, 0, 0), 40) for x in (1326, 2584)], *[hexbolt((x, DY + 216 * math.sin(t), DZ + 216 * math.cos(t)), (s, 0, 0), 9, 7) for x, s in ((1316, -1), (2594, 1)) for t in np.arange(8) * math.pi / 4], fig="139")

teeth_, n_ = [], 0
for i, x in enumerate(np.linspace(1400, 2490, 14)):    # 급치: 나사선으로 난 이
    for k in range(6):
        t = 2 * math.pi * (k / 6 + i / 14 * 0.62)
        d = np.array((0, math.sin(t), math.cos(t)))
        p = np.array((x, DY, DZ)) + d * (DR - 4)
        e = np.cross(d, (1, 0, 0))
        teeth_.append(sweep([p - (26, 0, 0), p + d * 44 - (8, 0, 0), p + d * 44 + (8, 0, 0), p + (26, 0, 0)], 5, STEEL, 5, False))
put("drum", ax(DR, 1390, 2510, IRON, n=36), ax(DR + 6, 1378, 1392, DARK, n=36), ax(DR + 6, 2508, 2522, DARK, n=36), spin([(DR, 1344), (DR * 0.96, 1390)], IRON, (0, DY, DZ), (1, 0, 0), 36), ax(DR * 0.96, 1342, 1346, DARK, n=36), *teeth_, fig="162")
put("drum", ax(26, 1210, 2680, STEEL, n=16), ax(64, 2608, 2640, CASE, n=20, c=6), ax(44, 2640, 2664, CASE, n=18), *[hexbolt((2640, DY + 52 * math.sin(t), DZ + 52 * math.cos(t)), (1, 0, 0), 7, 7) for t in np.arange(4) * math.pi / 2], fig="163")
xp = lambda x0, x1, r, y, z, g=2, color=IRON: pulley(0, 0, r, x0, x1, color, g, axis=(1, 0, 0), at=(0, y, z))
beltx = lambda wheels, x, w=18: [Raw(r.p[:, ::-1] + (x, 0, 0), r.n[:, ::-1], r.c, r.t[:, ::-1]) for r in [belt([(z, y, r) for z, y, r in wheels], 0, w, 11)]]
put("drum", xp(1130, 1186, 132, 1330, 250), xp(1130, 1186, 92, 1560, 470), xp(1136, 1180, 46, 1500, 300, 1, STEEL), *beltx([(250, 1330, 132), (470, 1560, 92)], 1144), *beltx([(250, 1330, 132), (470, 1560, 92)], 1172), front([(420, 1500), (520, 1500), (560, 1400), (500, 1380), (400, 1440)], 1190, 1204, FRAME), fig="154")
gc = [(400, 1400), (340, 1500), (350, 1640), (420, 1720), (540, 1720), (610, 1640), (610, 1480), (560, 1400)]
# 카운터케이스에서 올라오는 구동 벨트와 텐션 스프링(155)
put("drum", *[g for x in (1137, 1151, 1165, 1179) for g in beltx([(250, 1330, 138), (470, 1560, 98), (560, 1180, 60)], x)], xp(1130, 1186, 58, 1180, 560, 1, STEEL), bar((1120, 1180, 560), (1120, 1060, 620), 14, 40, FRAME), hose([(1120, 1060, 620), (1300, 1050, 760)], 13, STEEL, 9, 8, 14), fig="155")
put("drum", front(gc, 1206, 1296, CASE), front([(480 + (z - 480) * 1.06, 1560 + (y - 1560) * 1.06) for z, y in gc], 1246, 1256, CASE), ax(70, 1192, 1210, CASE, 1560, 470, 20), ax(56, 1194, 1210, CASE, 1650, 540, 18), *[hexbolt((1206, y, z), (-1, 0, 0), 8, 7) for z, y in gc], fig="159")

H = 1846.0                                             # 여는 커버의 돌쩌귀 높이
cs = lambda x, k=0.0: [(x, 1850, ZR + 6), (x, 1900 + k, ZR + 4), (x, 2030 + k, 170), (x, 2050 + k, 420), (x, 2000 + k, 700), (x, 1870, 850), (x, 1700, 890), (x, 1690, 876), (x, 1840, 820), (x, 1960 + k, 660), (x, 1990 + k, 420), (x, 1960 + k, 200), (x, 1860, 90)]
put("drumcover", loft([cs(1320), cs(2610, 26)], RED), *[sheet([(x, 1850, ZR + 6), (x, 1900 + k, ZR + 4), (x, 2030 + k, 170), (x, 2050 + k, 420), (x, 2000 + k, 700), (x, 1870, 850)], BODY) for x, k in ((1326, 0), (2604, 26))], sheet([(1500, 2044, 300), (1500, 2054, 520), (2100, 2066, 520), (2100, 2056, 300)], BLACK, 8), *[bar((x, 2070, 420), (x + 30, 2070, 420), 260, 10, REDD) for x in (1440, 2300)],
    tube([(1700, 2060, 420), (1700, 2120, 420), (1860, 2120, 420), (1860, 2064, 420)], 10, BLACK, 30, 8), *[sweep([(x, 1700, 884), (x + 20, 1600, 892), (x + 50, 1540, 880)], 7, STEEL, 6) for x in np.linspace(1400, 2500, 7)], fig="164")
put("drumcover", tube([(1290, 1900, 430), (1240, 1930, 430), (1240, 2040, 520), (1240, 2060, 660)], 11, STEEL, 40, 8), flange((1294, 1890, 430), (1, 0, 0), 60, 8, FRAME), fig="157")
bx = [(1210, 1480), (1210, 1880), (1330, 1960), (1530, 1960), (1530, 1520)]
put("drumcover", side(bx, 900, 912, RED), loft([[(x, y, 560), (x, y, 905), (x + 6, y - 10, 905), (x + 6, y - 10, 560)] for x, y in bx[1:4]], RED), sheet([(1210, 1480, 560), (1210, 1880, 560), (1210, 1880, 906), (1210, 1480, 906)], RED), block(1240, 1330, 1540, 1580, 911, 916, YELLOW), block(1196, 1212, 1690, 1760, 660, 760, BLACK, 4), fig="158")

PX, PY, PZ = (2050.0, 3250.0), 1480.0, 176.0           # 처리드럼
sp_ = [(x, PY + 96 * math.sin(t), PZ + 96 * math.cos(t)) for x, t in zip(np.linspace(PX[0] + 20, PX[1] - 200, 120), np.linspace(0, 2 * math.pi * 7, 120))]
put("process", ax(34, PX[0], PX[1], IRON, PY, PZ, 16), sweep(sp_, 9, STEEL, 6), *[bar((PX[0] + 30, PY + 76 * math.sin(t), PZ + 76 * math.cos(t)), (PX[1] - 210, PY + 76 * math.sin(t), PZ + 76 * math.cos(t)), 16, 30, IRON) for t in np.arange(4) * math.pi / 2], ax(104, PX[1] - 190, PX[1] - 60, IRON, PY, PZ, 24, 6), *[sheet([(PX[1] - 180, PY + 100 * math.sin(t), PZ + 100 * math.cos(t)), (PX[1] - 70, PY + 100 * math.sin(t + .5), PZ + 100 * math.cos(t + .5)), (PX[1] - 70, PY + 128 * math.sin(t + .5), PZ + 128 * math.cos(t + .5)), (PX[1] - 180, PY + 128 * math.sin(t), PZ + 128 * math.cos(t))], STEEL) for t in np.arange(6) * math.pi / 3], fig="165")
pa = lambda r, t: (PY + r * math.sin(math.radians(t)), PZ + r * math.cos(math.radians(t)))
put("process", *[sweep([(PX[0], *pa(128, t)), (PX[1] - 200, *pa(128, t))], 5, GOLD, 6) for t in range(-180, 1, 15)], *[sweep([(x, *pa(128, t)) for t in range(-184, 5, 12)], 6, GOLD, 6) for x in np.linspace(PX[0] + 6, PX[1] - 206, 12)], front([(z, y) for z, y in [(PZ + 150 * math.cos(t), PY + 150 * math.sin(t)) for t in np.arange(12) * math.pi / 6]], PX[1] - 6, PX[1] + 4, BODY), fig="166")
put("process", ax(18, 1230, PX[0], STEEL, PY, PZ, 12), ax(56, 1204, 1240, CASE, PY, PZ, 20, 4), front([(PZ - 30, PY - 60), (PZ + 60, PY - 50), (PZ + 220, PY + 40), (PZ + 210, PY + 110), (PZ - 40, PY + 60)], 1240, 1290, CASE), ax(30, PX[0] - 40, PX[0], STEEL, PY, PZ, 14), fig="167")
put("process", *[sheet(q, BODY) for q in ([(PX[0], 1660, ZR + 8), (PX[1], 1700, ZR + 8), (PX[1], 1720, 330), (PX[0], 1690, 330)], [(PX[0], 1690, 330), (PX[1], 1720, 330), (PX[1], 1580, 380), (PX[0], 1560, 380)])], bar((PX[0] + 100, 1700, 200), (PX[0] + 500, 1710, 200), 60, 16, BODY), ringed(120, 8, BODY, (PX[1] - 200, PY, PZ), (1, 0, 0), 28, 6), fig="168")

FY = lambda x: yc(x) + 30
feed_ = around([(1290, FY(1290) - 20), (2300, FY(2300)), (3330, FY(3330) - 20)], 46)
put("feed", vloop(feed_, ZL, 46, 14, 26, CHAIN, lug=16, every=1), sprocket(50, 12, GREY, (1290, FY(1290) - 20, ZL), 12, (0, 0, 1), 20), sprocket(50, 12, GREY, (3330, FY(3330) - 20, ZL), 12, (0, 0, 1), 20), *[disc(26, -10, 10, STEEL, (x, FY(x) - 34, ZL), (0, 0, 1), 14) for x in (1700, 2100, 2500, 2900)],
    side([(1450, 1160), (3200, 1480), (3200, 1500), (1450, 1186)], ZL - 30, ZL + 20, STEEL), fig="190")
cov = lambda x, k: [(x, FY(x) + 96 + k, 1006), (x, FY(x) + 300 + k * 0.6, 998), (x, FY(x) + 352 + k * 0.5, 940), (x, FY(x) + 360 + k * 0.5, 820), (x, FY(x) + 346 + k * 0.5, 820), (x, FY(x) + 338 + k * 0.5, 934), (x, FY(x) + 296 + k * 0.6, 986), (x, FY(x) + 96 + k, 994)]
put("feed", loft([cov(1535, 10), cov(1700, 0), cov(2700, -90), cov(3340, -150)], RED), side([(1640, 1620), (1720, 1636), (1720, 1700), (1640, 1684)], 1004, 1010, BLACK), bar((1700, 1662, 1024), (1890, 1690, 1024), 14, 26, BLACK), bar((1610, 1646, 1020), (1680, 1660, 1020), 14, 24, YELLOW), side([(2560, 1690), (2760, 1690), (2700, 1800), (2620, 1800)], 990, 1012, RED), fig="191")
put("feed", bar((1500, FY(1500) + 120, ZL), (3260, FY(3260) + 90, ZL), 50, 40, FRAME), *[g for x in np.linspace(1560, 3180, 8) for g in (hose([(x, FY(x) + 62, ZL), (x, FY(x) + 104, ZL)], 14, STEEL, 12, 8, 4), bar((x - 90, FY(x) + 52, ZL), (x + 90, FY(x) + 86 - 0, ZL), 14, 16, IRON))], fig="192")
put("feed", block(1040, 1250, 1150, 1200, 870, 960, CASE, 12), sprocket(74, 9, GREY, (1070, 1216, 916), 10, (0, 1, 0), 26), sprocket(64, 9, GREY, (1220, 1230, 990), 10, (0, 0, 1), 24), disc(30, 1140, 1230, STEEL, (1070, 0, 916), n=14), fig="193")
put("feed", loop(around([(1085, 905), (880, 700)], 40), 1190, 40, 11, 20, CHAIN, 26, 1), bar((1080, 1160, 900), (890, 1140, 710), 60, 24, PLATE), sprocket(40, 8, GREY, (890, 1190, 710), 9), hose([(960, 1150, 800), (1010, 1120, 880)], 12, STEEL, 12, 8, 6), fig="194")
put("feed", block(700, 840, 1130, 1240, 500, 600, BLACK, 10), drum(38, 0, 90, BLACK, (770, 1180, 600), n=18, c=6), bar((740, 1110, 520), (900, 960, 560), 14, 60, FRAME), sweep([(700, 1170, 520), (560, 1080, 560)], 9, STEEL, 8), bar((640, 980, 480), (900, 990, 600), 60, 12, FRAME), fig="128")
put("feed", tube([(1130, 1290, 980), (1160, 1420, 1000), (1330, 1500, 1002), (1500, 1510, 1002)], 9, STEEL, 60, 8), bar((1120, 1240, 984), (1140, 1320, 984), 10, 40, FRAME), disc(17, 0, 60, BLACK, (1500, 1510, 1002), (1, 0, 0), 12), fig="127")

# ══ 선별 · 풍구 ═══════════════════════════════════════════════════════
z2 = lambda x, y, r, a, b, color, n=22, c=0.0: drum(r, a, b, color, (x, y, 0), (0, 0, 1), n, c)
SL, SRr = 880.0, 104.0                                 # 요동선별 틀의 좌우
fr_ = lambda z, a, b: side([(1400, 1090), (1400, 1200), (2100, 1210), (3240, 1150), (3260, 1020), (3180, 1000), (2300, 1030)], a, b, STEEL)
put("sieve", fr_(0, SL - 8, SL), fr_(0, SRr, SRr + 8), sheet([(1400, 1110, SRr + 4), (1400, 1110, SL - 4), (2060, 1080, SL - 4), (2060, 1080, SRr + 4)], STEEL), *[bar((x, 1096 - (x - 1420) * 0.04, SRr + 10), (x, 1096 - (x - 1420) * 0.04, SL - 10), 14, 22, GREY) for x in range(1460, 2060, 60)], bar((3230, 1080, SRr), (3230, 1080, SL), 20, 120, STEEL),
    *[bar((1400, 1206, z), (3240, 1160, z), 12, 30, RUBBER) for z in (SRr + 2, SL - 2)], fig="171")
put("sieve", *[bar((x, 1010, SRr + 14), (x, 1010, SL - 14), 5, 12, GOLD) for x in range(2130, 2700, 26)], *[bar((2110, 1006, z), (2720, 1002, z), 14, 24, STEEL) for z in (SRr + 14, 492, SL - 14)], sheet([(2720, 1010, SRr + 10), (2720, 1010, SL - 10), (3170, 1090, SL - 10), (3170, 1090, SRr + 10)], STEEL), fig="172")
put("sieve", *[sheet([(x, 1150, SRr + 16), (x, 1150, SL - 16), (x + 36, 1196, SL - 16), (x + 36, 1196, SRr + 16)], (0.66, 0.64, 0.56), 4) for x in range(2120, 2740, 62)], *[side([(x, 1156), (x + 110, 1168), (x + 100, 1190), (x, 1176)], z, z + 5, STEEL) for x in (2760, 2890, 3020) for z in range(140, 860, 60)], *[bar((2100, 1160, z), (3200, 1152, z), 12, 50, STEEL) for z in (SRr + 14, SL - 14)], fig="173")
put("sieve", *[z2(x, 1060, 17, 30, 960, STEEL, 14) for x in (1440, 3160)], *[z2(x, 1060, 46, a, b, CASE, 20, 5) for x in (1440, 3160) for a, b in ((36, 60), (930, 962))], fig="169")
put("sieve", *[g for x in (1440, 3160) for z in (SRr - 14, SL + 14) for g in (side([(x - 34, 1040), (x + 30, 1036), (x + 44, 1120), (x + 10, 1150), (x - 40, 1120)], z - 9, z + 9, IRON), z2(x + 6, 1118, 22, z - 16, z + 16, RUBBER, 16))], fig="170")
put("sieve", side([(2420, 1000), (2640, 1000), (2640, 1150), (2520, 1190), (2420, 1130)], 980, 990, FRAME), side(pill((2470, 1040), (2600, 1130), 40, 22), 992, 1000, PLATE), block(2540, 2610, 1010, 1080, 996, 1050, BLACK, 8), sweep([(2470, 1040, 1004), (2300, 1100, 1004), (2130, 1130, 1000)], 6, STEEL, 8), fig="174")
blade = lambda x, y, r, w, a, b, k, color, tilt=0.35: [bar((x + r * math.cos(t), y + r * math.sin(t), a), (x + r * math.cos(t), y + r * math.sin(t), b), 4, w, color, (math.cos(t + tilt), math.sin(t + tilt), 0)) for t in np.arange(k) * 2 * math.pi / k]
put("fan", z2(1560, 850, 17, 40, 1010, STEEL, 14), *[bar((1560 + 130 * math.cos(t) - 60 * math.sin(t), 850 + 130 * math.sin(t) + 60 * math.cos(t), 100), (1560 + 130 * math.cos(t) - 60 * math.sin(t), 850 + 130 * math.sin(t) + 60 * math.cos(t), 890), 5, 110, IRON, (math.cos(t), math.sin(t), 0)) for t in np.arange(4) * math.pi / 2], *[bar((1560, 850, z), (1560 + 150 * math.cos(t), 850 + 150 * math.sin(t), z), 30, 8, FRAME, (0, 0, 1)) for t in np.arange(4) * math.pi / 2 for z in (240, 500, 760)], z2(1560, 850, 46, 930, 956, CASE, 20, 5), fig="176")
put("fan", *[sheet([(1560 + 196 * math.cos(a), 850 + 196 * math.sin(a), 80), (1560 + 196 * math.cos(b), 850 + 196 * math.sin(b), 80), (1560 + 196 * math.cos(b), 850 + 196 * math.sin(b), 916), (1560 + 196 * math.cos(a), 850 + 196 * math.sin(a), 916)], BODY) for a, b in zip(np.linspace(1.7, 5.1, 11), np.linspace(1.7, 5.1, 11)[1:])], fig="177")
put("fan", *blade(1380, 1010, 66, 24, 90, 900, 18, GREY), *[z2(1380, 1010, 74, z, z + 5, GREY, 24) for z in (90, 290, 495, 700, 896)], z2(1380, 1010, 12, 40, 1000, STEEL, 12), sheet([(1290, 960, 90), (1340, 920, 90), (1340, 920, 900), (1290, 960, 900)], BODY), fig="175")
put("fan", z2(2130, 800, 14, 40, 1000, STEEL, 12), *[bar((2130 + 62 * math.cos(t), 800 + 62 * math.sin(t), 100), (2130 + 62 * math.cos(t), 800 + 62 * math.sin(t), 890), 5, 84, IRON, (math.cos(t), math.sin(t), 0)) for t in np.arange(4) * math.pi / 2], *[z2(2130, 800, 100, z, z + 5, IRON, 24) for z in (100, 490, 886)], z2(2130, 800, 40, 930, 954, CASE, 18, 4), fig="178")


def conveyor(x, y, r, z0, z1):
    return join(screw((x, y, z0), (x, y, z1), r, 118, STEEL, r * 0.3, 12), z2(x, y, 16, z0 - 70, z1 + 60, STEEL, 12), z2(x, y, 58, z1 + 4, z1 + 26, CASE, 22, 6), z2(x, y, 34, z1 + 26, z1 + 52, CASE, 18))


trough = lambda x, y, r: [sheet([(x + r * math.cos(a), y + r * math.sin(a), 70), (x + r * math.cos(b), y + r * math.sin(b), 70), (x + r * math.cos(b), y + r * math.sin(b), 920), (x + r * math.cos(a), y + r * math.sin(a), 920)], BODY) for a, b in zip(np.linspace(3.1, 6.3, 8), np.linspace(3.1, 6.3, 8)[1:])]
VX, VZ = 1990.0, -6.0                                  # 양곡 오거(곧은 관) 자리
put("screw1", conveyor(1950, 760, 66, 86, 920), *trough(1950, 760, 78), fig="179")
put("screw1", sweep([(VX, 850, VZ), (VX, 1990, VZ)], 66, WHITE, 24), flange((VX, 1980, VZ), (0, 1, 0), 160, 12, WHITE, (1, 0, 0)), block(1880, 2064, 690, 860, VZ - 74, 52, CASE, 26), disc(56, 670, 692, CASE, (VX - 14, 0, VZ - 4), n=20), side([(VX - 80, 1500), (VX + 80, 1500), (VX + 80, 1560), (VX - 80, 1560)], 40, 56, FRAME), fig="180")
put("screw1", screw((VX, 860, VZ), (VX, 2110, VZ), 58, 108, STEEL, 17, 12), disc(44, 2110, 2126, CASE, (VX, 0, VZ), n=18), *[bar((VX, 2050, VZ), (VX + s * 70, 2050, VZ), 60, 8, IRON) for s in (-1, 1)], fig="181")
put("screw1", loft([[(VX + 100 * math.cos(t) * k + dx, y, VZ + 100 * math.sin(t) * k - dz) for t in np.arange(14) * 2 * math.pi / 14] for y, k, dx, dz in ((1992, 0.8, 0, 0), (2060, 1.3, -10, 60), (2170, 1.5, -20, 110))], WHITE, False), block(VX - 110, VX + 110, 2140, 2150, -260, 40, WHITE), *[bar((*a, 0), (*b, 0), 20, 14, RUBBER) for a, b in (((1850, 2200), (2140, 2200)),)], fig="182")
WX = 2600.0
put("screw2", conveyor(2560, 790, 60, 86, 920), *trough(2560, 790, 72), fig="183")
put("screw2", screw((WX, 850, VZ), (WX, 1500, VZ), 46, 96, STEEL, 15, 12), disc(60, 1500, 1512, IRON, (WX, 0, VZ), n=18), fig="184")
put("screw2", block(2520, 2664, 716, 850, VZ - 60, 54, CASE, 22), side([(2540, 740), (2640, 740), (2640, 830), (2540, 830)], VZ - 74, VZ - 60, FRAME), disc(50, 696, 718, CASE, (WX, 0, VZ), n=18), flange((WX, 856, VZ), (0, 1, 0), 140, 12, CASE, (1, 0, 0)), fig="185")
put("screw2", disc(20, 1290, 1640, STEEL, (2726, 0, VZ - 14), n=12), disc(66, 1600, 1612, IRON, (2726, 0, VZ - 14), n=20), *[bar((2726, y, VZ - 14), (2726 + 74 * math.cos(t), y, VZ - 14 + 74 * math.sin(t)), 30, 12, IRON) for y, t in zip(np.linspace(1340, 1560, 6), np.arange(6) * 1.05)], fig="186")
dbl = lambda k: [(WX + (q[0]) * k, VZ + q[1] * k) for q in pill((0, 0), (126, -14), 64, 88)]
put("screw2", sweep([(WX, 870, VZ), (WX, 1290, VZ)], 56, WHITE, 22), loft([[(x, y, z) for x, z in dbl(1)] for y in (1290, 1620)], WHITE), loft([[(x, y, z) for x, z in dbl(1.08)] for y in (1620, 1634)], WHITE), block(2570, 2790, 1660, 1730, VZ - 70, VZ + 50, BLACK, 12), *[disc(30, 1636, 1660, IRON, (x, 0, VZ), n=16) for x in (WX, 2726)], fig="187")
SX, SY = 2960.0, 1290.0
put("suction", *blade(SX, SY, 118, 34, 100, 760, 24, STEEL, 0.6), *[z2(SX, SY, 128, z, z + 6, STEEL, 30) for z in (100, 320, 540, 754)], z2(SX, SY, 18, 40, 900, STEEL, 12), fig="189")
put("suction", side(gon((SX, SY), 190, 10), 76, 84, BODY), side(gon((SX, SY), 190, 10), 776, 784, BODY), *[sheet([(SX + 180 * math.cos(a), SY + 180 * math.sin(a), 84), (SX + 180 * math.cos(b), SY + 180 * math.sin(b), 84), (SX + 180 * math.cos(b), SY + 180 * math.sin(b), 776), (SX + 180 * math.cos(a), SY + 180 * math.sin(a), 776)], BODY) for a, b in zip(np.linspace(0.4, 2.9, 8), np.linspace(0.4, 2.9, 8)[1:])], fig="188")
put("suction", z2(SX, SY, 92, 790, 850, CASE, 26, 10), z2(SX, SY, 52, 850, 886, CASE, 20, 6), block(SX - 40, SX + 160, SY - 40, SY + 40, 792, 846, CASE, 14), z2(SX + 130, SY, 26, 846, 940, STEEL, 14), *[nut(SX + 76 * math.cos(t), SY + 76 * math.sin(t), 850) for t in np.arange(6) * math.pi / 3], fig="160")

# ══ 짚 배출 · 커터 ═══════════════════════════════════════════════════════
sa, sb = np.array((2640.0, 1740.0, 800.0)), np.array((3560.0, 1890.0, 340.0))   # 짚 배출 체인의 앞 · 뒤 끝
ta, tb = np.array((2700.0, 1840.0, 200.0)), np.array((3520.0, 1900.0, 130.0))   # 이삭 끝 쪽


def run(a, b, r, y, lug, color, pitch=48):
    """두 자리 사이를 비스듬히 도는 배출 체인."""
    ln = np.linalg.norm((b - a)[[0, 2]])
    c = loop(around([(0, 0), (ln, 0)], r), 0, pitch, 12, 24, color, lug, 1, color)
    d = b - a
    c = c.turn((0, 0, 1), math.degrees(math.atan2(d[1], ln)))
    return c.turn((0, 1, 0), -math.degrees(math.atan2(d[2], d[0]))).move(*(a + (0, y, 0)))


put("strawchain", run(sa, sb, 52, 0, 46, CHAIN), bar(sa, sb, 60, 26, PLATE), disc(50, -10, 10, GREY, sa, n=16), disc(50, -10, 10, GREY, sb, n=16), bar(sa + (40, 34, 0), sb + (-40, 34, 0), 90, 8, FRAME), fig="195")
put("strawchain", run(ta, tb, 40, 0, 60, CHAIN, 66), bar(ta, tb, 90, 40, PLATE), sheet([ta + (-60, 40, -60), ta + (-60, 40, 60), tb + (40, 40, 60), tb + (40, 40, -60)], FRAME, 5), disc(56, -8, 8, IRON, tb + (0, 60, 0), n=18), fig="196")
put("strawchain", *[tube([sa + (40, -80 - k, 40 + s * 26), (sa + sb) / 2 + (0, -76 - k, 40 + s * 26), sb + (20, -70 - k, 30 + s * 26)], 8, STEEL, 200, 8) for s, k in ((-1, 0), (1, 0))], sheet([(2700, 1700, 250), (2700, 1700, 720), (3380, 1790, 420), (3380, 1790, 200)], STEEL, 4), bar((2900, 1640, 560), (2900, 1720, 560), 50, 40, FRAME), fig="197")
put("strawchain", bar((3420, 1860, 700), (3420, 2010, 700), 60, 50, FRAME), bar((3420, 2000, 700), (3420, 2000, 420), 50, 40, FRAME), hose([(3380, 1980, 560), (3380, 1890, 560)], 16, STEEL, 12, 8, 6), tube([(3420, 1900, 740), (3420, 1860, 860), (3360, 1800, 900)], 10, STEEL, 40, 8), fig="202")
tp = lambda x, k: [(x, 1890 + k, 20), (x, 2040 + k, 20), (x, 2090 + k, 110), (x, 2096 + k, 500), (x, 2070 + k, 900), (x, 2010 + k, 1000), (x, 1890 + k, 1010), (x, 1890 + k, 996), (x, 2002 + k, 986), (x, 2056 + k, 892), (x, 2082 + k, 500), (x, 2076 + k, 116), (x, 2032 + k, 34), (x, 1890 + k, 34)]
put("strawtop", loft([tp(2640, 0), tp(3660, 34)], RED), front([(20, 1924), (20, 2070), (110, 2122), (500, 2128), (900, 2102), (1000, 2044), (1006, 1924)], 3654, 3662, RED), disc(24, 0, 60, AMBER, (3560, 2126, 900), n=16, c=8), disc(28, -4, 2, BLACK, (3560, 2126, 900), n=16), *[bar((x, 1880, 60), (x + 20, 1880, 990), 50, 40, FRAME) for x in (2680, 3400)], block(3660, 3668, 1960, 1990, 120, 300, WHITE), fig="200")
put("strawtop", sheet([(3672, 1920, 30), (3672, 1920, 1000), (3700, 1740, 1000), (3700, 1740, 30)], BLACK, 5), *[bar((3666, 1930, z), (3690, 1900, z), 60, 8, FRAME) for z in (160, 520, 880)], fig="201")
put("strawdrive", disc(110, 1690, 1716, IRON, (2620, 0, 838), n=26), block(2560, 2690, 1560, 1690, 780, 890, CASE, 20), disc(46, 1520, 1562, CASE, (2624, 0, 834), n=18), sprocket(70, 12, GREY, (2640, 1500, 830), 8, (0, 1, 0), 24), sweep([(2560, 1640, 834), (2480, 1640, 834)], 18, STEEL, 12), fig="161")
put("strawdrive", *beltx([(836, 1640, 88), (640, 1440, 52)], 2640), xp(2618, 2646, 88, 1640, 836, 1), xp(2618, 2646, 52, 1440, 640, 1), xp(2616, 2648, 30, 1580, 700, 1, STEEL), bar((2632, 1580, 700), (2632, 1700, 640), 14, 34, FRAME), hose([(2632, 1700, 640), (2632, 1800, 600)], 12, STEEL, 10, 8, 6), fig="156")
put("strawdrive", side([(3300, 1560), (3440, 1560), (3440, 1840), (3360, 1860), (3280, 1760)], -4, 8, FRAME), block(3310, 3390, 1700, 1800, -60, -6, BLACK, 10), hose([(3350, 1750, -50), (3420, 1900, -60), (3500, 1700, -40)], 8, WIRE, 12, 8, 14), side(pill((3340, 1620), (3400, 1700), 22, 14), 10, 18, IRON), fig="198")
put("strawdrive", side([(3380, 1500), (3440, 1500), (3440, 1880), (3240, 1900), (3240, 1780)], 26, 32, BODY), bar((3240, 1890, 50), (3440, 1870, 50), 40, 10, BODY), fig="199")

KZ = (56.0, 994.0)                                     # 커터의 양 옆판
ks = [(3452, 1040), (3452, 1640), (3500, 1700), (3570, 1700), (3790, 1480), (3830, 1360), (3830, 1040)]
kf = [side(ks, KZ[0] - 5, KZ[0] + 5, BODY), side(ks, KZ[1] - 5, KZ[1] + 5, BODY), *[drum(r, KZ[1] + 5, KZ[1] + 9, HOLE, (x, y, 0), n=20) for x, y, r in ((3560, 1330, 52),)], *[drum(20, *KZ, BODY, (x, y, 0), n=14) for x, y in ((3470, 1660), (3810, 1060), (3470, 1060), (3780, 1470))]]
kf += [bar((*a, z), (*b, z), 26, 14, BODY, (0, 0, 1)) for a, b in zip(ks, ks[1:] + ks[:1]) for z in (KZ[0], KZ[1])]
put("cutter", *kf, fig="K1")
C1, C2 = (3560.0, 1470.0), (3672.0, 1390.0)            # 저속축 · 고속축
put("cutter", z2(*C1, 24, 30, 1030, STEEL, 14), *[z2(*C1, 86, z, z + 9, IRON, 24) for z in np.linspace(90, 950, 17)], *[z2(*C1, 48, z + 10, z + 30, DARK, 18) for z in np.linspace(90, 950, 17)], *[bar((C1[0] + 60 * math.cos(t), C1[1] + 60 * math.sin(t), 80), (C1[0] + 60 * math.cos(t), C1[1] + 60 * math.sin(t), 960), 10, 16, IRON) for t in np.arange(6) * math.pi / 3], fig="K3")
put("cutter", z2(*C2, 22, 30, 1030, STEEL, 14), *[z2(*C2, 92, z, z + 3.4, BLADE, 30) for z in np.linspace(80, 966, 18)], *[z2(*C2, 34, z + 4, z + 40, DARK, 16) for z in np.linspace(80, 930, 17)], fig="K4")
put("cutter", *[side(pill((3600, 1640), (3690, 1560), 40, 24), a, a + 12, FRAME) for a in (64, 974)], z2(3600, 1640, 14, 40, 1010, STEEL, 12), bar((3500, 1600, 70), (3500, 1600, 980), 50, 10, FRAME), tube([(3600, 1640, 1010), (3600, 1640, 1040), (3660, 1700, 1040)], 9, STEEL, 20, 8), fig="K5")
put("cutter", bar((3470, 1560, 80), (3470, 1560, 970), 30, 14, FRAME), *[side([(3470, 1545), (3560, 1540), (3600, 1500), (3560, 1560), (3470, 1575)], z + 14, z + 20, STEEL) for z in np.linspace(100, 930, 16)], z2(3470, 1500, 8, 60, 990, STEEL, 8), fig="K6")
put("cutter", side(pill((3780, 1200), (3700, 1260), 30, 18), 1000, 1012, FRAME), hose([(3700, 1260, 1010), (3600, 1200, 1010)], 13, STEEL, 12, 8, 8), side(pill((3700, 1260), (3680, 1340), 20, 14), 1012, 1022, STEEL), fig="K13")
put("cutter", bar((3448, 640, 1010), (3448, 1880, 1010), 60, 70, FRAME), *[block(3410, 3500, y, y + 50, 1030, 1064, FRAME, 6) for y in (900, 1250, 1600)], *[disc(18, 0, 60, STEEL, (3448, y, 1010), n=10) for y in (1000, 1340, 1700)], fig="365")
put("cuttercover", sprocket(118, 14, GREY, (C1[0], C1[1], 1044), 26, (0, 0, 1), 30), pulley(*C2, 104, 1030, 1066, IRON, 2), sprocket(52, 12, GREY, (3520, 1290, 1044), 14, (0, 0, 1), 18), pulley(3650, 1240, 40, 1032, 1064, STEEL), *[z2(3520, 1290, 14, 1000, 1060, STEEL, 10)], vloop(convex([(C1[0] + 122 * math.cos(t), C1[1] + 122 * math.sin(t)) for t in np.arange(24) * math.pi / 12] + [(3520 + 54 * math.cos(t), 1290 + 54 * math.sin(t)) for t in np.arange(16) * math.pi / 8]), 1044, 30, 9, 12, CHAIN), fig="K2")
put("cuttercover", sheet([(3836, 1360, KZ[0]), (3836, 1360, KZ[1]), (3800, 1490, KZ[1]), (3800, 1490, KZ[0])], WHITE, 6), sheet([(3842, 1360, KZ[0]), (3842, 1360, KZ[1]), (3850, 1160, KZ[1]), (3850, 1160, KZ[0])], WHITE, 6), sheet([(3462, 1660, KZ[0] + 6), (3462, 1660, KZ[1] - 6), (3452, 1240, KZ[1] - 6), (3452, 1240, KZ[0] + 6)], BODY, 5), block(3848, 3860, 1220, 1290, 800, 900, GREY, 4), bar((3806, 1492, KZ[0]), (3806, 1492, KZ[1]), 24, 16, FRAME), fig="K7")
put("cuttercover", loft([[(x + dx, y + dy, z) for dx, dy in ((0, 0), (90, 0), (90, 6), (0, 6))] for x, y, z in ((3500, 1716, 1000), (3500, 1716, 1090))], WHITE, True), side([(3480, 1180), (3480, 1716), (3600, 1720), (3800, 1530), (3850, 1360), (3850, 1180)], 1084, 1092, WHITE), sheet([(3600, 1720, 1000), (3600, 1720, 1090), (3800, 1530, 1090), (3800, 1530, 1000)], WHITE, 5), sheet([(3800, 1530, 1000), (3800, 1530, 1090), (3850, 1360, 1090), (3850, 1360, 1000)], WHITE, 5), fig="K8")
put("cuttercover", sheet([(3854, 1160, 30), (3854, 1160, 1080), (3900, 640, 1080), (3900, 640, 30)], RUBBER, 8), *[side([(3470, 1040), (3840, 1040), (3890, 660), (3560, 700)], z, z + 6, RUBBER) for z in (40, 1070)], sheet([(3470, 1050, 60), (3470, 1050, 990), (3700, 860, 990), (3700, 860, 60)], BODY, 5), bar((3850, 1160, 30), (3850, 1160, 1080), 16, 26, FRAME), fig="K9")
put("cuttercover", side([(3480, 1690), (3560, 1716), (3810, 1500), (3830, 1420), (3790, 1440), (3560, 1660)], 30, 40, FRAME), block(3800, 3840, 1400, 1450, 20, 44, FRAME, 5), fig="K10")
put("cuttercover", side(pill((3700, 1560), (3780, 1480), 26, 18), 14, 26, FRAME), tube([(3780, 1480, 14), (3780, 1480, -30), (3840, 1420, -30)], 8, STEEL, 20, 8), block(3690, 3730, 1580, 1620, 0, 30, BLACK, 5), fig="K11")
put("cuttercover", tube([(3500, 1200, 20), (3500, 1200, -10), (3700, 1200, -10), (3700, 1100, -10)], 9, STEEL, 30, 8), disc(16, 0, 26, IRON, (3500, 1200, 20), (0, 0, 1), 12), fig="K12")
bz = (90.0, 1010.0)
put("binder", z2(3960, 820, 22, *bz, STEEL, 14), *[block(3930, 3990, 790, 860, z - 20, z + 20, FRAME, 6) for z in (180, 540, 900)], *[z2(3960, 820, 44, z, z + 20, CASE, 18, 5) for z in (90, 990)], fig="A1")
put("binder", sheet([(3940, 700, bz[0]), (3940, 700, bz[1]), (3990, 760, bz[1]), (3990, 760, bz[0])], FRAME, 6), *[side([(3930, 690), (4000, 690), (4000, 840), (3930, 900)], z, z + 6, FRAME) for z in (76, 1018)], fig="A2")
put("binder", tube([(3900, 880, 60), (4060, 900, 80), (4060, 900, 1020), (3900, 880, 1040)], 20, FRAME, 60, 12), sheet([(4064, 640, bz[0]), (4064, 640, bz[1]), (4064, 880, bz[1]), (4064, 880, bz[0])], FRAME, 5), fig="A3")
put("binder", *[tube([(3960, 820, z), (4040, 780, z), (4110, 640, z), (4040, 560, z), (3900, 560, z)], 9, STEEL, 70, 8) for z in (180, 540, 900)], fig="A4")
put("binder", block(3900, 4010, 930, 1040, 60, 170, BLACK, 10), drum(40, 170, 270, GREY, (3960, 985, 0), n=18, c=6), side(pill((3960, 985), (3960, 820), 34, 26), 44, 56, FRAME), sweep([(3960, 840, 40), (3870, 900, 40)], 7, STEEL, 8), fig="A5")

# ══ 엔진 · 연료 (운전석 의자 밑) ═════════════════════════════════════════════
EX, EY = 1150.0, 930.0                                 # 크랭크축
EA, EB = -770.0, -260.0                                # 엔진의 오른쪽(기어) · 왼쪽(플라이휠) 끝
cz = [EA + 90 + 105 * i for i in range(4)]             # 실린더 네 개
put("engine", block(980, 1030, 700, 900, -250, -190, FRAME, 6), *[tube([(1330, 700, -300 + k * 60), (1400, 740, -300 + k * 60), (1420, 860, -300 + k * 60)], 8, FRAME, 30, 8) for k in range(2)], block(1290, 1420, 640, 720, -320, -210, FRAME, 6), fig="1")
put("engine", pulley(EX, EY, 100, 138, 246, IRON, 6, 40, 34), drum(62, 40, 138, STEEL, (EX, EY, 0), n=22, c=6), drum(40, EB, 40, STEEL, (EX, EY, 0), n=16), *[nut(EX + 80 * math.cos(t), EY + 80 * math.sin(t), 246) for t in np.arange(6) * math.pi / 3], fig="2")
put("engine", *[g for x, z in ((960, -300), (960, -720), (1340, -300), (1340, -720)) for g in (block(x - 46, x + 46, 700, 716, z - 46, z + 46, FRAME), disc(38, 660, 700, RUBBER, (x, 0, z), n=16, c=6), block(x - 50, x + 50, 648, 660, z - 50, z + 50, FRAME), side([(x - 40, 716), (x + 40, 716), (x + (30 if x < 1100 else -10), 830), (x + (0 if x < 1100 else -40), 830)], z - 8, z + 8, FRAME))], fig="3")
blk = [block(EX - 130, EX + 130, EY - 60, EY + 200, EA + 40, EB - 30, IRON, 10), block(EX - 150, EX + 150, EY - 110, EY - 40, EA + 40, EB - 30, IRON, 10)]
blk += [block(EX + s * 128 - 12, EX + s * 128 + 12, EY - 90, EY + 190, z - 9, z + 9, IRON, 4) for s in (-1, 1) for z in np.linspace(EA + 60, EB - 50, 6)] + [disc(26, s * 128 if s > 0 else -138, 138 if s > 0 else -128, STEEL, (EX, EY + 70, z), (1, 0, 0), 14) for s in (-1, 1) for z in cz]
put("engine", *blk, fig="E1")
put("engine", side(gon((EX, EY + 40), 190, 14), EA - 26, EA + 40, IRON), side([(EX - 170, EY - 100), (EX + 170, EY - 100), (EX + 190, EY + 40), (EX + 120, EY + 210), (EX - 120, EY + 210), (EX - 190, EY + 40)], EA + 4, EA + 38, CASE), drum(70, EA - 40, EA - 26, CASE, (EX, EY, 0), n=22), *[nut(EX + 172 * math.cos(t), EY + 40 + 172 * math.sin(t), EA - 26, -1) for t in np.arange(12) * math.pi / 6], fig="E2")
put("engine", loft([[(EX - 150 * k, y, a), (EX + 150 * k, y, a), (EX + 150 * k, y, b), (EX - 150 * k, y, b)] for y, k, a, b in ((EY - 110, 1, EA + 40, EB - 30), (EY - 124, 1, EA + 40, EB - 30), (EY - 130, 0.93, EA + 52, EB - 42), (EY - 200, 0.86, EA + 70, EB - 60), (EY - 270, 0.7, EA + 110, EB - 160))], DARK), drum(15, EB - 44, EB - 24, STEEL, (EX, EY - 180, 0), n=6), fig="E3")
hd = [block(EX - 118, EX + 118, EY + 200, EY + 290, EA + 40, EB - 30, GREY, 8), loft([[(EX + dx * k, y, z + dz) for dx, z, dz in ((-104, EA + 50, 0), (104, EA + 50, 0), (104, EB - 40, 0), (-104, EB - 40, 0))] for y, k in ((EY + 290, 1), (EY + 350, 0.96), (EY + 372, 0.8))], DARK)]
hd += [disc(30, EY + 372, EY + 392, BLACK, (EX - 20, 0, EA + 120), n=16, c=4), *[disc(18, EY + 366, EY + 380, STEEL, (EX + 30, 0, z), n=12) for z in cz]]
put("engine", *hd, fig="E4")
put("engine", z2(EX - 80, EY + 90, 22, EA + 30, EB - 40, STEEL, 14), *[z2(EX - 80 + 8 * math.cos(i), EY + 90 + 8 * math.sin(i), 28, z - 12, z + 12, GREY, 16) for i, z in enumerate(np.linspace(EA + 80, EB - 80, 8))], sprocket(86, 26, IRON, (EX - 80, EY + 90, EA + 10), 30, (0, 0, 1), 26), sprocket(60, 26, IRON, (EX, EY, EA + 10), 20, (0, 0, 1), 26), fig="E7")
ck = [z2(EX, EY, 34, EA - 10, EB, STEEL, 18), z2(EX, EY, 176, EB, EB + 42, IRON, 40, 8), sprocket(184, 18, STEEL, (EX, EY, EB + 20), 60, (0, 0, 1), 60), pulley(EX, EY, 84, EA - 76, EA - 40, DARK, 2)]
for i, z in enumerate(cz):
    s = 1 if i in (0, 3) else -1
    ck += [z2(EX, EY + s * 44, 28, z - 22, z + 22, STEEL, 14), *[side(pill((EX, EY + s * 44), (EX, EY - s * 44), 48, 60), z + k, z + k + 14, IRON) for k in (-38, 24)], side(pill((EX, EY + s * 44), (EX, EY + 150 + s * 44), 38, 24), z - 13, z + 13, GREY), disc(50, EY + 118 + s * 44, EY + 190 + s * 44, SILVER, (EX, 0, z), n=22, c=4)]
put("engine", *ck, fig="E9")

put("engparts", block(EX - 200, EX - 120, EY + 170, EY + 260, EA + 70, EB - 60, CASE, 14), *[bar((EX - 160, EY + 250, z), (EX - 110, EY + 270, z), 50, 44, CASE) for z in cz], disc(38, 0, 70, CASE, (EX - 160, EY + 215, EB - 60), (0, 0, 1), 20), block(EX - 206, EX - 114, EY + 150, EY + 280, EB + 6, EB + 60, DARK, 10), fig="E5")
put("engparts", block(EX + 120, EX + 200, EY + 210, EY + 280, EA + 70, EB - 60, HOT, 16), *[bar((EX + 110, EY + 246, z), (EX + 150, EY + 246, z), 54, 46, HOT) for z in cz], disc(42, 0, 80, HOT, (EX + 160, EY + 280, -520), n=20), tube([(EX + 190, EY + 230, EA + 90), (EX + 210, EY + 130, EA + 60), (EX + 60, EY + 160, EA - 40)], 22, HOT, 40, 12), fig="E6")
tz = -520.0
put("engparts", spin([(20, -52), (64, -48), (82, -30), (86, -10), (70, 8), (34, 14)], CASE, (EX + 170, EY + 400, tz), (0, 0, 1), 26, True), spin([(34, 14), (72, 22), (88, 40), (84, 62), (60, 74), (24, 78)], HOT, (EX + 170, EY + 400, tz), (0, 0, 1), 26, True), tube([(EX + 240, EY + 400, tz - 26), (EX + 240, EY + 480, tz - 26)], 28, CASE, 20, 14), tube([(EX + 170, EY + 400, tz - 50), (EX + 170, EY + 400, tz - 110)], 32, CASE, 20, 14), disc(46, EY + 330, EY + 350, HOT, (EX + 170, 0, tz + 40), n=18), fig="E8")
put("engparts", block(EX - 210, EX - 130, EY - 20, EY + 70, -620, -440, CASE, 12), disc(42, -220, -80, YELLOW, (EX, EY - 40, -400), (1, 0, 0), 22, 6), z2(EX, EY, 60, EA - 12, EA + 6, STEEL, 24), sweep([(EX - 150, EY + 40, -680), (EX - 190, EY + 210, -690), (EX - 180, EY + 330, -690)], 5, YELLOW, 6), ringed(16, 5, YELLOW, (EX - 180, EY + 346, -690), (0, 0, 1), 14, 6), fig="E10")
put("engparts", tube([(EX + 140, EY + 60, -500), (EX + 220, EY + 90, -500), (EX + 220, EY + 340, -510), (EX + 180, EY + 360, -510)], 7, BRASS, 30, 8), tube([(EX + 176, EY + 340, -500), (EX + 180, EY + 160, -470), (EX + 140, EY + 40, -460)], 14, STEEL, 40, 10), tube([(EX - 140, EY + 60, -540), (EX - 176, EY + 330, -540), (EX + 60, EY + 390, -540), (EX + 150, EY + 390, -540)], 6, BRASS, 40, 8), fig="E11")
fan = [z2(1326, 1180, 74, -868, -838, GREY, 24, 6)] + [sheet([(1326 + 70 * math.cos(t), 1180 + 70 * math.sin(t), -866), (1326 + 262 * math.cos(t - .16), 1180 + 262 * math.sin(t - .16), -872), (1326 + 262 * math.cos(t + .24), 1180 + 262 * math.sin(t + .24), -826), (1326 + 70 * math.cos(t + .4), 1180 + 70 * math.sin(t + .4), -840)], BLACK, 4) for t in np.arange(8) * math.pi / 4]
put("engparts", *fan, pulley(1326, 1180, 62, -826, -796, DARK, 1), z2(1326, 1180, 26, -800, -700, STEEL, 14), block(EX + 60, 1360, EY + 160, EY + 250, -744, -690, CASE, 14), belt([(EX, EY, 84), (1326, 1180, 62), (EX - 170, EY + 210, 40)], -811, 18, 8), tube([(EX + 20, EY + 270, -720), (EX + 20, EY + 400, -760), (1000, 1420, -850)], 26, RUBBER, 60, 12), fig="E12")
put("engparts", z2(EX - 150, EY + 130, 50, EA + 40, EA + 130, CASE, 22, 6), block(EX - 200, EX - 100, EY + 110, EY + 190, EA + 60, EA + 120, CASE, 10), *[disc(14, 0, 34, STEEL, (EX - 170 + k * 40, EY + 190, EA + 90), n=10) for k in range(2)], fig="E13")
put("engparts", tube([(EX - 60, EY + 300, EA + 90), (EX - 60, EY + 300, EB - 60)], 17, STEEL, 0, 12), *[sweep([(EX - 60, EY + 310, z), (EX - 40, EY + 380, z), (EX, EY + 390, z), (EX, EY + 370, z)], 5, SILVER, 6) for z in cz], *[disc(13, EY + 352, EY + 420, DARK, (EX, 0, z), n=12) for z in cz], tube([(EX - 150, EY + 200, EA + 90), (EX - 150, EY + 300, EA + 90), (EX - 60, EY + 316, EA + 110)], 5, SILVER, 20, 6), fig="E14")
put("engparts", disc(44, EY + 250, EY + 390, DARK, (EX - 230, 0, -340), n=20, c=8), disc(48, EY + 390, EY + 420, CASE, (EX - 230, 0, -340), n=20), hose([(EX - 230, EY + 410, -340), (EX - 200, EY + 450, -420), (EX - 170, EY + 300, -650)], 9, RUBBER, 14, 8, 20), hose([(EX, EY + 400, cz[3]), (EX - 80, EY + 440, -330), (EX - 200, EY + 420, -330)], 7, RUBBER, 14, 8, 16), fig="E15")
put("engparts", z2(EX - 200, EY - 20, 46, EB - 190, EB - 40, DARK, 22, 8), z2(EX - 200, EY + 56, 26, EB - 170, EB - 60, DARK, 16, 5), z2(EX - 200, EY - 20, 34, EB - 40, EB + 10, CASE, 18), block(EX - 260, EX - 140, EY - 70, EY + 80, EB - 44, EB - 28, CASE, 8), fig="E16")
put("engparts", z2(EX - 170, EY + 210, 66, -800, -700, CASE, 26, 10), z2(EX - 170, EY + 210, 58, -704, -690, DARK, 22), pulley(EX - 170, EY + 210, 40, -824, -800, DARK, 1), bar((EX - 170, EY + 280, -740), (EX - 40, EY + 230, -740), 10, 34, FRAME), fig="E17")
put("engparts", block(1430, 1580, 1420, 1450, -640, -480, SILVER, 6), block(1580, 1604, 1424, 1446, -620, -500, BLACK), fig="E18")
put("engparts", block(1430, 1560, 1460, 1486, -640, -500, SILVER, 6), block(1560, 1584, 1464, 1482, -620, -520, BLACK), fig="E19")
put("engparts", *[tube(q, r, WIRE, 40, 8) for q, r in (([(1420, 1430, -560), (1300, 1420, -600), (EX - 20, EY + 420, -640), (EX - 20, EY + 420, -320)], 12), ([(EX - 20, EY + 420, -480), (EX - 190, EY + 420, -480), (EX - 210, EY + 60, -480)], 8), ([(EX - 20, EY + 420, -640), (EX - 130, EY + 330, -720), (EX - 150, EY + 200, -720)], 7))], *[block(EX - 30, EX + 6, EY + 424, EY + 444, z - 14, z + 14, GREY, 3) for z in cz], fig="E20")

put("exhaust", tube([(EX + 170, EY + 400, tz + 76), (EX + 260, EY + 440, tz + 120), (1420, 1560, -300)], 34, HOT, 60, 16), tube([(1760, 1560, -240), (1830, 1560, -240), (1830, 1500, -120), (2300, 1420, -30), (2520, 1420, -30)], 38, DARK, 80, 16), tube([(2520, 1420, -30), (2620, 1360, -30)], 46, DARK, 20, 16), *[flange((x, 1560, z), (1, 0, 0), 110, 10, IRON) for x, z in ((1420, -300), (1760, -240))], fig="10")
put("exhaust", spin([(30, 1420), (70, 1430), (112, 1462), (112, 1560), (118, 1562), (118, 1574), (112, 1576), (112, 1636), (118, 1638), (118, 1650), (112, 1652), (112, 1716), (70, 1750), (30, 1760)], SILVER, (0, 1580, -270), (1, 0, 0), 34), *[ringed(116, 6, FRAME, (x, 1580, -270), (1, 0, 0), 30, 6) for x in (1510, 1690)], *[bar((x, 1470, -270), (x, 1440, -270), 200, 14, FRAME, (1, 0, 0)) for x in (1510, 1690)], *[tube([(x, 1690, -270), (x, 1730, -270), (1640, 1740, -330)], 5, STEEL, 20, 6) for x in (1540, 1620)], block(1580, 1660, 1720, 1770, -380, -310, BLACK, 6), fig="E21")

AZ = -560.0
put("airclean", spin([(40, 1480), (96, 1484), (104, 1500), (104, 1690), (112, 1694), (112, 1716), (104, 1720), (96, 1760), (30, 1766)], BLACK, (0, 1590, AZ), (1, 0, 0), 32), *[ringed(104, 5, BLACK, (x, 1590, AZ), (1, 0, 0), 28, 6) for x in (1540, 1580, 1620, 1660)], hose([(1480, 1590, AZ), (1400, 1560, AZ), (EX + 170, EY + 460, tz - 20), (EX + 170, EY + 420, tz - 60)], 40, RUBBER, 26, 14, 26), hose([(1720, 1690, AZ), (1700, 1800, AZ - 60), (1580, 1900, -760)], 44, RUBBER, 26, 14, 20), fig="7")
put("airclean", disc(52, 1900, 2500, BLACK, (1580, 0, -760), n=20), *[disc(58, y, y + 26, STEEL, (1580, 0, -760), n=20) for y in (1920, 2200, 2440)], spin([(56, 2490), (112, 2530), (112, 2600), (122, 2606), (122, 2640), (118, 2700), (90, 2738), (20, 2746)], (0.27, 0.28, 0.28), (1580, 0, -760), (0, 1, 0), 32), disc(16, 2744, 2764, DARK, (1580, 0, -760), n=6), fig="8")
put("airclean", block(980, 1240, 1060, 1500, -985, -950, SILVER, 6), *[block(990, 1230, y, y + 6, -992, -946, GREY) for y in range(1090, 1490, 28)], *[block(970, 1250, y, y + 40, -990, -944, CASE, 8) for y in (1040, 1490)], tube([(1020, 1510, -966), (1020, 1570, -900), (1240, 1460, -720), (EX + 236, EY + 480, tz - 26)], 28, RUBBER, 80, 14), tube([(1200, 1510, -966), (1200, 1590, -900), (1000, 1400, -500), (EX - 160, EY + 270, EB + 30)], 28, RUBBER, 80, 14), fig="9")
put("radiator", block(960, 1690, 860, 1580, -944, -892, BLACK, 4), *[block(975, 1675, y, y + 5, -948, -888, GREY) for y in range(890, 1560, 26)], *[block(950, 1700, a, b, -950, -884, CASE, 10) for a, b in ((820, 870), (1570, 1630))], spin([(300, -884), (330, -884), (276, -846), (276, -816), (270, -816), (270, -850), (300, -884)], BLACK, (1326, 1180, 0), n=40), bar((960, 830, -886), (1690, 830, -886), 12, 30, BLACK),
    disc(28, 1630, 1656, STEEL, (1040, 0, -916), n=14), block(1610, 1690, 1640, 1760, -880, -800, TINE, 10), tube([(1660, 860, -886), (1700, 800, -800), (1500, 780, -760), (1330, EY + 120, -720)], 24, RUBBER, 60, 12), fig="11")
SZ = -1096.0
arm_end = (SC[0] + 470, SC[1] + 64) if not NEW else (SC[0] + 420, SC[1] + 40)
put("radiator", spin([(0, SZ), (SR - 6, SZ), (SR, SZ + 6), (SR, SZ + 26), (SR - 8, SZ + 26), (SR - 8, SZ + 8), (0, SZ + 8)][::-1], MESHC, (*SC, 0), n=48), *[bar((SC[0] + 40 * math.cos(t), SC[1] + 40 * math.sin(t), SZ + 14), (SC[0] + (SR - 8) * math.cos(t), SC[1] + (SR - 8) * math.sin(t), SZ + 14), 10, 22, IRON) for t in np.arange(4) * math.pi / 2 + 0.4],
    side(pill(arm_end, SC, 58, 34), SZ - 40, SZ - 14, WHITE), side(pill(np.asarray(arm_end) + (-30, -4), np.asarray(SC) + (60, 6), 30, 20), SZ - 44, SZ - 40, GREY), z2(*SC, 30, SZ - 52, SZ + 4, STEEL, 18, 4), block(arm_end[0] - 20, arm_end[0] + 60, arm_end[1] - 50, arm_end[1] + 50, SZ - 36, SZ + 40, WHITE, 8), z2(*SC, 40, SZ + 26, SZ + 80, BLACK, 18, 5), fig="12")
put("radiator", tube([(1740, 1240, -1080), (1790, 1240, -900), (1760, 1160, -500), (1800, 1100, -160)], 48, BLACK, 120, 18), side(gon((1800, 1100), 130, 14), -160, -60, BLACK), z2(1800, 1100, 24, -60, 20, STEEL, 14), pulley(1800, 1100, 44, 0, 26, IRON, 1), fig="13")
if NEW:
    put("radiator", loft([[(x, 1640, -960), (x, 1880, -1000), (x, 1890, -960), (x, 1660, -880)] for x in (1240, 1700)], BLACK), *[side([(x, 1640), (x + 70, 1640), (x + 50, 1800), (x + 20, 1800)], -900, -892, FRAME) for x in (1260, 1600)], fig="b284")

put("fuel", loft([[(x, y, z) for y, z in ((650, -940), (790, -940), (846, -880), (846, -620), (790, -570), (650, -570))] for x in (2520, 3340)], BLACK), *[bar((x, 852, -950), (x, 852, -560), 40, 8, FRAME) for x in (2700, 3160)], flat([(2700, -900), (3000, -900), (3000, -640), (2700, -640)], 640, 650, FRAME), fig="4")
put("fuel", tube([(3300, 820, -900), (3400, 900, -980), (3420, 1030, -1020)], 34, RUBBER, 60, 14), disc(46, 0, 30, BLACK, (3420, 1030, -1020), (0.4, 0.8, -0.5), 18, 5), disc(44, 1000, 1130, DARK, (1480, 0, -180), n=18, c=6), disc(46, 1130, 1156, CASE, (1480, 0, -180), n=18), hose([(2540, 700, -640), (2000, 690, -420), (1560, 900, -240), (1480, 1160, -200)], 9, RUBBER, 16, 8, 40), hose([(1480, 1160, -160), (1360, 1200, -240), (EX - 230, EY + 440, -360)], 9, RUBBER, 16, 8, 20), fig="5")
put("fuel", block(3380, 3560, 820, 1120, -500, -300, BLACK, 24), disc(48, 1120, 1160, BLUE, (3470, 0, -380), n=20, c=6), hose([(3440, 1130, -330), (3300, 1200, -90), (2000, 1240, -44), (1700, 1500, -180), (1600, 1680, -260)], 8, WIRE, 16, 8, 60), block(3360, 3380, 860, 1000, -470, -330, FRAME), fig="6")

# ══ 미션 · H.S.T. · 카운터케이스 · 유압 ═══════════════════════════════════════
MO = [(930, 210), (1060, 205), (1130, 280), (1150, 400), (1120, 520), (1110, 640), (1090, 760), (1050, 850), (980, 880), (900, 850), (850, 760), (838, 640), (850, 500), (836, 380), (870, 270)]
mk = np.mean(MO, axis=0)
half = lambda s: join(*[side([tuple(mk + (np.asarray(p) - mk) * f) for p in MO], s * a, s * b, CASE) for f, a, b in ((1.05, 0, 14), (0.98, 14, 96))], *[z2(x, y, r, min(s * 96, s * h), max(s * 96, s * h), CASE, 22, 5) for x, y, r, h in ((1000, 372, 116, 130), (930, 700, 54, 126), (1030, 780, 46, 120), (1040, 610, 62, 116), (900, 560, 50, 116), (990, 500, 40, 112))],
                      *[bar((*mk, s * 98), (*(mk + (np.asarray(p) - mk) * 0.94), s * 98), 9, 12, CASE, (0, 0, 1)) for p in MO[::2]], *[nut(*(mk + (np.asarray(p) - mk) * 1.0), s * 16, s, 9) for p in MO])
put("mission", half(1), half(-1), fig="210")
put("mission", sheet([(820, 860, -110), (820, 900, 110), (1080, 940, 110), (1080, 900, -110)], FRAME, 6), side([(800, 700), (840, 700), (840, 900), (800, 880)], -120, -112, FRAME), fig="203")
put("mission", z2(870, 440, 56, 100, 150, CASE, 22, 6), z2(870, 440, 20, 150, 176, STEEL, 12), side(pill((870, 440), (800, 520), 24, 14), 164, 174, FRAME), hose([(800, 520, 170), (740, 640, 170)], 12, STEEL, 10, 8, 8), sweep([(740, 640, 170), (640, 1000, 60), (560, 1090, -380)], 6, WIRE, 8), fig="209")
put("mission", *[g for x, y, z in ((900, 560, 118), (990, 500, 114)) for g in (disc(18, 0, 50, BLACK, (x, y, z), (0, 0, 1), 14, 4), sweep([(x, y, z + 46), (x - 60, y + 60, z + 60), (x - 80, y + 200, z + 40)], 5, WIRE, 6))], fig="211")
put("mission", z2(1060, 700, 24, 96, 150, CASE, 16), side(pill((1060, 700), (1110, 790), 24, 15), 140, 152, IRON), sweep([(1110, 790, 146), (1060, 1000, 100), (900, 1100, 0)], 7, STEEL, 8), fig="228")
put("mission", tube([(1060, 300, -96), (1180, 280, -160), (1180, 640, -240), (1010, 680, -260)], 24, RUBBER, 60, 12), tube([(870, 290, 96), (820, 260, 60), (820, 260, -60), (870, 290, -96)], 13, STEEL, 30, 10), disc(34, 230, 330, BLACK, (800, 0, -30), n=18, c=6), fig="229")
gz = lambda x, y, r, z0, z1, t=0: join(sprocket(r, z1 - z0, STEEL, (x, y, (z0 + z1) / 2), max(12, int(r / 4)), (0, 0, 1), r * 0.36))
sh = lambda x, y, r=14, a=-92, b=92: z2(x, y, r, a, b, SILVER, 12)
put("missiongear", pulley(930, 700, 86, 136, 196, IRON, 3), sh(930, 700, 16, -96, 200), gz(930, 700, 44, -30, 0), fig="213")
G = {"214": ((1030, 790), [(40, -70, -44)]), "215": ((955, 790), [(34, -40, -16)]), "216": ((1075, 700), [(46, -78, -50)]), "217": ((1040, 610), [(58, -80, -58), (36, -40, -10), (46, 14, 40)]), "218": ((945, 610), [(62, 10, 34), (34, -60, -30)]),
     "220": ((900, 520), [(36, -80, -52), (50, 40, 64), (50, 68, 74), (50, 78, 84)]), "221": ((985, 540), [(56, -46, -24), (24, 20, 60)]), "222": ((1070, 520), [(52, -10, 14), (26, -70, -30)]), "223": ((920, 430), [(48, 30, 70)])}
for f, ((x, y), gs) in G.items():
    put("missiongear", sh(x, y), *[gz(x, y, *q) for q in gs], fig=f)
put("missiongear", pulley(1092, 566, 60, 136, 176, IRON, 2), sh(1092, 566, 16, -92, 180), gz(1092, 566, 40, 20, 40), fig="219")
put("missiongear", gz(1000, 372, 104, -40, 0), z2(1000, 372, 88, 2, 40, CASE, 28, 6), *[gz(1000 + 52 * math.cos(t), 372 + 52 * math.sin(t), 26, 42, 60) for t in np.arange(3) * math.pi * 2 / 3], gz(1000, 372, 24, 42, 60), fig="224")
put("missiongear", *[g for s in (1, -1) for g in (z2(1000, 372, 30, min(s * 64, s * 120), max(s * 64, s * 120), STEEL, 18), z2(1000, 372, 46, min(s * 104, s * 120), max(s * 104, s * 120), SILVER, 22))], fig="225")
axl = [spin([(118, 128), (118, 146), (92, 156), (74, 190), (66, 230), (62, 330), (62, 392), (70, 398), (70, 420), (30, 424)], CASE, (1000, 372, 0), n=30), *[nut(1000 + 104 * math.cos(t), 372 + 104 * math.sin(t), 146) for t in np.arange(10) * math.pi / 5], *[bar((1000 + 80 * math.cos(t), 372 + 80 * math.sin(t), 160), (1000 + 62 * math.cos(t), 372 + 62 * math.sin(t), 320), 10, 24, CASE, (math.cos(t), math.sin(t), 0)) for t in np.arange(6) * math.pi / 3]]
put("axle", both(*axl), fig="212")
put("axle", both(z2(1000, 372, 26, 100, 640, SILVER, 18), z2(1000, 372, 40, 392, 430, STEEL, 20), gz(1000, 372, 92, 104, 128), z2(1000, 372, 36, 560, 600, STEEL, 24)), fig="226")
HS = (815.0, 1010.0)
hx = [block(*HS, 560, 810, -356, -130, CASE, 22), block(HS[0] + 20, HS[1] - 20, 540, 830, -330, -200, CASE, 14), block(HS[0] + 30, HS[1] - 30, 590, 780, -396, -356, CASE, 12), *[z2(x, y, 40, -410, -396, CASE, 20, 4) for x in (870, 955) for y in (640, 735)], *[z2(x, y, 22, -130, -100, STEEL, 12) for x in (870, 955) for y in (640, 735)]]
put("hst", *hx, *[block(x - 26, x + 26, 806, 850, -300, -250, DARK, 6) for x in (860, 965)], *[disc(20, 0, 26, STEEL, (HS[1], y, z), (1, 0, 0), 12) for y in (610, 740) for z in (-300, -200)], *[nut(x, y, -396, -1, 10) for x in (850, 912, 975) for y in (604, 766)], fig="227")
put("drivebelt", belt([(EX, EY, 100), (930, 700, 86)], 150, 18, 11), belt([(EX, EY, 100), (930, 700, 86)], 172, 18, 11), pulley(1080, 745, 40, 138, 186, STEEL, 1), bar((1080, 745, 200), (1180, 640, 200), 12, 40, FRAME), cylinder((1180, 640, 200), (1230, 560, 200), 16, GOLD, 0.6), fig="204")

CC = (1000.0, 1180.0)                                  # 카운터케이스 가운데(주축)
co_ = [(880, 1000), (1110, 1000), (1120, 1120), (1112, 1290), (1050, 1340), (900, 1340), (872, 1240), (866, 1090)]
ck2 = np.mean(co_, axis=0)
put("counter", side(co_, 270, 470, CASE), side([tuple(ck2 + (np.asarray(p) - ck2) * 1.06) for p in co_], 262, 280, CASE), side([tuple(ck2 + (np.asarray(p) - ck2) * 1.05) for p in co_], 460, 474, CASE), side([tuple(ck2 + (np.asarray(p) - ck2) * 0.92) for p in co_], 474, 500, CASE), *[z2(x, y, r, 500, 516, CASE, 20, 4) for x, y, r in ((1000, 1180, 56), (930, 1080, 40), (1050, 1080, 38))], *[nut(*(ck2 + (np.asarray(p) - ck2) * 1.0), 474, 1, 9) for p in co_],
    spin([(100, 262), (100, 250), (70, 246), (60, 236)][::-1], CASE, (*CC, 0), n=24), *[z2(x, y, r, 516, 690, CASE, 22, 6) for x, y, r in ((1000, 1180, 46), (1050, 1080, 34))], fig="231")
put("counter", block(890, 1090, 1340, 1366, 286, 456, IRON, 5), block(900, 1080, 1366, 1420, 300, 440, CASE, 8), *[disc(12, 1420, 1450, BLACK, (x, 0, z), n=12) for x in (930, 990, 1050) for z in (330, 410)], tube([(890, 1100, 300), (820, 1100, 280), (820, 960, 240)], 15, RUBBER, 40, 10), fig="230")
put("counter", bar((880, 990, 300), (880, 660, 316), 60, 40, FRAME), bar((1110, 990, 300), (1110, 660, 290), 60, 40, FRAME), bar((870, 994, 300), (1130, 994, 300), 90, 12, FRAME), bar((1060, 1010, 640), (1240, 1010, 640), 50, 14, FRAME), fig="239")
put("counter", block(910, 1070, 1420, 1450, 316, 424, CASE, 6), *[disc(18, 0, 40, STEEL, (x, 1436, z), (0, 0, 1 if z > 370 else -1), 12) for x in (940, 1000, 1050) for z in (424, 316)], *[block(x - 20, x + 20, 1450, 1500, 340, 400, BLACK, 5) for x in (950, 1030)], fig="368")
ci = lambda x, y, gs, a=284, b=456, r=15: [z2(x, y, r, a, b, SILVER, 12), *[sprocket(q, w1 - w0, STEEL, (x, y, (w0 + w1) / 2), max(12, int(q / 4)), (0, 0, 1), q * 0.36) for q, w0, w1 in gs]]
put("countergear", pulley(*CC, 118, 196, 250, IRON, 3), *ci(*CC, [(50, 300, 324)], 190, 460, 20), *[z2(*CC, 54, z, z + 5, GREY, 22) for z in range(336, 396, 9)], fig="232")
put("countergear", *ci(930, 1080, [(48, 296, 320), (34, 340, 364), (42, 390, 414)]), *ci(890, 1200, [(40, 380, 400)]), fig="233")
put("countergear", *ci(930, 1290, [(36, 420, 440)]), sprocket(52, 10, GREY, (1040, 1270, 436), 16, (0, 0, 1), 18), vloop(convex([(930 + 40 * math.cos(t), 1290 + 40 * math.sin(t)) for t in np.arange(12) * math.pi / 6] + [(1040 + 54 * math.cos(t), 1270 + 54 * math.sin(t)) for t in np.arange(12) * math.pi / 6]), 436, 22, 7, 10, CHAIN), fig="234")
put("countergear", *ci(1050, 1080, [(46, 330, 350)], 284, 760, 17), pulley(1050, 1080, 116, 716, 756, IRON, 2), fig="235")
put("countergear", *ci(1000, 1180, [(44, 420, 440)], 440, 780, 17), pulley(1000, 1180, 78, 740, 780, IRON, 2), fig="236")
put("countergear", *ci(1080, 1200, [(38, 300, 330)], 284, 640, 14), pulley(1080, 1200, 50, 600, 640, IRON, 2), pulley(1140, 1120, 30, 604, 636, STEEL, 1), fig="237")
put("countergear", side(pill((900, 1130), (850, 1230), 24, 16), 502, 514, FRAME), z2(900, 1130, 14, 440, 530, STEEL, 12), block(830, 870, 1230, 1330, 490, 530, BLACK, 6), fig="238")
put("threshdrive", *[belt([(EX, EY, 100), (*CC, 118)], z, 14, 11) for z in (206, 223, 240)], pulley(1010, 1030, 34, 200, 246, STEEL, 1), side([(1230, 830), (1244, 830), (1244, 1080), (1230, 1080)], 180, 260, FRAME), fig="205")
put("threshdrive", sweep([(1080, 1200, 640), (1080, 1200, 820)], 17, STEEL, 14), *[z2(1080, 1200, 34, z, z + 26, IRON, 16, 4) for z in (650, 790)], block(1040, 1120, 1150, 1180, 700, 780, FRAME, 5), cylinder((1140, 1120, 660), (1200, 1000, 660), 14, GOLD, 0.6), block(1160, 1230, 1190, 1270, 700, 780, BLACK, 10), fig="206")
ZW = 610.0
hb = [belt([(916.99, 623.13, 156), (1050, 1080, 92)], ZW + dz, 15, 11) for dz in (-17, 17)] + [pulley(1050, 1080, 92, ZW - 34, ZW + 34, DARK, 2), pulley(1090, 850, 40, ZW - 30, ZW + 30, STEEL, 1), bar((1090, 850, ZW - 44), (1200, 800, ZW - 44), 14, 34, FRAME), hose([(1180, 800, ZW - 44), (1230, 700, ZW - 44)], 13, GOLD, 9, 10, 8)]
mesh["hdrive"] = join(mesh["hdrive"], *hb)

FV, FVr = (1560.0, 850.0), 160.0
put("sidebelts", spin([(40, 960), (150, 966), (FVr, 978), (120, 990), (FVr - 6, 1004), (60, 1014), (30, 1014)], IRON, (*FV, 0), n=30), spin([(30, 962), (92, 966), (98, 976), (74, 988), (98, 1000), (92, 1010), (30, 1012)], IRON, (1310, 1010, 0), n=26), z2(1310, 1010, 18, 900, 1020, STEEL, 12), side(pill((1310, 1010), (1430, 1090), 40, 26), 944, 954, FRAME), block(1400, 1470, 1080, 1160, 940, 990, BLACK, 8), fig="143")
put("sidebelts", belt([(*FV, 132), (1310, 1010, 82)], 990, 20, 11), pulley(1470, 1020, 30, 978, 1002, STEEL, 1), side(pill((1470, 1020), (1560, 1060), 22, 16), 966, 976, FRAME), hose([(1560, 1060, 972), (1700, 1010, 972)], 12, STEEL, 11, 8, 12), fig="144")
put("sidebelts", pulley(1950, 760, 104, 976, 1004, IRON, 1), belt([(*FV, 60), (1950, 760, 104)], 990, 16, 11), pulley(1780, 690, 30, 978, 1002, STEEL, 1), side(pill((1780, 690), (1700, 740), 22, 15), 962, 974, FRAME), fig="145")
put("sidebelts", belt([(1050, 1080, 116), (1310, 1010, 60)], 746, 16, 11), belt([(1050, 1080, 116), (1310, 1010, 60)], 726, 16, 11), pulley(1310, 1010, 60, 716, 756, IRON, 2), pulley(1190, 1100, 30, 718, 754, STEEL, 1), z2(1310, 1010, 18, 700, 930, STEEL, 12), hose([(1190, 1110, 736), (1230, 1200, 736)], 12, STEEL, 11, 8, 8), fig="146")
put("sidebelts", pulley(2560, 790, 112, 976, 1004, IRON, 1), belt([(1950, 760, 104), (2560, 790, 112), (2130, 800, 40)], 1012, 16, 11), pulley(1950, 760, 104, 1004, 1022, IRON, 1), pulley(2130, 800, 40, 1000, 1024, IRON, 1), pulley(2300, 690, 30, 1000, 1024, STEEL, 1), side(pill((2300, 690), (2380, 740), 22, 15), 984, 996, FRAME), fig="147")
put("sidebelts", pulley(3160, 1060, 128, 976, 1002, IRON, 1), belt([(2560, 790, 70), (3160, 1060, 128)], 990, 14, 10), pulley(2820, 960, 28, 978, 1002, STEEL, 1), side(pill((2820, 960), (2760, 1040), 20, 14), 964, 976, FRAME), hose([(2760, 1040, 970), (2700, 1140, 970)], 11, STEEL, 11, 8, 8), fig="148")
put("sidebelts", belt([(2560, 790, 84), (3672, 1390, 100)], 1040, 16, 11), pulley(2560, 790, 84, 1028, 1052, IRON, 1), belt([(2560, 790, 84), (3672, 1390, 100)], 1058, 16, 11), pulley(2560, 790, 84, 1052, 1070, IRON, 1), fig="149")
put("sidebelts", pulley(3100, 1050, 34, 1030, 1068, STEEL, 1), side(pill((3100, 1050), (3000, 960), 24, 16), 1016, 1028, FRAME), hose([(3000, 960, 1022), (2880, 1040, 1022)], 12, STEEL, 11, 8, 10), sweep([(3000, 960, 1010), (3000, 960, 1040)], 14, STEEL, 12), fig="150")

vv = [block(560, 800, 660, 730, -800, -440, CASE, 8), block(580, 780, 730, 790, -780, -460, CASE, 6)]
vv += [g for i, z in enumerate(np.linspace(-750, -490, 6)) for g in (block(540, 566, 676, 716, z - 16, z + 16, BLACK, 4), disc(15, 0, 40, STEEL, (800, 700, z), (1, 0, 0), 12), disc(14, 790, 826, DARK, (620 + (i % 2) * 90, 0, z), n=12))] + [z2(EX - 60, EY - 60, 42, EA - 130, EA - 30, CASE, 20, 6), block(EX - 100, EX - 20, EY - 100, EY - 20, EA - 150, EA - 126, CASE, 6)]
put("valve", *vv, fig="255")
put("hydpipe", tube([(980, 1450, 370), (980, 1560, 330), (1200, 1560, 60), (1180, 1100, 60), (900, 900, -80), (700, 800, -460)], 15, RUBBER, 80, 10), tube([(1050, 1450, 340), (1140, 1500, 300), (1150, 1320, 100), (EX - 60, EY - 40, EA - 80)], 11, RUBBER, 80, 10), fig="257")
put("hydpipe", block(985, 1240, 1080, 1480, -1030, -1004, (0.24, 0.25, 0.27), 4), *[block(990, 1235, y, y + 5, -1034, -1000, GREY) for y in range(1100, 1470, 24)], disc(46, 780, 930, YELLOW, (760, 0, -120), n=22, c=8), disc(50, 930, 960, CASE, (760, 0, -120), n=20), tube([(760, 950, -120), (820, 980, -160), (1010, 740, -300)], 15, RUBBER, 60, 10), tube([(1010, 610, -200), (1060, 600, -200), (1060, 1000, -900), (1010, 1070, -1016)], 14, RUBBER, 80, 10), fig="258")
put("hydpipe", *[tube(q, 9, STEEL, 50, 8) for q in ([(700, 800, -520), (720, 860, -300), (760, 560, 40), (840, 480, 60)], [(740, 800, -580), (820, 640, -420), (1330, 640, -240), (1360, 610, 200)], [(740, 800, -640), (840, 640, -460), (2380, 660, -240), (2400, 610, 200)], [(760, 800, -700), (900, 640, -500), (3400, 680, -200), (3480, 1200, -40), (3500, 2380, -20)])], fig="259")
put("hydpipe", tube([(680, 800, -480), (760, 960, -200), (760, 960, -130)], 16, RUBBER, 60, 10), tube([(660, 740, -800), (640, 760, -900), (900, 1100, -960), (1000, 1090, -1010)], 16, RUBBER, 60, 10), tube([(560, 700, -600), (480, 680, -500), (480, 660, 100), (700, 620, 260)], 12, RUBBER, 60, 10), fig="260")
la, lb_ = np.array((840.0, 430.0, 60.0)), np.array(head.Q(250, -60, 60.0))
put("headlift", cylinder(la, lb_, 42, BLACK, 0.5, 0.62), bar(la + (0, 20, -60), la + (0, 20, 60), 70, 90, FRAME), bar(lb_ + (0, 10, -50), lb_ + (0, 10, 50), 60, 40, FRAME), fig="263")
put("headlift", *[g for z in (-250, 500) for g in (side([(860, 500), (1010, 500), (1000, 640), (970, 700), (880, 700), (850, 620)], z, z + 40, FRAME), z2(916, 640, 60, z - 8, z + 48, CASE, 22, 5), nut(870, 690, z + 48), nut(964, 690, z + 48))], tube([(870, 690, 560), (820, 760, 600), (760, 760, 640)], 11, STEEL, 40, 8), fig="264")

# ══ 운전석 · 조작 ═══════════════════════════════════════════════════════
WC, WN = np.array((660.0, 1690.0, -520.0)), np.array((-0.42, 0.9, 0.0))   # 핸들 가운데와 축
WN = WN / np.linalg.norm(WN)
put("steering", bar((560, 1060, -520), (600, 1480, -520), 90, 60, FRAME), side([(540, 1050), (640, 1050), (640, 1200), (590, 1260)], -590, -582, FRAME), side([(540, 1050), (640, 1050), (640, 1200), (590, 1260)], -458, -450, FRAME), bar((590, 1400, -640), (590, 1400, -400), 60, 14, FRAME), block(630, 660, 1420, 1500, -430, -400, BLACK, 5), fig="240")
put("steering", ringed(168, 13, BLACK, WC, WN, 40, 8), *[sweep([WC + np.cross(WN, (0, 0, 1)) * 40 * math.cos(t) + np.array((0, 0, 1)) * 40 * math.sin(t) - WN * 20, WC + np.cross(WN, (0, 0, 1)) * 160 * math.cos(t) + np.array((0, 0, 1)) * 160 * math.sin(t)], 11, BLACK, 8) for t in (0.5, 2.64, 4.71)], disc(48, -34, 6, BLACK, WC, WN, 20, 8),
    disc(20, -240, -30, STEEL, WC, WN, 12), disc(34, -190, -60, BLACK, WC, WN, 16, 6), sweep([WC - WN * 70 + (0, 0, 30), WC - WN * 40 + (0, 0, 190)], 6, BLACK, 8), fig="241")
put("steering", block(640, 800, 1390, 1470, -600, -440, CASE, 16).turn((0, 0, 1), -8, (720, 1430, 0)), *[disc(24, 1460, 1484, CASE, (x, 0, z), n=16) for x in (690, 760) for z in (-560, -480)], hose([(700, 1400, -480), (680, 1300, -440), (620, 1200, -440)], 9, RUBBER, 14, 8, 12), fig="242")
CONS = [(480, 1540), (480, 1590), (620, 1640), (1140, 1660), (1140, 1600), (620, 1560)]
put("sidecol", side(CONS, -190, -34, (0.30, 0.31, 0.33)), side([(480, 1060), (850, 1060), (880, 1400), (1140, 1430), (1140, 1600), (620, 1560), (480, 1540)], -186, -178, PLATE), block(960, 1130, 1656, 1690, -180, -50, BLACK, 10), *[bar((x, 1645, -112), (x + 90, 1650, -112), 100, 6, BLACK) for x in (690, 830)], fig="245")
put("sidecol", *[block(x, x + 24, 1652, 1672, z, z + 18, c, 3) for i, x in enumerate(range(660, 940, 44)) for z, c in ((-80, GREY), (-150, AMBER if i % 3 == 0 else GREY))], *[block(700 + k * 110, 790 + k * 110, 1470, 1550, -176, -140, BLACK, 5) for k in range(3)], block(980, 1080, 1480, 1580, -176, -120, BLACK, 6), fig="246")
scrn = lambda *rs: join(*rs).turn((0, 0, 1), 32, (560, 1800, 0))
put("frontcol", scrn(block(536, 590, 1730, 1880, -640, -400, BLACK, 14), block(590, 594, 1750, 1866, -622, -418, (0.20, 0.36, 0.42)), *[block(590, 597, 1734, 1746, z, z + 26, GREY) for z in (-600, -540, -480)]), loft([[(560 + 60 * k * math.cos(t) + (y - 1200) * 0.09, y, -520 + 78 * k * math.sin(t)) for t in np.arange(16) * math.pi / 8] for y, k in ((1200, 0.9), (1420, 1.15), (1640, 1.2), (1740, 0.9))], (0.26, 0.27, 0.29)), fig="249")
put("levers", bar((800, 1180, -330), (800, 1440, -330), 14, 60, FRAME), disc(56, -346, -318, IRON, (800, 1360, 0), (0, 0, 1), 20), disc(70, -340, -326, RUBBER, (800, 1360, 0), (0, 0, 1), 20), tube([(800, 1360, -350), (800, 1360, -372), (770, 1700, -372)], 11, STEEL, 20, 10), spin([(14, 0), (24, 20), (28, 80), (24, 140), (30, 170), (22, 196), (6, 204)], BLACK, (770, 1690, -372), (-0.1, 1, 0), 18, True), fig="251")
put("levers", tube([(700, 1090, -250), (700, 1090, -230), (730, 1560, -230)], 9, STEEL, 20, 8), disc(24, 1560, 1624, BLACK, (732, 0, -230), n=16, c=10), sweep([(700, 1090, -300), (700, 1090, -120)], 13, FRAME, 10), bar((700, 1090, -290), (640, 1060, -290), 14, 26, FRAME), fig="252")
put("levers", sweep([(640, 1050, -290), (900, 960, -60), (1050, 860, 60), (1090, 800, 146)], 7, STEEL, 8), *[disc(14, -12, 12, IRON, p, (0, 0, 1), 12) for p in ((640, 1050, -290), (1090, 800, 146))], fig="253")
put("levers", tube([(1010, 1500, -120), (1010, 1660, -112), (1030, 1800, -112)], 9, STEEL, 20, 8), disc(22, 1790, 1850, YELLOW, (1034, 0, -112), n=16, c=9), block(980, 1050, 1440, 1510, -160, -90, FRAME, 6), sweep([(1010, 1460, -100), (980, 1300, 100), (880, 1230, 480)], 6, WIRE, 8), fig="254")
put("brake", tube([(560, 1380, -380), (560, 1380, -340), (530, 1160, -340), (560, 1110, -340)], 11, STEEL, 30, 8), bar((550, 1106, -390), (550, 1106, -290), 70, 12, RUBBER, (0.4, 1, 0)), sweep([(560, 1380, -470), (560, 1380, -330)], 13, FRAME, 10), sweep([(560, 1090, -340), (640, 1000, -200), (760, 640, 160)], 6, WIRE, 8), fig="250")
SEAT = (0.19, 0.195, 0.21)
cush = lambda pts, z0, z1, c, k=24: loft([[(*p, z) for p in [tuple(np.mean(pts, axis=0) + (np.asarray(q) - np.mean(pts, axis=0)) * f) for q in pts]] for z, f in ((z0, 0.86), (z0 + k, 1), (z1 - k, 1), (z1, 0.86))], c)
put("seat", cush([(840, 1560), (850, 1620), (1130, 1600), (1200, 1580), (1200, 1530), (860, 1530)], -790, -270, SEAT), cush([(1100, 1590), (1160, 1590), (1270, 2080), (1240, 2130), (1190, 2120)], -770, -290, SEAT), cush([(1210, 2110), (1262, 2110), (1290, 2270), (1240, 2280)], -650, -410, SEAT),
    *[tube([(1200, 1760, z), (1170, 1790, z), (930, 1800, z)], 26, BLACK, 30, 12) for z in (-820, -240)], fig="271")
put("seat", block(870, 1190, 1500, 1530, -740, -320, FRAME, 6), *[bar((860, 1484, z), (1190, 1484, z), 30, 26, IRON) for z in (-690, -370)], block(900, 1160, 1420, 1472, -700, -360, BLACK, 14), tube([(880, 1490, -690), (820, 1500, -690), (820, 1500, -370), (880, 1490, -370)], 8, STEEL, 20, 8), fig="272")
put("floor", block(392, 840, 1052, 1062, R0 + 60, -200, RUBBER, 3), *[bar((x, 1064, R0 + 80), (x, 1064, -220), 8, 6, DARK) for x in range(420, 830, 34)], fig="265")
put("floor", sheet([(380, 1030, -1060), (380, 1030, -40), (520, 700, -40), (520, 700, -1060)], BODY, 5), sheet([(520, 700, -1060), (520, 700, -40), (580, 640, -40), (580, 640, -1060)], BODY, 5), bar((500, 760, -1050), (500, 760, -50), 60, 10, FRAME), fig="266")
put("floor", *[g for z in (-900, -160) for g in (disc(46, 1374, 1400, RUBBER, (1120, 0, z), n=18, c=6), disc(58, 1366, 1376, FRAME, (1120, 0, z), n=18), disc(12, 1340, 1414, STEEL, (1120, 0, z), n=8))], fig="267")
put("floor", *[g for z in (-860, -200) for g in (z2(500, 960, 40, z - 30, z + 30, CASE, 18, 5), z2(500, 960, 14, z - 60, z + 60, STEEL, 10), side([(470, 900), (540, 900), (530, 1030), (480, 1030)], z - 44, z - 34, FRAME), side([(470, 900), (540, 900), (530, 1030), (480, 1030)], z + 34, z + 44, FRAME))], fig="268")
put("floor", cylinder((600, 700, -1000), (760, 1010, -1000), 18, BLACK, 0.4, 0.55), side(pill((600, 700), (560, 660), 24, 18), -992, -982, FRAME), side(pill((760, 1010), (800, 1030), 22, 16), -992, -982, FRAME), fig="269")
stp = []
for y, x0, x1, d in ((850, 500, 820, 0), (530, 520, 840, 30)):
    stp += [bar(((x0 + x1) / 2, y, -1084 - d), ((x0 + x1) / 2, y, -1010 - d), x1 - x0, 22, RED, (0, 1, 0)), *[disc(11, y + 11, y + 14, BLACK, (x, 0, -1048 - d), n=10) for x in range(x0 + 34, x1 - 20, 46)], bar((x0, y - 16, -1086 - d), (x1, y - 16, -1086 - d), 8, 46, RED)]
stp += [bar((x, 540, -1106), (x + 12, 850, -1080), 26, 14, RED, (1, 0, 0)) for x in (530, 800)] + [side([(560, 560), (870, 560), (870, 1040), (560, 1040)], -1010, -1002, BODY), side([(880, 640), (1230, 640), (1230, 800), (900, 1000)], -1060, -1052, BODY)]
put("floor", *stp, fig="270")
put("floor", tube([(560, 1070, R0 + 60), (560, 1190, R0 + 56), (690, 1230, R0 + 56), (740, 1070, R0 + 60)], 17, BLACK, 50, 10), fig="273")
put("floor", *[sheet([(*np.add(a, (6, -10)), R0 + 70), (*np.add(b, (6, -10)), R0 + 70), (*np.add(b, (6, -10)), L0 - 70), (*np.add(a, (6, -10)), L0 - 70)], (0.36, 0.35, 0.33), 12) for a, b in zip(STEP, STEP[1:])], fig="274")
put("aircon", loft([[(x, y, z) for x, z in ((960, -860), (1330, -860), (1370, -700), (1370, -380), (1330, -220), (960, -220))] for y in (2606, 2690)], BLACK), disc(110, 2560, 2606, DARK, (1240, 0, -700), n=24, c=8), *[tube([(1370, 2650, z), (1410, 2650, z), (1410, 2400, L0 - 4), (1330, 1700, L0 - 2)], 13, RUBBER, 60, 10) for z in (-420, -460)], fig="309")
put("aircon", loft([[(x, y, z) for x, z in ((980, -840), (1310, -840), (1350, -690), (1350, -390), (1310, -240), (980, -240))] for y in (2690, 2706)], CASE), *[block(1000, 1090, 2560, 2606, z, z + 6, SILVER) for z in range(-620, -240, 16)], block(996, 1096, 2556, 2562, -630, -236, CASE), fig="310")
put("aircon", block(1690, 1706, 1290, 1650, -1040, -700, (0.24, 0.25, 0.27), 3) if NEW else block(1600, 1616, 1720, 2020, -1040, -640, (0.24, 0.25, 0.27), 3), z2(1000, 1500, 32, -1040, -1000, BLACK, 14), *[tube(q, 8, STEEL, 60, 8) for q in ([(1410, 2620, -440), (1430, 2300, -100), (1430, 2060, -640), (1610, 2030, -700)], [(1330, 1700, 30), (1330, 1400, -40), (EX - 40, EY + 330, EA + 10)])], disc(30, 1450, 1640, SILVER, (1660, 0, -640), n=16, c=8), fig="311")
put("aircon", bar((300, 2600, -900), (1300, 2620, -900), 40, 26, FRAME), bar((300, 2600, -180), (1300, 2620, -180), 40, 26, FRAME), *[bar((x, 2600 + x * 0.015, -900), (x, 2600 + x * 0.015, -180), 40, 20, FRAME) for x in (320, 640, 940)], fig="312")
put("aircon", *[tube([(1380, 1760, z), (1380, 1700, z), (1300, 1660, z - 60), (1290, 1400, z - 160), (EX + 60, EY + 240, EA + 60)], 11, RUBBER, 50, 10) for z in (-40, -10)], fig="313")
put("aircon", loft([[(x, y, z) for y, z in ((2600, -640), (2660, -640), (2660, -420), (2600, -420))] for x in (420, 960)], (0.30, 0.31, 0.33)), *[loft([[(420, y, z) for y, z in ((2600, c - 60), (2650, c - 60), (2650, c + 60), (2600, c + 60))], [(360, y, z) for y, z in ((2590, e - 90), (2640, e - 90), (2640, e + 90), (2590, e + 90))]], (0.30, 0.31, 0.33)) for c, e in ((-600, -780), (-460, -280))], fig="314")
put("aircon", z2(EX + 180, EY + 120, 58, -700, -590, CASE, 24, 8), pulley(EX + 180, EY + 120, 56, -730, -702, DARK, 1), side([(EX + 110, EY + 40), (EX + 250, EY + 40), (EX + 250, EY + 200), (EX + 110, EY + 200)], -588, -578, FRAME), belt([(EX + 180, EY + 120, 50), (EX, EY, 84)], -738, 14, 8), fig="319")
if NEW:
    put("aircon", loft([[(x, y, z) for x, z in ((1220, -700), (1330, -700), (1330, -420), (1220, -420))] for y in (1700, 2420)], BLACK), block(1330, 1344, 1760, 2100, -680, -440, GREY, 4), *[bar((1346, y, -670), (1346, y, -450), 4, 10, DARK) for y in range(1780, 2090, 30)], fig="b308")

# ══ 그레인탱크 · 오거 ═════════════════════════════════════════════════════
TK = (0.72, 0.74, 0.76)
top_ = [(1400, 2440), (1720, 2520), (2180, 2560), (2780, 2566), (3380, 2340)] if not NEW else [(1400, 2380), (1880, 2350), (2200, 2300), (3400, 2080)]
front_x = 1830
TB = (-1036.0, -74.0)
put("tank", side([(front_x, 1760), (1400, 1760), *top_, (3400, 900), (1900, 900), (front_x, 1100)], TB[0], TB[0] + 6, TK), side([(front_x, 1760), (1400, 1760), *top_, (3400, 900), (1900, 900), (front_x, 1100)], TB[1] - 6, TB[1], TK),
    *[sheet([(*a, TB[0]), (*b, TB[0]), (*b, TB[1]), (*a, TB[1])], TK, 6) for a, b in zip(top_, top_[1:])], *[sheet([(*a, TB[0]), (*b, TB[0]), (*b, TB[1]), (*a, TB[1])], TK, 6) for a, b in (((1400, 1760), top_[0]), ((1400, 1760), (front_x, 1760)), ((front_x, 1760), (front_x, 1100)), ((3400, 900), top_[-1]))],
    *[sheet([(1900, 1000, TB[0]), (3400, 1000, TB[0]), (3400, 760, -240), (1900, 760, -240)], TK, 6), sheet([(1900, 960, TB[1]), (3400, 960, TB[1]), (3400, 760, -150), (1900, 760, -150)], TK, 6)], *[block(x, x + 420, y - 4, y + 10, -860, -260, WHITE, 5) for x, y in ((2240, 2566 if not NEW else 2296),)], *[bar((x, 1100, TB[1] + 4), (x, 2240 if not NEW else 2000, TB[1] + 4), 40, 10, TK) for x in (2100, 2650, 3150)], fig="345")
ty = 2440 if not NEW else 2300
put("tank", loft([[(x, y, z) for y, z in ((2070, 120), (2070 + 170, 120), (ty, TB[1]), (2130, TB[1]))] for x in (1330, 1900)], RED), sheet([(1420, 2240 - 14, 122), (1800, 2240 - 14, 122), (1800, 2100, 124), (1420, 2100, 124)], BLACK, 4), tube([(1330, 2050, 60), (1290, 2060, 40), (1262, 1960, 14)], 16, FRAME, 40, 8), fig="349")
put("tank", bar((1262, 1980, 40), (1262, 2140, 40), 50, 14, FRAME), side(pill((1262, 2100), (1330, 2180), 26, 18), 30, 40, FRAME), sweep([(1330, 2180, 24), (1700, 1980, -30), (3300, 1500, -50), (3400, 1100, -50)], 8, STEEL, 8), bar((3400, 1140, -50), (3480, 960, -50), 12, 40, FRAME), disc(18, 0, 90, BLACK, (3480, 960, -50), (0.4, -0.9, 0), 12), fig="350")
put("tank", sheet([(1960, 1180, -980), (3340, 1180, -980), (3340, 900, -420), (1960, 900, -420)], STEEL, 6), sweep([(1880, 1184, -986), (3440, 1184, -986)], 15, STEEL, 12), *[sheet([(x, 1190, -980), (x + 8, 1190, -980), (x + 8, 930, -430), (x, 930, -430)], GREY, 14) for x in (2200, 2650, 3100)], xp(1800, 1824, 90, 1184, -986, 1), fig="354")
AYz = (800.0, -196.0)
put("lowauger", screw((1880, *AYz), (3470, *AYz), 84, 150, STEEL, 24, 14), xp(1770, 1800, 120, *AYz, 1), front([(-300, 690), (-90, 690), (-90, 960), (-300, 960)], 1850, 1858, FRAME), ax(52, 1802, 1850, CASE, *AYz, 20, 5), fig="336")
PXZ = (3560.0, -130.0)
put("lowauger", loft([[(3400, AYz[0] + 100 * math.cos(t), AYz[1] + 100 * math.sin(t)) for t in np.arange(18) * math.pi / 9], [(3480, AYz[0] + 104 * math.cos(t), (AYz[1] + PXZ[1]) / 2 + 104 * math.sin(t)) for t in np.arange(18) * math.pi / 9], [(3600, AYz[0] + 80 * math.cos(t), PXZ[1] + 90 * math.sin(t)) for t in np.arange(18) * math.pi / 9]], CASE), disc(106, 700, 940, CASE, (PXZ[0], 0, PXZ[1]), n=26, c=16), disc(120, 940, 960, CASE, (PXZ[0], 0, PXZ[1]), n=26), disc(60, 640, 702, CASE, (PXZ[0], 0, PXZ[1]), n=20, c=8), block(3560, 3700, 760, 860, -190, -70, CASE, 14), fig="337")
put("upauger", bar((3476, 640, 40), (3476, 2060, 40), 60, 60, FRAME), *[bar((3476, y, 40), (3560, y, 0), 40, 60, FRAME) for y in (1000, 1500, 1980)], block(3440, 3520, 640, 656, 0, 90, FRAME), bar((3450, 2040, 40), (3000, 2030, 20), 40, 40, FRAME), fig="338")
put("upauger", disc(96, 960, 2330, WHITE, (PXZ[0], 0, PXZ[1]), n=30), *[disc(112, y, y + 26, WHITE, (PXZ[0], 0, PXZ[1]), n=30) for y in (962, 1960, 2304)], *[disc(104, y, y + 50, BLACK, (PXZ[0], 0, PXZ[1]), n=30) for y in (1470, 1890)], screw((PXZ[0], 2330, PXZ[1]), (PXZ[0], 2470, PXZ[1]), 78, 120, STEEL, 20, 12), fig="339")
put("upauger", sprocket(150, 18, IRON, (PXZ[0], 1870, PXZ[1]), 44, (0, 1, 0), 0), block(3640, 3760, 1900, 2080, -200, -90, BLACK, 12), disc(44, 2080, 2170, BLACK, (3700, 0, -145), n=18, c=6), sprocket(44, 22, STEEL, (3700, 1870, -145), 13, (0, 1, 0), 16), block(3620, 3770, 1884, 1900, -230, -60, FRAME, 4), fig="351")
JP = np.array((3560.0, 2560.0, -130.0))                # 오거가 꺾이는 곳
PE = np.array((330.0, 2470.0, 330.0))                  # 오거 앞 끝
pd = (PE - JP) / np.linalg.norm(PE - JP)
put("augerjoint", disc(110, 2330, 2660, CASE, (JP[0], 0, JP[2]), n=30, c=20), disc(124, 2350, 2374, CASE, (JP[0], 0, JP[2]), n=30), disc(112, 60, 290, CASE, JP, pd, 30, 10), disc(126, 290, 312, CASE, JP, pd, 30), disc(116, 312, 420, BLACK, JP, pd, 30), disc(84, 110, 150, CASE, JP, -pd, 24, 8), disc(46, 150, 260, BLACK, JP, -pd, 20, 6), fig="340")
put("augerjoint", block(JP[0] - 60, JP[0] + 160, 2660, 2720, JP[2] - 60, JP[2] + 60, CASE, 14), sprocket(48, 10, GREY, (JP[0], 2734, JP[2]), 12, (0, 1, 0), 16), sprocket(48, 10, GREY, (JP[0] + 100, 2734, JP[2]), 12, (0, 1, 0), 16), loop(pill((JP[0], JP[2]), (JP[0] + 100, JP[2]), 50, 50), 2734, 22, 8, 12, CHAIN), fig="341")
up_ = np.array((0, 1.0, 0)); sd_ = np.cross(pd, up_)
put("augerjoint", cylinder(JP + sd_ * -170 + (40, -190, 0), JP + pd * 330 + sd_ * -170 + (0, 60, 0), 40, BLACK, 0.5, 0.6), *[bar(JP + sd_ * k + (60, -230, 0), JP + sd_ * k + (60, 90, 0), 110, 10, FRAME, (1, 0, 0)) for k in (-210, -130)], bar(JP + pd * 330 + sd_ * -210 + (0, 60, 0), JP + pd * 330 + sd_ * 60 + (0, 126, 0), 60, 14, FRAME), fig="342")
q0, q1 = JP + pd * 420, PE - pd * 60
put("augerpipe", sweep([q0, q1], 104, WHITE, 32), *[sweep([p, p + pd * 26], 116, WHITE, 32) for p in (q0, (q0 + q1) / 2, q1 - pd * 26)], *[bar(q0 + sd_ * k + up_ * 88, q1 + sd_ * k + up_ * 88, 22, 26, WHITE) for k in (-60, 60)], sweep([q0 + sd_ * 100 + up_ * 60, q1 + sd_ * 100 + up_ * 60], 9, WIRE, 8), screw(q1, PE + pd * 130, 80, 140, STEEL, 22, 14), fig="343")
OX, OZ = PE[0], PE[2]
put("augerpipe", loft([[(OX + dx * k, y, OZ + dz * k + (y - 2300) * -0.0) for dx, dz in ((-160, -110), (150, -110), (150, 110), (-160, 110))] for y, k in ((1900, 0.9), (2160, 1), (2590, 1), (2640, 0.86))], WHITE), loft([[(OX + dx, y, OZ + dz) for dx, dz in ((-140, -96), (130, -96), (130, 96), (-140, 96))] for y in (1820, 1900)], (0.30, 0.42, 0.40)), block(OX + 20, OX + 150, 2480, 2610, OZ + 110, OZ + 190, CASE, 10), *[disc(13, 0, 80, BLACK, (OX - 100, 2470 + k, OZ + 110), (0, 0.2, 1), 12) for k in (0, 60)], bar((OX - 162, 2300, OZ - 60), (OX - 162, 2300, OZ + 60), 4, 26, YELLOW), sweep([(OX - 60, 2150, OZ + 122), (OX + 20, 2420, OZ + 122)], 6, STEEL, 8), fig="344")
put("augerpipe", block(2300, 2420, 2575 if not NEW else 2300, 2620 if not NEW else 2345, -300, -200, BLACK, 8), sweep([(2400, 2600 if not NEW else 2330, -210), (2420, 2900 if not NEW else 2640, -210)], 5, BLACK, 6), hose([(2300, 2590 if not NEW else 2320, -250), (2100, 2450, -90), (1700, 2350, -60)], 6, WIRE, 14, 8, 16), fig="355")
if NEW:
    put("augerpipe", loft([[(OX + dx * k, y, OZ + dz * k) for dx, dz in ((-130, -90), (120, -90), (120, 90), (-130, 90))] for y, k in ((1640, 1.0), (1810, 1.02))], (0.24, 0.25, 0.27)), sweep([(OX - 130, 1810, OZ - 100), (OX - 130, 1810, OZ + 100)], 10, STEEL, 10), block(OX - 220, OX - 140, 1830, 1910, OZ - 40, OZ + 40, BLACK, 8), fig="b332")
rx = 1300.0
rc = JP + pd * ((JP[0] - rx) / -pd[0])
put("augerrest", bar((rx, 1990, rc[2] - 60), (rx, rc[1] - 190, rc[2] - 10), 56, 56, WHITE, (1, 0, 0)), bar((rx, 2010, 20), (rx, 2010, rc[2] - 40), 60, 40, FRAME), *[sheet([(rx - 60, *(rc[1:] + np.array((math.sin(a), math.cos(a))) * 118)), (rx + 60, *(rc[1:] + np.array((math.sin(a), math.cos(a))) * 118)), (rx + 60, *(rc[1:] + np.array((math.sin(b), math.cos(b))) * 118)), (rx - 60, *(rc[1:] + np.array((math.sin(b), math.cos(b))) * 118))], WHITE, 10) for a, b in zip(np.linspace(-2.9, -0.24, 7), np.linspace(-2.9, -0.24, 7)[1:])], block(rx - 30, rx + 30, rc[1] - 200, rc[1] - 118, rc[2] - 50, rc[2] + 50, WHITE, 6), fig="352")
put("augerdrive", block(1490, 1640, 690, 860, -300, -140, CASE, 16), z2(1540, 800, 44, -140, -110, CASE, 18, 5), z2(1540, 800, 18, -110, -40, STEEL, 12), pulley(1540, 800, 92, -64, -30, IRON, 2), xp(1700, 1732, 88, 780, -200, 1), ax(20, 1640, 1735, STEEL, 780, -200, 14), block(1470, 1660, 650, 690, -320, -120, FRAME, 5), bar((1480, 860, -130), (1480, 960, -130), 40, 10, FRAME), fig="333")
put("augerdrive", belt([(EX, EY, 60), (1540, 800, 92)], -40, 14, 10), belt([(EX, EY, 60), (1540, 800, 92)], -56, 14, 10), pulley(EX, EY, 60, -66, -30, IRON, 2), *beltx([(-200, 780, 88), (AYz[1], AYz[0], 120)], 1752), fig="334")
put("augerdrive", side([(1390, 690), (1450, 690), (1450, 1010), (1400, 1010)], -92, -82, FRAME), pulley(1380, 960, 34, -70, -28, STEEL, 1), side(pill((1380, 960), (1430, 900), 24, 18), -82, -72, IRON), block(1400, 1480, 1010, 1090, -140, -80, BLACK, 8), hose([(1430, 900, -76), (1520, 960, -76)], 11, STEEL, 11, 8, 8), fig="335")

# ══ 전장 · 주유장치 ═══════════════════════════════════════════════════════
put("battery", block(600, 850, 650, 850, -990, -830, BLACK, 8), block(596, 854, 850, 880, -994, -826, DARK, 6), *[disc(13, 880, 900, STEEL, (x, 0, -860), n=12) for x in (640, 810)], bar((590, 896, -910), (860, 896, -910), 30, 10, FRAME), *[tube([(x, 900, -860), (x, 940, -860), (x + 60, 960, -760), (EX - 230, EY - 40, -520)], 9, c, 40, 8) for x, c in ((640, WIRE), (810, (0.6, 0.1, 0.1)))], block(560, 880, 640, 652, -1000, -820, FRAME), fig="321")


def plugs(path, k, r=9, color=WIRE, size=17):
    """배선 묶음: 길을 따라 커넥터가 달린 전선."""
    q = curve(path, 40)
    at = q[np.linspace(3, len(q) - 4, k).astype(int)]
    return [sweep(q, r, color, 8), *[g for i, p in enumerate(at) for g in (sweep([p, p + (0, 34 * (1 if i % 2 else -1), 20)], r * 0.5, color, 6), block(*[v for c, h in zip(p + (0, 44 * (1 if i % 2 else -1), 24), (size, size * 0.7, size * 0.8)) for v in (c - h, c + h)], GREY if i % 3 else TINE, 3))]]


put("harness", *plugs([(560, 990, -900), (620, 960, -500), (700, 960, -100), (780, 940, 240), (1180, 660, 330), (2000, 668, 240), (3300, 668, 220)], 14, 13), fig="322")
put("harness", *plugs([(1860, 1000, -60), (1880, 1500, -56), (2100, 1960, -56), (3000, 2040, -56), (3380, 1960, -56), (3400, 1300, -56)], 9), fig="324")
put("harness", *plugs([(EX + 180, EY + 200, -640), (1420, 1360, -660), (1420, 1700, -300), (1370, 2300, -40)], 4, 8), fig="325")
put("harness", *plugs([(3480, 1200, 80), (3490, 2000, 90), (3470, 2500, 60), *(JP + pd * k + up_ * 118 for k in (500, 1500, 2600)), (OX + 80, 2620, OZ)], 9), fig="326")
put("harness", *plugs([(470, 1100, -120), (480, 1620, -140), (540, 1700, -500), (470, 2520, -940), (1150, 2540, -960)], 8), fig="327")
put("harness", *plugs([(1250, 1220, 44), (1700, 1262, 44), (2400, 1262, 40), (3000, 1262, 40), (3420, 1560, 110), (3440, 1900, 500)], 10), fig="329")
put("harness", *plugs([(1260, 1500, -40), (1262, 1700, -60), (1258, 1840, -200)], 3, 6), fig="370")
put("control", *[block(1236, 1262, y, y + 130, z, z + 170, BLACK, 6) for y, z in ((1500, -240), (1680, -240), (1680, -440))], *[block(1262, 1272, y + 20, y + 110, z + 20, z + 150, GREY, 3) for y, z in ((1500, -240), (1680, -240), (1680, -440))], block(500, 640, 900, 940, -420, -280, BLACK, 6), side([(1228, 1480), (1236, 1480), (1236, 1840), (1228, 1840)], -460, -60, FRAME), fig="277")
put("control", block(1290, 1330, 1880, 1960, -420, -300, BLACK, 6), disc(28, 2760, 2796, WHITE, (900, 0, -200), n=18, c=8), bar((900, 2752, -240), (900, 2752, -160), 50, 8, FRAME), sweep([(900, 2752, -200), (1390, 2700, -60), (1310, 1960, -340)], 5, WIRE, 6), fig="331")
put("oiler", block(110, 330, 640, 850, -960, -790, TINE, 20), disc(30, 850, 880, RED, (180, 0, -880), n=16, c=5), block(230, 320, 850, 910, -930, -850, BLACK, 8), sweep([(120, 630, -970), (330, 630, -970)], 10, FRAME, 8), fig="356")
oil = [tube([(280, 900, -880), (300, 960, -700), (260, 980, 0), (240, 960, 700)], 7, STEEL, 60, 8)]
for z in (-650, -220, 220, 650):
    oil += [tube([(262, 976, z), (180, 860, z), (60, 560, z), (-40, 330, z)], 5, STEEL, 60, 8), block(246, 278, 962, 992, z - 14, z + 14, BRASS, 3)]
put("oiler", *oil, fig="357")
put("oiler", tube([(1300, 1330, 990), (1500, 1300, 990), (2300, 1410, 990), (3200, 1590, 990)], 6, STEEL, 60, 8), *[g for x in (1700, 2300, 2900) for g in (sweep([(x, FY(x) - 90, 988), (x, FY(x) - 30, 960)], 5, STEEL, 6), block(x - 14, x + 14, FY(x) - 104, FY(x) - 78, 978, 1000, BRASS, 3))], fig="360")
put("oiler", disc(34, 700, 780, BLACK, (420, 0, -900), n=16, c=6), disc(38, 690, 702, STEEL, (420, 0, -900), n=16), block(370, 380, 660, 820, -960, -840, FRAME), hose([(420, 690, -900), (380, 640, -900), (320, 660, -900)], 8, RUBBER, 12, 8, 10), fig="371")

if __name__ == "__main__":
    export(sys.argv[1], mesh, nodes)
