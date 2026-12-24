"""이앙기 한 대 전체 3D 모형을 만든다: 8조(YR8D, src/assets/models/yr8d.glb.gz)와 6조(YR6D, yr6d.glb.gz).

실행:  v/bin/python scripts/models/yr8d.py <나올 파일.glb> [6]   (v는 front_axle.py 머리말의 가상환경. 6을 주면 YR6D)
        다시 고쳐 뽑을 때는 MODEL_CACHE=<빈 폴더>를 주면 앞차축·식부부를 나누는 40초를 건너뛴다.
줄이기: npx @gltf-transform/cli weld a.glb b.glb  →  simplify b.glb c.glb --ratio 0 --error 0.0008  →  meshopt c.glb yr8d.glb  →  gzip -9n -c yr8d.glb > src/assets/models/yr8d.glb.gz
        (simplify는 색을 모르므로 색만 다른 겹친 면은 뭉개진다: 줄무늬는 높이도 다르게 만든다)

근거
- 뼈대 치수는 공개된 제원: 전륜 650 · 후륜 950 (YR8D 부품 이름), 축거 1,205 · 윤거 1,220/1,230 · 전장 3,450 · 조간 300 (같은 급 YR08 카탈로그).
- 부위의 자리와 모양은 YR8D 부품책(0CNP6-M04321)의 그림과 카탈로그 옆모습을 보고 비율로 맞췄다. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 앞차축, 식부암·베벨케이스, 하부 구동축과 시일은 자세한 모형(front_axle.py, planting.py, shafts.py)의 겉모양을 성글게 나눠 그대로 쓰고, 미션·무단변속기·뒤차축 같은 케이스는 cases.py의 것을 쓴다.
- 구동부 전체의 높이(DROP)는 YR8D 옆모습 사진을 두 바퀴로 되짚은 카메라와 공개된 최저지상고 425로 맞췄다. 앞다리는 기계 무게로 스프링이 눌린 만큼 짧다.
- 6조(YR6D)는 같은 뼈대에서 다른 것만 바꾼다: 식부부가 한쪽 300씩 좁고(로터 3조, 플로트 3장), 축거 1,050 · 전장 3,350 (같은 급 YR06 카탈로그, YR6D 옆모습 사진의 바퀴 간격과 맞음), 옆 발판 대신
  디딤대와 손잡이(Fig.75·76), 예비묘판 6장(Fig.153), 자주색 띠. 앞뒤 길이는 다 만든 뒤에 SHIFT로 줄인다.
- 같은 모형을 DA · DAG 모델도 쓴다. 자율주행(DAG) 모델에만 있는 안테나·아치(antenna)와 자동 스위치·공구박스(autobox)도 들어 있고, 다른 모델을 볼 때는 화면이 그리지 않는다.
- 색은 새 기계처럼: 흰 본네트에 빨간 띠, 검은 프레임, 노란 정지로터.

좌표: x 뒤, y 위, z 왼쪽. 원점은 앞바퀴 축 바로 아래 땅.
이름: 묶음 이름 그대로이고, 같은 묶음에 여러 개면 뒤에 -2, -3을 붙인다 (src/lib/machine3d.ts의 묶음과 같아야 한다).
"""
import hashlib
import importlib
import math
import os
import pickle
import sys

import cadquery as cq
import numpy as np

import shapes as S
from soup import *  # noqa: F403

WHITE, RED, FRAME, BLACK = (0.90, 0.905, 0.90), (0.76, 0.07, 0.11), (0.20, 0.21, 0.24), (0.13, 0.135, 0.15)
CASE, IRON, DARK, STEEL = (0.62, 0.65, 0.67), (0.30, 0.325, 0.36), (0.25, 0.27, 0.30), (0.68, 0.70, 0.73)
YELLOW, CREAM, ORANGE, GLASS = (0.96, 0.76, 0.08), (0.90, 0.84, 0.66), (0.93, 0.48, 0.10), (0.17, 0.15, 0.20)
LAMP, GREY, DISC, RUBBER, GOLD = (0.62, 0.78, 0.93), (0.74, 0.76, 0.77), (0.90, 0.79, 0.50), (0.12, 0.125, 0.14), (0.80, 0.70, 0.42)
MAT, ALU, WINE = (0.23, 0.24, 0.26), (0.80, 0.81, 0.79), (0.47, 0.13, 0.23)

SIX = S.N == 6
NEW = "new" in sys.argv[2:]                          # 신모델(YR06 · YR08)의 겉모습
if NEW:
    RED = (0.60, 0.045, 0.12)
D = (8 - S.N) * 150.0                                # 6조는 식부부의 한쪽이 이만큼 좁다
LANES = [-S.N / 2 + i for i in range(S.N + 1)]        # 묘탑재대 칸막이 자리 (칸 너비의 배수)
ROW = [150.0 * (2 * i + 1 - S.N) for i in range(S.N)][::-1]      # 줄마다 가운데 (왼쪽부터)

mesh, nodes, made = {}, [], {}


def put(unit, *raws, at=None):
    """묶음에 모양 하나를 놓는다. at이 있으면 그 자리들에 같은 모양을 여러 번."""
    r = join(*raws)
    key = unit if unit not in mesh else f"{unit}_{sum(1 for k in mesh if k.split('_')[0] == unit) + 1}"
    mesh[key] = r
    for m in at or [None]:
        made[unit] = made.get(unit, 0) + 1
        nodes.append((unit if made[unit] == 1 else f"{unit}-{made[unit]}", key, m))


def cad(w, color, tol=0.8, ang=0.6):
    return solid(w, color, tol, ang)


def rbox(x0, x1, y0, y1, z0, z1, r, color, sel=None):
    return cad(S.soft(S.box(x0, x1, y0, y1, z0, z1), sel, r), color, 1.5, 0.62)


def polyz(points, z0, z1, color, r=0):
    """옆모습 (x, y) 윤곽을 z0..z1로."""
    w = cq.Workplane("XY").polyline(points).close().extrude(z1 - z0).translate((0, 0, z0))
    return cad(S.soft(w, "|Z", r) if r else w, color, 1.2, 0.62)


def polyy(points, y0, y1, color, r=0):
    """위에서 본 (x, z) 윤곽을 y0..y1로."""
    return cad(S.plate(points, y0, y1, r), color, 1.2, 0.62)


def hole(at, r, axis, length):
    """뚫을 구멍."""
    return S.cyl(r, at, axis, length)


SOURCES = {}


def fine(src, keys, tol, ang, color=None):
    """자세한 모형(front_axle, planting)의 부품들을 성글게. 그 모형을 만드는 데 40초쯤 걸려서, MODEL_CACHE에 폴더를 주면 나눈 결과를 적어 두고 다시 쓴다."""
    memo = os.environ.get("MODEL_CACHE")
    here = os.path.dirname(os.path.abspath(__file__))
    text = "".join(open(os.path.join(here, f + ".py"), encoding="utf8").read() for f in {src, "shapes", "cases"} if f != "cases" or src in ("shafts", "cases")) if memo else ""      # 모형을 고치면 다시 나눈다
    path = memo and os.path.join(memo, hashlib.md5(repr((src, keys, tol, ang, text) + ((6,) if SIX and src == "planting" else ())).encode()).hexdigest() + ".pkl")
    if path and os.path.exists(path):
        with open(path, "rb") as f:
            r = pickle.load(f)
    else:
        if src not in SOURCES:
            S.parts.clear()
            m = importlib.import_module(src)     # 불러오면 S.parts에 모양이 쌓인다 (cases는 함수가 모양을 돌려준다)
            SOURCES[src] = {k: getattr(m, k)() for k in keys} if src == "cases" else dict(S.parts)
        r = join([cad(w, c, tol, ang) for k in keys for w, c in SOURCES[src][k]])
        if path:
            with open(path, "wb") as f:
                pickle.dump(r, f)
    return r if color is None else Raw(r.p, r.n, color, r.t)


DROP = (-88, -90, 0)      # 케이스·구동축 모형(cases.py, shafts.py)의 좌표를 이 모형의 자리로


def case(name, tol=1.0, ang=0.6):
    """cases.py의 케이스 하나를 제자리에."""
    SOURCES.pop("cases", None)
    return fine("cases", [name], tol, ang).move(*DROP)


# ══ 본네트 · 조작부 ════════════════════════════════════════════════
XB = -105.0
#        코 끝 y, 뒤 y,  코 x,  반너비
LEVEL = [(735, 735, -655, 262), (770, 772, -668, 267), (808, 826, -674, 269), (846, 884, -673, 269), (858, 902, -672, 269), (902, 966, -660, 266),
         (914, 984, -656, 264), (950, 1036, -634, 256), (966, 1058, -618, 249), (1016, 1090, -546, 236), (1066, 1112, -468, 222), (1104, 1126, -404, 208), (1120, 1134, -368, 196), (1131, 1140, -330, 176)]
CAP = [(1140, 1144, -290, 120), (1143, 1146, -260, 2)]
if NEW:      # 신모델: 앞이 낮고 뒤로 갈수록 높아지는 둥근 코. 앞에서 본 사진으로 너비 520, 높이 440
    LEVEL = [(735, 735, -640, 250), (772, 774, -676, 262), (816, 824, -692, 266), (862, 880, -690, 266), (906, 938, -674, 263), (948, 990, -644, 257), (988, 1036, -600, 248), (1026, 1074, -546, 237), (1062, 1104, -484, 224), (1094, 1128, -420, 209),
             (1122, 1146, -358, 193), (1144, 1158, -304, 176)]
    CAP = [(1156, 1164, -268, 120), (1160, 1166, -244, 2)]
TH = np.radians(np.concatenate([np.linspace(-90, -64, 5), np.linspace(-58, 58, 25), np.linspace(64, 90, 5)]))
grid = []
for yn, yb, xn, w in LEVEL + CAP:
    cx = np.abs(np.cos(TH)) ** (2 / 2.7)
    x = XB + (xn - XB) * cx
    z = w * np.sign(np.sin(TH)) * np.abs(np.sin(TH)) ** (2 / 2.7)
    grid.append(np.stack([x, yb + (yn - yb) * cx, z], 1))
MID = np.degrees((TH[:-1] + TH[1:]) / 2)


def bonnet_paint(i, j):
    a = abs(MID[j])
    if i in (0, 2) and 30 < a < 84:                  # 옆 바람구멍 (위아래 두 줄)
        return GLASS
    if i in (5, 6) and 16 < a < 44:                  # 헤드램프 (둘레는 검게)
        return LAMP if 20 < a < 40 else GLASS
    if i in (3, 4, 5):
        return RED
    if 8 <= i <= 12 and a < 56:                      # 짙은 앞창
        return GLASS
    if i in (9, 10) and a > 64:                      # 옆 검은 판
        return GLASS
    return WHITE


def decal(color, low, high, up=2.4, center=False):
    """본네트 겉에 한 겹 덧댄 무늬. low·high는 [(코에서 잰 각도, 높이 줄 번호)] 꺾은선이고, 좌우에 하나씩(center면 가운데로 이어서) 붙인다."""
    g = np.array(grid)
    f = np.cross(np.gradient(g, axis=1), np.gradient(g, axis=0))
    f = g + up * f / np.maximum(np.linalg.norm(f, axis=2, keepdims=True), 1e-9)
    deg = np.degrees(TH)
    def at(t, a):
        i, j = min(int(t), len(f) - 2), min(np.searchsorted(deg, a, "right") - 1, len(deg) - 2)
        u, v = t - i, (a - deg[j]) / (deg[j + 1] - deg[j])
        return (1 - u) * ((1 - v) * f[i, j] + v * f[i, j + 1]) + u * ((1 - v) * f[i + 1, j] + v * f[i + 1, j + 1])
    (x0, y0), (x1, y1) = zip(*low), zip(*high)
    end, out = max(x0[-1], x1[-1]), []
    half = (-end, 0 if center else -x0[0])      # 신모델: 한쪽만 만들어 뒤집는다 (양쪽을 따로 만들면 왼쪽에 잔 윤곽선이 생긴다)
    for lo, hi in [half] if NEW else [(-end, end)] if center else [(x0[0], end), half]:
        cols = np.linspace(lo, hi, 41 if center and not NEW else 25)
        out.append(surf([[at((1 - k) * np.interp(abs(a), x0, y0) + k * np.interp(abs(a), x1, y1), a) for a in cols] for k in np.linspace(0, 1, 9)], lambda i, j: color))
    return both(*out) if NEW else join(out)


if NEW:      # 빨간 코, 양옆의 짙은 판과 헤드램프, 그 뒤를 감싸는 흰 테와 검은 바람구멍 (YR06 · YR08 부품책 Fig.79 · 80, 실물 사진)
    CARBON = (0.16, 0.17, 0.19)
    put("bonnet", surf(grid, lambda i, j: RED), decal((0.88, 0.89, 0.89), [(-1, 9.35), (24, 9.35)], [(-1, 9.9), (24, 9.9)], 11, center=True),
        decal(RED, [(0, 1.2), (6, 1.25), (30, 8.7)], [(0, 9.1), (30, 9.0)], 8, center=True),                      # 가운데의 도드라진 등줄
        decal(CARBON, [(11, 1.05), (42, 0.42), (55, 0.02), (89.5, 0.02)], [(11, 1.2), (14, 2.6), (19, 4.6), (30, 6.7), (40, 7.9), (52, 8.5), (66, 8.4), (89.5, 7.7)], 5.5),
        decal(LAMP, [(17, 2.0), (23, 1.9), (36, 3.7), (47, 6.4)], [(17, 2.2), (21, 4.1), (30, 6.0), (40, 7.0), (47, 6.6)], 8.5),
        decal(WHITE, [(41, 1.3), (46, 0.6), (54, 0.02), (89.5, 0.02)], [(41, 1.4), (44, 2.6), (53, 4.7), (62, 6.1), (74, 7.0), (89.5, 7.1)], 9),
        decal(BLACK, [(54, 1.9), (64, 0.85), (86, 0.8)], [(54, 2.05), (62, 3.9), (72, 5.4), (86, 5.9)], 12))
elif SIX:      # 흰 바탕에 자주색 띠(옆에서 앞 아래로 내려온다), 그 위 헤드램프, 짙은 앞 덮개, 옆 바람구멍 둘
    put("bonnet", surf(grid, lambda i, j: WHITE),
        decal(WINE, [(17, 0.02), (37, 0.02), (43, 1.3), (51, 2.5), (61, 3.3), (72, 3.75), (89.5, 3.95)], [(17, 0.03), (21, 1.7), (27, 3.0), (35, 4.0), (46, 4.7), (62, 5.05), (89.5, 5.25)]),
        decal(BLACK, [(17, 4.75), (24, 4.3), (36, 5.0), (52, 6.6)], [(17, 4.85), (22, 5.9), (32, 6.9), (44, 7.15), (52, 6.65)], 2.0), decal(LAMP, [(20, 4.85), (25, 4.6), (36, 5.3), (48, 6.5)], [(20, 4.9), (24, 5.8), (33, 6.6), (43, 6.85), (48, 6.55)], 3.6),
        decal(GLASS, [(0, 7.6), (22, 7.7), (36, 8.3), (48, 9.5), (57, 11.2), (62, 13.2)], [(0, 14.2), (50, 14.0), (62, 13.3)], center=True), decal(DARK, [(47, 8.55), (62, 8.2), (86, 8.05)], [(47, 8.6), (55, 9.6), (63, 11.2), (70, 12.2), (86, 12.4)]),
        decal(GLASS, [(47, 1.75), (52, 1.6), (84, 1.75)], [(47, 1.8), (55, 2.35), (64, 2.95), (78, 3.4), (84, 3.45)]), decal(GLASS, [(50, 0.75), (55, 0.35), (80, 0.35)], [(50, 0.8), (54, 1.25), (76, 1.4), (80, 0.6)]))
else:
    put("bonnet", surf(grid, bonnet_paint))
put("column", tube([(-126, 716, 0), (24, 1172, 0)], 33, FRAME), rbox(-190, -60, 706, 726, -62, 62, 8, FRAME, "|Y"), drum(48, 590, 706, CASE, (-126, 0, 0), (0, 1, 0), c=5),
    block(-150, -118, 780, 940, -95, 95, FRAME, 4), block(-112, -88, 800, 960, 40, 150, BLACK, 5))

plan = [(-205, -196), (-205, 196), (-150, 246), (-20, 262), (52, 236), (92, 176), (100, 0), (92, -176), (52, -236), (-20, -262), (-150, -246)]
tray = S.soft(S.soft(S.plate(plan, 0, 62), "|Y", 26), ">Y", 14)
SKIN = RED if NEW else WHITE      # 신모델은 조작패널 둘레가 본네트와 이어지는 빨간색
panel = [cad(tray, SKIN, 1.2, 0.5), polyy([(x * 0.80 - 8, z * 0.80) for x, z in plan], 60, 66, BLACK, 20), polyy([(x * 0.7 - 6, z * 0.98) for x, z in plan], -58, 2, BLACK if NEW else WHITE, 24)]
panel += [cad(S.soft(S.box(-176, -96, 64, 118, -96, 96), None, 12), BLACK, 1, 0.5), block(-94, -90, 74, 108, -80, 80, (0.45, 0.58, 0.55))]
for k, (x, z, c) in enumerate([(-30, 150, ORANGE), (14, 158, (0.25, 0.62, 0.34)), (-34, -150, BLACK), (8, -160, (0.25, 0.62, 0.34)), (44, -120, ORANGE), (44, 118, BLACK)]):
    panel.append(drum(13, 64, 84, c, (x, 0, z), (0, 1, 0), 16, 3))
panel += [tube([(-10, 60, -196), (-4, 150, -204)], 6, STEEL, 0, 8), rbox(-30, 24, 148, 166, -222, -186, 7, YELLOW)]
panel += [block(-70 + 22 * k, -56 + 22 * k, 66, 76, 196, 210, (0.85, 0.86, 0.86)) for k in range(4)]
put("panel", join(panel).turn((0, 0, 1), -9).move(-12, 1082, 0))

AX = np.array([150.0, 456.0, 0.0]) / np.linalg.norm([150, 456])
HUB = np.array([62.0, 1290.0, 0.0])
sp = [np.array([math.cos(a) * AX[1], -math.cos(a) * AX[0], math.sin(a)]) for a in np.radians([0, 125, 235])]
put("wheel", ringed(188, 14, BLACK, HUB, AX, 40, 10), spin([(0, -52), (44, -52), (52, -34), (50, -16), (30, -4), (0, -2)], BLACK, HUB, AX, 24), *[bar(HUB - AX * 32 + s * 30, HUB + s * 182, 34, 10, BLACK, AX) for s in sp],
    tube([HUB - AX * 130, HUB - AX * 40], 14, STEEL, 0))

put("levers", tube([(-70, 900, 262), (-52, 1200, 286)], 8, STEEL, 0), spin([(0, -20), (17, -16), (21, 0), (17, 17), (0, 21)], ORANGE, (-52, 1212, 286), (0, 1, 0), 16, True), block(-100, -40, 860, 912, 232, 268, FRAME, 4),
    tube([(-70, 870, 258), (-80, 620, 250), (120, 600, 200)], 6, STEEL, 30, 8), tube([(-40, 1100, -250), (10, 1196, -290)], 6, STEEL, 0), rbox(-2, 26, 1186, 1220, -304, -280, 6, ORANGE))

pedal = [rbox(-4, 4, 0, 250, -34, 34, 3, ORANGE, "|X"), *[block(-8, -4, 14 + 16 * k, 22 + 16 * k, -28, 28, ORANGE) for k in range(15)]]
put("pedals", join(pedal).turn((0, 0, 1), 38).move(92, 730, -250), tube([(60, 728, -250), (20, 640, -250), (-60, 610, -230)], 7, STEEL, 30, 8),
    tube([(-10, 735, -120), (6, 830, -120)], 8, FRAME, 0), rbox(-4, 12, 826, 906, -160, -80, 6, FRAME, "|X"), tube([(-10, 735, -120), (80, 640, -110), (330, 600, -120)], 6, STEEL, 40, 8),
    tube([(20, 720, 330), (50, 800, 330)], 8, FRAME, 0), rbox(40, 56, 796, 850, 300, 360, 5, FRAME, "|X"))

# ══ 발판 · 의자 · 프레임 ═══════════════════════════════════════════
wing = [(-800, 230), (-806, 300), (-780, 420), (-730, 482), (-110, 482), (-70, 440), (-70, 292), (-400, 292), (-640, 286), (-720, 200), (-742, 90), (-742, -4), (-792, -4)]
deck = [polyy(wing, 712, 730, WHITE, 10), polyy([(x * 0.93 - 32, 306 + (z - 306) * 0.82) for x, z in [(-700, 306), (-680, 470), (-120, 470), (-120, 306)]], 729, 733, MAT, 6)]
deck += [polyy([(-66, 74), (-66, 482), (352, 482), (352, 74)], 706, 724, WHITE, 8), polyy([(-50, 90), (-50, 466), (330, 466), (330, 90)], 723, 727, MAT, 6)]
deck += [block(-40 + 53 * k, -34 + 53 * k, 726, 731, 96, 460, IRON) for k in range(7)]
deck += [polyz([(340, 706), (352, 706), (404, 858), (392, 858)], 0, 482, WHITE), polyy([(392, 0), (392, 482), (860, 482), (888, 440), (888, 0)], 852, 868, WHITE, 6), polyz([(340, 706), (404, 862), (888, 862), (888, 806), (720, 790), (520, 700)], 474, 484, WHITE),
         polyy([(520, 270), (520, 462), (850, 462), (850, 270)], 867, 871, MAT, 6)]
deck += [block(530 + 53 * k, 536 + 53 * k, 870, 874, 276, 456, IRON) for k in range(6)]
if NEW:      # 앞은 본네트를 감싸는 흰 발판, 발 놓는 자리는 빨간 매트와 격자 (Fig.84 · 85), 옆면에 빨간 무늬
    nose = [(-800, 0), (-812, 60), (-812, 210), (-800, 300), (-770, 420), (-728, 482), (-66, 482), (-66, 282), (-420, 278), (-580, 260), (-668, 180), (-700, 80), (-704, 0)]
    deck = [polyy(nose, 706, 730, WHITE, 10), polyy([(-800, 0), (-812, 60), (-812, 210), (-800, 300), (-770, 420), (-728, 482), (-660, 482), (-700, 400), (-744, 280), (-752, 0)], 640, 712, WHITE, 12)]
    deck += [*[block(-822, -806, 640, 716, z - 15, z + 15, BLACK, 3) for z in (0, 256)], tube([(-822, 700, 256), (-850, 690, 256), (-850, 650, 256), (-816, 640, 256)], 8, BLACK, 20, 8)]
    deck += [drum(r, 729, 731, (0.72, 0.74, 0.76), (x, 0, z), (0, 1, 0), 14) for x, z, r in ((-560, 330, 17), (-590, 372, 10), (-520, 372, 10), (-280, 320, 17), (-250, 362, 10), (-310, 366, 10))]
    deck += [polyy([(-66, 74), (-66, 482), (352, 482), (352, 74)], 706, 724, WHITE, 8), polyy([(-56, 90), (-56, 286), (60, 330), (330, 330), (330, 90)], 723, 729, RED, 10), polyy([(-52, 306), (-52, 466), (176, 466), (176, 350), (60, 350)], 723, 726, BLACK, 10)]
    deck += [bar((x, 728, 312 + max(0, (x + 52) * 0.4)), (min(x + 96, 176), 728, 466 - max(0, x + 96 - 176) * 1.4), 10, 5, WHITE) for x in range(-52, 150, 34)] + [bar((-52, 728, z), (176, 728, z), 9, 5, WHITE) for z in (366, 412)]
    deck += [block(-40 + 53 * k, -34 + 53 * k, 728, 731, 96, 280 if k < 2 else 324, (0.45, 0.03, 0.09)) for k in range(7)]
    deck += [polyz([(340, 706), (352, 706), (404, 858), (392, 858)], 0, 482, WHITE), polyy([(392, 0), (392, 482), (860, 482), (888, 440), (888, 0)], 852, 868, WHITE, 6), polyz([(340, 706), (404, 862), (888, 862), (888, 806), (720, 790), (520, 700)], 474, 484, WHITE),
             polyz([(420, 772), (436, 822), (520, 846), (700, 852), (590, 822), (520, 770), (500, 728)], 483, 487, RED), *[block(640 + 40 * k, 660 + 40 * k, 867, 870, 330, 440, BLACK, 0) for k in range(5)]]
put("deck", join(both(*deck), polyy([(-66, -76), (-66, 76), (352, 76), (352, -76)], 706, 742, WHITE, 8)).move(0, 18, 0))      # 미션 뚜껑(757)이 가운데 판 밑으로 들어간다

cush = [rbox(0, 430, 0, 92, -225, 225, 34, BLACK), rbox(20, 400, 40, 116, -238, -168, 26, DARK), rbox(20, 400, 40, 116, 168, 238, 26, DARK)]
back = [rbox(0, 88, 0, 400, -212, 212, 34, BLACK), rbox(-26, 60, 30, 330, -226, -160, 24, DARK), rbox(-26, 60, 30, 330, 160, 226, 24, DARK)]
put("seat", join(cush).turn((0, 0, 1), -5).move(356, 986, 0), join(back).turn((0, 0, 1), -12).move(716, 1016, 0), block(400, 730, 940, 986, -150, 150, FRAME, 6), both(block(400, 780, 898, 912, 120, 150, FRAME), bar((440, 870, 135), (450, 942, 135), 40, 30, FRAME, (1, 0, 0)), bar((740, 870, 135), (730, 942, 135), 40, 30, FRAME, (1, 0, 0))),
    tube([(420, 930, -256), (520, 930, -256), (560, 1010, -276)], 8, STEEL, 40, 8), rbox(548, 582, 1000, 1070, -290, -264, 8, ORANGE))

# 옆 발판: 낮은 칸 넷 → 꺾여 올라가 → 높은 칸 셋. 한쪽만 만들고 반대쪽은 뒤집는다. 앞다리 꼭대기 바로 뒤에서 시작한다.
PITCH, LOW, HIGH, SX, SZ = 97, 704, 852, 122, 582
slot = cq.Workplane("XZ").pushPoints([(x, z) for x in (-28, 0, 28) for z in (-43, 0, 43)]).slot2D(35, 15, 90).extrude(-20)
plate = cad(S.soft(S.box(-46, 46, 0, 7, -66, 66), "|Y", 20).cut(slot), WHITE, 1.5, 0.75)
UP = SX + PITCH * 4 + 8                             # 꺾이는 자리
step = [plate.move(SX + 48 + PITCH * k, LOW + 6, SZ) for k in range(4)] + [plate.move(UP + 94 + PITCH * k, HIGH + 6, SZ) for k in range(3)]
Z0, Z1, XE = SZ - 74, SZ + 74, UP + 46 + PITCH * 3
step += [tube([(SX, LOW, Z0), (SX - 6, LOW, Z1), (UP, LOW, Z1), (UP + 28, HIGH, Z1), (XE + 14, HIGH, Z1)], 13, WHITE, 44, 10), tube([(SX + 28, LOW, Z0), (UP, LOW, Z0), (UP + 28, HIGH, Z0), (XE + 14, HIGH, Z0)], 13, WHITE, 44, 10)]
step += [block(x - 7, x + 7, y - 4, y + 5, Z0, Z1, WHITE) for x, y in ((SX + 97, LOW), (SX + 291, LOW), (UP + 142, HIGH), (UP + 239, HIGH))]
teeth = [(XE + 10, Z0 - 6), (XE + 10, Z1 + 6)] + [(XE + (34 if k % 2 else 46), Z1 + 6 - 16 * k) for k in range(11)]
step += [block(UP + 7, UP + 15, 752, 800, Z0 - 8, Z1 + 8, WHITE), polyy(teeth, HIGH - 3, HIGH + 3, WHITE)]
ZR1 = Z1 + 18
step += [tube([(UP + 24, 716, ZR1 - 2), (UP + 24, 800, ZR1 - 2), (UP + 6, 880, ZR1), (UP + 6, 1126, ZR1), (UP + 240, 1126, ZR1), (UP + 240, HIGH, ZR1 - 4)], 13, WHITE, 62, 10)]


def hanger(x, points, t=6):
    """앞뒤로 얇은 판. points는 (y, z)."""
    return cad(cq.Workplane("YZ").polyline(points).close().extrude(t).translate((x - t / 2, 0, 0)), WHITE, 1.2, 0.62)


FA, FB = UP - 170, UP - 20                          # 아래로 늘어진 디딤 고리의 앞뒤
HOOK = [(LOW, Z0), (LOW, Z1 + 6), (664, Z1 + 6), (606, Z1 + 32), (590, Z1 + 22), (598, Z1), (640, Z1 - 38), (652, Z0)]
step += [hanger(FA, HOOK), hanger(FB, HOOK), hanger(SX + 60, [(LOW, Z0), (LOW, Z1 + 6), (678, Z1 + 6), (640, Z1 - 60), (600, Z0 + 20), (590, Z0)])]
tread = S.soft(S.box(FA + 11, FB - 11, 440, 447, Z1 + 32, Z1 + 76), "|Y", 8)
for x in np.linspace(FA + 34, FB - 34, 4):
    tread = tread.cut(hole((x, 430, Z1 + 54), 10, (0, 1, 0), 30))
foot = [bar((FA + 6, 640, Z1 + 16), (FA + 14, 446, Z1 + 52), 34, 6, WHITE, (1, 0, 0)), bar((FB - 6, 640, Z1 + 16), (FB - 14, 446, Z1 + 52), 34, 6, WHITE, (1, 0, 0)), cad(tread, WHITE, 1, 0.6)]
if SIX:      # 작은 디딤대(Fig.75)와 잡고 오르는 손잡이(Fig.76): 바깥 틀에 단다
    step = [tube([(352, 682, 480), (356, 560, 506), (362, 428, 540), (548, 428, 540), (554, 560, 506), (558, 682, 480)], 11, WHITE, 46, 10), block(340, 364, 640, 704, 474, 484, WHITE, 2), block(546, 570, 640, 704, 474, 484, WHITE, 2)]
    tread = S.soft(S.box(366, 544, 424, 431, 506, 560), "|Y", 10)
    for x in np.linspace(392, 518, 4):
        tread = tread.cut(hole((x, 410, 533), 14, (0, 1, 0), 40))
    foot = [cad(tread, WHITE, 1, 0.6), tube([(600, 700, 500), (600, 1040, 506), (700, 1112, 506), (826, 1060, 506), (838, 860, 500), (800, 740, 494)], 14, WHITE, 90, 12)]
put("sidestep", *step, *foot, at=[put_at(), put_at(mirror=True)])

ZL, ZR = 336, -292        # 앞쪽 큰 틀 두 줄: 왼쪽은 벨트 바깥, 오른쪽은 라디에이터 바깥
front = [bar((-820, 686, z), (222, 686, z), 50, 50, FRAME) for z in (ZL, ZR)]
front += [block(-806, -756, 676, 700, -470, 470, FRAME, 3), block(-352, -300, 676, 700, ZL, 470, FRAME, 3), block(-352, -300, 676, 700, -470, ZR, FRAME, 3), block(-62, -20, 670, 700, ZL, 470, FRAME), block(-62, -20, 670, 700, -470, ZR, FRAME)]
front += [block(x - 17, x + 17, 662, 668, ZL, 470, FRAME) for x in (-604, -466)]                                                     # 소음기 위 띠쇠
front += [tube([(-556, 672, ZL), (-556, 496, ZL - 14), (-556, 496, ZR + 14), (-556, 672, ZR)], 19, FRAME, 90, 12), tube([(-214, 672, ZL), (-214, 490, ZL - 10), (-214, 490, ZR + 10), (-214, 672, ZR)], 19, FRAME, 70, 12)]   # 엔진을 받치는 관
front += [cad(S.soft(S.box(-548, -222, 480, 486, -96, 120), "|Y", 16).cut(hole((-446, 470, 12), 40, (0, 1, 0), 500 - 470)).cut(hole((-324, 470, 12), 40, (0, 1, 0), 500 - 470)), FRAME, 1.2, 0.5)]
rail = [bar((222, 686, 173), (222, 686, 470), 50, 50, FRAME), bar((222, 686, 196), (340, 686, 196), 46, 46, FRAME), bar((340, 686, 196), (560, 742, 238), 46, 46, FRAME), bar((560, 742, 238), (1180, 742, 238), 46, 46, FRAME)]
rail += [tube([(-826, 690, 0), (-826, 690, 474), (446, 690, 474), (446, 648, 474), (514, 648, 474), (514, 742, 474), (700, 742, 474), (900, 742, 474)], 19, FRAME, 60, 12)]
rail += [tube([(-790, 640, 0), (-870, 610, 60), (-870, 600, 330), (-700, 640, 430)], 13, FRAME, 70, 10)]
rail += [bar((890, 768, 0), (890, 768, 640), 44, 30, FRAME), bar((1108, 768, 0), (1108, 768, 640), 44, 30, FRAME), drum(24, 0, 620, FRAME, (1180, 756, 0)), spin([(24, 612), (46, 612), (46, 622), (0, 622)], FRAME, (1180, 756, 0))]
rail += [bar((1180, 742, 130), (1180, 742, 238), 40, 40, FRAME), bar((1180, 742, 150), (1326, 512, 150), 54, 54, FRAME, (1, 0.6, 0)), drum(27, 0, 210, FRAME, (1330, 505, 0)), polyy([(1290, 200), (1290, 262), (1372, 262), (1372, 200)], 486, 520, FRAME, 14)]
rail += [bar((1160, 742, 196), (1240, 610, 196), 34, 34, FRAME, (1, 0.6, 0))]
put("frame", *front, both(*rail), block(540, 580, 726, 760, -470, 470, FRAME))
put("frontframe", block(-140, -128, 742, 1010, -210, 130, FRAME), block(-170, -128, 990, 1010, -210, 130, FRAME), both(bar((-134, 1000, 120), (40, 1040, 236), 20, 20, FRAME)), rbox(-205, -146, 800, 960, 150, 214, 14, (0.93, 0.93, 0.88)), drum(20, 958, 980, BLACK, (-176, 0, 182), (0, 1, 0), 16))
# 연결관과 승강 실린더 받침(Fig.21), 본체 프레임에서 뒤차축으로 내려가는 납작한 스테이(Fig.22의 1)
stay = [bar((307, 752, 288), (1014, 571, 276), 44, 9, FRAME, (0, 0, 1)), *[drum(9, 262 + i * 12, 306 - i * 26, GOLD, (x, y, 0), (0, 0, 1), 6) for i, (x, y) in enumerate(((320, 749), (1006, 573)))]]
put("jointframe", case("tube"), both(*stay))

# ══ 예비묘탑재대 · 거울 · 앞 표시봉 ═════════════════════════════════
shelf = [block(-310, 310, 0, 14, z, z + 12, RED) for z in np.linspace(8, 306, 11)]
shelf += [block(x, x + 26, -10, 12, 0, 326, RED) for x in (-312, -110, 84, 286)] + [block(-312, 312, -4, 34, 0, 12, RED), block(-312, 312, -4, 24, 316, 328, RED), block(-320, -306, 0, 44, 0, 328, RED), block(306, 320, 0, 30, 60, 268, RED)]
TIER = [980, 1168, 1356, 1544][:3 if SIX else 4]
TOPS = TIER[-1] + 108
put("trays", *shelf, at=[put_at(-515, y, s * 526, s < 0) for s in (1, -1) for y in TIER])
arch = [tube([(-700, 706, 506), (-700, TOPS, 506), (-330, TOPS, 506), (-330, 706, 506)], 17, WHITE, 90, 14)]
arch += [tube([(x, y - 14, 500), (x, y - 14, 800)], 9, GREY, 0, 8) for y in TIER for x in (-700, -330)]
arch += [block(-740, -660, 690, 722, 300, 520, WHITE, 3), block(-740, -732, 640, 722, 300, 520, WHITE), block(-370, -290, 690, 706, 440, 526, WHITE, 3)]
arch += [drum(21, 1108, 1176, WHITE, (x, 0, 506), (0, 1, 0), 16, 3) for x in (-700, -330)] + [block(-744, -656, 722, 806, 482, 530, WHITE, 4), block(-374, -286, 706, 790, 482, 530, WHITE, 4)]
put("trays", both(*arch))
# ══ 자율주행(G) 모델에만 있는 것: YR8DAG · YR6DAG 부품책의 안테나·아치(Fig.22·23), 자동 스위치·아이솔레이터·공구박스(Fig.104·21·105) ══
# 화면(src/lib/machine3d.ts)이 G 모델을 볼 때만 그린다. 높이는 앞에서 찍은 실물 사진의 비율: 예비묘대 높이의 0.7배만큼 더 올라간다. 아치와 앞 기둥은 6조와 8조가 같은 부품이라 높이도 같다
PX0, PZ0, ARCH, HINGE = -700, 506, 2320, 2070      # 앞 기둥, 아치 꼭대기, 접는 자리
half = [(PX0, HINGE - 20, PZ0), (PX0, 2210, PZ0), (PX0, ARCH, 396), (PX0, ARCH, 0)]
ant = [both(tube([(PX0, TOPS - 60, PZ0), (PX0, HINGE - 40, PZ0)], 17, WHITE, 0, 14), tube(half, 17, WHITE, 70, 14))]
ant += [both(polyz([(PX0 + 6, TOPS + 104), (PX0 + 6, TOPS - 4), (PX0 + 150, TOPS - 4), (PX0 + 150, TOPS + 14), (PX0 + 70, TOPS + 30), (PX0 + 34, TOPS + 60), (PX0 + 24, TOPS + 104)], PZ0 - 4, PZ0 + 4, WHITE))]      # 앞 기둥과 윗대를 잇는 덧판
ant += [both(drum(21, y, y + 60, WHITE, (PX0, 0, PZ0), (0, 1, 0), 16, 3), *[drum(8, 14, 32, GOLD, (PX0, y + 30, PZ0), (0, 0, -1), 6)]) for y in (TOPS + 120, HINGE - 190)]
ant += [both(polyz([(PX0 - 44, HINGE - 92), (PX0 + 30, HINGE - 92), (PX0 + 52, HINGE - 50), (PX0 + 52, HINGE + 20), (PX0 - 44, HINGE + 20)], PZ0 - 26, PZ0 - 20, WHITE), polyz([(PX0 - 44, HINGE - 60), (PX0 + 52, HINGE - 60), (PX0 + 52, HINGE + 30), (PX0 + 20, HINGE + 52), (PX0 - 44, HINGE + 52)], PZ0 + 20, PZ0 + 26, WHITE),
    *[drum(9, -40, 38, GOLD, (PX0 + x, HINGE + y, PZ0), (0, 0, 1), 6) for x, y in ((38, -30), (-30, 4), (38, 14))])]
ant += [rbox(PX0 - 62, PX0 + 62, ARCH + 14, ARCH + 22, z - 24, z + 24, 6, WHITE, "|Y") for z in (-92, 92)]      # 안테나를 받치는 판
lid = cad(S.soft(S.soft(S.box(PX0 - 134, PX0 + 134, ARCH + 30, ARCH + 118, -134, 134), "|Y", 46), ">Y", 26), BLACK, 1.0, 0.45)
ant += [lid, rbox(PX0 - 142, PX0 + 142, ARCH + 22, ARCH + 32, -142, 142, 50, DARK, "|Y"), rbox(PX0 + 128, PX0 + 140, ARCH + 34, ARCH + 66, -14, 14, 4, DARK)]
ant += [hose([(PX0 + 146, ARCH + 40, 0), (PX0 + 120, ARCH - 20, -120), (PX0 + 26, ARCH - 6, -260), (PX0 + 22, ARCH - 14, -392), (PX0 + 24, 2200, -494), (PX0 + 26, 1900, -494), (PX0 + 26, 1300, -492), (PX0 + 26, 1010, -480)], 7, BLACK, 20, 8, 60)]
put("antenna", *ant)
# 오른쪽 예비묘대의 안쪽: 기둥 사이를 건너는 긴 틀과 꺾이는 팔 끝의 자동 스위치, 그 아래 아이솔레이터, 발판 위의 공구박스
RZ, RY0 = -472, 1010
rack = [block(-752, -250, RY0 - 26, RY0 - 20, RZ - 22, RZ + 22, BLACK), block(-752, -250, RY0 + 20, RY0 + 26, RZ - 22, RZ + 22, BLACK), block(-752, -250, RY0 - 26, RY0 + 26, RZ - 22, RZ - 17, BLACK)]
rack += [block(x, x + 10, RY0 - 24, RY0 + 24, RZ - 20, RZ + 18, BLACK) for x in (-752, -590, -430, -260)]
rack += [drum(24, y - 26, y + 26, BLACK, (x, 0, -506), (0, 1, 0), 16, 3) for y in (RY0, 862) for x in (-700, -330)]
elbow, wrist = np.array([-262, RY0 + 40, RZ]), np.array([-150, RY0 + 236, RZ + 78])
rack += [drum(27, RY0 - 34, RY0 + 62, BLACK, (-262, 0, RZ), (0, 1, 0), 16, 4), bar(elbow + (0, 10, 0), wrist, 46, 40, BLACK), drum(27, wrist[1] - 26, wrist[1] + 40, BLACK, (wrist[0], 0, wrist[2]), (0, 1, 0), 16, 4)]
sw = [rbox(-34, 34, 0, 128, -48, 48, 12, BLACK), rbox(30, 40, 10, 118, -40, 40, 5, DARK), drum(27, 38, 48, ORANGE, (0, 76, 0), (1, 0, 0), 24, 3), *[block(38, 43, 18, 36, z - 14, z + 14, WHITE, 1) for z in (-18, 18)]]
if NEW:      # 디스플레이와 그 아래 스위치 (Fig.114 ~ 117): 오른쪽 예비묘대 뒤 기둥에서 나온 꺾이는 팔 끝에서 운전석을 본다
    arm = rack[-3:]
    del rack[-3:]
    PLATE = (0.30, 0.42, 0.44)
    screen = [rbox(-44, 30, 0, 156, -108, 108, 16, BLACK), rbox(26, 34, 26, 126, -92, 92, 6, PLATE), *[drum(9, 28, 35, DARK, (0, 141, z), (1, 0, 0), 14) for z in range(-72, 73, 36)], polyz([(-70, -34), (-70, 96), (-44, 110), (24, 20), (24, -34)], -116, -110, BLACK), polyz([(-70, -34), (-70, 96), (-44, 110), (24, 20), (24, -34)], 110, 116, BLACK),
              block(-70, 24, -38, -32, -116, 116, BLACK), block(-74, -68, -36, 98, -116, 116, BLACK), drum(16, -126, 126, STEEL, (-20, 40, 0), n=6)]
    keys = [rbox(-20, 22, -96, 96, -50, 50, 12, BLACK), *[block(21, 26, y - 17, y + 17, z - 19, z + 19, (0.50, 0.52, 0.54), 1) for y in (-66, -22, 22, 66) for z in (-22, 22)]]
    put("display", *rack, *arm, join(*screen).turn((0, 0, 1), 14).turn((0, 1, 0), -22).move(wrist[0] + 10, wrist[1] + 66, wrist[2]), join(*keys).turn((0, 0, 1), 26).turn((0, 1, 0), -22).move(wrist[0] + 64, wrist[1] - 66, wrist[2] + 62), bar(wrist + (0, 8, 0), wrist + (54, -40, 50), 26, 22, BLACK),
        tube([(-330, 1180, -494), (-290, 1130, -484), elbow + (10, 60, 10), wrist + (-20, 40, 0)], 6, BLACK, 30, 8))
else:
    rack += [join(*sw).turn((0, 0, 1), 24).move(wrist[0] + 6, wrist[1] + 34, wrist[2])]
iso = [polyz([(-742, 838), (-742, 886), (-292, 886), (-292, 838), (-470, 838), (-470, 806), (-640, 806), (-640, 838)], -482, -476, BLACK, 5), rbox(-640, -500, 764, 884, -474, -388, 10, BLACK, "|Z"), block(-646, -494, 872, 884, -476, -384, DARK, 3)]
tools = [rbox(-690, -350, 712, 772, -474, -340, 14, BLACK, "|Y"), rbox(-696, -344, 770, 790, -480, -334, 14, DARK, "|Y"), *[block(x - 16, x + 16, 744, 782, -340, -330, BLACK, 2) for x in (-610, -430)]]
if NEW:      # 신모델 책에서는 아이솔레이터(배터리 스위치)가 일반형에도 있고, 공구박스는 G형에만 있다
    put("battery", *iso)
    put("autobox", *tools)
else:
    put("autobox", *rack, *iso, *tools)

put("mirror", tube([(-700, 1420, -520), (-742, 1440, -560), (-750, 1760, -590)], 8, BLACK, 40, 8), rbox(-772, -748, 1690, 1850, -660, -540, 12, BLACK, "|X"), block(-746, -744, 1700, 1840, -650, -550, LAMP))
put("cmarker", tube([(-826, 700, 60), (-838, 760, 60), (-930, 1330, 60)], 7, BLACK, 60, 8), spin([(0, -6), (9, 0), (15, 40), (13, 190), (0, 204)], BLACK if NEW else YELLOW, (-930, 1322, 60), (-0.16, 1, 0), 14))
put("smarker", both(tube([(-700, 900, 520), (-716, 902, 620), (-742, 902, 1010)], 9, BLACK, 40, 8), tube([(-742, 906, 1006), (-742, 470, 1006)], 5, YELLOW, 0, 8), spin([(0, -22), (15, -16), (22, 0), (15, 16), (0, 22)], YELLOW, (-742, 456, 1006), (0, 1, 0), 14, True), block(-720, -680, 880, 924, 512, 540, FRAME, 4)))

# ══ 엔진 · 냉각 ════════════════════════════════════════════════════
EX, EY = -390.0, 650.0       # 크랭크축. 플라이휠이 왼쪽(z+), 라디에이터가 오른쪽
CAST, MANI, PIPE = (0.72, 0.73, 0.71), (0.47, 0.41, 0.37), (0.56, 0.56, 0.55)
eng = [rbox(EX - 136, EX + 134, 640, 852, -160, 176, 10, IRON), rbox(EX - 124, EX + 124, 850, 912, -160, 172, 8, DARK), rbox(EX - 80, EX + 60, 910, 966, -146, 160, 20, IRON)]
eng += [rbox(EX - 126, EX + 124, 596, 642, -152, 168, 12, DARK), rbox(EX - 116, EX + 114, 536, 600, -120, 60, 16, DARK), drum(13, 526, 538, GOLD, (EX - 60, 0, -30), (0, 1, 0), 6)]     # 오일 팬과 드레인
eng += [block(EX + 133, EX + 139, 672, 830, -150 + 106 * k, -56 + 106 * k, DARK, 2) for k in range(3)] + [block(EX - 141, EX - 135, 660, 742, -146 + 106 * k, -54 + 106 * k, DARK, 2) for k in range(3)]
eng += [drum(23, 964, 986, ORANGE, (EX - 12, 0, -98), (0, 1, 0), 10, 5), drum(27, 960, 972, DARK, (EX - 12, 0, -98), (0, 1, 0), 16), block(EX - 46, EX + 26, 965, 969, 30, 128, GREY, 1), drum(20, 0, 22, ORANGE, (EX + 134, 700, -112), (1, 0, 0), 10, 4)]
# 앞쪽: 배기다기관, 시동모터, 발전기
eng += [tube([(EX - 164, 802, -122), (EX - 164, 802, 118)], 25, MANI, 0, 14)] + [tube([(EX - 120, 806, z), (EX - 168, 802, z)], 20, MANI, 0, 10) for z in (-104, 0, 100)] + [rbox(EX - 204, EX - 192, 764, 840, -18, 58, 8, MANI, "|X"), tube([(EX - 160, 802, 20), (EX - 194, 802, 20)], 24, MANI, 0, 12)]
eng += [drum(37, 40, 150, CAST, (EX - 176, 640, 0), c=6), drum(30, 28, 42, DARK, (EX - 176, 640, 0), c=3), drum(20, 62, 146, CAST, (EX - 188, 694, 0), c=4), drum(6, 48, 64, GOLD, (EX - 188, 694, 0), n=8), rbox(EX - 222, EX - 130, 592, 688, 148, 170, 12, CAST), drum(26, 168, 190, CAST, (EX - 160, 648, 0), c=6)]
eng += [drum(47, -146, -56, CAST, (EX - 166, 862, 0), c=9), *[drum(48, z, z + 7, BLACK, (EX - 166, 862, 0), n=24) for z in (-132, -78)], drum(33, -186, -170, DARK, (EX - 166, 862, 0), c=2), drum(12, -186, -144, STEEL, (EX - 166, 862, 0), n=10)]
# 뒤쪽: 분사펌프와 분사관 셋
eng += [rbox(EX + 132, EX + 182, 684, 794, -72, 78, 8, DARK), rbox(EX + 140, EX + 176, 640, 690, -40, 40, 6, IRON)]
for k in range(3):
    z = -100 + 104 * k
    eng += [drum(12, 900, 944, STEEL, (EX + 84, 0, z), (0, 1, 0), 10), drum(9, 792, 816, STEEL, (EX + 158, 0, z * 0.42), (0, 1, 0), 8), tube([(EX + 158, 812, z * 0.42), (EX + 164, 866, z * 0.42), (EX + 130, 960, z), (EX + 84, 938, z)], 4.5, STEEL, 36, 6)]
eng += [drum(34, -196, -156, CASE, (EX - 50, 872, 0), c=5), rbox(EX - 88, EX - 24, 872, 920, -190, -150, 8, CASE)]          # 온도조절기
# 플라이휠과 링기어
eng += [polyz([(EX - 214, 590), (EX - 214, 694), (EX - 128, 838), (EX + 128, 838), (EX + 146, 780), (EX + 146, 600), (EX + 90, 566), (EX - 90, 566)], 176, 184, CASE, 14), drum(110, 188, 250, DARK, (EX, EY, 0), n=36, c=6), drum(121, 200, 222, MANI, (EX, EY, 0), n=40)]
for a in np.radians(np.arange(0, 360, 8)):
    d = np.array([math.cos(a), math.sin(a), 0])
    eng.append(bar(np.array([EX, EY, 211]) + d * 118, np.array([EX, EY, 211]) + d * 129, 20, 9, MANI, (0, 0, 1)))
eng += [rbox(EX - 78, EX + 106, 806, 852, 176, 232, 12, BLACK)] + [block(EX - 58 + 46 * k, EX - 52 + 46 * k, 850, 859, 184, 226, BLACK) for k in range(4)]
eng += [both(rbox(EX - 100, EX + 90, 588, 636, 178, 184, 5, FRAME)), *[drum(25, 504, 534, RUBBER, (x, 0, z), (0, 1, 0), 16, 4) for x in (EX - 160, EX + 170) for z in (-150, 196)], *[polyz([(x - 26, 534), (x + 26, 534), (EX + s * 120, 600), (EX + s * 90, 600)], z - 22, z + 22, FRAME) for x, s in ((EX - 160, -1), (EX + 170, 1)) for z in (-150, 196)]]
put("engine", *eng)

AX, AY = -222, 1036
clip = [tube([(AX + c * 60, AY + d * 60, 96), (AX + c * 82, AY + d * 82, 116), (AX + c * 74, AY + d * 74, 142), (AX + c * 58, AY + d * 58, 134)], 3, STEEL, 10, 6) for c, d in ((0.94, -0.34), (-0.94, -0.34))]
star = [bar((AX, AY, 163), (AX + 40 * math.cos(a), AY + 40 * math.sin(a), 163), 5, 6, DARK, (0, 0, 1)) for a in np.radians(np.arange(0, 360, 60))]
put("aircleaner", drum(66, -110, 100, BLACK, (AX, AY, 0), c=10), *[ringed(66, 3, BLACK, (AX, AY, z), (0, 0, 1), 24, 6) for z in (-60, -30, 0, 30)], spin([(68, 92), (72, 96), (72, 118), (64, 128), (62, 146), (50, 160), (0, 160)], DARK, (AX, AY, 0), (0, 0, 1), 28), *clip, *star,
    hose([(AX, 1036, -100), (-236, 1036, -140), (-320, 1000, -168), (-400, 940, -186)], 27, BLACK, 20, 12, 24), hose([(AX + 48, 1010, -40), (-140, 980, -40), (-170, 900, -50), (-262, 870, -50)], 25, BLACK, 20, 12, 22), drum(30, 0, 6, STEEL, (-206, 885, -50), (1, 0.4, 0), 16))

FX, FY, X0, X1 = EX + 34, 800, -478, -202        # 냉각팬 가운데, 라디에이터 앞뒤 끝
fan = [drum(40, -200, -172, GREY, (FX, FY, 0), c=4), drum(14, -204, -160, STEEL, (FX, FY, 0), n=12)]
for k in range(7):
    a = math.radians(360 / 7 * k)
    q = np.array([[math.cos(a + d) * r, math.sin(a + d) * r, z] for r, d, z in ((34, -0.32, -8), (126, -0.16, -12), (126, 0.20, 14), (34, 0.32, 10))])
    n = np.cross(q[1] - q[0], q[2] - q[0]); n /= np.linalg.norm(n)
    blade = Raw(q, np.tile(n, (4, 1)), GREY, [(0, 1, 2), (0, 2, 3)])
    fan += [blade.move(FX, FY, -186), Raw(blade.p + (FX, FY, -186), -blade.n, GREY, blade.t[:, ::-1])]
rad = [block(X0 + 10, X1 - 10, 640, 952, -234, -210, DARK, 2), block(X0, X1, 950, 984, -238, -206, BLACK, 5), block(X0, X1, 612, 642, -238, -206, BLACK, 5), drum(21, 982, 1002, STEEL, (FX, 0, -222), (0, 1, 0), 18, 4), drum(26, 990, 998, STEEL, (FX, 0, -222), (0, 1, 0), 18, 2)]
rad += [block(X0 + 12, X1 - 12, 648 + 13 * k, 650 + 13 * k, -236, -234, STEEL) for k in range(23)]
shroud = S.soft(S.box(X0 - 4, X1 + 4, 606, 990, -207, -150), None, 14).cut(S.box(X0 + 10, X1 - 10, 622, 974, -210, -172)).cut(hole((FX, FY, -220), 134, (0, 0, 1), 80))
rad += [cad(shroud, BLACK, 1.2, 0.45), ringed(136, 5, BLACK, (FX, FY, -150), (0, 0, 1), 32, 6), block(X0 + 40, X0 + 120, 989, 992, -200, -162, (0.92, 0.92, 0.88)), *[drum(8, -150, -142, GOLD, (x, y, 0), n=6) for x in (X0 + 14, X1 - 14) for y in (640, 956)]]
rad += [hose([(X0 + 40, 976, -208), (X0 + 20, 1000, -170), (EX - 60, 960, -166), (EX - 56, 918, -170)], 17, BLACK, 16, 10, 18), hose([(X1 - 30, 626, -208), (X1 + 10, 616, -170), (X1 - 20, 660, -130), (EX + 130, 700, -140)], 17, BLACK, 16, 10, 18)]
put("radiator", *rad, *fan)


def squash(r, at, ky, kz):
    """둥근 것을 납작하게."""
    k = np.array([1, ky, kz]); n = r.n / k
    return Raw(r.p * k + at, n / np.linalg.norm(n, axis=1, keepdims=True), r.c, r.t)


MX0, MX1, MY, MZZ = -606, -352, 590, 418          # 소음기: 앞 왼쪽 틀 밑
can = spin([(0, MX0), (52, MX0), (62, MX0 + 8), (62, MX0 + 78), (65, MX0 + 81), (65, MX0 + 87), (62, MX0 + 90), (62, MX1 - 90), (65, MX1 - 87), (65, MX1 - 81), (62, MX1 - 78), (62, MX1 - 8), (52, MX1), (0, MX1)], STEEL, (0, 0, 0), (1, 0, 0), 30)
PX = EX - 262                                      # 배기관이 내려가 가로지르는 자리
shade = [polyy([(MX0 + 6, MZZ + a), (MX0 + 6, MZZ + b), (MX1 - 6, MZZ + b), (MX1 - 6, MZZ + a)], 652, 656, GREY) for a, b in ((-34, 34),)] + [bar(((MX0 + MX1) / 2, 654, MZZ + s * 34), ((MX0 + MX1) / 2, 628, MZZ + s * 74), 4, MX1 - MX0 - 12, GREY, (1, 0, 0)) for s in (1, -1)]
put("muffler", squash(can, (0, MY, MZZ), 0.78, 1.08), tube([(EX - 206, 802, 20), (PX, 802, 20), (PX, MY, 40), (PX, MY, 122)], 21, PIPE, 52, 12), hose([(PX, MY, 118), (PX, MY, 200), (PX, MY, 292)], 25, GREY, 13, 14, 60), tube([(PX, MY, 288), (PX, MY, MZZ), (MX0 + 6, MY, MZZ)], 21, PIPE, 44, 12), rbox(EX - 212, EX - 204, 764, 840, -18, 58, 8, STEEL, "|X"),
    drum(33, MX0 - 16, MX0 - 2, STEEL, (0, MY, MZZ), (1, 0, 0), 18, 2), tube([(MX1 - 8, MY - 8, MZZ), (MX1 + 34, MY - 8, MZZ), (MX1 + 62, MY - 56, MZZ + 6)], 17, PIPE, 24, 12), *shade, *[drum(8, 648, 672, GOLD, (x, 0, MZZ), (0, 1, 0), 6) for x in (-604 + 30, -466)])

P1, P2, ZP = np.array([EX, EY]), np.array([42.0 + DROP[0], 763.0 + DROP[1]]), 286.0      # 엔진, 무단변속기(H.S.T.)의 들어오는 축


def pulley(c, r, z):
    return spin([(0, z - 20), (r, z - 20), (r, z - 14), (r - 13, z - 3), (r - 13, z + 3), (r, z + 14), (r, z + 20), (r - 16, z + 20), (r - 20, z + 6), (26, z + 6), (26, z + 22), (0, z + 22)], DARK, (*c, 0), (0, 0, 1), 32)


def wrap(wheels, z, w, t, cogs=0):
    """풀리들을 감는 벨트. 시계 반대로 도는 차례대로 (가운데, 반지름), 등으로 누르는 풀리는 반지름을 음수로. cogs면 안쪽에 그 간격으로 이를 낸다."""
    touch = []
    for (a, ra), (b, rb) in zip(wheels, wheels[1:] + wheels[:1]):
        d = b - a; L = np.linalg.norm(d); base = math.atan2(d[1], d[0]); k = math.acos((ra - rb) / L)
        n = np.array([math.cos(base - k), math.sin(base - k)]); touch.append((n, a + n * ra, b + n * rb))
    pts = []
    for i, (c, r) in enumerate(wheels):
        a0, a1 = math.atan2(*touch[i - 1][0][::-1]), math.atan2(*touch[i][0][::-1])
        turn = (a1 - a0) % (2 * math.pi) if r > 0 else -((a0 - a1) % (2 * math.pi))
        pts += [c + np.array([math.cos(a0 + turn * q), math.sin(a0 + turn * q)]) * r for q in np.linspace(0, 1, max(3, int(abs(turn) / 0.26) + 2))]
    out = [bar((*p, z), (*q, z), w, t, RUBBER, (0, 0, 1)) for p, q in zip(pts, pts[1:] + pts[:1]) if np.linalg.norm(q - p) > 0.5]
    if cogs:
        for _, p, q in touch:
            m = int(np.linalg.norm(q - p) // cogs); d = (q - p) / np.linalg.norm(q - p); inw = np.array([-d[1], d[0]])
            out += [bar((*(p + d * cogs * (j + 0.2) + inw * 7), z), (*(p + d * cogs * (j + 0.75) + inw * 7), z), 8, t * 0.7, RUBBER, (0, 0, 1)) for j in range(m)]
    return join(out)


TP = np.array([-232.0, 598.0])                     # 장력 풀리: 아래쪽 벨트를 밖에서 눌러 올린다
fanb = [drum(40, ZP + 24, ZP + 34, BLACK, (*P2, 0), n=28, c=2), polyz([(P2[0] + 24 * math.cos(a), P2[1] + 24 * math.sin(a)) for a in np.radians([80, 200, 320])], ZP + 34, ZP + 38, CREAM, 7), *[drum(6, ZP + 38, ZP + 44, GOLD, (P2[0] + 15 * math.cos(a), P2[1] + 15 * math.sin(a), 0), n=6) for a in np.radians([80, 200, 320])]]
for k in range(11):
    a = 2 * math.pi * k / 11
    c, d, t = np.array([*P2, ZP + 29]), np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
    fanb.append(cage([c + d * 36 - t * 7 + (0, 0, -7), c + d * 36 + t * 7 + (0, 0, 7), c + d * 66 + t * 14 + (0, 0, 10), c + d * 66 - t * 14 + (0, 0, -10)], np.cross(d, t) * 3, BLACK))
put("belt", pulley(P1, 76, ZP), pulley(P2, 62, ZP), wrap([(P1, 73), (TP, -30), (P2, 60)], ZP, 12, 24, 17), drum(28, ZP - 16, ZP + 16, DARK, (*TP, 0), c=4), drum(13, ZP - 30, ZP + 24, STEEL, (*TP, 0), n=12), polyz([(-246, 590), (-222, 594), (-250, 530), (-300, 512), (-306, 532)], ZP - 32, ZP - 24, FRAME, 6), drum(15, ZP - 62, ZP - 20, FRAME, (-294, 526, 0), n=14),
    tube([(-232, 598, ZP - 30), (-226, 640, ZP - 36)], 4, STEEL, 0, 8), sweep(np.array([(-226 + 10 * math.cos(k * 0.9) + 0.18 * k, 640 + 2.2 * k, ZP - 36 + 10 * math.sin(k * 0.9)) for k in range(44)]), 2.6, GOLD, 5), tube([(-218, 736, ZP - 36), (-214, 830, ZP - 40)], 4, STEEL, 0, 8), *fanb)

# ══ 연료 · 전장 ════════════════════════════════════════════════════
tk = cq.Workplane("XZ").polyline([(400, -170), (430, -205), (760, -205), (810, -150), (810, 260), (770, 300), (430, 300), (400, 260)]).close().extrude(-300).translate((0, 500, 0))
tk = tk.cut(S.box(380, 560, 700, 820, -220, 60)).cut(S.box(380, 830, 480, 668, -220, 75)).cut(S.box(690, 830, 480, 740, -62, 75))
put("tank", cad(S.soft(tk, None, 24), BLACK, 1.2, 0.5), drum(48, 780, 836, BLACK, (640, 0, 90), (0, 1, 0), c=4), spin([(0, 834), (56, 834), (60, 842), (60, 868), (50, 878), (0, 880)], RED, (640, 0, 90), (0, 1, 0), 24), drum(34, 698, 710, DARK, (480, 0, -80), (0, 1, 0), c=2),
    spin([(48, 806), (84, 822), (84, 828), (48, 814)], DARK, (640, 0, 90), (0, 1, 0), 24))
CUP, BRAID = (0.72, 0.78, 0.80), (0.46, 0.45, 0.43)


def strainer(x, y, z, cup=CUP):
    """연료 필터: 비치는 컵, 죄는 링, 머리와 꼭지 레버. y는 컵 바닥."""
    return [spin([(0, y), (24, y), (29, y + 8), (31, y + 78), (0, y + 78)], cup, (x, 0, z), (0, 1, 0), 20), drum(36, y + 74, y + 92, CASE, (x, 0, z), (0, 1, 0), 20, 3), drum(27, y + 92, y + 112, CASE, (x, 0, z), (0, 1, 0), 18, 4), rbox(x - 18, x + 18, y + 104, y + 134, z - 24, z + 24, 6, CASE), drum(9, 0, 46, CASE, (x + 8, y + 118, z), (1, 0, 0), 10), bar((x + 50, y + 122, z), (x + 54, y + 84, z), 16, 7, CASE, (0, 0, 1))]


put("fuelline", *strainer(-104, 858, 186), *strainer(350, 552, 368), drum(24, 566, 632, BLACK, (268, 0, 368), (0, 1, 0), c=6), rbox(244, 292, 628, 652, 342, 394, 5, CASE), block(230, 384, 684, 690, 340, 398, FRAME), block(230, 236, 640, 690, 340, 398, FRAME),
    tube([(400, 560, 300), (384, 524, 340), (350, 540, 366)], 7, BRAID, 30, 8), tube([(268, 652, 368), (200, 672, 384), (0, 672, 384), (-150, 720, 250), (-140, 900, 214), (-104, 984, 196)], 8, BRAID, 50, 8), tube([(-104, 984, 176), (-160, 1000, 176), (-196, 960, 170), (-196, 830, 130), (EX + 160, 760, 80)], 8, BRAID, 44, 8))
put("battery", rbox(-756, -520, 508, 690, -452, -324, 6, (0.90, 0.90, 0.88), "|Y"), rbox(-758, -518, 686, 706, -454, -322, 6, BLACK, "|Y"), drum(11, 704, 722, RED, (-560, 0, -350), (0, 1, 0), 14), drum(11, 704, 722, BLACK, (-716, 0, -350), (0, 1, 0), 14),
    block(-660, -616, 706, 710, -456, -320, DARK), block(-660, -616, 530, 710, -458, -454, DARK), block(-770, -506, 494, 508, -464, -312, FRAME, 3))
wire = [sweep(curve(p, 26), 10, BLACK, 8) for p in ([(-160, 800, -120), (-140, 730, -170), (60, 712, -170), (330, 730, -170), (620, 770, -170), (1000, 790, -170), (1180, 780, -120)], [(-160, 960, -60), (-150, 1020, 30), (-60, 1070, 90)], [(-160, 800, -120), (-230, 730, -220), (-520, 706, -250), (-600, 720, -330)])]
put("relay", rbox(-196, -148, 860, 970, -170, -20, 8, BLACK), block(-200, -196, 872, 958, -160, -30, GREY), rbox(-196, -150, 780, 840, -150, -40, 6, DARK), *wire)
put("controller", rbox(700, 860, 640, 736, -560, -520, 8, BLACK), block(712, 848, 652, 724, -563, -560, GREY), rbox(560, 680, 646, 728, -556, -520, 8, BLACK), polyz([(690, 744), (870, 744), (870, 700), (690, 700)], -514, -508, FRAME), block(700, 860, 736, 742, -566, -508, FRAME), rbox(940, 1000, 790, 830, -90, -30, 6, BLACK))

# ══ 미션 · 유압 ════════════════════════════════════════════════════
# 모양과 자리는 cases.py (사진·도면으로 맞춘 것). 무단변속기는 왼쪽 위, 유압펌프는 오른쪽 앞 위, 컨트롤밸브는 뒤 위, 조향은 앞을 위에서 아래로
put("mission", case("mission"))
put("hst", case("hst"))
put("pump", case("pump"), tube([(-68, 742, -188), (-68, 790 - 60, -230), (60, 716, -236), (262, 740, -120), (244, 716, 14)], 8, BLACK, 30, 8), tube([(-20, 736, -194), (-20, 744, -236), (-130, 730, -226), (-190, 726, -60), (-160, 716, 18)], 8, BLACK, 36, 8))
put("valve", case("valve"))
ARM, TIP = 540.0 + DROP[1], [(-156 + DROP[0], 6 + 60 * s) for s in (1, -1)]      # 피트먼암의 높이와 두 끝
ball = [(0, -18), (16, -12), (16, 12), (0, 18)]
tie = [tube([(TIP[0][0], ARM + 16, 66), (TIP[0][0] + 16, ARM + 26, 160), (-122, 556, 528)], 11, STEEL, 40, 10), spin([(0, -20), (17, -14), (17, 14), (0, 20)], GOLD, (-122, 552, 534), (0, 1, 0), 14), spin(ball, GOLD, (TIP[0][0], ARM + 16, 66), (0, 1, 0), 14)]
put("steer", case("steer"), join(*tie), join(tube([(TIP[1][0], ARM + 16, -54), (TIP[1][0] + 16, ARM + 26, -160), (-122, 556, -528)], 11, STEEL, 40, 10), spin([(0, -20), (17, -14), (17, 14), (0, 20)], GOLD, (-122, 552, -534), (0, 1, 0), 14), spin(ball, GOLD, (TIP[1][0], ARM + 16, -54), (0, 1, 0), 14)))
put("shift", bar((144, 756, 95), (144, 762, 172), 26, 7, STEEL, (0, 1, 0)), drum(15, 742, 770, STEEL, (144, 0, 95), (0, 1, 0), 14), bar((144, 762, 166), (-60, 770, 206), 9, 9, STEEL), bar((-13, 756, 214), (-120, 768, 228), 22, 6, STEEL, (0, 1, 0)), tube([(-120, 768, 228), (-150, 790, 236), (-70, 860, 252)], 6, STEEL, 24, 8))

# ══ 앞차축 · 앞바퀴 (자세한 모형의 겉모양) ═══════════════════════════
AXLE_Y = -205.0      # 앞차축 모형에서 바퀴 축의 높이
# 기계 무게로 스프링이 눌려 바퀴 쪽이 LIFT만큼 올라온 자세. 미션의 관 자리가 왼쪽은 215, 오른쪽은 -163이라 안쪽 관의 길이가 좌우로 다르다 (Fig.48의 두 케이스)
LIFT, HORN = 90.0, (121 + DROP[0], 639 + DROP[1])
leg = [put_at(*HORN, s * 507, s < 0, -8.4) for s in (1, -1)]
gearcase, knuckle = fine("front_axle", ["47-2"], 2.0, 0.8).move(0, -111, 0), fine("front_axle", ["47-5", "47-3", "47-4", "51-1"], 2.0, 0.8).move(0, LIFT - 111, 0)
post = [spin([(0, 60), (36, 60), (36, 72), (27.5, 76), (27.5, 214), (0, 214)], STEEL, (0, 0, 0), (0, 1, 0), 24), spin([(0, 214), (38, 214), (38, 226), (0, 226)], FRAME, (0, 0, 0), (0, 1, 0), 24), bar((0, 220, 0), (4, 214, -86), 44, 12, FRAME, (0, 1, 0))]
for i, reach in enumerate((507 - 215, 507 - 163)):
    p = gearcase.p.copy()
    p[:, 2] += np.interp(p[:, 2], [-400, -205, -94, 400], [231 - reach, 231 - reach, 0, 0])
    put("front", skin(join(Raw(p, gearcase.n, gearcase.c, gearcase.t), knuckle, *post)), at=[leg[i]])
disc = [spin([(0, 0), (60, 0), (66, 4), (226, 8), (232, 4), (232, 0), (0, -2)], WHITE if NEW else (0.93, 0.80, 0.16) if SIX else DISC, (0, AXLE_Y, 133), (0, 0, 1), 36)] + [drum(9, 8, 11, BLACK, (150 * math.cos(a), AXLE_Y + 150 * math.sin(a), 130), n=12) for a in np.radians([90, 210, 330])]
put("fwheel", fine("front_axle", ["63-1"], 1.6, 0.68).move(0, LIFT - 111, 0), join(disc).move(0, LIFT - 111, 0), at=leg)

# ══ 뒤차축 · 뒷바퀴 ════════════════════════════════════════════════
RX, RY = 1200.0, 475.0
put("rear", case("rear"))
# 조향 암의 두 끝에서 뒤차축 밑의 사이드클러치 암으로 가는 긴 막대 (사진에서 z -54, 바닥에서 440쯤)
sc = [tube([(TIP[0][0] + 20, ARM - 8, 0), (400, ARM - 14, 0), (985, ARM - 26, 0)], 9, FRAME, 900, 10), bar((985, ARM - 26, 0), (1010, ARM - 28, 0), 24, 20, STEEL, (0, 1, 0)), bar((1006, ARM - 28, 0), (1052, 478, 6), 30, 9, STEEL, (0, 1, 0)), drum(13, ARM - 44, ARM - 10, STEEL, (1006, 0, 0), (0, 1, 0), 12), spin(ball, GOLD, (TIP[0][0], ARM - 8, 0), (0, 1, 0), 14), drum(16, 440, 500, IRON, (1056, 0, 8), (0, 1, 0), 14)]
put("sideclutch", join(*sc).move(0, 0, 66), join(*sc).move(0, 0, -54), both(bar((1012, 588, 60), (1012, 640, 100), 24, 8, STEEL, (1, 0, 0)), tube([(1012, 640, 100), (620, 690, 200), (120, 742, 246)], 5, STEEL, 80, 8)))
put("rshaft", fine("shafts", ["32-2", "32-6", "54-1", "54-2", "54-2b", "54-4", "54-4b", "54-5", "54-5b", "55-1", "55-8"], 0.5, 0.75).move(*DROP))      # 왼쪽 아래: 미션 → 뒤차축
wh = [spin([(392, -24), (430, -24), (438, -14), (438, 14), (430, 24), (392, 24), (398, 0), (392, -24)], RUBBER, n=48), drum(34, -46, 40, IRON, c=4)]
star = [(math.cos(a) * r, math.sin(a) * r) for k in range(6) for a, r in ((math.radians(60 * k - 30), 62), (math.radians(60 * k - 9), 128), (math.radians(60 * k + 9), 128))]
wh += [polyz(star, 10, 24, IRON, 5)]
for k in range(6):
    a = math.radians(60 * k)
    d = np.array([math.cos(a), math.sin(a), 0])
    wh += [tube([d * 60 + (0, 0, 4), d * 398 + (0, 0, 0)], 14, IRON, 0, 10)]
for k in range(18):
    a, s = math.radians(20 * k), 1 if k % 2 else -1
    d, t = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
    wh.append(bar(d * 424 - t * 16 + (0, 0, -s * 14), d * 458 + t * 22 + (0, 0, s * 62), 60, 24, RUBBER, d))
    wh.append(bar(d * 420 + t * 26 + (0, 0, s * 12), d * 440 + t * 58 + (0, 0, -s * 44), 34, 22, RUBBER, d))
put("rwheel", *wh, at=[put_at(RX, RY, s * 615, s < 0) for s in (1, -1)])

# ══ 승강 · 링크 · PTO ══════════════════════════════════════════════
B = np.array([1217.0 + DROP[0], 945.0 + DROP[1], 0.0])      # 막대 끝이 물리는 자리
put("liftcyl", case("liftcyl"), tube([(774, 625, 14), (740, 640, 60), (500, 650, 70), (300, 662, 30)], 8, BLACK, 60, 8))
lw = [bar((1330, 505, 122), (1900, 356, 92), 40, 66, FRAME), bar((1330, 505, 122), (B[0] + 6, B[1], 40), 26, 54, FRAME, (1, 0.5, 0)), drum(26, 24, 52, FRAME, (*B[:2], 0), c=3), drum(34, 96, 148, FRAME, (1330, 505, 0), c=3), drum(30, 66, 122, FRAME, (1900, 356, 0), c=3)]
put("links", both(*lw), bar((1590, 437, -110), (1590, 437, 110), 34, 44, FRAME), bar((1450, 473, -112), (1450, 473, 112), 34, 40, FRAME), both(bar((1196, 742, 96), (1420, 760, 16), 24, 30, FRAME)), bar((1400, 758, 0), (1862, 792, 0), 34, 40, FRAME), drum(20, -112, 112, STEEL, (1196, 742, 0), n=16), drum(16, -60, 60, STEEL, (1866, 792, 0), n=16))
ht = [polyz([(1840, 330), (1838, 700), (1846, 830), (1888, 830), (1896, 700), (1934, 560), (1934, 340), (1900, 320)], -46, 46, FRAME, 10), both(bar((1870, 800, 50), (1880, 430, 70), 60, 12, FRAME, (1, 0, 0)))]
ht += [polyz([(1950, 300), (1946, 640), (1930, 800), (1960, 806), (1996, 640), (2020, 420), (2010, 300)], -40, 40, IRON, 8), rbox(1936, 2016, 600, 700, -62, 62, 6, IRON), drum(52, 1930, 2060, FRAME, (0, 338, 0), (1, 0, 0), c=4), polyz([(2050, 262), (2050, 372), (2100, 372), (2136, 300), (2136, 262)], -120, 120, FRAME, 6)]
put("hitch", *ht)
# P.T.O. 케이스는 뒤차축 케이스의 오른쪽 앞 위에 있다 (앞 반쪽은 shafts.py의 것, 뒤 반쪽은 같은 윤곽)
CX, CY, CZ = 1016.5 + DROP[0], 757.0 + DROP[1], -167.0      # 앞뒤 반쪽이 만나는 자리와 들어오는 축
put("pto", fine("shafts", ["64-3"], 1.2, 0.6, CASE).move(*DROP), case("pto_back"), bar((CX - 138, CY + 46, CZ - 2), (CX - 138, CY + 116, CZ + 66), 9, 26, STEEL, (1, 0, 0)), tube([(CX - 138, CY + 114, CZ + 66), (740, 796, -84), (690, 800, -70)], 6, STEEL, 20, 8), rbox(596, 694, 774, 830, -104, -38, 8, BLACK), block(600, 690, 768, 775, -120, -20, FRAME, 2))      # 식부클러치를 당기는 모터


def line(p, q, t):
    return p + (q - p) * t


def ujoint(p, d):
    """십자조인트: 앞 갈래는 +x로 온 축에, 뒤 갈래는 d 방향으로 가는 축에 붙는다."""
    v = np.array(d, float) / np.linalg.norm(d)
    lean = lambda w: w.rotate((0, 0, 0), (0, 0, 1), math.degrees(math.atan2(v[1], math.hypot(v[0], v[2])))).rotate((0, 0, 0), (0, 1, 0), math.degrees(math.atan2(-v[2], v[0])))
    return join(*[cad(w, c, 0.9, 0.8) for w, c in ((S.yoke(70, 0, 16), IRON), (S.caps(), STEEL), (lean(S.quarter(S.back(S.yoke(56, 0, 17)))), IRON), (lean(S.quarter(S.caps())), STEEL))]).move(*p)


# 오른쪽: 미션 → P.T.O. 케이스(앞 식부구동축) → 식부부(뒤 식부구동축, 가운데 신축되는 곳에 부츠)
k1, k2 = np.array([CX + 150, CY, CZ]), np.array([2050.0, 372, 0])
put("ptoshaft", fine("shafts", ["35-2", "35-6", "67-2", "67-2b", "67-2c", "67-1", "64-15", "64-28"], 0.5, 0.75).move(*DROP), drum(15, CX + 66, CX + 96, STEEL, (0, CY, CZ), (1, 0, 0), n=16), ujoint(k1, k2 - k1), sweep([line(k1, k2, 0.06), line(k1, k2, 0.94)], 14, STEEL, 14),
    ujoint((0, 0, 0), (1, 0, 0)).turn((0, 0, 1), math.degrees(math.atan2(k2[1] - k1[1], k2[0] - k1[0]))).move(*k2), hose([line(k1, k2, 0.16), line(k1, k2, 0.27), line(k1, k2, 0.38)], 29, BLACK, 18, 14, 14))

# ══ 식부부 ═════════════════════════════════════════════════════════
PX, PY = 2480.0, 232.0
ROWS = [900 - D - 600 * i for i in range(S.N // 2)]
arms = fine("planting", ["111-33", "111-42", "111-44", "111-34", "111-37"], 2.5, 1.0)
ro = fine("planting", ["111-5", "111-4"], 2.5, 1.0)
put("rotor", skin(join(fine("planting", ["102-10", "102-12", "102-3", "102-3b", "102-8"], 2.5, 1.0), both(ro, arms, arms.move(0, -160, 0)))), at=[put_at(PX, PY, z) for z in ROWS])
put("beam", fine("planting", ["w-frame"], 1.4, 0.6, ALU).move(PX, PY, 0), both(block(PX - 330, PX - 250, 150, 190, 960 - D, 1000 - D, FRAME)))
CC = 74.0 if SIX else 0.0      # 6조는 가운데에도 베벨케이스가 있어서 센터케이스가 그 왼쪽에 붙는다
put("center", join(fine("planting", ["w-center"], 1.4, 0.6, CASE).move(PX, PY, 0), drum(22, 372, 400, YELLOW, (PX - 262, 0, 24), (0, 1, 0), 16, 4)).move(0, 0, CC))
sh = fine("planting", ["w-shafts"], 1.4, 0.6).move(PX, PY, 0)
put("pshafts", sh, *[hose([(PX - 272, PY, s * a), (PX - 272, PY, s * (a + b) / 2), (PX - 272, PY, s * b)], 27, BLACK, 18, 14, 16) for s in (1, -1) for a, b in (((150, 300), (330, 480)) if SIX else ((92, 208), (470, 730)))])
put("floats", fine("planting", ["w-floats"], 1.4, 0.6, (0.88, 0.89, 0.88) if NEW else None).move(PX, PY + 4, 0), both(*[tube([(PX - 160, 120, z), (PX - 220, 190, z)], 9, STEEL, 0, 8) for z in ((0, 560, 640) if SIX else (0, 560, 640, 1010))]), tube([(PX - 226, 196, D - 1120), (PX - 226, 196, 1120 - D)], 15, FRAME, 0))


def comb(z0, z1, r0, r1, color, fins=6, pitch=26):
    """정지로터: 톱니 날개가 둘러선 원통."""
    m = max(1, round((z1 - z0) / pitch)); p = (z1 - z0) / m; out = []
    for f in range(fins):
        a = 2 * math.pi * f / fins
        d, t = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        for s in (1, -1):
            v, q = [], []
            for i in range(m):
                b = len(v); z = z0 + i * p
                v += [d * r0 + (0, 0, z), d * r0 + (0, 0, z + p), d * (r1 - 12) + (0, 0, z + p), d * (r1 - 12) + (0, 0, z), d * r1 + (0, 0, z + p * 0.3), d * r1 + (0, 0, z + p * 0.7)]
                q += [(b, b + 1, b + 2), (b, b + 2, b + 3), (b + 3, b + 2, b + 5), (b + 3, b + 5, b + 4)]
            v = np.array(v) + t * s * 2.5
            q = np.array(q)
            n = np.cross(v[q[0][1]] - v[q[0][0]], v[q[0][2]] - v[q[0][0]])
            out.append(Raw(v, np.tile(t * s, (len(v), 1)), color, q if n @ (t * s) > 0 else q[:, ::-1]))
        for k in range(3):                       # 날개를 잇는 둥근 테
            pass
    out += [spin([(r0, z), (r1 - 22, z), (r1 - 22, z + 5), (r0, z + 5)], color, n=18) for z in np.linspace(z0, z1 - 5, max(2, round((z1 - z0) / 170)))]
    out.append(drum(r0, z0, z1, color, n=12))
    return join(out)


LX, LY = 1830.0, 108.0
put("levelrotor", both(join(comb(74, 560, 30, 78, YELLOW), comb(600, 1140 - D, 30, 78, YELLOW), drum(13, 0, 1160 - D, STEEL, n=12), drum(34, 562, 598, FRAME, c=3)).move(LX, LY, 0), tube([(LX, LY, 580), (LX + 40, 260, 580), (1960, 560, 560), (1800, 806, 540)], 12, FRAME, 60, 10), polyz([(LX - 90, 214), (LX - 60, 226), (LX + 70, 226), (LX + 100, 190), (LX + 96, 186), (LX + 66, 218), (LX - 58, 218), (LX - 88, 208)], 80, 1130 - D, FRAME)),
    rbox(LX - 52, LX + 52, LY - 48, LY + 48, -62, 62, 12, CASE), tube([(LX, LY + 46, 0), (LX - 60, 330, 60), (1290, 520, 60)], 12, STEEL, 80, 10))

TOP4, MID3 = (1640.0, 1092.0), (1806.0, 826.0)
pf = [bar((*TOP4, 0), (*TOP4, 1150 - D), 44, 44, FRAME), bar((*MID3, 0), (*MID3, 1150 - D), 46, 46, FRAME), tube([(2100, 262, 1172 - D), (2078, 420, 1172 - D), (1640, 1116, 1172 - D)], 24, FRAME, 90, 12), rbox(2040, 2150, 262, 380, 1130 - D, 1210 - D, 6, FRAME),
      bar((*TOP4, 420), (*MID3, 420), 12, 44, FRAME, (0, 0, 1)), *[bar((TOP4[0], TOP4[1] + 20, z), (TOP4[0] - 50, TOP4[1] + 96, z), 30, 18, FRAME, (0, 0, 1)) for z in (360, 940 - D)]]
put("pframe", both(*pf), polyz([(1790, 850), (1840, 850), (2010, 640), (2010, 560), (1960, 560)], -52, 52, FRAME), both(bar((1812, 806, 170), (1960, 600, 30), 12, 60, FRAME, (0, 0, 1))))
put("guards", both(tube([(2076, 330, 1236 - D), (2092, 104, 1240 - D), (2566, 56, 1240 - D)], 15, FRAME, 90, 12), rbox(2052, 2100, 300, 372, 1206 - D, 1244 - D, 5, FRAME)))
rc2 = [polyz([(2020, 250), (1960, 470), (1986, 480), (2120, 480), (2130, 262)], -210, -204, FRAME), rbox(1960, 2070, 470, 540, -250, -150, 12, DARK), drum(27, 0, 90, BLACK, (2030, 430, -204), (0, 0, 1), c=4), hose([(2090, 250, -300), (2160, 262, -300), (2230, 260, -300)], 18, BLACK, 14, 10, 10)]
put("pickup", *rc2)
put("rolling", spin([(0, 0), (24, 0), (28, 6), (28, 190), (24, 196), (0, 196)], DARK, (1720, 960, -60), (0, 0, -1), 20), sweep([(1720, 960, -256), (1720, 960, -380)], 10, STEEL, 12), rbox(1690, 1750, 930, 1000, -60, 20, 8, CASE), drum(15, 0, 50, BLACK, (1720, 1000, -30), (0, 1, 0), 14, 3), drum(15, 0, 50, BLACK, (1720, 1000, 4), (0, 1, 0), 14, 3),
    *[sweep(curve(p, 30), 7, BLACK, 8) for p in ([(440, 690, -40), (700, 776, -70), (1100, 800, -70), (1420, 850, -70), (1640, 930, -50), (1690, 960, -20)], [(440, 660, -80), (640, 640, -60), (780, 640, -50)])])

# ══ 묘탑재대 ═══════════════════════════════════════════════════════
LOW, PITCH = np.array([2350.0, 292.0]), 290.0


def tpath(a, b, off=0.0, step=70):
    """묘탑재대 면을 따라 a..b(mm), 면에서 off만큼 위(뒤쪽)."""
    q, p, s = [], LOW.copy(), 0.0
    def ang(s):
        return math.radians(57 - 0.0085 * s)
    marks = [a] + [x for x in np.arange(math.ceil(a / step) * step, b, step) if a < x < b] + [b]
    last = 0.0
    for m in marks:
        n = max(1, int((m - last) / 10))
        for i in range(n):
            d = (m - last) / n
            t = ang(last + d * (i + 0.5))
            p = p + np.array([-math.cos(t), math.sin(t)]) * d
        last = m
        t = ang(m)
        q.append(p + np.array([math.sin(t), math.cos(t)]) * off)
    return np.array(q)


LEN, HALF = 1385.0, S.N / 2 * PITCH
SLIDE, GROOVE = ((0.84, 0.77, 0.63), (0.66, 0.58, 0.45)) if NEW else (WHITE, (0.50, 0.53, 0.55))      # 신모델의 묘탑재대는 나무색
tb = [strip(tpath(0, LEN), tpath(0, LEN, -7), -HALF, HALF, SLIDE)]
for k in LANES[:-1]:
    z0 = k * PITCH
    # 모판이 미끄러지는 골: 높이가 달라야 압축할 때 줄무늬가 뭉개지지 않는다
    zs, hill = z0 + 20 + np.arange(16) * 16.6, [tpath(560, LEN - 130, 6), tpath(560, LEN - 130, 11)]
    tb.append(surf([[(*a, z) for a in hill[i % 2]] for i, z in enumerate(zs)], lambda i, j: GROOVE if i % 2 == 0 else SLIDE))
for k in LANES:
    z = k * PITCH
    tb += [strip(tpath(0, LEN, 30 if abs(k) < S.N / 2 else 44), tpath(0, LEN, -4), z - 6, z + 6, RED)]
tb += [strip(tpath(k, k + 26, -8), tpath(k, k + 26, -34), -HALF, HALF, FRAME) for k in (150, 640, 1180)]
put("table", *tb)
put("tabletop", *[strip(tpath(LEN - 20, LEN + 190, 14 if k % 2 else 10), tpath(LEN - 20, LEN + 190, 2), z0 + 20 + 32 * k, z0 + 42 + 32 * k, RED) for z0 in [i * PITCH for i in LANES[:-1]] for k in range(8)],
    strip(tpath(LEN + 176, LEN + 200, 26), tpath(LEN + 176, LEN + 200, -4), -HALF - 6, HALF + 6, RED), strip(tpath(LEN - 10, LEN + 20, 8), tpath(LEN - 10, LEN + 20, -4), -HALF - 6, HALF + 6, RED))
fd = []
for i in LANES[:-1]:
    for k in range(2):
        z0 = i * PITCH + 24 + 126 * k
        fd += [strip(tpath(70, 540, 9), tpath(70, 540, -1), z0, z0 + 104, BLACK)] + [strip(tpath(s, s + 9, 14), tpath(s, s + 9, 8), z0 + 5, z0 + 99, MAT) for s in range(96, 530, 36)]
p1, p2 = tpath(66, 80, -34), tpath(530, 544, -34)
fd += [drum(20, -HALF - 20, HALF + 20, STEEL, (*p1[0], 0), n=16), drum(14, -HALF - 10, HALF + 10, STEEL, (*p2[0], 0), n=16)]
put("tablefeed", *fd)
pr = []
for i in LANES[:-1]:
    z = i * PITCH + PITCH / 2
    pr += [sweep(np.c_[tpath(60, 560, 62, 90), np.full(len(tpath(60, 560, 62, 90)), z + s)], 4, STEEL, 6) for s in (-80, 0, 80)]
q = tpath(556, 570, 62)[0]
pr += [sweep([(*q, 10 - HALF), (*q, HALF - 10)], 8, STEEL, 10)] + [strip(tpath(548, 580, 74), tpath(548, 580, 28), z - 8, z + 8, FRAME) for z in np.array(LANES) * PITCH]
put("press", *pr)
put("rail", rbox(2336, 2374, 256, 296, D - 1330, 1330 - D, 7, ALU, "|Z"), block(2330, 2340, 240, 262, D - 1330, 1330 - D, ALU), *[block(2374, 2382, 262, 284, z - 9, z + 9, STEEL) for z in ROW], both(bar((2352, 262, 700 - D), (PX - 300, PY + 10, 700 - D), 30, 14, FRAME, (0, 0, 1))))
put("lateral", drum(17, -330, 330, STEEL, (2236, 470, 0), n=18), *[ringed(17, 3, GOLD, (2236, 470, z), (0.2, 0, 1), 18, 6) for z in range(-300, 301, 50)], rbox(2200, 2276, 430, 512, -372, -326, 8, CASE), rbox(2200, 2276, 430, 512, 326, 372, 8, CASE), rbox(2196, 2270, 436, 560, -36, 36, 8, IRON), bar((2230, 440, 340), (2200, 330, 90), 14, 30, FRAME, (0, 0, 1)))

# ══ 마커 ═══════════════════════════════════════════════════════════
MZ = 1262.0 - D
gear = [ringed(142, 9, YELLOW, (0, 0, 0), (0, 1, 0), 30, 8), drum(26, -12, 12, YELLOW, (0, 0, 0), (0, 1, 0), 16, 3)]
for k in range(6):
    a = math.radians(60 * k)
    d, t = np.array([math.cos(a), 0, math.sin(a)]), np.array([-math.sin(a), 0, math.cos(a)])
    gear += [bar(d * 20, d * 140, 16, 9, YELLOW), bar(d * 146 - t * 34, d * 170 + t * 34, 8, 44, YELLOW)]
mk = [tube([(2060, 420, MZ), (1812, 900, MZ), (1770, 1060, MZ), (1742, 1330, MZ + 70), (1700, 1424, MZ + 80)], 11, FRAME, 90, 10), tube([(2050, 440, MZ), (1862, 804, MZ)], 16, FRAME, 0, 10), rbox(1764, 1800, 1010, 1070, MZ - 22, MZ + 22, 6, BLACK), join(gear).turn((0, 0, 1), 22).turn((1, 0, 0), 14).move(1694, 1446, MZ + 82)]
put("marker", both(*mk))
cov = S.soft(S.soft(cq.Workplane("XY").polyline([(1990, 330), (1966, 470), (2010, 570), (2090, 590), (2150, 540), (2160, 360), (2110, 316)]).close().extrude(96).translate((0, 0, 1206 - D)), "|Z", 24), ">Z", 18)
put("markerunit", both(cad(cov, BLACK, 1.2, 0.5), bar((2060, 420, 1296 - D), (2060, 420, 1250 - D), 60, 60, FRAME)))

# ══ 측조시비기 (F 사양) ═════════════════════════════════════════════
HZ, DH = [z * 0.835 for z in ROW], D * 0.835
TUB = (0.33, 0.33, 0.36) if NEW else (0.80, 0.82, 0.82)      # 신모델의 비료통은 짙게 비치는 색
hp, mt = [], []
for z in HZ:
    q0, q1 = [(-60, -52), (70, -52), (70, 52), (-60, 52)], [(-150, -120), (150, -120), (150, 120), (-150, 120)]
    lo = np.array([(955 + x, 1212, z + w) for x, w in q0], float); mi = np.array([(955 + x, 1330, z + w) for x, w in q1], float); up = mi + (0, 190, 0)
    for a, b in ((lo, mi), (mi, up)):
        for i in range(4):
            k = (i + 1) % 4
            f = np.array([a[i], a[k], b[k], b[i]]); n = np.cross(f[1] - f[0], f[2] - f[0]); n /= np.linalg.norm(n)
            if n @ (f.mean(0) - (955, 1360, z)) < 0:
                f, n = f[::-1], -n
            hp.append(Raw(f, np.tile(n, (4, 1)), TUB, [(0, 1, 2), (0, 2, 3)]))
    mt += [drum(58, 1118, 1160, BLACK, (960, 0, z), (0, 1, 0), 18, 6), rbox(905, 1015, 1158, 1212, z - 50, z + 50, 8, DARK), drum(27, 1070, 1120, BLACK, (985, 0, z), (0, 1, 0), 16, 4), drum(21, 0, 80, BLACK, (1010, 1096, z), (1, -0.1, 0), 14, 3)]
hp += [rbox(796, 1114, 1518, 1544, s * (504 - DH / 2) - 500 + DH / 2, s * (504 - DH / 2) + 500 - DH / 2, 9, DARK) for s in (1, -1)] + [block(1112, 1124, 1500, 1530, s * (504 - DH / 2) - 60, s * (504 - DH / 2) + 60, BLACK, 2) for s in (1, -1)]
put("hopper", join(hp).move(40, 0, 0))
put("meter", join(mt).move(40, 0, 0), drum(9, DH - 900, 900 - DH, STEEL, (962, 1184, 0), n=10), rbox(920, 1000, 1100, 1180, -36, 36, 8, CASE))
put("airtank", drum(47, DH - 930, 930 - DH, GREY, (1140, 1050, 0), n=24, c=3), *[ringed(47, 5, BLACK, (1140, 1050, z), (0, 0, 1), 20, 6) for z in (DH - 926, 926 - DH)])
put("blower", join(spin([(0, 962), (104, 962), (122, 976), (122, 1046), (104, 1060), (0, 1060)], WHITE, (1080, 1080, 0), (0, 0, 1), 30), drum(52, 1060, 1150, DARK, (1080, 1080, 0), c=8), rbox(1080, 1200, 1150, 1206, 972, 1050, 12, WHITE), rbox(1040, 1120, 960, 990, 950, 1060, 6, FRAME), hose([(1140, 1050, 926), (1116, 1060, 946), (1090, 1070, 966)], 50, BLACK, 14, 16, 8)).move(0, 0, -DH))
fr = [bar((860, 1046, 0), (860, 1046, 940 - DH), 40, 40, FRAME), bar((1046, 1000, 0), (1046, 1000, 940 - DH), 40, 40, FRAME), bar((930, 780, 560), (866, 1030, 560), 44, 44, FRAME, (1, 0, 0)), bar((1080, 780, 560), (1046, 985, 560), 44, 44, FRAME, (1, 0, 0)), bar((860, 1046, 930 - DH), (1046, 1000, 930 - DH), 12, 60, FRAME), bar((860, 1046, 300), (1046, 1000, 300), 12, 40, FRAME)]
put("fframe", both(*fr))
HO = [hose([(1126, 1088, z * 0.835), (1230, 1066, z * 0.86), (1520, 968, z * 0.93), (1760, 800, z * 0.98), (1960, 560, z), (2170, 300, z), (2300, 128, z)], 25, CREAM, 34, 10, 40) for z in ROW]
put("fhoses", *HO)
fw = []
for z in ROW[:S.N // 2]:
    fw += [polyz([(2262, 20), (2276, 150), (2326, 150), (2356, 60), (2352, 16)], z - 9, z + 9, BLACK, 4), drum(30, 116, 166, DARK, (2302, 0, z), (0, 1, 0), 16, 4), bar((2380, 30, z - 40), (2430, 40, z - 6), 5, 34, STEEL), bar((2284, 150, z), (2130, 210, z), 16, 14, FRAME)]
put("furrow", both(*fw))

# ══ 6조: 앞뒤 길이 줄이기 ═══════════════════════════════════════════
# 미션 뒤에서 뒤차축까지 155, 그 뒤 링크에서 55를 되돌려 식부부는 100만큼 앞으로 온다. 사이에 걸친 것은 그만큼 눌리거나 늘어난다.
ZONE, BACK = [-2000, *S.SHORT[0], 1450, 1750, 4000], [0, *S.SHORT[1], -155, -100, -100]
# 눌리면 모양이 이상해지는 것: (앞으로 옮길 거리, 줄일 비율, 비율의 기준 x)
WHOLE = {"seat": (-95, 1, 0), "controller": (-110, 1, 0), "tank": (-28, 0.9, 400), "sidestep": (0, 1, 0), **{k: (-100, 1, 0) for k in ("table", "tabletop", "tablefeed", "press", "pframe", "guards", "hitch", "pickup", "marker", "markerunit")}}


DRIVE = {"mission", "hst", "pump", "valve", "steer", "shift", "rear", "sideclutch", "rshaft", "jointframe", "liftcyl", "pto", "ptoshaft"}


def nearer(unit, r):
    if unit in DRIVE:      # 구동축 모형(shafts.py)과 같은 자리에서 줄인다
        p = nearer("", r.move(-DROP[0], 0, 0))
        return p.move(DROP[0], 0, 0)
    if unit in WHOLE:
        d, k, at = WHOLE[unit]
        return Raw((r.p - (at, 0, 0)) * (k, 1, 1) + (at + d, 0, 0), r.n, r.c, r.t)
    x = r.p[:, 0]
    p = r.p + np.c_[np.interp(x, ZONE, BACK), np.zeros((len(x), 2))]
    k = 1 + (np.interp(x + 1, ZONE, BACK) - np.interp(x - 1, ZONE, BACK)) / 2
    n = np.c_[r.n[:, 0] / k, r.n[:, 1:]]
    return Raw(p, n / np.linalg.norm(n, axis=1, keepdims=True), r.c, r.t)


if SIX:
    own = {key: name for name, key, m in nodes if m is None}
    for key, name in own.items():
        mesh[key] = nearer(name.split("-")[0], mesh[key])
    for i, (name, key, m) in enumerate(nodes):
        if m is not None and not name.startswith("sidestep"):
            m = m.copy()
            m[0, 3] += np.interp(m[0, 3], ZONE, BACK)
            nodes[i] = (name, key, m)

if __name__ == "__main__":
    export(sys.argv[1], mesh, nodes)
