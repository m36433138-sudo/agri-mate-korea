"""이앙기 한 대 전체 3D 모형을 만든다: 8조(YR8D, src/assets/models/yr8d.glb.gz)와 6조(YR6D, yr6d.glb.gz), 신모델(yr08 · yr06), VP60 계열(vp60), VP80DX(vp80), YR60D(yr60).

실행:  v/bin/python scripts/models/yr8d.py <나올 파일.glb> [6] [new | vp]   (v는 front_axle.py 머리말의 가상환경. 6을 주면 YR6D, 6 vp를 주면 VP60, 6 vp yr60은 YR60D, vp만 주면 VP80DX)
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
- VP60 · VP60DX · VP60SDX는 겉모습이 거의 같아 한 벌을 같이 쓴다 (부품책 0CNP5-M71002 · M53501 · M75102, VP60SDX 실물 사진 20장). YR6D와 다른 것만 VP로 갈라 그린다: 흰 본네트에 빨간 띠와 빨간 옆 커버(Fig.70), 둥근 흰 발판(72),
  진홍색 예비묘판, 나무색 묘탑재대, 바퀴 힘으로 도는 시비기(160~184). 그림 조각 이름은 YR8D 책의 번호를 그대로 쓰고, YR에 없는 조각은 v와 VP60SDX(레버는 VP60) 책의 번호를 쓴다. 고른 모델의 책에 없는 조각은 화면이 그리지 않는다.
- YR60D(부품책 0CNP6-M05240)는 이름만 YR이고 미션, 레버, 시비기가 VP60과 같은 부품이다. 본네트와 발판, 정지로터는 YR6D의 것이라 겉은 YR6D로 그린다(Y60). 실물 사진은 아직 없다.
- VP80DX(부품책 0CNP5-M58003)는 VP60DX의 8조라 앞몸통은 같고 식부부와 옆 발판, 비료통은 YR8D의 8조 것을 쓴다. 실물 사진은 아직 없다. 이 기계에만 있는 것(VP8): 의자 뒤 좁은 발판 두 줄(Fig.76 · 77), 뒤를 두르는 보조파이프(80), 비료통을 드는 가스스프링(211), 블로워지지대(213).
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
VP = "vp" in sys.argv[2:]                            # VP60 · VP60DX · VP60SDX · VP80DX
VP8 = VP and not SIX                                 # VP80DX
Y60 = "yr60" in sys.argv[2:]                         # YR60D: 속은 VP60, 겉은 YR6D
LOOK = VP and not Y60                                # 겉모습이 VP60 계열인가 (본네트, 조작패널, 발판, 묘탑재대 색)
if NEW:
    RED = (0.60, 0.045, 0.12)
if LOOK:
    RED = (0.70, 0.06, 0.13)
TRAY = (0.50, 0.045, 0.13) if LOOK else RED            # 예비묘판
# VP60 책은 YR 책보다 그림이 덜 나뉘어 있다: YR의 조각을 어느 조각에 합칠지, 무엇을 그리지 않을지
JOIN_VP = {"column_238": 86, "column_239": 86, "rear_53": 52, "mission_24": 23, "controller_227": 19, "table_131": 140, "table_138": 140, "rail_158": 156, "pframe_160": 159, "floats_124": 123, "blower_182": 183, "furrow_200": 199}
SKIP_VP = {"antenna", "autobox", "pedals_90", "shift_96", "levelrotor_116", "pickup_128", "pump_7", "fframe_195", "fhoses_204", "hopper_206", "meter_187", "meter_188", "meter_189", "meter_190", "meter_191", "meter_192"}
if VP8:       # 8조는 묘탑재대가 좌우로 나뉘어 YR8D처럼 그림이 따로 있다
    JOIN_VP = {k: v for k, v in JOIN_VP.items() if not k.startswith("table")}
    SKIP_VP = SKIP_VP - {"hopper_206"} | {"table_165"}
D = (8 - S.N) * 150.0                                # 6조는 식부부의 한쪽이 이만큼 좁다
LANES = [-S.N / 2 + i for i in range(S.N + 1)]        # 묘탑재대 칸막이 자리 (칸 너비의 배수)
ROW = [150.0 * (2 * i + 1 - S.N) for i in range(S.N)][::-1]      # 줄마다 가운데 (왼쪽부터)

mesh, nodes, made = {}, [], {}
if NEW:      # 신모델의 겉모습은 따로 그려 둔 것(yr08_skin.py)을 같은 이름으로 놓는다
    import yr08_skin
    DRESS = yr08_skin.pieces(globals())


def put(unit, *raws, at=None, fig=None, own=False):
    """묶음에 모양 하나를 놓는다. at이 있으면 그 자리들에 같은 모양을 여러 번. fig는 도면마다 나눈 조각: YR8D 책의 그림 번호 (src/lib/machine3d.ts의 조각과 같다). own: YR 것은 빼고 VP60 모양으로 새로 그린 조각."""
    r = join(*raws)
    if VP:
        fig = JOIN_VP.get(f"{unit}_{fig}", fig)
    unit = f"{unit}_{fig}" if fig else unit
    if VP and unit in SKIP_VP and not own:
        return
    if NEW and unit in DRESS:
        if unit in made:
            return
        raws, at = DRESS[unit][0](), DRESS[unit][1]
        r = join(*raws)
    elif NEW:
        r = yr08_skin.fit(unit, r)
    if NEW:
        r = yr08_skin.facing(r)
    key = unit if unit not in mesh else f"{unit}~{sum(1 for k in mesh if k.split('~')[0] == unit) + 1}"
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


def hexbolt(at, axis, r=9, h=9, color=GOLD):
    return drum(r, 0, h, color, at, axis, 6)


def part(r, keep):
    """모양에서 삼각형 가운데 점이 keep에 맞는 것만."""
    t = r.t[keep(r.p[r.t].mean(1))]
    at, t = np.unique(t, return_inverse=True)
    return Raw(r.p[at], r.n[at], r.c[at], t.reshape(-1, 3))


def line3(p, q, t):
    return np.asarray(p, float) + (np.asarray(q, float) - p) * t


def gear(r, z0, z1, hub=0.0, color=(0.55, 0.56, 0.58), axis=(0, 0, 1), at=(0, 0, 0)):
    """기어 하나: 이는 바깥 테의 홈으로만 나타낸다."""
    n = max(10, int(r / 2.2))
    teeth = [spin([(0, z0), (r - 5, z0), (r - 5, z1), (0, z1)], color, at, axis, 24)]
    ax = np.asarray(axis, float) / np.linalg.norm(axis)
    u = np.cross(ax, (0, 1, 0) if abs(ax[1]) < 0.9 else (1, 0, 0)); u /= np.linalg.norm(u); v = np.cross(ax, u)
    for k in range(n):
        a = 2 * math.pi * k / n
        d = u * math.cos(a) + v * math.sin(a)
        teeth.append(bar(np.asarray(at) + d * (r - 2.5) + ax * z0, np.asarray(at) + d * (r - 2.5) + ax * z1, math.pi * r / n, 6, color, d))
    if hub:
        teeth.append(spin([(0, z0 - hub), (r * 0.42, z0 - hub), (r * 0.42, z1 + hub), (0, z1 + hub)], color, at, axis, 18))
    return join(*teeth)


cog = gear      # 뒤에서 gear라는 이름을 다시 쓴다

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
if LOOK:       # 코가 높고 위로 갈수록 뒤로 눕는 본네트 (Fig.70, 앞에서 본 사진)
    LEVEL = [(735, 735, -650, 256), (772, 774, -676, 262), (816, 828, -690, 264), (860, 884, -690, 262), (904, 940, -676, 257), (948, 992, -650, 249), (990, 1040, -612, 239), (1030, 1082, -562, 227), (1066, 1112, -504, 212), (1098, 1134, -440, 196),
             (1124, 1148, -376, 178), (1142, 1156, -318, 160)]
    CAP = [(1152, 1160, -278, 112), (1156, 1162, -250, 2)]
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
    half = (-end, 0 if center else -x0[0])      # 신모델 · VP60: 한쪽만 만들어 뒤집는다 (양쪽을 따로 만들면 왼쪽에 잔 윤곽선이 생긴다)
    for lo, hi in [half] if NEW or LOOK else [(-end, end)] if center else [(x0[0], end), half]:
        cols = np.linspace(lo, hi, 41 if center and not (NEW or LOOK) else 25)
        out.append(surf([[at((1 - k) * np.interp(abs(a), x0, y0) + k * np.interp(abs(a), x1, y1), a) for a in cols] for k in np.linspace(0, 1, 9)], lambda i, j: color))
    return both(*out) if NEW or LOOK else join(out)


if NEW:      # 빨간 코, 양옆의 짙은 판과 헤드램프, 그 뒤를 감싸는 흰 테와 검은 바람구멍 (YR06 · YR08 부품책 Fig.79 · 80, 실물 사진)
    CARBON = (0.16, 0.17, 0.19)
    put("bonnet", surf(grid, lambda i, j: RED), decal((0.88, 0.89, 0.89), [(-1, 9.35), (24, 9.35)], [(-1, 9.9), (24, 9.9)], 11, center=True),
        decal(RED, [(0, 1.2), (6, 1.25), (30, 8.7)], [(0, 9.1), (30, 9.0)], 8, center=True),                      # 가운데의 도드라진 등줄
        decal(CARBON, [(11, 1.05), (42, 0.42), (55, 0.02), (89.5, 0.02)], [(11, 1.2), (14, 2.6), (19, 4.6), (30, 6.7), (40, 7.9), (52, 8.5), (66, 8.4), (89.5, 7.7)], 5.5),
        decal(LAMP, [(17, 2.0), (23, 1.9), (36, 3.7), (47, 6.4)], [(17, 2.2), (21, 4.1), (30, 6.0), (40, 7.0), (47, 6.6)], 8.5),
        decal(WHITE, [(41, 1.3), (46, 0.6), (54, 0.02), (89.5, 0.02)], [(41, 1.4), (44, 2.6), (53, 4.7), (62, 6.1), (74, 7.0), (89.5, 7.1)], 9),
        decal(BLACK, [(54, 1.9), (64, 0.85), (86, 0.8)], [(54, 2.05), (62, 3.9), (72, 5.4), (86, 5.9)], 12))
elif LOOK:      # 흰 바탕에 빨간 띠(뒤 위에서 앞 아래로 휘어 내려온다), 그 아래 바람구멍, 앞 위에 헤드램프. 옆 커버는 빨갛고 조작패널 밑까지 둥글게 감싼다 (Fig.70의 2 · 6 · 8 · 9)
    slits = [decal(GLASS, [(a, t + 0.02), (b, t)], [(a, t + 0.14), (b, t + 0.15)], 3.2) for t, a, b in ((0.55, 44, 66), (0.85, 40, 67), (1.15, 37, 68), (1.45, 35, 68), (1.75, 34, 69), (2.05, 34, 69), (2.35, 35, 69), (2.65, 37, 68))]
    cowl = []
    for y, xr, w in ((722, -20, 204), (770, -8, 210), (840, 14, 222), (910, 38, 236), (980, 60, 249), (1040, 74, 257), (1082, 80, 260)):
        cx = np.abs(np.cos(TH[::-1])) ** (2 / 2.7)
        cowl.append(np.stack([XB + (xr - XB) * cx, np.full(len(TH), float(y)), w * np.sign(np.sin(TH[::-1])) * np.abs(np.sin(TH[::-1])) ** (2 / 2.7)], 1))
    put("bonnet", surf(grid, lambda i, j: WHITE), surf(cowl, lambda i, j: RED),
        decal(RED, [(73, 0.02), (89.5, 0.02)], [(70, 6.0), (74, 8.6), (89.5, 9.4)], 5.0),
        *[decal(GLASS, [(77, t), (87, t)], [(77, t + 0.16), (87, t + 0.16)], 7.6) for t in (1.5, 1.85, 2.2, 2.55, 2.9, 3.25)], *slits,
        decal(RED, [(22, 2.2), (30, 3.0), (42, 3.9), (56, 4.55), (74, 4.95)], [(22, 2.3), (30, 3.75), (42, 4.95), (56, 5.65), (74, 5.95)], 3.4), decal(BLACK, [(22, 2.02), (30, 2.75), (42, 3.62), (56, 4.3), (74, 4.75)], [(22, 2.1), (30, 2.95), (42, 3.85), (56, 4.5), (74, 4.9)], 3.0),
        decal(BLACK, [(17, 6.3), (26, 5.75), (42, 6.0), (64, 7.05)], [(17, 6.5), (24, 7.6), (38, 7.95), (52, 7.75), (64, 7.15)], 3.0), decal(LAMP, [(20, 6.4), (27, 6.05), (41, 6.3), (60, 7.05)], [(20, 6.55), (25, 7.35), (37, 7.7), (50, 7.5), (60, 7.12)], 5.0),
        decal(DARK, [(0, 8.5), (24, 8.4), (44, 8.05), (66, 7.3)], [(0, 8.6), (24, 8.5), (44, 8.15), (66, 7.42)], 2.6, center=True))      # 위 덮개(조작패널)와 만나는 틈
elif SIX:      # 흰 바탕에 자주색 띠(옆에서 앞 아래로 내려온다), 그 위 헤드램프, 짙은 앞 덮개, 옆 바람구멍 둘
    put("bonnet", surf(grid, lambda i, j: WHITE),
        decal(WINE, [(17, 0.02), (37, 0.02), (43, 1.3), (51, 2.5), (61, 3.3), (72, 3.75), (89.5, 3.95)], [(17, 0.03), (21, 1.7), (27, 3.0), (35, 4.0), (46, 4.7), (62, 5.05), (89.5, 5.25)]),
        decal(BLACK, [(17, 4.75), (24, 4.3), (36, 5.0), (52, 6.6)], [(17, 4.85), (22, 5.9), (32, 6.9), (44, 7.15), (52, 6.65)], 2.0), decal(LAMP, [(20, 4.85), (25, 4.6), (36, 5.3), (48, 6.5)], [(20, 4.9), (24, 5.8), (33, 6.6), (43, 6.85), (48, 6.55)], 3.6),
        decal(GLASS, [(0, 7.6), (22, 7.7), (36, 8.3), (48, 9.5), (57, 11.2), (62, 13.2)], [(0, 14.2), (50, 14.0), (62, 13.3)], center=True), decal(DARK, [(47, 8.55), (62, 8.2), (86, 8.05)], [(47, 8.6), (55, 9.6), (63, 11.2), (70, 12.2), (86, 12.4)]),
        decal(GLASS, [(47, 1.75), (52, 1.6), (84, 1.75)], [(47, 1.8), (55, 2.35), (64, 2.95), (78, 3.4), (84, 3.45)]), decal(GLASS, [(50, 0.75), (55, 0.35), (80, 0.35)], [(50, 0.8), (54, 1.25), (76, 1.4), (80, 0.6)]))
else:
    put("bonnet", surf(grid, bonnet_paint))
put("column", tube([(-126, 716, 0), (24, 1172, 0)], 33, FRAME), rbox(-190, -60, 706, 726, -62, 62, 8, FRAME, "|Y"), drum(48, 590, 706, CASE, (-126, 0, 0), (0, 1, 0), c=5),
    block(-150, -118, 780, 940, -95, 95, FRAME, 4), *[bar((-134, 730, s_ * 50), (-20, 1010, s_ * 60), 8, 30, FRAME, (0, 0, 1)) for s_ in (1, -1)], *[hexbolt((x, 726, z), (0, 1, 0), 9, 8) for x in (-172, -78) for z in (-44, 44)], fig=86)
put("column", polyz([(-72, 880), (-66, 930), (-20, 940), (-14, 890)], -14, 12, BLACK, 5), drum(13, -30, -12, GREY, (-44, 910, 0), n=14), tube([(-60, 900, 10), (-110, 880, 40), (-100, 840, 60)], 4, BLACK, 20, 6), fig=238)
put("column", block(-112, -88, 800, 960, 40, 150, BLACK, 5), *[block(-88, -84, 816 + 26 * k, 830 + 26 * k, 54, 136, GREY) for k in range(5)], *[rbox(-116, -92, 776, 800, 52 + 34 * k, 78 + 34 * k, 3, GREY) for k in range(3)], fig=239)

plan = [(-205, -196), (-205, 196), (-150, 246), (-20, 262), (52, 236), (92, 176), (100, 0), (92, -176), (52, -236), (-20, -262), (-150, -246)]
tray = S.soft(S.soft(S.plate(plan, 0, 62), "|Y", 26), ">Y", 14)
SKIN = RED if NEW else WHITE      # 신모델은 조작패널 둘레가 본네트와 이어지는 빨간색
panel = [cad(tray, SKIN, 1.2, 0.5), polyy([(x * 0.80 - 8, z * 0.80) for x, z in plan], 60, 66, BLACK, 20), polyy([(x * 0.7 - 6, z * 0.98) for x, z in plan], -58, 2, BLACK if NEW else WHITE, 24)]
if LOOK:      # 앞쪽이 솟아 운전석을 보는 큰 화면, 왼쪽 앞에 컵 자리 (위에서 본 사진, Fig.71)
    panel = [panel[0], polyy([(-60, -208), (-60, 208), (30, 214), (66, 170), (76, 0), (66, -170), (30, -214)], 60, 65, BLACK, 18), panel[2], polyz([(-206, 40), (-196, 104), (-170, 122), (-146, 120), (-62, 66), (-62, 40)], -128, 128, WHITE, 8),
             bar((-140, 119, 0), (-72, 75, 0), 4, 206, GLASS, (0.54, 0.84, 0)), bar((-122, 111, 0), (-100, 97, 0), 5, 120, (0.42, 0.47, 0.45), (0.54, 0.84, 0)), drum(40, 58, 65, WHITE, (-128, 0, 178), (0, 1, 0), 24, 2), drum(31, 64, 66.5, DARK, (-128, 0, 178), (0, 1, 0), 22)]
else:
    panel += [cad(S.soft(S.box(-176, -96, 64, 118, -96, 96), None, 12), BLACK, 1, 0.5), block(-94, -90, 74, 108, -80, 80, (0.45, 0.58, 0.55))]
for k, (x, z, c) in enumerate([(-30, 150, ORANGE), (14, 158, (0.25, 0.62, 0.34)), (-34, -150, BLACK), (8, -160, (0.25, 0.62, 0.34)), (44, -120, ORANGE), (44, 118, BLACK)]):
    panel.append(drum(13, 64, 84, c, (x, 0, z), (0, 1, 0), 16, 3))
panel += [tube([(-10, 60, -196), (-4, 150, -204)], 6, STEEL, 0, 8), rbox(-30, 24, 148, 166, -222, -186, 7, YELLOW)]
panel += [block(-70 + 22 * k, -56 + 22 * k, 66, 76, 196, 210, (0.85, 0.86, 0.86)) for k in range(4)]
put("panel", join(panel).turn((0, 0, 1), -9).move(-12, 1082, 0))

AX = np.array([150.0, 456.0, 0.0]) / np.linalg.norm([150, 456])
HUB = np.array([62.0, 1290.0, 0.0])
sp = [np.array([math.cos(a) * AX[1], -math.cos(a) * AX[0], math.sin(a)]) for a in np.radians([0, 125, 235])]
put("wheel", ringed(188, 14, BLACK, HUB, AX, 40, 10), spin([(0, -52), (44, -52), (52, -34), (50, -16), (30, -4), (0, -2)], BLACK, HUB, AX, 24), *[bar(HUB - AX * 32 + s * 30, HUB + s * 182, 34, 10, BLACK, AX) for s in sp], fig=84)
put("wheel", tube([HUB - AX * 470, HUB - AX * 40], 11, STEEL, 0), spin([(0, -300), (17, -300), (17, -250), (0, -250)], STEEL, HUB, AX, 16), *[drum(5, -24, 24, GOLD, HUB - AX * k, (0, 0, 1), 10) for k in (290, 262)], fig=85)

lv = np.array([-52.0, 1212, 286])
IN = -58 if LOOK else 0      # VP60은 주변속레버가 조작패널 안에서 올라온다
put("levers", join(tube([(-70, 900, 262), (-52, 1200, 286)], 8, STEEL, 0), spin([(0, -20), (17, -16), (21, 0), (17, 17), (0, 21)], ORANGE, lv, (0, 1, 0), 16, True), block(-100, -40, 860, 912, 232, 268, FRAME, 4), drum(12, 226, 282, STEEL, (-70, 886, 0), n=14),
    tube([(-70, 870, 258), (-80, 620, 250), (120, 600, 200)], 6, STEEL, 30, 8), *[drum(10, 244, 266, STEEL, c, n=10) for c in ((-70, 870, 0), (-80, 622, 0))]).move(0, 0, IN), fig=92)
put("levers", tube([(-40, 1100, -250), (10, 1196, -290)], 6, STEEL, 0), rbox(-2, 26, 1186, 1220, -304, -280, 6, ORANGE), polyz([(-60, 1070), (-60, 1112), (-24, 1120), (-20, 1070)], -258, -250, STEEL, 5), tube([(-44, 1090, -246), (-120, 1040, -200), (-240, 960, -120), (-300, 900, -60)], 4, BLACK, 60, 6), fig=97)
put("levers", rbox(-330, -270, 860, 906, -84, -34, 5, DARK), drum(15, 0, 34, DARK, (-300, 906, -60), (0, 1, 0), 16, 3), polyz([(-318, 846), (-330, 890), (-314, 896), (-296, 856)], -96, -88, STEEL, 4), fig=98)

pedal = [rbox(-4, 4, 0, 250, -34, 34, 3, ORANGE, "|X"), *[block(-8, -4, 14 + 16 * k, 22 + 16 * k, -28, 28, ORANGE) for k in range(15)]]
pad = lambda x, y, z, w=30, h=40, c=FRAME: join(rbox(x - 8, x + 8, y - h, y + h, z - w, z + w, 5, c, "|X"), *[block(x + 8, x + 11, y - h + 8 + 14 * k, y - h + 14 + 14 * k, z - w + 5, z + w - 5, BLACK) for k in range(int(h * 2 // 14))])
put("pedals", join(pedal).turn((0, 0, 1), 38).move(92, 730, -250), tube([(60, 728, -250), (20, 640, -250), (-60, 610, -230)], 7, STEEL, 30, 8), polyz([(34, 640), (40, 700), (72, 706), (80, 650)], -262, -254, STEEL, 5), hose([(-20, 640, -262), (30, 650, -262), (80, 660, -262)], 9, STEEL, 6, 10, 12), fig=94)
put("pedals", tube([(-10, 735, -120), (6, 830, -120)], 8, FRAME, 0), pad(4, 866, -120, 40, 40), polyz([(-40, 700), (-30, 744), (14, 744), (20, 700)], -132, -124, STEEL, 5), drum(12, -140, -96, STEEL, (-10, 730, 0), n=12), hose([(-20, 700, -96), (30, 690, -96), (90, 684, -96)], 11, STEEL, 7, 10, 12), fig=88)
put("pedals", tube([(-10, 730, -110), (80, 640, -110), (330, 600, -120)], 6, STEEL, 40, 8), *[bar((x, y, -114), (x + 26, y - 3, -115), 16, 14, STEEL) for x, y in ((90, 638), (304, 604))], fig=89)
put("pedals", tube([(20, 720, 330), (50, 800, 330)], 8, FRAME, 0), pad(48, 824, 330, 30, 30), drum(12, 306, 352, STEEL, (20, 718, 0), n=12), tube([(20, 700, 316), (120, 650, 300), (420, 640, 240)], 5, STEEL, 60, 8), fig=87)
put("pedals", tube([(40, 730, 200), (64, 800, 200)], 7, FRAME, 0), pad(62, 816, 200, 22, 22), drum(10, 184, 216, STEEL, (40, 728, 0), n=12), polyz([(20, 690), (24, 736), (50, 740), (56, 696)], 208, 214, STEEL, 4), tube([(36, 700, 214), (100, 706, 190), (150, 740, 160)], 5, STEEL, 40, 8), fig=90)
put("pedals", tube([(70, 726, 96), (100, 790, 96)], 7, FRAME, 0), pad(98, 804, 96, 20, 20, ORANGE), tube([(70, 720, 96), (30, 660, 110), (-30, 598, 134)], 5, STEEL, 40, 8), drum(9, 84, 110, STEEL, (70, 724, 0), n=12), fig=91)

# ══ 발판 · 의자 · 프레임 ═══════════════════════════════════════════
wing = [(-800, 230), (-806, 300), (-780, 420), (-730, 482), (-110, 482), (-70, 440), (-70, 292), (-400, 292), (-640, 286), (-720, 200), (-742, 90), (-742, -4), (-792, -4)]
deck = [polyy(wing, 712, 730, WHITE, 10), polyy([(x * 0.93 - 32, 306 + (z - 306) * 0.82) for x, z in [(-700, 306), (-680, 470), (-120, 470), (-120, 306)]], 729, 733, MAT, 6)]
deck += [polyy([(-66, 74), (-66, 482), (352, 482), (352, 74)], 706, 724, WHITE, 8), polyy([(-50, 90), (-50, 466), (330, 466), (330, 90)], 723, 727, MAT, 6)]
deck += [block(-40 + 53 * k, -34 + 53 * k, 726, 731, 96, 460, IRON) for k in range(7)]
deck += [polyz([(340, 706), (352, 706), (404, 858), (392, 858)], 0, 482, WHITE), polyy([(392, 0), (392, 482), (860, 482), (888, 440), (888, 0)], 852, 868, WHITE, 6), polyz([(340, 706), (404, 862), (888, 862), (888, 806), (720, 790), (520, 700)], 474, 484, WHITE),
         polyy([(520, 270), (520, 462), (850, 462), (850, 270)], 867, 871, MAT, 6)]
deck += [block(530 + 53 * k, 536 + 53 * k, 870, 874, 276, 456, IRON) for k in range(6)]
if NEW or LOOK:      # 앞은 본네트를 감싸는 흰 발판, 발 놓는 자리는 빨간 매트와 격자 (Fig.84 · 85), 옆면에 빨간 무늬. VP60은 매트가 붉은 갈색이고 옆 무늬가 없다 (Fig.72)
    MATS, SEAM = ((0.44, 0.20, 0.16), (0.32, 0.13, 0.10)) if LOOK else (RED, (0.45, 0.03, 0.09))
    nose = [(-800, 0), (-812, 60), (-812, 210), (-800, 300), (-770, 420), (-728, 482), (-66, 482), (-66, 282), (-420, 278), (-580, 260), (-668, 180), (-700, 80), (-704, 0)]
    deck = [polyy(nose, 706, 730, WHITE, 10), polyy([(-800, 0), (-812, 60), (-812, 210), (-800, 300), (-770, 420), (-728, 482), (-660, 482), (-700, 400), (-744, 280), (-752, 0)], 640, 712, WHITE, 12)]
    deck += [*[block(-822, -806, 640, 716, z - 15, z + 15, BLACK, 3) for z in (0, 256)], tube([(-822, 700, 256), (-850, 690, 256), (-850, 650, 256), (-816, 640, 256)], 8, BLACK, 20, 8)]
    deck += [drum(r, 729, 731, (0.72, 0.74, 0.76), (x, 0, z), (0, 1, 0), 14) for x, z, r in ((-560, 330, 17), (-590, 372, 10), (-520, 372, 10), (-280, 320, 17), (-250, 362, 10), (-310, 366, 10))]
    deck += [polyy([(-66, 74), (-66, 482), (352, 482), (352, 74)], 706, 724, WHITE, 8), polyy([(-56, 90), (-56, 286), (60, 330), (330, 330), (330, 90)], 723, 729, MATS, 10), polyy([(-52, 306), (-52, 466), (176, 466), (176, 350), (60, 350)], 723, 726, BLACK, 10)]
    deck += [bar((x, 728, 312 + max(0, (x + 52) * 0.4)), (min(x + 96, 176), 728, 466 - max(0, x + 96 - 176) * 1.4), 10, 5, WHITE) for x in range(-52, 150, 34)] + [bar((-52, 728, z), (176, 728, z), 9, 5, WHITE) for z in (366, 412)]
    deck += [block(-40 + 53 * k, -34 + 53 * k, 728, 731, 96, 280 if k < 2 else 324, SEAM) for k in range(7)]
    deck += [polyz([(340, 706), (352, 706), (404, 858), (392, 858)], 0, 482, WHITE), polyy([(392, 0), (392, 482), (860, 482), (888, 440), (888, 0)], 852, 868, WHITE, 6), polyz([(340, 706), (404, 862), (888, 862), (888, 806), (720, 790), (520, 700)], 474, 484, WHITE),
             *([] if LOOK else [polyz([(420, 772), (436, 822), (520, 846), (700, 852), (590, 822), (520, 770), (500, 728)], 483, 487, RED)]), *[block(640 + 40 * k, 660 + 40 * k, 867, 870, 330, 440, BLACK, 0) for k in range(5)]]
if LOOK:       # 코 앞을 가로지르는 검은 범퍼봉
    deck.append(tube([(-838, 640, 0), (-838, 640, 250), (-812, 636, 372), (-760, 634, 430)], 15, BLACK, 70, 12))
dk = both(*deck).move(0, 18, 0)
put("deck", part(dk, lambda c: c[:, 0] < 352), fig=74)
put("deck", polyy([(-66, -76), (-66, 76), (352, 76), (352, -76)], 724, 760, WHITE, 8), *[block(-40 + 53 * k, -34 + 53 * k, 760, 763, -62, 62, IRON) for k in range(7)], fig=74 if VP else 75)
if VP8:      # 의자 뒤에 앞뒤로 나란한 좁은 발판 두 줄. 뒤엣것은 시비기가 없는 사양
    for x0_, f_ in ((896, 75), (968, 76)):
        put("deck", rbox(x0_, x0_ + 68, 860, 880, -482, 482, 6, WHITE), *[block(x0_ + 14 + 22 * i, x0_ + 24 + 22 * i, 879, 883, z - 11, z + 11, GREY) for i in range(2) for z in range(-440, 441, 40)], *[drum(7, 880, 886, STEEL, (x0_ + 34, 0, z), (0, 1, 0), 6) for z in (-400, 0, 400)], fig=f_)
elif VP:     # 의자 뒤 맨 끝을 가로지르는 좁은 발판 (Fig.73, 시비기가 없는 사양)
    put("deck", rbox(900, 976, 862, 882, -482, 482, 6, WHITE), *[block(918 + 20 * i, 926 + 20 * i, 881, 885, z - 13, z + 13, GREY) for i in range(2) for z in range(-420, 421, 60)], both(polyz([(900, 800), (900, 864), (930, 864), (912, 800)], 440, 446, WHITE)), fig=76)
put("deck", part(dk, lambda c: c[:, 0] >= 352), fig=74 if VP else 76)      # 미션 뚜껑(757)이 가운데 판 밑으로 들어간다

cush = [rbox(0, 430, 0, 92, -225, 225, 34, BLACK), rbox(20, 400, 40, 116, -238, -168, 26, DARK), rbox(20, 400, 40, 116, 168, 238, 26, DARK)]
back = [rbox(0, 88, 0, 400, -212, 212, 34, BLACK), rbox(-26, 60, 30, 330, -226, -160, 24, DARK), rbox(-26, 60, 30, 330, 160, 226, 24, DARK)]
put("seat", join(cush).turn((0, 0, 1), -5).move(356, 986, 0), join(back).turn((0, 0, 1), -12).move(716, 1016, 0), tube([(420, 930, -256), (520, 930, -256), (560, 1010, -276)], 8, STEEL, 40, 8), rbox(548, 582, 1000, 1070, -290, -264, 8, ORANGE), fig=80)
put("seat", block(400, 730, 962, 986, -150, 150, FRAME, 6), both(block(380, 760, 942, 962, 116, 150, STEEL), block(396, 770, 932, 942, 108, 158, FRAME)), tube([(360, 940, -110), (330, 940, -110), (330, 940, 110), (360, 940, 110)], 7, STEEL, 20, 8), fig=81)
put("seat", both(block(400, 780, 898, 912, 120, 150, FRAME), bar((440, 870, 135), (450, 934, 135), 40, 30, FRAME, (1, 0, 0)), bar((740, 870, 135), (730, 934, 135), 40, 30, FRAME, (1, 0, 0)), *[hexbolt((x, 912, 135), (0, 1, 0), 8, 8) for x in (500, 680)]), bar((520, 905, -150), (520, 905, 150), 30, 10, FRAME), fig=82)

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
rail_ = [tube([(UP + 24, 716, ZR1 - 2), (UP + 24, 800, ZR1 - 2), (UP + 6, 880, ZR1), (UP + 6, 1126, ZR1), (UP + 240, 1126, ZR1), (UP + 240, HIGH, ZR1 - 4)], 13, WHITE, 62, 10)]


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
put("sidestep", *foot, at=[put_at(), put_at(mirror=True)], fig=79 if SIX else 77)
bolts_ = [hexbolt((x, y, ZR1 - 14), (0, 0, 1), 8, 24) for x, y in ((UP + 24, 740), (UP + 240, HIGH + 20))]
if VP8:      # 손잡이는 발판과 한 그림(Fig.79). 보조파이프(80)는 손잡이 뒤에서 나와 발판 뒤를 두르는 난간이고, 가운데에서 둘로 갈린다
    put("sidestep", *step, *rail_, *bolts_, at=[put_at(), put_at(mirror=True)], fig=78)
    fence = [tube([(UP + 240, 1000, ZR1), (842, 1006, ZR1 - 8), (846, 1008, 560), (846, 1008, 16)], 14, WHITE, 70, 12), tube([(846, 1000, 500), (846, 884, 500), (846, 884, 16)], 11, WHITE, 24, 10), block(838, 854, 884, 1014, 8, 22, WHITE, 2), rbox(832, 860, 862, 886, 484, 516, 4, WHITE), rbox(832, 860, 862, 886, 200, 232, 4, WHITE)]
    put("sidestep", both(*fence), *[bar((846, y, -20), (846, y, 20), 20, 20, STEEL) for y in (910, 990)], fig=79)
elif SIX:
    put("sidestep", *step, at=[put_at(), put_at(mirror=True)], fig=77)
else:
    put("sidestep", *step, at=[put_at(), put_at(mirror=True)], fig=78)
    put("sidestep", *rail_, *bolts_, at=[put_at(), put_at(mirror=True)], fig=79)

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
put("jointframe", case("tube"), fig=21)
put("jointframe", both(*stay, polyz([(286, 730), (290, 772), (344, 772), (344, 730)], 276, 284, FRAME, 5)), both(polyz([(-128, 560), (-128, 620), (-60, 626), (-54, 560)], 214, 222, FRAME, 5)), fig=22)

# ══ 예비묘탑재대 · 거울 · 앞 표시봉 ═════════════════════════════════
shelf = [block(-310, 310, 0, 14, z, z + 12, TRAY) for z in np.linspace(8, 306, 11)]
shelf += [block(x, x + 26, -10, 12, 0, 326, TRAY) for x in (-312, -110, 84, 286)] + [block(-312, 312, -4, 34, 0, 12, TRAY), block(-312, 312, -4, 24, 316, 328, TRAY), block(-320, -306, 0, 44, 0, 328, TRAY), block(306, 320, 0, 30, 60, 268, TRAY)]
TIER = [980, 1168, 1356, 1544][:3 if SIX else 4]
TOPS = TIER[-1] + 108
put("trays", *shelf, at=[put_at(-515, y, s * 526, s < 0) for s in (1, -1) for y in TIER], fig=167)
arch = [tube([(-700, 706, 506), (-700, TOPS, 506), (-330, TOPS, 506), (-330, 706, 506)], 17, WHITE, 90, 14)]
arch += [tube([(x, y - 14, 500), (x, y - 14, 800)], 9, GREY, 0, 8) for y in TIER for x in (-700, -330)]
arch += [block(-740, -660, 690, 722, 300, 520, WHITE, 3), block(-740, -732, 640, 722, 300, 520, WHITE), block(-370, -290, 690, 706, 440, 526, WHITE, 3)]
arch += [drum(21, 1108, 1176, WHITE, (x, 0, 506), (0, 1, 0), 16, 3) for x in (-700, -330)] + [block(-744, -656, 722, 806, 482, 530, WHITE, 4), block(-374, -286, 706, 790, 482, 530, WHITE, 4)]
put("trays", both(*arch), fig=164)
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
put("cmarker", tube([(-826, 700, 60), (-838, 760, 60), (-930, 1330, 60)], 7, BLACK, 60, 8), spin([(0, -6), (9, 0), (15, 40), (13, 190), (0, 204)], BLACK if NEW or LOOK else YELLOW, (-930, 1322, 60), (-0.16, 1, 0), 14))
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
MOUNT = len(eng)
eng += [rbox(EX - 78, EX + 106, 806, 852, 176, 232, 12, BLACK)] + [block(EX - 58 + 46 * k, EX - 52 + 46 * k, 850, 859, 184, 226, BLACK) for k in range(4)]
eng += [both(rbox(EX - 100, EX + 90, 588, 636, 178, 184, 5, FRAME)), *[drum(25, 504, 534, RUBBER, (x, 0, z), (0, 1, 0), 16, 4) for x in (EX - 160, EX + 170) for z in (-150, 196)], *[polyz([(x - 26, 534), (x + 26, 534), (EX + s * 120, 600), (EX + s * 90, 600)], z - 22, z + 22, FRAME) for x, s in ((EX - 160, -1), (EX + 170, 1)) for z in (-150, 196)]]
if NEW:      # 신모델: 엔진 부품책(0CNP7-M04690)의 그림마다 나눈 엔진. 본체 책의 Fig.1은 받침과 덮개만 남긴다
    put("engine", *eng[MOUNT:])
    for unit_, fig_, raws_ in __import__("engine76").engine(EX, EY, (EX + 34, 800)):
        put(unit_, *raws_, fig=fig_)
else:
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
if NEW:
    put("radiator", *rad)
    put("engcool", *fan, fig="E9")
else:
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
put("relay", rbox(-196, -148, 860, 970, -170, -20, 8, BLACK), block(-200, -196, 872, 958, -160, -30, GREY), rbox(-196, -150, 780, 840, -150, -40, 6, DARK), *[rbox(-214, -196, 880 + 30 * k, 902 + 30 * k, -150, -120, 3, BLACK) for k in range(3)], *wire, fig=14)
put("relay", sweep(curve([(1180, 780, -120), (1400, 850, -120), (1640, 930, -140), (1800, 760, -150), (1960, 560, -150), (2080, 330, -170)], 30), 9, BLACK, 8), *[sweep(curve([(2080, 330, -170), (2100, 300, s_ * 200), (2100, 290, s_ * (900 - D))], 16), 6, BLACK, 6) for s_ in (1, -1)], *[rbox(2084, 2116, 280, 304, z - 16, z + 16, 4, GREY) for z in (-520, 300, 760 - D)], fig=15)
put("relay", rbox(1150, 1206, 770, 800, -158, -96, 5, BLACK), rbox(1206, 1236, 774, 796, -152, -102, 4, GREY), fig=17)
put("relay", polyz([(60, 792), (60, 830), (112, 836), (118, 800)], -196, -188, STEEL, 4), rbox(66, 108, 804, 832, -188, -160, 4, BLACK), tube([(80, 806, -160), (40, 770, -140), (-60, 740, -150)], 4, BLACK, 24, 6), fig=18)
put("controller", rbox(700, 860, 640, 736, -560, -520, 8, BLACK), block(712, 848, 652, 724, -563, -560, GREY), *[rbox(716 + 48 * k, 756 + 48 * k, 616, 640, -556, -526, 3, GREY) for k in range(3)], rbox(560, 680, 646, 728, -556, -520, 8, BLACK), rbox(940, 1000, 790, 830, -90, -30, 6, BLACK), fig=19)
put("controller", polyz([(690, 744), (870, 744), (870, 700), (690, 700)], -514, -508, FRAME), block(700, 860, 736, 742, -566, -508, FRAME), polyz([(552, 736), (690, 736), (690, 700), (552, 700)], -516, -510, FRAME), *[hexbolt((x, 742, -536), (0, 1, 0), 7, 7) for x in (720, 840)], fig=227)

# ══ 미션 · 유압 ════════════════════════════════════════════════════
# 모양과 자리는 cases.py (사진·도면으로 맞춘 것). 무단변속기는 왼쪽 위, 유압펌프는 오른쪽 앞 위, 컨트롤밸브는 뒤 위, 조향은 앞을 위에서 아래로
LIFT, HORN = 90.0, (121 + DROP[0], 639 + DROP[1])
ms = case("mission")
put("mission", part(ms, lambda c: c[:, 2] >= -62), fig=23)
put("mission", part(ms, lambda c: c[:, 2] < -62), *[hexbolt((x, y, -150), (0, 0, -1), 7, 8) for x, y in ((-40, 742), (90, 748), (196, 700), (-86, 640), (-70, 560), (214, 600))], fig=24)
# 속에 든 축과 기어는 자리만 나타낸다 (Fig.25~34)
SH = lambda x, y, a, b, r_=13: drum(r_, a, b, STEEL, (x, y, 0), n=14)
put("mission", SH(-52, 690, -120, 20, 10), gear(24, -112, -98, 0, at=(-52, 690, 0)), gear(38, -40, -26, 4, at=(-52, 690, 0)), fig=25)
put("mission", SH(46, 676, -130, 150), gear(30, -84, -62, 0, at=(46, 676, 0)), gear(44, -30, -12, 4, at=(46, 676, 0)), gear(24, 30, 54, 0, at=(46, 676, 0)), fig=26)
put("mission", SH(118, 652, -130, 140), gear(52, -86, -66, 5, at=(118, 652, 0)), gear(36, -28, -10, 0, at=(118, 652, 0)), gear(58, 32, 50, 5, at=(118, 652, 0)), fig=27)
put("mission", SH(178, 690, -70, 40, 9), gear(24, -30, -12, 4, at=(178, 690, 0)), fig=28)
put("mission", SH(36, 588, -110, 110), spin([(40, 60), (56, 60), (56, 92), (40, 92), (40, 60)], (0.5, 0.51, 0.54), (36, 588, 0), n=26), gear(18, 64, 88, 0, at=(36, 588, 0)), *[gear(12, 64, 88, 0, at=(36 + 27 * math.cos(a), 588 + 27 * math.sin(a), 0)) for a in (0.5, 2.6, 4.7)], fig=29)
put("mission", SH(HORN[0], HORN[1], -150, 190), gear(70, -8, 14, 0, at=(*HORN, 0)), spin([(0, -44), (40, -44), (48, -30), (48, 34), (40, 48), (0, 48)], IRON, (*HORN, 0), n=22), *[spin([(0, 0), (20, 0), (12, 14), (0, 14)], (0.55, 0.56, 0.58), (*HORN, k * 52), (0, 0, k), n=14) for k in (1, -1)], fig=30)
put("mission", drum(13, 118, 236, STEEL, (0, 510, 84), (1, 0, 0), n=14), spin([(0, 116), (18, 116), (34, 132), (34, 138), (0, 138)], (0.55, 0.56, 0.58), (0, 510, 84), (1, 0, 0), n=18), spin([(0, 24), (50, 24), (36, 44), (0, 44)], (0.55, 0.56, 0.58), (100, 510, 30), (0, 0, 1), n=24), fig=31)
put("mission", *[drum(46 if k % 2 else 40, z, z + 4, IRON if k % 2 else GOLD, (168, 612, 0), n=26) for k, z in enumerate(range(-104, -62, 7))], drum(15, -128, -50, STEEL, (168, 612, 0), n=14), fig=33)
put("mission", drum(12, 60, 150, STEEL, (0, 640, -139), (1, 0, 0), n=14), spin([(0, 60), (16, 60), (30, 74), (30, 80), (0, 80)], (0.55, 0.56, 0.58), (0, 640, -139), (1, 0, 0), n=18), gear(34, 128, 146, 4, axis=(1, 0, 0), at=(0, 640, -139)), fig=34)
# 케이스 밖의 조작 축과 암 (Fig.36~40)
lever_ = lambda x, y, z, dx, dy, w=20: join(drum(11, z - 34 if z > 0 else z + 4, z + 4 if z > 0 else z + 34, STEEL, (x, y, 0), n=14), polyz([(x - w / 2, y - w / 2), (x - w / 3 + dx, y + dy), (x + w / 3 + dx, y + dy), (x + w / 2, y - w / 2)], z, z + 6, STEEL, 4), drum(5, z - 6, z + 14, GOLD, (x + dx, y + dy - 6, 0), n=8))
put("mission", lever_(150, 716, 142, 34, 66), SH(150, 716, -20, 130, 8), polyz([(136, 700), (128, 668), (112, 664), (112, 676), (122, 708), (150, 728)], 26, 36, IRON, 3), fig=36)
put("mission", lever_(206, 640, -158, 44, 40), SH(206, 640, -140, -60, 8), polyz([(194, 626), (176, 600), (164, 606), (186, 648), (212, 654)], -90, -80, IRON, 3), fig=37)
put("mission", lever_(-30, 580, 128, -52, 16), SH(-30, 580, 30, 120, 8), polyz([(-40, 566), (6, 560), (6, 572), (-22, 592), (-40, 592)], 40, 50, IRON, 3), fig=38)
put("mission", lever_(90, 736, -154, -36, 52), SH(90, 736, -140, 10, 8), polyz([(76, 726), (64, 690), (78, 686), (92, 716), (104, 744)], -30, -20, IRON, 3), fig=39)
put("mission", bar((52, 756, 96), (110, 770, 96), 24, 7, STEEL, (0, 1, 0)), drum(12, 740, 772, STEEL, (52, 0, 96), (0, 1, 0), 14), drum(6, 764, 780, GOLD, (106, 0, 96), (0, 1, 0), 8), fig=40)
put("hst", case("hst"), fig=41)
put("pump", case("pump"), fig=42)
put("pump", tube([(-68, 742, -188), (-68, 700, -230), (60, 716, -236), (262, 740, -120), (244, 716, 14)], 8, STEEL, 30, 8), tube([(-20, 736, -194), (-20, 744, -236), (-130, 730, -226), (-190, 726, -60), (-160, 716, 18)], 8, BLACK, 36, 8), *[drum(12, 0, 16, STEEL, c, (0, 1, 0), 6) for c in ((-68, 726, -188), (-20, 722, -194), (244, 700, 14))], fig=43)
# 유압 쿨러 (Fig.7): 라디에이터 앞의 작은 냉각관
put("pump", *[tube([(-456, 690 + 24 * k, -250), (-230, 690 + 24 * k, -250)], 6, STEEL, 0, 8) for k in range(5)], *[tube([(x, 690 + 24 * k, -250), (x + d_, 702 + 24 * k, -250), (x, 714 + 24 * k, -250)], 6, STEEL, 10, 8) for k, x, d_ in ((0, -230, 12), (1, -456, -12), (2, -230, 12), (3, -456, -12))], *[block(-456 + 14 * k, -454 + 14 * k, 684, 794, -260, -240, GREY) for k in range(1, 17)], tube([(-230, 786, -250), (-190, 770, -244), (-130, 742, -232)], 7, BLACK, 24, 8), fig=7)
put("valve", case("valve"), fig=45)
ARM, TIP = 540.0 + DROP[1], [(-156 + DROP[0], 6 + 60 * s) for s in (1, -1)]      # 피트먼암의 높이와 두 끝
ball = [(0, -18), (16, -12), (16, 12), (0, 18)]
tie = [tube([(TIP[0][0], ARM + 16, 66), (TIP[0][0] + 16, ARM + 26, 160), (-122, 556, 528)], 11, STEEL, 40, 10), spin([(0, -20), (17, -14), (17, 14), (0, 20)], GOLD, (-122, 552, 534), (0, 1, 0), 14), spin(ball, GOLD, (TIP[0][0], ARM + 16, 66), (0, 1, 0), 14)]
st = case("steer")
put("steer", part(st, lambda c: c[:, 1] >= 640), fig=44)
put("steer", part(st, lambda c: c[:, 1] < 640), fig=46)
put("steer", join(*tie), join(tube([(TIP[1][0], ARM + 16, -54), (TIP[1][0] + 16, ARM + 26, -160), (-122, 556, -528)], 11, STEEL, 40, 10), spin([(0, -20), (17, -14), (17, 14), (0, 20)], GOLD, (-122, 552, -534), (0, 1, 0), 14), spin(ball, GOLD, (TIP[1][0], ARM + 16, -54), (0, 1, 0), 14)), fig=83)
put("shift", bar((144, 756, 95), (144, 762, 172), 26, 7, STEEL, (0, 1, 0)), drum(15, 742, 770, STEEL, (144, 0, 95), (0, 1, 0), 14), bar((144, 762, 166), (-60, 770, 206), 9, 9, STEEL), fig=93)
put("shift", bar((-13, 756, 214), (-120, 768, 228), 22, 6, STEEL, (0, 1, 0)), tube([(-120, 768, 228), (-150, 790, 236), (-70, 860, 252)], 6, STEEL, 24, 8), tube([(184, 782, 148), (60, 800, 190), (-80, 846, 230)], 6, STEEL, 40, 8), polyz([(-96, 830), (-86, 884), (-66, 884), (-56, 830)], 246, 253, STEEL, 5), rbox(-104, -44, 800, 834, 232, 262, 4, FRAME), fig=95)
put("shift", tube([(54, 788, -150), (260, 806, -190), (640, 800, -200), (980, 790, -190)], 5, BLACK, 120, 8), polyz([(46, 780), (46, 800), (70, 806), (70, 786)], -156, -148, STEEL, 4), polyz([(968, 770), (968, 812), (996, 812), (996, 770)], -196, -188, STEEL, 4), fig=96)

# ══ 앞차축 · 앞바퀴 (자세한 모형의 겉모양) ═══════════════════════════
AXLE_Y = -205.0      # 앞차축 모형에서 바퀴 축의 높이
# 기계 무게로 스프링이 눌려 바퀴 쪽이 LIFT만큼 올라온 자세. 미션의 관 자리가 왼쪽은 215, 오른쪽은 -163이라 안쪽 관의 길이가 좌우로 다르다 (Fig.48의 두 케이스)
leg = [put_at(*HORN, s * 507, s < 0, -8.4) for s in (1, -1)]
gearcase, knuckle = fine("front_axle", ["47-2"], 2.0, 0.8).move(0, -111, 0), fine("front_axle", ["47-5", "47-3", "47-4"], 2.0, 0.8).move(0, LIFT - 111, 0)
hub_, stem = fine("front_axle", ["51-1", "51-2", "51-3"], 2.0, 0.8).move(0, LIFT - 111, 0), fine("front_axle", ["50-1", "50-2", "50-5"], 2.0, 0.8).move(0, LIFT - 111, 0)
put("front", hub_, at=leg, fig=51)
put("front", stem, drum(15, -LIFT, 150, STEEL, (0, 0, 0), (0, 1, 0), 16), at=leg, fig=50)
put("front", fine("front_axle", ["49-1", "49-2"], 2.0, 0.8).move(0, -111, 0), at=leg, fig=49)
post = [spin([(0, 60), (36, 60), (36, 72), (27.5, 76), (27.5, 214), (0, 214)], STEEL, (0, 0, 0), (0, 1, 0), 24), spin([(0, 214), (38, 214), (38, 226), (0, 226)], FRAME, (0, 0, 0), (0, 1, 0), 24), bar((0, 220, 0), (4, 214, -86), 44, 12, FRAME, (0, 1, 0))]
for i, reach in enumerate((507 - 215, 507 - 163)):
    p = gearcase.p.copy()
    p[:, 2] += np.interp(p[:, 2], [-400, -205, -94, 400], [231 - reach, 231 - reach, 0, 0])
    put("front", skin(join(Raw(p, gearcase.n, gearcase.c, gearcase.t), knuckle, *post)), at=[leg[i]], fig=(47, 48)[i])
disc = [spin([(0, 0), (60, 0), (66, 4), (226, 8), (232, 4), (232, 0), (0, -2)], WHITE if NEW else (0.93, 0.80, 0.16) if SIX or VP else DISC, (0, AXLE_Y, 133), (0, 0, 1), 36)] + [drum(9, 8, 11, BLACK, (150 * math.cos(a), AXLE_Y + 150 * math.sin(a), 130), n=12) for a in np.radians([90, 210, 330])]
put("fwheel", fine("front_axle", ["63-1"], 1.6, 0.68).move(0, LIFT - 111, 0), at=leg, fig=63)
put("fwheel", join(disc).move(0, LIFT - 111, 0), at=leg, fig=232)

# ══ 뒤차축 · 뒷바퀴 ════════════════════════════════════════════════
RX, RY = 1200.0, 475.0
rr = case("rear")
put("rear", part(rr, lambda c: np.abs(c[:, 2]) < 232), fig=52)
put("rear", part(rr, lambda c: (np.abs(c[:, 2]) >= 232) & (np.abs(c[:, 2]) < 440)), both(*[hexbolt((RX + 74 * math.cos(a), RY + 74 * math.sin(a), 288), (0, 0, 1), 8, 9) for a in np.arange(6) * math.pi / 3 + 0.3]), fig=53)
put("rear", part(rr, lambda c: np.abs(c[:, 2]) >= 440), both(drum(21, 220, 640, STEEL, (RX, RY, 0), n=20), gear(84, 236, 256, 6, at=(RX, RY, 0))), fig=58)
put("rear", drum(15, -262, 262, STEEL, (RX - 92, RY + 34, 0), n=16), both(gear(30, 232, 258, 0, at=(RX - 92, RY + 34, 0)), gear(54, 40, 58, 6, at=(RX - 92, RY + 34, 0)), *[drum(44, z, z + 5, IRON, (RX - 92, RY + 34, 0), n=22) for z in range(96, 160, 9)]), fig=56)
put("rear", drum(13, -120, 120, STEEL, (RX - 20, RY + 78, 0), n=14), gear(46, -16, 4, 6, at=(RX - 20, RY + 78, 0)), gear(26, 40, 62, 0, at=(RX - 20, RY + 78, 0)), fig=57)
put("rear", drum(14, -60, 96, STEEL, (RX + 14, RY + 24, 60), (1, 0, 0), n=14), gear(34, -30, -12, 6, axis=(1, 0, 0), at=(RX + 14, RY + 24, 60)), fig=60)
# 조향 암의 두 끝에서 뒤차축 밑의 사이드클러치 암으로 가는 긴 막대 (사진에서 z -54, 바닥에서 440쯤)
sc = [tube([(TIP[0][0] + 20, ARM - 8, 0), (400, ARM - 14, 0), (985, ARM - 26, 0)], 9, FRAME, 900, 10), bar((985, ARM - 26, 0), (1010, ARM - 28, 0), 24, 20, STEEL, (0, 1, 0)), bar((1006, ARM - 28, 0), (1052, 478, 6), 30, 9, STEEL, (0, 1, 0)), drum(13, ARM - 44, ARM - 10, STEEL, (1006, 0, 0), (0, 1, 0), 12), spin(ball, GOLD, (TIP[0][0], ARM - 8, 0), (0, 1, 0), 14), drum(16, 440, 500, IRON, (1056, 0, 8), (0, 1, 0), 14)]
put("sideclutch", join(*sc[1:4], *sc[5:]).move(0, 0, 66), join(*sc[1:4], *sc[5:]).move(0, 0, -54), both(bar((1012, 588, 60), (1012, 640, 100), 24, 8, STEEL, (1, 0, 0)), tube([(1012, 640, 100), (620, 690, 200), (120, 742, 246)], 5, STEEL, 80, 8)), fig=59)
put("sideclutch", join(sc[0], sc[4]).move(0, 0, 66), join(sc[0], sc[4]).move(0, 0, -54), fig=61)
put("mission", fine("shafts", ["32-2", "32-6"], 0.5, 0.75).move(*DROP), fig=32)
put("rshaft", fine("shafts", ["54-1", "54-2", "54-2b", "54-4", "54-4b", "54-5", "54-5b"], 0.5, 0.75).move(*DROP), fig=54)      # 왼쪽 아래: 미션 → 뒤차축
put("rear", fine("shafts", ["55-1", "55-8"], 0.5, 0.75).move(*DROP), fig=55)
wh = [spin([(392, -24), (430, -24), (438, -14), (438, 14), (430, 24), (392, 24), (398, 0), (392, -24)], RUBBER, n=48), drum(34, -46, 40, IRON, c=4)]
ARMS_, STEP = (5, 72) if VP else (6, 60)      # VP60의 뒷바퀴는 살이 다섯 (Fig.58, 사진)
star = [(math.cos(a) * r, math.sin(a) * r) for k in range(ARMS_) for a, r in ((math.radians(STEP * k - STEP / 2), 62), (math.radians(STEP * k - 9), 128), (math.radians(STEP * k + 9), 128))]
wh += [polyz(star, 10, 24, IRON, 5)]
for k in range(ARMS_):
    a = math.radians(STEP * k)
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
put("liftcyl", case("liftcyl"), fig=8)
put("liftcyl", tube([(774, 625, 14), (740, 640, 60), (500, 650, 70), (300, 662, 30)], 8, BLACK, 60, 8), fig=9)


def bore(x, y, z0, z1, r=26, q=15, color=FRAME):
    """가로 구멍이 뚫린 통 (핀이 끼는 자리)."""
    return spin([(q, z0), (r, z0), (r, z1), (q, z1), (q, z0)], color, (x, y, 0), n=20)


def loop(points, r=5, color=FRAME):
    """호스를 잡는 굽은 철사."""
    return tube(points, r, color, 18, 8)


# 로워링크 (Fig.71, 실물 사진): 앞 관에서 가운데로 모인 두 팔이 중간부터 벌어지고, 가운데 각관은 뒤 가로관에서 앞 위의 실린더 끝까지 간다
P0, P1 = np.array([1330.0, 505.0, 0]), np.array([1900.0, 356.0, 0])
lk = lambda t, z=0.0, y=0.0: P0 + (P1 - P0) * t + (0, y, z)
arm = [bar(lk(-0.03, 26), lk(0.40, 34), 34, 58, FRAME), bar(lk(0.38, 33), lk(0.53, 84), 34, 58, FRAME), bar(lk(0.51, 82), lk(0.97, 88), 36, 58, FRAME), bore(*lk(1)[:2], 64, 112, 31, 14), block(-1, 1, -1, 1, 0, 1, FRAME).move(*lk(0.9, 107))]
top = np.array([B[0], B[1], 0])
put("links", both(*arm), drum(25, -104, 104, FRAME, (*P0[:2], 0), c=3), both(spin([(13, 100), (25, 100), (25, 106), (13, 106), (13, 100)], STEEL, (*P0[:2], 0), n=18)), drum(19, -70, 70, FRAME, lk(0.66), n=16), bar(lk(0.66, 0, 6), line3(lk(0.66, 0, 6), top, 0.93), 38, 48, FRAME), both(bar(line3(lk(0.66, 0, 6), top, 0.86), top, 9, 52, FRAME).move(0, 0, 20)), bore(*B[:2], -26, 26, 22, 12, STEEL),
    drum(12, -122, 122, STEEL, (*P1[:2], 0), n=14), both(polyy([(P1[0] - 90, 62), (P1[0] - 20, 62), (P1[0] - 20, 65), (P1[0] - 90, 65)], P1[1] + 30, P1[1] + 32, YELLOW)), fig=71)
# 톱링크 (Fig.70, 실물 사진): 앞에 가로관과 납작한 버팀대 둘, 각관, 호스 걸이 철사 셋, 뒤에 핀 통
T0, T1 = np.array([1196.0, 742.0, 0]), np.array([1866.0, 792.0, 0])
tl = lambda t, z=0.0, y=0.0: T0 + (T1 - T0) * t + (0, y, z)
put("links", spin([(12, -112), (21, -112), (21, 112), (12, 112), (12, -112)], FRAME, T0, n=20), bar(tl(0.0), tl(0.97), 38, 38, FRAME), both(bar(tl(0.02, 66), tl(0.44, 22), 7, 34, FRAME)), bore(*T1[:2], -30, 30, 22, 12),
    loop([tl(0.46, -20, 8), tl(0.45, -74, 16), tl(0.58, -74, 20), tl(0.59, -20, 10)]), loop([tl(0.50, 20, 8), tl(0.47, 60, 40), tl(0.60, 24, 14)]), loop([tl(0.80, 44, 26), tl(0.80, -48, 26), tl(0.86, -62, 24), tl(0.89, -40, 20), tl(0.88, -20, 10)], 7), loop([tl(0.92, 20, 12), tl(0.92, 50, 14), tl(0.95, 54, 52)]),
    drum(11, -52, 52, STEEL, T1, n=14), fig=70)
# 앞 히치 (Fig.118, 실물 사진): 위에 톱링크 핀 통, 가운데 창과 볼트 구멍 둘인 가로판, 아래에 로워링크 핀 관과 세모 귀
hf = [both(polyz([(1838, 520), (1838, 812), (1884, 822), (1896, 700), (1896, 520)], 44, 52, FRAME, 8)), rbox(1836, 1842, 560, 760, -48, 48, 1, FRAME), both(bore(1866, 792, 50, 70, 20, 12)), both(polyz([(1846, 330), (1838, 520), (1896, 520), (1926, 430), (1926, 330), (1900, 312)], 40, 50, FRAME, 10)),
      rbox(1888, 1896, 540, 660, -52, 52, 2, STEEL), rbox(1886, 1918, 470, 520, -112, 112, 8, FRAME), both(spin([(0, 0), (17, 0), (17, 20), (11, 20), (11, 34), (0, 34)], STEEL, (1884, 495, 88), (-1, 0, 0), 6)), drum(24, -52, 52, FRAME, (1900, 356, 0), n=20), polyz([(1880, 330), (1900, 262), (1922, 262), (1940, 330)], -6, 6, FRAME, 8), drum(11, 50, 118, STEEL, (1870, 420, 0), n=12),
      loop([(1850, 640, 52), (1850, 640, 104), (1850, 580, 104), (1850, 580, 74)]), polyz([(1850, 700), (1850, 740), (1812, 740), (1812, 700)], -62, -54, FRAME)]
put("hitch", *hf, fig=118)
# 뒤 히치 (Fig.120): 스프링이 걸리는 긴 레버, 상자 몸통, 아래의 큰 베어링 통 (롤링 축이 지난다)
lever = [(1930, 560), (1934, 660), (1886, 790), (1896, 806), (1918, 804), (1988, 670), (1990, 560)]
hr = [polyz(lever, -30, -22, FRAME, 6), polyz(lever, 22, 30, FRAME, 6), block(1890, 1914, 776, 800, -22, 22, FRAME, 2), rbox(1922, 2002, 520, 640, -58, 58, 8, FRAME), both(polyz([(1926, 300), (1922, 560), (2006, 560), (2016, 420), (2010, 300)], 46, 56, FRAME, 6)),
      spin([(44, -52), (62, -52), (62, 40), (44, 40), (44, -52)], FRAME, (1970, 338, 0), (1, 0, 0), 28), spin([(24, -46), (43, -46), (43, -30), (24, -30), (24, -46)], STEEL, (1970, 338, 0), (1, 0, 0), 28), spin([(24, 16), (43, 16), (43, 32), (24, 32), (24, 16)], STEEL, (1970, 338, 0), (1, 0, 0), 28), loop([(1950, 640, 40), (1950, 676, 60), (1950, 676, 130)], 6), both(spin([(0, 0), (15, 0), (15, 14), (9, 14), (9, 30), (0, 30)], STEEL, (1932, 495, 88), (1, 0, 0), 6))]
put("hitch", *hr, fig=120)
# 히치 고정 (Fig.119): 센터케이스에 볼트로 붙는 받침과 롤링 축, 위에 기울기 센서
put("hitch", drum(23, 1920, 2084, STEEL, (0, 338, 0), (1, 0, 0), 20, 3), spin([(0, 0), (30, 0), (30, 8), (0, 8)], STEEL, (1908, 338, 0), (1, 0, 0), 20), polyz([(2048, 262), (2048, 392), (2060, 392), (2060, 276), (2150, 276), (2150, 262)], -122, 122, FRAME, 2), both(polyz([(2060, 276), (2060, 380), (2140, 276)], 96, 104, FRAME)), rbox(2064, 2130, 392, 402, -60, 60, 2, FRAME), rbox(2072, 2124, 402, 432, -44, 44, 5, BLACK), both(hexbolt((2106, 276, 84), (0, 1, 0), 9, 10)), fig=119)
# 롤링스프링 (Fig.121): 레버 끝에서 위 프레임 양쪽으로
put("hitch", both(hose([(1900, 790, 70), (1896, 790, 230), (1892, 790, 390)], 21, STEEL, 13, 11, 14), sweep([(1902, 792, 0), (1901, 790, 74)], 5, STEEL, 8), sweep([(1892, 790, 386), (1892, 792, 470)], 5, STEEL, 8), polyz([(1872, 776), (1872, 806), (1930, 812), (1930, 786)], 466, 472, STEEL, 5)), fig=121)
# P.T.O. 케이스는 뒤차축 케이스의 오른쪽 앞 위에 있다 (앞 반쪽은 shafts.py의 것, 뒤 반쪽은 같은 윤곽)
CX, CY, CZ = 1016.5 + DROP[0], 757.0 + DROP[1], -167.0      # 앞뒤 반쪽이 만나는 자리와 들어오는 축
put("pto", fine("shafts", ["64-3"], 1.2, 0.6, CASE).move(*DROP), case("pto_back"), fine("shafts", ["64-15", "64-28"], 0.5, 0.75).move(*DROP), fig=64)
put("pto", spin([(26, 0), (47, 0), (47, 6), (38, 12), (38, 26), (26, 26), (26, 0)], CASE, (CX + 62, CY, CZ), (1, 0, 0), 26), *[hexbolt((CX + 68, CY + 41 * math.sin(a), CZ + 41 * math.cos(a)), (1, 0, 0), 6, 7) for a in (0.5, 2.1, 3.7, 5.3)], fig=65)
put("pto", bar((CX - 138, CY + 46, CZ - 2), (CX - 138, CY + 116, CZ + 66), 9, 26, STEEL, (1, 0, 0)), drum(9, -16, 16, STEEL, (CX - 138, CY + 46, CZ - 2), (1, 0, 0), n=12), fig=100)
put("pto", tube([(CX - 60, CY + 62, CZ - 40), (CX - 60, CY + 150, CZ - 52), (CX - 90, CY + 214, CZ - 60)], 7, STEEL, 30, 10), spin([(0, -17), (9, -15), (16, -7), (17, 0), (16, 7), (9, 15), (0, 17)], RED, (CX - 94, CY + 226, CZ - 62), (0, 1, 0), 16, True), fig=99)
put("pto", tube([(CX - 138, CY + 114, CZ + 66), (740, 796, -84), (690, 800, -70)], 6, STEEL, 20, 8), rbox(596, 694, 774, 830, -104, -38, 8, BLACK), drum(20, 0, 46, DARK, (640, 802, -104), (0, 0, -1), 18, 3), block(600, 690, 768, 775, -120, -20, FRAME, 2), fig=101)      # 식부클러치를 당기는 모터


def line(p, q, t):
    return p + (q - p) * t


def ujoint(p, d):
    """십자조인트: 앞 갈래는 +x로 온 축에, 뒤 갈래는 d 방향으로 가는 축에 붙는다."""
    v = np.array(d, float) / np.linalg.norm(d)
    lean = lambda w: w.rotate((0, 0, 0), (0, 0, 1), math.degrees(math.atan2(v[1], math.hypot(v[0], v[2])))).rotate((0, 0, 0), (0, 1, 0), math.degrees(math.atan2(-v[2], v[0])))
    return join(*[cad(w, c, 0.9, 0.8) for w, c in ((S.yoke(70, 0, 16), IRON), (S.caps(), STEEL), (lean(S.quarter(S.back(S.yoke(56, 0, 17)))), IRON), (lean(S.quarter(S.caps())), STEEL))]).move(*p)


# 오른쪽: 미션 → P.T.O. 케이스(앞 식부구동축) → 식부부(뒤 식부구동축, 가운데 신축되는 곳에 부츠)
k1, k2 = np.array([CX + 150, CY, CZ]), np.array([2050.0, 372, 0])
put("mission", fine("shafts", ["35-2", "35-6"], 0.5, 0.75).move(*DROP), fig=35)
put("ptoshaft", fine("shafts", ["67-2", "67-2b", "67-2c", "67-1"], 0.5, 0.75).move(*DROP), fig=67)
put("ptoshaft", drum(15, CX + 66, CX + 96, STEEL, (0, CY, CZ), (1, 0, 0), n=16), ujoint(k1, k2 - k1), sweep([line(k1, k2, 0.06), line(k1, k2, 0.94)], 14, STEEL, 14),
    ujoint((0, 0, 0), (1, 0, 0)).turn((0, 0, 1), math.degrees(math.atan2(k2[1] - k1[1], k2[0] - k1[0]))).move(*k2), hose([line(k1, k2, 0.16), line(k1, k2, 0.27), line(k1, k2, 0.38)], 29, BLACK, 18, 14, 14), fig=66)

# ══ 식부부 ═════════════════════════════════════════════════════════
PX, PY = 2480.0, 232.0
ROWS = [900 - D - 600 * i for i in range(S.N // 2)]
arms = fine("planting", ["111-33", "111-42", "111-44", "111-34", "111-37"], 2.5, 1.0)
ro = fine("planting", ["111-5", "111-4"], 2.5, 1.0)
put("rotor", skin(fine("planting", ["102-10", "102-12", "102-3", "102-3b", "102-8"], 2.5, 1.0)), at=[put_at(PX, PY, z) for z in ROWS], fig=102)
turn = skin(join(ro, arms))
put("rotor", turn, at=[put_at(PX, PY, z) for z in ROWS], fig=111)
put("rotor", turn.flip(), at=[put_at(PX, PY, z) for z in ROWS], fig=112)
# 케이스를 각관에 다는 받침과 볼트 (Fig.106)
put("rotor", *[join(rbox(2096, 2112, 176, 262, z - 34, z + 34, 3, IRON), *[hexbolt((2096, y, z + k), (-1, 0, 0), 9, 10) for y in (194, 244) for k in (-22, 22)]) for z in ROWS], fig=106)
put("beam", fine("planting", ["w-frame"], 1.4, 0.6, ALU).move(PX, PY, 0), fig=104)
put("beam", both(polyz([(2100, 150), (2100, 268), (2232, 268), (2262, 214), (2262, 150)], 1164 - D, 1176 - D, FRAME, 6), rbox(2150, 2230, 150, 190, 1120 - D, 1164 - D, 3, FRAME)), fig=105)
SX, SY = 2160.0, 326.0       # 횡이송 나사와 종이송축의 자리: 각관 바로 뒤 위, 센터케이스 윗부분에서 오른쪽은 이송나사, 왼쪽은 종이송축 (실물 사진 8장, 부품책 Fig.108~110)
CC = 74.0 if SIX else 0.0      # 6조는 가운데에도 베벨케이스가 있어서 센터케이스가 그 왼쪽에 붙는다
put("center", join(fine("planting", ["w-center"], 1.4, 0.6, CASE).move(PX, PY, 0), drum(22, 372, 400, YELLOW, (PX - 262, 0, 24), (0, 1, 0), 16, 4), *[drum(28, a, b, CASE, (SX, SY, 0), n=22, c=2) for a, b in ((60, 92), (-92, -60))],
    drum(6, 0, 100, STEEL, (2088, 330, 0), (0, 0, -1), 10), spin([(17 * math.sin(t), -17 * math.cos(t)) for t in np.linspace(0, math.pi, 11)], (0.76, 0.07, 0.11), (2088, 330, -112), n=18)).move(0, 0, CC), fig=103)
sh = fine("planting", ["w-shafts"], 1.4, 0.6).move(PX, PY, 0)
put("pshafts", sh, both(*[drum(23, a, b, BLACK, (PX - 272, PY, 0), n=18, c=2) for a, b in (((172, 220), (482, 532)) if SIX else ((178, 228), (372, 422), (778, 828)))]), fig=107)      # 식부횡축에는 부츠가 없고 검은 이음관만 있다

# 플로트 (Fig.122 · 123), 각관에서 플로트를 잡는 귀 (Fig.124), 심는 깊이를 맞추는 축 (Fig.125)
fl = fine("planting", ["w-floats"], 1.4, 0.6, (0.88, 0.89, 0.88) if NEW or VP8 else None).move(PX, PY + 4, 0)
FZ = (0, 560, 640) if SIX else (0, 560, 640, 1010)
ear = lambda x, y, z: join(polyz([(x - 26, y), (x - 20, y + 62), (x + 20, y + 62), (x + 26, y), (x, y - 14)], z - 26, z - 21, STEEL, 4), polyz([(x - 26, y), (x - 20, y + 62), (x + 20, y + 62), (x + 26, y), (x, y - 14)], z + 21, z + 26, STEEL, 4), drum(7, z - 32, z + 32, STEEL, (x, y + 8, 0), n=10))
put("floats", part(fl, lambda c: np.abs(c[:, 2]) < 260), bar((2250, 92, 0), (2330, 128, 0), 44, 12, STEEL), drum(9, -40, 40, STEEL, (2250, 100, 0), n=10), fig=122)
put("floats", part(fl, lambda c: np.abs(c[:, 2]) >= 260), both(*[bar((2250, 92, z), (2330, 128, z), 34, 10, STEEL) for z in FZ[1:]]), fig=123)
put("floats", both(*[ear(2140, 92, z) for z in FZ[1:]]), ear(2140, 92, 0), fig=124)
dz = 1120 - D
put("floats", tube([(2176, 196, -dz), (2176, 196, dz)], 15, FRAME, 0, 14), both(*[join(bar((2176, 196, z + k), (2330, 134, z + k), 7, 26, FRAME), drum(8, z + k - 8, z + k + 8, STEEL, (2330, 134, 0), n=10)) for z in FZ[1:] for k in (-24, 24)]), *[bar((2176, 196, k), (2330, 134, k), 7, 26, FRAME) for k in (-24, 24)],
    *([polyz([(2162, 190), (2146, 282), (2150, 300), (2170, 296), (2192, 204)], 262 + CC, 270 + CC, FRAME, 4), drum(10, 258 + CC, 290 + CC, STEEL, (2156, 286, 0), n=12), tube([(2150, 290, 280 + CC), (2070, 360, 280 + CC), (1880, 700, 280 + CC)], 9, FRAME, 40, 10), drum(14, 0, 60, BLACK, (1880, 700, 280 + CC), (-0.49, 0.87, 0), 14, 4)] if VP else
      [polyz([(2022, 340), (2032, 362), (2126, 296), (2158, 278), (2192, 200), (2182, 180), (2166, 184), (2138, 256), (2110, 276)], 246 + CC, 276 + CC, FRAME, 3), *[drum(4, 240 + CC, 282 + CC, STEEL, q, n=8) for q in ((2036, 346, 0), (2076, 318, 0))]]), both(rbox(2158, 2194, 178, 222, 330 - 14, 330 + 14, 3, FRAME)), fig=125)


# ── 정지로터 (Fig.113~117, 분해한 실물 사진) ──
def fin(points, o, ez, eu, t, color):
    """얇은 판 하나 (앞뒷면만)."""
    q = np.asarray(points, float)
    c = q.mean(0)
    en = np.cross(ez, eu)
    out = []
    for s in (1, -1):
        v = np.array([o + ez * a + eu * b + en * s * t / 2 for a, b in (c, *q)])
        k = np.array([(0, m + 1, (m + 1) % len(q) + 1) for m in range(len(q))])
        n = np.cross(v[k[0][1]] - v[0], v[k[0][2]] - v[0])
        out.append(Raw(v, np.tile(en * s, (len(v), 1)), color, k if n @ (en * s) > 0 else k[:, ::-1]))
    return join(*out)


def slab(points, o, ez, eu, th, color, rim=True):
    """ez·eu 평면에 그린 납작한 조각(가운데에서 모든 꼭짓점이 보이는 모양)에 두께를 준다."""
    q = np.asarray(points, float)
    en, out, c = np.cross(ez, eu), [], q.mean(0)
    at = lambda a, b, s: o + ez * a + eu * b + en * s * th / 2
    area = sum(q[i][0] * q[(i + 1) % len(q)][1] - q[(i + 1) % len(q)][0] * q[i][1] for i in range(len(q)))
    if area < 0: q = q[::-1]
    for s in (1, -1):
        v = np.array([at(*c, s), *[at(a, b, s) for a, b in q]])
        k = np.array([(0, m + 1, (m + 1) % len(q) + 1) for m in range(len(q))])
        out.append(Raw(v, np.tile(en * s, (len(v), 1)), color, k if s > 0 else k[:, ::-1]))
    if rim:
        v, n, k = [], [], []
        for m in range(len(q)):
            a, b = q[m], q[(m + 1) % len(q)]
            e = b - a
            no = ez * e[1] - eu * e[0]
            no = no / (np.linalg.norm(no) or 1)
            r = len(v)
            v += [at(*a, -1), at(*b, -1), at(*b, 1), at(*a, 1)]; n += [no] * 4; k += [(r, r + 1, r + 2), (r, r + 2, r + 3)]
        out.append(Raw(np.array(v), np.array(n), color, np.array(k)))
    return join(*out)


def paddles(z0, count):
    """네모 축에 끼우는 노란 로터(지름 120, 너비 50) 여러 개. 조각마다 가지 여섯이 바깥으로 갈수록 벌어져 톱니 날이 되고, 날은 옆 조각과 줄지어 이어진다 (Fig.113, 실물 사진)."""
    web = [(-9, 12), (-5.5, 19), (-5.5, 27), (-9, 34), (-16, 39), (-24.6, 41.5), (-24.6, 46), (24.6, 46), (24.6, 41.5), (16, 39), (9, 34), (5.5, 27), (5.5, 19), (9, 12)]
    comb_ = [(-24.6, -2), (24.6, -2)] + [q for k in (2, 1, 0) for q in ((-24.6 + (k + 1) * 16.4, 9), (-24.6 + (k + 0.76) * 16.4, 16), (-24.6 + (k + 0.4) * 16.4, 17.5), (-24.6 + (k + 0.12) * 16.4, 13))] + [(-24.6, 9)]
    out, ez = [], np.array([0, 0, 1.0])
    for i in range(count):
        z = z0 + (i + 0.5) * 50
        out.append(rbox(-14.5, 14.5, -14.5, 14.5, z - 22, z + 22, 1, YELLOW))
        for k in range(6):
            a = math.radians(60 * k + 15)
            d, t = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
            out += [slab(web, np.array([0, 0, z]), ez, d, 5, YELLOW), slab(comb_, d * 44 + (0, 0, z), ez, d * 0.9 + t * 0.436, 5, YELLOW)]
    return join(*out)


LX, LY, SW = 1812.0, 112.0, 9.5      # 가운데 자리와, 양쪽이 뒤로 젖혀진 각도
IN, OUT = (10, 9) if VP8 else (10, 4) if LOOK else (7, 7) if SIX else (10, 10)      # 한쪽에 끼우는 로터 개수: 베어링 안쪽, 바깥쪽 (부품표: 8조 39개, 6조 27개, VP60SDX 28개, VP80DX 38개)
RB = 90 + IN * 50 + 28                                         # 베어링(암)이 있는 자리
RL = RB + 28 + OUT * 50


def rotors(near):
    """한쪽 로터. 8조와 6조는 한쪽만 가운데에 한 개를 덜 끼우고 그 자리에 칼라를 둔다."""
    skip = 0 if near or LOOK else 1
    return join(paddles(90 + skip * 50, IN - skip), paddles(RB + 28, OUT), *([drum(24, 92, 138, BLACK, n=20)] if skip else []), block(-12, 12, -12, 12, 60, RL + 5, BLACK), spin([(0, 0), (24, 0), (24, 5), (0, 5)], BLACK, (0, 0, 84), n=18),
                spin([(20, -24), (44, -24), (46, -20), (46, 20), (44, 24), (20, 24), (20, -24)], IRON, (0, 0, RB), n=26), bar((6, 40, RB), (16, 120, RB), 16, 30, IRON, (1, 0, 0)), bar((12, 96, RB), (30, 330, RB), 12, 34, FRAME, (1, 0, 0)),
                # 로터 바로 뒤에 나란히 붙는 판(메인프레임). 위에서 보면 노란 로터가 앞으로 드러난다
                polyz([(40, 78), (44, 90), (78, 88), (112, 52), (112, 40), (106, 40), (106, 50), (75, 81), (50, 83), (46, 74)], 62, RL, BLACK), rbox(0, 60, 84, 92, RB - 26, RB + 26, 3, BLACK),
                *[hexbolt((58, 90, RB + s * 16), (0, 1, 0), 7, 6) for s in (-1, 1)]).turn((0, 1, 0), SW)


bev = [rbox(-58, 58, -44, 46, -56, 56, 16, CASE), both(spin([(0, 56), (36, 56), (36, 62), (29, 68), (29, 84), (0, 84)], CASE, n=24), *[hexbolt((40 * math.cos(a), 34 * math.sin(a), 50), (0, 0, 1), 7, 16) for a in (0.9, 2.3, 3.9, 5.4)]), spin([(0, 40), (30, 40), (26, 66), (20, 66), (20, 58), (0, 58)], CASE, (0, 6, 0), (-1, 0.35, 0), 22), drum(11, 50, 92, STEEL, (0, 6, 0), (-1, 0.35, 0), 14),
       polyz([(-24, 46), (-24, 54), (4, 54), (46, 92), (92, 92), (92, 84), (50, 84), (10, 46)], -58, 58, FRAME), *[hexbolt((x, y, z), (0, 1, 0), 9, 8) for x, y, z in ((-10, 54, -34), (-10, 54, 34), (68, 92, 0))]]
s_, c_ = math.sin(math.radians(SW)), math.cos(math.radians(SW))
PX_, PZ_ = LX + 30 * c_ + RB * s_, RB * c_ - 30 * s_      # 암의 위 끝: 두 암을 잇는 가로 파이프(37번)가 지난다
put("levelrotor", join(rotors(True), rotors(False).flip(), *bev).move(LX, LY, 0), tube([(PX_, LY + 330, -PZ_ - 24), (PX_, LY + 330, PZ_ + 24)], 10, FRAME, 1, 12), both(drum(9, PZ_ - 26, PZ_ + 26, STEEL, (PX_, LY + 330, 0), n=12), tube([(PX_, LY + 338, PZ_ - 40), (1880, 600, PZ_ - 40), (1806, 806, min(PZ_ - 40, 540))], 12, FRAME, 60, 10)), fig=113)
E0, E1 = np.array([1290.0, 520.0, 60]), np.array([LX - 86, LY + 38, 0])
at_ = lambda t: line3(E0, E1, t)
put("levelrotor", ujoint(E0, E1 - E0), sweep([at_(0.05), at_(0.95)], 13, STEEL, 12), hose([at_(0.10), at_(0.27), at_(0.45)], 25, BLACK, 17, 14, 18), sweep([at_(0.45), at_(0.66)], 18, BLACK, 14), hose([at_(0.64), at_(0.70), at_(0.76)], 38, BLACK, 15, 16, 10), hose([at_(0.76), at_(0.82), at_(0.87)], 42, BLACK, 15, 16, 10),
    ujoint((0, 0, 0), (1, 0, 0)).turn((0, 0, 1), math.degrees(math.atan2((E1 - E0)[1], (E1 - E0)[0]))).move(*at_(0.93)), *[drum(28, -5, 5, STEEL, at_(t), E1 - E0, 16) for t in (0.10, 0.45)], fig=114)
put("levelrotor", tube([(1300, 700, 250), (1500, 690, 300), (1700, 560, 330), (1838, 470, 330)], 6, BLACK, 120, 8), sweep([(1838, 470, 330), (1868, 440, 330)], 4, STEEL, 8), polyz([(1846, 420), (1860, 500), (1886, 506), (1900, 420)], 336, 344, STEEL, 4), drum(9, 320, 352, STEEL, (1872, 440, 0), n=10), fig=115)
put("levelrotor", both(polyz([(1690, 70), (1682, 330), (1698, 362), (1706, 362), (1690, 330), (1698, 70)], 400, 640, BLACK), *[hexbolt((1686, y, z), (-1, 0, 0), 8, 6) for y in (150, 290) for z in (450, 590)], bar((1700, 330, 520), (1836, 360, 520), 40, 6, FRAME)), fig=116)
put("levelrotor", both(polyz([(1960, 176), (1960, 262), (2000, 284), (2030, 262), (2030, 200), (2000, 176)], 1168 - D, 1174 - D, STEEL, 6), hexbolt((1996, 240, 1174 - D), (0, 0, 1), 9, 8)), fig=117)

TOP4, MID3 = (1640.0, 1092.0), (1806.0, 826.0)
pf = [bar((*TOP4, 0), (*TOP4, 1150 - D), 44, 44, FRAME), bar((*MID3, 0), (*MID3, 1150 - D), 46, 46, FRAME), tube([(2100, 262, 1172 - D), (2078, 420, 1172 - D), (1640, 1116, 1172 - D)], 24, FRAME, 90, 12), rbox(2040, 2150, 262, 380, 1130 - D, 1210 - D, 6, FRAME), *[hexbolt((x, 380, 1170 - D), (0, 1, 0), 9, 9) for x in (2060, 2130)],
      bar((*TOP4, 420), (*MID3, 420), 12, 44, FRAME, (0, 0, 1)), *[bar((TOP4[0], TOP4[1] + 20, z), (TOP4[0] - 50, TOP4[1] + 96, z), 30, 18, FRAME, (0, 0, 1)) for z in (360, 940 - D)], *[loop([(MID3[0], MID3[1] + 22, z - 40), (MID3[0] - 20, MID3[1] + 66, z - 40), (MID3[0] - 20, MID3[1] + 66, z + 40), (MID3[0], MID3[1] + 22, z + 40)]) for z in (240, 700)]]
put("pframe", both(*pf), polyz([(1790, 850), (1840, 850), (2010, 640), (2010, 560), (1960, 560)], -52, 52, FRAME), both(bar((1812, 806, 170), (1960, 600, 30), 12, 60, FRAME, (0, 0, 1))), fig=160)
# 프레임에 다는 작은 받침들 (Fig.159): 롤링실린더 귀, 커플러, 연결 레버
put("pframe", polyz([(1694, 940), (1690, 1010), (1660, 1070), (1700, 1070), (1748, 1010), (1748, 940)], 22, 30, STEEL, 6), polyz([(1694, 930), (1690, 1000), (1740, 1000), (1740, 930)], -392, -384, STEEL, 6), both(bar((1640, 1068, 640), (1606, 930, 640), 40, 8, STEEL, (0, 0, 1))), rbox(1590, 1622, 890, 960, 610, 670, 5, BLACK), tube([(1606, 960, 610), (1560, 1010, 560), (1540, 1040, 440)], 9, BLACK, 60, 8), fig=159)
put("guards", both(tube([(2076, 330, 1236 - D), (2092, 104, 1240 - D), (2566, 56, 1240 - D)], 15, FRAME, 90, 12), rbox(2052, 2100, 300, 372, 1206 - D, 1244 - D, 5, FRAME), drum(20, 1206 - D, 1262 - D, STEEL, (2076, 336, 0), n=14, c=3)), fig=162)

# ── 각관 위의 조절 장치들 (Fig.126~129) ──
# 모터가 나사를 돌려 보스를 위아래로 옮긴다. 흰 뚜껑이 뒤 위를 보고, 나사는 앞 아래로 기울었다. 왼쪽 것이 식부깊이(Fig.126), 센터케이스 쪽이 픽업 조정(Fig.129): 실물 사진과 부품표(모터와 나사부츠 2개가 두 그림에 따로 있고, 모터커버는 126에만 있다)
LEAN, FOOT = 23.6, (1990.0, 262.0, 0.0)
tip = lambda r: r.turn((0, 0, 1), -LEAN).move(*FOOT)


def adjuster(z):
    """조절 모터 하나: 아래 베어링, 부츠 둘 사이의 보스, 기어통과 흰 뚜껑, 옆으로 누운 모터, 구멍 둘인 받침."""
    y = (0, 1, 0)
    return tip(join(drum(22, -14, 14, CASE, (0, 0, z), y, 18, 3), drum(8, 10, 160, STEEL, (0, 0, z), y, 12), *[hose([(0, s, z), (0, s + 27, z), (0, s + 54, z)], 18, BLACK, 9, 14, 20) for s in (16, 104)], rbox(-20, 20, 74, 100, z - 22, z + 22, 5, IRON), drum(7, -42, -20, STEEL, (0, 87, z), (1, 0, 0), 12),
                    drum(43, 164, 186, IRON, (0, 0, z), y, 30, 3), spin([(0, 186), (49, 186), (49, 198), (45, 202), (40, 202), (38, 199), (13, 199), (11, 203), (0, 203)], GREY, (0, 0, z), y, 36), *[bar((14 * math.cos(t), 200, z + 14 * math.sin(t)), (37 * math.cos(t), 200, z + 37 * math.sin(t)), 3, 3, GREY) for t in np.arange(0, 2 * math.pi, math.pi / 3)],
                    drum(21, 36, 88, DARK, (-14, 170, z), (0, 0, -1), 20, 5), rbox(38, 64, 176, 181, z - 40, z + 40, 2, STEEL), *[ringed(8, 2.5, STEEL, (52, 182, z + k), y, 14, 6) for k in (-26, 26)], *[hexbolt((40, 186, z + k), y, 6, 6, STEEL) for k in (-44, 44)]))


Z126, Z129 = 325.0 + CC, 188.0 + CC
if VP:      # 모터 하나와 두 레버가 지나는 레버가이드 (VP60SDX 책 Fig.120)
    plate = [(2134, 266), (2088, 266), (1950, 520), (1926, 640), (1968, 652), (2040, 530), (2136, 330)]
    put("pickup", adjuster(Z129), *[polyz(plate, z + CC, z + 4 + CC, FRAME, 6) for z in (250, 330)], bar((1938, 640, 252 + CC), (1938, 640, 332 + CC), 46, 4, FRAME, (0.25, 1, 0)), rbox(2092, 2134, 266, 271, 250 + CC, 334 + CC, 1, FRAME), tip(rbox(-48, -45, 10, 196, Z129 - 62, Z129 + 56, 1, BLACK)), tip(rbox(-48, 40, 206, 209, Z129 - 62, Z129 + 56, 1, BLACK)), fig=126)
else:
    lid_ = S.box(-47, -44, -22, 206, 116 + CC, 404 + CC)
    for z in (Z126, Z129):
        lid_ = lid_.cut(S.box(-60, -30, 28, 158, z - 8, z + 8))
    hood = [(-47, 206), (-44, 206), (-30, 222), (-14, 300), (-66, 322), (-67, 318), (-20, 298), (-34, 224)]
    put("pickup", adjuster(Z126), tip(join(cad(lid_, BLACK, 1.2, 0.6), *[rbox(-46, 0, 60, 206, z, z + 2.5, 1, BLACK) for z in (116 + CC, 401.5 + CC)], polyz(hood, 100 + CC, 436 + CC, BLACK), *[polyz([(-47, 206), (-30, 222), (-14, 300), (-66, 322)], z, z + 3, BLACK) for z in (100 + CC, 433 + CC)],
        *[hexbolt((-47, v, z), (-1, 0, 0), 9, 9, DARK) for v, z in ((-8, 132 + CC), (-8, 190 + CC), (-8, 300 + CC), (-8, 388 + CC), (192, 132 + CC), (192, 388 + CC), (88, Z126), (88, Z129))])), tube([(2046, 420, 400 + CC), (2050, 380, 440 + CC), (2096, 300, 452 + CC), (2112, 272, 470 + CC)], 9, BLACK, 24, 10), fig=126)
# 승강센서 (Fig.127): 센터케이스 오른쪽 각관 위. 홈이 난 검은 팔, 옅은 판 둘과 ㄷ자 판, 스프링 둘, 오른쪽 끝에 센서
put("pickup", rbox(2084, 2136, 266, 306, -236, -194, 3, FRAME), *[bar((2108, 304, z), (2034, 412, z), 5, 34, FRAME) for z in (-234, -196)], bar((2060, 392, -215), (2034, 424, -215), 42, 5, FRAME), *[polyz([(2030, 322), (2012, 436), (2036, 452), (2078, 384), (2096, 330)], z, z + 4, STEEL, 6) for z in (-262, -172)], *[polyz([(2052, 330), (2040, 400), (2064, 404), (2092, 344)], z, z + 3, STEEL, 4) for z in (-246, -187)], bar((2050, 402, -246), (2050, 402, -184), 26, 3, STEEL),
    *[drum(6, a, b, STEEL, q, n=10) for a, b, q in ((-284, -156, (2066, 350, 0)), (-270, -160, (2030, 420, 0)))], *[hose([(2032, 424, z), (2046, 384, z), (2062, 346, z)], 8, GOLD, 5, 10, 24) for z in (-254, -179)], rbox(2044, 2088, 330, 372, -312, -284, 5, BLACK), drum(10, -340, -312, BLACK, (2066, 344, 0), n=12, c=2), tube([(2066, 344, -338), (2080, 330, -380), (2108, 290, -420), (2112, 274, -470)], 7, BLACK, 40, 10),
    loop([(2066, 350, -276), (2112, 352, -276), (2124, 300, -276), (2138, 290, -240)], 6, STEEL), tube([(2036, 332, -168), (2030, 200, -150), (2090, 128, -70), (2140, 110, -30)], 6, STEEL, 40, 8), fig=127)
rk = [sweep(curve([(2300, 96, z), (2360, 78, z), (2420, 40, z), (2440, 22, z)], 8), 3.2, STEEL, 6) for z in np.linspace(1030 - D, 1090 - D, 7)]
put("pickup", both(*rk, rbox(2286, 2308, 88, 106, 1022 - D, 1098 - D, 3, FRAME), bar((2296, 100, 1060 - D), (2206, 236, 1060 - D), 26, 8, FRAME, (0, 0, 1)), rbox(2190, 2226, 268, 300, 1036 - D, 1084 - D, 4, IRON)), both(tube([(2208, 284, 940 - D), (2208, 284, 1040 - D)], 9, STEEL, 0, 10)), join(rbox(2050, 2112, 266, 312, 470, 530, 8, CASE), polyz([(2066, 300), (2052, 366), (2070, 372), (2094, 304)], 528, 535, STEEL, 4), rbox(2062, 2096, 306, 338, 456, 474, 4, BLACK), tube([(2054, 362, 540), (2140, 320, 560), (2200, 288, 600)], 5, STEEL, 40, 8)).move(0, 0, CC), fig=128)
# 픽업 조정 (Fig.129): 식부케이스 위에 얹혀 도는 긴 관과, 보스에서 관까지 가는 납작한 레버
PIPE = (2290.0, 270.0)
put("pickup", tube([(*PIPE, -1100 + D), (*PIPE, 1100 - D)], 10, FRAME, 0, 14), *[join(drum(15, z - 34 + k, z - 26 + k, BLACK, (*PIPE, 0), n=14, c=2), bar((*PIPE, z - 20 + k), (PIPE[0] - 30, PIPE[1] - 34, z - 20 + k), 16, 7, FRAME, (0, 0, 1))) for z in ROWS for k in (0, 60)],
    *([polyz([(2280, 262), (2284, 280), (2200, 302), (2196, 286)], 222 + CC, 228 + CC, FRAME, 4), tube([(2198, 294, 232 + CC), (2060, 350, 232 + CC), (1862, 712, 232 + CC)], 8, STEEL, 40, 10), drum(13, 0, 50, BLACK, (1862, 712, 232 + CC), (-0.48, 0.88, 0), 14, 4)] if VP else
      [adjuster(Z129), polyz([(2024, 340), (2030, 358), (2130, 306), (2204, 290), (2292, 282), (2292, 262), (2198, 270), (2124, 286)], 224 + CC, 231 + CC, FRAME, 4), drum(6, 206 + CC, 238 + CC, STEEL, (2032, 346, 0), n=10), tube([(*PIPE, 424 + CC), (2262, 292, 392 + CC), (2214, 296, 372 + CC), (2210, 296, 336 + CC)], 8, FRAME, 14, 10)]), fig=129)

# ── 롤링 (Fig.10~13): 수평을 맞추는 실린더와 밸브 ──
put("rolling", spin([(0, 0), (24, 0), (28, 6), (28, 190), (24, 196), (0, 196)], DARK, (1720, 960, -60), (0, 0, -1), 20), sweep([(1720, 960, -256), (1720, 960, -380)], 10, STEEL, 12), spin([(9, -8), (18, -8), (18, 8), (9, 8), (9, -8)], STEEL, (1720, 960, -388), (1, 0, 0), 16), *[rbox(1706, 1734, 984, 1000, z - 9, z + 9, 3, DARK) for z in (-84, -232)], fig=11)
put("rolling", rbox(1690, 1750, 930, 1000, -60, 20, 8, CASE), *[join(drum(15, 0, 50, BLACK, (1720, 1000, z), (0, 1, 0), 14, 3), drum(6, 50, 60, STEEL, (1720, 1000, z), (0, 1, 0), 10)) for z in (-30, 4)], *[drum(8, 0, 14, STEEL, (1690, 948, z), (-1, 0, 0), 6) for z in (-44, -20, 4)], rbox(1734, 1752, 1006, 1034, -40, 14, 3, BLACK), fig=10)
put("rolling", *[sweep(curve(p, 30), 7, BLACK, 8) for p in ([(440, 690, -40), (700, 776, -70), (1100, 800, -70), (1420, 850, -70), (1640, 930, -50), (1690, 960, -20)], [(440, 660, -80), (700, 744, -92), (1100, 776, -92), (1420, 826, -92), (1620, 900, -80), (1690, 948, -44)])], tube([(1700, 1000, -20), (1700, 1016, -50), (1712, 1000, -84)], 5, STEEL, 14, 8), tube([(1706, 1000, 10), (1700, 1030, -120), (1712, 1000, -232)], 5, STEEL, 40, 8), fig=12)
put("rolling", drum(12, 0, 26, BLACK, (1744, 1034, -60), (0, 1, 0), 14, 3), tube([(1744, 1036, -60), (1744, 1000, -60), (1736, 980, -58)], 5, BLACK, 14, 8), fig=13)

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


def tline(a, b, off, z, step=70):
    """묘탑재대 면을 따라 가는 줄 하나 (전선·스프링)."""
    q = tpath(a, b, off, step)
    return np.c_[q, np.full(len(q), z)]


LEN, HALF = 1385.0, S.N / 2 * PITCH
SLIDE, GROOVE = ((0.84, 0.77, 0.63), (0.66, 0.58, 0.45)) if NEW or LOOK else (WHITE, (0.50, 0.53, 0.55))      # 신모델의 묘탑재대는 나무색
# 8조는 오른쪽 여섯 칸과 접히는 왼쪽 두 칸이 따로다 (Fig.131 · 141). 6조는 한 판이고, 도면도 한 벌이라 조각 이름을 하나씩만 쓴다.
SPLIT = 2 * PITCH
SIDES = [(-HALF, HALF, dict(plate=131, whole=140, shaft=134, bearing=144, belt=145, clutch=137, rod=133, hold=148, fix=138))] if SIX else [
    (-HALF, SPLIT, dict(plate=131, whole=130, shaft=134, bearing=135, belt=136, clutch=137, rod=133, hold=139, fix=138)), (SPLIT, HALF, dict(plate=141, whole=140, shaft=143, bearing=144, belt=145, clutch=146, rod=142, hold=148, fix=147))]


def on_tray(r, s, off=0.0, z=0.0):
    """묘탑재대 면 위에 놓기: 만들 때의 x는 아래쪽, y는 면에서 나오는 쪽(뒤 위)."""
    a, b = tpath(s, s + 1)[[0, -1]]
    d = (a - b) / np.linalg.norm(a - b)
    m = np.array([[d[0], -d[1], 0], [d[1], d[0], 0], [0, 0, 1.0]])
    return Raw(r.p @ m.T + (*(a + np.array([-d[1], d[0]]) * off), z), r.n @ m.T, r.c, r.t)


for a, b, f in SIDES:
    own = [k for k in LANES[:-1] if a - 1 <= k * PITCH < b - 1]
    tb = [strip(tpath(0, LEN), tpath(0, LEN, -7), a, b, SLIDE)]
    for k in own:
        z0 = k * PITCH
        # 모판이 미끄러지는 골: 높이가 달라야 압축할 때 줄무늬가 뭉개지지 않는다
        zs, hill = z0 + 20 + np.arange(16) * 16.6, [tpath(560, LEN - 130, 6), tpath(560, LEN - 130, 11)]
        tb.append(surf([[(*q, z) for q in hill[i % 2]] for i, z in enumerate(zs)], lambda i, j: GROOVE if i % 2 == 0 else SLIDE))
        # 벨트가 도는 창 사이의 살 (실물 사진)
        tb += [strip(tpath(60, 548, 4), tpath(60, 548, -2), z0 + PITCH / 2 - 9, z0 + PITCH / 2 + 9, SLIDE)] + [on_tray(block(-22, 22, 0, 5, -6, 6, FRAME), s_, 4, z0 + PITCH / 2) for s_ in (180, 420)]
        # 뒷면 (실물 사진): 줄무늬, 두 벨트 사이의 묘보급센서와 전선
        tb += [strip(tpath(590, LEN - 30, -6, 400), tpath(590, LEN - 30, -10, 400), z0 + 46 + 40 * i, z0 + 51 + 40 * i, GROOVE) for i in range(6)]
        tb += [on_tray(rbox(-46, 40, -26, -8, z0 + 133, z0 + 145, 3, BLACK), 300), on_tray(block(-60, -46, -24, -10, z0 + 132, z0 + 146, WHITE), 300), sweep(tline(180, 720, -18, z0 + 139, 180), 3.5, BLACK, 5)]
    # 뒷면을 가로지르는 것들: 아래 보강레일, 흰 배선커버, 바퀴가 타는 위 L형레일. 자리는 사진에서 벨트 길이로 재었다
    tb += [strip(tpath(6, 44, -8), tpath(6, 44, -30), a, b, FRAME), strip(tpath(704, 742, -36), tpath(704, 742, -62), a, b, WHITE), strip(tpath(914, 958, -36), tpath(914, 958, -44), a, b, ALU), strip(tpath(914, 922, -44), tpath(914, 922, -72), a, b, ALU)]
    # 칸마다 두 줄로 서는 빨간 리브
    tb += [strip(tpath(0, LEN, -7), tpath(0, LEN, -36), k * PITCH + i - 4, k * PITCH + i + 4, RED) for k in LANES for i in (-15, 15) if a - 1 <= k * PITCH + i <= b + 1]
    put("table", *tb, fig=f["plate"])
    put("table", *[strip(tpath(0, LEN, 30 if abs(k) < S.N / 2 else 44), tpath(0, LEN, -4), k * PITCH - 6 + (6 if k * PITCH == a and a > -HALF else 0), k * PITCH + 6, RED) for k in LANES if a - 1 <= k * PITCH <= b + 1 and not (k * PITCH == b and b < HALF)], fig=f["whole"])
    # 아래 위 레일에 거는 받침 (Fig.138 · 147)
    c = (a + b) / 2
    put("table", *[join(on_tray(polyz([(-46, -8), (-46, -46), (40, -58), (52, -8)], z - 5, z + 5, STEEL, 6), s_), on_tray(drum(16, z - 11, z + 11, WHITE, (0, -56, 0), n=14), s_)) for s_ in (118, 1000) for z in (a + 139, c + 139, b - 151)], fig=f["fix"])
    fd = []
    for i in own:
        for k in range(2):
            z0 = i * PITCH + 24 + 126 * k
            # 벨트는 창을 지나 위아래로 돈다. 겉에는 모판을 무는 돌기가 줄지어 있다 (실물 사진)
            top, low = tpath(70, 540, 9), tpath(70, 540, -33)
            fd += [strip(top, tpath(70, 540, 5), z0, z0 + 104, BLACK), strip(tpath(70, 540, -29), low, z0, z0 + 104, BLACK)]
            for s_ in range(100, 530, 42):
                for off, up in ((9, 6), (-33, -6)):
                    fd += [on_tray(stud(up, 4, MAT).move(z=z0 + 14 + 25.3 * i), s_ + 21 * (i % 2), off) for i in range(4)]
            fd += [on_tray(spin([(0, -50), (21, -50), (21, 50), (0, 50)], BLACK, (0, -12, z0 + 52), n=14), s_) for s_ in (72, 538)]
            fd += [on_tray(spin([(0, -3), (18, -3), (18, 3), (0, 3)], CASE, (0, -12, z0 + 52 + i), n=14), 538) for i in (-54, 54)]
    put("tablefeed", *fd, fig=f["belt"])
    p1, p2 = tpath(66, 80, -34), tpath(530, 544, -34)
    put("tablefeed", drum(12, a - (20 if a == -HALF else -8), b + (20 if b == HALF else -8), STEEL, (*p1[0], 0), n=14), drum(9, a - (10 if a == -HALF else -8), b + (10 if b == HALF else -8), STEEL, (*p2[0], 0), n=12), *[drum(17, z - 5, z + 5, IRON, (*p1[0], 0), n=12) for z in (a + 40, b - 40)],
        # 벨트를 위로 당기는 스프링: 빨간 리브의 긴 구멍에 걸린 위쪽 파이프를 당긴다 (실물 사진)
        *[hose(tline(552, 652, -30, k * PITCH + i, 50), 9, STEEL, 13, 8, 12) for k in LANES for i in (-26, 26) if a - 1 <= k * PITCH + i <= b + 1], fig=f["shaft"])
    put("table", *[on_tray(sweep([(30 * math.cos(t) * 1.4, -34 + 20 * math.sin(t), k * PITCH + i) for t in np.linspace(0, 2 * math.pi, 15)], 6, RED, 5), 530) for k in LANES for i in (-15, 15) if a - 1 <= k * PITCH + i <= b + 1], fig=f["plate"])
    put("tablefeed", *[join(on_tray(rbox(-24, 24, -52, -14, z - 9, z + 9, 5, CASE), 70), on_tray(rbox(-20, 20, -48, -14, z - 8, z + 8, 5, CASE), 536)) for z in [k * PITCH for k in own] + ([b] if b == HALF else [])], fig=f["bearing"])
    two = [k for k in own[::2]]
    put("tablefeed", *[join(spin([(12, -20), (24, -20), (24, -4), (20, 0), (24, 4), (24, 20), (12, 20)], GOLD, (*p1[0], k * PITCH + PITCH - 44), n=14), hose([(*p1[0], k * PITCH + PITCH - 78), (*p1[0], k * PITCH + PITCH - 90), (*p1[0], k * PITCH + PITCH - 104)], 18, STEEL, 8, 12, 6), on_tray(bar((0, -44, k * PITCH + PITCH - 44), (96, -66, k * PITCH + PITCH - 44), 8, 16, STEEL), 70 + 96)) for k in two], fig=f["clutch"])
    q = tpath(24, 40, 40)[0]
    put("press", sweep([(*q, a + 10), (*q, b - 10)], 5, STEEL, 8), *[on_tray(polyz([(-6, 0), (-10, 46), (10, 46), (14, 0)], z - 4, z + 4, STEEL, 3), 30) for z in (a + 24, c, b - 24)], fig=f["rod"])
    q = tpath(556, 570, 62)[0]
    put("press", sweep([(*q, a + 10), (*q, b - 10)], 8, STEEL, 10), *[strip(tpath(548, 580, 74), tpath(548, 580, 28), k * PITCH - 8, k * PITCH + 8, FRAME) for k in LANES if a - 1 <= k * PITCH <= b + 1 and not (k * PITCH == b and b < HALF)], *[on_tray(polyz([(-30, 0), (-30, 40), (10, 58), (30, 20), (30, 0)], z - 3, z + 3, STEEL, 4), 90) for z in (a + 12, b - 12)], fig=f["hold"])

# 묘탑재대를 옆으로 밀고 올리는 것들: 캠과 아암 (Fig.132 · 153 · 154 · 155), 모판을 떠내는 판을 꽂아 두는 자리 (Fig.165)
p1 = tpath(66, 80, -34)
if not SIX:
    put("table", polyz([(-34, -20), (-26, 22), (0, 34), (30, 18), (14, -4), (-4, -30)], -10, 10, STEEL, 6).move(*p1[0], 250), hose([(*p1[0], 224), (*p1[0], 206), (*p1[0], 188)], 20, STEEL, 9, 12, 7), rbox(-26, 26, -30, 26, 270, 290, 5, CASE).move(*p1[0], 0), fig=132)
    put("table", *[on_tray(rbox(-16, 16, -40, -8, z - 24, z + 24, 4, CASE), s_) for s_ in (640, 700) for z in (-HALF + 30, HALF - 30)], fig=155)
    put("table", on_tray(join(polyz([(-150, 32), (-150, 38), (150, 38), (150, 32)], 0, 3, STEEL), polyz([(-140, 4), (-140, 60), (-126, 60), (-126, 14), (126, 14), (126, 60), (140, 60), (140, 4)], 6, 12, BLACK)), 900, 0, -HALF - 22), fig=165)
# 묘대아암 (Fig.153): 이송나사의 나르는 블록에 달린 볼트와 묘탑재대를 잇는 받침 하나
put("table", join(polyz([(2214, 280), (2212, 306), (2276, 356), (2300, 336), (2296, 312), (2232, 280)], -346, -340, FRAME, 5), bar((2268, 352, -372), (2268, 352, -314), 5, 30, FRAME, (0.6, 0.8, 0)), *[hexbolt((2266, 350, z), (-0.8, 0.6, 0), 7, 7) for z in (-364, -322)]).move(0, 0, CC), fig=153)
put("tablefeed", tube([(*p1[0], -40), (p1[0][0] - 60, p1[0][1] + 30, -40), (p1[0][0] - 96, p1[0][1] + 6, -40)], 9, STEEL, 24, 10), polyz([(p1[0][0] - 22, p1[0][1] - 22), (p1[0][0] - 16, p1[0][1] + 40), (p1[0][0] + 16, p1[0][1] + 40), (p1[0][0] + 22, p1[0][1] - 22)], -52, -44, STEEL, 6), drum(16, -58, -36, IRON, (p1[0][0] - 96, p1[0][1] + 6, 0), n=14), fig=154)
# 종이송축 (Fig.108): 센터케이스에서 왼쪽으로만 간다. 케이스 쪽 이음과 갈고리 둘
hook = lambda z: join(drum(19, z - 9, z + 9, CASE, (SX, SY, 0), n=18, c=2), sweep(curve([(SX + 4, SY - 12, z), (SX + 13, SY - 38, z), (SX + 8, SY - 60, z), (SX - 12, SY - 70, z), (SX - 28, SY - 62, z)], 14), np.linspace(9, 6, 13), CASE, 10))
put("lateral", join(drum(13, 92, 392, CASE, (SX, SY, 0), n=18), drum(20, 92, 126, IRON, (SX, SY, 0), n=18, c=2), drum(4, -26, 26, STEEL, (SX, SY, 109), (0, 1, 0), 8), hook(142), hook(338)).move(0, 0, CC), fig=108)
put("tabletop", *[strip(tpath(LEN - 20, LEN + 190, 14 if k % 2 else 10), tpath(LEN - 20, LEN + 190, 2), z0 + 20 + 32 * k, z0 + 42 + 32 * k, RED) for z0 in [i * PITCH for i in LANES[:-1]] for k in range(8)],
    strip(tpath(LEN + 176, LEN + 200, 26), tpath(LEN + 176, LEN + 200, -4), -HALF - 6, HALF + 6, RED), strip(tpath(LEN - 10, LEN + 20, 8), tpath(LEN - 10, LEN + 20, -4), -HALF - 6, HALF + 6, RED), fig=149)
put("tabletop", *[on_tray(join(bar((0, 6, z), (0, 62, z), 60, 5, STEEL, (1, 0, 0)), drum(5, z - 34, z + 34, STEEL, (0, 62, 0), n=8)), LEN + 120) for z in [(k + 0.5) * PITCH for k in LANES[:-1]]], fig=150)
pr, pc = [], []
for i in LANES[:-1]:
    z, line_ = i * PITCH + PITCH / 2, tpath(60, 560, 62, 90)
    pr += [sweep(np.c_[line_, np.full(len(line_), z + k)], 4, STEEL, 6) for k in (-80, 0, 80)]
    pc += [on_tray(join(block(-14, 14, 54, 74, z + k - 9, z + k + 9, BLACK, 2), block(-4, 4, 74, 82, z + k - 12, z + k + 12, BLACK)), 548) for k in (-80, 80)]
put("press", *pr, fig=152)
put("press", *pc, fig=151)
put("rail", rbox(2336, 2374, 256, 296, D - 1180, 1180 - D, 7, ALU, "|Z"), block(2330, 2340, 240, 262, D - 1180, 1180 - D, ALU), both(bar((2352, 262, 700 - D), (PX - 300, PY + 10, 700 - D), 30, 14, FRAME, (0, 0, 1))), fig=156)
put("rail", both(rbox(2338, 2372, 258, 294, 1182 - D, 1330 - D, 6, ALU, "|Z"), rbox(2330, 2346, 236, 262, 1196 - D, 1316 - D, 3, STEEL), hexbolt((2355, 294, 1210 - D), (0, 1, 0), 8, 8)), fig=157)
put("rail", *[join(block(2374, 2384, 258, 288, z - 14, z + 14, STEEL), block(2384, 2402, 258, 266, z - 14, z - 8, STEEL), block(2384, 2402, 258, 266, z + 8, z + 14, STEEL)) for z in ROW], fig=158)
# 횡이송 나사 (Fig.109): 센터케이스에서 오른쪽으로만 간다. 부츠 - 묘탑재대를 나르는 블록 - 부츠, 부츠 양 끝마다 클램프 (실물 사진)
def clamp(z):
    return join(ringed(29, 3, STEEL, (SX, SY, z), (0, 0, 1), 26, 6), drum(29.5, z - 5, z + 5, STEEL, (SX, SY, 0), n=26), rbox(SX - 8, SX + 10, SY + 28, SY + 40, z - 5, z + 5, 2, STEEL))


put("lateral", join(drum(13, -640, -92, STEEL, (SX, SY, 0), n=16), *[hose([(SX, SY, a), (SX, SY, (a + b) / 2), (SX, SY, b)], 30, BLACK, 11, 20, 60) for a, b in ((-94, -264), (-336, -588))], *[clamp(z) for z in (-99, -259, -341, -583)],
    drum(33, -330, -270, CASE, (SX, SY, 0), n=24, c=3), rbox(SX - 22, SX + 18, SY + 10, SY + 70, -320, -280, 6, CASE), polyz([(SX - 6, SY - 26), (SX + 20, SY + 22), (SX + 72, SY - 20), (SX + 76, SY - 44), (SX + 52, SY - 48)], -316, -284, CASE, 6), drum(8, -372, -268, STEEL, (SX + 62, SY - 33, 0), n=12), *[drum(13, a, b, STEEL, (SX + 62, SY - 33, 0), n=6) for a, b in ((-284, -274), (-330, -318), (-358, -346))]).move(0, 0, CC), fig=109)
# 베어링 (Fig.110): 각관 위에 볼트로 서는 받침 둘. 이송나사의 오른쪽 끝과 종이송축의 왼쪽 끝
foot = lambda z: join(drum(33, z - 20, z + 20, CASE, (SX, SY, 0), n=26, c=3), polyz([(2094, 266), (2094, 280), (2112, 286), (SX - 26, SY + 14), (SX + 6, SY - 30), (2134, 282), (2134, 266)], z - 12, z + 12, CASE, 4), rbox(2094, 2134, 266, 280, z - 46, z + 46, 5, CASE), *[hexbolt((2114, 280, z + k), (0, 1, 0), 9, 9) for k in (-32, 32)])
put("lateral", join(foot(-612), foot(396), drum(22, 416, 420, IRON, (SX, SY, 0), n=20)).move(0, 0, CC), fig=110)
# 유니트클러치조작 (Fig.163): 커버를 벗긴 실물 사진대로. 사진의 자리(px)를 원판 가운데에서 재서 쓴다: x는 묘탑재대 아래쪽, y는 왼쪽, z는 보는 사람 쪽
def cp(u, v, z=None):
    q = ((1110 - v) * 0.37, (725 - u) * 0.37)
    return q if z is None else (*q, z)


def cam_r(deg):
    """섹터기어 앞 원판의 반지름: 아암 롤러가 타는 쪽(아래)만 낮다. deg는 +x에서 잰 각도."""
    return 97 - 32 * min(1.0, max(0.0, (62 - abs(deg)) / 10))


cam = cq.Workplane("XY").polyline([(cam_r(d) * math.cos(math.radians(d)), cam_r(d) * math.sin(math.radians(d))) for d in range(-180, 180, 6)]).close().extrude(8)
for c in range(0, 360, 60):      # 살 여섯 사이의 창
    mid = (c + 180) % 360 - 180
    out = min(cam_r(mid - 23), cam_r(mid + 23)) - 14
    cam = cam.cut(cq.Workplane("XY").polyline([(r * math.cos(math.radians(c + d)), r * math.sin(math.radians(c + d))) for r, ds in ((26, (13, 0, -13)), (out, (-23, -12, 0, 12, 23))) for d in ds]).close().extrude(8))
cl = [cad(cam.translate((0, 0, -10)), GREY, 1.2, 0.62), drum(102, -20, -13, DARK, n=36), drum(15, -13, 9, STEEL, n=16, c=2),
    polyz([cp(*q) for q in ((440, 1075), (395, 1180), (385, 1240), (480, 1340), (560, 1420), (690, 1490), (750, 1490), (870, 1410), (990, 1330), (1150, 1235), (1155, 1195), (1045, 1080), (1000, 960), (930, 885), (520, 885))], -31, -23, CASE, 4),
    *[drum(8, -23, 24, CASE, cp(u, v, 0), n=12) for u, v in ((1020, 1085), (1135, 1215), (980, 1295))], drum(11, -23, 10, GOLD, cp(720, 1440, 0), n=6), *[drum(8, -23, 2, STEEL, cp(u, v, 0), n=6) for u, v in ((440, 1100), (470, 1300))],
    # 와이어를 잡는 검은 받침과 레일에 거는 귀
    polyz([cp(*q) for q in ((330, 785), (1155, 785), (1155, 860), (1085, 900), (1095, 1005), (1070, 1035), (1045, 1025), (1000, 895), (960, 868), (540, 868), (480, 930), (395, 1130), (350, 1140), (335, 1105), (350, 1000), (330, 880))], -21, -15, BLACK, 4),
    *[block(*sorted((cp(0, 870)[0], cp(0, 775)[0])), *sorted((cp(u - 8, 0)[1], cp(u + 8, 0)[1])), -21, 20, BLACK) for u in (338, 1147)], *[block(*sorted((cp(0, 795)[0], cp(0, 715)[0])), *sorted((cp(u - 68, 0)[1], cp(u + 68, 0)[1])), -15, -11, CASE) for u in (475, 1022)],
    # 스프링과 종이송 와이어
    drum(9, -2, 18, STEEL, cp(665, 1045, 0), n=12), hose([cp(655, 1040, 13), cp(560, 1000, 13), cp(468, 958, 13)], 9.5, IRON, 12, 10, 20), bar(cp(300, 900, 2), cp(265, 975, 2), 34, 5, BLACK, (0, 0, 1)),
    sweep(curve([cp(468, 958, 13), cp(380, 940, 10), cp(270, 915, 4), cp(190, 872, -6), cp(70, 790, -20), cp(45, 640, -26), cp(90, 380, -26)], 16), 4, GREY, 6),
    # 모터: 위쪽(예비묘판 쪽)으로 누워 있다
    drum(25, 0, 82, GREY, cp(395, 1400, -4), (-1, 0, 0), 18, 4), drum(6, 82, 96, GREY, cp(395, 1400, -4), (-1, 0, 0), 10, 1), rbox(*sorted((cp(0, 1400)[0], cp(0, 1255)[0])), *sorted((cp(455, 0)[1], cp(295, 0)[1])), -24, 14, 6, IRON), drum(18, -22, 6, IRON, cp(425, 1225, 0), n=16, c=2), drum(9, 0, 42, BLACK, cp(262, 1325, -6), (-1, 0, 0), 12, 2)]
# 조작아암: 롤러 · 축 · 와이어 핀, 와이어가 가는 길. 6조는 노란 와이어 것이 없어 셋이다 (부품책의 아암 수와 와이어 색)
ARMS = [((628, 935), (675, 895), (640, 797), GREY, [(338, 810), (190, 815), (95, 765), (62, 640), (110, 330)]), ((540, 1003), (545, 955), (510, 850), BLACK, [(338, 855), (200, 885), (55, 915), (22, 840), (40, 640), (75, 330)]),
        ((830, 925), (797, 890), (855, 795), WHITE, [(1147, 768), (1290, 766), (1440, 748), (1490, 640), (1415, 420), (1405, 220)]), ((930, 995), (925, 940), (965, 822), YELLOW, [(1147, 815), (1290, 806), (1460, 765), (1512, 640), (1445, 420), (1430, 220)])]
for roll, pivot, pin, color, way in ARMS[:3] if SIX else ARMS:
    cl += [drum(9, -12, 6, STEEL, cp(*roll, 0), n=14), drum(4, 6, 16, GOLD, cp(*roll, 0), n=8), bar(cp(*roll, 9), cp(*pivot, 9), 15, 6, GREY, (0, 0, 1)), bar(cp(*pivot, 9), cp(*pin, 9), 15, 6, GREY, (0, 0, 1)), *[drum(9, 6, 12, GREY, cp(*q, 0), n=12) for q in (roll, pivot, pin)],
        drum(7, 12, 17, GOLD, cp(*pivot, 0), n=12), drum(4, 12, 22, STEEL, cp(*pin, 0), n=8), sweep(np.array([cp(*pin, 17), cp(way[0][0], way[0][1], 10)]), 2, STEEL, 6), drum(6, -9, 14, GOLD, cp(*way[0], 10), (0, 1, 0), 8),
        sweep(curve([cp(*q, z) for q, z in zip(way, [10, 6, -8] + [-26] * 4)], 16), 4.5, color, 6)]
# 겉은 흰 유니트클러치커버가 덮는다: 둥근 접시 아래로 넓어지는 판. 따로 만든 조각이라 (_lid) 고르면 비치고, 분해하면 벗겨진다
lid = [spin([(0, 54), (66, 54), (71, 46), (115, 40), (122, 26), (117, 26), (111, 35), (66, 41), (0, 48)], WHITE, n=40), polyz([(46, -112), (90, -124), (134, -172), (150, -172), (150, 172), (134, 172), (90, 124), (46, 112)], 27, 35, WHITE, 6)]


def on_back(rs):
    """원판을 묘탑재대 면에 눕히고 뒤로 보게."""
    r = join(*rs)
    return on_tray(Raw(r.p[:, [0, 2, 1]] * (1, -1, 1), r.n[:, [0, 2, 1]] * (1, -1, 1), r.c, r.t), 1110, -44, 0 if SIX else -60)


put("clutch", on_back(cl), fig=163)
put("clutch", on_back(lid), fig="163_lid")

# ══ 마커 ═══════════════════════════════════════════════════════════
MZ = 1262.0 - D
gear = [ringed(142, 9, YELLOW, (0, 0, 0), (0, 1, 0), 30, 8), drum(26, -12, 12, YELLOW, (0, 0, 0), (0, 1, 0), 16, 3)]
for k in range(6):
    a = math.radians(60 * k)
    d, t = np.array([math.cos(a), 0, math.sin(a)]), np.array([-math.sin(a), 0, math.cos(a)])
    gear += [bar(d * 20, d * 140, 16, 9, YELLOW), bar(d * 146 - t * 34, d * 170 + t * 34, 8, 44, YELLOW)]
arm_ = [tube([(2060, 420, MZ), (1812, 900, MZ), (1770, 1060, MZ), (1742, 1330, MZ + 70), (1700, 1424, MZ + 80)], 11, FRAME, 90, 10), tube([(2050, 440, MZ), (1862, 804, MZ)], 16, FRAME, 0, 10), rbox(1764, 1800, 1010, 1070, MZ - 22, MZ + 22, 6, BLACK), *[drum(7, MZ - 30, MZ + 30, STEEL, (x, y, 0), n=10) for x, y in ((1782, 1024), (1782, 1056))], polyz([(1796, 1000), (1790, 1052), (1836, 1064), (1846, 1010)], MZ + 24, MZ + 30, STEEL, 5)]
put("marker", both(*arm_), fig=171)
# 풍차 (Fig.172): 가운데 구멍이 난 테와 물받이 날개 여섯
put("marker", both(join(gear, spin([(0, -20), (14, -20), (14, 26), (8, 32), (0, 32)], STEEL, (0, 0, 0), (0, 1, 0), 12), *[ringed(70, 5, YELLOW, (0, 0, 0), (0, 1, 0), 24, 6)]).turn((0, 0, 1), 22).turn((1, 0, 0), 14).move(1694, 1446, MZ + 82)), fig=172)
cov = S.soft(S.soft(cq.Workplane("XY").polyline([(1990, 330), (1966, 470), (2010, 570), (2090, 590), (2150, 540), (2160, 360), (2110, 316)]).close().extrude(96).translate((0, 0, 1206 - D)), "|Z", 24), ">Z", 18)
put("markerunit", both(cad(cov, BLACK, 1.2, 0.5), bar((2060, 420, 1296 - D), (2060, 420, 1250 - D), 60, 60, FRAME), drum(20, 60, 118, DARK, (2130, 560, 1240 - D), (0.3, 1, 0), 16, 3), polyz([(1960, 520), (1940, 620), (1966, 636), (1990, 610), (1994, 540)], 1300 - D, 1307 - D, FRAME, 5), drum(9, 1290 - D, 1330 - D, STEEL, (1962, 616, 0), n=10)), fig=168)

# ══ 측조시비기 (F 사양) ═════════════════════════════════════════════
HZ, DH = [z * 0.835 for z in ROW], D * 0.835
TUB = (0.33, 0.33, 0.36) if NEW else (0.80, 0.82, 0.82)      # 신모델의 비료통은 짙게 비치는 색
MX = 40.0      # 통과 롤은 프레임보다 이만큼 뒤
hp, low, rolls = [], [], []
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
    hp += [block(1103, 1108, 1350, 1480, z - 5, z + 5, BLACK), block(1103, 1112, 1400, 1412, z - 60, z + 60, BLACK)]
    rolls.append(join(rbox(905, 1015, 1158, 1212, z - 50, z + 50, 8, DARK), drum(20, z - 66, z - 50, STEEL, (962, 1184, 0), n=14), spin([(0, 0), (22, 0), (22, 12), (14, 18), (0, 18)], BLACK, (905, 1186, z), (-1, 0, 0), 14), *[hexbolt((x, 1158, z + k), (0, -1, 0), 5, 5) for x in (916, 1004) for k in (-40, 40)]))
    low.append(join(spin([(0, 1118), (30, 1118), (58, 1150), (58, 1160), (0, 1160)], BLACK, (960, 0, z), (0, 1, 0), 20), drum(27, 1070, 1120, BLACK, (985, 0, z), (0, 1, 0), 16, 4), drum(21, 0, 80, BLACK, (1010, 1096, z), (1, -0.1, 0), 14, 3)))
lid = [rbox(796, 1114, 1518, 1544, s_ * (504 - DH / 2) - 500 + DH / 2, s_ * (504 - DH / 2) + 500 - DH / 2, 9, DARK) for s_ in (1, -1)] + [block(1112, 1124, 1500, 1530, s_ * (504 - DH / 2) - 60, s_ * (504 - DH / 2) + 60, BLACK, 2) for s_ in (1, -1)]
put("hopper", join(*hp, *lid).move(MX, 0, 0), fig=205)
if VP8:      # 비료통을 들어 올릴 때 받쳐 주는 가스스프링 하나 (Fig.211)
    put("hopper", tube([(1010, 1010, 250), (1010, 1130, 250)], 11, BLACK, 0, 14), tube([(1010, 1130, 250), (1010, 1204, 250)], 6, STEEL, 0, 12), rbox(1000, 1020, 996, 1016, 240, 260, 3, STEEL), rbox(1000, 1020, 1198, 1222, 240, 260, 3, STEEL), block(994, 1001, 956, 1008, 206, 294, FRAME, 3), fig=206)
else:
    put("hopper", both(join(tube([(800, 1240, 300), (800, 1420, 300)], 10, STEEL, 0, 12), drum(15, 1236, 1262, IRON, (800, 0, 300), (0, 1, 0), 12), drum(13, 1410, 1430, BLACK, (800, 0, 300), (0, 1, 0), 12))), fig=206)
put("hopper", both(polyz([(1156, 1070), (1162, 1230), (1120, 1252), (1114, 1246), (1154, 1224), (1148, 1070)], 20, 880 - DH, WHITE)), fig=207)
put("hopper", *[join(drum(11, 0, 26, BLACK, (1098, 1290, z), (1, 0, 0), 12, 2), tube([(1124, 1290, z), (1150, 1276, z), (1150, 1240, z)], 4, BLACK, 14, 6)) for z in HZ], fig=181)
put("meter", join(*low).move(MX, 0, 0), fig=186)
FIGS = (187, 188, 189, 190, 191)
for k, f in enumerate(FIGS):
    own = [q for i, q in enumerate(rolls) if min(4, int(i * 5 / len(rolls))) == k]
    put("meter", join(*own).move(MX, 0, 0), fig=f)
put("meter", drum(9, DH - 900, 900 - DH, STEEL, (962, 1184, 0), n=10), rbox(920, 1000, 1100, 1180, -36, 36, 8, CASE), drum(30, 1010, 1080, DARK, (962, 0, 0), (0, 1, 0), 20, 4), rbox(940, 984, 996, 1012, -22, 22, 4, BLACK), fig=192)
put("meter", tube([(880, 1120, 60), (820, 1150, 60), (800, 1200, 60)], 8, STEEL, 24, 10), spin([(0, 0), (14, 0), (16, 12), (12, 34), (0, 38)], BLACK, (800, 1198, 60), (-0.2, 1, 0), 14), polyz([(866, 1080), (866, 1140), (900, 1150), (910, 1080)], 52, 58, STEEL, 5), fig=193)
put("meter", *[sweep(curve([(905 + MX - 20, 1186, z), (884, 1150, z * 0.8), (880, 1090, z * 0.5), (896, 1070, z * 0.2)], 16), 4, BLACK, 6) for z in HZ], fig=194)
put("airtank", drum(47, DH - 930, 930 - DH, GREY, (1140, 1050, 0), n=24, c=3), *[ringed(47, 5, BLACK, (1140, 1050, z), (0, 0, 1), 20, 6) for z in (DH - 926, 926 - DH)], *[join(ringed(48, 3, STEEL, (1140, 1050, z + 26), (0, 0, 1), 20, 6), drum(18, 40, 66, BLACK, (1140, 1050, z), (-0.6, 0.8, 0), 12)) for z in HZ], fig=196)
put("blower", join(drum(52, 1060, 1150, DARK, (1080, 1080, 0), c=8), drum(20, 1150, 1164, BLACK, (1080, 1080, 0), n=16, c=4)).move(0, 0, -DH), fig=182)
put("blower", join(spin([(0, 962), (104, 962), (122, 976), (122, 1046), (104, 1060), (0, 1060)], WHITE, (1080, 1080, 0), (0, 0, 1), 30), *[ringed(123, 3, GREY, (1080, 1080, z), (0, 0, 1), 28, 6) for z in (990, 1032)], rbox(1080, 1200, 1150, 1206, 972, 1050, 12, WHITE), rbox(1040, 1120, 960, 990, 950, 1060, 6, FRAME), hose([(1140, 1050, 926), (1116, 1060, 946), (1090, 1070, 966)], 50, BLACK, 14, 16, 8)).move(0, 0, -DH), fig=183)
put("blower", join(tube([(1080, 1130, 1130), (1000, 1190, 1100), (900, 1130, 980), (880, 1070, 800)], 6, BLACK, 60, 8), rbox(866, 906, 1070, 1100, 700, 780, 5, BLACK), tube([(886, 1070, 700), (886, 1062, 400), (900, 1070, 60)], 6, BLACK, 60, 8)).move(0, 0, -DH * 0.6), fig=184)
put("blower", tube([(900, 1050, -200), (1200, 980, -230), (1500, 900, -250), (1700, 700, -240), (1960, 480, -230)], 6, BLACK, 160, 8), rbox(1940, 1980, 456, 490, -250, -210, 5, BLACK), fig=185)
z9 = 940 - DH
put("fframe", both(bar((860, 1046, 0), (860, 1046, z9), 40, 40, FRAME), bar((1046, 1000, 0), (1046, 1000, z9), 40, 40, FRAME), bar((860, 1046, z9 - 10), (1046, 1000, z9 - 10), 12, 60, FRAME), bar((860, 1046, 300), (1046, 1000, 300), 12, 40, FRAME), *[polyz([(1030, 960), (1030, 1040), (1100, 1040), (1100, 1000), (1070, 960)], z - 4, z + 4, FRAME, 5) for z in (180, 460, 740 - DH)]), fig=197)
put("fframe", both(bar((930, 780, 560), (866, 1030, 560), 44, 44, FRAME, (1, 0, 0)), bar((1080, 780, 560), (1046, 985, 560), 44, 44, FRAME, (1, 0, 0)), *[hexbolt((x, 780, z), (0, 1, 0), 9, 10) for x in (912, 1100) for z in (536, 584)]), fig=180)
put("fframe", both(bar((846, 1226, 10), (846, 1226, z9 - 30), 26, 26, FRAME), bar((1128, 1226, 10), (1128, 1226, z9 - 30), 26, 26, FRAME), *[bar((846, 1226, z), (1128, 1226, z), 8, 40, FRAME) for z in (40, 420, z9 - 40)], bar((846, 1060, z9 - 30), (846, 1220, z9 - 30), 26, 26, FRAME, (1, 0, 0)), tube([(846, 1230, 180), (846, 1286, 180), (846, 1286, 320), (846, 1230, 320)], 9, FRAME, 18, 8)), fig=198)
put("fframe", both(polyz([(838, 1060), (838, 1216), (842, 1216), (842, 1060)], 60, z9 - 60, WHITE)), fig=195)
HO = [hose([(1126, 1088, z * 0.835), (1230, 1066, z * 0.86), (1520, 968, z * 0.93), (1760, 800, z * 0.98), (1960, 560, z), (2170, 300, z), (2300, 128, z)], 25, CREAM, 44, 9, 34) for z in ROW]
put("fhoses", *HO, *[drum(29, -22, 22, BLACK, (1150, 1084, z * 0.84), (1, -0.2, 0), 14, 3) for z in ROW], fig=201)
put("fhoses", *[join(ringed(33, 4, FRAME, (1640, 890, z * 0.955), (0.8, -0.6, 0), 18, 6), bar((1640, 924, z * 0.955), (1640, 1076, z * 0.955), 6, 16, FRAME, (1, 0, 0))) for z in ROW], fig=202)
put("fhoses", *[tube([(1806, 800, z * 0.985 + 34), (1800, 700, z * 0.985 + 36), (1830, 690, z * 0.985), (1850, 716, z * 0.985 - 34)], 5, STEEL, 24, 8) for z in ROW], fig=204)
f3, f1, f2 = [], [], []
for z in ROW[:S.N // 2]:
    f3 += [polyz([(2262, 20), (2276, 150), (2326, 150), (2356, 60), (2352, 16)], z - 9, z + 9, BLACK, 4), drum(30, 116, 166, DARK, (2302, 0, z), (0, 1, 0), 16, 4), bar((2284, 150, z), (2130, 210, z), 16, 14, FRAME), hexbolt((2300, 120, z + 9), (0, 0, 1), 8, 8)]
    f1 += [bar((2380, 30, z - 40), (2430, 40, z - 6), 5, 34, STEEL), bar((2350, 70, z - 24), (2386, 40, z - 38), 5, 20, STEEL)]
    f2 += [bar((2380, 30, z + 40), (2430, 40, z + 6), 5, 34, STEEL), bar((2350, 70, z + 24), (2386, 40, z + 38), 5, 20, STEEL)]
put("furrow", both(*f3), fig=203)
put("furrow", both(*f1), fig=199)
put("furrow", both(*f2), fig=200)

# ══ 신모델에 따로 사서 다는 묘매트살포기(TS08 · TS06, 부품책 0CNP7-M04340) ═══
if NEW:
    from sprayer import sprayer
    for unit_, fig_, *raws_ in sprayer(S.N):
        put(unit_, *raws_, fig=fig_)
    # 접는 자리의 받침 (Fig.12): 묘탑재대 앞에 선 두 기둥과 집게, 갈고리. 사이의 가로봉은 이앙기 것이다
    ST = (290 * (S.N / 2 - 2) - 116, 290 * (S.N / 2 - 3) - 164)
    for z in ST:
        a_, b_ = on_tray(spin([(0, 0), (1, 1)], BLACK), 470, 150, z).p.mean(0), on_tray(spin([(0, 0), (1, 1)], BLACK), 905, 120, z).p.mean(0)
        put("spstay", tube([(2420, 330, z), (2392, 470, z), a_, b_, b_ + (-10, 26, 0)], 13, BLACK, 60, 12), on_tray(join(drum(20, z - 34, z + 34, BLACK, n=16, c=4), hose([(-24, 14, z - 26), (-24, 14, z), (-24, 14, z + 26)], 9, STEEL, 7, 8, 8), bar((-26, 0, z - 30), (-26, 0, z + 30), 16, 8, STEEL)), 926, 128),
            polyz([(2404, 318), (2380, 470), (2398, 474), (2436, 330)], z - 18, z - 13, BLACK, 5), polyz([(2404, 318), (2380, 470), (2398, 474), (2436, 330)], z + 13, z + 18, BLACK, 5), *[hexbolt((2412, y, z + 18), (0, 0, 1), 9, 9) for y in (344, 380)], fig="P12")
    put("spstay", on_tray(join(tube([(0, 0, 0), (-210, 34, 0), (-236, 60, 6), (-216, 82, 10)], 6, STEEL, 16, 8), block(-24, 20, -34, 8, -14, 14, STEEL), drum(8, -22, 22, STEEL, (0, -10, 0), n=10)), 960, 66, ST[0] + 150), fig="P12")
    # 디바이더 바 (Fig.11): 이앙기의 묘누름봉을 가로질러 잇는 가는 봉과 이음쇠. 8조는 세 토막, 6조는 두 토막
    BARS = [(-HALF + 20, -8), (8, HALF - 20)] if SIX else [(-HALF + 20, -298), (-282, 298 + 270), (298 + 286, HALF - 20)]
    q = tpath(330, 340, 64)[0]
    put("spbar", *[join(sweep([(*q, a), (*q, b)], 5, STEEL, 8), *[drum(11, z - 9, z + 9, BLACK, (*q, 0), n=12, c=2) for z in (a + 40, b - 40)]) for a, b in BARS], fig="P11")

    # 약제살포기 PS01: 부품책이 아직 없어 사진대로만. 식부부 뒤, 가운데에서 조금 오른쪽
    import ps01
    PSX, PSY, PSZ, PSK = 2606.0, 392.0, -195.0, 1.12      # 넓은 덮개가 식부부 폭의 4분의 1쯤 (사진)
    for unit_, raws_ in ps01.pieces().items():
        r_ = join(*raws_)
        put("psbody" if unit_ == "psstay" else unit_, Raw(r_.p * PSK, r_.n, r_.c, r_.t).move(PSX, PSY, PSZ))
    put("psbody", *[bar((PSX, PSY + 20, PSZ + k), (2470, 470, PSZ + k), 34, 8, FRAME) for k in (-96, 96)])

# ══ VP60 계열에만 있는 것 ═══════════════════════════════════════════
if VP:
    # 시비기: P.T.O. 케이스에서 십자조인트로 올라와(Fig.160) 마찰구동(167)에서 빠르기를 바꾸고, 기어(176)를 지나 줄마다 있는 롤로 간다
    BZ, CASTING = -250.0, (0.40, 0.42, 0.45)
    j0, j1 = np.array([CX + 6, 752.0, -214.0]), np.array([946.0, 938.0, BZ])
    up_ = ujoint((0, 0, 0), (1, 0, 0)).turn((0, 0, 1), 90)
    put("fdrive", up_.move(*j0), up_.move(*j1), sweep([line(j0, j1, 0.12), line(j0, j1, 0.88)], 11, STEEL, 12), sweep([line(j0, j1, 0.34), line(j0, j1, 0.62)], 17, DARK, 14), drum(15, 716, 736, STEEL, (j0[0], 0, j0[2]), (0, 1, 0), 14), fig="v160")
    put("fdrive", polyz([(884, 962), (884, 1024), (908, 1092), (922, 1100), (980, 1100), (996, 1092), (1022, 1024), (1022, 962)], BZ - 52, BZ + 52, CASTING, 10), rbox(872, 1034, 1016, 1030, BZ - 60, BZ + 60, 5, CASTING), *[hexbolt((x, 1030, BZ + z), (0, 1, 0), 6, 6) for x in (882, 1024) for z in (-50, 0, 50)],
        drum(18, 1022, 1040, STEEL, (0, 1000, BZ), (1, 0, 0), 16), cog(30, 1040, 1056, 0, axis=(1, 0, 0), at=(0, 1000, BZ)), drum(22, 946, 962, STEEL, (946, 0, BZ), (0, 1, 0), 18), fig="v167")
    put("fdrive", rbox(916, 992, 1128, 1222, BZ + 28, BZ + 50, 6, CASTING), *[hexbolt((x, y, BZ + 28), (0, 0, -1), 6, 6) for x in (926, 982) for y in (1138, 1212)], cog(40, BZ + 4, BZ + 22, 0, at=(954, 1182, 0)), cog(34, BZ + 4, BZ + 22, 0, at=(954, 1112, 0)), drum(12, BZ - 6, BZ + 28, STEEL, (954, 1182, 0), n=14), fig="v176")
    put("fdrive", drum(6, 1022, 1066, STEEL, (0, 1064, BZ - 14), (1, 0, 0), 10), *[drum(9, 1066, 1086, BLACK, (0, 1064 + 17 * math.cos(a), BZ - 14 + 17 * math.sin(a)), (1, 0, 0), 12, 2) for a in np.radians(np.arange(0, 360, 72))], drum(17, 1064, 1088, BLACK, (0, 1064, BZ - 14), (1, 0, 0), 18, 3),
        block(922, 982, 1100, 1104, BZ - 34, BZ + 34, WHITE), polyy([(948, BZ - 6), (948, BZ + 6), (976, BZ)], 1104, 1108, RED), drum(6, 1104, 1114, GOLD, (944, 0, BZ), (0, 1, 0), 6), fig="v181")
    put("fdrive", drum(8, BZ - 122, BZ - 52, STEEL, (906, 984, 0), n=12), bar((906, 984, BZ - 118), (850, 1010, BZ - 122), 20, 6, STEEL, (0, 0, 1)), rbox(818, 852, 1000, 1026, BZ - 128, BZ - 116, 4, RED), fig="v182")
    put("fdrive", both(tube([(1128, 1240, 22), (1140, 1300, 22), (1150, 1312, 40), (1150, 1312, 120)], 9, FRAME, 16, 10), bar((1128, 1246, 22), (1170, 1230, 24), 18, 6, FRAME, (0, 0, 1)), drum(8, 14, 32, GOLD, (1128, 1244, 0), n=6)), fig="v184")
    ring_, plate_, spring_, dial_ = [], [], [], []
    for i, z in enumerate(HZ):
        QX = 960 + MX
        ring_ += [spin([(0, 1166), (62, 1166), (66, 1172), (66, 1186), (50, 1196), (34, 1212), (0, 1212)], CASTING, (QX, 0, z), (0, 1, 0), 26), rbox(QX - 74, QX - 6, 1188, 1216, z - 34, z + 34, 5, CASTING), drum(20, z + 30, z + 58, CASTING, (QX + 30, 1190, 0), n=16, c=3), *[drum(7, 1172, 1200, CASTING, (QX + x, 0, z + k), (0, 1, 0), 10) for x in (-56, 56) for k in (-50, 50)]]
        plate_ += [spin([(0, 1152), (60, 1152), (62, 1156), (62, 1166), (0, 1166)], (0.80, 0.81, 0.78), (QX, 0, z), (0, 1, 0), 26)]
        spring_ += [hose([(QX + 30, 1190, z + 60), (QX + 30, 1190, z + 72), (QX + 30, 1190, z + 84)], 15, STEEL, 7, 12, 8), polyz([(QX + 22, 1176), (QX + 22, 1150), (QX + 44, 1144), (QX + 44, 1176)], z + 86, z + 91, STEEL, 3)]
        dial_ += [drum(14, 0, 8, WHITE, (QX - 34, 1216, z + 0.0), (0, 1, 0), 16, 2), bar((QX - 34, 1226, z - 12), (QX - 34, 1226, z + 12), 5, 6, BLACK)]
        put("meter", drum(8, z - 70, z + 122, STEEL, (QX + 30, 1190, 0), n=12), drum(12, z + 94, z + 122, BLACK, (QX + 30, 1190, 0), n=14, c=2), cog(17, 1212, 1220, 0, (0.55, 0.56, 0.58), (0, 1, 0), (QX + 12, 0, z)), drum(6, 1208, 1230, STEEL, (QX + 12, 0, z), (0, 1, 0), 10), fig=FIGS[min(4, int(i * 5 / len(HZ)))], own=True)
    put("meter", *ring_, fig="v168")
    put("meter", *plate_, fig="v170")
    put("meter", *spring_, fig="v178")
    put("meter", *dial_, fig="v183")
if VP8:      # 블로워지지대: 왼쪽 옆 발판 뒤 끝에 볼트로 붙는 세로판 (Fig.213)
    put("blower", block(XE + 48, XE + 56, HIGH - 96, HIGH + 58, SZ - 20, SZ + 20, WHITE, 3), *[hexbolt((XE + 56, HIGH + k, SZ), (1, 0, 0), 7, 8) for k in (-6, 40)], fig="v213")
if VP and SIX:
    # VP60(레버로 움직이는 모델)에만 있는 것: 뒤 프레임의 컨트롤밸브(VP60 책 Fig.9), 식부레버(93)와 그 연결(94), 오토리턴 와이어(97), 유압감도 레버(98), 마커조작(99), 예비묘대 기둥의 유니트클러치 손잡이(96)와 와이어(143)
    VX, VY, VZ = 938.0, 800.0, 120.0
    put("valve", rbox(VX - 46, VX + 46, VY - 44, VY + 44, VZ - 40, VZ + 40, 6, CASE), drum(20, 46, 118, DARK, (VX, VY + 14, VZ), (0, 0, 1), 18, 3), drum(16, -86, -40, STEEL, (VX, VY + 14, VZ), (0, 0, 1), 16, 3), drum(12, 40, 92, STEEL, (VX, VY - 20, VZ), (0, 0, 1), 6), drum(13, 44, 66, STEEL, (VX - 20, VY, VZ), (0, 1, 0), 6), drum(13, 44, 62, STEEL, (VX + 20, VY, VZ), (0, 1, 0), 6),
        tube([(VX - 20, VY + 60, VZ), (VX - 20, VY + 84, VZ - 30), (780, VY + 60, 0), (560, 720, 0), (300, 690, 10)], 8, BLACK, 40, 8), tube([(VX + 20, VY + 56, VZ), (VX + 60, VY + 30, VZ - 20), (VX + 50, 700, 60), (780, 640, 20)], 8, BLACK, 40, 8), block(VX - 56, VX + 56, VY - 56, VY - 44, VZ - 52, VZ + 52, FRAME, 2), fig="v9")
    put("vlevers", tube([(-38, 930, -152), (-34, 1090, -156), (-50, 1150, -170), (-42, 1240, -178)], 9, STEEL, 40, 10), rbox(-62, -20, 1236, 1312, -196, -160, 12, BLACK), polyz([(-62, 890), (-58, 960), (-18, 960), (-10, 890)], -158, -150, STEEL, 5), fig="v93")
    put("vlevers", drum(9, -156, 140, STEEL, (-34, 916, 0), n=12), polyz([(-60, 860), (-44, 930), (-20, 930), (-4, 880), (-30, 850)], -168, -161, STEEL, 5), hose([(-52, 846, -164), (-60, 800, -164), (-66, 756, -164)], 11, STEEL, 8, 10, 12), polyz([(-46, 900), (-46, 932), (-10, 930), (30, 846), (18, 840), (-22, 900)], 134, 140, STEEL, 5), fig="v94")
    put("vlevers", sweep(curve([(-20, 880, -168), (40, 790, -190), (260, 712, -206), (700, 706, -206), (1040, 720, -190), (1240, 700, -150)], 34), 5, BLACK, 8), hose([(-16, 888, -168), (0, 852, -174), (24, 812, -184)], 9, GREY, 9, 10, 8), bar((1240, 700, -150), (1296, 690, -146), 12, 8, STEEL, (0, 0, 1)), fig="v97")
    put("vlevers", bar((800, 812, 316), (770, 960, 326), 26, 6, STEEL, (0, 0, 1)), rbox(752, 784, 950, 984, 314, 338, 6, BLACK), polyz([(778, 790), (778, 836), (826, 836), (826, 790)], 306, 312, STEEL, 5), tube([(800, 800, 312), (860, 780, 260), (900, 790, 170)], 5, STEEL, 40, 8), fig="v98")
    put("vlevers", join(polyy([(-30, 84), (-34, 196), (40, 206), (66, 150), (60, 90)], -70, -64, STEEL, 8), tube([(12, -66, 150), (14, 20, 152), (20, 92, 158)], 6, STEEL, 20, 8), drum(15, -92, -70, DARK, (-8, 0, 118), (0, 1, 0), 16, 2), hose([(34, -76, 120), (34, -76, 140), (34, -76, 160)], 9, STEEL, 7, 10, 6)).turn((0, 0, 1), -9).move(-12, 1082, 0), fig="v99")
    grip = [rbox(-372, -286, 1010, 1130, 440, 480, 12, BLACK), *[block(-366 + 26 * k, -350 + 26 * k, 1120, 1160, 446, 474, DARK, 3) for k in range(3)], bar((-330, 1040, 480), (-330, 1040, 500), 30, 40, FRAME)]
    put("vlevers", both(*grip, *[sweep(curve([(-340 + 14 * k, 1012, 458), (-330 + 14 * k, 860, 452), (-250, 700 - 6 * k, 430), (200, 676 - 6 * k, 420), (700, 700 - 6 * k, 380), (880, 760 - 6 * k, 300)], 30), 4.5, BLACK, 6) for k in range(2)]), fig="v96")
    put("clutch", *[sweep(curve([(980, 760, z0), (1240, 800, z0 * 0.9), (1520, 880, z1 * 0.8), (1700, 900 + 40 * k, z1), (1790, 1010, z1)], 30), 5, BLACK, 7) for k, (z0, z1) in enumerate(((230, 330), (-230, 20), (-280, -330)))],
        *[sweep(curve([(1700, 900 + 40 * k, z1), (1800, 700, z1 * 0.9), (1960, 460, z1 * 0.8), (2080, 330, z1 * 0.9)], 24), 4, GREY, 6) for k, z1 in enumerate((330, 20, -330))], *[hose([(1960, 460, z1 * 0.8), (2010, 410, z1 * 0.82), (2050, 366, z1 * 0.86)], 9, STEEL, 8, 10, 10) for z1 in (330, 20, -330)], fig="v143")

# ══ 6조: 앞뒤 길이 줄이기 ═══════════════════════════════════════════
# 미션 뒤에서 뒤차축까지 155, 그 뒤 링크에서 55를 되돌려 식부부는 100만큼 앞으로 온다. 사이에 걸친 것은 그만큼 눌리거나 늘어난다.
ZONE, BACK = [-2000, *S.SHORT[0], 1450, 1750, 4000], [0, *S.SHORT[1], -155, -100, -100]
# 눌리면 모양이 이상해지는 것: (앞으로 옮길 거리, 줄일 비율, 비율의 기준 x)
WHOLE = {"seat": (-95, 1, 0), "controller": (-110, 1, 0), "tank": (-28, 0.9, 400), "sidestep": (0, 1, 0), **{k: (-100, 1, 0) for k in ("table", "tabletop", "tablefeed", "press", "pframe", "guards", "hitch", "pickup", "clutch", "marker", "markerunit", "sphopper", "sproll", "spframe", "spcover", "spctrl", "spstay", "spbar", "psbody", "pshopper", "psmotor", "psctrl")}}


if NEW:      # 신모델은 의자가 상자 앞쪽 위에 있다
    WHOLE["seat"] = (-40, 1, 0)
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
        mesh[key] = nearer(name.split("-")[0].split("_")[0], mesh[key])
    for i, (name, key, m) in enumerate(nodes):
        if m is not None and not name.startswith("sidestep"):
            m = m.copy()
            m[0, 3] += np.interp(m[0, 3], ZONE, BACK)
            nodes[i] = (name, key, m)

if __name__ == "__main__":
    export(sys.argv[1], mesh, nodes)
