"""신모델 이앙기(YR08 · YR06)에 다는 묘매트살포기(상자처리제) TS08 · TS06. yr8d.py가 불러 쓴다.

부품책 0CNP7-M04340 「TS06 / TS08」의 그림 3~14, 19와 YR08에 단 실물 사진을 보고 비율로 그렸다 (잰 값이 아니다).
조각 이름은 TS08의 그림 번호에 P를 붙인 것. TS06은 통이 셋(왼쪽 하나, 오른쪽 둘)이고 모터 덮개는 왼쪽이 두 개, 오른쪽이 한 개짜리다 (Fig.3).
좌표는 yr8d.py와 같다: x 뒤, y 위, z 왼쪽.
"""
import math

import cadquery as cq
import numpy as np

import shapes as S
from soup import *  # noqa: F403

CLEAR, COAT, FRAME = (0.43, 0.50, 0.565), (0.13, 0.135, 0.15), (0.20, 0.21, 0.24)
ZINC, DARK, WHITE, FACE, SCREEN = (0.68, 0.70, 0.73), (0.25, 0.27, 0.30), (0.90, 0.905, 0.90), (0.885, 0.89, 0.885), (0.14, 0.15, 0.18)
PAPER, PRINT = (0.93, 0.925, 0.91), (0.44, 0.435, 0.43)      # 뚜껑의 안내 스티커 (통 조각 안이라 누런 쪽 흰색이어야 유리로 보지 않는다)
RUBBER, AMBER = (0.085, 0.087, 0.095), (0.96, 0.76, 0.08)
BX, BY = 2336.0, 640.0            # 가로 각관
TX, TY = 2462.0, 486.0            # 서포트 프레임의 둥근 관


def cad(w, color, tol=1.2, ang=0.6):
    return solid(w, color, tol, ang)


def rbox(x0, x1, y0, y1, z0, z1, r, color, sel=None):
    return cad(S.soft(S.box(x0, x1, y0, y1, z0, z1), sel, r), color, 1.5, 0.62)


def hexbolt(at, axis, r=9, h=9, color=(0.80, 0.70, 0.42)):
    return drum(r, 0, h, color, at, axis, 6)


def polyz(points, z0, z1, color, r=0):
    w = cq.Workplane("XY").polyline(points).close().extrude(z1 - z0).translate((0, 0, z0))
    return cad(S.soft(w, "|Z", r) if r else w, color)


def shell(points, z0, z1, color, thick=4):
    """옆모습 선을 따라 휜 얇은 판."""
    p = curve([(*q, 0) for q in points], 14)[:, :2]
    d = np.gradient(p, axis=0)
    n = np.c_[-d[:, 1], d[:, 0]] / np.linalg.norm(d, axis=1)[:, None]
    n = n if n[0, 1] > 0 else -n
    return strip(p, p - n * thick, z0, z1, color)


def loft(top, low, y0, y1, color):
    """위 네모 (x0, x1, z0, z1)에서 아래 네모로 좁아지는 통 (옆면만, 위아래는 막는다)."""
    q = lambda b, y: np.array([(b[0], y, b[2]), (b[1], y, b[2]), (b[1], y, b[3]), (b[0], y, b[3])], float)
    a, b, out = q(top, y1), q(low, y0), []
    mid = (a.mean(0) + b.mean(0)) / 2
    for f in [a, b] + [np.array([a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]]) for i in range(4)]:
        n = np.cross(f[1] - f[0], f[2] - f[0])
        n /= np.linalg.norm(n)
        if n @ (f.mean(0) - mid) < 0:
            f, n = f[::-1], -n
        out.append(Raw(f, np.tile(n, (4, 1)), color, [(0, 1, 2), (0, 2, 3)]))
    return join(out)


def label(x0, x1, y, z0, z1, rows=7):
    """뚜껑에 붙은 사용법 스티커: 흰 종이에 두 칸으로 나눈 글줄 (읽을 글은 넣지 않는다)."""
    out, mid, step = [block(x0, x1, y, y + 1.2, z0, z1, PAPER)], (z0 + z1) / 2, (x1 - x0 - 16) / rows
    out.append(block(x0 + 5, x1 - 5, y + 1.2, y + 1.6, mid - 0.8, mid + 0.8, PRINT))
    for i in range(rows):
        for a, b in ((z0 + 8, mid - 7), (mid + 7, z1 - 8)):
            out.append(block(x0 + 9 + i * step, x0 + 11.5 + i * step, y + 1.2, y + 1.6, a, b - (b - a) * (0.35 if i % 3 == 2 else 0.04), PRINT))
    return out


def hopper(z, side):
    """두 줄을 맡는 통 하나: 뚜껑, 통, 롤 둘, 셔터판, 토출구. side는 모터가 있는 쪽 (+1 왼쪽)."""
    y0, x0, x1, w = BY + 92, BX - 104, BX + 116, 232
    out = [rbox(x0 - 8, x1 + 8, y0 + 96, y0 + 126, z - w - 8, z + w + 8, 14, CLEAR, "|Y"), rbox(x0 + 16, x1 - 16, y0 + 126, y0 + 134, z - w + 18, z + w - 18, 7, CLEAR, "|Y"),
           block(x0, x1, y0 + 52, y0 + 96, z - w, z + w, CLEAR)]
    out += [loft((x0, x1, *sorted((z, z + s * w))), (BX - 34, BX + 40, z + s * 145 - 36, z + s * 145 + 36), y0 - 34, y0 + 52, CLEAR) for s in (1, -1)]
    if z < 0:                             # 스티커는 오른쪽 두 통에 있다
        out += label(x0 + 26, x1 - 26, y0 + 134.2, z - w + 34, z + w - 34)
    clip = [rbox(x1 + 2, x1 + 14, y0 + 62, y0 + 112, z + k - 16, z + k + 16, 4, COAT) for k in (-120, 120)]
    roll = []
    for s in (1, -1):
        c = z + s * 145
        roll += [drum(33, c - 34, c + 34, DARK, (BX, y0 - 58, 0), n=24, c=4), *[drum(36, c + k - 4, c + k + 4, FRAME, (BX, y0 - 58, 0), n=24) for k in (-26, 0, 26)],
                 polyz([(BX - 46, y0 - 60), (BX - 38, y0 - 26), (BX + 38, y0 - 26), (BX + 50, y0 - 66), (BX + 30, y0 - 84), (BX - 30, y0 - 84)], c - 42, c - 36, ZINC, 5), polyz([(BX - 46, y0 - 60), (BX - 38, y0 - 26), (BX + 38, y0 - 26), (BX + 50, y0 - 66), (BX + 30, y0 - 84), (BX - 30, y0 - 84)], c + 36, c + 42, ZINC, 5),
                 tube([(BX, y0 - 84, c), (BX, y0 - 116, c), (BX - 36, y0 - 146, c)], 17, COAT, 24, 14), drum(20, y0 - 106, y0 - 96, ZINC, (BX, 0, c), (0, 1, 0), 18), hexbolt((BX + 46, y0 - 46, c + 42), (0, 0, 1), 7, 8)]
    plate = [polyz([(BX + 40, y0 - 34), (BX + 44, y0 - 30), (BX + 74, y0 - 78), (BX + 69, y0 - 80)], z - 104, z + 104, ZINC), rbox(BX + 58, BX + 76, y0 - 66, y0 - 46, z - 24, z + 24, 4, ZINC), hose([(BX + 80, y0 - 56, z - 22), (BX + 80, y0 - 56, z), (BX + 80, y0 - 56, z + 22)], 7, ZINC, 6, 8, 8)]
    rod = [sweep([(BX, y0 - 58, z - 214), (BX, y0 - 58, z + 214)], 9, ZINC, 6), drum(19, 0, 22, WHITE, (BX, y0 - 58, z + side * 212), (0, 0, side), 18, 3)]
    return out, join(*clip, *roll, *plate, *rod)


def motor(z, pair):
    """모터 덮개와 그 밑: 둥근 지붕 덮개, 옆판, 톱니, 모터(둘 또는 하나), 이음쇠."""
    y0, w = BY + 34, 52 if pair else 40
    prof = [(BX - 100, y0 - 26)] + [(BX + 8 + 118 * math.cos(a), y0 + 128 + 112 * math.sin(a)) for a in np.linspace(math.pi, 0, 13)] + [(BX + 118, y0 - 26)]
    r = [polyz(prof, z - w, z + w, COAT, 9), polyz([(BX - 76, y0 - 58), (BX - 86, y0 + 40), (BX + 96, y0 + 40), (BX + 70, y0 - 58)], z - w + 6, z - w + 10, ZINC, 6), polyz([(BX - 76, y0 - 58), (BX - 86, y0 + 40), (BX + 96, y0 + 40), (BX + 70, y0 - 58)], z + w - 10, z + w - 6, ZINC, 6)]
    for s in ((1, -1) if pair else (-1,)):
        r += [drum(24, w - 2, w + 26, WHITE, (BX, y0 - 0, z), (0, 0, s), 20, 3), *[bar((BX + 15 * math.cos(a), y0 + 15 * math.sin(a), z + s * (w + 25)), (BX + 15 * math.cos(a), y0 + 15 * math.sin(a), z + s * (w + 36)), 8, 8, WHITE) for a in np.radians((0, 90, 180, 270))],
              drum(9, w, w + 40, ZINC, (BX, y0, z), (0, 0, s), 10)]
    return join(*r)


def sprayer(n):
    """묘매트살포기 한 대 → [(묶음, 조각, 모양…)]. n은 조수 (8이면 TS08, 6이면 TS06)."""
    six, half = n == 6, n * 145.0
    hop = [(580, -1, "P4"), (0, 1, "P5"), (-580, 1, "P5")] if six else [(870, -1, "P4"), (290, 1, "P5"), (-290, -1, "P4"), (-870, 1, "P5")]
    drives = [(290, True), (-290, False)] if six else [(580, True), (-580, True)]
    out = []
    for fig in ("P4", "P5"):
        g = [hopper(z, s) for z, s, f in hop if f == fig]
        out += [("sphopper", fig, *[r for a, _ in g for r in a]), ("sphopper", fig, *[b for _, b in g])]
    out.append(("sproll", "P3", *[motor(*d) for d in drives]))
    # 가로 각관과 통 받침, 양쪽 팔 (Fig.9)
    beam = [bar((BX, BY, -half + 60), (BX, BY, half - 60), 34, 34, FRAME), *[drum(18, half - 60, half - 54, COAT, (BX, BY, 0), (0, 0, s), 4) for s in (1, -1)]]
    beam += [join(block(BX - 46, BX + 52, BY + 17, BY + 21, z - 52, z + 52, FRAME), block(BX + 48, BX + 52, BY + 2, BY + 17, z - 52, z + 52, FRAME), hexbolt((BX + 20, BY + 21, z), (0, 1, 0), 7, 6)) for z, *_ in hop]
    for z, _ in drives:
        beam += [bar((BX - 6, BY - 22, z + s * 30), (TX - 12, TY + 40, z + s * 30), 6, 40, FRAME, (0, 0, 1)) for s in (1, -1)]
        beam += [bar((BX - 10, BY - 20, z), (BX - 96, BY + 20, z), 54, 6, FRAME), bar((BX - 96, BY + 20, z), (BX - 112, BY + 60, z), 54, 6, FRAME), polyz([(TX - 34, TY + 62), (TX + 8, TY + 62), (TX + 22, TY + 6), (TX - 18, TY + 6)], z - 34, z - 26, FRAME, 6), polyz([(TX - 34, TY + 62), (TX + 8, TY + 62), (TX + 22, TY + 6), (TX - 18, TY + 6)], z + 26, z + 34, FRAME, 6)]
    z = drives[0][0]
    beam += [tube([(TX - 4, TY + 44, z + 40), (TX - 4, TY + 44, z + 96), (TX + 30, TY + 28, z + 104)], 5, ZINC, 12, 8), hose([(TX - 4, TY + 44, z + 40), (TX - 4, TY + 44, z + 54), (TX - 4, TY + 44, z + 68)], 9, ZINC, 6, 8, 8)]
    out.append(("spframe", "P9", *beam))
    # 둥근 관과 다리, 흙받이 걸이 (Fig.7), 다리 볼트 (Fig.19)
    legs = [-half + 90, 0, half - 90] if six else [-half + 90, -330, 330, half - 90]
    sup = [drum(30, -half + 4, half - 4, FRAME, (TX, TY, 0), n=26), *[drum(32, half - 6, half + 8, RUBBER, (TX, TY, 0), (0, 0, s), 22, 3) for s in (1, -1)]]
    sup += [join(polyz([(TX - 62, TY - 10), (TX + 26, TY - 10), (TX + 14, TY - 60), (TX - 16, TY - 176), (TX - 44, TY - 176), (TX - 40, TY - 70)], z - 3, z + 3, FRAME, 5), bar((TX - 30, TY - 20, z), (TX - 30, TY - 176, z), 26, 6, FRAME, (1, 0, 0))) for z in legs]
    sup += [bar((TX + 20, TY + 8, z), (TX + 74, TY + 2, z), 14, 18, FRAME) for z in np.arange(-half + 40, half - 20, (2 * half - 80) / (2 * n / 2 - 1) - 0.01)]
    sup += [join(polyz([(TX - 40, TY + 18), (TX - 36, TY + 92), (TX + 6, TY + 74), (TX + 26, TY + 18)], z + s * 46 - 3, z + s * 46 + 3, FRAME, 5), drum(11, z - 52, z + 52, ZINC, (TX - 4, TY + 44, 0), n=12)) for z, _ in drives for s in (1, -1)]
    cz = -half + 118
    sup += [polyz([(TX - 24, TY + 20), (TX - 52, TY + 178), (TX - 36, TY + 184), (TX + 28, TY + 40), (TX + 28, TY + 20)], cz + s * 104 - 3, cz + s * 104 + 3, FRAME, 4) for s in (1, -1)]
    sup += [bar((TX + 24, TY + 26, cz), (TX - 40, TY + 176, cz), 208, 5, FRAME, (1, 0.4, 0)), bar((TX - 34, TY + 180, cz), (TX - 62, TY + 172, cz), 208, 5, FRAME)]
    out.append(("spframe", "P7", *sup))
    out.append(("spframe", "P19", *[hexbolt((TX - 30 + 14, TY - y, z + 3), (0, 0, 1), 8, 9) for z in legs for y in (118, 156)]))
    # 흙받이 (Fig.14)와 걸이
    wide, long = 176, 556
    row = [wide] + [long] * (2 if six else 3) + [wide]
    at, z0 = [], -(sum(row) + 18 * (len(row) - 1)) / 2
    for w in row:
        at.append((z0, z0 + w)); z0 += w + 18
    side = [(TX - 66, TY - 34), (TX - 10, TY - 32), (TX + 70, TY - 36), (TX + 150, TY - 56), (TX + 214, TY - 98), (TX + 240, TY - 142)]
    out.append(("spcover", "P14", *[shell(side, a, b, WHITE, 5) for a, b in at]))
    hang = []
    for a, b in at:
        c, d = ((a + b) / 2, 50 if b - a < 300 else 170)
        hang += [bar((TX + 118, TY - 40, c - d), (TX + 118, TY - 40, c + d), 34, 5, FRAME), *[bar((TX + 60, TY + 10, c + s * d), (TX + 126, TY - 40, c + s * d), 5, 34, FRAME) for s in (1, -1)], *[drum(13, -6, 14, COAT, (TX + 84, TY + 6, c + s * d), (0, 0, s), 10, 3) for s in (1, -1)]]
    out.append(("spcover", "P14", *hang))
    # 컨트롤러와 하네스 (Fig.2)
    u, v = np.array([64.0, -150.0]) / math.hypot(64, 150), np.array([150.0, 64.0]) / math.hypot(64, 150)      # 판을 따라 아래로, 판에서 밖으로
    o = np.array([TX - 2, TY + 108])
    K = 0.84                              # 약제살포기의 조작판과 같은 크기
    slab_ = lambda a0, a1, b0, b1, z0, z1, r, col: rbox(b0, b1, -a1 * K, -a0 * K, z0 * K, z1 * K, r * K, col).turn((0, 0, 1), math.degrees(math.atan2(v[1], v[0]))).move(o[0], o[1], cz)
    out.append(("spctrl", "P2", slab_(-66, 66, 6, 52, -96, 96, 16, COAT), slab_(-52, 54, 50, 55, -82, 82, 5, FACE), slab_(-40, 16, 54, 57, -24, 34, 3, SCREEN), *[slab_(a - 9, a + 9, 54, 58, z - 10, z + 10, 3, c) for a, z, c in ((-34, 60, SCREEN), (24, 58, FACE), (32, 14, SCREEN), (32, -14, SCREEN), (30, -58, DARK))],
        hose([(BX + 26, BY - 26, half - 330), (BX + 28, BY - 30, 0), (BX + 28, BY - 28, cz + 220), (BX + 60, BY - 70, cz + 120), (TX - 40, TY + 90, cz + 60)], 11, COAT, 12, 8, 90), *[hose([(BX + 26, BY - 28, z), (BX + 40, BY + 4, z), (BX + 46, BY + 30, z)], 9, COAT, 12, 8, 14) for z, _ in drives]))
    return out
