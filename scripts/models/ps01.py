"""약제살포기 PS01 (신모델 이앙기 YR08 · YR06의 식부부 뒤 가운데에 다는 것). 단품과 YR08에 단 실물 사진을 보고 비율로 그린 겉모습이다. 잰 값이 아니다. yr8d.py가 불러 쓴다.

좌표: mm, x 뒤(+), y 위(+), z 왼쪽(+). 가운데 아래(가로 각관에 얹히는 자리)가 (0, 0, 0).
pieces() → {"psbody", "pshopper", "psmotor", "psctrl", "psstay"}: 각각 Raw 목록. soup.py만 쓴다 (CadQuery 없음).
"""
import math

import numpy as np

from soup import Raw, bar, block, drum, hose, join, spin, strip, sweep, curve

WHITE = (0.90, 0.905, 0.90)
COVER = (0.13, 0.135, 0.15)
FRAME = (0.20, 0.21, 0.24)
STEEL = (0.68, 0.70, 0.73)
CLEAR = (0.43, 0.50, 0.565)         # 비치는 통 (화면에서는 유리처럼 비친다: src/lib/finish.ts의 isPane)
RED = (0.76, 0.07, 0.11)
PANEL = (0.885, 0.89, 0.885)
PAPER, PRINT = (0.93, 0.925, 0.91), (0.44, 0.435, 0.43)      # 스티커: 통 조각 안이라 누런 쪽 흰색이어야 유리로 보지 않는다


def _clip(q):
    """2D 다각형(반시계)을 삼각형으로 (귀 자르기)."""
    idx, out, guard = list(range(len(q))), [], 0
    cr = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    while len(idx) > 3 and guard < 10000:
        guard += 1
        n = len(idx)
        for k in range(n):
            i, j, l = idx[k - 1], idx[k], idx[(k + 1) % n]
            if cr(q[i], q[j], q[l]) <= 1e-9:
                continue
            if any(cr(q[i], q[j], q[m]) > 1e-9 and cr(q[j], q[l], q[m]) > 1e-9 and cr(q[l], q[i], q[m]) > 1e-9 for m in idx if m not in (i, j, l)):
                continue
            out.append((i, j, l))
            idx.pop(k)
            break
        else:
            idx.pop(0)
    if len(idx) == 3:
        out.append(tuple(idx))
    return out


def _cap(ring, toward, color):
    """닫힌 고리를 막는 평면. toward 쪽이 앞면."""
    r = np.asarray(ring, float)
    n = np.zeros(3)
    for i in range(len(r)):
        a, b = r[i], r[(i + 1) % len(r)]
        n += np.cross(a, b)
    if np.linalg.norm(n) < 1e-9:
        return None
    n /= np.linalg.norm(n)
    u = np.cross(n, (0, 1, 0) if abs(n[1]) < 0.9 else (1, 0, 0))
    u /= np.linalg.norm(u)
    v = np.cross(n, u)
    q = np.stack([r @ u, r @ v], 1)          # n 쪽에서 보면 반시계
    keep = [0]
    for i in range(1, len(q)):
        if np.linalg.norm(q[i] - q[keep[-1]]) > 1e-6:
            keep.append(i)
    if len(keep) > 1 and np.linalg.norm(q[keep[-1]] - q[keep[0]]) < 1e-6:
        keep.pop()
    if len(keep) < 3:
        return None
    t = np.array([[keep[a] for a in tri] for tri in _clip(q[keep])])
    if n @ toward < 0:
        n, t = -n, t[:, ::-1]
    return Raw(r, np.tile(n, (len(r), 1)), color, t)


def loft(rings, color, flat=False, caps=True):
    """같은 점 수의 닫힌 고리들을 이어 붙인 덩어리 (양 끝은 막는다). 바깥이 앞면이 되게 스스로 맞춘다."""
    g = np.asarray(rings, float)
    R, M = g.shape[:2]
    p = g.reshape(-1, 3)
    t = []
    for i in range(R - 1):
        for j in range(M):
            k = (j + 1) % M
            a, b, c, d = i * M + j, i * M + k, (i + 1) * M + k, (i + 1) * M + j
            t += [(a, b, c), (a, c, d)]
    t = np.array(t)
    # 방향: 양 끝을 막았을 때의 부피가 양수가 되게
    o = p.mean(0)
    vol = np.einsum("ij,ij->", p[t[:, 0]] - o, np.cross(p[t[:, 1]] - o, p[t[:, 2]] - o))
    mid = g.mean(1)
    for r, m, rev in ((g[0], mid[0], True), (g[-1], mid[-1], False)):
        a, b = (np.roll(r, -1, 0), r) if rev else (r, np.roll(r, -1, 0))
        vol += np.einsum("ij,ij->", np.tile(m - o, (M, 1)), np.cross(a - o, b - o))
    if vol < 0:
        t = t[:, ::-1]
    fn = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    ok = np.linalg.norm(fn, axis=1) > 1e-9
    t, fn = t[ok], fn[ok]
    if flat:
        q = p[t].reshape(-1, 3)
        n = np.repeat(fn / np.linalg.norm(fn, axis=1, keepdims=True), 3, axis=0)
        out = [Raw(q, n, color, np.arange(len(q)).reshape(-1, 3))]
    else:
        n = np.zeros_like(p)
        for k in range(3):
            np.add.at(n, t[:, k], fn)
        ln = np.linalg.norm(n, axis=1, keepdims=True)
        n = np.where(ln > 1e-9, n / np.maximum(ln, 1e-9), (0, 1, 0))
        out = [Raw(p, n, color, t)]
    if caps:
        for r, toward in ((g[0], mid[0] - mid[1]), (g[-1], mid[-1] - mid[-2])):
            c = _cap(r, toward, color)
            if c is not None:
                out.append(c)
    return join(out)


def rrect(y, x0, x1, z0, z1, r, k=3):
    """y 높이의 둥근 네모 (x–z 평면)."""
    r = min(r, (x1 - x0) / 2 - 0.01, (z1 - z0) / 2 - 0.01)
    out = []
    for cx, cz, a0 in ((x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180), (x1 - r, z0 + r, 270)):
        for i in range(k + 1):
            a = math.radians(a0 + 90 * i / k)
            out.append((cx + r * math.cos(a), y, cz + r * math.sin(a)))
    return out


def rounded(points, r, k=3):
    """2D 다각형의 모서리를 둥글게."""
    q = np.asarray(points, float)
    out = []
    for i in range(len(q)):
        a, b, c = q[i - 1], q[i], q[(i + 1) % len(q)]
        d0, d1 = (a - b) / np.linalg.norm(a - b), (c - b) / np.linalg.norm(c - b)
        m = min(r, np.linalg.norm(a - b) / 2.2, np.linalg.norm(c - b) / 2.2)
        p0, p1 = b + d0 * m, b + d1 * m
        for s in np.arange(k + 1) / k:
            out.append((1 - s) ** 2 * p0 + 2 * s * (1 - s) * b + s * s * p1)
    return np.array(out)


def slab(profile, z0, z1, color, r=6, edge=5, k=3):
    """옆모습 (x, y) 윤곽을 z0..z1 두께로, 모서리를 둥글게 깎아."""
    q = rounded(profile, r, k)
    c = q.mean(0)
    small = c + (q - c) * (1 - edge / max(np.ptp(q[:, 0]), np.ptp(q[:, 1])) * 2)
    ring = lambda w, z: [(x, y, z) for x, y in w]
    s = 1 if z1 > z0 else -1
    return loft([ring(small, z0), ring(q, z0 + s * edge), ring(q, z1 - s * edge), ring(small, z1)], color)


def rbox(x0, x1, y0, y1, z0, z1, r, color, e=4):
    """위아래가 살짝 깎인 둥근 상자."""
    return loft([rrect(y0, x0 + e, x1 - e, z0 + e, z1 - e, r), rrect(y0 + e, x0, x1, z0, z1, r), rrect(y1 - e, x0, x1, z0, z1, r),
                 rrect(y1, x0 + e, x1 - e, z0 + e, z1 - e, r)], color)


# ───────── 흰 몸통과 살포 덮개 ─────────
def body():
    out = []
    # 넓은 살포 덮개: 옆모습은 위 판 + 둥근 앞 + 앞치마, 양 끝은 위에서 볼 때 뒤가 비스듬히 잘린다
    prof = [(22, 100), (22, 152), (120, 156), (178, 150), (212, 128), (224, 100), (232, 34), (220, 32), (212, 98), (202, 120), (174, 138), (120, 144), (34, 142), (34, 100)]
    rings = []
    for z in (-282, -276, -262, -236, -200, 0, 200, 236, 262, 276, 282):
        a = abs(z)
        back = 0 if a <= 200 else 150 * ((a - 200) / 82) ** 1.6
        drop = 0 if a <= 200 else 26 * ((a - 200) / 82) ** 2
        rings.append([(max(x, 22 + back + (0 if x < 100 else 0)), min(y, 156 - drop) if y > 120 else y, z) for x, y in prof])
    out.append(loft(rings, WHITE, flat=True, caps=False))
    for s in (-1, 1):                                   # 양 끝 막음판 (끝이 둥글게 내려온다)
        out.append(slab([(172, 150), (214, 126), (226, 98), (232, 34), (176, 34), (172, 100)], s * 270, s * 283, WHITE, r=10, edge=4))
    # 아래 살포판 (덮개 밑에서 뒤로 더 나온 판)
    out.append(strip([(40, 60), (150, 44), (262, 22), (272, 30)], [(40, 54), (150, 38), (264, 15), (279, 28)], -252, 252, WHITE))
    # 기둥: 덮개 위로 넓게 퍼졌다가 좁아진다
    out.append(loft([rrect(150, -20, 122, -108, 108, 12), rrect(168, -24, 96, -84, 84, 12), rrect(186, -28, 70, -62, 62, 10), rrect(250, -30, 64, -58, 58, 10),
                     rrect(258, -26, 60, -54, 54, 10)], WHITE))
    out.append(block(118, 134, 150, 178, -52, 52, WHITE, 5))        # 기둥 앞 아래 턱
    # 축이 지나는 가로 통과 그 위 받침
    out.append(drum(36, -84, 84, WHITE, (12, 262, 0), (0, 0, 1), 24, 5))
    for s in (-1, 1):
        out.append(drum(26, 84 * s, 100 * s, WHITE, (12, 262, 0), (0, 0, 1), 20, 3) if s > 0 else drum(26, -100, -84, WHITE, (12, 262, 0), (0, 0, 1), 20, 3))
    out.append(rbox(-34, 58, 270, 304, -56, 56, 8, WHITE))
    out.append(rbox(-58, 66, 300, 312, -98, 98, 8, WHITE, 3))       # 호퍼를 받는 넓은 판
    for s in (-1, 1):                                               # 판 양옆 세운 귀
        out.append(slab([(-50, 310), (-50, 350), (-36, 350), (10, 310)], s * 88, s * 96, WHITE, r=4, edge=2))
    # 걸쇠 (쇠)
    out.append(block(64, 69, 206, 262, -11, 11, STEEL, 2))
    out.append(block(68, 74, 238, 266, -7, 7, STEEL, 2))
    out.append(sweep([(70, 262, -9), (76, 274, -9), (76, 274, 9), (70, 262, 9)], 1.8, STEEL, 6))
    out.append(block(58, 63, 268, 292, -13, 13, STEEL, 2))
    # 옆 검은 손나사
    out.append(spin([(0, 0), (5, 0), (5, 8), (12, 9), (12, 20), (9, 23), (0, 23)], COVER, (34, 236, 58), (0, 0, 1), 10))
    return out


# ───────── 호퍼 ─────────
def hopper():
    out = []
    out.append(loft([rrect(306, -34, 42, -46, 46, 8), rrect(326, -36, 44, -50, 50, 9), rrect(348, -62, 62, -90, 90, 14), rrect(396, -106, 102, -162, 162, 22),
                     rrect(424, -114, 110, -184, 184, 26), rrect(490, -120, 116, -193, 193, 28), rrect(552, -124, 120, -199, 199, 30)], CLEAR))
    out.append(loft([rrect(550, -129, 125, -204, 204, 32), rrect(558, -130, 126, -205, 205, 32)], CLEAR))             # 테
    out.append(loft([rrect(558, -133, 129, -208, 208, 34), rrect(570, -133, 129, -208, 208, 34), rrect(578, -126, 122, -200, 200, 30),
                     rrect(580, -100, 96, -168, 168, 24)], CLEAR))                                                    # 뚜껑
    # 뚜껑의 사용법 스티커와 통 뒤의 셔터레버 스티커 (읽을 글은 넣지 않는다)
    out.append(block(-92, 88, 580.2, 581.6, -152, 152, PAPER))
    out.append(block(-86, 82, 581.6, 582.2, 28, 29.6, PRINT))
    for i in range(9):
        out += [block(-80 + i * 18, -77 + i * 18, 581.6, 582.2, a, b - (b - a) * (0.4 if i % 4 == 3 else 0.05), PRINT) for a, b in ((-144, 20), (38, 144))]
    out.append(block(112, 119.5, 452, 486, 36, 76, PAPER))
    out += [block(119.5, 120.1, y, y + 3, 41, 71, c) for y, c in ((476, PRINT), (466, RED), (458, PRINT))]
    # 눈금
    out += [block(112, 119, 432 + i * 11, 434 + i * 11, -30, -12, PAPER) for i in range(9)]
    out.append(block(-142, -132, 560, 572, -40, 40, COVER, 2))       # 뚜껑 경첩
    out.append(block(128, 138, 556, 574, -24, 24, COVER, 2))         # 뚜껑 잡는 턱
    out += [loft([[(-22, 322, s * 46), (22, 322, s * 46), (22, 330, s * 50), (-22, 330, s * 50)],
                  [(-22, 388, s * 142), (22, 388, s * 142), (22, 402, s * 160), (-22, 402, s * 160)]], CLEAR, flat=True) for s in (-1, 1)]      # 깔때기 옆 보강 살
    # 빨간 셔터 손잡이: 목 뒤쪽(보는 사람 쪽)으로 나온 축 끝
    out.append(drum(4.5, 40, 62, STEEL, (0, 322, 0), (1, 0, 0), 10))
    out.append(spin([(0, 58), (9, 58), (12, 62), (12.5, 84), (10, 92), (5, 96), (0, 97)], RED, (0, 322, 0), (1, 0, 0), 14, True))
    return out


# ───────── 양옆 모터 덮개와 축 ─────────
def motor():
    out = []
    out.append(drum(8.5, -140, 140, STEEL, (12, 262, 0), (0, 0, 1), 12))
    for s in (-1, 1):
        out.append(drum(15, 100 * s if s > 0 else -108, 108 * s if s > 0 else -100, STEEL, (12, 262, 0), (0, 0, 1), 12))
    # 오른쪽(−z): 큰 모터 덮개. 옆에서 보면 위가 넓고 아래로 비스듬히 좁아지는 장화 모양
    big = [(-52, 196), (-58, 300), (-40, 344), (20, 350), (52, 322), (58, 250), (48, 176), (20, 128), (-14, 122), (-30, 150)]
    out.append(slab(big, -122, -196, COVER, r=16, edge=9))
    out.append(slab([(-40, 215), (-44, 300), (-28, 328), (14, 332), (38, 310), (42, 250), (34, 200)], -194, -206, COVER, r=14, edge=4))   # 불룩한 겉
    for x, y in ((30, 168), (4, 138)):
        out.append(drum(9, -203, -196, STEEL, (x, y, 0), (0, 0, 1), 8))
        out.append(drum(5.5, -208, -203, STEEL, (x, y, 0), (0, 0, 1), 6))
    out.append(slab([(-62, 110), (-62, 300), (-52, 300), (-52, 110)], -118, -200, FRAME, r=2, edge=2))               # 뒤 받침판
    # 왼쪽(+z): 작은 덮개
    small = [(-34, 204), (-36, 300), (-22, 326), (24, 328), (38, 304), (40, 220), (26, 192), (-18, 190)]
    out.append(slab(small, 122, 168, COVER, r=12, edge=7))
    out.append(slab([(-44, 150), (-44, 318), (-36, 318), (-36, 150)], 118, 172, FRAME, r=2, edge=2))
    for y in (214, 300):
        out.append(drum(7, 168, 174, STEEL, (0, y, 0), (0, 0, 1), 8))
    return out


# ───────── 컨트롤러 ─────────
def ctrl():
    cz, cy, cx = 262, 212, 86
    loc = []
    # 얼굴이 +x를 보는 상자 (나중에 위로 젖힌다): x 두께, y 높이, z 폭
    loc.append(loft([[(x, y, z) for (y, _, z) in rrect(0, -44, 44, -66, 66, 14)] for x in (-20,)] +
                    [[(x, y * k, z * k) for (y, _, z) in rrect(0, -52, 52, -70, 70, 16)] for x, k in ((-16, 1), (10, 1), (18, 0.97), (21, 0.9))], COVER))
    loc.append(loft([[(x, y * k, z * k) for (y, _, z) in rrect(0, -39, 39, -56, 56, 9)] for x, k in ((20, 1), (23, 1), (24, 0.97))], PANEL))       # 밝은 판
    loc.append(loft([[(x, y, z) for (y, _, z) in rrect(0, -24, 30, -34, 22, 4)] for x in (23.5, 25.2)], COVER))                                    # 화면
    loc.append(block(24.8, 25.8, 6, 24, -28, 16, (0.30, 0.05, 0.06)))                                                                          # 숫자창
    for z in (-18, 6):
        loc.append(drum(6.5, 25, 26.4, PANEL, (0, -12, z), (1, 0, 0), 10))                                                                     # + −
    loc.append(loft([[(x, y, z) for (y, _, z) in rrect(0, -30, -10, 32, 52, 4)] for x in (23.5, 25.6)], COVER))                                    # 전원
    loc.append(drum(4.5, 25.4, 26.4, PANEL, (0, -20, 42), (1, 0, 0), 8))
    loc.append(loft([[(x, y, z) for (y, _, z) in rrect(0, 10, 22, 34, 52, 3)] for x in (23.5, 25.2)], (0.62, 0.64, 0.65)))                          # 경고등 자리
    loc.append(drum(9, 23.5, 25.8, (0.50, 0.53, 0.56), (0, -22, -45), (1, 0, 0), 12))                                                          # 시험 단추
    r = join(loc).turn((0, 0, 1), 28).move(cx, cy, cz)
    return [r]


# ───────── 받침과 배선 ─────────
def stay():
    out = []
    out.append(bar((0, 18, -150), (0, 18, 352), 36, 36, FRAME))                         # 가로 각관
    for z in (322, 340):
        out.append(drum(5, 18.2, 18.8, (0.05, 0.05, 0.06), (0, 18, z), (1, 0, 0), 8))
        out.append(drum(5, -18.8, -18.2, (0.05, 0.05, 0.06), (0, 18, z), (1, 0, 0), 8))
    out.append(block(-12, 14, 36, 112, -112, 112, FRAME))                                # 각관 위 세운 판 (덮개 뒤)
    out.append(block(-64, -12, 100, 108, -200, 172, FRAME))                              # 모터 받침판을 잇는 턱
    # 컨트롤러 받침: 각관에서 뒤로 나온 팔과 젖힌 판
    for z in (206, 320):
        out.append(bar((10, 30, z), (72, 166, z), 6, 22, FRAME, up=(0, 0, 1)))
    back = join(block(-27, -21, -58, 58, -74, 74, FRAME), block(-27, -8, -64, -58, -74, 74, FRAME)).turn((0, 0, 1), 28).move(86, 212, 262)
    out.append(back)
    # 배선: 모터에서 내려와 각관을 따라 컨트롤러로, 그리고 본기로 가는 커넥터
    out.append(hose([(-30, 318, -160), (-66, 300, -150), (-72, 220, -140), (-60, 120, -128), (-30, 60, -90), (-24, 46, 40), (-24, 46, 200), (10, 80, 262), (40, 140, 268)], 6.5, FRAME, 16, 8, 44))
    out.append(sweep(curve([(-24, 40, -60), (-10, 6, -150), (30, 0, -210), (70, 14, -236)], 12), 4, (0.42, 0.43, 0.45), 6))
    out.append(block(66, 96, 2, 26, -252, -226, COVER, 3))
    return out


def pieces():
    return {"psbody": body(), "pshopper": hopper(), "psmotor": motor(), "psctrl": ctrl(), "psstay": stay()}
