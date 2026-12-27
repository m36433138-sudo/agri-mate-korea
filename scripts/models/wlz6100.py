"""윙해로우 WLZ6100NX (니프로) 3D 모형을 만든다 (src/assets/models/wlz6100.glb.gz).

실행:  v/bin/python scripts/models/wlz6100.py <나올 파일.glb>   (v는 front_axle.py 머리말의 가상환경)
줄이기: yr8d.py 머리말과 같다.

근거
- 부품책 「2025년WLZ_파트리스트_Ver.2」(WLZ5700NX · 6100NX · 6500NW, 그림 28개)의 부품 이름과 수량: 경운날 가운데 68 · 양옆 44씩, 흙당김 모터 넷, 바퀴자국 제거판 넷.
- 모양과 자리는 실물 사진 25장 (트랙터에 단 채 접고 편 모습). 폭은 부품책의 기종 이름(6100)대로다. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 스탠드와 옆으로 펴는 연장 레이키는 사진에 없어서 부품 이름대로 그렸다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 트랙터 쪽 끝. 일할 때처럼 양쪽 날개를 편 모습.
이름: 묶음_그림 번호. 왼쪽과 오른쪽은 책의 그림이 따로라(체인케이스 14 · 15) 한 모양을 두 이름으로 놓는다.
"""
import math
import sys

import numpy as np

from kit import *  # noqa: F403

SRED, COAT, CAP, PALE, SKIRT = (0.70, 0.055, 0.095), (0.15, 0.155, 0.17), (0.085, 0.09, 0.10), (0.80, 0.81, 0.80), (0.255, 0.255, 0.25)
AX, AY = 560, 200                                       # 로터(경운축) 가운데
DX, DY = 548, 530                                       # 구동축 = 프레임 관의 가운데
CL, W0, W1 = 1310, 1396, 3030                           # 가운데 몸통의 끝, 날개의 안쪽 · 바깥쪽 끝
mesh, nodes, made = {}, [], {}
cos, sin, pi = math.cos, math.sin, math.pi


def place(name, shape, m=None):
    made[name] = made.get(name, 0) + 1
    lid = name.endswith("_lid")
    base = name[:-4] if lid else name
    nodes.append(((base if made[name] == 1 else f"{base}-{made[name]}") + ("_lid" if lid else ""), shape, m))


def put(name, *raws):
    shape = f"{name}~{made.get(name, 0) + 1}"
    mesh[shape] = join(*raws)
    place(name, shape)


def pair(name, *raws):
    """한 그림에 든 것이 왼쪽과 오른쪽에 하나씩."""
    shape = f"{name}~{made.get(name, 0) + 1}"
    mesh[shape] = join(*raws)
    place(name, shape)
    place(name, shape, put_at(mirror=True))


def lr(unit, left, right, *raws, lid=""):
    """왼쪽에 그린 것을 오른쪽에도: 그림 번호는 저마다."""
    shape = f"{unit}_{left}{lid}~{made.get(f'{unit}_{left}{lid}', 0) + 1}"
    mesh[shape] = join(*raws)
    place(f"{unit}_{left}{lid}", shape)
    place(f"{unit}_{right}{lid}", shape, put_at(mirror=True))


def xd(r, a, b, color, y, z, n=18, c=0.0):
    return drum(r, a, b, color, (0, y, z), (1, 0, 0), n, c)


def yd(r, a, b, color, x, z, n=18, c=0.0):
    return drum(r, a, b, color, (x, 0, z), (0, 1, 0), n, c)


def zd(r, a, b, color, x, y, n=18, c=0.0):
    return drum(r, min(a, b), max(a, b), color, (x, y, 0), (0, 0, 1), n, c)


def at(points):
    """로터 가운데에서 잰 윤곽."""
    return [(AX + x, AY + y) for x, y in points]


def skinz(points, z0, z1, color, t=5):
    """옆에서 본 꺾인 선을 폭 방향으로 민 얇은 판."""
    p = np.asarray(points, float)
    d = np.gradient(p, axis=0)
    n = np.c_[-d[:, 1], d[:, 0]] / np.linalg.norm(d, axis=1)[:, None]
    return side([*map(tuple, p + n * t / 2), *map(tuple, (p - n * t / 2)[::-1])], z0, z1, color)


def planar(points, o, u, v, t, color):
    """o에서 u, v로 펼친 면의 윤곽을 두께 t로."""
    u, v = np.asarray(u, float), np.asarray(v, float)
    u, v = u / np.linalg.norm(u), v / np.linalg.norm(v)
    w = np.cross(u, v)
    m = np.array([u, v, w])
    r = slab(points, -t / 2, t / 2, color, "z")
    return Raw(r.p @ m + np.asarray(o, float), r.n @ m, r.c, r.t)


def spring(a, b, r, w, turns, color=STEEL, m=8, k=5):
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    u = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0)); u /= np.linalg.norm(u)
    v = np.cross(d, u)
    t = np.linspace(0, turns * 2 * pi, int(turns * m) + 1)
    return sweep(a + (b - a) * (t / t[-1])[:, None] + r * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * v), w, color, k)


def rod(a, b, r, color=SILVER, n=10):
    return sweep([a, b], r, color, n)


# ── 히치 (Fig.23, 5700NX는 22): 아래 링크 핀, 옆판, 마스트 ──
h = []
for s in (-1, 1):
    h += [side([(10, 452), (4, 520), (46, 560), (150, 566), (300, 640), (470, 640), (470, 588), (330, 560), (240, 470), (120, 430), (40, 430)], s * 372, s * 384, COAT)]
    h += [side([(10, 452), (4, 520), (46, 560), (150, 560), (190, 500), (120, 430), (40, 430)], s * 440, s * 452, COAT), zd(15, s * 350, s * 474, STEEL, 40, 492, 16, 3), ringed(18, 3, STEEL, (40, 492, s * 466), (1, 0, 0), 14, 6)]
    h += [bar((150, 500, s * 60), (150, 500, s * 452), 78, 78, COAT), side([(430, 560), (430, 646), (500, 646), (560, 590), (560, 560)], s * 372, s * 384, COAT), *[hexbolt((x, 612, s * 384), (0, 0, s), 13, 10) for x in (330, 420)]]
    h += [side([(116, 470), (100, 640), (190, 640), (300, 560), (300, 480), (190, 460)], s * 96, s * 106, COAT)]
    # L자형 틀: 바퀴자국 제거판을 다는 긴 앵글
    h += [bar((AX - 292, AY + 262, s * 250), (AX - 292, AY + 262, s * 1236), 8, 96, COAT), bar((AX - 262, AY + 306, s * 250), (AX - 262, AY + 306, s * 1236), 66, 8, COAT), bar((330, 520, s * 380), (AX - 262, AY + 300, s * 380), 60, 40, COAT)]
    h += [bar((AX - 262, AY + 300, s * 1100), (AX - 190, AY + 206, s * 1100), 60, 8, COAT)]
put("hitch_23", *h)

m = []
for s in (-1, 1):
    m += [side([(120, 560), (120, 850), (30, 1008), (22, 1050), (44, 1068), (74, 1056), (196, 880), (204, 560)], s * 62, s * 72, COAT)]
    m += [bar((196, 700, s * 84), (196, 900, s * 84), 74, 26, COAT), side([(150, 900), (190, 930), (430, 690), (430, 640), (396, 640)], s * 74, s * 82, COAT), hexbolt((170, 880, s * 82), (0, 0, s), 15, 11), hexbolt((410, 662, s * 82), (0, 0, s), 15, 11)]
m += [zd(13, -96, 96, STEEL, 52, 1030, 14, 2), zd(24, -60, 60, IRON, 52, 1030, 16), ringed(17, 3, STEEL, (52, 1030, 92), (1, 0, 0), 14, 6), bar((190, 900, -62), (190, 900, 62), 40, 40, COAT), side([(142, 700), (142, 860), (150, 860), (150, 700)], 98, 99.5, WHITE)]
put("mast_23", *m)

k = []
for s, z in ((1, 560), (1, 1060)):
    x = AX - 326
    k += [block(x - 34, x + 32, AY + 150, AY + 300, z - 34, z + 34, COAT, 3), *[xd(9, x - 36, x - 33, CAP, AY + y, z, 12) for y in (176, 210, 244, 278)], zd(7, z - 46, z + 46, STEEL, x, AY + 226, 10), ringed(13, 2.4, STEEL, (x, AY + 226, z + 40), (1, 0, 0), 14, 5)]
    k += [bar((x, AY + 370, z), (x, AY - 40, z), 42, 42, COAT)]
    for t, w in ((-0.62, 190), (0.62, 190)):             # 앞을 보고 비스듬히 벌린 삽 모양 판
        u = np.array((sin(abs(t)), 0, cos(t) * (1 if t > 0 else -1)))
        k += [planar([(0, 60), (0, -118), (w * 0.72, -136), (w, -60), (w * 0.94, 64)], (x - 18, AY - 18, z), u, (0.18, 1, 0), 6, COAT), planar([(4, -104), (4, -120), (w * 0.72, -138), (w * 0.92, -84)], (x - 20, AY - 18, z), u, (0.18, 1, 0), 7, STEEL)]
pair("marker_23", *k)
pair("marker_23", planar([(-96, 88), (-96, -70), (-60, -112), (60, -112), (96, -70), (96, 66), (60, 96), (-60, 96)], (AX - 258, AY + 120, 1262), (0.82, 0, 0.57), (0, 1, 0), 6, COAT), bar((AX - 258, AY + 170, 1250), (AX - 258, AY + 306, 1220), 70, 8, COAT), *[hexbolt((AX - 262 + q, AY + 250, 1214), (-1, 0, 0), 9, 8) for q in (-10, 12)])

st = [bar((AX - 300, AY + 296, 820), (AX - 300, 104, 820), 46, 46, COAT), bar((AX - 300, 108, 820), (AX - 180, 108, 820), 50, 8, COAT), zd(10, 780, 860, STEEL, AX - 300, AY + 240, 12)]
st += [zd(44, 800, 838, RUBBER, AX - 180, 46, 22, 6), zd(24, 798, 840, CASE, AX - 180, 46, 16), *[side([(AX - 200, 100), (AX - 160, 100), (AX - 168, 34), (AX - 192, 34)], z - 2, z + 2, STEEL) for z in (794, 844)], zd(7, 790, 848, STEEL, AX - 180, 46, 8)]
pair("stand_23", *st)

# ── 미션 케이스와 입력축 (Fig.1) ──
g = [loft([[(x, y, z * q) for x, y, q in ((-150, 402, 1), (110, 402, 1), (142, 440, 0.92), (142, 620, 0.92), (110, 664, 1), (-110, 668, 1), (-150, 630, 1))] for z in (1,)][0:0] or [[(DX + x, y, z) for x, y in ((-140, 410), (90, 410), (128, 446), (128, 616), (90, 654), (-100, 660), (-140, 624))] for z in (-112, 112)], COAT)]
g += [loft([[(DX + 126, y, z) for y, z in ((440, -92), (440, 92), (622, 92), (622, -92))], [(DX + 156, y, z) for y, z in ((458, -74), (458, 74), (604, 74), (604, -74))]], COAT), *[hexbolt((DX + 128, y, z), (1, 0, 0), 9, 9) for y in (446, 531, 616) for z in (-100, 100)]]
g += [block(DX - 130, DX + 92, 656, 668, -100, 100, COAT, 5), *[hexbolt((DX + x, 668, z), (0, 1, 0), 9, 8) for x in (-112, -18, 76) for z in (-84, 84)], yd(17, 668, 700, GOLD, DX + 30, 30, 6), yd(11, 700, 716, CAP, DX + 30, 30, 12), xd(13, DX + 154, DX + 166, GOLD, 470, 0, 6)]
g += [f for s in (-1, 1) for f in (zd(84, s * 108, s * 128, COAT, DX, DY, 26, 4), *[bar((DX + 70 * cos(t), DY + 70 * sin(t), s * 104), (DX + 104 * cos(t), DY + 104 * sin(t), s * 92), 12, 16, COAT) for t in (0.8, 2.3, 4.0, 5.4)])]
g += [spin([(0, 0), (92, 0), (92, 16), (66, 26), (62, 96), (74, 104), (74, 122), (0, 122)], COAT, (DX - 138, DY, 0), (-1, 0, 0), 30), *[hexbolt((DX - 154, DY + 80 * cos(t), 80 * sin(t)), (-1, 0, 0), 8, 8) for t in np.arange(6) * pi / 3], xd(18, DX - 372, DX - 250, STEEL, DY, 0, 16, 3), *[xd(3, DX - 370, DX - 300, IRON, DY + 18 * cos(t), 18 * sin(t), 6) for t in np.arange(6) * pi / 3], xd(15, DX - 304, DX - 294, IRON, DY, 0, 14)]
cone = [[(DX - 262 - 108 * q, DY + r * cos(t), r * sin(t)) for t in np.linspace(-1.9, 1.9, 19)] for q, r in ((0, 78), (0.25, 84), (0.6, 96), (1, 104))]
back = [[(x + 1, DY + (y - DY) * 0.955, z * 0.955) for x, y, z in r] for r in cone]
g += [Raw(*(lambda r: (r.p, r.n * f, r.c, r.t if f > 0 else r.t[:, ::-1]))(surf(q, lambda i, j: PALE))) for q in (cone, back) for f in (1, -1)]
g += [hose([(DX + 60, 676, -60), (DX + 60, 730, -60), (DX + 10, 742, -40), (DX - 30, 676, -40)], 8, CAP, 14, 8)]
put("gearbox_1", *g)

# ── 센터 프레임 (Fig.2): 구동축이 든 관, 접는 장치를 다는 귀 ──
HY = DY + 165                                           # 날개가 접히는 핀
f = []
for s in (-1, 1):
    f += [zd(57, s * 126, s * 1296, COAT, DX, DY, 30), zd(82, s * 126, s * 144, COAT, DX, DY, 26, 3), zd(90, s * 1284, s * 1304, COAT, DX, DY, 28, 3), *[hexbolt((DX + 70 * cos(t), DY + 70 * sin(t), s * 144), (0, 0, s), 9, 9) for t in np.arange(8) * pi / 4]]
    for x in (DX - 82, DX + 70):
        f += [front([(s * z, y) for z, y in ((980, DY + 34), (1080, DY + 128), (1210, HY + 46), (1330, HY + 52), (1392, HY + 28), (1392, HY - 34), (1330, HY - 52), (1296, DY + 40), (1296, DY - 20), (980, DY - 20))], x, x + 12, COAT)]
    f += [block(DX - 74, DX + 74, DY + 52, DY + 62, *sorted((s * 1000, s * 1290)), COAT), xd(34, DX - 100, DX + 100, COAT, HY, s * 1352, 22, 3), xd(17, DX - 128, DX + 122, STEEL, HY, s * 1352, 16, 2), hexbolt((DX - 128, HY, s * 1352), (-1, 0, 0), 22, 14, PALE)]
    for z in (460, 1000):                               # 커버를 잡는 발
        f += [side([(DX - 100, AY + 224), (DX - 58, DY), (DX + 58, DY), (DX + 110, AY + 196)], s * z - 5, s * z + 5, COAT)]
    f += [side([(DX - 66, DY + 62), (DX - 66, DY + 196), (DX - 30, DY + 226), (DX + 30, DY + 226), (DX + 66, DY + 196), (DX + 66, DY + 62)], s * 300 - 6, s * 300 + 6, COAT)]     # 실린더 밑동을 잡는 판
    f += [side([(DX - 66, DY + 62), (DX - 66, DY + 196), (DX - 30, DY + 226), (DX + 30, DY + 226), (DX + 66, DY + 196), (DX + 66, DY + 62)], s * 200 - 6, s * 200 + 6, COAT), bar((DX, DY + 60, s * 180), (DX, DY + 60, s * 330), 130, 10, COAT)]
put("frame_2", *f)

cs = []
for s in (-1, 1):
    cs += [zd(20, s * 40, s * 1290, STEEL, DX, DY, 16), zd(31, s * 132, s * 156, STEEL, DX, DY, 20, 2), zd(38, s * 1236, s * 1262, STEEL, DX, DY, 20, 2), zd(27, s * 1210, s * 1230, IRON, DX, DY, 16)]
cs += [spin([(20, 44), (66, 44), (88, 66), (84, 78), (48, 96), (20, 96)], IRON, (DX, DY, 0), (0, 0, 1), 27), *[bar((DX + 70 * cos(t), DY + 70 * sin(t), 50), (DX + 88 * cos(t), DY + 88 * sin(t), 74), 9, 10, STEEL, (-sin(t), cos(t), 0)) for t in np.arange(27) * 2 * pi / 27]]


def coupling(z, s):
    """맞물리는 클러치: 통과 이 셋."""
    a = DX, DY
    return [zd(47, z, z + s * 26, CAP, *a, 26, 3), zd(30, z + s * 26, z + s * 38, IRON, *a, 20, 2), *[zd(12, z + s * 26, z + s * 52, IRON, a[0] + 34 * cos(t), a[1] + 34 * sin(t), 12, 2) for t in (0.3, 2.4, 4.5)]]


cs += coupling(-1306, -1)
put("cshaft_2", *cs)

# ── 접는 장치 (왼쪽 3, 오른쪽 4. 6500NW는 5 · 6) ──
T, WP, CP = np.array((DX, HY + 220, 1352.0)), np.array((DX, HY - 14, 1470.0)), np.array((DX, HY + 6, 1236.0))
B = np.array((DX, DY + 172, 250.0))
lr("cylinder", 3, 4, cylinder(B, T, 45, CAP, 0.42, 0.6), xd(16, DX - 92, DX + 92, STEEL, B[1], B[2], 14, 2), xd(18, DX - 108, DX + 108, STEEL, T[1], T[2], 16, 2), *[hexbolt((DX + s * 108, T[1], T[2]), (s, 0, 0), 24, 12, PALE) for s in (-1, 1)],
   *[hose([B + (0, 52, 60), B + (-30, 92, 40), B + (-90, 96, -40), (DX - 230, DY + 190, 330)], 8, CAP, 16, 8)], rod(B + (0, 50, 90), B + (T - B) * 0.56 + (0, 52, 0), 6, STEEL, 8), drum(11, 0, 22, STEEL, B + (T - B) * 0.56 + (0, 40, 0), (0, 1, 0), 6))
ar = []
for s in (-1, 1):
    x = DX + s * 52
    for a, b, r in ((T, WP, 40), (T, CP, 40)):
        ar += [Raw(q.p, q.n, q.c, q.t) for q in [front(pill((a[2], a[1]), (b[2], b[1]), 44, 36, 12), x - 6 + s * (8 if b is WP else -6), x + 6 + s * (8 if b is WP else -6), COAT)]]
    for p, r in ((WP, 15), (CP, 15)):
        ar += [hexbolt((x + s * 16, p[1], p[2]), (s, 0, 0), 21, 10, PALE)]
    ar += [xd(26, x - 14, x + 14, COAT, T[1], T[2], 18)]
ar += [xd(15, DX - 70, DX + 70, STEEL, p[1], p[2], 14) for p in (WP, CP)] + [xd(24, DX - 42, DX + 42, IRON, p[1], p[2], 18, 2) for p in (WP, CP, T)]
# 날개 쪽 귀: 날개 프레임에 얹은 큰 판
for x in (DX - 62, DX + 50):
    ar += [front([(1400, HY - 40), (1400, HY + 26), (1440, HY + 34), (1520, HY + 24), (1640, DY + 104), (1800, DY + 44), (1800, DY - 14), (1412, DY - 14)], x, x + 12, COAT)]
ar += [block(DX - 100, DX + 122, HY - 74, HY + 40, 1398, 1404, COAT), block(DX + 112, DX + 122, HY - 96, HY + 40, 1300, 1404, COAT, 4), block(DX - 48, DX + 48, DY + 50, DY + 60, 1420, 1790, COAT), *[hexbolt((DX + 122, HY - 80, z), (1, 0, 0), 9, 8, PALE) for z in (1330, 1376)], yd(26, HY + 30, HY + 62, RUBBER, DX - 6, 1580, 18, 4)]
lr("foldarm", 3, 4, *ar)
LY, LZ = DY - 72, 1452
lk = [xd(17, DX - 176, DX + 196, COAT, LY, LZ, 18), bar((DX - 60, LY, LZ), (DX - 60, DY, LZ), 40, 60, COAT), bar((DX + 100, LY, LZ), (DX + 100, DY - 40, LZ), 40, 60, COAT)]
half = [(LZ + 74 * cos(t), LY + 74 * sin(t)) for t in np.linspace(-0.2, pi + 0.2, 16)]
for x, s in ((DX - 178, -1), (DX + 186, 1)):
    lk += [front(half, x - 7, x + 7, COAT), xd(33, *sorted((x + s * 6, x + s * 34)), CAP, LY, LZ, 22, 4), xd(19, *sorted((x + s * 32, x + s * 44)), CAP, LY, LZ, 16, 3)]
    lk += [front([(1316, LY - 40), (1316, LY + 56), (1352, LY + 46), (1392, LY + 8), (1392, LY - 24), (1352, LY - 44)], x - 5 - s * 14, x + 5 - s * 14, SRED), xd(16, *sorted((x - s * 18, x + s * 10)), SRED, LY - 8, 1378, 6)]
lk += [rod((DX + 128, LY + 20, LZ + 60), (DX + 90, HY + 20, 1500), 7, STEEL, 8), *[drum(13, -9, 9, STEEL, p, (1, 0, 0), 12, 2) for p in ((DX + 128, LY + 20, LZ + 60), (DX + 90, HY + 20, 1500))], hexbolt((DX + 112, LY + 20, LZ + 60), (-1, 0, 0), 12, 9), spring((DX - 130, LY + 26, LZ + 40), (DX - 130, LY + 30, LZ + 190), 12, 3, 12)]
lk += [bar((DX + 128, LY, LZ), (DX + 128, LY + 20, LZ + 62), 28, 10, COAT, (1, 0, 0))]
lr("lock", 3, 4, *lk)

# ── 커버: 로터를 덮는 빨간 철판과 앞 고무판 ──
ROOF = at([(-232, 44), (-226, 88), (-168, 196), (-110, 224), (-20, 238), (86, 212), (150, 176), (206, 132)])
END = at([(-232, 30), (-206, -78), (-128, -150), (64, -150), (100, -60), (118, 120), (112, 202), (-20, 236), (-110, 222), (-168, 196), (-228, 84)])


def cover(z0, z1, ribs_at):
    out = [skinz(ROOF, z0, z1, SRED, 5), side(at([(180, 160), (216, 140), (212, 122), (176, 142)]), z0, z1, SRED)]
    for z in (z0 + 3, z1 - 3):
        out += [side(END, z - 3, z + 3, SRED), *[zd(9, z - 9, z + 9, GOLD, AX + x, AY + y, 6) for x, y in ((-190, 60), (-160, -60), (-60, -118), (30, -118), (92, 60), (60, 186), (-140, 176))]]
    n = max(3, int((z1 - z0) / 210))
    out += [hexbolt((AX + 200, AY + 152, z), (0.45, 0.89, 0), 9, 8, IRON) for z in np.linspace(z0 + 70, z1 - 70, n)]
    out += [side(at([(-170, 188), (-150, 250), (-120, 262), (60, 250), (100, 200)]), z - 4, z + 4, SRED) for z in ribs_at]
    return out


def flap(z0, z1):
    """앞 고무판과 누름쇠."""
    n = max(3, int((z1 - z0) / 260))
    return [skinz(at([(-236, 66), (-240, -20), (-228, -112)]), z0, z1, RUBBER, 7), bar((AX - 242, AY + 48, z0), (AX - 242, AY + 48, z1), 5, 34, COAT), *[hexbolt((AX - 245, AY + 48, z), (-1, 0, 0), 9, 8, IRON) for z in np.linspace(z0 + 60, z1 - 60, n)]]


put("ccover_7", *cover(-CL, CL, (-1000, -460, 460, 1000)), *flap(-CL + 6, CL - 6), side(at([(-150, 226), (-150, 330), (-110, 372), (60, 372), (86, 330), (100, 200)]), -CL - 7, -CL, SRED), *[zd(10, -CL - 16, -CL - 6, GOLD, AX + x, AY + y, 6) for x, y in ((-120, 330), (50, 330), (-60, 300))])
lr("wcover", 8, 9, *cover(W0, W1, (1650, 2230, 2850)), *flap(W0 + 6, W1 - 6), side(at([(-150, 226), (-140, 330), (-90, 392), (50, 392), (84, 330), (100, 200)]), W0, W0 + 8, SRED))

# ── 날개 프레임과 그 속의 구동축 (왼쪽 8, 오른쪽 9) ──
wf = [zd(50, 1440, W1 - 14, COAT, DX, DY, 30), zd(84, W1 - 16, W1, COAT, DX, DY, 26, 3), *[hexbolt((DX + 70 * cos(t), DY + 70 * sin(t), W1 - 16), (0, 0, -1), 10, 10, PALE) for t in np.arange(8) * pi / 4]]
wf += [side([(DX - 90, AY + 230), (DX - 50, DY), (DX + 50, DY), (DX + 100, AY + 204)], z - 5, z + 5, COAT) for z in (1650, 2230, 2850)]
oc = [(74 * cos(t), 74 * sin(t)) for t in np.arange(8) * pi / 4 + pi / 8]
wf += [bar((DX + a[0], DY + a[1], 1406), (DX + b[0], DY + b[1], 1406), 78, 6, COAT, np.cross((0, 0, 1), (b[0] - a[0], b[1] - a[1], 0))) for a, b in zip(oc, oc[1:] + oc[:1])] + [zd(78, 1444, 1456, COAT, DX, DY, 24, 3)]     # 클러치를 감싼 여덟모 덮개
wf += [bar((DX, DY + 52, 2010), (DX, DY + 66, 2010), 60, 40, PALE), ringed(52, 3, CAP, (DX, DY, 1900), (0, 0, 1), 22, 6), ringed(52, 3, CAP, (DX, DY, 2600), (0, 0, 1), 22, 6)]
lr("wframe", 8, 9, *wf)
lr("wshaft", 8, 9, zd(18, 1424, W1 + 30, STEEL, DX, DY, 16), zd(30, 1462, 1484, STEEL, DX, DY, 20, 2), zd(34, W1 - 40, W1 - 18, STEEL, DX, DY, 20, 2), *coupling(1444, -1), spring((DX, DY, 1450), (DX, DY, 1500), 26, 4, 4, STEEL, 10, 6))

# ── 체인케이스: 가운데 13, 왼쪽 14, 오른쪽 15 ──
KASE = [(-22, 412), (-92, 374), (-130, 262), (-166, 96), (-152, -66), (-112, -152), (74, -152), (106, -20), (114, 100), (86, 262), (52, 376)]


def shrink(points, k):
    p = np.asarray(points, float)
    c = np.array((-24, 120))
    d = p - c
    return [tuple(c + v * (1 - k / np.linalg.norm(v))) for v in d]


def kase(z, s, inner=True):
    """몸통과 뚜껑. s는 뚜껑이 보는 쪽."""
    zz = lambda a, b: sorted((z + s * a, z + s * b))
    body = [shell_(at(KASE), z, s, 46), side(at(KASE), *zz(-4, 4), SRED)]
    body += [bar((AX + 118, AY + 176, z + s * 20), (AX + 176, AY + 150, z + s * 20), 40, 8, SRED), zd(9, *zz(0, 60), STEEL, AX + 164, AY + 142, 12), side(at([(110, 196), (170, 176), (176, 128), (112, 96)]), *zz(2, 9), SRED), side(at([(110, 196), (170, 176), (176, 128), (112, 96)]), *zz(44, 51), SRED)]
    body += [side(at([(-150, 150), (-210, 150), (-214, 100), (-158, 60)]), *zz(2, 9), SRED), side(at([(-150, 150), (-210, 150), (-214, 100), (-158, 60)]), *zz(44, 51), SRED), zd(9, *zz(0, 60), STEEL, AX - 200, AY + 124, 12)]
    body += [side(at([(-152, -40), (-120, -166), (80, -166), (106, -30), (92, -30), (70, -152), (-110, -152), (-138, -40)]), *zz(-6, 60), IRON)]     # 아래 가드
    ring = [side(at(KASE), *zz(46, 54), SRED), *[zd(9, *zz(54, 63), GOLD, x, y, 6) for x, y in at(shrink(KASE, 14)) for _ in (0,)]]
    face = [loft([[(x, y, z + s * 54) for x, y in at(shrink(KASE, 30))], [(x, y, z + s * 70) for x, y in at(shrink(KASE, 44))]], SRED)]
    face += [zd(42, *zz(68, 74), SRED, AX - 14, AY + 112, 26, 3), zd(32, *zz(72, 80), CAP, AX - 14, AY + 112, 24, 4)]
    return body, ring + face


def shell_(points, z, s, w, t=5):
    """윤곽을 따라 두른 벽."""
    p = [np.array(q) for q in points]
    out = []
    for a, b in zip(p, p[1:] + p[:1]):
        c = (a + b) / 2
        d = b - a
        n = np.array((d[1], -d[0])) / np.linalg.norm(d)
        n = n if n @ (c - (AX - 24, AY + 120)) > 0 else -n
        out.append(planar([(0, -w / 2), (np.linalg.norm(d), -w / 2), (np.linalg.norm(d), w / 2), (0, w / 2)], (*(a - n * t / 2), z + s * w / 2), (*d, 0), (0, 0, 1), t, SRED))
    return join(out)


def chain(z, s):
    """스프로켓 둘, 롤러 체인, 타이트너."""
    zc = z + s * 25
    r1, r2 = 62, 54
    c1, c2 = (DX, DY), (AX, AY)
    out = [sprocket(r1, 9, IRON, (*c1, zc), 15, (0, 0, 1), 30), sprocket(r2, 9, IRON, (*c2, zc), 13, (0, 0, 1), 30), zd(18, zc - 22, zc + 22, STEEL, *c1, 14), zd(18, zc - 22, zc + 22, STEEL, *c2, 14), *[drum(27, zc + s * 14 - 5, zc + s * 14 + 5, GOLD, (*c, 0), (0, 0, 1), 6) for c in (c1, c2)]]
    pts = pill(c1, c2, r1 + 2, r2 + 2, 12)
    ln = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.array(pts + pts[:1]), axis=0), axis=1))]
    n = int(ln[-1] / 19) // 2 * 2
    p = np.array(pts + pts[:1])
    q = np.c_[np.interp(np.linspace(0, ln[-1], n + 1), ln, p[:, 0]), np.interp(np.linspace(0, ln[-1], n + 1), ln, p[:, 1])]
    for i in range(n):
        a, b = q[i], q[i + 1]
        o = 10 if i % 2 else 7
        out += [bar((*a, zc + e * o), (*b, zc + e * o), 2.6, 15, CHAIN, (*(b - a)[::-1] * (-1, 1), 0)) for e in (-1, 1)]
    out += [zd(6, zc - 13, zc + 13, STEEL, *a, 6) for a in q[:-1]]
    x = AX - 78
    out += [side([(x - 10, AY + 60), (x + 10, AY + 90), (x + 14, AY + 170), (x + 10, AY + 250), (x - 10, AY + 276), (x - 4, AY + 170)], zc - 11, zc + 11, PALE), bar((x - 20, AY + 100, zc), (x - 20, AY + 250, zc), 30, 8, STEEL, (1, 0, 0)), zd(8, zc - 22, zc + 22, STEEL, x - 14, AY + 96, 10)]
    return out


body, lid = kase(CL, 1)
hole = zd(60, CL + 66, CL + 78, SRED, DX, DY, 28, 3)
put("chaincase_13", *body)
put("chaincase_13_lid", *lid, hole, side(at([(-86, 160), (-86, 236), (-40, 236), (-40, 160)]), CL + 70.5, CL + 72, WHITE), side(at([(-86, 218), (-86, 236), (-40, 236), (-40, 218)]), CL + 71, CL + 72.5, AMBER))
put("chain_13", *chain(CL, 1), *[Raw(r.p + (0, 0, 78), r.n, r.c, r.t) for r in coupling(CL, 1)])
body, lid = kase(W1, 1)
top = [(AX - 24 + x, AY + y) for x, y in pill((0, 318), (0, 236), 66, 70, 12)]
lr("chaincase", 14, 15, *body)
lr("chaincase", 14, 15, *lid, side(top, W1 + 60, W1 + 88, SRED), loft([[(x, y, W1 + 88) for x, y in top], [(*((np.array((x, y)) - (AX - 24, AY + 247)) * 0.86 + (AX - 24, AY + 247)), W1 + 97) for x, y in top]], SRED),
   side(at([(-98, 178), (52, 178), (66, -106), (-112, -106)]), W1 + 60, W1 + 82, SRED), zd(33, W1 + 80, W1 + 90, CAP, AX - 14, AY + 112, 24, 4), planar([(-150, -60), (-110, -150), (76, -150), (104, -70)], (AX, AY, W1 + 62), (1, 0, 0), (0, 1, 0), 10, STEEL), lid="_lid")
lr("chain", 14, 15, *chain(W1, 1))

# ── 로터: 경운축과 날 (가운데 10, 왼쪽 11, 오른쪽 12) ──
def shaft(z0, z1, pos, caps):
    out = [zd(37, z0 + 14, z1 - 14, IRON, AX, AY, 24)] + [zd(58, z - 6, z + 6, IRON, AX, AY, 12) for z in pos]
    out += [zd(56, *sorted((z, z + s * 34)), CASE, AX, AY, 24, 4) for z, s in ((z0 + 6, 1), (z1 - 6, -1))]
    for z, s in caps:                                   # 바깥에서 보이는 베어링 브라켓
        out += [zd(84, z, z + s * 10, COAT, AX, AY, 30, 2), zd(74, z + s * 10, z + s * 20, COAT, AX, AY, 28, 4), *[hexbolt((AX + 60 * cos(t), AY + 60 * sin(t), z + s * 20), (0, 0, s), 9, 7) for t in np.arange(8) * pi / 4]]
    return out


def knife(z, t, hand):
    """경운날 하나: 축에서 나와 도는 쪽 뒤로 휘고, 끝이 옆으로 눕는다."""
    path = [(46, 0, 0), (92, 2, 0), (128, 16, 4), (152, 42, 16), (163, 74, 36), (160, 102, 54)]
    wide = [44, 46, 50, 54, 56, 46]
    twist = [0, 0, 0.28, 0.75, 1.15, 1.35]
    e, u = np.array((cos(t), sin(t), 0)), np.array((-sin(t), cos(t), 0))
    k = np.array((0, 0, hand))
    p = np.array([(AX, AY, z) + e * r + u * a + k * (b + 9) for r, a, b in path])
    d = np.gradient(p, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]
    rows = []
    for q, v, w, a in zip(p, d, wide, twist):
        flat_ = np.cross(k, v); flat_ /= np.linalg.norm(flat_)      # 날의 폭 방향
        n = np.cross(v, flat_); n /= np.linalg.norm(n)
        f_, g_ = flat_ * cos(a) + n * sin(a), n * cos(a) - flat_ * sin(a)
        rows.append([q + f_ * w / 2 + g_ * 3.4, q - f_ * w / 2 + g_ * 3.4, q - f_ * w / 2 - g_ * 3.4, q + f_ * w / 2 - g_ * 3.4])
    return [loft(rows, BLADE), *[hexbolt((AX, AY, z) + e * 52 + u * o + k * 13, k, 8, 7) for o in (-11, 11)]]


def knives(z0, z1, n):
    pos = np.linspace(z0 + 58, z1 - 58, n)
    out = []
    for i, z in enumerate(pos):
        t = math.radians(67 * i)
        out += knife(z, t, 1) + knife(z, t + pi, -1)
    return pos, out


pos, kn = knives(-CL, CL, 34)
put("tshaft_10", *shaft(-CL, CL, pos, [(-CL - 4, -1)]))
put("blades_10", *kn)
pos, kn = knives(W0, W1, 22)
lr("tshaft", 11, 12, *shaft(W0, W1, pos, [(W0 - 4, -1)]))
lr("blades", 11, 12, *kn)

# ── 균평판과 레이키 (가운데 16, 왼쪽 18, 오른쪽 20) ──
PLATE_ = at([(268, 116), (298, 94), (318, 106), (346, 62), (334, 40), (366, -14)])
RU, RD = np.array((372.0, 0.0)), np.array((452.0, -196.0))


def board(z0, z1):
    out = [skinz(at([(196, 142), (222, 146), (248, 138), (270, 120), (284, 100)]), z0, z1, SKIRT, 6), skinz(PLATE_, z0 + 6, z1 - 6, COAT, 5), bar((AX + 196, AY + 148, z0), (AX + 196, AY + 148, z1), 26, 5, SRED), bar((AX + 280, AY + 112, z0 + 6), (AX + 280, AY + 112, z1 - 6), 30, 5, COAT)]
    n = max(4, int((z1 - z0) / 230))
    out += [hexbolt((AX + 282, AY + 114, z), (0.55, 0.83, 0), 9, 7, IRON) for z in np.linspace(z0 + 70, z1 - 70, n)]
    out += [side(at([(118, 196), (196, 150), (236, 112), (340, -34), (306, -84), (120, -104)]), z - 3, z + 3, SRED) for z in (z0 + 10, z1 - 10)] + [side(at([(262, 126), (300, 128), (378, -14), (348, -30)]), z - 3, z + 3, COAT) for z in (z0 + 16, z1 - 16)]
    return out


def rake(z0, z1, rods, end=True):
    u = RD - RU
    ln = np.linalg.norm(u)
    e = u / ln
    out = [zd(9, z0 + 4, z1 - 4, IRON, AX + RU[0], AY + RU[1], 12), skinz(at([RU + e * 6, RU + e * 34 + np.array((10, 4)), RU + e * 60, RU + e * 138]), z0 + 4, z1 - 4, COAT, 5)]
    n = int((z1 - z0 - 8) / 44)
    p = (z1 - z0 - 8) / n
    teeth = [(z0 + 4, 128), *[q for i in range(n) for q in ((z0 + 4 + p * i, ln), (z0 + 4 + p * (i + 0.35), ln), (z0 + 4 + p * (i + 0.5), ln - 13), (z0 + 4 + p * (i + 0.85), ln - 13))], (z1 - 4, ln), (z1 - 4, 128)]
    out += [planar(teeth, (AX + RU[0], AY + RU[1], 0), (0, 0, 1), (*e, 0), 4, COAT)]
    out += [hexbolt((*(np.array((AX, AY)) + RU + e * 120 + np.array((3, 1))), z), (0.92, 0.38, 0), 7, 6, IRON) for z in np.linspace(z0 + 80, z1 - 80, max(3, int((z1 - z0) / 260)))]
    if end:
        out += [side(at([RU + (-18, 22), RU + (24, 18), RD + (14, 20), RD + (-26, 10)]), z - 3, z + 3, COAT) for z in (z0 + 4, z1 - 4)]
    for z in rods:                                      # 스프링 레이키: 흙덩이를 거르는 살
        out.append(sweep(curve([(AX + 292, AY + 76, z), (AX + 326, AY + 6, z), (AX + 356, AY - 72, z), (AX + 398, AY - 148, z), (AX + 446, AY - 200, z)], 9), 4.2, STEEL, 5))
    if rods is not None and len(rods):
        out.append(bar((AX + 292, AY + 80, rods[0] - 20), (AX + 292, AY + 80, rods[-1] + 20), 26, 10, IRON))
    return out


put("board_16", *board(-CL + 4, CL - 4))
put("rake_16", *rake(-CL + 4, CL - 4, np.linspace(-CL + 60, CL - 60, 31)))
lr("board", 18, 20, *board(W0 - 62, W1 + 40))
lr("rake", 18, 20, *rake(W0 - 62, W1 + 40, np.linspace(W0, W1 - 20, 20)))
X0 = W1 + 52
lr("exrake", 18, 20, *rake(X0, X0 + 330, (), False), bar((AX + 366, AY + 26, X0 - 60), (AX + 366, AY + 26, X0 + 30), 30, 8, COAT), zd(13, X0 - 14, X0 + 6, STEEL, AX + 380, AY + 18, 14, 2), spring((AX + 352, AY + 44, X0 - 230), (AX + 352, AY + 44, X0 - 40), 11, 3, 16), rod((AX + 352, AY + 44, X0 - 40), (AX + 362, AY + 24, X0 + 24), 4, STEEL, 6), xd(14, AX + 362, AX + 392, RUBBER, AY + 6, X0 + 70, 14, 3))

# ── 서포터 암 · 가스 스프링 (가운데 17, 왼쪽 19, 오른쪽 21) ──
def support(z, s):
    """프레임에서 뒤로 나와 레이키를 누르는 긴 팔과, 균평판을 당기는 짧은 팔. s는 짧은 팔이 있는 쪽."""
    out = [ringed(60, 8, COAT, (DX, DY, z), (0, 0, 1), 26, 6)]
    for o in (-34, 34):
        out += [side([(DX - 52, DY - 20), (DX - 52, DY + 74), (DX - 14, DY + 104), (DX + 60, DY + 92), (DX + 96, DY + 20), (DX + 70, DY - 40)], z + o - 4, z + o + 4, COAT)]
    e, k, r = np.array((DX + 44, DY + 52, z)), np.array((AX + 306, DY + 26, z)), np.array((AX + 372, AY + 6, z))
    out += [bar(e, k, 58, 54, COAT), zd(11, z - 48, z + 48, STEEL, e[0], e[1], 12, 2), zd(10, z - 44, z + 44, STEEL, k[0], k[1], 12, 2), ringed(14, 2.4, STEEL, (k[0], k[1], z + 40), (1, 0, 0), 14, 5)]
    out += [bar(k + (0, 0, o), r + (0, 0, o), 5, 48, COAT, (1, 0, 0)) for o in (-24, 24)] + [bar(k + (24, -10, 0), r + (22, 20, 0), 44, 5, COAT, (1, 0.4, 0)), zd(9, z - 40, z + 40, STEEL, r[0], r[1], 12, 2), block(r[0] - 26, r[0] + 14, r[1] - 26, r[1] + 16, z - 44, z + 44, COAT, 3)]
    a, b = np.array((DX + 6, DY + 98, z)), np.array((DX + 210, DY + 96, z))
    out += [rod(a, a + (b - a) * 0.52, 12, COAT, 14), rod(a + (b - a) * 0.5, b, 6, SILVER, 10), zd(8, z - 16, z + 16, STEEL, b[0], b[1], 10), bar(b, b - (0, 46, 0), 24, 8, COAT, (0, 0, 1))]
    w = z + s * 128
    q0, q1, q2 = np.array((DX + 30, DY + 6, w)), np.array((AX + 236, DY - 24, w)), np.array((AX + 300, AY + 112, w))
    out += [ringed(58, 6, COAT, (DX, DY, w), (0, 0, 1), 26, 6), bar(q0, q1, 40, 42, COAT), zd(9, w - 34, w + 34, STEEL, q1[0], q1[1], 12, 2)] + [bar(q1 + (0, 0, o), q2 + (0, 0, o), 5, 36, COAT, (1, 0, 0)) for o in (-18, 18)] + [zd(8, w - 32, w + 32, STEEL, q2[0], q2[1], 12, 2), block(q2[0] - 20, q2[0] + 16, q2[1] - 26, q2[1] + 12, w - 36, w + 36, COAT, 3)]
    a, b = np.array((DX - 10, DY + 74, w)), np.array((DX + 176, DY + 44, w))
    out += [bar((DX - 10, DY + 50, w), (DX - 10, DY + 82, w), 26, 10, COAT, (0, 0, 1)), rod(a, a + (b - a) * 0.52, 11, COAT, 14), rod(a + (b - a) * 0.5, b, 5.5, SILVER, 10), zd(7, w - 14, w + 14, STEEL, b[0], b[1], 10), bar(b, b - (0, 40, 0), 22, 8, COAT, (0, 0, 1))]
    out += [bar((DX - 30, DY + 98, z), (DX - 66, DY + 168, z), 22, 7, STEEL, (0, 0, 1)), drum(13, 0, 58, CAP, (DX - 62, DY + 160, z), (-0.45, 0.89, 0), 14, 4)]
    return out


put("support_17", *support(430, 1), *support(-430, -1))
lr("support", 19, 21, *support(2230, -1))

# ── 흙당김 유닛 (Fig.25): 팔을 돌리는 모터가 든 둥근 통 ──
def puller(z, s):
    c = (DX + 6, DY - 34)
    zz = lambda a, b: sorted((z + s * a, z + s * b))
    out = [zd(116, *zz(0, 10), COAT, *c, 36, 2), spin([(0, 0), (108, 0), (112, 8), (110, 40), (98, 54), (40, 62), (0, 62)], CAP, (*c, z + s * 10), (0, 0, s), 36), zd(26, *zz(70, 96), CAP, c[0] - 40, c[1] + 44, 18, 4)]
    out += [*[hexbolt((c[0] + 100 * cos(t), c[1] + 100 * sin(t), z + s * 48), (0, 0, s), 6, 6) for t in np.arange(6) * pi / 3], side([(c[0] + 20, c[1] + 90), (c[0] - 20, c[1] + 90), (c[0] - 30, c[1] + 140), (c[0] + 10, c[1] + 140)], *zz(-2, 8), COAT)]
    half_ = [(c[0] + 92 * cos(t), c[1] + 92 * sin(t)) for t in np.linspace(0.15, pi - 0.15, 18)]
    out += [side(half_ + [(c[0] + 58 * cos(t), c[1] + 58 * sin(t)) for t in np.linspace(pi - 0.15, 0.15, 18)], *zz(-6, -2), PALE), bar((c[0], c[1], z - s * 9), (c[0] + 30, c[1] + 84, z - s * 9), 6, 12, COAT, (1, 0, 0)), spring((c[0] + 90, c[1] + 20, z - s * 16), (c[0] + 176, c[1] + 24, z - s * 16), 11, 2.6, 9)]
    return out


pair("puller_25", *puller(660, 1))
pair("puller_25", *puller(2360, 1))

# ── 사이드 키트 (Fig.24): 연장 레이키를 펴고 접는 모터 ──
sk = [(AX + x, AY + y) for x, y in ((20, 250), (-20, 300), (0, 356), (60, 372), (120, 340), (190, 322), (214, 276), (180, 240))]
z = 2770
c = np.array([(x, y) for x, y in sk])
mid = c.mean(0)
lr_ = [loft([[(x, y, z) for x, y in sk], [(x, y, z + 70) for x, y in sk], [(*(mid + (np.array((x, y)) - mid) * 0.86), z + 88) for x, y in sk]], CAP), side([tuple(mid + (np.array(p) - mid) * 1.05) for p in sk], z + 28, z + 34, COAT), bar((AX + 60, AY + 226, z + 40), (AX + 60, AY + 262, z + 40), 60, 50, COAT)]
lr_ += [bar((AX + 150, AY + 286, z - 14), (AX + 262, AY + 236, z - 14), 8, 38, PALE, (0, 1, 0)), zd(16, z - 22, z + 4, STEEL, AX + 150, AY + 286, 14, 2), sweep(curve([(AX + 256, AY + 238, z - 14), (AX + 330, AY + 150, z + 60), (AX + 386, AY + 60, z + 200), (AX + 392, AY + 26, X0 + 60)], 12), 4, STEEL, 6), hose([(AX + 20, AY + 300, z + 40), (AX - 50, AY + 318, z + 10), (DX + 20, DY + 58, z - 70)], 7, CAP, 12, 8)]
pair("sidekit_24", *lr_)

# ── 유압배관 (Fig.26): 벨브와 제어박스 ──
vx = AX - 330
v = [block(vx, vx + 150, DY + 40, DY + 170, 640, 900, COAT, 8), block(vx + 150, vx + 166, DY + 60, DY + 150, 660, 880, CAP, 4), bar((vx + 70, AY + 300, 700), (vx + 70, DY + 44, 700), 50, 10, COAT), bar((vx + 70, AY + 300, 850), (vx + 70, DY + 44, 850), 50, 10, COAT), xd(16, vx - 14, vx, CAP, DY + 80, 850, 10, 3)]
for i, z in enumerate((676, 724, 800, 848)):
    v += [yd(12, DY + 168, DY + 196, STEEL, vx + 90, z, 6), tube([(vx + 90, DY + 192, z), (vx + 90, DY + 226, z), (vx + 60, DY + 232, z)], 7, STEEL, 16, 8)]
v += [hose(curve([(vx + 62, DY + 232, z), (vx - 20, DY + 226 + 20 * i, z - 90), (150 + 10 * i, DY + 260 + 26 * i, 220 - 20 * i), (60, 800 + 40 * i, 120 + 14 * i), (-30, 900 + 30 * i, 110 + 20 * i)], 40), 8, CAP, 24, 8) for i, z in enumerate((676, 724))]
v += [drum(14, 0, 60, STEEL, (-30, 900 + 30 * i, 110 + 20 * i), (-1, 0.2, 0), 14, 3) for i in (0, 1)]
v += [hose(curve([(vx + 62, DY + 232, z), (vx + 120, DY + 262, z - 180), (DX - 120, DY + 266, 470), (DX - 90, DY + 230, s * 330)], 40), 8, CAP, 24, 8) for z, s in ((800, 1), (848, -1))]
put("valve_26", *v)

# ── 전장 부품 (Fig.27): 수신기, 부저, 배선, 손에 드는 송신기 ──
e = [block(216, 300, 760, 880, -156, -92, CAP, 8), yd(4, 880, 960, CAP, 240, -124, 8), yd(17, 880, 902, CAP, 280, -124, 16, 3), bar((250, 820, -92), (250, 820, -76), 60, 60, COAT)]
e += [block(212, 224, 770, 862, 104, 164, GREY, 6), block(209, 213, 838, 854, 114, 154, GLASS, 1), *[xd(6, 207, 212, c_, y, z, 10, 1) for y, z, c_ in ((820, 122, RED), (820, 146, BLUE), (800, 122, WHITE), (800, 146, WHITE), (782, 134, AMBER))], ringed(16, 2, CAP, (218, 880, 134), (1, 0, 0), 14, 5), bar((206, 880, 80), (206, 880, 140), 10, 8, COAT)]
wire = lambda pts, r=6: sweep(curve(pts, 26), r, WIRE, 6)
e += [wire([(258, 762, -124), (300, 700, -110), (400, 640, -130), (DX - 50, DY + 66, -300), (DX - 52, DY + 40, -700), (DX - 50, DY + 40, -1200), (DX - 60, HY - 30, -1330), (DX - 60, DY + 70, -1500), (DX - 44, DY + 36, -1900), (DX - 44, DY + 36, -2660), (AX - 40, AY + 316, -2770)]),
      wire([(258, 762, -110), (320, 690, -40), (400, 650, 140), (DX - 50, DY + 66, 420), (DX - 52, DY + 40, 700), (DX - 50, DY + 40, 1200), (DX - 60, HY - 30, 1330), (DX - 60, DY + 70, 1500), (DX - 44, DY + 36, 1900), (DX - 44, DY + 36, 2660), (AX - 40, AY + 316, 2770)]),
      wire([(230, 780, -124), (150, 800, -130), (40, 860, -140), (-30, 880, -150)], 7), drum(13, 0, 40, CAP, (-30, 880, -150), (-1, 0.1, 0), 12, 3)]
e += [ringed(54, 2.6, CAP, (DX, DY, z), (0, 0, 1), 20, 5) for z in (-2500, -1950, -1100, -760, 760, 1100, 1950, 2500)]
put("receiver_27", *e)

export(sys.argv[1], mesh, nodes)
