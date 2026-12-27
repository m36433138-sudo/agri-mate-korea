"""반전집초기 SRF6000 (삼원) 3D 모형을 만든다 (src/assets/models/srf6000.glb.gz).

실행:  v/bin/python scripts/models/srf6000.py <나올 파일.glb>   (v는 front_axle.py 머리말의 가상환경)
줄이기: yr8d.py 머리말과 같다.

근거
- 부품책(SRF5000 · 6000 · 7000, 도면 7장)의 부품 이름과 수량. 책 한 장에 여러 부위가 있어서 묶음을 부품번호로 나눴다 (src/lib/srf6000.ts).
- 모양과 자리는 접어서 세워 둔 실물 사진 28장, 전체 크기(폭 570cm, 회전 반지름 130cm, 바퀴 15×6.00-6)는 규격서. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 바퀴는 사진대로 로터마다 네 개다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 트랙터 쪽 끝. 일할 때처럼 양쪽 팔을 펼친 모습.
이름: 묶음_그림 번호 (왼쪽 로터 4, 오른쪽 로터 5). 같은 모양은 한 번만 담고 자리만 여러 번 적는다.
"""
import math
import sys

import numpy as np

from kit import *  # noqa: F403

SRED, CAST, ZINC, CLIP = (0.66, 0.075, 0.115), (0.50, 0.49, 0.47), (0.68, 0.64, 0.52), (0.72, 0.71, 0.66)
GUARD, COVER, COIL, HOLE = (0.68, 0.57, 0.22), (0.92, 0.68, 0.08), (0.13, 0.135, 0.15), (0.055, 0.06, 0.07)
RX, RZ = 1670, 1550                                     # 로터 가운데
PZ, PY = 430, 930                                       # 팔이 접히는 핀
ARM = 620                                               # 갈퀴 봉이 도는 높이
mesh, nodes, made = {}, [], {}


def place(name, shape, m=None):
    made[name] = made.get(name, 0) + 1
    nodes.append((name if made[name] == 1 else f"{name}-{made[name]}", shape, m))


def put(name, *raws):
    """한 자리에만 있는 것."""
    shape = f"{name}~{made.get(name, 0) + 1}"
    mesh[shape] = join(*raws)
    place(name, shape)


def pair(name, *raws):
    """왼쪽 팔에 그린 것을 오른쪽에도."""
    shape = f"{name}~{made.get(name, 0) + 1}"
    mesh[shape] = join(*raws)
    place(name, shape)
    place(name, shape, put_at(mirror=True))


def yd(r, a, b, color, x, z, n=22, c=0.0):
    return drum(r, a, b, color, (x, 0, z), (0, 1, 0), n, c)


def xd(r, a, b, color, y, z, n=18, c=0.0):
    return drum(r, a, b, color, (0, y, z), (1, 0, 0), n, c)


def zd(r, a, b, color, x, y, n=18, c=0.0):
    return drum(r, a, b, color, (x, y, 0), (0, 0, 1), n, c)


def plate(points, x0, x1, color=SRED):
    """앞뒤를 보는 판: (z, y) 윤곽."""
    return front(points, x0, x1, color)


def spring(a, b, r, w, turns, color=COIL, m=9, k=6):
    """스프링: a에서 b까지 감는다."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    u = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0)); u /= np.linalg.norm(u)
    v = np.cross(d, u)
    t = np.linspace(0, turns * 2 * math.pi, int(turns * m) + 1)
    return sweep(a + (b - a) * (t / t[-1])[:, None] + r * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * v), w, color, k)


# ── 3점히치 (트랙터에 거는 쪽) ──
leg = lambda s: [(150, 560, s * 412), (178, 860, s * 412), (212, 1050, s * 372), (226, 1112, s * 240), (228, 1122, 0)]
hitch = [sweep(bent(leg(1), 120)[:-1].tolist() + [[228, 1122, 0]] + bent(leg(-1), 120)[::-1].tolist()[1:], 37, SRED, 16), bar((168, 616, -380), (168, 616, 380), 60, 60, SRED)]
for s in (-1, 1):
    hitch += [zd(24, *sorted((s * 380, s * 520)), STEEL, 150, 566, 16, 3), zd(52, *sorted((s * 402, s * 424)), SRED, 150, 566, 20, 3), ringed(20, 3, STEEL, (150, 566, s * 505), (1, 0, 0), 16, 6)]
    hitch += [side([(62, 1220), (96, 1300), (190, 1296), (360, 1190), (380, 1112), (200, 1086), (150, 1150)], s * 56 - 7, s * 56 + 7, SRED)]
    hitch += [spring((214, 1070, s * 300), (560, 1066, s * 92), 15, 3.4, 16, STEEL, 8, 5), yd(20, 1060, 1118, STEEL, 372, s * 118, 14, 2), hexbolt((372, 1118, s * 118), (0, 1, 0), 13, 10)]
hitch += [zd(14, -78, 78, STEEL, 102, 1258, 14), ringed(17, 3, STEEL, (102, 1258, 74), (1, 0, 0), 14, 6)]
hitch += [flat([(330, -150), (560, -150), (668, -84), (668, 84), (560, 150), (330, 150)], 1120, 1134, SRED), flat([(350, -132), (560, -132), (650, -74), (650, 74), (560, 132), (350, 132)], 1142, 1154, SRED)]
hitch += [loft([[(356, 1154, -112), (560, 1154, -112), (632, 1154, -58), (632, 1154, 58), (560, 1154, 112), (356, 1154, 112)], [(364, 1226, -90), (520, 1226, -90), (560, 1202, -44), (560, 1202, 44), (520, 1226, 90), (364, 1226, 90)]], SRED), block(424, 476, 1226, 1238, -20, 20, CLIP, 3)]
hitch += [yd(34, 960, 1120, IRON, 430, 0, 20, 3)]
put("hitch_1", *hitch)

# ── 메인프레임: 가운데 보, 앞 상자, 뒤 가로보, 구멍 뚫린 보강판 ──
f = [bar((330, 1052, 0), (1950, 1052, 0), 118, 126, SRED), block(1840, 1950, 990, 1116, -372, 372, SRED, 4)]
f += [side([(330, 990), (330, 800), (372, 756), (560, 756), (640, 860), (640, 990)], s * 70 - 5, s * 70 + 5, SRED) for s in (-1, 1)] + [block(330, 340, 770, 990, -66, 66, SRED), *[hexbolt((604, 890, s * 76), (0, 0, s), 11, 9) for s in (-1, 1)]]
f += [side([(396, 860), (396, 950), (520, 950), (520, 860)], 75, 77, SILVER), side([(536, 880), (536, 950), (600, 950), (600, 880)], 75, 77, YELLOW)]
for s in (-1, 1):
    a, b = np.array((1270, 1090, s * 74)), np.array((1860, 1090, s * 306))
    d = b - a
    f += [bar(a, b, 118, 52, SRED)] + [yd(17, 1115, 1117.5, HOLE, *(a + d * k)[[0, 2]], 18) for k in (0.18, 0.4, 0.62, 0.84)]
    f += [g for k in (0.3, 0.7) for p in [a + d * k] for g in (block(p[0] - 22, p[0] + 22, 1116, 1152, p[2] + s * 30 - 5, p[2] + s * 30 + 5, SRED, 3), zd(9, p[2] + s * 30 - 6, p[2] + s * 30 + 6, HOLE, p[0], 1136, 10))]
    f += [bar((1230, 1046, s * 40), (1230, 1018, s * 330), 92, 84, SRED), bar((1230, 1022, s * 318), (1230, PY, s * PZ), 92, 74, SRED), xd(40, 1172, 1288, SRED, PY, s * PZ, 20, 3)]
    f += [xd(17, 1150, 1310, STEEL, PY, s * PZ, 14), hexbolt((1150, PY, s * PZ), (-1, 0, 0), 20, 13, STEEL)]
    horn = [(s * z, y) for z, y in ((300, 990), (306, 1130), (340, 1166), (396, 1166), (430, 1120), (486, 956), (478, 900), (440, 878), (392, 900))]
    f += [plate(horn, x, x + 10) for x in (1742, 1828, 1944)] + [plate([(s * 300, 996), (s * 300, 1100), (s * 372, 1100), (s * 372, 996)], 1742, 1838)]
    f += [xd(20, 1730, 1972, STEEL, PY, s * PZ, 16), hexbolt((1972, PY, s * PZ), (1, 0, 0), 24, 14, GOLD), disc(34, 1954, 1960, GREY, (0, PY, s * PZ), (1, 0, 0), 20)]
    f += [plate([(s * 330, 1010), (s * 330, 1098), (s * 366, 1098), (s * 366, 1010)], 1954, 1956, WHITE)]
put("mainframe_1", *f)

put("stand_1", bar((780, 706, 74), (780, 1500, 74), 62, 40, SRED), *[zd(9, 94, 95.5, HOLE, 780, y, 12) for y in (780, 860, 940, 1200, 1280, 1360, 1440)], block(712, 848, 694, 708, 20, 128, SRED, 3), block(740, 820, 1000, 1104, 50, 100, SRED, 3), zd(11, 40, 118, STEEL, 780, 1052, 12), ringed(15, 3, STEEL, (780, 1052, 110), (1, 0, 0), 14, 6))

# 칸막이: 가운데로 모은 풀이 줄을 짓게 하는 고무막
wave = lambda x, y: 5 * math.sin(x / 90) * (740 - y) / 300
rows = [[(x, y, wave(x, y) + k * 2.5) for x in np.linspace(880, 2060, 28)] for y in np.linspace(330, 712, 6) for k in (1,)]
back = [[(x, y, z - 5) for x, y, z in r] for r in rows]
put("curtain_1", surf(rows, lambda i, j: RUBBER), Raw(*(lambda r: (r.p, -r.n, r.c, r.t[:, ::-1]))(surf(back, lambda i, j: RUBBER))), *[bar((874, 716, s * 7), (2066, 716, s * 7), 6, 44, BLACK) for s in (-1, 1)],
    *[nut(x, 716, s * 10, s, 7) for x in np.linspace(930, 2010, 8) for s in (-1, 1)], bar((960, 700, 18), (960, 1000, 60), 46, 8, SRED, (0, 0, 1)), bar((1990, 700, 16), (1990, 1010, 16), 46, 8, SRED, (0, 0, 1)), bar((1948, 1010, 16), (2012, 1010, 16), 40, 10, SRED),
    *[sheet([(x - 16, 760, 14), (x + 16, 760, 14), (x + 16, 700, 26), (x - 16, 700, 26)], STEEL, 3) for x in (1180, 1420, 1840)])

# ── 구동축: 트랙터 PTO에서 가운데 기어박스까지 ──
put("driveshaft_1", xd(17, 262, 420, STEEL, 840, 0, 16), *[xd(3, 266, 340, IRON, 840 + 17 * math.cos(t), 17 * math.sin(t), 6) for t in np.arange(6) * math.pi / 3], flange((348, 840, 0), (1, 0, 0), 116, 16, IRON), xd(40, 356, 384, IRON, 840, 0, 20, 4), xd(36, 420, 1470, BLACK, 840, 0, 22, 3),
    xd(44, 1440, 1540, IRON, 840, 0, 20, 4), *[hexbolt((1490, 840 + 44 * math.cos(t), 44 * math.sin(t)), (0, math.cos(t), math.sin(t)), 8, 7) for t in (0.5, 2.6)], xd(18, 1530, 1580, STEEL, 840, 0, 14),
    *[bar((x, 876, 0), (x, 1000, 0), 40, 8, SRED, (1, 0, 0)) for x in (820, 1300)], *[xd(42, x - 14, x + 14, SRED, 840, 0, 22) for x in (820, 1300)])

# ── 가운데 기어박스 (Fig.2) ──
g = [loft([[(1572, y, z) for y, z in ((772, -96), (908, -96), (928, -76), (928, 76), (908, 96), (772, 96), (752, 76), (752, -76))], [(1766, y, z) for y, z in ((772, -96), (908, -96), (928, -76), (928, 76), (908, 96), (772, 96), (752, 76), (752, -76))]], CAST)]
g += [xd(58, 1552, 1574, CAST, 840, 0, 24, 4), block(1766, 1778, 762, 918, -88, 88, CAST, 6), *[hexbolt((1778, y, z), (1, 0, 0), 8, 7) for y in (780, 840, 900) for z in (-72, 72)], *[hexbolt((1778, y, 0), (1, 0, 0), 8, 7) for y in (776, 904)]]
g += [g2 for s in (-1, 1) for g2 in (zd(56, *sorted((s * 94, s * 128)), CAST, 1670, 840, 24, 4), zd(17, *sorted((s * 126, s * 176)), STEEL, 1670, 840, 14))]
g += [block(1600, 1740, 926, 940, -110, 110, SRED), *[bar((x, 940, z), (x, 1000, z), 40, 12, SRED, (1, 0, 0)) for x in (1616, 1724) for z in (-70, 70)], *[hexbolt((x, 940, z), (0, 1, 0), 10, 9) for x in (1640, 1700) for z in (-92, 92)], yd(15, 928, 958, GOLD, 1590, 30, 6), xd(12, 1778, 1790, GOLD, 800, 30, 6)]
put("gearbox_2", *g)

# ── 유니버셜죠인트: 기어박스에서 로터까지 (Fig.2) ──
A, B = np.array((1670, 840, 178.0)), np.array((1670, 800, 1322.0))
ln = np.linalg.norm(B - A)
u = (B - A) / ln
cone = lambda at, d: [spin([(30, 0), (74, 0), (78, 12), (74, 66), (50, 118), (40, 150)], GUARD, at, d, 26), *[bar(np.asarray(at) + np.asarray(d) * 70 + q * 66, np.asarray(at) + np.asarray(d) * 142 + q * 42, 5, 6, GUARD, q) for t in np.arange(12) * math.pi / 6 for q in [np.array((math.cos(t), math.sin(t), 0))]]]
pair("joint_2", *cone(A + u * 6, u), *cone(B - u * 6, -u), sweep([A + u * 120, A + u * 700], 37, GUARD, 20), sweep([A + u * 640, B - u * 120], 32, GUARD, 20), ringed(38, 4, GUARD, A + u * 698, u, 22, 6), drum(24, 0, 40, IRON, A, u, 14), drum(24, 0, 40, IRON, B, -u, 14))

# ── 노란 카바 ──
c = [(-70, -58), (70, -58), (88, -30), (88, 52), (70, 70), (-70, 70), (-88, 52), (-88, -30)]
tubec = lambda z0, z1: [bar((RX + a[0], 800 + a[1], (z0 + z1) / 2), (RX + b[0], 800 + b[1], (z0 + z1) / 2), abs(z1 - z0), 5, COVER, np.cross((0, 0, 1), (b[0] - a[0], b[1] - a[1], 0))) for a, b in zip(c, c[1:] + c[:1])]
pair("cover_1", *tubec(1238, 1352), *[hexbolt((RX + s * 60, 872, 1300), (0, 1, 0), 8, 7) for s in (-1, 1)])
pair("cover_2", *[Raw(r.p + (0, 40, 0), r.n, r.c, r.t) for r in tubec(118, 226)], *[hexbolt((RX + s * 60, 912, 172), (0, 1, 0), 8, 7) for s in (-1, 1)])

# ── 접는 팔: 뒤 각관, 비스듬한 앞 각관, 가로 각관 ──
R0, R1, F0, F1 = 1890, RZ + 262, 1230, 1478
a = [bar((R0, PY, 140), (R0, PY, R1), 100, 100, SRED), bar((F0, PY, PZ - 60), (F0, PY, PZ + 220), 88, 88, SRED), bar((F0, PY, PZ + 212), (F1, PY, R1 - 40), 88, 88, SRED), bar((F1 - 44, PY, R1 - 42), (R0 + 50, PY, R1 - 42), 84, 90, SRED)]
a += [bar((F0 + 90, PY - 6, 905), (R0 - 46, PY - 6, 905), 76, 70, SRED), bar((F1 + 34, PY - 10, 930), (F1 + 34, PY - 10, R1 - 80), 60, 74, SRED)]
a += [flat([(F0 - 44, PZ - 56), (F0 - 44, PZ - 190), (F0 + 44, PZ - 190), (F0 + 44, PZ - 146), (F0 + 2, PZ - 146), (F0 + 2, PZ - 56)], PY - 40, PY + 40, SRED)]      # 접었을 때 걸리는 앞 갈고리
a += [xd(44, R0 - 52, R0 + 52, SRED, PY, PZ, 20, 2), xd(42, F0 - 48, F0 + 48, SRED, PY, PZ, 20, 2)]
for x in (1752, 1816):                                  # 실린더 봉 끝을 잡는 귀
    a += [plate([(1130, PY + 46), (1196, PY + 166), (1262, PY + 166), (1306, PY + 46)], x, x + 10)]
a += [block(1752, R0 - 46, PY + 20, PY + 52, 1130, 1306, SRED, 3), xd(15, 1738, 1842, STEEL, PY + 128, 1230, 14), hexbolt((1842, PY + 128, 1230), (1, 0, 0), 19, 12)]
a += [plate([(1660, PY - 38), (1660, PY + 38), (1700, PY + 38), (1700, PY - 38)], R0 + 50, R0 + 52, WHITE), *[xd(10, R0 + 49, R0 + 51.5, HOLE, PY, z, 12) for z in (1000, 1360)]]
pair("arms_1", *a)

# ── 로터박스 브라켓: 팔에 볼트로 물리고, 구멍을 옮겨 일하는 폭을 두 단으로 바꾼다 ──
b = [block(R0 - 50, R0 + 34, PY - 118, PY - 52, RZ - 200, RZ + 200, SRED, 3), block(F1 - 6, F1 + 66, PY - 118, PY - 50, RZ - 170, RZ + 170, SRED, 3), block(F1 + 40, R0 - 30, PY - 118, PY - 104, RZ - 130, RZ + 130, SRED, 3)]
b += [plate([(RZ - 200, PY - 118), (RZ - 200, PY + 40), (RZ + 200, PY + 40), (RZ + 200, PY - 118)], R0 - 62, R0 - 51)]
b += [xd(15, R0 + 33, R0 + 35.5, HOLE, PY - 84, RZ + k * 104, 16) for k in (-1, 1)] + [hexbolt((R0 + 34, PY - 84, RZ), (1, 0, 0), 20, 16, STEEL), hexbolt((R0 + 50, PY + 10, RZ), (1, 0, 0), 20, 16, STEEL)]
pair("bracket_1", *b)

# ── 유압실린더 (Fig.1) · 호스 (Fig.3) ──
P, Q = np.array((1790, 1128, 372.0)), np.array((1790, PY + 128, 1230.0))
w = (Q - P) / np.linalg.norm(Q - P)
E = P + w * 560
pair("cylinder_1", sweep([P + w * 40, E], 41, COIL, 24), sweep([E - w * 26, E + w * 2], 45, COIL, 24), sweep([E, Q - w * 26], 21, SILVER, 18), *[drum(34, -32, 32, COIL, p, (1, 0, 0), 20, 3) for p in (P, Q)], sweep([Q - w * 60, Q - w * 24], 30, COIL, 18),
     xd(16, 1736, 1850, STEEL, P[1], P[2], 14), hexbolt((1850, P[1], P[2]), (1, 0, 0), 19, 12), ringed(43, 3.5, STEEL, P + w * 96, w, 26, 6))
port = E - w * 70 + (0, 44, 0)
pair("hose_3", drum(13, 0, 26, STEEL, port - (0, 6, 0), (0, 1, 0), 6), block(*[v for k, h in zip(port + (0, 26, 0), (13, 13, 13)) for v in (k - h, k + h)], STEEL, 3), sweep([port + (0, 26, 0), port + (0, 26, -46)], 10, STEEL, 10),
     sweep(curve([port + (0, 26, -46), P + w * 190 + (0, 62, 0), P + (0, 70, -40), P + (-60, 96, -110), (1500, 1156, 118), (1180, 1140, 84), (800, 1134, 52), (560, 1262, 60), (330, 1330, 80), (150, 1352, 96)], 70), 9, BLACK, 8),
     drum(13, -30, 24, STEEL, (150, 1352, 96), (-1, 0.12, 0.1), 6), drum(16, 24, 66, STEEL, (150, 1352, 96), (-1, 0.12, 0.1), 14, 2), *[block(x - 9, x + 9, 1116, y + 12, z - 12, z + 12, BLACK, 2) for x, y, z in ((1180, 1140, 84), (820, 1134, 53))])

# ── 안전로크 (Fig.1): 접은 팔이 저절로 내려오지 않게 거는 쇠. 푸는 작은 실린더와 와이어 (Fig.3) ──
pair("lock_1", plate([(352, 884), (346, 1062), (366, 1092), (398, 1092), (412, 1062), (404, 940), (430, 926), (430, 884)], 1712, 1730), xd(14, 1700, 1742, STEEL, 1052, 380, 12), hexbolt((1700, 1052, 380), (-1, 0, 0), 16, 10), hexbolt((1700, 960, 378), (-1, 0, 0), 13, 9),
     spring((1722, 950, 360), (1722, 1010, 210), 13, 3, 12, STEEL, 8, 5), xd(8, 1700, 1742, STEEL, 1012, 206, 10), block(1706, 1742, 1000, 1024, 190, 220, SRED, 3))
pair("lock_3", sweep([(1700, 1016, 300), (1560, 1016, 268)], 17, COIL, 16), sweep([(1712, 1016, 303), (1700, 1016, 300)], 8, SILVER, 10), drum(13, -12, 12, COIL, (1552, 1016, 266), (0, 1, 0), 14), block(1536, 1568, 996, 1036, 210, 262, SRED, 3), xd(10, 1700, 1716, STEEL, 1016, 304, 10),
     sweep(curve([(1580, 1034, 272), (1500, 1060, 220), (1380, 1130, 150), (1120, 1134, 70), (820, 1128, 34), (600, 1236, 124), (380, 1300, 116), (190, 1330, 60)], 50), 4.5, WIRE, 6), *[block(x - 8, x + 8, 1116, 1142, z - 9, z + 9, BLACK, 2) for x, z in ((1120, 70), (850, 36))])

# ── 리어스탠드: 접었을 때 땅을 딛는 다리 ──
T = 684
pair("rearstand_1", bar((R0, PY - 44, 812), (R0, T - 35, 812), 70, 70, SRED), bar((R0, T, 846), (R0, T, 176), 70, 70, SRED), bar((R0, PY - 44, 318), (R0, T + 30, 318), 70, 70, SRED), bar((R0, T, 178), (R0, T, 148), 56, 56, ZINC), block(R0 - 26, R0 + 26, T - 26, T + 26, 845, 847.5, HOLE))

# ── 로터 하나: 가운데(0, 0)에 그려 왼쪽과 오른쪽에 놓는다 ──
L, R = put_at(RX, 0, RZ), put_at(RX, 0, -RZ, mirror=True)


def rotor(unit, *raws, turns=(0.0,), shape=None):
    key = shape or unit
    if raws:
        mesh[key] = join(*raws)
    for at, fig in ((L, 4), (R, 5)):
        for t in turns:
            m = np.eye(4)
            m[:3, :3] = rot((0, 1, 0), t)
            place(f"{unit}_{fig}", key, at @ m if t else at)


# 베벨기어케이스: 노란 카바 쪽으로 입력축이 나온 주물
rotor("bevel", spin([(0, 758), (128, 758), (134, 768), (128, 786), (104, 798), (100, 806), (100, 812), (0, 812)], CAST, (0, 0, 0), (0, 1, 0), 32), loft([[(x, y, -70) for x, y in ((-86, 762), (-86, 806), (86, 806), (86, 762))], [(x, y, -170) for x, y in ((-54, 762), (-54, 838), (54, 838), (54, 762))]], CAST),
      drum(56, -196, -160, CAST, (0, 800, 0), (0, 0, 1), 26, 4), block(-94, 94, 728, 872, -204, -196, CAST, 10), drum(17, -230, -200, STEEL, (0, 800, 0), (0, 0, 1), 14), drum(10, 0, 9, GOLD, (84, 806, 60), (0, 1, 0), 6), *[hexbolt((108 * math.cos(t), 776, 108 * math.sin(t)), (0, 1, 0), 9, 8) for t in np.arange(8) * math.pi / 4 + 0.2 if math.sin(t) > -0.5])

# 로터박스: 캠이 든 둥근 통과 팔 여덟이 꽂히는 빨간 몸통
hub = [spin([(0, 656), (150, 656), (176, 664), (182, 676), (182, 706), (176, 718), (186, 722), (186, 738), (174, 750), (140, 758), (0, 758)], CAST, (0, 0, 0), (0, 1, 0), 40)]
hub += [spin([(0, 548), (70, 548), (78, 560), (92, 580), (150, 592), (166, 604), (166, 640), (152, 652), (120, 656), (0, 656)], SRED, (0, 0, 0), (0, 1, 0), 36)]
hub += [hexbolt((181 * math.cos(t), 730, 181 * math.sin(t)), (0, 1, 0), 7, 16) for t in np.arange(8) * math.pi / 4]
for k in range(8):
    d = np.array((math.cos(k * math.pi / 4), 0, -math.sin(k * math.pi / 4)))
    s = np.cross((0, 1, 0), d)
    p = np.array((0, ARM, 0))
    hub += [sweep([p + d * 110, p + d * 178, p + d * 236], [48, 42, 40], SRED, 18), *[bar(p + d * 186 + s * j * 39, p + d * 248 + s * j * 39, 9, 50, CLIP) for j in (-1, 1)], *[drum(7, -58, 58, GOLD, p + d * q + (0, 14 * i, 0), s, 6) for q, i in ((204, 1), (232, -1))]]
    if k % 2:
        q = np.array((math.cos((k + 0.5) * math.pi / 4), 0, -math.sin((k + 0.5) * math.pi / 4)))
        hub.append(drum(11, 0, 9, COVER, p + q * 164, q, 10, 3))
rotor("rotorbox", *hub, turns=(11.0,))

# 타인바: 연결파이프 + 구부러진 봉 (도는 쪽의 뒤로 꺾여 있다)
turns = [11.0 + 45 * k for k in range(8)]
d0, d1 = np.array((1.0, 0, 0)), np.array((math.cos(math.radians(30)), 0, -math.sin(math.radians(30))))
knee = np.array((552.0, ARM, 0))
tip = knee + d1 * 860
arm = [sweep([(232, ARM, 0), (456, ARM, 0)], 31, SRED, 18), drum(54, 0, 11, SRED, (454, ARM, 0), d0, 24, 2), front([(0, ARM + 40), (62, ARM + 40), (84, ARM + 18), (84, ARM - 8), (62, ARM - 24), (0, ARM - 24)], 454, 465, SRED), drum(20, -14, 26, SRED, (462, ARM + 8, 62), d0, 14, 2)]
arm += [drum(9, -34, 44, STEEL, (462, ARM + 8, 62), d0, 10), ringed(21, 2.6, STEEL, (500, ARM + 8, 62), (0, 1, 0), 18, 6), drum(50, 11, 21, ZINC, (454, ARM, 0), d0, 24, 2)]
arm += [slab([(474, -30), (474, 30), (552, 22), (566, 12), (566, -12), (552, -22)], y, y + 7, ZINC) for y in (ARM + 17, ARM - 24)]
arm += [sweep(bent([(474, ARM, 0), knee, tip], 60), 18, ZINC, 16)]
rotor("bars", *arm, turns=turns)


def tines(deg):
    """겹타인 셋. deg는 봉을 돌려 갈퀴를 뒤로 든 각도 (캠이 줄을 지을 때 든다)."""
    out = []
    m = rot(d1, deg)
    t = np.cross(d1, (0, 1, 0))                        # 도는 쪽
    down, ahead = m @ (0, -1.0, 0), m @ (t if t[2] > 0 else -t)
    for n in range(3):
        mid = tip - d1 * (92 + 190 * (2 - n))
        out += [block_at(mid, d1, down, 34, 19, 27, CLIP, k) for k in (-1, 1)] + [drum(7, -52, 52, STEEL, mid, np.cross(d1, down), 10), hexbolt(mid + np.cross(d1, down) * 34, np.cross(d1, down), 11, 9), hexbolt(mid - np.cross(d1, down) * 34, -np.cross(d1, down), 11, 11)]
        for s in (-1, 1):
            a, b = mid + d1 * s * 22, mid + d1 * s * 68
            v, h = -down, np.cross(d1, -down)
            q = np.linspace(0, 4 * 2 * math.pi + math.pi / 2, 42)
            turn = math.copysign(1, h @ ahead)
            coil = [a + (b - a) * x / q[-1] + 27 * (math.cos(x) * v - math.sin(x) * h * turn) for x in q]    # 감김이 끝나는 자리에서 그대로 아래로 뻗는다
            e = coil[-1]
            k1 = down * math.cos(0.2) - ahead * math.sin(0.2)
            k2 = down * math.cos(0.42) + ahead * math.sin(0.42)
            out += [sweep(np.array(coil), 4.8, COIL, 6), sweep(bent([e, e + k1 * 300, e + k1 * 300 + k2 * 285], 26), 4.6, COIL, 7)]
    return out


def block_at(p, d, down, along, deep, wide, color, k):
    """봉을 앞뒤에서 무는 타인클립 한 짝."""
    s = np.cross(d, down)
    return bar(p - d * along / 2 + s * k * (deep / 2 + 11), p + d * along / 2 + s * k * (deep / 2 + 11), deep, wide, color, down)


# 안쪽 뒤에서는 갈퀴가 들린다: 왼쪽 로터를 기준으로 자리마다 드는 각도
lift = {0: [], 1: [], 2: []}
for t in turns:
    p = np.array((math.cos(math.radians(t)), -math.sin(math.radians(t))))     # (x 뒤, z 바깥)
    k = p @ (0.62, -0.78)
    lift[2 if k > 0.6 else 1 if k > 0.1 else 0].append(t)
for n, deg in ((0, 0), (1, 38), (2, 74)):
    rotor("tines", *tines(-deg), turns=lift[n], shape=f"tines{n}")

# 미륜조절대: 핸들을 돌리면 바퀴가 오르내려 갈퀴 높이가 바뀐다
rotor("adjust", yd(30, 812, 930, STEEL, 0, 0, 20, 3), yd(38, 822, 850, IRON, 0, 0, 6), block(-26, 26, 930, 1080, -26, 26, CLIP, 4), yd(20, 1080, 1092, COIL, 0, 0, 16, 3), sweep(bent([(0, 1056, -20), (0, 1056, -70), (10, 1020, -130), (10, 1008, -330)], 30), 10, ZINC, 10), drum(9, -34, 34, STEEL, (0, 1002, 0), (0, 0, 1), 10))

# 미륜프레임: H 모양 틀
fr = [yd(46, 470, 552, SRED, 0, 0, 24, 3), yd(30, 446, 470, STEEL, 0, 0, 18, 3)]
fr += [side([(-322, 446), (-322, 522), (-96, 590 - 48), (96, 590 - 48), (322, 522), (322, 446), (90, 424), (-90, 424)], s * 46 - 5, s * 46 + 5, SRED) for s in (-1, 1)] + [block(-318, 318, 446, 456, -46, 46, SRED)]
for s in (-1, 1):
    fr += [bar((s * 344, 480, -330), (s * 344, 480, 330), 62, 84, SRED)]
    for k in (-1, 1):
        fr += [yd(36, 424, 536, SRED, s * 344, k * 330, 22, 3), yd(27, 536, 556, COIL, s * 344, k * 330, 18, 4), yd(64, 412, 424, SRED, s * 344, k * 330, 28, 2)]
rotor("wheelframe", *fr)

# 바퀴 하나: 저절로 뒤로 돌아가는 다리(미륜축) · 휠 · 타이어 15×6.00-6
W = np.array((214.0, 186, 0))
wh = [yd(64, 398, 410, SRED, 0, 0, 28, 2), *[yd(8, 396, 412, HOLE, 48 * math.cos(t), 48 * math.sin(t), 10) for t in (0.6, 1.6, 2.6)], yd(15, 380, 425, STEEL, 0, 0, 12)]
wh += [sweep(bent([(0, 400, 0), (0, 344, 6), (120, 300, 128), (214, 262, 132), (214, 186, 128), (214, 186, 40)], 44), 21, SRED, 16)]
wh += [spin([(98, -76), (140, -76), (166, -72), (180, -60), (186, -44), (186, 44), (180, 60), (166, 72), (140, 76), (98, 76)], RUBBER, W, (0, 0, 1), 40)]
wh += [spin([(186.5, z - 7), (188.5, z - 6), (188.5, z + 6), (186.5, z + 7)], RUBBER, W, (0, 0, 1), 40) for z in (-36, -18, 0, 18, 36)]
wh += [spin([(0, -34), (36, -34), (40, -24), (80, -20), (90, -66), (102, -80), (106, -74)], SILVER, W, (0, 0, 1), 34), spin([(106, 74), (102, 80), (90, 66), (80, 6), (40, 2), (36, 18), (0, 18)], SILVER, W, (0, 0, 1), 34)]
wh += [drum(30, -58, 40, SILVER, W, (0, 0, 1), 22, 5), drum(33, -74, -56, COIL, W, (0, 0, 1), 20, 6)]
wh = join(*wh)
mesh["tyre"] = wh
for at, fig in ((L, 4), (R, 5)):
    for x in (-344, 344):
        for z in (-330, 330):
            place(f"tyre_{fig}", "tyre", at @ put_at(x, 0, z))

if __name__ == "__main__":
    export(sys.argv[1], mesh, nodes)
