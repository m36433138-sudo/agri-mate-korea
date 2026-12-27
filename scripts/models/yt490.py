"""얀마 트랙터 YT488 · YT490 · YT5101 · YT5113 (A · AR 포함) 전체 3D 모형을 만든다 (src/assets/models/yt490.glb.gz).

실행:  v/bin/python scripts/models/yt490.py <나올 파일.glb>   (v는 front_axle.py 머리말의 가상환경)
줄이기: yr8d.py 머리말과 같다.

근거
- 부품책 세 권(YT490 · 5101 · 5113 / YT490AR · 5101AR · 5113AR / YT488)과 엔진 책: 그림마다 조각 하나. 세 책은 거의 같아서 모형 하나를 같이 쓴다.
- 겉모습은 새 YT488A와 로더를 단 YT5101의 실물 사진, 속의 자리는 정비 책자의 배치도(엔진룸 · 미션 · 캐빈 · 유압)의 비율.
- 앞뒤 바퀴 사이와 바퀴 크기는 책자의 제원(YT5101 · 5113)이고 나머지는 비율로 그렸다. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 델타(하프크롤러)와 한일 로더는 그 칸을 열었을 때만 보이는 선택 장치다. 로더는 부품책이 없어 사진대로 모양만 그렸다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 앞차축, y = 0은 땅.
이름: 묶음_그림 번호 (YT490 책). r은 AR 책, m은 YT488 책, E는 엔진 책의 그림이고, 그림이 없는 것은 묶음 이름만.
"""
import math
import sys

import numpy as np

import engine101
from kit import *  # noqa: F403

TRED, COAT, CAP, CREAM, CLOTH = (0.66, 0.04, 0.085), (0.15, 0.155, 0.17), (0.13, 0.135, 0.15), (0.82, 0.765, 0.55), (0.215, 0.22, 0.235)   # CAP(검은 플라스틱)이 이보다 어두우면 화면이 고무로 알고 흙먼지를 입힌다
LOAD, ORANGE, GEAR = (0.84, 0.30, 0.17), (0.88, 0.42, 0.08), (0.50, 0.53, 0.56)
RX, RY, FY = 2400, 740, 535                             # 뒤차축의 x와 높이, 앞차축 높이
TF, TR = 765, 710                                       # 바퀴 가운데 (앞, 뒤)
CY = 880                                                # 크랭크축 높이
mesh, nodes, made = {}, [], {}
cos, sin, pi = math.cos, math.sin, math.pi


def place(name, shape, m=None):
    made[name] = made.get(name, 0) + 1
    nodes.append((name if made[name] == 1 else f"{name}-{made[name]}", shape, m))


def put(name, *raws):
    shape = f"{name}~{made.get(name, 0) + 1}"
    mesh[shape] = join(*raws)
    place(name, shape)


def pair(name, *raws):
    """왼쪽에 그린 것을 오른쪽에도."""
    shape = f"{name}~{made.get(name, 0) + 1}"
    mesh[shape] = join(*raws)
    place(name, shape)
    place(name, shape, put_at(mirror=True))


def xd(r, a, b, color, y, z, n=18, c=0.0):
    return drum(r, min(a, b), max(a, b), color, (0, y, z), (1, 0, 0), n, c)


def yd(r, a, b, color, x, z, n=18, c=0.0):
    return drum(r, min(a, b), max(a, b), color, (x, 0, z), (0, 1, 0), n, c)


def zd(r, a, b, color, x, y, n=18, c=0.0):
    return drum(r, min(a, b), max(a, b), color, (x, y, 0), (0, 0, 1), n, c)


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


def rod(a, b, r, color=SILVER, n=10):
    return sweep([a, b], r, color, n)


def wire(points, r=6, color=WIRE, n=26, k=6):
    return sweep(curve(points, n), r, color, k)


def coil(a, b, r, w, turns, color=STEEL, m=8, k=5):
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    u = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0)); u /= np.linalg.norm(u)
    v = np.cross(d, u)
    t = np.linspace(0, turns * 2 * pi, int(turns * m) + 1)
    return sweep(a + (b - a) * (t / t[-1])[:, None] + r * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * v), w, color, k)


def gear(x, y, z, r, w, color=GEAR, n=None):
    """x축에 끼운 기어."""
    return sprocket(r, w, color, (x, y, z), n or max(14, int(r / 3.6)), (1, 0, 0), r * 0.34)


def bearing(x, y, z, r, w=20):
    return join(spin([(r * 0.62, x - w / 2), (r, x - w / 2), (r, x + w / 2), (r * 0.62, x + w / 2), (r * 0.62, x - w / 2)], SILVER, (0, y, z), (1, 0, 0), 24), *[xd(r * 0.12, x - w * 0.3, x + w * 0.56, STEEL, y + r * 0.81 * cos(t), z + r * 0.81 * sin(t), 6) for t in np.arange(8) * pi / 4])


def shaft(y, z, x0, x1, r, gears=(), ends=True):
    """x축 방향 축: 단이 진 봉, 기어들 (x, 반지름, 폭), 양 끝 베어링."""
    out = [xd(r, x0, x1, STEEL, y, z, 16, 3), xd(r * 0.8, x0 - 26, x1 + 26, SILVER, y, z, 14, 3)]
    out += [gear(x, y, z, g, w) for x, g, w in gears]
    return out + ([bearing(x, y, z, r * 1.9, 18) for x in (x0 - 10, x1 + 10)] if ends else [])


def pack(x0, x1, y, z, r, k=7):
    """다판 클러치 뭉치: 통과 그 속에 겹친 판."""
    w = (x1 - x0) / (2 * k + 1)
    return [spin([(r * 0.5, x0), (r, x0), (r, x0 + w * 1.4), (r * 0.5, x0 + w * 1.4)], IRON, (0, y, z), (1, 0, 0), 28), *[xd(r * (0.96 if i % 2 else 0.88), x0 + w * (1.8 + i * 1.7), x0 + w * (2.9 + i * 1.7), IRON if i % 2 else HOT, y, z, 28) for i in range(k)], *[bar((x0 + w, y + r * 0.98 * cos(t), z + r * 0.98 * sin(t)), (x1, y + r * 0.98 * cos(t), z + r * 0.98 * sin(t)), 22, 7, IRON, (0, cos(t), sin(t))) for t in np.arange(6) * pi / 3]]


def bolts(points, axis, r=9, h=9, color=STEEL):
    return [hexbolt(p, axis, r, h, color) for p in points]


def circle(c, r, k, axis="z", start=0.0):
    """원 위에 고르게 놓인 자리."""
    t = np.arange(k) * 2 * pi / k + start
    x, y, z = c
    return [(x + r * cos(a), y + r * sin(a), z) if axis == "z" else (x, y + r * cos(a), z + r * sin(a)) if axis == "x" else (x + r * cos(a), y, z + r * sin(a)) for a in t]


def box(x0, x1, y0, y1, z0, z1, color, c=6):
    return block(min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), min(z0, z1), max(z0, z1), color, c)


def plug(p, d, s=16, color=CAP):
    """커넥터 하나."""
    d = np.asarray(d, float) / np.linalg.norm(d)
    return bar(p, np.asarray(p, float) + d * s * 1.9, s * 1.2, s, color, (0, 1, 0) if abs(d[1]) < 0.8 else (1, 0, 0))


def fitting(p, d, r=11):
    """호스 끝의 너트."""
    d = np.asarray(d, float) / np.linalg.norm(d)
    return drum(r, -4, 26, STEEL, p, d, 6)


def oil(points, r=9, color=CAP, n=30, ends=True):
    """유압 호스: 끝에 너트."""
    p = [np.asarray(q, float) for q in points]
    out = [sweep(curve(p, n), r, color, 9)]
    if ends:
        out += [fitting(p[0], p[1] - p[0], r * 1.35), fitting(p[-1], p[-2] - p[-1], r * 1.35)]
    return join(*out)


def hull(rows, paint):
    """앞뒤로 이은 겉판: 단면마다 (x, y, z) 점의 수가 같다. 바깥이 앞면이 되게 스스로 고치고, 안쪽 면도 어둡게 넣는다."""
    g = np.array(rows, float)
    s = surf(g, paint)
    mid = g.mean(1)[:, None]
    if ((np.cross(np.gradient(g, axis=1), np.gradient(g, axis=0))) * (g - mid)).sum() < 0:
        s = Raw(s.p, -s.n, s.c, s.t[:, ::-1])
    back = Raw(s.p - s.n * 5, -s.n, np.tile((0.12, 0.12, 0.13), (len(s.p), 1)), s.t[:, ::-1])
    return join(s, back)


# ── 바퀴 ──
def tyre(R, W, r0, lugs, lug, color=CAP):
    """농용 바퀴: 바깥쪽이 +z. R 겉 반지름, W 폭, r0 휠 반지름, 여덟 팔 자로 번갈아 난 lugs 쌍의 높은 돌기."""
    b, h = R - lug, W / 2
    prof = [(r0, -h * 0.80), (r0 + 14, -h * 0.90), (r0 + (b - r0) * 0.42, -h), (r0 + (b - r0) * 0.74, -h * 0.97), (b - 18, -h * 0.90), (b, -h * 0.72), (b + 5, 0)]
    prof += [(r, -z) for r, z in prof[-2::-1]]
    out = [spin(prof, RUBBER, (0, 0, 0), (0, 0, 1), 54, True)]
    for i in range(lugs * 2):
        s = 1 if i % 2 else -1
        a = pi * i / lugs
        rows = []
        for t in np.linspace(0, 1, 6):
            z = s * (-0.05 * h + 1.02 * h * t)
            q = a + 0.42 * (1 - t) ** 1.25 * (560 / R)
            top = R - max(0, t - 0.8) * 5 * 26
            low = b - 14 - max(0, t - 0.62) * 80
            w0, w1 = (0.040 + 0.012 * t) * 560 / R * 1.05, (0.027 + 0.010 * t) * 560 / R * 1.05
            rows.append([(rr * cos(q + w), rr * sin(q + w), z) for rr, w in ((low, w0), (top, w1), (top, -w1), (low, -w0))])
        out.append(loft(rows, color))
    return out


def wheel(R, r0, W, dish, hub, holes, color=CREAM):
    """휠: 바깥 테(림), 안으로 우묵한 원판과 창 넷, 볼트 자리."""
    h = W / 2
    out = [spin([(r0 + 14, h * 0.80), (r0 + 16, h * 0.86), (r0 - 4, h * 0.88), (r0 - 10, h * 0.72), (r0 - 26, h * 0.60), (r0 - 34, h * 0.22), (r0 - 54, h * 0.10), (r0 - 54, -h * 0.30), (r0 - 26, -h * 0.60), (r0 - 10, -h * 0.72), (r0 - 4, -h * 0.88), (r0 + 16, -h * 0.86), (r0 + 14, -h * 0.80)], color, (0, 0, 0), (0, 0, 1), 54)]
    inner = r0 - 40
    out += [spin([(hub * 0.62, dish - 7), (hub * 1.5, dish - 7), (hub * 1.9, dish + 12), (inner * 0.78, dish + 26), (inner * 0.78, dish + 38), (hub * 1.85, dish + 25), (hub * 1.45, dish + 6), (hub * 0.62, dish + 6)], color, (0, 0, 0), (0, 0, 1), 44)]
    for i in range(4):                                     # 테와 원판을 잇는 넓은 다리 넷
        a = i * pi / 2 + pi / 4
        rows = [[(rr * cos(a + s * w), rr * sin(a + s * w), dish + 26 + dz + k * 10) for s, k in ((-1, 0), (1, 0), (1, 1), (-1, 1))] for rr, w, dz in ((inner * 0.70, 0.62, 0), (inner * 0.86, 0.42, 4), (inner + 4, 0.30, -6))]
        out.append(loft(rows, color))
        out += bolts([((inner * 0.93) * cos(a + q), (inner * 0.93) * sin(a + q), dish + 36) for q in (-0.13, 0.13)], (0, 0, 1), 13, 14, SILVER)
    out += bolts(circle((0, 0, dish + 6), hub * 1.12, holes), (0, 0, 1), 13, 13, SILVER)
    return out


mesh["ftyre"] = join(*tyre(552, 372, 318, 17, 44), *wheel(552, 312, 372, -22, 92, 8))
mesh["fhub"] = join(*[r.move(0, 0, -52) for r in (zd(74, 24, 66, COAT, 0, 0, 24, 6), zd(52, 66, 92, COAT, 0, 0, 20, 6), *bolts(circle((0, 0, 44), 103, 8, "z", 0.39), (0, 0, 1), 11, 22, STEEL), *[zd(7, 10, 60, STEEL, x, y, 8) for x, y, _ in circle((0, 0, 0), 103, 8, "z", 0.39)])])
mesh["rtyre"] = join(*tyre(762, 480, 442, 20, 52), *wheel(762, 434, 480, 20, 118, 8))
rd = [spin([(150, 34), (238, 34), (250, 46), (250, 104), (238, 116), (168, 116), (150, 100)], COAT, (0, 0, 0), (0, 0, 1), 44), *bolts(circle((0, 0, 116), 205, 4, "z", 0.4), (0, 0, 1), 15, 14, SILVER), *[box(-26, 26, 226, 266, 40, 110, COAT, 4).turn((0, 0, 1), k * 90) for k in range(4)]]
mesh["rdisc"] = join(*rd)
mesh["rhub"] = join(zd(74, 10, 60, COAT, 0, 0, 26, 6), zd(46, 60, 88, COAT, 0, 0, 20, 6), *[zd(9, -20, 46, STEEL, x, y, 8) for x, y, _ in circle((0, 0, 0), 132, 8, "z", 0.39)], *bolts(circle((0, 0, 40), 132, 8, "z", 0.39), (0, 0, 1), 13, 14, STEEL))
for name, shape, x, y, z in (("fwheel_57", "ftyre", 0, FY, TF), ("fwheel_59", "fhub", 0, FY, TF), ("rwheel_142", "rtyre", RX, RY, TR), ("rwheel_143", "rdisc", RX, RY, TR), ("rwheel_144", "rhub", RX, RY, TR)):
    for mirror in (False, True):
        place(name, shape, put_at(x, y, -z if mirror else z, mirror))

# ── 앞차축 ──
AY = 612                                                # 차축 하우징 가운데 높이
c = [spin([(0, 60), (118, 66), (150, 84), (156, 130), (150, 178), (118, 200), (70, 222), (66, 300), (60, 520), (74, 540), (92, 548), (92, 566), (0, 566)], COAT, (0, AY, 0), (0, 0, 1), 34, True)]
c += [spin([(0, -62), (70, -62), (118, -40), (118, 66), (0, 66)], COAT, (0, AY, 0), (0, 0, 1), 34), spin([(66, -62), (62, -300), (58, -520), (74, -540), (92, -548), (92, -566), (0, -566)], COAT, (0, AY, 0), (0, 0, 1), 28)]
c += [xd(74, 60, 170, COAT, AY, 60, 26, 6), xd(58, 170, 196, COAT, AY, 60, 24, 4), xd(62, -176, -60, COAT, AY, 60, 24, 6), *bolts(circle((0, AY, 200), 128, 12), (0, 0, 1), 8, 7), zd(12, 196, 214, GOLD, -60, AY - 90, 6), *[bar((x, AY + 60, s * 330), (x, AY + 60, s * 520), 14, 46, COAT) for s in (-1, 1) for x in (-34, 34)]]
put("faxle_47", *c)
b = []
for x, w in ((-250, 74), (232, 66)):                     # 차축을 프레임 밑에 매다는 앞뒤 받침과 부싱
    b += [front([(-190, 760), (190, 760), (190, 716), (120, 690), (96, AY), (60, AY - 78), (-60, AY - 78), (-96, AY), (-120, 690), (-190, 716)], x - w / 2, x + w / 2, COAT), xd(66, x - w / 2 - 12, x + w / 2 + 12, IRON, AY, 0, 26, 4), xd(50, x - w / 2 - 16, x + w / 2 + 16, BRASS, AY, 0, 24, 3), *bolts([(x - w / 2, 738, s * 160) for s in (-1, 1)] + [(x - w / 2, 738, s * 100) for s in (-1, 1)], (-1, 0, 0), 12, 10)]
put("faxle_27", *b)
pair("faxle_30", box(-60, 60, 716, 772, 206, 262, COAT, 6), box(-46, 46, 690, 716, 210, 258, RUBBER, 6), *bolts([(x, 744, 262) for x in (-32, 32)], (0, 0, 1), 11, 10))
put("faxle_29", yd(9, AY + 60, AY + 96, STEEL, 30, 360, 10), wire([(30, AY + 92, 360), (60, 760, 340), (150, 830, 260), (190, 900, 214)], 6), yd(15, 896, 930, CAP, 190, 214, 14, 4))

pair("king_32", yd(84, 716, 744, COAT, 0, 628, 28, 5), yd(60, 744, 770, COAT, 0, 628, 24, 5), *bolts(circle((0, 744, 628), 68, 6, "y"), (0, 1, 0), 10, 9), box(-70, 70, 690, 716, 560, 640, COAT, 6), yd(8, 770, 786, GOLD, 0, 628, 8))
pair("king_34", box(-30, 96, 758, 796, 470, 600, CAP, 8), wire([(0, 790, 600), (40, 800, 480), (120, 790, 330), (170, 800, 240)], 9), yd(22, 770, 800, CAP, 0, 628, 16, 4))

up = [yd(92, 640, 716, COAT, 0, 628, 30, 8), yd(104, 556, 646, COAT, 0, 628, 30, 10), zd(80, 548, 600, COAT, 0, AY, 28, 5), *bolts(circle((0, 650, 628), 96, 8, "y"), (0, 1, 0), 8, 7)]
pair("fcase_60", *up)
low = [loft([[(106 * cos(t) * k, y, 628 + 102 * sin(t) * k) for t in np.arange(18) * pi / 9] for y, k in ((556, 1), (520, 1.02), (456, 0.92), (424, 0.62))], COAT), zd(118, 640, 690, COAT, 0, FY, 34, 8), *bolts(circle((0, FY, 690), 104, 10), (0, 0, 1), 8, 7), bar((40, 520, 610), (178, 512, 560), 50, 34, COAT), yd(17, 484, 552, STEEL, 176, 560, 14, 3), yd(11, 408, 428, GOLD, 0, 628, 6)]
pair("fcase_49", *low)
pair("fcase_53", zd(58, 640, 712, IRON, 0, FY, 26, 5), zd(120, 706, 734, IRON, 0, FY, 34, 5), zd(46, 734, 780, IRON, 0, FY, 22, 6), *[zd(9, 730, 752, STEEL, x, y, 8) for x, y, _ in circle((0, FY, 0), 103, 8)], ringed(80, 8, RUBBER, (0, FY, 694), (0, 0, 1), 28, 6))

y0 = 566
p = [zd(40, -250, 250, COAT, 196, y0 + 44, 24, 5), zd(18, -470, 470, SILVER, 196, y0 + 44, 14, 3), *[zd(46, s * 236, s * 264, COAT, 196, y0 + 44, 24, 4) for s in (-1, 1)], *[zd(27, s * 454, s * 500, COAT, 196, y0 + 44, 16, 4) for s in (-1, 1)], *[yd(12, y0 + 78, y0 + 104, STEEL, 196, s * 200, 6) for s in (-1, 1)], *[box(150, 196, y0 + 10, y0 + 80, s * 130 - 18, s * 130 + 18, COAT, 4) for s in (-1, 1)]]
put("pst_65", *p)
put("pst_69", skinz([(262, y0 - 6), (262, y0 + 92), (232, y0 + 122), (150, y0 + 122)], -240, 240, COAT, 6), *bolts([(180, y0 + 125, z) for z in (-180, 180)], (0, 1, 0), 9, 8))
pair("tierod_36", rod((196, y0 + 44, 486), (186, 540, 556), 14, COAT, 14), drum(20, 0, 50, STEEL, (194, y0 + 38, 500), (-0.1, -0.35, 0.9), 6, 3), yd(21, 516, 560, COAT, 178, 560, 18, 6), yd(11, 484, 516, STEEL, 178, 560, 6), yd(22, 508, 518, RUBBER, 178, 560, 16, 3))
put("pst_71", *[oil([(196, y0 + 106, s * 200), (196, y0 + 170, s * 196), (300, 800, 170 + s * 14), (560, 826, 176 + s * 14), (840, 846, 184 + s * 14), (1010, 960, 240 + s * 14), (1120, 1180, 170 + s * 14)], 10, CAP, 40) for s in (-1, 1)])

put("fdiff_38", spin([(60, 110), (136, 126), (140, 142), (128, 152), (60, 152)], GEAR, (0, AY, 0), (0, 0, 1), 36), *[bar((62 * cos(t), AY + 62 * sin(t), 114), (134 * cos(t), AY + 134 * sin(t), 130), 9, 9, STEEL, (0, 0, 1)) for t in np.arange(30) * pi / 15], xd(20, 60, 236, STEEL, AY, 60, 14, 3), spin([(16, 30), (34, 34), (52, 70), (20, 78)], GEAR, (0, AY, 60), (1, 0, 0), 20), bearing(110, AY, 60, 46, 22), bearing(166, AY, 60, 42, 20))
put("fdiff_40", zd(58, 40, 112, IRON, 0, AY, 26, 8), zd(72, 104, 116, IRON, 0, AY, 28, 3), *[spin([(10, z), (36, z), (28, z + s * 22), (10, z + s * 22)], GEAR, (0, AY, 0), (0, 0, 1), 16) for z, s in ((48, 1), (100, -1))], *[yd(24, AY + a, AY + b, GEAR, 0, 74, 14, 5) for a, b in ((22, 44), (-44, -22))], yd(8, AY - 58, AY + 58, STEEL, 0, 74, 10))
put("fdiff_44", sprocket(48, 20, IRON, (0, AY, 16), 16, (0, 0, 1), 18), *[zd(54 - i % 2 * 5, 20 + i * 4, 23 + i * 4, IRON if i % 2 else HOT, 0, AY, 26) for i in range(5)], oil([(-40, AY + 118, 10), (-60, 740, 60), (120, 800, 170), (400, 822, 190)], 8))
pair("fshaft_45", zd(17, 150, 600, STEEL, 0, AY, 14, 3), zd(21, 560, 590, STEEL, 0, AY, 14), sprocket(34, 34, GEAR, (0, AY, 606), 14, (0, 0, 1), 14), zd(38, 540, 556, SILVER, 0, AY, 22, 3))
pair("fshaft_51", yd(17, 480, 706, STEEL, 0, 640, 14, 3), sprocket(44, 24, GEAR, (0, 660, 640), 18, (0, 1, 0), 18), sprocket(36, 30, GEAR, (0, 486, 640), 14, (0, 1, 0), 18), zd(98, 604, 622, GEAR, 0, FY, 34, 3), *[yd(38, y, y + 16, SILVER, 0, 640, 22, 3) for y in (690, 460)])

pair("ffender_72", *[g for g in (loft([[(610 * cos(t), FY + 610 * sin(t) + dy, z) for z, dy in ((590, 0), (640, 9), (765, 12), (900, 9), (950, -8), (950, -14), (900, 2), (765, 5), (640, 2), (590, -7))] for t in np.linspace(0.36, 2.32, 18)], COAT),
     sweep([(20, 760, 600), (30, 1000, 560), (30, 1130, 640), (30, 1136, 880)], 15, COAT, 10), bar((-90, 1130, 640), (150, 1130, 640), 40, 8, COAT), *bolts([(x, 1150, 700) for x in (-60, 60)], (0, 1, 0), 10, 6, SILVER))])

# ── 프레임 · 웨이트 · 발판 ──
fr = [(-430, 610), (-430, 830), (-300, 860), (980, 860), (980, 700), (760, 640), (330, 640), (290, 770), (-130, 770), (-180, 640), (-330, 600)]
s_ = [g for s in (-1, 1) for g in (side(fr, s * 186, s * 204, COAT), *bolts([(x, y, s * 204) for x in (-390, -330) for y in (660, 720, 780)] + [(x, y, s * 204) for x in (620, 700, 780, 860, 930) for y in (690, 760, 830)] + [(x, 820, s * 204) for x in (-200, -60, 80, 220, 360)], (0, 0, s), 11, 9))]
s_ += [box(-440, -300, 610, 830, -186, 186, COAT, 8), box(300, 330, 660, 830, -186, 186, COAT, 3), box(-150, 90, 832, 846, -186, 186, COAT, 2)]
put("chassis_24", *s_)
put("chassis_26", *[g for s in (-1, 1) for g in (side([(760, 610), (760, 850), (1300, 850), (1560, 800), (1560, 560), (1420, 520), (1240, 560), (1000, 580)], s * 206, s * 226, COAT), *bolts([(x, y, s * 226) for x in (800, 880, 950) for y in (680, 750, 820)] + [(x, y, s * 226) for x in (1380, 1460, 1530) for y in (600, 680, 760)], (0, 0, s), 13, 10), *[zd(26, s * 226, s * 232, STEEL, x, 700, 18, 2) for x in (1090, 1200)])], box(990, 1010, 600, 840, -206, 206, COAT, 3))
put("weight_23", box(-470, -430, 610, 830, -210, 210, COAT, 4), *[side([(-690, 560), (-690, 690), (-560, 760), (-440, 760), (-440, 590)], s * 150 - 9, s * 150 + 9, COAT) for s in (-1, 1)], *bolts([(-470, y, z) for y in (650, 790) for z in (-180, 180)], (-1, 0, 0), 13, 10))
put("weight_331", box(-706, -686, 540, 700, -300, 300, COAT, 4), bar((-700, 700, -300), (-700, 700, 300), 34, 26, COAT), box(-720, -540, 700, 716, -110, 110, COAT, 3), yd(20, 640, 790, SILVER, -640, 0, 16, 4), ringed(18, 5, SILVER, (-640, 804, 0), (0, 0, 1), 16, 6))
wb = [box(-900, -712, 510, 716, -330, 330, COAT, 14), box(-912, -898, 560, 680, -210, 210, CAP, 6), *[xd(24, -930, -898, STEEL, 630, z, 14, 5) for z in (-150, 150)], *[box(-880, -735, 712, 730, z - 26, z + 26, COAT, 4) for z in (-230, 230)]]
put("weight_21", *wb)


def tread(x0, x1, y, z0, z1):
    """은색 발판: 테두리와 오톨도톨한 구멍."""
    out = [flat([(x0 + 30, z1), (x1 - 30, z1), (x1, z1 - 40), (x1, z0), (x0, z0), (x0, z1 - 40)], y, y + 26, CASE)]
    return out + [yd(13, y + 26, y + 33, SILVER, x, z, 8, 2) for x in np.arange(x0 + 40, x1 - 20, 48) for z in np.arange(z0 + 30, z1 - 20, 46)]


st = [g for y in (806, 588, 366) for g in tread(888, 1220, y, 690, 890)]
st += [side([(870, 340), (870, 1000), (902, 1000), (902, 340)], 668, 690, COAT), side([(1216, 340), (1236, 340), (1262, 700), (1262, 960), (1236, 960), (1216, 640)], 640, 890, COAT), *[bar((886, y, 684), (1230, y, 684), 24, 60, COAT) for y in (806, 588, 366)]]
put("step_246", *st)
put("step_246", *tread(900, 1180, 690, -880, -700), *tread(930, 1160, 372, -900, -740), *[bar((x, 900, -690), (x, 330, -720), 30, 10, COAT) for x in (930, 1150)], bar((930, 330, -720), (1160, 330, -900), 10, 60, COAT), side([(920, 330), (1165, 330), (1165, 352), (920, 352)], -900, -720, COAT))

# 프로펠러축: 미션에서 앞차축으로
put("prop_42", xd(24, 250, 1560, STEEL, 560, 60, 16, 3), *[g for x in (236, 760, 1570) for g in (xd(38, x - 34, x + 34, IRON, 560 if x > 300 else 590, 60, 20, 5), bearing(x + 46, 560 if x > 300 else 590, 60, 40, 18))], sweep([(196, AY, 60), (250, 570, 60)], 22, IRON, 12))
put("prop_55", xd(46, 300, 720, COAT, 560, 60, 24, 4), xd(46, 830, 1500, COAT, 560, 60, 24, 4), xd(64, 724, 826, COAT, 560, 60, 26, 10), *[box(745, 805, 560, 700, s * 100 + 42, s * 100 + 78, COAT, 5) for s in (-1, 1)], *[ringed(47, 5, STEEL, (x, 560, 60), (1, 0, 0), 26, 6) for x in (310, 710, 840, 1490)])

# ── 본네트 ──
HX = [905, 700, 450, 200, 0, -200, -360, -480, -570, -622]
HT = [1716, 1702, 1672, 1626, 1576, 1518, 1468, 1428, 1396, 1376]          # 가운데 위
HB = [1290, 1262, 1205, 1105, 1000, 905, 862, 846, 846, 850]               # 옆판 아래
HW = [392, 392, 390, 386, 380, 368, 352, 334, 316, 300]                    # 반폭


def ring(i, grow=0.0):
    t, b, w = HT[i] + grow, HB[i], HW[i] + grow
    h = t - b
    half = [(b, w * 0.93), (b + h * 0.28, w * 0.985), (b + h * 0.52, w), (b + h * 0.70, w * 0.975), (b + h * 0.82, w * 0.90), (b + h * 0.915, w * 0.72), (t - h * 0.025, w * 0.42), (t, w * 0.14)]
    return [(HX[i], y, z) for y, z in half] + [(HX[i], y, -z) for y, z in half[::-1]]


MESHB = (0.125, 0.125, 0.14)


def hood_z(x, y):
    """본네트 겉면의 z (왼쪽): x에서 높이 y인 자리."""
    i = min(max(sum(1 for q in HX if q > x) - 1, 0), len(HX) - 2)
    t = (HX[i] - x) / (HX[i] - HX[i + 1])
    r = [np.array(ring(k)[:8]) for k in (i, i + 1)]
    q = r[0] * (1 - t) + r[1] * t
    return float(np.interp(y, q[:, 1], q[:, 2]))


def hood_y(x, z):
    i = min(max(sum(1 for q in HX if q > x) - 1, 0), len(HX) - 2)
    t = (HX[i] - x) / (HX[i] - HX[i + 1])
    r = [np.array(ring(k)[4:8])[::-1] for k in (i, i + 1)]
    q = r[0] * (1 - t) + r[1] * t
    return float(np.interp(abs(z), q[:, 2], q[:, 1]))


def patch(corners, color, off=3.0, n=10, m=4, top=False):
    """본네트 겉면에 붙은 네모난 판: 네 모서리 (x, y) (위쪽 판은 (x, z))를 겉면에 얹는다."""
    a, b, c, d = [np.asarray(q, float) for q in corners]
    g = []
    for u in np.linspace(0, 1, n + 1):
        row = []
        for v in np.linspace(0, 1, m + 1):
            q = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
            row.append((q[0], hood_y(*q) + off, q[1]) if top else (q[0], q[1], hood_z(*q) + off))
        g.append(row)
    r = surf(np.array(g), lambda i, j: color)
    up = r.n @ (np.array((0, 1, 0)) if top else np.array((0, 0, 1)))
    return Raw(r.p, -r.n, r.c, r.t[:, ::-1]) if up.mean() < 0 else r


rows = [ring(i) for i in range(len(HX))]
h_ = [hull(rows, lambda i, j: TRED)]
nose = [(-622 - 10 * (1 - abs(z) / 300), y, z) for _, y, z in rows[-1]]
cen = np.array([-640, 1130, 0])
h_ += [hull([[tuple(cen + (np.array(p) - cen) * f + np.array((dx, 0, 0))) for p in rows[-1]] for f, dx in ((1.0, 0), (0.97, -14), (0.90, -20), (0.86, -10))], lambda i, j: TRED if i < 2 else CAP)]
h_ += [loft([[tuple(cen + (np.array(p) - cen) * f + np.array((dx, 0, 0))) for p in rows[-1]] for f, dx in ((0.87, -6), (0.86, -12))], MESHB)]
V = [((0, 1010), (0, 1230)), ((0, 1226), (150, 1330)), ((0, 1226), (-150, 1330)), ((150, 1330), (268, 1352)), ((-150, 1330), (-268, 1352))]
h_ += [bar((-664, a[1], a[0]), (-664, b[1], b[0]), 34 if a[0] or b[0] else 40, 16, SILVER, (1, 0, 0)) for a, b in V] + [bar((-662, y, -200), (-662, y, 200), 6, 8, COAT) for y in (950, 990, 1290, 1320)]
h_ += [patch([(-500, -190), (-90, -120), (-90, 120), (-500, 190)], MESHB, 3, 12, 8, True), *[bar((x, hood_y(x, 0) + 5, -w), (x, hood_y(x, 0) + 5, w), 5, 5, COAT) for x, w in ((-430, 100), (-300, 90), (-170, 80))]]
vent = [patch([(-520, 1080), (-190, 1230), (-110, 1080), (-440, 960)], MESHB), patch([(-430, 925), (-60, 1050), (20, 1000), (-330, 880)], MESHB)]
h_ += vent + [Raw(r.p * (1, 1, -1), r.n * (1, 1, -1), r.c, r.t[:, ::-1]) for r in vent]
put("bonnet_236", *h_)
pair("headlamp_220", loft([[(-630, 1262, 292), (-634, 1330, 296), (-634, 1352, 130), (-638, 1290, 160)], [(-640, 1266, 290), (-648, 1326, 292), (-650, 1346, 134), (-648, 1294, 160)]], LAMP), patch([(-620, 1262), (-250, 1382), (-330, 1392), (-620, 1330)], LAMP, 5), patch([(-620, 1330), (-330, 1392), (-300, 1400), (-620, 1342)], SILVER, 7), *[xd(30, -652, -638, LAMP, 1306, z, 18, 4) for z in (184, 246)],
     loft([[(-632, 912, 250), (-634, 1150, 292), (-636, 1120, 200), (-634, 930, 176)], [(-646, 918, 244), (-652, 1140, 284), (-654, 1112, 204), (-648, 934, 182)]], LAMP), xd(34, -660, -644, SILVER, 1050, 236, 20, 5))
sc = [(905, 1010), (905, 1288), (700, 1260), (450, 1202), (250, 1124), (90, 1040), (60, 980), (200, 900), (905, 900)]
pair("sidecover_237", side(sc, 352, 362, CAP), *[bar((a[0], a[1], 364), (b[0], b[1], 364), 14, 8, COAT, (0, 0, 1)) for a, b in zip(sc, sc[1:] + sc[:1])], *[zd(4.5, 360, 364.5, GREY, x, y, 5) for x in np.arange(240, 880, 44) for y in np.arange(940, 1240, 44) if y < 1090 + (x - 240) * 0.25], side(pill((760, 1190), (840, 1190), 26, 26), 362, 372, COAT))
put("lock_270", box(-470, -420, 1290, 1330, -40, 40, COAT, 4), ringed(24, 5, STEEL, (-440, 1350, 0), (0, 0, 1), 18, 6), coil((-440, 1250, 26), (-440, 1294, 26), 10, 2.4, 6), wire([(-440, 1300, -30), (-300, 1290, -200), (100, 1280, -330), (500, 1200, -340), (760, 1130, -346)], 4), box(740, 800, 1110, 1150, -366, -340, COAT, 5))
put("hoodframe_234", *[bar((-300, 850, s * 230), (-300, 1300, s * 230), 40, 30, COAT) for s in (-1, 1)], bar((-300, 1300, -245), (-300, 1300, 245), 40, 30, COAT), *[sweep(bent([(-300, 1290, s * 236), (-440, 1290, s * 236), (-520, 1160, s * 220), (-520, 870, s * 200), (-440, 850, s * 190)], 40), 12, COAT, 8) for s in (-1, 1)], bar((-520, 1010, -212), (-520, 1010, 212), 24, 8, COAT))
put("hoodframe_235", planar([(-360, -400), (360, -400), (370, 130), (300, 330), (150, 400), (-150, 400), (-300, 330), (-370, 130)], (822, 1280, 0), (0, 0, 1), (0, 1, 0), 8, COAT), *[bar((822, 880, s * 330), (822, 1620, s * 330), 44, 34, COAT) for s in (-1, 1)], *[zd(14, s * 340, s * 372, STEEL, 800, 1560, 12, 3) for s in (-1, 1)], *[xd(16, 800, 812, CASE, 1380, z, 12) for z in (-180, 60, 220)])

# ── 엔진 (4TNV94CHT): 앞뒤로 누운 크랭크, 앞에 팬, 오른쪽이 흡기 · 연료 · 오일필터, 왼쪽이 배기 · 터빈 ──
en = {k: [r.turn((0, 1, 0), 90).move(0, CY, 0) for r in v] for k, v in engine101.engine(0.0, 0.0, 30.0, 590.0, -112.0).items()}
for name, keys in {"engblock_E1": ["1"], "engblock_E3": ["3", "4"], "engblock_E4": ["11", "12", "13"], "intake_E5": ["14", "17", "18"], "intake_E6": ["15"], "intake_E9": ["19", "16"], "enginner_E8": ["5", "6"], "enginner_E10": ["7", "8", "9", "2"],
                   "lube_E11": ["21", "22"], "water_E13": ["23", "24"], "fuelsys_E14": ["25"], "fuelsys_E15": ["26", "27", "28"], "starter_E17": ["29"], "starter_E18": ["30"], "ecu_E23": ["31", "32", "33"]}.items():
    put(name, *[g for k in keys for g in en[k]])
gc = [(-176, 790), (176, 790), (194, 920), (130, 1086), (-60, 1096), (-130, 1086), (-194, 920)]
put("engblock_E2", front(gc, -12, 4, COAT), *bolts([(-12, y * 0.94 + CY * 0.06, z * 0.94) for z, y in gc], (-1, 0, 0), 9, 8), xd(58, -26, -12, IRON, CY, 0, 24, 4), xd(40, -22, -12, COAT, 1010, 60, 20, 3))
put("engblock_1", *[box(x, x + 70, 1180, 1192, -80, 80, COAT, 3) for x in (60, 470)], *[g for x in (95, 505) for g in (ringed(22, 7, COAT, (x, 1290, 0), (0, 0, 1), 18, 8), bar((x, 1186, 0), (x, 1272, 0), 30, 12, COAT))], wire([(120, 1240, 90), (300, 1262, 100), (560, 1240, 60)], 7))
pair("engblock_3", box(180, 300, 846, 872, 150, 200, COAT, 5), yd(40, 872, 904, RUBBER, 240, 176, 22, 6), box(190, 290, 904, 960, 126, 200, COAT, 6), hexbolt((240, 960, 176), (0, 1, 0), 15, 14, STEEL), box(520, 600, 846, 872, 150, 200, COAT, 5), yd(36, 872, 900, RUBBER, 560, 176, 22, 6), box(520, 600, 900, 950, 150, 200, COAT, 6))
put("lube_E12", oil([(210, CY + 330, 260), (230, CY + 200, 236), (330, CY + 60, 160)], 9, STEEL), oil([(230, CY + 350, 230), (330, CY + 330, 170), (470, CY + 120, 140)], 7, STEEL), oil([(360, CY + 40, -170), (300, CY - 40, -206), (240, CY - 90, -180)], 9))
dp = [spin([(40, 96), (74, 108), (104, 132), (104, 170), (110, 172), (110, 186), (104, 188), (104, 366), (110, 368), (110, 384), (104, 386), (104, 570), (110, 572), (110, 588), (104, 590), (104, 620), (74, 646), (40, 658)], SILVER, (0, 1408, 0), (1, 0, 0), 38), *[ringed(107, 5, STEEL, (x, 1408, 0), (1, 0, 0), 34, 6) for x in (179, 376, 580)]]
dp += [bar((x, 1290, s * 70), (x, 1400, s * 104), 60, 10, COAT, (1, 0, 0)) for x in (240, 500) for s in (-1, 1)] + [box(300, 380, 1512, 1546, -40, 40, CAP, 6), *[sweep([(x, 1505, 24), (x, 1540, 60), (340, 1530, 40)], 5, STEEL, 6) for x in (200, 560)], tube([(110, 1408, 0), (60, 1400, 40), (60, 1290, 190), (220, 1240, 230)], 40, SILVER, 60, 16), *[g for x in (150, 400, 600) for g in (yd(11, 1500, 1530, STEEL, x, 30, 6),)]]
put("dpf_E7", *dp)
fl = [yd(44, 1000, 1120, CAP, 300, -330, 26, 8), yd(48, 1120, 1150, CASE, 300, -330, 26, 4), bar((300, 1150, -330), (300, 1150, -210), 90, 14, COAT), yd(36, 960, 1040, LAMP, 420, -334, 24, 6), yd(42, 1040, 1080, CASE, 420, -334, 24, 4), bar((420, 1080, -334), (420, 1090, -214), 80, 12, COAT)]
fl += [oil(p, 7) for p in ([(300, 1140, -360), (360, 1170, -330), (420, 1060, -360)], [(320, 1140, -300), (260, 1120, -240), (190, 1000, -190)], [(420, 1070, -300), (560, 1000, -330), (760, 900, -300), (900, 800, -300)])]
put("fuelsys_E16", *fl)
for name, x, z, s in (("ecu_E19", -470, 60, 1), ("ecu_E21", -470, -230, 1)):
    put(name, box(x, x + 44, 880, 1070, z, z + 170, SILVER, 6), *[box(x - 7, x, 900, 1050, q, q + 6, SILVER, 1) for q in np.linspace(z + 16, z + 150, 7)], *[box(x + 44, x + 72, 900 + k * 82, 966 + k * 82, z + 24, z + 146, CAP, 4) for k in (0, 1)])
for name, z in (("ecu_E20", 60), ("ecu_E22", -230)):
    put(name, box(-420, -412, 860, 1100, z - 14, z + 184, COAT, 2), *[xd(8, -480, -400, STEEL, y, z + k, 8) for y in (870, 1084) for k in (-6, 176)], box(-440, -360, 852, 862, z - 14, z + 184, COAT, 2))

# ── 냉각 · 흡기 ──
rad = [box(-250, -186, 890, 1370, -290, 290, CAP, 4), box(-262, -174, 1366, 1408, -272, 272, CAP, 10), box(-262, -174, 850, 892, -300, 300, CAP, 8), *[box(-262, -174, 880, 1366, s * 292, s * 306, COAT, 3) for s in (-1, 1)], *[box(-256, -252, y, y + 7, -286, 286, GREY, 0) for y in range(906, 1366, 22)], yd(26, 1408, 1434, STEEL, -216, 150, 18, 4)]
rad += [spin([(290, -172), (300, -172), (296, -110), (290, -110), (290, -172)], CAP, (0, CY + 165, -50 + 50), (1, 0, 0), 40), hose([(-190, 1388, 200), (-110, 1396, 200), (-20, 1300, 120), (10, 1250, 20)], 24, CAP, 14, 10, 24), hose([(-190, 872, -210), (-90, 850, -230), (20, 930, -190), (40, 996, -80)], 24, CAP, 14, 10, 24), box(-150, -30, 1200, 1340, -336, -284, LAMP, 14), yd(18, 1340, 1358, CAP, -90, -310, 14, 4)]
put("radiator_2", *rad)
put("radiator_19", *[box(-300, -170, 1412, 1420, z, z + 150, CAP, 2) for z in (-235, -75, 85)], *[side([(-262, 860), (-262, 1340), (-300, 1340), (-300, 900)], s * 308, s * 313, CAP) for s in (-1, 1)], box(-270, -170, 838, 846, -300, 300, CAP, 2))
ac = [zd(96, -196, 150, CAP, -372, 1318, 36, 10), zd(100, 60, 74, CAP, -372, 1318, 36, 3), zd(70, 150, 176, CAP, -372, 1318, 30, 6), zd(40, -230, -196, CAP, -372, 1318, 22, 4), *[box(-380, -364, 1408, 1424, z, z + 40, COAT, 3) for z in (-120, 40)], bar((-372, 1226, -150), (-372, 1226, 130), 90, 8, COAT)]
ac += [hose([(-372, 1318, 170), (-330, 1320, 236), (-150, 1360, 292), (60, 1310, 300), (180, 1230, 280)], 36, CAP, 18, 12, 34), yd(26, 1390, 1424, CAP, -330, -150, 18, 4)]
put("aircleaner_20", *ac)
put("oilcooler_198", *[box(-306, -284, 880 + k * 34, 896 + k * 34, -270, 270, CASE, 4) for k in range(8)], *[box(-308, -282, 872, 1140, s * 262, s * 288, CASE, 4) for s in (-1, 1)], *[box(-300, -290, 896 + k * 34, 914 + k * 34, -262, 262, GREY, 0) for k in range(7)])
put("oilcooler_199", *[oil([(-296, y, 280), (-250, y - 20, 318), (0, 830 + k * 24, 250), (500, 826 + k * 24, 256), (1000, 790 + k * 24, 262), (1330, 760 + k * 24, 236)], 11, STEEL, 44) for k, y in enumerate((900, 1120))])
put("fuelcooler_15", *[box(-352, -336, 1150 + k * 18, 1158 + k * 18, -120, 120, SILVER, 2) for k in range(5)], *[box(-354, -334, 1144, 1236, s * 116, s * 128, SILVER, 2) for s in (-1, 1)], oil([(-344, 1156, -126), (-300, 1130, -300), (-60, 1080, -334), (240, 1130, -340)], 6))

# ── 배기 · 요소수 · 연료탱크 ──
SX, SZ = 772, -640                                      # 오른쪽에 선 S.C.R. 통
put("scr_E24", spin([(60, 960), (112, 975), (124, 1000), (124, 1452), (112, 1476), (60, 1490)], SILVER, (SX, 0, SZ), (0, 1, 0), 34), *[ringed(126, 5, STEEL, (SX, y, SZ), (0, 1, 0), 32, 6) for y in (1090, 1380)], tube([(650, 1408, 0), (716, 1420, -30), (740, 1440, -330), (752, 1330, -470), (764, 1240, -540)], 42, SILVER, 70, 16), *[drum(14, 0, 50, STEEL, (SX + 90, y, SZ + 90), (0.7, 0, 0.7), 8, 3) for y in (1040, 1430)])
cv = [[(SX + 148 * cos(t), y, SZ + 148 * sin(t)) for t in np.linspace(pi * 0.56, pi * 1.98, 22)] for y in (962, 976, 1476, 1492)]
put("scr_8", hull([[tuple(np.array(p) * (1, 1, 1) + ((SX - p[0]) * k, 0, (SZ - p[2]) * k)) for p in r] for r, k in zip(cv, (0.05, 0, 0, 0.05))], lambda i, j: COAT), yd(146, 1486, 1494, COAT, SX, SZ, 34, 2), *[hexbolt((SX + 149 * cos(t), y, SZ + 149 * sin(t)), (cos(t), 0, sin(t)), 8, 6, STEEL) for t in (-2.4, -1.2, 0.2) for y in (1000, 1450)], box(SX + 118, SX + 136, 1100, 1476, SZ - 60, SZ + 20, COAT, 3))
put("scr_9", box(640, 900, 922, 944, SZ - 120, -206, COAT, 4), *[bar((x, 700, -226), (x, 930, SZ + 60), 18, 60, COAT) for x in (690, 860)], yd(90, 944, 962, COAT, SX, SZ, 28, 4), bar((SX + 30, 1300, SZ + 140), (SX + 90, 1300, -400), 46, 10, COAT), *bolts([(x, 944, z) for x in (670, 870) for z in (SZ - 90, -300)], (0, 1, 0), 11, 10))
px, pz = SX + 6, SZ + 24
sp = [tube([(px, 1486, pz), (px, 2400, pz), (px + 20, 2560, pz), (px + 90, 2660, pz)], 47, COAT, 130, 20), yd(66, 1600, 1622, COAT, px, pz, 28, 3), yd(66, 2348, 2370, COAT, px, pz, 28, 3), spin([(65, 1610), (65, 2360)], COAT, (px, 0, pz), (0, 1, 0), 30), *[box(px - 5 + 65 * cos(t), px + 5 + 65 * cos(t), y, y + 24, pz - 5 + 65 * sin(t), pz + 5 + 65 * sin(t), CAP, 1) for t in np.arange(14) * pi / 7 for y in list(range(1650, 1860, 42)) + list(range(2080, 2340, 42))], bar((px, 2010, pz), (px + 170, 2010, pz + 40), 40, 10, COAT)]
put("stack_7", *sp)
d = [loft([[(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)] for y, x0, x1, z0, z1 in ((432, 590, 850, 520, 760), (440, 580, 862, 510, 776), (930, 572, 868, 508, 780), (940, 580, 860, 514, 772))], CAP), box(560, 850, 944, 1130, 520, 750, CAP, 22), yd(40, 1130, 1156, CAP, 620, 640, 22, 5), yd(56, 1156, 1186, CAP, 620, 640, 22, 6)]
d += [zd(46, 772, 790, CASE, 720, 800, 24, 3), zd(34, 788, 836, BLUE, 720, 800, 20, 5), box(690, 750, 740, 760, 772, 784, CASE, 2), *[bar((x, 700, 226), (x, 430, 520), 18, 60, COAT) for x in (620, 820)]]
put("def_17", *d)
put("def_18", hose([(640, 1100, 530), (650, 1180, 430), (690, 1190, 200), (700, 1240, -200), (740, 1300, -470)], 11, CAP, 14, 8, 30), hose([(610, 1090, 530), (600, 1150, 440), (640, 1160, 200), (640, 1210, -200), (720, 1270, -480)], 9, CAP, 14, 8, 30), zd(20, 500, 530, SILVER, 640, 1100, 12, 3))
ft = lambda z0, z1: loft([[(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)] for y, x0, x1 in ((410, 960, 1560), (430, 930, 1590), (700, 900, 1600), (846, 900, 1600), (862, 920, 1580))], CAP)
put("fuel_10", ft(250, 640), ft(-640, -250), sweep(bent([(1100, 440, 250), (1100, 400, 160), (1100, 400, -160), (1100, 440, -250)], 60), 24, CAP, 14), tube([(960, 850, 560), (940, 920, 600), (930, 970, 640)], 30, CAP, 40, 14), drum(42, 0, 30, CAP, (928, 972, 644), (-0.2, 0.7, 0.68), 20, 5))
pair("fuel_12", skinz([(880, 880), (880, 520), (930, 396), (1600, 396)], 236, 652, COAT, 5), *[skinz([(x, 398), (x, 868)], 640, 656, COAT, 30) for x in (1080, 1420)], bar((880, 640, 648), (1600, 640, 648), 26, 6, COAT))
put("fuel_14", yd(24, 700, 830, SILVER, 860, -300, 20, 6), yd(28, 720, 738, COAT, 860, -300, 20, 2), bar((860, 730, -300), (860, 730, -226), 40, 8, COAT), yd(8, 830, 850, STEEL, 860, -300, 8))
put("fuel_16", *[oil(p, 8) for p in ([(860, 846, -300), (800, 930, -330), (600, 960, -346), (430, 1040, -346)], [(860, 696, -300), (900, 640, -290), (980, 620, -300), (1010, 560, -330)], [(-300, 1130, -200), (60, 900, -300), (700, 790, -250), (980, 860, -300), (1040, 866, -400)], [(1040, 866, 400), (1000, 920, 300), (1000, 920, -300), (1060, 866, -420)])])

# ── 미션: 앞 하우징 · 댐퍼 · 케이스 ──
Y1, Y2, Z2, Y3, Y4, Z4 = 800, 700, 96, 596, 660, -106    # 입력축, 주축, 피구동축, 카운터축
bell = [[(x, CY - dy + r * sin(t) * k, r * cos(t)) for t in np.arange(26) * pi / 13] for x, r, k, dy in ((612, 214, 1, 0), (640, 214, 1, 0), (650, 204, 1, 0), (720, 190, 1, 6), (770, 120, 1, 20), (800, 96, 1, 24))]
fh = [loft(bell, COAT), *[bar((640, CY + 206 * sin(t), 206 * cos(t)), (766, CY - 16 + 118 * sin(t), 118 * cos(t)), 10, 30, COAT, (0, cos(t), -sin(t))) for t in np.arange(10) * pi / 5 + 0.3], *bolts(circle((640, CY, 0), 200, 14, "x"), (1, 0, 0), 9, 9), *[g for s in (-1, 1) for g in (box(690, 760, 800, 960, s * 150, s * 190, COAT, 5), *bolts([(725, y, s * 190) for y in (830, 920)], (0, 0, s), 13, 9))], box(700, 780, 1050, 1080, -70, 70, COAT, 5)]
put("fhousing_74", *fh)
put("damper_76", spin([(40, 606), (100, 606), (106, 616), (172, 616), (172, 632), (106, 632), (100, 642), (40, 642)], IRON, (0, CY, 0), (1, 0, 0), 40), *[coil((624, CY + 134 * sin(t) - 26 * cos(t), 134 * cos(t) + 26 * sin(t)), (624, CY + 134 * sin(t) + 26 * cos(t), 134 * cos(t) - 26 * sin(t)), 15, 5, 4) for t in np.arange(6) * pi / 3], *bolts(circle((632, CY, 0), 160, 8, "x"), (1, 0, 0), 9, 8))
put("damper_77", front([(-190, 700), (190, 700), (206, 880), (150, 1070), (-150, 1070), (-206, 880)], 596, 604, COAT), *bolts([(596, y, z) for y, z in ((720, -170), (720, 170), (1050, 130), (1050, -130))], (-1, 0, 0), 9, 8))
put("damper_78", xd(26, 630, 830, STEEL, CY, 0, 18, 3), xd(34, 640, 690, GEAR, CY, 0, 22, 3), bearing(740, CY, 0, 54, 24), bearing(778, CY, 0, 50, 22), xd(46, 830, 850, IRON, CY, 0, 22, 4))
u0, u1 = np.array((880.0, CY - 4, 0)), np.array((1236.0, Y1 + 6, 0))
put("input_79", sweep([u0, u1], 27, STEEL, 18), *[g for p, q in ((u0, 856), (u1, 1262)) for g in (xd(48, q - 10, q + 10, IRON, p[1], 0, 24, 4), box(p[0] - 30, p[0] + 30, p[1] - 30, p[1] + 30, -13, 13, IRON, 5), box(p[0] - 30, p[0] + 30, p[1] - 13, p[1] + 13, -34, 34, IRON, 5))], sweep([u0 + (u1 - u0) * 0.62, u0 + (u1 - u0) * 0.84], 35, IRON, 18))


def sect(x, hw, y0, y1, c=0.24):
    """미션 케이스 한 단면: 모를 깎은 네모."""
    k = min(hw, (y1 - y0) / 2) * 2 * c
    return [(x, y0, -hw + k), (x, y0, hw - k), (x, y0 + k, hw), (x, y1 - k, hw), (x, y1, hw - k), (x, y1, -hw + k), (x, y1 - k, -hw), (x, y0 + k, -hw)]


def rib(x, hw, y0, y1, w=12, g=14, c=0.24):
    """케이스를 두른 갈비(플랜지)."""
    return loft([sect(x - w / 2, hw + g, y0 - g, y1 + g, c), sect(x + w / 2, hw + g, y0 - g, y1 + g, c)], CASE_)


CASE_ = (0.20, 0.205, 0.22)                               # 검게 칠한 주물
fc = [loft([sect(x, w, a, b, 0.3) for x, w, a, b in ((1290, 120, 620, 880), (1310, 168, 540, 890), (1372, 224, 470, 896))], CASE_), rib(1378, 224, 470, 896, 16, 16, 0.3), xd(62, 1262, 1294, CASE_, Y1, 0, 26, 5), *[bar((1300, 700 + 160 * sin(t), 150 * cos(t)), (1370, 690 + 200 * sin(t), 206 * cos(t)), 10, 24, CASE_, (0, cos(t), -sin(t))) for t in np.arange(12) * pi / 6], *bolts([(1386, 683 + 210 * sin(t) * 1.02, 214 * cos(t)) for t in np.arange(16) * pi / 8], (-1, 0, 0), 8, 8)]
put("mcase_82", *fc)
ch = [loft([sect(x, 222, 470, 896, 0.3) for x in (1392, 1800)], CASE_), *[rib(x, 222, 470, 896, 10, 12, 0.3) for x in (1440, 1500, 1560, 1620, 1680, 1740)], rib(1796, 222, 470, 896, 18, 18, 0.3), *[g for s in (-1, 1) for y, x in ((600, 1480), (600, 1700)) for g in (zd(56, s * 222, s * 250, CASE_, x, y, 26, 5), zd(24, s * 250, s * 256, STEEL, x, y, 6, 2))]]
put("mcase_84", *ch)
mc = [loft([sect(x, w, a, b, c_) for x, w, a, b, c_ in ((1806, 222, 470, 880, 0.3), (1840, 206, 470, 852, 0.28), (2160, 206, 460, 850, 0.26), (2230, 216, 450, 850, 0.2), (2620, 206, 450, 850, 0.2))], CASE_), rib(2620, 206, 450, 850, 18, 14, 0.2), rib(1815, 222, 470, 880, 16, 18, 0.3)]
mc += [g for s in (-1, 1) for g in (zd(190, s * 200, s * 232, CASE_, RX, RY - 60, 40, 5), *[bar((x, 480, s * 212), (x, 830, s * 212), 20, 12, CASE_, (0, 0, 1)) for x in (1900, 2000, 2100)], bar((1840, 640, s * 212), (2200, 640, s * 212), 14, 12, CASE_), zd(26, s * 206, s * 216, STEEL, 1960, 520, 6, 2))]
mc += [yd(20, 850, 960, CASE_, 1880, 120, 16, 4), yd(30, 960, 990, YELLOW, 1880, 120, 18, 5), yd(24, 436, 452, STEEL, 2000, 0, 6, 3)]
put("mcase_81", *mc)
put("mcase_85", loft([sect(2632, 196, 460, 840, 0.22), sect(2690, 180, 480, 820, 0.24)], CASE_), xd(74, 2690, 2726, CASE_, 590, 0, 28, 6), xd(46, 2690, 2716, CASE_, 740, 70, 22, 5), *bolts([(2690, y, z) for y in (490, 610, 730, 808) for z in (-150, 150)] + [(2690, 490, 0), (2690, 808, 0)], (1, 0, 0), 9, 9))

IH = [spin([(0, x) if k == 0 else (r, x) for k, (r, x) in enumerate(((0, 1450), (96, 1450), (128, 1462), (128, 1476), (108, 1484), (108, 1640), (120, 1650), (120, 1668), (96, 1676), (0, 1676)))], IRON, (0, Y1 - 60, 0), (1, 0, 0), 36)]
IH += [drum(20, 0, 60, SILVER, (1400 + (6 if i % 2 else 0), Y1 - 60 + 76 * sin(t), 76 * cos(t)), (1, 0, 0), 14, 4) for i, t in enumerate(np.arange(9) * 2 * pi / 9)] + [drum(20, 0, 60, SILVER, (1666, Y1 - 60 + 76 * sin(t), 76 * cos(t)), (1, 0, 0), 14, 4) for t in np.arange(9) * 2 * pi / 9 + 0.3]
IH += [drum(116, -9, 9, STEEL, (1398, Y1 - 60, 0), (1, 0.22, 0), 34, 3), drum(116, -9, 9, STEEL, (1738, Y1 - 60, 0), (1, 0.28, 0), 34, 3), box(1370, 1470, Y1 - 220, Y1 - 176, -90, 90, CASE, 6), side([(1376, Y1 - 180), (1410, Y1 - 180), (1424, Y1 - 60), (1396, Y1 - 40)], -118, -104, CASE)]
put("ihmt_117", *IH)
put("ihmt_92", xd(24, 1330, 1780, STEEL, Y1 - 60, 0, 16, 4), xd(29, 1335, 1400, GEAR, Y1 - 60, 0, 20, 3), bearing(1420, Y1 - 60, 0, 52, 22))
put("ihmt_91", *shaft(Y1 - 60, 0, 1752, 1850, 44, [(1790, 82, 34), (1830, 60, 24)]))

VC = (0.62, 0.65, 0.67)


def valve(x0, x1, y0, y1, z, s, sol=4, color=VC):
    """옆에 붙은 밸브 뭉치: 알루미늄 몸통, 솔레노이드 줄, 막음 볼트."""
    w = (x1 - x0) / (sol + 0.4)
    return [box(x0, x1, y0, y1, z, z + s * 52, color, 5), *[g for i in range(sol) for g in (yd(15, y1, y1 + 62, CAP, x0 + w * (i + 0.7), z + s * 26, 16, 4), yd(17, y1 + 20, y1 + 48, CASE, x0 + w * (i + 0.7), z + s * 26, 16, 2), box(x0 + w * (i + 0.7) - 9, x0 + w * (i + 0.7) + 9, y1 + 26, y1 + 44, z + s * 40, z + s * 62, CAP, 2))], *bolts([(x, y, z + s * 52) for x in (x0 + 12, x1 - 12) for y in (y0 + 12, y1 - 12)], (0, 0, s), 8, 7), *[zd(9, z + s * 52, z + s * 60, STEEL, x0 + (x1 - x0) * k, (y0 + y1) / 2, 6) for k in (0.3, 0.5, 0.7)]]


put("valves_86", *valve(1410, 1600, 690, 780, 236, 1, 3), oil([(1600, 720, 262), (1700, 700, 280), (1790, 760, 262)], 8))
put("valves_87", box(1840, 2040, 864, 926, -110, 60, VC, 6), *[g for i in range(4) for g in (zd(15, 60, 118, CAP, 1870 + i * 46, 895, 16, 4), zd(17, 78, 102, CASE, 1870 + i * 46, 895, 16, 2))], *bolts([(x, 926, z) for x in (1856, 2024) for z in (-94, 44)], (0, 1, 0), 9, 8), zd(11, -128, -110, STEEL, 1940, 890, 6))
put("valves_88", *valve(2070, 2210, 720, 800, 222, 1, 2), *[wire([(2080 + i * 60, 850, 262), (2060, 900, 230), (2000, 900, 150)], 5) for i in (0, 1)])
put("valves_m68", *valve(1420, 1610, 640, 730, 236, 1, 3), bar((1500, 680, 300), (1500, 800, 312), 26, 9, STEEL))
pipe = lambda pts, r=9: oil(pts, r, STEEL, 30)
put("mpipe_118", *[pipe([(1400, y, z), (1470, y + 20, z + 6), (1580, y - 10, z + 4), (1690, y + 24, z)]) for y, z in ((560, 150), (560, 176), (850, -150))])
put("mpipe_119", *[pipe([(1850, y, z), (1960, y + 24, z + 8), (2090, y - 20, z), (2190, y + 10, z - 10)]) for y, z in ((560, 150), (570, -150), (820, -130))])
put("mpipe_120", pipe([(1840, 830, 262), (1900, 850, 250), (1990, 870, 200), (2010, 860, 110)], 8), pipe([(1610, 740, 290), (1700, 820, 270), (1800, 860, 200), (1850, 900, 80)], 8))
put("mpipe_196", pipe([(2210, 760, 276), (2300, 800, 262), (2420, 870, 214), (2560, 850, 222), (2640, 700, 214)], 8))
put("mpipe_197", pipe([(2090, 716, 262), (2000, 640, 270), (1800, 540, 272), (1640, 520, 252)], 8), pipe([(2120, 716, 262), (2010, 610, 280), (1800, 510, 284), (1600, 500, 252)], 8))
put("mpump_121", xd(62, 1806, 1850, CASE, 560, -118, 26, 6), xd(20, 1786, 1806, STEEL, 560, -118, 12), *bolts(circle((1850, 560, -118), 50, 5, "x"), (1, 0, 0), 8, 7), tube([(1830, 510, -118), (1830, 484, -90), (1900, 474, 0)], 15, STEEL, 24, 10))
put("mpump_122", gear(1780, 560, -118, 54, 18), xd(14, 1740, 1806, STEEL, 560, -118, 12))
put("mpump_123", gear(1780, 660, -84, 46, 18), xd(13, 1756, 1812, STEEL, 660, -84, 12))
put("mpump_m93", gear(1780, 664, -88, 50, 20), xd(15, 1750, 1816, STEEL, 664, -88, 12))

# 미션 속 축 (자리와 차례만)
put("input_89", *shaft(Y1, 0, 1300, 1400, 22, [(1350, 46, 26)]))
put("input_90", *shaft(Y2, Z2, 1830, 2200, 24, [(1862, 78, 26), (2110, 60, 30), (2160, 92, 28)]))
put("input_83", spin([(52, 1386), (92, 1386), (92, 1398), (60, 1398), (60, 1412), (52, 1412), (52, 1386)], CASE, (0, Y1, 0), (1, 0, 0), 28), *bolts(circle((1398, Y1, 0), 80, 6, "x"), (1, 0, 0), 8, 7))
put("clutch_93", *pack(1902, 1982, Y2, Z2, 74), *pack(1990, 2064, Y2, Z2, 74, 6), xd(24, 1880, 2090, STEEL, Y2, Z2, 16))
put("clutch_95", *shaft(Y3, 20, 1830, 2230, 25, [(1862, 62, 26), (1930, 84, 24), (2020, 96, 26), (2140, 66, 26)]))
put("clutch_m74", *shaft(Y3, 20, 1830, 2230, 27, [(1880, 74, 26), (1970, 92, 26), (2070, 70, 26), (2160, 84, 24)]))
put("reverser_m57", *pack(1420, 1500, Y1 - 60, 0, 84), *pack(1540, 1620, Y1 - 60, 0, 84), *shaft(Y1 - 60, 0, 1360, 1720, 25, [(1390, 66, 24), (1520, 72, 24), (1670, 78, 26)]), *shaft(Y3, 90, 1360, 1480, 16, [(1400, 48, 24)]))
put("reverser_m58", *shaft(Y2 - 60, 110, 1360, 1760, 22, [(1520, 82, 26), (1600, 60, 26), (1700, 88, 26)]))
put("reverser_m60", rod((1500, 800, 312), (1700, 880, 240), 7, STEEL), rod((1700, 880, 240), (1720, 1020, 160), 7, STEEL), *[ringed(11, 4, STEEL, p, (0, 0, 1), 14, 6) for p in ((1500, 800, 312), (1720, 1020, 160))])
put("reduce_97", *shaft(Y4 + 110, Z4, 1850, 2200, 22, [(1880, 58, 26), (2080, 76, 26), (2150, 50, 30)]))
put("reduce_98", *shaft(Y4 - 90, Z4 - 6, 1880, 2210, 22, [(1910, 70, 26), (2000, 52, 26), (2090, 84, 28), (2170, 58, 26)]))
put("reduce_99", *shaft(RY - 60, 0, 2050, 2230, 32, [(2100, 74, 34)]), spin([(26, 2236), (58, 2236), (84, 2290), (30, 2300)], GEAR, (0, RY - 60, 0), (1, 0, 0), 22))
put("reduce_m78", *shaft(Y2 + 70, 130, 1850, 2010, 18, [(1880, 44, 24), (1960, 64, 24)]))
put("reduce_108", rod((1900, 834, -40), (2200, 834, -40), 10, STEEL), rod((1900, 824, -150), (2200, 824, -150), 10, STEEL), *[g for x, z in ((1980, -40), (2110, -150)) for g in (box(x - 14, x + 14, 812, 846, z - 18, z + 18, BRASS, 4), side([(x - 34, 640), (x - 24, 640), (x - 8, 800), (x + 8, 800), (x - 6, 640), (x + 4, 640), (x + 16, 820), (x - 16, 820)], z - 8, z + 8, BRASS))])
put("reduce_m84", rod((1840, 846, 60), (2160, 846, 60), 10, STEEL), *[g for x in (1910, 2060) for g in (box(x - 14, x + 14, 826, 858, 42, 78, BRASS, 4), box(x - 7, x + 7, 700, 830, 52, 68, BRASS, 3))])
put("fwd_111", *shaft(520, 60, 1660, 2060, 20, [(1700, 58, 26), (2020, 70, 28)]))
put("fwd_114", *shaft(500, 150, 1660, 1840, 18, [(1720, 52, 26), (1800, 40, 24)]))
put("fwd_115", *shaft(548, 158, 1960, 2080, 16, [(2020, 50, 28)]))
put("fwd_116", *pack(1440, 1510, 540, 60, 66), *pack(1530, 1596, 540, 60, 66, 5), xd(22, 1390, 1660, STEEL, 540, 60, 16), gear(1624, 540, 60, 62, 24), gear(1420, 540, 60, 50, 20))
put("ptoclutch_80", *pack(1850, 1940, Y1, 0, 72), xd(22, 1800, 1990, STEEL, Y1, 0, 16), spin([(24, 1944), (60, 1944), (60, 1960), (24, 1960)], IRON, (0, Y1, 0), (1, 0, 0), 24))
put("ptoclutch_100", *shaft(Y1, 0, 1996, 2560, 20, [(2530, 44, 40), (2480, 56, 24)]))
put("ptoclutch_m71", *shaft(Y1, 0, 1996, 2570, 21, [(2540, 48, 36), (2470, 60, 24), (2420, 50, 22)]))
put("ptogear_102", *shaft(590, 0, 2430, 2640, 26, [(2460, 104, 22), (2500, 90, 22), (2540, 98, 22), (2590, 82, 22)]))
put("ptogear_107", rod((2420, 700, 110), (2640, 700, 110), 10, STEEL), box(2500, 2526, 684, 716, 92, 128, BRASS, 4), side([(2496, 600), (2530, 600), (2524, 690), (2502, 690)], 60, 74, BRASS), box(2566, 2590, 684, 716, 92, 128, BRASS, 4))
put("ptogear_109", *shaft(700, 60, 2430, 2640, 18, [(2460, 46, 22), (2520, 58, 22), (2590, 50, 22)]))
put("ptogear_104", *shaft(740, -70, 2430, 2640, 18, [(2470, 62, 24), (2560, 48, 24)]))
put("ptogear_106", *shaft(520, -120, 2240, 2620, 16, [(2280, 46, 22), (2560, 56, 22)]))
put("ptoout_103", xd(30, 2640, 2740, STEEL, 590, 0, 20, 3), xd(18, 2740, 2860, SILVER, 590, 0, 16, 4), *[bar((2752, 590 + 18 * cos(t), 18 * sin(t)), (2848, 590 + 18 * cos(t), 18 * sin(t)), 9, 7, SILVER, (0, cos(t), sin(t))) for t in np.arange(6) * pi / 3], skinz([(2720, 700), (2850, 700), (2866, 690)], -120, 120, COAT, 5), *[side([(2720, 700), (2850, 700), (2850, 660), (2720, 580)], s * 116, s * 121, COAT) for s in (-1, 1)], box(2850, 2854, 676, 696, -60, 60, YELLOW, 1))

# ── 뒤차축 (두 바퀴의 축은 RY, 케이스 속 차동은 조금 아래) ──
GY = RY - 60
rh = [spin([(196, 234), (196, 256), (178, 268), (170, 380), (150, 420), (112, 560), (104, 640), (120, 650), (120, 676), (76, 676)], COAT, (RX, 0, 0), (0, 0, 1), 38)]
rh = [Raw(r.p + np.c_[np.zeros(len(r.p)), GY + (RY - GY) * np.clip((r.p[:, 2] - 256) / 140, 0, 1), np.zeros(len(r.p))], r.n, r.c, r.t) for r in rh]
rh += [*bolts(circle((RX, GY, 256), 186, 14), (0, 0, 1), 10, 10), *[bar((RX + 150 * cos(t), GY + 150 * sin(t), 270), (RX + 108 * cos(t), RY + 108 * sin(t), 560), 14, 24, COAT, (cos(t), sin(t), 0)) for t in np.arange(8) * pi / 4 + 0.2], box(RX - 70, RX + 70, RY + 110, RY + 150, 430, 560, COAT, 6), *bolts([(RX + k, RY + 150, 495) for k in (-46, 46)], (0, 1, 0), 13, 10)]
pair("rhousing_127", *rh)
put("rdiff_124", spin([(120, 40), (182, 58), (190, 74), (176, 88), (120, 88)], GEAR, (RX, GY, 0), (0, 0, 1), 44), *[bar((RX + 126 * cos(t), GY + 126 * sin(t), 48), (RX + 182 * cos(t), GY + 182 * sin(t), 64), 10, 10, STEEL, (0, 0, 1)) for t in np.arange(36) * pi / 18])
put("rdiff_125", *[spin([(20, z), (58, z), (44, z + s * 34), (20, z + s * 34)], GEAR, (RX, GY, 0), (0, 0, 1), 20) for z, s in ((-52, 1), (56, -1))], *[g for t in (0, pi / 2) for k in (-1, 1) for g in (drum(36, 30, 62, GEAR, (RX, GY, 2), (k * cos(t), k * sin(t), 0), 16, 5),)], rod((RX, GY - 84, 2), (RX, GY + 84, 2), 11, STEEL), rod((RX - 84, GY, 2), (RX + 84, GY, 2), 11, STEEL))
put("rdiff_126", spin([(84, -100), (112, -86), (118, 30), (150, 36), (150, 46), (84, 46), (84, 36), (104, 30), (100, -80), (74, -90)], IRON, (RX, GY, 0), (0, 0, 1), 34), *[zd(52, a, b, IRON, RX, GY, 24, 4) for a, b in ((-140, -96), (92, 136))], *[spin([(54, z), (84, z), (84, z + 24), (54, z + 24), (54, z)], SILVER, (RX, GY, 0), (0, 0, 1), 26) for z in (-150, 118)])
put("rlock_131", sprocket(62, 26, IRON, (RX, GY, -122), 18, (0, 0, 1), 26), side([(RX - 110, GY + 40), (RX - 60, GY + 50), (RX - 50, GY - 40), (RX - 66, GY - 40), (RX - 80, GY + 20), (RX - 118, GY + 20)], -130, -116, BRASS), zd(12, -208, -110, STEEL, RX - 116, GY + 30, 12))
put("rlock_130", rod((RX - 116, GY + 30, -226), (RX - 116, GY + 110, -226), 8, STEEL), bar((RX - 116, GY + 20, -230), (RX - 116, GY + 120, -230), 26, 8, STEEL), rod((RX - 116, GY + 110, -232), (1980, 1010, -240), 7, STEEL), coil((RX - 100, GY + 60, -238), (RX - 10, GY + 100, -238), 9, 2.4, 9))
put("rlock_132", sweep(bent([(1980, 1010, -240), (1960, 1120, -240), (1930, 1210, -236), (1890, 1226, -236)], 30), 8, STEEL, 8), box(1856, 1910, 1222, 1232, -262, -206, COAT, 4))
pair("final_133", zd(24, 100, 330, STEEL, RX, GY, 18, 3), sprocket(46, 54, GEAR, (RX, GY, 336), 15, (0, 0, 1), 20), bearing(0, 0, 0, 46, 20).turn((0, 1, 0), 90).move(RX, GY, 384))
pair("final_135", sprocket(142, 40, GEAR, (RX, RY + 6, 336), 46, (0, 0, 1), 60), zd(70, 318, 370, GEAR, RX, RY + 6, 28, 4))
pair("final_137", zd(38, 300, 700, STEEL, RX, RY, 22, 4), spin([(0, 696), (166, 696), (166, 716), (0, 716)], IRON, (RX, RY, 0), (0, 0, 1), 36), zd(58, 676, 696, IRON, RX, RY, 24), *[bearing(0, 0, 0, 74, 28).turn((0, 1, 0), 90).move(RX, RY, z) for z in (420, 620)])
pair("brake_164", *[zd(118 - i % 2 * 8, 176 + i * 9, 181 + i * 9, IRON if i % 2 else HOT, RX, GY, 34) for i in range(6)], spin([(60, 232), (124, 232), (124, 244), (60, 244), (60, 232)], IRON, (RX, GY, 0), (0, 0, 1), 34))
put("brake_165", box(2236, 2330, 862, 930, 60, 150, VC, 5), *[xd(15, 2180, 2236, CAP, 896, z, 16, 4) for z in (82, 126)], *bolts([(x, 930, z) for x in (2250, 2316) for z in (74, 136)], (0, 1, 0), 8, 7), oil([(2330, 900, 104), (2380, 930, 160), (2390, 900, 236)], 7, STEEL))
pair("brake_166", bar((RX - 60, GY + 190, 240), (RX - 60, GY + 260, 262), 28, 9, STEEL), rod((RX - 60, GY + 254, 264), (2120, 960, 270), 6, STEEL), zd(11, 214, 270, STEEL, RX - 60, GY + 196, 12), coil((RX - 70, GY + 236, 270), (RX + 20, GY + 200, 270), 8, 2.2, 9))

# ── 유압 ──
hp = [drum(60, 0, 90, CASE, (800, 1000, 56), (0.94, 0.34, 0), 26, 8), drum(46, 90, 176, CASE, (800, 1000, 56), (0.94, 0.34, 0), 24, 6), box(836, 930, 1010, 1090, 100, 150, CASE, 6), drum(72, -14, 0, COAT, (800, 1000, 56), (0.94, 0.34, 0), 28, 3), *[drum(17, 0, 34, STEEL, (870, 1050, 56 + s * 60), (0, 0.2, s), 6, 3) for s in (-1, 1)]]
put("hydpump_173", *hp)
LX, LY = 2515, 1012                                     # 리프트 크랭크축
lc = [loft([sect(x, w, a, b, 0.2) for x, w, a, b in ((2210, 150, 852, 930), (2300, 166, 852, 990), (2430, 172, 852, 1080), (2590, 172, 852, 1080), (2650, 150, 852, 960))], CASE_), box(2196, 2670, 850, 872, -196, 196, CASE_, 5), zd(92, -178, 178, CASE_, LX, LY, 34, 6), *bolts([(x, 872, s * 184) for x in range(2220, 2660, 72) for s in (-1, 1)], (0, 1, 0), 10, 10), box(2360, 2450, 1070, 1110, -60, 60, CASE_, 6)]
put("liftcase_175", *lc)
arm = [side([(LX - 78, LY + 14), (LX - 40, LY + 76), (LX + 60, LY + 92), (2870, 1192), (2902, 1160), (2872, 1126), (LX + 90, LY - 20), (LX + 20, LY - 78), (LX - 60, LY - 50)], 186, 224, COAT), zd(78, 180, 236, COAT, LX, LY, 30, 5), zd(38, 176, 248, COAT, 2868, 1160, 20, 4), zd(17, 170, 262, STEEL, 2868, 1160, 14)]
pair("liftcase_179", *arm)
put("liftcase_179", zd(44, -250, 250, STEEL, LX, LY, 24, 4), side([(LX - 40, LY - 30), (LX + 40, LY - 30), (LX + 26, LY - 130), (LX - 26, LY - 130)], -26, 26, IRON))
put("liftcase_r162", box(2230, 2300, 990, 1050, -60, 60, VC, 5), xd(16, 2176, 2230, CAP, 1020, -20, 16, 4), xd(16, 2176, 2230, CAP, 1020, 26, 16, 4), zd(10, 60, 74, STEEL, 2266, 1020, 6))
put("cvalve_180", box(2060, 2196, 866, 960, -130, 20, VC, 6), *[xd(18, 2000, 2060, CAP, 912, z, 16, 4) for z in (-100, -40)], *[xd(20, 2020, 2044, CASE, 912, z, 16, 2) for z in (-100, -40)], *bolts([(x, 960, z) for x in (2076, 2180) for z in (-114, 4)], (0, 1, 0), 10, 9))
put("cvalve_181", zd(17, 20, 66, STEEL, 2110, 926, 6, 3), zd(13, 66, 110, SILVER, 2110, 926, 14, 3), zd(8, 110, 124, STEEL, 2110, 926, 6))
put("cvalve_182", box(2660, 2720, 880, 960, -40, 40, VC, 5), xd(17, 2720, 2756, STEEL, 930, 0, 14, 3), yd(12, 960, 980, STEEL, 2690, 0, 6))
put("cvalve_183", sweep([(2690, 976, 0), (2690, 1120, 10), (2600, 1330, 30), (2500, 1420, 40)], 6, STEEL, 8), yd(17, 1420, 1450, RED, 2500, 40, 14, 5), bar((2690, 984, -20), (2690, 984, 24), 20, 8, STEEL))
put("cvalve_184", zd(20, 172, 214, STEEL, 2330, 960, 6, 3), zd(14, 214, 262, SILVER, 2330, 960, 14, 3))
put("cvalve_344", box(2130, 2190, 966, 1030, -120, -50, VC, 5), zd(13, -50, -14, SILVER, 2160, 1000, 12, 3), oil([(2160, 1030, -90), (2210, 1080, -90), (2280, 1080, -60)], 8, STEEL))
SV = 2700
sc_ = [g for i in range(4) for g in (box(SV, SV + 130, 1090, 1240, -110 + i * 52, -62 + i * 52, VC, 5), yd(12, 1240, 1262, STEEL, SV + 40, -86 + i * 52, 12, 3), bar((SV + 6, 1262, -86 + i * 52), (SV - 40, 1290, -86 + i * 52), 18, 7, STEEL))]
sc_ += [box(SV + 6, SV + 124, 1100, 1230, -122, -110, VC, 3), box(SV + 6, SV + 124, 1100, 1230, 98, 112, VC, 3), side([(2620, 1080), (2830, 1080), (2830, 1090), (2620, 1090)], -120, 110, COAT), *[bar((2640, 960, z), (SV + 10, 1084, z), 14, 40, COAT) for z in (-100, 96)]]
put("scv_185", *sc_)
put("scv_r161", *[box(SV + 4, SV + 126, 1096, 1234, z, z + 14, STEEL, 2) for z in (112, 128)])
put("scv_r168", box(SV + 6, SV + 124, 1104, 1226, 142, 172, VC, 4), *[xd(16, SV + 124, SV + 150, STEEL, y, 157, 6, 3) for y in (1130, 1200)])
qc = lambda x, y, z: [xd(17, x, x + 34, STEEL, y, z, 14, 3), xd(22, x + 26, x + 70, STEEL, y, z, 18, 4), xd(25, x + 66, x + 84, CAP, y, z, 18, 4)]
put("scv_186", *[g for i in range(4) for y in (1124, 1202) for g in qc(SV + 130, y, -86 + i * 52)])
put("scv_333", *[g for i in range(2) for g in qc(SV + 150, 1130 + i * 70, 157)], *[wire([(SV + 226, 1130 + i * 70, 170), (SV + 226, 1100 + i * 70, 190), (SV + 190, 1080 + i * 70, 180)], 3, CAP) for i in range(2)])
top, bot = np.array((2716.0, 1078, 246)), np.array((2700.0, 480, 246))
pair("liftcyl_177", cylinder(bot, top, 47, COAT, 0.62, 0.70), zd(20, 200, 292, STEEL, *bot[:2], 14), zd(20, 200, 292, STEEL, *top[:2], 14), box(2650, 2740, 440, 520, 200, 226, COAT, 5))
pair("liftcyl_194", oil([(2730, 560, 292), (2640, 640, 320), (2560, 800, 260), (2420, 880, 214), (2260, 930, 160)], 9))
fz = -238
ff = [box(1990, 2180, 620, 700, fz - 60, fz + 14, CASE, 8), *[g for x in (2040, 2130) for g in (zd(46, fz - 250, fz - 86, YELLOW if x < 2100 else SILVER, x, 560, 28, 10), zd(48, fz - 92, fz - 70, CAP, x, 560, 26, 4), zd(38, fz - 70, fz - 30, CASE, x, 560, 24, 3))], box(1990, 2180, 540, 640, fz - 40, fz + 6, CASE, 6)]
put("filter_192", *ff)
put("filter_193", tube([(2085, 700, fz - 24), (2085, 780, fz - 30), (1960, 800, fz - 30), (1700, 780, fz - 26), (1500, 640, fz - 6)], 26, STEEL, 60, 14), ringed(30, 6, STEEL, (2085, 706, fz - 24), (0, 1, 0), 22, 6))
put("filter_190", *[oil(p, 13, CAP, 44) for p in ([(2100, 700, fz - 40), (2040, 860, -290), (1600, 900, -280), (1100, 930, -200), (930, 1040, -30)], [(930, 1080, 110), (1080, 1000, 200), (1500, 910, 250), (1900, 900, 210), (2060, 910, 30)], [(2196, 900, -90), (2420, 960, -240), (2600, 1040, -230), (SV + 60, 1120, -124)])])
put("filter_195", oil([(SV + 60, 1090, 60), (2620, 1000, 200), (2300, 900, 240), (2140, 700, 240), (2100, 640, 232)], 9, CAP, 36), oil([(1420, 900, -60), (1500, 940, -160), (1720, 920, -250), (1960, 700, -262)], 9))
put("ufo_298", box(2560, 2650, 1090, 1170, -190, -130, VC, 5), *[xd(14, 2500, 2560, CAP, 1130, z, 16, 4) for z in (-176, -146)], *bolts([(x, y, -190) for x in (2574, 2636) for y in (1104, 1156)], (0, 0, -1), 8, 7))
put("ufo_299", *[oil([(2650, 1110 + k * 34, -160), (2760, 1100 + k * 30, -230), (2850, 960 + k * 40, -330), (2846, 900 + k * 60, -372)], 8, CAP, 34) for k in (0, 1)])
put("ufo_300", box(2300, 2360, 1120, 1190, 110, 170, CAP, 6), rod((2360, 1150, 140), (2520, 1100, 176), 6, STEEL), bar((2520, 1040, 178), (2520, 1130, 178), 24, 7, STEEL))
put("ufo_301", box(2230, 2290, 1080, 1150, 110, 170, CAP, 6), wire([(2290, 1100, 140), (2400, 1130, 190), (2560, 1090, 200), (2800, 1100, 236)], 5), ringed(12, 4, STEEL, (2806, 1100, 238), (0, 0, 1), 14, 6))

# ── 3점링크 ──
TX = 2760
put("toplink_283", rod((TX, 900, 0), (TX + 190, 930, 0), 17, STEEL, 12), rod((TX + 420, 966, 0), (TX + 600, 992, 0), 17, STEEL, 12), sweep([(TX + 160, 926, 0), (TX + 450, 970, 0)], 27, COAT, 16), *[g for x, y in ((TX - 8, 899), (TX + 616, 994)) for g in (zd(34, -24, 24, STEEL, x, y, 20, 5), zd(13, -44, 44, SILVER, x, y, 12))], sweep(bent([(TX + 230, 960, -20), (TX + 230, 1010, -50), (TX + 370, 1032, -50), (TX + 370, 990, -20)], 18), 6, STEEL, 6))
put("toplink_187", *[side([(2660, 840), (2660, 960), (2790, 960), (2810, 900), (2790, 770), (2700, 770)], s * 44 - 9, s * 44 + 9, COAT) for s in (-1, 1)], box(2660, 2690, 780, 950, -60, 60, COAT, 4), zd(14, -70, 70, STEEL, TX - 4, 899, 12), *[zd(12, -56, 56, STEEL, x, y, 12) for x, y in ((2760, 820), (2720, 940))])
put("toplink_189", box(2700, 2760, 962, 1030, 24, 80, COAT, 4), drum(16, 0, 60, CAP, (2730, 990, 84), (0, 0, 1), 14, 4), bar((2760, 900, 70), (2740, 990, 70), 20, 6, STEEL))
P1, P2 = np.array((2590.0, 420, 200)), np.array((3010.0, 470, 330))
P3 = np.array((3310.0, 500, 400))
pair("lowlink_288", bar(P1, P2, 70, 26, COAT), drum(38, -20, 20, STEEL, P1, (0, 0, 1), 20, 5), drum(16, -60, 40, STEEL, P1, (0, 0, 1), 12), side([(2540, 360), (2540, 480), (2640, 480), (2640, 360)], 146, 170, COAT), *[drum(12, -18, 18, STEEL, P1 + (P2 - P1) * k, (0, 0, 1), 12) for k in (0.62, 0.8)])
pair("lowlink_291", bar(P2 - (P3 - P2) * 0.25, P3, 58, 24, COAT), drum(42, -24, 24, STEEL, P3, (0, 0, 1), 22, 8), drum(24, -30, 30, SILVER, P3, (0, 0, 1), 18, 4), box(P2[0] - 10, P2[0] + 60, P2[1] + 30, P2[1] + 60, P2[2] - 4, P2[2] + 26, RED, 4))
Q1, Q2 = np.array((2868.0, 1156, 284)), P1 + (P2 - P1) * 0.8 + (0, 20, 16)
put("liftlink_284", rod(Q1, Q1 + (Q2 - Q1) * 0.55, 15, STEEL, 12), sweep([Q1 + (Q2 - Q1) * 0.42, Q1 + (Q2 - Q1) * 0.84], 23, COAT, 16), *[bar(Q2 + (0, 0, k), Q1 + (Q2 - Q1) * 0.84 + (0, 0, k), 40, 8, COAT, (1, 0, 0)) for k in (-20, 20)], drum(28, -16, 16, STEEL, Q1, (0, 0, 1), 18, 4), drum(13, -40, 40, STEEL, Q2, (0, 0, 1), 12))
R1, R2 = Q1 * (1, 1, -1), Q2 * (1, 1, -1)
put("liftlink_286", cylinder(R2, R1, 38, COAT, 0.55, 0.56), *[drum(13, -44, 44, STEEL, p, (0, 0, 1), 12) for p in (R1, R2)], *[drum(11, 0, 26, STEEL, R2 + (R1 - R2) * k + (0, 0, -36), (0, 0.2, -1), 6, 2) for k in (0.16, 0.48)])
pair("stabil_290", rod((2620, 330, 150), (2790, 380, 220), 15, STEEL, 12), sweep([(2740, 366, 200), (2930, 420, 280)], 25, COAT, 16), *[drum(24, -16, 16, STEEL, p, (0, 0, 1), 18, 4) for p in ((2616, 328, 148), (2946, 424, 286))])
put("stabil_292", *[side([(2560, 290), (2560, 420), (2660, 420), (2680, 290)], s * 130 - 10, s * 130 + 10, COAT) for s in (-1, 1)], box(2560, 2584, 280, 420, -140, 140, COAT, 4), *[zd(13, s * 112, s * 168, STEEL, 2618, 328, 12) for s in (-1, 1)], coil((3280, 520, -372), (3280, 520, 372), 13, 3, 44))
put("drawbar_295", *[side([(2540, 300), (2540, 440), (2720, 440), (2800, 390), (2800, 300)], s * 86 - 9, s * 86 + 9, COAT) for s in (-1, 1)], box(2540, 2800, 296, 316, -95, 95, COAT, 3), box(2690, 2710, 316, 440, -78, 78, COAT, 3), *bolts([(x, y, s * 95) for s in (-1, 1) for x in (2570, 2640, 2700) for y in (350, 410)], (0, 0, 1), 11, 10))
put("drawbar_297", box(2560, 2980, 330, 362, -38, 38, COAT, 4), *[box(2900, 3000, y, y + 22, -46, 46, COAT, 4) for y in (300, 372)], yd(17, 270, 430, STEEL, 2952, 0, 14, 4), ringed(20, 5, STEEL, (2952, 446, 0), (0, 0, 1), 16, 6))
put("autowire_327", wire([(3180, 1180, -160), (3000, 1240, -170), (2800, 1260, -190), (2560, 1180, -206), (2400, 1130, -170)], 6, CAP), rod((3180, 1180, -160), (3250, 1150, -156), 4, STEEL), ringed(11, 4, STEEL, (3258, 1146, -156), (0, 0, 1), 14, 6), coil((2400, 1130, -170), (2330, 1110, -160), 8, 2, 8))
put("autowire_328", side([(2990, 1210), (3040, 1210), (3040, 1270), (2990, 1270)], -186, -180, COAT), bar((2860, 1240, -190), (3000, 1240, -183), 36, 6, COAT), *bolts([(3014, 1240, -186)], (0, 0, -1), 9, 8))

# ── 캐빈: 배치도의 옆모습에서 읽은 자리 (C는 그 그림의 점 → 모형의 x, y) ──
def C(ix, iy):
    return 2400 + (ix - 832) * 2.18, 2765 - 2.18 * (iy - 65)


def rail(points, z, w, h, color=COAT, zs=None):
    """옆에서 본 점들을 잇는 각진 기둥. zs는 점마다의 z."""
    p = [np.array((*q, z if zs is None else zs[i]), float) for i, q in enumerate(points)]
    return [bar(a - (b - a) / np.linalg.norm(b - a) * 4, b + (b - a) / np.linalg.norm(b - a) * 4, w, h, color, (0, 0, 1)) for a, b in zip(p, p[1:])]


APIL = [C(155, 890), C(150, 690), C(165, 560), C(205, 380), C(262, 220), C(285, 188)]
AZ = [610, 636, 640, 622, 588, 574]
ROOFR = [C(285, 184), C(400, 172), C(560, 163), C(700, 166), C(775, 186), C(815, 214)]
CPIL = [C(808, 210), C(836, 380), C(858, 505)]
ARCH = [C(368, 880), C(430, 735), C(505, 645), C(600, 575), C(700, 535), C(790, 512), C(850, 506)]
cf = [g for s in (-1, 1) for g in (*rail(APIL, 0, 40, 56, COAT, [s * z for z in AZ]), *rail(ROOFR, s * 574, 40, 60), *rail(CPIL, 0, 52, 70, COAT, [s * 574, s * 590, s * 600]), *rail(ARCH, s * 610, 36, 40), *rail([C(155, 890), C(368, 890)], s * 610, 60, 52), *rail([C(368, 890), C(500, 875), C(820, 872)], s * 470, 50, 50))]
cf += [bar((*C(285, 184), -574), (*C(285, 184), 574), 60, 50, COAT), bar((*C(812, 200), -574), (*C(812, 200), 574), 60, 50, COAT), bar((*C(155, 890), -610), (*C(155, 890), 610), 60, 50, COAT), bar((*C(822, 872), -470), (*C(822, 872), 470), 60, 50, COAT), bar((*C(858, 520), -600), (*C(858, 520), 600), 40, 60, COAT)]
cf += [flat([(930, -590), (930, 590), (1400, 590), (1400, 470), (1660, 470), (1660, -470), (1400, -470), (1400, -590)], 930, 946, COAT), side([(1660, 940), (1690, 1228), (2370, 1228), (2370, 1216), (1702, 1216), (1674, 940)], -470, 470, COAT)]
inner = ARCH + [C(822, 860), C(560, 868), C(372, 890)]
cf += [side(inner, s * 462, s * 470, COAT) for s in (-1, 1)]
put("cabframe_302", *cf)
put("cabframe_303", *[g for s in (-1, 1) for g in (sweep(bent([(*C(150, 775), s * 640), (*C(112, 770), s * 720), (*C(108, 600), s * 730), (*C(118, 420), s * 716), (*C(150, 365), s * 690), (*C(205, 368), s * 624)], 60), 16, COAT, 12), tube([(*C(210, 640), s * 604), (*C(232, 600), s * 566), (*C(290, 330), s * 548), (*C(300, 290), s * 566)], 11, CAP, 30, 10))])
put("cabframe_304", *[g for x in (1010, 2300) for z in (-440, 440) for g in (yd(44, 850 if x < 2000 else 1030, 926 if x < 2000 else 1080, RUBBER, x, z, 22, 8), yd(58, 838 if x < 2000 else 1018, 852 if x < 2000 else 1032, COAT, x, z, 22, 2), yd(12, 820 if x < 2000 else 1000, 960 if x < 2000 else 1100, STEEL, x, z, 8))], *[box(x - 50, x + 50, 866, 930, s * 212, s * 480, COAT, 5) for x in (1010,) for s in (-1, 1)])
put("cabframe_305", *[g for s in (-1, 1) for g in (bar((2300, 850, s * 210), (2300, 1020, s * 440), 70, 60, COAT), box(2240, 2360, 840, 862, s * 160, s * 300, COAT, 4), *bolts([(x, 862, s * 236) for x in (2262, 2338)], (0, 1, 0), 12, 10))])

g0 = lambda s: [(*C(222, 860), s * 618), (*C(360, 860), s * 622), (*C(425, 730), s * 628), (*C(502, 636), s * 632), (*C(600, 566), s * 632), (*C(700, 526), s * 628), (*C(836, 498), s * 616), (*C(818, 380), s * 600), (*C(790, 216), s * 586), (*C(700, 186), s * 588), (*C(560, 184), s * 590), (*C(400, 192), s * 592), (*C(304, 210), s * 594), (*C(270, 260), s * 602), (*C(218, 400), s * 630), (*C(186, 560), s * 646), (*C(176, 690), s * 644), (*C(180, 860), s * 624)]
for s in (-1, 1):
    ps = [np.array(p) for p in g0(s)]
    mid = np.mean(ps, axis=0)
    dr = [Raw(np.array([mid + (0, 0, s * k)] + [p + (0, 0, s * k) for p in ps]), np.tile((0, 0, float(q * s)), (len(ps) + 1, 1)), GLASS, [t if (s > 0) == (q < 0) else t[::-1] for t in [(0, 1 + i, 1 + (i + 1) % len(ps)) for i in range(len(ps))]]) for k, q in ((6, 1), (0, -1))]
    dr += [bar(a, b, 26, 14, CAP, (0, 0, 1)) for a, b in zip(ps, ps[1:] + ps[:1])]
    dr += [box(C(196, 0)[0] - 22, C(196, 0)[0] + 26, C(0, 640)[1], C(0, 540)[1], s * 640, s * 668, CAP, 8), *[box(*sorted((C(790 + k, 0)[0], C(870 + k, 0)[0])), y - 24, y + 24, s * 604, s * 640, CAP, 8) for k, y in ((-20, C(0, 230)[1]), (22, C(0, 470)[1]))], sweep([(*C(225, 560), s * 610), (*C(420, 540), s * 604), (*C(690, 500), s * 600)], 10, CAP, 8)]
    put("cabdoor_306", *dr)

fw = [[(*np.add(C(ix, iy), (-14, 0)), z * w) for z in np.linspace(-1, 1, 9)] for ix, iy, w in ((166, 830, 592), (158, 690, 616), (172, 560, 620), (212, 382, 602), (266, 226, 570))]
fw = [[(x - 70 * (1 - (z / 620) ** 2), y, z) for x, y, z in r] for r in fw]
pane = lambda rows: hull(rows, lambda i, j: GLASS)
edge = lambda rows: [bar(a, b, 16, 12, CAP) for r in (rows[0], rows[-1]) for a, b in zip(r, r[1:])] + [bar(a[k], b[k], 16, 12, CAP, (0, 0, 1)) for k in (0, -1) for a, b in zip(rows, rows[1:])]
put("cabglass_307", pane(fw), *edge(fw), sweep([(C(160, 760)[0] - 90, C(0, 760)[1], 0), (C(170, 700)[0] - 96, C(0, 640)[1], 130), (C(196, 450)[0] - 92, C(0, 470)[1], 190)], 7, CAP, 7), bar((C(174, 600)[0] - 94, C(0, 600)[1], 60), (C(230, 350)[0] - 92, C(0, 350)[1], 330), 14, 10, CAP))
rw = [[(x + 26 * (1 - (z / 580) ** 2), y, z) for z in np.linspace(-w, w, 7)] for (x, y), w in ((np.add(C(866, 560), (10, 0)), 440), (np.add(C(862, 500), (10, 0)), 560), (np.add(C(842, 380), (10, 0)), 560), (np.add(C(818, 226), (10, 0)), 540))]
put("cabglass_308", pane(rw), *edge(rw), *[zd(12, s * 480, s * 540, CAP, C(826, 0)[0] + 24, C(0, 236)[1], 12, 3) for s in (-1, 1)], tube([(C(858, 0)[0] + 30, C(0, 500)[1], -110), (C(858, 0)[0] + 62, C(0, 500)[1], -110), (C(858, 0)[0] + 62, C(0, 500)[1], 110), (C(858, 0)[0] + 30, C(0, 500)[1], 110)], 9, CAP, 14, 8), bar((C(822, 0)[0] + 44, C(0, 262)[1], -30), (C(836, 0)[0] + 48, C(0, 300)[1], 330), 12, 10, CAP))


def gum(points, r=9):
    return sweep(points, r, RUBBER, 6)


for name, k, off in (("seal_310", 0.965, 18), ("seal_311", 0.93, 26)):
    for s in (-1, 1):
        ps = [np.array(p) for p in g0(s)]
        mid = np.mean(ps, axis=0)
        qs = [mid + (p - mid) * k - (0, 0, s * off) for p in ps]
        put(name, gum(qs + [qs[0]]))
put("seal_312", gum([np.add(p, (20, 0, 0)) for p in fw[0]] + [np.add(r[-1], (20, 0, 0)) for r in fw[1:]] + [np.add(p, (20, 0, 0)) for p in fw[-1][::-1]] + [np.add(r[0], (20, 0, 0)) for r in fw[::-1][1:]]))
put("seal_314", gum([np.add(p, (-20, 0, 0)) for p in rw[0]] + [np.add(r[-1], (-20, 0, 0)) for r in rw[1:]] + [np.add(p, (-20, 0, 0)) for p in rw[-1][::-1]] + [np.add(r[0], (-20, 0, 0)) for r in rw[::-1][1:]]))
put("seal_313", *[box(1030, 1120, 946, 956, z, z + 90, RUBBER, 3) for z in (-330, -200, 60, 250)], *[spin([(20, 956), (40, 956), (24, 1000), (16, 1000)], RUBBER, (1076, 0, z + 45), (0, 1, 0), 16) for z in (-330, -200, 60, 250)])
put("seal_m237", box(1900, 1990, 1228, 1240, 330, 400, RUBBER, 3), spin([(16, 1240), (36, 1240), (22, 1290), (14, 1290)], RUBBER, (1945, 0, 365), (0, 1, 0), 16))

rf = [((246, 134), (262, 150), 560), ((300, 114), (290, 184), 604), ((400, 98), (400, 176), 616), ((500, 86), (560, 168), 622), ((700, 66), (700, 168), 618), ((830, 64), (800, 186), 610), ((936, 70), (930, 186), 596)]
rr = []
for (a, b), (c0, d0), w in rf:
    (x0, y0), (x1, y1) = C(a, b), C(c0, d0)
    half = [(x1, y1, w * 0.95), (x1 * 0.7 + x0 * 0.3, y1 * 0.55 + y0 * 0.45, w), (x0, y0 - 30, w * 0.94), (x0, y0 - 6, w * 0.70), (x0, y0 + 4, w * 0.35), (x0, y0 + 8, 0)]
    rr.append(half + [(x, y, -z) for x, y, z in half[-2::-1]])
top_ = hull(rr, lambda i, j: MESHB if min(j, 9 - j) == 1 and i in (3, 4) else TRED)
back = []
for (a, b), (c0, d0), w in (((936, 70), (930, 186), 596), ((1000, 72), (950, 190), 590), ((1032, 78), (985, 182), 560), ((1030, 86), (1000, 172), 540)):
    (x0, y0), (x1, y1) = C(a, b), C(c0, d0)
    half = [(x1, y1, w * 0.95), (x1 * 0.6 + x0 * 0.4, y1 * 0.55 + y0 * 0.45, w), (x0, y0 - 24, w * 0.95), (x0, y0 - 2, w * 0.70), (x0, y0 + 6, w * 0.35), (x0, y0 + 10, 0)]
    back.append(half + [(x, y, -z) for x, y, z in half[-2::-1]])
put("roof_315", top_, hull(back, lambda i, j: COAT), loft([back[-1], [tuple(np.array(p) + (-12, 0, 0)) for p in back[-1]]], COAT), loft([rr[0], [tuple(np.array(p) + (14, 0, 0)) for p in rr[0]]], CAP), flat([(1190, -560), (1190, 560), (2600, 540), (2600, -540)], C(0, 178)[1], C(0, 172)[1], CLOTH), *[skinz([C(268, 152), C(300, 186), C(560, 172), C(780, 188), C(930, 190)], s * 560, s * 600, CAP, 8) for s in (-1, 1)])

mi = [sweep(bent([(1150, 2440, 600), (1080, 2470, 690), (1040, 2470, 860), (1040, 2330, 868)], 50), 12, CAP, 10), block(1016, 1056, 2010, 2350, 800, 990, CAP, 22), box(1056, 1062, 2030, 2330, 818, 972, LAMP, 2), box(1130, 1180, 2380, 2480, 590, 640, CAP, 6)]
pair("mirror_316", *mi)
put("mirror_317", box(1240, 1262, 2380, 2450, -130, 130, CAP, 8), box(1262, 1266, 2388, 2442, -120, 120, LAMP, 1), rod((1240, 2440, 0), (1210, 2510, 0), 7, CAP))
pair("mirror_r359", box(1018, 1054, 1860, 1990, 812, 978, CAP, 18), box(1054, 1060, 1876, 1976, 826, 964, LAMP, 2), bar((1036, 1984, 890), (1036, 2020, 890), 30, 12, CAP))

fe = [C(338, 905), C(372, 835), C(432, 716), C(512, 618), C(610, 546), C(720, 506), C(850, 490), C(930, 512), C(1010, 580), C(1118, 690)]
fr_ = []
for i, (x, y) in enumerate(fe):
    k = i / (len(fe) - 1)
    d = np.array((x - RX, y - RY)); d /= np.linalg.norm(d)
    z0, z1 = 616 - 40 * k, 800 + 60 * min(1, k * 2)
    fr_.append([(x - d[0] * 40, y - d[1] * 40, z0), (x, y, z0 + 4), (x + d[0] * 10, y + d[1] * 10, (z0 + z1) / 2), (x, y, z1 - 30), (x - d[0] * 26, y - d[1] * 26, z1), (x - d[0] * 70, y - d[1] * 70, z1 + 2)])
pair("rfender_242", hull(fr_, lambda i, j: TRED), side([C(850, 500), C(930, 520), C(1010, 588), C(1112, 694), C(1000, 700), C(880, 640)], 572, 580, TRED), box(*sorted((C(1050, 0)[0], C(1080, 0)[0])), C(0, 668)[1], C(0, 640)[1], 700, 760, RED, 5))
ex = []
for i, (x, y) in enumerate(fe):
    k = i / (len(fe) - 1)
    d = np.array((x - RX, y - RY)); d /= np.linalg.norm(d)
    z1 = 800 + 60 * min(1, k * 2)
    ex.append([(x - d[0] * 22, y - d[1] * 22, z1 - 4), (x - d[0] * 26, y - d[1] * 26, z1 + 50), (x - d[0] * 44, y - d[1] * 44, z1 + 92), (x - d[0] * 84, y - d[1] * 84, z1 + 98)])
pair("rfender_243", hull(ex, lambda i, j: COAT), *[g for i in (2, 4, 6) for g in bolts([(ex[i][1][0], ex[i][1][1] + 2, ex[i][1][2])], (fe[i][0] - RX, fe[i][1] - RY, 0), 11, 6, SILVER)])
put("washer_319", box(2480, 2560, 1560, 1740, 150, 250, LAMP, 14), yd(22, 1740, 1764, BLUE, 2520, 200, 16, 4), wire([(2500, 1570, 160), (2470, 1700, 120), (2440, 2300, 60)], 4), zd(24, -60, -20, CAP, C(836, 0)[0] - 30, C(0, 262)[1], 16, 4))
put("washer_245", box(1300, 1330, 1640, 1700, -470, -440, CAP, 5), yd(34, 1700, 1780, CAP, 1300, -455, 18, 4), box(2280, 2300, 2050, 2110, 380, 440, CAP, 4), zd(12, 440, 470, STEEL, 2290, 2080, 10), box(1700, 1800, 1236, 1246, -180, 180, CAP, 3))

# ── 운전석 ──
WX, WY = C(395, 455)
wd = np.array((0.50, 0.866, 0))                          # 핸들 축이 선 방향 (뒤로 누운 기둥)
base = np.array((1130.0, 1290, 0))
hub = np.array((WX, WY, 0.0))
wd = (hub - base) / np.linalg.norm(hub - base)
pw = np.cross(wd, (0, 0, 1))
put("steer_64", ringed(192, 15, CAP, hub, wd, 48, 10), drum(44, -30, 14, CAP, hub, wd, 26, 6), *[bar(hub + pw * 40 * cos(t) + np.array((0, 0, 40 * sin(t))), hub + pw * 186 * cos(t) + np.array((0, 0, 186 * sin(t))), 32, 10, CAP, wd) for t in (0.0, 2.2, 4.08)], drum(16, 0, 34, CAP, hub + pw * -170 * cos(0.6) + np.array((0, 0, 170 * sin(0.6))) , wd, 16, 5))
put("steer_62", sweep([base + wd * 150, hub - wd * 40], 34, COAT, 16), bar(base + wd * 120, base + wd * 300, 110, 90, COAT, (1, 0, 0)), *[bar(base + wd * 200 + (0, 0, s * 60), np.array((1040, 1240, s * 90)), 40, 10, COAT, (0, 0, 1)) for s in (-1, 1)], rod(base + wd * 260 + (0, 0, 60), base + wd * 260 + (0, 0, 110), 7, STEEL), yd(14, *sorted((base[1] + wd[1] * 250, base[1] + wd[1] * 250 + 30)), CAP, base[0] + wd[0] * 260, 118, 12, 3))
put("steer_63", sweep([base + wd * -60, base + wd * 170], 13, STEEL, 12), *[g for k in (-60, 90) for g in (drum(22, -22, 22, IRON, base + wd * k, wd, 14, 4), drum(9, -26, 26, STEEL, base + wd * k, (0, 0, 1), 10))], sweep([base + wd * -60, np.array((1086, 1180, 0))], 13, STEEL, 12))
put("steer_r54", drum(66, -20, 30, CAP, base + wd * 350, wd, 32, 8), bar(base + wd * 350 + (0, 0, 60), base + wd * 350 + (0, 0, 150), 60, 56, CAP, wd), plug(base + wd * 350 + (0, 0, 150), (0, 0, 1), 18))
put("pstvalve_67", box(1040, 1130, 1080, 1170, -50, 50, IRON, 8), yd(34, 1170, 1200, IRON, 1086, 0, 22, 4), xd(38, 1000, 1040, IRON, 1120, 0, 22, 5), *[zd(14, s * 50, s * 80, STEEL, x, 1120, 6, 3) for s in (-1, 1) for x in (1064, 1108)])
put("pstvalve_68", box(1020, 1150, 1200, 1212, -90, 90, COAT, 3), *[side([(1020, 1040), (1020, 1206), (1150, 1206), (1150, 1100)], s * 84 - 4, s * 84 + 4, COAT) for s in (-1, 1)], *bolts([(x, 1212, z) for x in (1036, 1134) for z in (-70, 70)], (0, 1, 0), 9, 8))

ACC = [(1100, 960, -220), (1080, 1060, -220), (1040, 1130, -220)]
put("accel_6", planar([(-34, 0), (34, 0), (30, 170), (-30, 170)], (1130, 965, -230), (0, 0, 1), (-0.62, 0.78, 0), 8, CAP), sweep(bent([(1090, 1040, -230), (1050, 1130, -230), (1040, 1220, -210)], 40), 8, STEEL, 8), zd(12, -250, -190, STEEL, 1040, 1222, 10), coil((1040, 1200, -196), (1000, 1140, -196), 9, 2.2, 8))
put("accel_4", side(pill((1840, 1500), (1850, 1580), 12, 9), -506, -494, STEEL), bar((1850, 1580, -500), (1862, 1660, -500), 12, 10, STEEL), drum(17, -14, 26, AMBER, (1864, 1668, -500), (0.15, 1, 0), 16, 6), box(1800, 1880, 1470, 1500, -530, -470, CAP, 4))
put("accel_5", wire([(1840, 1480, -500), (1700, 1300, -480), (1400, 1100, -440), (1100, 1160, -300), (1040, 1220, -220)], 5, CAP, 34), *[drum(8, -16, 16, STEEL, p, (1, 0.3, 0), 6) for p in ((1100, 1160, -300), (1820, 1450, -498))])
pd = lambda z, w: [planar([(-w, 0), (w, 0), (w, 78), (-w, 78)], (1200, 1080, z), (0, 0, 1), (-0.5, 0.86, 0), 10, CAP), sweep(bent([(1180, 1116, z), (1120, 1180, z), (1090, 1330, z)], 60), 11, COAT, 10), zd(20, z - 22, z + 22, STEEL, 1090, 1336, 14, 3)]
put("pedal_167", *pd(-140, 40), *pd(-60, 36), *pd(180, 44), zd(12, -190, 240, STEEL, 1090, 1336, 12))
put("pedal_168", rod((1090, 1300, 210), (1010, 1190, 230), 7, STEEL), box(980, 1030, 1150, 1200, 210, 250, CAP, 5), bar((1080, 1336, 210), (1096, 1270, 210), 24, 7, STEEL), coil((1090, 1290, 222), (1020, 1260, 222), 8, 2.2, 8))
put("pedal_169", *[g for z in (-160, -80) for g in (rod((1080, 1290, z), (990, 1210, z), 7, STEEL), rod((990, 1210, z), (980, 960, z - 60), 7, STEEL), zd(18, z - 8, z + 8, STEEL, 990, 1210, 12))], rod((980, 960, -140), (1600, 900, -250), 6, STEEL), rod((980, 960, -220), (1600, 910, -262), 6, STEEL))
put("parking_171", side([(1900, 1240), (1960, 1240), (1960, 1290), (1920, 1300)], 355, 375, STEEL), bar((1930, 1280, 365), (1800, 1440, 365), 24, 12, COAT), drum(17, 0, 110, CAP, (1810, 1430, 365), (-0.63, 0.77, 0), 14, 6), drum(8, 108, 126, RED, (1810, 1430, 365), (-0.63, 0.77, 0), 10))
put("parking_170", side([(1870, 1230), (2010, 1230), (1990, 1330), (1900, 1330)], 340, 348, COAT), *bolts([(x, 1244, 348) for x in (1890, 1990)], (0, 0, 1), 9, 8))
put("parking_172", *[wire([(1960, 1260, 365), (2060, 1200, 330), (2160, 960, s * 236), (2260, 800, s * 246), (2330, 850, s * 250)], 6, CAP, 30) for s in (-1, 1)])
put("shift_271", sweep([base + wd * 420 + (0, 0, 40), base + wd * 440 + (30, 10, 200)], 7, CAP, 8), drum(16, 0, 54, CAP, base + wd * 440 + (28, 10, 192), (0.2, 0.05, 1), 14, 6), box(1290, 1340, 1640, 1690, 20, 70, CAP, 6))
put("shift_272", bar((1880, 1330, 400), (1900, 1530, 400), 16, 10, STEEL), drum(24, -10, 34, CAP, (1902, 1540, 400), (0.1, 1, 0), 18, 8), box(1840, 1950, 1330, 1342, 370, 440, CAP, 3))
put("shift_274", rod((1880, 1330, 392), (1940, 1000, 250), 7, STEEL), rod((1940, 1000, 250), (2000, 860, 216), 7, STEEL), bar((1990, 850, 214), (2010, 780, 214), 24, 9, STEEL), *[ringed(11, 4, STEEL, p, (0, 0, 1), 14, 6) for p in ((1880, 1330, 392), (1940, 1000, 250), (2000, 860, 216))])
put("shift_m199", *[g for k in (0, 1) for g in (sweep([(1960 + k * 60, 1470, -470), (1940 + k * 60, 1610, -462)], 8, STEEL, 8), drum(23, -8, 40, CAP, (1939 + k * 60, 1616, -462), (-0.12, 1, 0), 18, 9))])
put("shift_m200", rod((1960, 1470, -470), (1900, 1000, -260), 7, STEEL), rod((1900, 1000, -260), (1900, 830, -220), 7, STEEL), bar((1890, 820, -214), (1920, 760, -214), 24, 9, STEEL))
put("shift_m204", rod((1300, 1650, 40), (1240, 1240, 120), 7, STEEL), rod((1240, 1240, 120), (1500, 900, 280), 7, STEEL), bar((1500, 910, 284), (1500, 830, 300), 24, 8, STEEL))
put("ptolever_275", bar((2040, 1330, 400), (2050, 1500, 400), 14, 9, STEEL), drum(20, -8, 40, YELLOW, (2051, 1506, 400), (0.05, 1, 0), 18, 7), box(2000, 2080, 1328, 1340, 370, 440, CAP, 3))
put("ptolever_276", bar((2130, 1330, 400), (2140, 1470, 400), 14, 9, STEEL), drum(18, -8, 34, CAP, (2141, 1476, 400), (0.05, 1, 0), 18, 7), box(2096, 2170, 1328, 1340, 370, 440, CAP, 3))
put("ptolever_277", rod((2040, 1330, 392), (2200, 1000, 250), 6, STEEL), rod((2130, 1330, 392), (2440, 930, 230), 6, STEEL), *[bar((x, y, z), (x + 14, y - 80, z - 6), 22, 8, STEEL) for x, y, z in ((2200, 1000, 248), (2440, 930, 228))])
lv = [(C(640 + i * 24, 498)[0], C(0, 498)[1], -520 + i * 34) for i in range(4)]
put("scvlever_280", *[g for x, y, z in lv for g in (sweep([(x + 6, y - 110, z), (x, y, z)], 7, STEEL, 8), drum(16, -14, 34, CAP, (x, y + 4, z), (-0.08, 1, 0), 14, 7))])
put("scvlever_281", *[wire([(x + 6, y - 120, z), (2200, 1420 - i * 12, z), (2430, 1330, -300 + i * 30), (2600, 1300, -120 + i * 40), (SV - 36, 1286, -86 + i * 52)], 5, CAP, 34) for i, (x, y, z) in enumerate(lv)])
put("scvlever_282", *[bar((x + 6, y - 60, z), (x + 24, y - 130, z), 20, 6, STEEL) for x, y, z in lv], zd(8, -550, -400, STEEL, lv[1][0] + 16, lv[1][1] - 66, 10))

put("dash_238", loft([[(x, y, z) for x, z in ((1010, -250), (1180, -170), (1180, 170), (1010, 250), (980, 0))] for y in (946, 1420)], CAP), loft([[(x, y, z) for x, z in ((1010, -240), (1200, -200), (1200, 200), (1010, 240), (980, 0))] for y in (1420, 1500)], CLOTH))
put("dash_239", loft([[(1150 + dx - w * 0.3, y, -w), (1300 + dx, y + 20, -w * 0.8), (1300 + dx, y + 20, w * 0.8), (1150 + dx - w * 0.3, y, w)] for dx, y, w in ((40, 1500, 150), (70, 1640, 130), (90, 1740, 110))], CAP))
put("dash_r236", loft([[(1100 + dx, y, -w), (1160 + dx, y, -w), (1160 + dx, y, w), (1100 + dx, y, w)] for dx, y, w in ((0, 1180, 120), (30, 1500, 150))], CAP))
con = [C(500, 650), C(496, 560), C(560, 545), C(700, 520), C(820, 520), C(820, 640), C(620, 650)]
put("trim_240", side(con, -600, -400, CLOTH), side([(x, y - 130 if y > 1600 else y) for x, y in con], 400, 600, CLOTH), *[yd(38, C(0, 566)[1], C(0, 560)[1], CAP, x, 500, 20, 2) for x in (1900, 2010)])
put("trim_241", flat([(960, -560), (960, 560), (1400, 560), (1400, 450), (1650, 450), (1650, -450), (1400, -450), (1400, -560)], 946, 954, CAP), box(1656, 1664, 950, 1220, -440, 440, CLOTH, 2), box(2376, 2388, 1230, 1780, -480, 480, CLOTH, 3))
sx, sy = 1950, 1420
seat = [box(sx - 240, sx + 200, sy, sy + 110, -238, 238, CLOTH, 34), loft([[(sx + 170 + (y - sy) * 0.18 + dx, y, z * w) for dx, z in ((0, -1), (-40, -0.8), (-40, 0.8), (0, 1), (90, 0.8), (90, -0.8))] for y, w in ((sy + 70, 210), (sy + 180, 236), (sy + 420, 220), (sy + 520, 180))], CLOTH), box(sx + 260, sx + 330, sy + 540, sy + 660, -110, 110, CLOTH, 24), *[rod((sx + 290, sy + 480, z), (sx + 296, sy + 560, z), 8, STEEL) for z in (-60, 60)], box(sx - 200, sx + 160, 1330, sy + 4, -190, 190, CAP, 10), *[bar((sx - 230, 1322, s * 170), (sx + 200, 1322, s * 170), 30, 20, IRON) for s in (-1, 1)], bar((sx - 240, 1350, -150), (sx - 290, 1350, 60), 16, 10, STEEL)]
put("seat_248", *seat)
put("seat_251", *[loft([[(sx + a * w, y, b * w * 0.92) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for y, w in ((y0, 200 if k % 2 else 184), (y0 + 14, 184 if k % 2 else 200))], CAP) for k, y0 in enumerate(range(1236, 1320, 14))])
put("armrest_250", box(1700, 2060, 1640, 1690, -404, -300, CLOTH, 18), box(1660, 1760, 1690, 1716, -396, -308, CAP, 8), drum(19, 0, 60, CAP, (1690, 1700, -350), (-0.1, 1, 0), 16, 8), *[yd(7, 1716, 1722, c_, 1730, z, 10, 2) for z, c_ in ((-380, AMBER), (-352, RED), (-324, GREY))])
put("armrest_253", bar((2040, 1650, -350), (2110, 1420, -300), 40, 24, COAT), bar((2110, 1430, -300), (2110, 1430, -180), 40, 30, COAT), zd(20, -330, -280, STEEL, 2106, 1430, 14, 3))
put("audio_318", box(1500, 1640, C(0, 186)[1] - 60, C(0, 186)[1], -470, -290, CAP, 6), box(1492, 1500, C(0, 186)[1] - 50, C(0, 186)[1] - 10, -456, -304, GREY, 2), *[yd(52, C(0, 186)[1] - 14, C(0, 186)[1] + 2, CAP, x, z, 22, 4) for x in (1420, 2160) for z in (-420, 420)])
put("audio_255", box(2180, 2360, 1236, 1330, 250, 450, CAP, 8), box(2180, 2360, 1330, 1346, 246, 454, COAT, 4), bar((2240, 1352, 350), (2300, 1352, 350), 14, 8, STEEL))
put("audio_326", bar((2190, 1356, 270), (2350, 1356, 270), 24, 9, STEEL), ringed(16, 5, STEEL, (2360, 1356, 270), (0, 1, 0), 14, 6), rod((2200, 1356, 420), (2350, 1356, 420), 8, RED))

# ── 에어컨 ──
put("condenser_325", xd(62, 60, 200, CASE, CY + 214, 236, 28, 8), xd(60, 14, 48, COAT, CY + 214, 236, 28, 4), xd(30, 4, 16, STEEL, CY + 214, 236, 20, 2), *[xd(16, 200, 226, STEEL, CY + 240, z, 6, 3) for z in (216, 256)], bar((100, CY + 150, 236), (100, CY + 60, 160), 90, 16, COAT))
put("condenser_320", *[box(-334, -318, 884 + k * 30, 898 + k * 30, -260, 260, SILVER, 3) for k in range(8)], *[box(-336, -316, 876, 1116, s * 254, s * 276, SILVER, 3) for s in (-1, 1)], yd(30, 880, 1100, CAP, -330, -306, 20, 8), oil([(-326, 890, -280), (-200, 850, -322), (0, 830, -320), (60, 1000, -320), (100, CY + 190, 300)], 9, CAP, 36))
ay = C(0, 150)[1]
put("aircon_321", loft([[(x, y, z) for x, y in ((2130, ay - 60), (2560, ay - 60), (2560, ay + 70), (2300, ay + 110), (2130, ay + 90))] for z in (-330, 330)], CAP), box(2170, 2300, ay - 90, ay - 58, -300, 300, SILVER, 4), *[zd(52, s * 330, s * 344, COAT, 2440, ay + 16, 26, 3) for s in (-1, 1)])
put("aircon_322", *[oil([(200, CY + 240, 216 + k * 40), (420, 1260, 326), (780, 1180, 330), (900, 1090, 440), (950, 1120, 590), (960, 1700, 604), (1130, 2300, 574 - k * 20), (1500, 2520, 520 - k * 20), (2130, ay, 300 - k * 40)], 9 + k * 3, CAP, 60) for k in (0, 1)])
put("aircon_323", *[oil([(40, 1230, -60 - k * 40), (400, 1290, -322), (780, 1190, -330), (900, 1090, -430), (950, 1120, -590), (960, 1700, -604), (1130, 2300, -574 + k * 20), (1500, 2520, -520 + k * 20), (2130, ay - 20, -300 + k * 40)], 11, CAP, 60) for k in (0, 1)], box(2380, 2520, ay - 60, ay - 20, -120, 120, CASE, 4))
put("duct_324", *[box(1260, 2140, ay - 46, ay - 4, s * 300, s * 420, CAP, 14) for s in (-1, 1)], box(1240, 1330, ay - 60, ay - 14, -420, 420, CAP, 12), *[yd(44, ay - 74, ay - 46, COAT, x, s * 360, 22, 6) for x in (1380, 1700, 2020) for s in (-1, 1)])

# ── 전장 ──
ba = [box(620, 890, 680, 900, -860, -560, CAP, 14), box(612, 898, 896, 916, -868, -552, COAT, 6), box(620, 900, 660, 680, -880, -540, COAT, 3), *[bar((x, 690, -226), (x, 668, -560), 24, 30, COAT) for x in (670, 850)], *[yd(12, 916, 930, STEEL, x, -700, 8) for x in (640, 870)], oil([(680, 890, -600), (640, 940, -420), (560, 900, -300), (430, 820, -220)], 9, RED)]
put("battery_211", *ba)
put("battery_r203", box(900, 950, 700, 780, -720, -660, RED, 6), xd(18, 950, 974, RED, 740, -690, 16, 4), wire([(900, 740, -700), (880, 800, -640), (800, 860, -560)], 7))
loom = lambda pts, r=12, n=44: sweep(curve(pts, n), r, WIRE, 8)
put("harness_205", loom([(860, 1200, -300), (700, 1200, -290), (500, 1150, -280), (300, 1180, -300), (60, 1160, -300), (-160, 980, -326), (-400, 900, -200)], 13), loom([(700, 1200, -290), (680, 1060, -260), (640, 900, -240), (640, 880, -500)], 9), loom([(-400, 900, -200), (-400, 880, 0), (-400, 900, 200)], 10), *[plug(p, (0, -1, 0), 14) for p in ((500, 1140, -280), (300, 1170, -300), (60, 1150, -300))], *[plug(p, (-1, 0, 0), 16) for p in ((-400, 950, -150), (-400, 950, 150))])
put("harness_207", loom([(1100, 960, 230), (1300, 910, 240), (1600, 860, 236), (1900, 870, 226), (2200, 860, 230)], 12), *[plug(p, (0, -1, 0), 14) for p in ((1450, 870, 250), (1750, 846, 240), (2100, 846, 232))], *[loom([(x, 860, 238), (x + 20, 800, 260), (x + 10, 760, 270)], 6, 16) for x in (1450, 2120)])
put("harness_208", loom([(2200, 860, -230), (2360, 900, -210), (2500, 900, -214), (2660, 960, -180), (2700, 1060, -160)], 11), *[loom([(x, 890, -214), (x + 30, 1000, -200)], 6, 12) for x in (2380, 2520)], *[plug(p, (0, 1, 0), 14) for p in ((2410, 1000, -200), (2550, 1000, -200))])
put("harness_209", loom([(1010, 1100, -420), (1100, 970, -430), (1400, 966, -430), (1660, 1000, -430), (1720, 1240, -440), (2000, 1250, -440), (2340, 1260, -430)], 12, 56), loom([(1010, 1100, -420), (1000, 1300, -300), (1030, 1400, 0), (1000, 1300, 300)], 10), *[plug(p, (1, 0, 0), 16) for p in ((1010, 1300, -260), (1010, 1340, -160), (1010, 1300, 240))])
put("harness_210", *[g for p in ((900, 1200, -302), (300, 1186, -312), (1300, 916, 252), (1900, 876, 238), (1400, 972, -440), (2000, 1256, -450)) for g in (ringed(17, 4, CASE, p, (1, 0, 0), 16, 5), bar(np.add(p, (0, 16, 0)), np.add(p, (0, 40, 0)), 16, 4, CASE))])
put("harness_212", loom([(990, 1100, 540), (930, 1400, 606), (960, 1690, 610), (1050, 2080, 596), (1180, 2430, 560), (1300, 2490, 520), (1700, 2524, 500), (2300, 2500, 500)], 10, 60), loom([(1240, 2480, 520), (1220, 2490, 0), (1240, 2480, -520)], 8), *[plug(p, (0, -1, 0), 13) for p in ((1220, 2480, -300), (1220, 2480, 300), (2300, 2490, 500))])
put("harness_r193", loom([(SV + 60, 1270, -90), (SV - 40, 1330, -160), (2500, 1330, -240), (2380, 1290, -420)], 8), *[plug((SV + 40 + i * 4, 1268, -86 + i * 52), (0, 1, 0), 12) for i in range(4)])
put("harness_r200", loom([(1010, 1180, -440), (1200, 1000, -470), (1500, 990, -460), (1800, 1290, -470), (2200, 1300, -470)], 8), box(2200, 2250, 1286, 1326, -486, -450, CAP, 4))
put("harness_r201", *[g for x in (1010, 1030, 1050) for g in (xd(12, x, x + 14, CAP, 1220 + (x - 1010) * 2.4, -330, 12, 3),)])
cbox = lambda x0, x1, y0, y1, z0, z1, col=CASE: [box(x0, x1, y0, y1, z0, z1, col, 5), *[box(x0 + (x1 - x0) * k, x0 + (x1 - x0) * (k + 0.34), y1, y1 + 22, (z0 + z1) / 2 - 18, (z0 + z1) / 2 + 18, CAP, 3) for k in (0.1, 0.56)], *[yd(5, y0 - 3, y0 + 8, STEEL, x, z, 6) for x in (x0 - 8, x1 + 8) for z in (z0 + 10, z1 - 10)]]
put("control_201", *cbox(1760, 1920, 1250, 1300, -390, -270))
put("control_202", *cbox(2120, 2240, 1250, 1294, -390, -270, CAP))
put("control_203", *cbox(2280, 2360, 1250, 1290, -390, -290, CAP))
put("control_204", *cbox(2200, 2330, 2350, 2390, 300, 420, CAP), yd(20, 2412, 2424, CAP, 2300, 360, 18, 3))
put("switch_214", *[g for i in range(4) for g in (box(1930 + i * 44, 1964 + i * 44, 1690, 1708, -566, -520, CAP, 3), box(1936 + i * 44, 1958 + i * 44, 1708, 1716, -560, -526, (AMBER, GREY, GREY, RED)[i], 2))])
put("switch_215", box(1180, 1210, 1230, 1262, 190, 220, CAP, 3), box(1090, 1120, 1240, 1270, -100, -70, CAP, 3), box(1930, 1960, 1400, 1430, 300, 330, CAP, 3), *[xd(5, 1210, 1226, STEEL, 1246, 205, 8)])
put("switch_216", drum(19, 0, 30, CAP, (1290, 1610, -120), (0.8, 0.6, 0), 18, 4), drum(6, 30, 56, STEEL, (1290, 1610, -120), (0.8, 0.6, 0), 10), drum(16, 54, 74, CAP, (1290, 1610, -120), (0.8, 0.6, 0), 4))
put("switch_217", *[box(1340 + i * 46, 1376 + i * 46, 2440, 2456, -200, -160, CAP, 3) for i in range(5)], box(1330, 1580, 2456, 2470, -210, -150, CLOTH, 4))
put("switch_218", box(1930, 1964, 1660, 1684, -470, -440, CAP, 3), yd(9, 1684, 1698, GREY, 1947, -455, 12, 2))
put("switch_219", *[g for x in (2000, 2060) for g in (box(x, x + 44, 1660, 1680, -476, -426, CAP, 3), yd(14, 1680, 1704, CAP, x + 22, -450, 16, 4))])
put("switch_r206", *[box(2130 + i * 30, 2154 + i * 30, 1690, 1712, -560, -528, (GREY, AMBER, GREY, BLUE)[i], 2) for i in range(4)])
put("switch_r212", box(2130, 2164, 1650, 1676, -480, -446, CAP, 3), yd(9, 1676, 1692, YELLOW, 2147, -463, 12, 2))
put("switch_m157", xd(13, 1800, 1840, CASE, 840, -150, 6, 3), xd(9, 1772, 1800, CAP, 840, -150, 10, 2), wire([(1772, 840, -150), (1720, 900, -200), (1600, 940, -240)], 4))
sn = lambda p, d, r=11: [drum(r, 0, 26, CASE, p, d, 6, 2), drum(r * 0.9, 26, 60, CAP, p, d, 14, 3), wire([np.add(p, np.multiply(d, 58)), np.add(p, np.multiply(d, 90)) + (30, 20, 0), np.add(p, np.multiply(d, 96)) + (90, 30, 10)], 4)]
put("sensor_225", *sn((2700, 1000, 60), (0, 0.6, 0.8)))
put("sensor_226", *[g for s in (-1, 1) for g in sn((2560, 400, s * 176), (-0.6, 0.6, s * 0.5))])
put("sensor_227", *sn((1500, 896, 60), (0, 1, 0)), *sn((1900, 700, -206), (0, 0.2, -1)), *sn((2180, 600, -206), (0, 0.2, -1)), *sn((1700, 640, -222), (0, 0.2, -1)))
put("sensor_228", *sn((1110, 1300, 230), (0.4, 0.9, 0)), *sn((1040, 1230, -180), (-0.3, 0.9, 0.2)))
put("sensor_229", box(2380, 2450, 1112, 1160, -40, 30, CAP, 6), *sn((2850, 700, -330), (0, 0.7, -0.7)))
tl = [box(1010, 1050, 1530, 1700, 770, 846, AMBER, 14), box(1010, 1052, 1400, 1530, 770, 846, LAMP, 12), box(1050, 1090, 1390, 1710, 764, 852, CAP, 12), bar((1070, 1560, 770), (1060, 1560, 700), 46, 14, CAP)]
pair("lamp_221", *tl, box(2990, 3010, 1440, 1500, 700, 830, RED, 5))
put("lamp_222", box(1700, 1800, C(0, 186)[1] - 22, C(0, 186)[1], -60, 60, CAP, 6), box(1712, 1788, C(0, 186)[1] - 28, C(0, 186)[1] - 20, -48, 48, LAMP, 3))
wl = lambda x, y, z, s: [drum(48, 0, 34, CAP, (x, y, z), (s, 0, 0), 24, 8), drum(41, 32, 40, LAMP, (x, y, z), (s, 0, 0), 24, 3), bar((x + s * 6, y - 46, z), (x - s * 6, y - 84, z), 24, 8, CAP)]
pair("lamp_223", *wl(1080, 1800, 800, -1))
put("lamp_224", yd(42, 2560, 2660, AMBER, 2800, -640, 24, 14), yd(46, 2536, 2560, CAP, 2800, -640, 24, 4), tube([(2780, 2380, -560), (2800, 2400, -640), (2800, 2540, -640)], 10, CAP, 40, 8))
pair("lamp_336", *wl(1180, 2560, 470, -1), *wl(1176, 2560, 340, -1))
pair("lamp_337", *wl(2700, 2560, 560, 1))
pair("lamp_338", *wl(3040, 1540, 640, 1), bar((2990, 1470, 620), (3040, 1470, 640), 30, 8, CAP))
put("meter_230", planar([(-160, -70), (160, -70), (150, 80), (-150, 80)], (1232, 1690, 0), (0, 0, 1), (-0.45, 0.89, 0), 60, CAP), planar([(-140, -54), (140, -54), (134, 62), (-134, 62)], (1262, 1704, 0), (0, 0, 1), (-0.45, 0.89, 0), 4, GREY), *[planar([(46 * cos(t), 46 * sin(t)) for t in np.arange(20) * pi / 10], (1266, 1706, z), (0, 0, 1), (-0.45, 0.89, 0), 4, LAMP) for z in (-80, 80)])
scr = lambda p, w, h: [planar([(-w, -h), (w, -h), (w, h), (-w, h)], p, (0.25, 0, 0.97), (-0.35, 0.93, 0.1), 26, CAP), planar([(-w * 0.9, -h * 0.86), (w * 0.9, -h * 0.86), (w * 0.9, h * 0.86), (-w * 0.9, h * 0.86)], np.add(p, (14, 5, -3)), (0.25, 0, 0.97), (-0.35, 0.93, 0.1), 5, GLASS)]
put("meter_231", *scr((1640, 1880, -500), 105, 72))
put("meter_332", *scr((1480, 1900, -540), 90, 62), rod((1480, 1840, -540), (1420, 1640, -560), 9, CAP), box(1390, 1450, 1620, 1644, -590, -530, CAP, 5))
put("meter_339", bar((1000, 2380, 574), (1000, 2480, 574), 40, 10, COAT), bar((1000, 2480, 540), (1000, 2480, 660), 60, 8, COAT))
put("meter_340", rod((1720, 1640, -430), (1700, 1840, -470), 11, CAP), drum(24, -14, 14, CAP, (1700, 1846, -470), (0, 0, 1), 16, 5), box(1700, 1760, 1620, 1640, -460, -400, CAP, 4))
put("meter_r276", bar((1680, 1700, -500), (1654, 1830, -500), 44, 10, COAT), box(1660, 1720, 1690, 1702, -540, -460, COAT, 3))
put("horn_232", drum(46, 0, 30, CAP, (-440, 1180, 250), (-1, 0, 0), 24, 8), drum(24, 30, 40, STEEL, (-440, 1180, 250), (-1, 0, 0), 16, 3), bar((-430, 1220, 250), (-430, 1270, 250), 20, 6, STEEL))
put("horn_233", xd(30, 2620, 2660, CAP, 1300, 300, 20, 5), box(2600, 2622, 1270, 1340, 280, 320, COAT, 3))
put("horn_335", box(2830, 2880, 2430, 2476, -24, 24, CAP, 8), xd(14, 2880, 2890, GLASS, 2452, 0, 16, 2), bar((2850, 2476, 0), (2840, 2520, 0), 24, 8, CAP))
put("outlet_213", xd(36, 2660, 2716, CAP, 1040, -210, 22, 5), box(2716, 2726, 1010, 1080, -246, -176, CAP, 4), bar((2660, 1040, -210), (2620, 960, -200), 40, 8, COAT))
put("outlet_342", xd(40, 2700, 2740, CAP, 1010, 236, 24, 5), xd(32, 2740, 2752, (0.13, 0.42, 0.24), 1010, 236, 24, 3), xd(26, 1960, 1980, CAP, 1560, 560, 20, 4))
put("outlet_343", box(2240, 2290, 1420, 1470, 540, 590, CAP, 5), *[xd(12, 2222, 2240, CAP, 1445, z, 12, 3) for z in (552, 578)])
put("outlet_r355", wire([(2100, 1660, -540), (2060, 1560, -500), (2000, 1480, -470)], 6), plug((2000, 1480, -470), (-1, -0.4, 0.2)))
put("outlet_r356", box(1840, 1890, 1600, 1650, -596, -570, CAP, 4), *[zd(10, -604, -594, GREY, 1852 + k * 26, 1625, 12, 2) for k in (0, 1)], wire([(1860, 1600, -580), (1880, 1480, -520), (1960, 1420, -470)], 5))
put("outlet_r357", box(1400, 1460, 2440, 2476, -500, -440, CAP, 5), wire([(1430, 2440, -470), (1500, 2470, -500), (1700, 2500, -520)], 5))
put("outlet_r360", box(1780, 1850, 1250, 1290, 300, 380, CASE, 5), wire([(1850, 1270, 340), (1950, 1260, 390), (2100, 1260, 440)], 5))
put("outlet_r361", box(1680, 1740, 1250, 1284, 300, 370, CAP, 5), wire([(1740, 1266, 336), (1760, 1300, 400), (1700, 1420, 440)], 5))
put("assist_r189", loft([[(1100 + 100 * a * k, y, 150 * b * k) for a, b in ((-1, -0.6), (-0.6, -1), (0.6, -1), (1, -0.6), (1, 0.6), (0.6, 1), (-0.6, 1), (-1, 0.6))] for y, k in ((2716, 0.9), (2730, 1), (2762, 0.95), (2776, 0.7))], WHITE), yd(18, 2560, 2716, CAP, 1100, 0, 14, 3), bar((1100, 2566, -120), (1100, 2566, 120), 90, 10, COAT))
put("assist_r187", *cbox(1960, 2080, 1250, 1296, -200, -60, SILVER))
put("assist_r226", *[g for z in (-60, 60) for g in (yd(9, 1716, 1730, BLUE, 1700, -350 + z * 0.4, 12, 2),)], box(1840, 1890, 1716, 1730, -380, -330, CAP, 3), yd(14, 1730, 1742, BLUE, 1865, -355, 16, 3))
put("assist_r230", *cbox(2120, 2190, 1250, 1286, -200, -110, CASE))
put("assist_r209", box(1930, 1960, 1716, 1730, -400, -370, CAP, 3), yd(8, 1730, 1738, RED, 1945, -385, 12, 2))
put("assist_r210", box(1980, 2010, 1716, 1730, -400, -370, CAP, 3), yd(8, 1730, 1738, GREY, 1995, -385, 12, 2))
put("assist_r228", yd(20, 1236, 1262, CAP, 2240, -150, 18, 5), wire([(2240, 1240, -150), (2160, 1244, -240), (2080, 1250, -220)], 4))
put("assist_r197", wire([(1100, 2600, 20), (1180, 2520, 200), (1180, 2430, 560), (1050, 2080, 600), (950, 1690, 606), (960, 1200, 560), (1400, 980, 400), (1900, 1250, 100), (2000, 1260, -60)], 6, WIRE, 60))

# ── 델타: 뒷바퀴 대신 다는 세모꼴 크롤러 (선택 장치) ──
DZ = 720
S0, I1, I2 = (RX, 790, 300), (1790, 300, 236), (3000, 300, 236)
ringp = lambda x, y, r: [(x + r * cos(a), y + r * sin(a)) for a in np.arange(48) * pi / 24]
cc = np.asarray(convex(ringp(*S0) + ringp(*I1) + ringp(*I2)), float)
PP = smooth(cc, 76)
mc_, bl = PP.mean(0), []
for i, a in enumerate(PP):
    b = PP[(i + 1) % len(PP)]
    d = (b - a) / np.linalg.norm(b - a)
    n = np.array((-d[1], d[0])); n = n if n @ (a - mc_) > 0 else -n
    at = lambda q, k, s, dz: np.array((*(q + n * k + d * s), DZ + dz))
    bl.append(bar(at(a, 14, 0, 0), at(b, 14, 0, 0), 450, 26, RUBBER, (*n, 0)))
    if i % 2 == 0:
        m, s = (a + b) / 2, 1 if i % 4 else -1
        bl += [bar(at(m, 46, -22, s * 116), at(m, 46, 22, s * 116), 218, 40, RUBBER, (*n, 0)), *[bar(at(m, -14, -18, k * 44), at(m, -14, 18, k * 44), 26, 34, RUBBER, (*n, 0)) for k in (-1, 1)]]
pair("crawler_162", *bl)
tt = [(S0[0] + 296 * q * cos(a), S0[1] + 296 * q * sin(a)) for i in range(16) for a, q in ((2 * pi * (i + k) / 16, f) for k, f in ((-0.34, 0.86), (-0.15, 1.0), (0.15, 1.0), (0.34, 0.86)))]
pair("crawler_146", side(tt, DZ - 18, DZ + 18, IRON), zd(190, DZ - 30, DZ + 30, COAT, *S0[:2], 36, 6), zd(80, DZ + 30, DZ + 70, COAT, *S0[:2], 24, 6), *bolts(circle((*S0[:2], DZ + 30), 140, 8), (0, 0, 1), 13, 12))
wh_ = lambda x, y, r: [spin([(r * 0.3, DZ - 90), (r, DZ - 90), (r, DZ - 34), (r * 0.5, DZ - 24), (r * 0.5, DZ + 24), (r, DZ + 34), (r, DZ + 90), (r * 0.3, DZ + 90)], IRON, (x, y, 0), n=32), zd(r * 0.3, DZ - 110, DZ + 116, COAT, x, y, 20, 5)]
pair("crawler_148", *wh_(I1[0], I1[1], 226))
pair("crawler_149", *wh_(I2[0], I2[1], 226))
pair("crawler_150", *[roller(x, 158, 88, DZ - 92, DZ + 92, IRON, 22) for x in (2080, 2240, 2400, 2560, 2720)])
pair("dframe_152", side([(1980, 260), (1980, 380), (2140, 440), (2660, 440), (2820, 380), (2820, 260), (2700, 200), (2100, 200)], DZ - 160, DZ - 110, COAT), side([(2240, 430), (2320, 620), (2480, 620), (2560, 430)], DZ - 160, DZ - 110, COAT), bar((1980, 300, DZ - 135), (1840, 300, DZ - 135), 80, 90, COAT), bar((2820, 300, DZ - 135), (2990, 300, DZ - 135), 80, 60, COAT))
pair("dframe_139", bar((2400, 600, DZ - 150), (2400, 600, 300), 110, 70, COAT), box(2330, 2470, 540, 700, 280, 310, COAT, 6))
pair("dframe_157", cylinder((2140, 320, DZ - 100), (1860, 302, DZ - 100), 34, COAT, 0.6, 0.5))
pair("dframe_158", side([(1980, 150), (2030, 150), (2050, 230), (2000, 240)], DZ - 100, DZ + 100, COAT), side([(2770, 150), (2820, 150), (2800, 240), (2750, 230)], DZ - 100, DZ + 100, COAT))
pair("dframe_163", box(2560, 2680, 470, 560, 180, 470, COAT, 6), *bolts([(2590, 560, z) for z in (220, 300)], (0, 1, 0), 12, 10))
pair("dframe_129", zd(72, 300, DZ - 112, COAT, 2400, 520, 28, 6), zd(50, 280, 300, IRON, 2400, 520, 22, 3))
pair("dframe_140", yd(9, 590, 630, STEEL, 2400, 430, 8), yd(14, 630, 660, CAP, 2400, 430, 12, 4))
pair("daxle_128", spin([(0, 234), (196, 234), (196, 256), (170, 272), (150, 400), (110, 560), (110, 620), (0, 620)], COAT, (RX, S0[1] - 50, 0), (0, 0, 1), 36))
pair("daxle_134", sprocket(44, 56, GEAR, (RX - 110, S0[1] - 60, 340), 14, (0, 0, 1), 18), zd(22, 250, 420, STEEL, RX - 110, S0[1] - 60, 14))
pair("daxle_136", sprocket(120, 40, GEAR, (RX, S0[1], 340), 40, (0, 0, 1), 50))
pair("daxle_138", zd(40, 300, 690, STEEL, *S0[:2], 20, 4), zd(130, 680, 700, IRON, *S0[:2], 32, 4))
pair("daxle_159", zd(28, 420, 660, STEEL, RX - 180, S0[1] - 150, 16, 3))
pair("daxle_160", side([(RX - 260, S0[1] - 220), (RX - 80, S0[1] - 220), (RX + 60, S0[1] - 40), (RX - 40, S0[1] + 80), (RX - 220, S0[1] - 60)], 420, 470, COAT), *bolts([(RX - 220, S0[1] - 190, 470), (RX - 100, S0[1] - 190, 470), (RX - 180, S0[1] - 70, 470)], (0, 0, 1), 11, 10))
put("dstep_247", *tread(1000, 1330, 560, 700, 900), *[bar((x, 900, 690), (x, 540, 710), 30, 10, COAT) for x in (1030, 1300)])
pair("dstep_244", hull([[(x, y, 860), (x, y - 6, 960), (x, y - 40, 990)] for x, y in ((1560, 1240), (1760, 1440), (2050, 1580), (2400, 1620), (2750, 1560), (3000, 1400))], lambda i, j: COAT))
pair("dstep_294", box(2620, 2740, 300, 420, 150, 176, COAT, 5), zd(14, 176, 230, STEEL, 2690, 350, 12))
pair("dstep_334", zd(110, 560, 600, COAT, RX, S0[1], 30, 6), *bolts(circle((RX, S0[1], 600), 80, 8), (0, 0, 1), 11, 10))

# ── 한일 로더 (사진대로 모양만) ──
LZ = 560
PV = np.array((660.0, 1640))                             # 팔이 도는 축
arm_ = [(700, 1700), (560, 1760), (-420, 1830), (-620, 1800), (-760, 1640), (-1560, 420), (-1600, 330), (-1500, 300), (-1420, 340), (-620, 1500), (-480, 1610), (560, 1560), (690, 1580)]
pair("loaderarm", side(arm_, LZ - 46, LZ + 46, LOAD), side([(-430, 1846), (-640, 1816), (-790, 1640), (-740, 1620), (-600, 1780), (-430, 1806)], LZ - 60, LZ + 60, LOAD), zd(52, LZ - 80, LZ + 80, COAT, *PV, 26, 5), zd(66, LZ - 60, LZ + 60, LOAD, *PV, 28, 5), side([(-470, 1850), (-600, 1980), (-660, 1960), (-560, 1800)], LZ - 30, LZ + 30, COAT))
put("loaderarm", sweep([(-1060, 1020, -LZ), (-1060, 1020, LZ)], 74, LOAD, 24))
pair("loadercyl", cylinder((480, 1010, LZ), (-330, 1560, LZ), 44, COAT, 0.55, 0.56), cylinder((-600, 1940, LZ), (-1420, 820, LZ), 40, COAT, 0.55, 0.62), side([(-1380, 860), (-1440, 880), (-1640, 700), (-1660, 560), (-1600, 540), (-1540, 660)], LZ - 40, LZ - 16, COAT), side([(-1380, 860), (-1440, 880), (-1560, 620), (-1500, 420), (-1440, 440), (-1480, 620)], LZ + 16, LZ + 40, COAT))
pair("loaderbracket", side([(330, 640), (330, 860), (440, 980), (520, 1180), (580, 1700), (740, 1700), (760, 1500), (700, 1100), (860, 900), (860, 640)], 470, 496, COAT), side([(420, 940), (420, 1080), (560, 1080), (580, 940)], 496, 620, COAT), *[side([(560, 1480), (590, 1710), (740, 1710), (750, 1480)], z - 9, z + 9, COAT) for z in (LZ - 74, LZ + 74)], box(330, 860, 640, 840, 208, 236, COAT, 5), *[box(x, x + 60, 660, 820, 236, 470, COAT, 6) for x in (360, 760)], *bolts([(x, y, 236) for x in (400, 520, 660, 800) for y in (690, 790)], (0, 0, 1), 14, 12), zd(20, 400, 660, STEEL, 480, 1010, 14, 3))
bu = [skinz([(-1700, 760), (-1650, 640), (-1650, 330), (-1720, 120), (-1900, 40), (-2320, 30)], -960, 960, COAT, 12), *[side([(-1700, 760), (-1650, 640), (-1650, 330), (-1720, 120), (-1900, 40), (-2320, 30), (-2300, 110), (-1860, 700)], s * 960 - 7, s * 960 + 7, COAT) for s in (-1, 1)], bar((-2300, 40, -960), (-2300, 40, 960), 60, 22, STEEL), bar((-1702, 760, -960), (-1702, 760, 960), 50, 30, COAT), *[bar((-2010, 38, z), (-1660, 250, z), 12, 60, COAT) for z in (-560, 0, 560)]]
put("loaderbucket", *bu)
put("loaderbucket", *[g for s in (-1, 1) for g in (side([(-1540, 280), (-1640, 260), (-1650, 700), (-1560, 730), (-1500, 620), (-1480, 400)], s * LZ - 70, s * LZ - 52, ORANGE), side([(-1540, 280), (-1640, 260), (-1650, 700), (-1560, 730), (-1500, 620), (-1480, 400)], s * LZ + 52, s * LZ + 70, ORANGE), *[zd(18, s * LZ - 84, s * LZ + 84, STEEL, x, y, 14, 3) for x, y in ((-1540, 380), (-1560, 640))])], bar((-1600, 640, -LZ), (-1600, 640, LZ), 70, 60, ORANGE), rod((-1530, 700, -420), (-1530, 700, 420), 12, STEEL))
put("loadervalve", box(560, 720, 1180, 1290, -660, -560, IRON, 8), *[yd(12, 1290, 1330, STEEL, 590 + i * 44, -610, 10, 3) for i in range(3)], *[oil([(570 + k * 36, 1180, -600), (540 + k * 40, 1050, -500), (300, 960 + k * 20, -510), (-100, 1440 + k * 16, -520), (-420, 1620 + k * 14, -500 + k * 10)], 9, CAP, 40) for k in range(4)], *[oil([(-420, 1626 + k * 26, -LZ + 30), (-440, 1640 + k * 26, 0), (-420, 1626 + k * 26, LZ - 30)], 9, STEEL, 30) for k in range(2)], sweep(bent([(1700, 1600, -430), (1690, 1760, -430), (1660, 1800, -430)], 24), 9, STEEL, 8), drum(20, 0, 70, CAP, (1662, 1796, -430), (-0.3, 1, 0), 16, 8), box(1670, 1740, 1560, 1602, -460, -400, CAP, 5))

if __name__ == "__main__":
    export(sys.argv[1], mesh, nodes)
