"""YT490 계열 트랙터의 겉모습 (둘째): 바퀴 · 흙받이 · 웨이트 · 발판 · 통 · 배기통 · 지붕 · 문과 유리 · 거울 · 작은 등.

본네트와 앞얼굴은 yt490_skin.py. 자리는 모두 실물 사진에서 읽은 비율이다. 좌표는 yt490.py와 같다: x 뒤, y 위, z 왼쪽 (mm).
"""
import math

import numpy as np

import tractor as T
from panels import Skin, dots, fill, normals2, outline, plate, through
from tractor import *  # noqa: F403
from yt490_skin import CHROME, LENS, MESH, PLAS, WHITE_, again, mould, quad, ring2, tubeq

HUBC = (0.255, 0.26, 0.275)                              # 검게 칠한 바퀴통 (고무로 보이지 않게 조금 밝게)
WHEEL = (0.82, 0.772, 0.565)                              # 실물의 누런 휠: CREAM보다 노란 기가 덜하다
RX, RY, FY, TF, TR = 2400, 740, 535, 765, 710


def flip(r):
    """안과 밖을 바꾼다."""
    return Raw(r.p, -r.n, r.c, r.t[:, ::-1])


def ramp(a, b, v):
    k = np.clip((np.asarray(v, float) - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def flatskin(o, u, v):
    """자리 o에서 u, v로 펼친 평평한 면."""
    o, u, v = (np.asarray(q, float) for q in (o, u, v))
    u, v = u / np.linalg.norm(u), v / np.linalg.norm(v)
    return Skin(lambda a, b: o + np.asarray(a, float)[..., None] * u + np.asarray(b, float)[..., None] * v, np.cross(u, v))


def rbox(o, u, v, W, H, levels, r, color, cap=True, k=3):
    """모서리가 둥근 덩어리: o에서 u(너비), v(높이)로 놓고 두께 방향(u×v)으로 levels = [(깊이, 들임)]을 쌓는다."""
    o, u, v = (np.asarray(q, float) for q in (o, u, v))
    u, v = u / np.linalg.norm(u), v / np.linalg.norm(v)
    n = np.cross(u, v)
    rows = [[o + n * d + u * a + v * b for a, b in ring2(W - 2 * i, H - 2 * i, max(r - i, 1.0), k)] for d, i in levels]
    return mould(rows, color, True, cap)


def bowl(o, u, v, W, H, levels, r, color, floor=None, k=3):
    """우묵한 그릇: levels는 앞(테)에서 바닥으로. 바닥은 floor 색으로 막는다."""
    o, u, v = (np.asarray(q, float) for q in (o, u, v))
    u, v = u / np.linalg.norm(u), v / np.linalg.norm(v)
    n = np.cross(u, v)
    rows = [[o + n * d + u * a + v * b for a, b in ring2(W - 2 * i, H - 2 * i, max(r - i, 1.0), k)] for d, i in levels]
    out = [flip(mould(rows, color, True, False))]
    if floor is not None:
        out.append(quad(rows[-1], floor, n * (1 if levels[0][0] > levels[-1][0] else -1)))
    return join(out)


def flood(o, d, W=136, H=88, deep=54, up=(0, 1, 0), body=CAP):
    """작업등: 검은 통과 얇은 테, 그 속을 가득 채운 밝은 타원 렌즈와 벌집처럼 놓인 전구 알. d는 비추는 쪽."""
    o, d = np.asarray(o, float), np.asarray(d, float) / np.linalg.norm(d)
    u = np.cross(up, d); u /= np.linalg.norm(u)
    v = np.cross(d, u)
    r = H * 0.49
    ov = lambda k, dd: [o + d * dd + u * (W / 2 - k) * math.copysign(abs(math.cos(t)) ** 0.86, math.cos(t)) + v * (H / 2 - k) * math.copysign(abs(math.sin(t)) ** 0.86, math.sin(t)) for t in np.arange(32) * math.pi / 16]
    out = [mould([ov(24, -deep), ov(10, -deep + 12), ov(1, -12), ov(0, 0), ov(3, 5)], body, True, False), quad(ov(24, -deep), body, -d), flip(mould([ov(3, 5), ov(8, 5.2), ov(10, 1)], body, True, False))]
    out += [mould([ov(10, 1), ov(12, 5), ov(20, 8.5), ov(30, 10)], WHITE_, True, False), quad(ov(30, 10), WHITE_, d)]
    k = H * 0.185
    for a, b in [(i * 2.2, 0) for i in (-1, 0, 1)] + [(i * 2.2, s_ * 1.75) for i in (-0.5, 0.5) for s_ in (-1, 1)]:
        c = o + d * 9.6 + u * a * k * 0.98 + v * b * k * 0.86
        out += [spin([(k * 0.86, 0), (k * 0.86, 1.8), (k * 0.66, 2.6)], CHROME, c, d, 14), spin([(k * 0.66, 2.2), (k * 0.5, 4.2), (0, 5.4)], (0.70, 0.745, 0.79), c, d, 14, True)]
    return join(out)


# ── 바퀴 ──
def lug_tyre(R, W, r0, lugs, lug, flat, wide=1.0):
    """농용 바퀴: 바깥쪽이 +z. 갈고리처럼 휘어 어깨를 넘어가는 높은 돌기, 옆면의 테. flat보다 아래는 땅에 눌려 편평하다."""
    b, h = R - lug, W / 2
    a = r0 + (b - r0) * 0.40
    prof = [(r0 - 4, h * 0.74), (r0 + 4, h * 0.86), (r0 + 16, h * 0.925), (r0 + 27, h * 0.925), (r0 + 33, h * 0.885), (r0 + 40, h * 0.90), (a, h * 0.985), (a + 8, h * 1.0), (a + 30, h * 0.995), (a + 33, h * 0.975), (r0 + (b - r0) * 0.80, h * 0.955), (b - 22, h * 0.90), (b - 6, h * 0.80), (b + 2, h * 0.62), (b + 8, 0)]
    prof = [(r, -z) for r, z in prof] + prof[-2::-1]
    out = [spin(prof, RUBBER, (0, 0, 0), (0, 0, 1), 84, True)]
    # 돌기: 가운데에서 비스듬히 나가 어깨로 갈수록 곧게 선다
    ts = np.array([0, 0.10, 0.26, 0.42, 0.58, 0.72, 0.84, 0.93])
    zt = np.array([-0.075, 0.05, 0.24, 0.43, 0.62, 0.79, 0.93, 1.005]) * h
    top = np.array([R, R, R - 1, R - 3, R - 6, R - 11, R - 17, R - 27.0])
    low = np.array([b, b, b, b - 1, b - 5, b - 12, b - 26, b - 40.0])
    wd = np.array([33, 36, 38, 40, 43, 47, 52, 55.0]) * wide
    ang = 0.40 * (1 - ts) ** 1.35 * (575 / R) * 1.02
    side_ = [(R - 62, h * 1.032, 50 * wide), (R - 96, h * 1.012, 38 * wide), (b - (b - r0) * 0.36, h * 0.97, 26 * wide)]     # 옆으로 흘러내린 발
    for i in range(lugs * 2):
        s = 1 if i % 2 else -1
        a0 = math.pi * i / lugs
        rows = []
        for z, rt, rl, w, q in zip(zt, top, low, wd, ang):
            e = 7 * wide
            rows.append([(rr * math.cos(a0 + q + dw / rr), rr * math.sin(a0 + q + dw / rr), s * (z if rr > rl + 1 else min(z - 6, h * 0.86))) for rr, dw in ((rl - 10, w / 2 + e), (rt - 5, w / 2 + 1), (rt, w / 2 - 4), (rt, -w / 2 + 4), (rt - 5, -w / 2 - 1), (rl - 10, -w / 2 - e))])
        for r, z, w in side_:
            zi = h * 0.86
            rows.append([(rr * math.cos(a0 + dw / rr), rr * math.sin(a0 + dw / rr), s * zz) for rr, dw, zz in ((r - 4, w / 2 + 3, zi), (r, w / 2, z - 4), (r, w / 2 - 4, z), (r, -w / 2 + 4, z), (r, -w / 2, z - 4), (r - 4, -w / 2 - 3, zi))])
        out.append(mould(rows, CAP, vote=True))
    r = join(out)
    p = r.p.copy()
    k = np.clip((-p[:, 1] - flat * 0.80) / (R - flat * 0.80), 0, 1) * np.clip((np.hypot(p[:, 0], p[:, 1]) - r0) / 60, 0, 1)
    p[:, 2] *= 1 + 0.075 * k                               # 눌린 자리의 옆배
    p[:, 1] = np.maximum(p[:, 1], -flat)
    return Raw(p, r.n, r.c, r.t)


def rim(r0, W, dish, hub, holes, lobes=4, bite=0.80, half=0.44, slot=None):
    """휠: 둥글게 말린 테, 계단진 통, 물결치듯 도려낸 원판과 볼트. slot은 (안 반지름, 바깥 반지름, 반각)의 긴 구멍."""
    h = W / 2
    soft = lambda q: spin(q, WHEEL, (0, 0, 0), (0, 0, 1), 72, True)
    out = [soft([(r0 + 2, h * 0.70), (r0 + 6, h * 0.80), (r0 + 15, h * 0.845), (r0 + 17, h * 0.875), (r0 + 10, h * 0.90), (r0 - 2, h * 0.885), (r0 - 9, h * 0.84), (r0 - 11, h * 0.74)])]
    barrel = [(r0 - 11, h * 0.74), (r0 - 14, h * 0.56), (r0 - 30, h * 0.47), (r0 - 36, h * 0.30), (r0 - 50, h * 0.20), (r0 - 50, -h * 0.40), (r0 - 26, -h * 0.55), (r0 - 11, -h * 0.72)]
    out += [spin(barrel[i:i + 2], WHEEL, (0, 0, 0), (0, 0, 1), 72, True) for i in range(len(barrel) - 1)]
    out += [soft([(r0 - 11, -h * 0.72), (r0 - 2, -h * 0.885), (r0 + 10, -h * 0.90), (r0 + 17, -h * 0.86), (r0 + 4, -h * 0.74)])]
    ri = r0 - 49
    zf = through([(0, dish), (hub * 1.34, dish), (hub * 1.44, dish + 4), (hub * 1.80, dish + 27), (hub * 1.92, dish + 31), (ri * 0.80, dish + 34), (ri * 0.90, dish + 40), (ri + 6, dish + 42)])
    s = Skin(lambda a, b: np.stack([np.asarray(a, float), np.asarray(b, float), zf(np.hypot(a, b))], -1), (0, 0, 1))

    def rho(t):                                          # 다리에서는 통에 닿고, 사이는 우묵하게
        d = np.abs((t * lobes / (2 * math.pi) + 0.5) % 1 - 0.5) * 2 * math.pi / lobes
        return ri + 4 - (1 - bite) * ri * ramp(half * 0.62, half * 1.28, d)
    t = np.arange(108) * 2 * math.pi / 108
    edge = [(rho(a) * math.cos(a), rho(a) * math.sin(a)) for a in t]
    circ = lambda r, n, cx=0.0, cy=0.0: [(cx + r * math.cos(a), cy + r * math.sin(a)) for a in np.arange(n) * 2 * math.pi / n]
    cut = [circ(hub * 0.66, 40)]
    if slot:
        a, b, w = slot
        for k in range(lobes):
            c = (k + 0.5) * 2 * math.pi / lobes
            cut.append([(b * math.cos(c + q), b * math.sin(c + q)) for q in np.linspace(-w, w, 9)] + [(a * math.cos(c + q), a * math.sin(c + q)) for q in np.linspace(w, -w, 9)])
    ringf = [[(r * math.cos(a), r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, max(24, int(r / 5)))] for r in (hub * 1.34, hub * 1.44, hub * 1.80, hub * 1.92, ri * 0.80)]
    out += [plate(s, edge, cut, WHEEL, 34, 26, 4, 15, 0, ringf, 13, None)]
    for k in range(lobes):                               # 다리 끝의 받침과 큰 볼트 두 개씩
        c = k * 2 * math.pi / lobes
        for q in (-0.15, 0.15):
            p = (ri * 0.90 * math.cos(c + q), ri * 0.90 * math.sin(c + q), dish + 40)
            out += [drum(19, 0, 4, STEEL, p, (0, 0, 1), 18, 1), hexbolt((p[0], p[1], dish + 44), (0, 0, 1), 13, 14, SILVER), drum(7, 14, 24, SILVER, (p[0], p[1], dish + 44), (0, 0, 1), 10, 2)]
    for x, y, z in circle((0, 0, dish), hub * 1.10, holes, "z", 0.39):
        out += [drum(17, 0, 3.5, STEEL, (x, y, z), (0, 0, 1), 16, 1), hexbolt((x, y, z + 3), (0, 0, 1), 12.5, 13, SILVER), drum(7, 13, 24, SILVER, (x, y, z + 3), (0, 0, 1), 10, 2)]
    return out


def wheels():
    m = T.mesh
    r = lug_tyre(575, 372, 322, 17, 46, FY)
    m["ftyre~n"] = join(r, *rim(316, 372, -26, 96, 8, 4, 0.81, 0.50))
    m["rtyre~n"] = join(lug_tyre(792, 480, 446, 20, 56, RY, 1.22), *rim(438, 480, 18, 124, 8, 4, 0.99, 0.46, (322, 364, 0.44)))
    # 앞 바퀴통: 갈비 난 검은 유성기어 집
    f = [spin([(92, -22), (92, -8), (84, 0), (80, 34), (72, 42), (50, 46), (46, 58), (0, 60)], HUBC, (0, 0, 0), (0, 0, 1), 40)]
    f += [bar((78 * math.cos(a), 78 * math.sin(a), -6), (70 * math.cos(a), 70 * math.sin(a), 38), 8, 16, HUBC, (math.cos(a), math.sin(a), 0)) for a in np.arange(10) * math.pi / 5]
    f += [*bolts(circle((0, 0, 46), 60, 5, "z", 0.2), (0, 0, 1), 6, 6, SILVER), drum(17, 58, 66, HUBC, (0, 0, 0), (0, 0, 1), 6, 2)]
    m["fhub~n"] = join(f)
    # 뒤 웨이트: 두툼한 검은 고리와 은색 볼트 넷
    d = [spin([(246, 46), (254, 58), (254, 96), (250, 112), (236, 122), (196, 122), (178, 116), (168, 100), (168, 40)], HUBC, (0, 0, 0), (0, 0, 1), 64)]
    for k in range(4):
        a = k * math.pi / 2 + 0.4
        c, s_ = math.cos(a), math.sin(a)
        d += [rbox((211 * c, 211 * s_, 118), (-s_, c, 0), (-c, -s_, 0), 74, 62, [(-4, 0), (7, 0), (10, 3)], 14, HUBC), drum(20, 10, 14, STEEL, (211 * c, 211 * s_, 118), (0, 0, 1), 20, 1), hexbolt((211 * c, 211 * s_, 132), (0, 0, 1), 15, 15, SILVER), drum(9, 15, 30, SILVER, (211 * c, 211 * s_, 132), (0, 0, 1), 12, 2)]
    m["rdisc~n"] = join(d)
    # 뒤 바퀴통
    g = [spin([(96, -8), (96, 34), (88, 42), (64, 46), (60, 84), (52, 92), (0, 94)], HUBC, (0, 0, 0), (0, 0, 1), 44)]
    g += [bar((64 * math.cos(a), 64 * math.sin(a), 46), (60 * math.cos(a), 60 * math.sin(a), 86), 9, 12, HUBC, (math.cos(a), math.sin(a), 0)) for a in np.arange(12) * math.pi / 6]
    g += [drum(24, 92, 100, HUBC, (0, 0, 0), (0, 0, 1), 6, 2)]
    m["rhub~n"] = join(g)
    for i, (n, s, q) in enumerate(T.nodes):
        if s in ("ftyre", "fhub", "rtyre", "rdisc", "rhub"):
            T.nodes[i] = (n, s + "~n", q)
    for s in ("ftyre", "fhub", "rtyre", "rdisc", "rhub"):
        m.pop(s)


# ── 앞바퀴 흙받이 ──
def ffender():
    c = np.array((0.0, FY))
    pts = np.array([(-145, 1181), (-84, 1201), (38, 1219), (106, 1224), (174, 1220), (242, 1204), (310, 1177), (378, 1140), (446, 1093), (514, 1025), (582, 916), (636, 793)], float)
    pts = c + (pts - c) * 1.012
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    fx, fy = through(np.c_[d, pts[:, 0]]), through(np.c_[d, pts[:, 1]])
    L = d[-1]
    # 가운데가 도톰하고 양옆이 한 단 낮다. 앞코와 바깥 가장자리는 아래로 말린다
    band = through([(0, -13), (30, -4), (74, 0), (88, 9), (180, 13), (272, 9), (286, 0), (330, -5), (360, -16)])

    def f(a, b):
        a, b = np.asarray(a, float), np.asarray(b, float)
        x, y = fx(a), fy(a)
        r = np.stack([x - c[0], y - c[1]], -1)
        r /= np.linalg.norm(r, axis=-1, keepdims=True)
        up = band(b) * (0.35 + 0.65 * ramp(0, 120, a)) - 9 * (1 - ramp(0, 110, a)) ** 2
        return np.stack([x + r[..., 0] * up, y + r[..., 1] * up, 640 + b], -1)
    s = Skin(f, lambda p: np.c_[p[:, 0] - c[0], p[:, 1] - c[1], 0 * p[:, 0]])
    fold_ = [[(a, b) for a in np.linspace(20, L - 20, 30)] for b in (30, 74, 88, 180, 272, 286, 330)]
    out = [plate(s, [(0, 26, 46), (0, 334, 70), (120, 360, 60), (L, 360, 24), (L, 0, 24), (90, 0, 60)], (), COAT, 46, 30, 5, 15, 0, fold_, 6)]
    for a, b in ((330, 38), (520, 38), (330, 322), (520, 322)):
        p, n = s.at([(a, b)], 1)
        out += [drum(13, 0, 4, SILVER, p[0], n[0], 18, 1), hexbolt(p[0] + n[0] * 3, n[0], 9, 7, SILVER)]
    # 받침: 너클에서 올라온 굵은 봉과 판
    out += [tubeq([(40, 760, 596), (52, 980, 566), (56, 1090, 590), (56, 1176, 660), (56, 1192, 760), (56, 1196, 930)], 34, 26, 8, COAT, (1, 0, 0), 2, 60), rbox((56, 1190, 780), (0, 0, 1), (1, 0, 0), 250, 210, [(0, 0), (8, 0)], 20, COAT), box(10, 90, 716, 790, 566, 612, COAT, 10)]
    pair("ffender_72", *out)


# ── 앞 웨이트 받침 ──
def weight():
    """앞이 트인 각진 주물 받침. 속에 볼트 자리 둘과 가운데 끌이핀."""
    Y0, W, H_ = 788, 566, 172
    loop = lambda x, i, r=26: [(x, Y0 + b, a) for a, b in ring2(W - 2 * i, H_ - 2 * i, max(r - i, 3), 4)]
    out = [mould([loop(-716, 6), loop(-722, 0), loop(-890, 0), loop(-898, 4), loop(-902, 12)], COAT, True, False), flip(mould([loop(-902, 12), loop(-902, 17), loop(-898, 20), loop(-762, 24)], COAT, True, False)), quad(loop(-762, 24), COAT, (-1, 0, 0)), quad(loop(-716, 6), COAT, (1, 0, 0))]
    a, b = loop(-902, 12), loop(-902, 17)
    out += [quad([a[i], a[(i + 1) % len(a)], b[(i + 1) % len(b)], b[i]], COAT, (-1, 0, 0)) for i in range(len(a))]
    for z in (-125, 125):                                # 아래가 둥근 귀와 큰 볼트
        out += [front([(z - 40, Y0 + 62), (z - 40, Y0 - 34), *[(z + 40 * math.cos(q), Y0 - 34 + 28 * math.sin(q)) for q in np.linspace(math.pi, 2 * math.pi, 9)], (z + 40, Y0 - 34), (z + 40, Y0 + 62)], -826, -762, COAT)]
        out += [drum(28, 0, 6, STEEL, (-826, Y0 - 12, z), (-1, 0, 0), 26, 2), hexbolt((-832, Y0 - 12, z), (-1, 0, 0), 22, 18, SILVER), drum(12, 18, 34, SILVER, (-832, Y0 - 12, z), (-1, 0, 0), 14, 3), drum(15, 0, 3, STEEL, (-826, Y0 + 40, z), (-1, 0, 0), 18, 1)]
    out += [box(-880, -762, Y0 - 64, Y0 + 64, z - 5, z + 5, COAT, 2) for z in (-212, 212)]
    again("weight_21"); put("weight_21", *out)
    b_ = [box(-470, -440, 612, 832, -226, 226, COAT, 8)]
    for s in (-1, 1):                                    # 차대에 붙는 판과 옆 갈비
        b_ += [side([(-716, 708), (-716, 862), (-560, 862), (-440, 840), (-440, 622), (-560, 640)], s * 168 - 10, s * 168 + 10, COAT), side([(-716, 740), (-716, 840), (-440, 820), (-440, 680)], s * 96 - 7, s * 96 + 7, COAT), *[drum(14, 0, 4, STEEL, (-470, y, s * 200), (-1, 0, 0), 16, 1) for y in (650, 790)], *bolts([(-474, y, s * 200) for y in (650, 790)], (-1, 0, 0), 12, 12, SILVER), *bolts([(x, y, s * 178) for x in (-520, -640) for y in (720, 800)], (0, 0, s), 12, 10, SILVER)]
    again("weight_23"); put("weight_23", *b_)
    px = -868
    pin = [rbox((-600, 862, 0), (0, 0, 1), (1, 0, 0), 300, 230, [(0, 0), (12, 0), (14, 2)], 26, COAT), yd(15, Y0 - 112, Y0 + 104, SILVER, px, 0, 22, 3), yd(24, Y0 + 86, Y0 + 96, SILVER, px, 0, 22, 2), yd(19, Y0 + 104, Y0 + 116, SILVER, px, 0, 20, 4)]
    pin += [sweep(np.array([(px - 4 + 30 * (1 - math.cos(q)) * 0.5 - 15, Y0 - 40 + 8 * math.sin(q * 2), 24 * math.sin(q)) for q in np.linspace(0, 2 * math.pi, 25)]), 3.2, SILVER, 7, False), box(-712, -690, 700, 760, -120, 120, COAT, 4)]
    again("weight_331"); put("weight_331", *pin)


def shellm(rows, color, back=5):
    """단면들을 이은 겉판: 안쪽 면도 어둡게."""
    r = mould(rows, color, False, False)
    return join(r, Raw(r.p - r.n * back, -r.n, (0.12, 0.12, 0.13), r.t[:, ::-1]))


def grid(rows, color, out):
    r = surf(np.array(rows, float), lambda i, j: color)
    return r if (r.n @ np.asarray(out, float)).mean() > 0 else flip(r)


def C(ix, iy):
    """배치도의 점 → 모형의 (x, y) (yt490.py의 것과 같다)."""
    return 2400 + (ix - 832) * 2.18, 2765 - 2.18 * (iy - 65)


# ── 뒷바퀴 흙받이 ──
def rfender():
    fe = np.array([(1323, 934), (1397, 1086), (1528, 1346), (1702, 1559), (1916, 1716), (2156, 1804), (2330, 1834), (2470, 1842)], float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(fe, axis=0), axis=1))]
    fx, fy = through(np.c_[d, fe[:, 0]]), through(np.c_[d, fe[:, 1]])
    a = np.linspace(0, d[-1], 26)
    p1 = np.c_[fx(a), fy(a)]
    p2 = np.array([(2470, 1842), (2560, 1775), (2700, 1665), (2850, 1548), (2985, 1441), (3012, 1418)], float)
    n1 = np.gradient(p1, axis=0); n1 = np.c_[-n1[:, 1], n1[:, 0]]; n1 /= np.linalg.norm(n1, axis=1, keepdims=True)
    q = np.array((0.60, 0.80))
    n2 = np.tile(q, (len(p2), 1))
    m = n1[-1] + q; m /= np.linalg.norm(m)
    n1[-1], n2[0] = m / (m @ n1[-1]), m / (m @ q)
    L = d[-1] + 700
    out, ext = [], []
    for p, n, s0 in ((p1, n1, 0.0), (p2, n2, d[-1])):
        s = s0 + np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        red, blk = [], []
        for (x, y), v, t in zip(p, n, s):
            k = t / L
            z0, z1 = 612 - 34 * k, 716 + 86 * float(ramp(0, 0.34, k)) + 54 * min(1, k * 1.9)
            sec = [(z0, -46), (z0, -12), (z0 + 5, -3), (z0 + 15, 1), (z0 + 60, 7), ((z0 + z1) / 2 + 10, 10), (z1 - 56, 5), (z1 - 40, 0), (z1 - 27, -9), (z1 - 17, -22), (z1 + 8, -66), (z1 + 18, -92), (z1 + 20, -106), (z1 + 16, -113)]
            red.append([(x + v[0] * o, y + v[1] * o, z) for z, o in sec])
            e = 0.55 + 0.45 * float(ramp(0, 0.34, k)) + 0.18 * max(0.0, k - 0.6)
            sec = [(z1 + 10, -96), (z1 + 23, -98), (z1 + 30, -99), (z1 + 30 + 38 * e, -103), (z1 + 30 + 66 * e, -108), (z1 + 30 + 80 * e, -114), (z1 + 30 + 88 * e, -122), (z1 + 30 + 91 * e, -132), (z1 + 30 + 91 * e, -146 - 12 * e), (z1 + 30 + 87 * e, -150 - 12 * e)]
            blk.append([(x + v[0] * o, y + v[1] * o, z) for z, o in sec])
        out.append(shellm(red, TRED)); ext.append((s, blk))
    # 캐빈 뒤로 안쪽까지 이어지는 비스듬한 세모 면과 옆막이
    inn = []
    t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p2, axis=0), axis=1))]
    for (x, y), v, q in zip(p2, n2, t / t[-1]):
        w = 14 + 176 * float(np.clip(q / 0.62, 0, 1))
        sec = [(580 - w, -58 - w * 0.52), (580 - w + 3, -44 - w * 0.52), (580 - w + 12, -34 - w * 0.50), (578, -9), (590, -3)]
        inn.append([(x + v[0] * o, y + v[1] * o, z) for z, o in sec])
    out += [shellm(inn, TRED)]
    out += [side([(2300, 1782), (2452, 1816), (2560, 1730), (2560, 1560), (2400, 1560)], 566, 572, PLAS)]
    low = [inn[-1][0], (inn[-1][0][0] - 40, inn[-1][0][1] - 54, inn[-1][0][2])]
    out += [grid([[inn[-1][3], inn[-1][1], inn[-1][0]], [np.add(inn[-1][3], (-26, -34, 0)), np.add(inn[-1][1], (-26, -34, 0)), low[1]]], TRED, (0.6, -0.8, 0))]
    e = np.array([red[-1], [(x - 22, y - 28, z) for x, y, z in red[-1]]])
    out += [grid(e, TRED, (0.6, -0.8, 0))]
    out += [rbox((2872, 1532, 660), (0, 0, -1), (-0.79, 0.61, 0), 44, 66, [(6, 0), (13, 0), (16, 3)], 8, CAP), rbox((2872, 1532, 660), (0, 0, -1), (-0.79, 0.61, 0), 22, 34, [(15, 0), (22, 2)], 5, COAT)]      # 승강 스위치
    pair("rfender_242", *out)
    out = [shellm(b, PLAS) for _, b in ext]
    b = ext[0][1]
    out += [sweep(np.array([r[3] for r in b[1:]]) + (0, 1, 0), 3.5, PLAS, 5, False)]
    for i in (4, 10, 16, 22):
        c, n = np.array(b[i][2]) * 0.4 + np.array(b[i][3]) * 0.6, n1[i]
        out += [drum(15, -1, 3, SILVER, c, (*n, 0), 18, 1), hexbolt(c + np.array((*n, 0)) * 3, (*n, 0), 10, 7, SILVER)]
    pair("rfender_243", *out)


# ── 문과 유리 ──
def pane_(s, pts, r, w, bead=5, step=70, off=0.0):
    """유리 한 장: 둥근 모서리, 검은 테두리(인쇄 띠)와 고무 물림, 양면 유리."""
    o = outline(pts, r, 40, 7)
    n, _ = normals2(o)
    inn = o + n * w
    q = [tuple(x) for x in o]
    return join(plate(s, q, [[tuple(x) for x in inn]], CAP, 60, 40, 3, 11, 0, (), 9, None, off, 2), fill(s, o + n * (w - 6), (), GLASS, step, off - 3, (), 4, GLASS))


def doors():
    g = [(222, 860, 618), (360, 860, 622), (425, 730, 628), (502, 636, 632), (600, 566, 632), (700, 526, 628), (836, 498, 616), (818, 380, 600), (790, 216, 586), (700, 186, 588), (560, 184, 590), (400, 192, 592), (304, 210, 594), (270, 260, 602), (218, 400, 630), (186, 560, 646), (176, 690, 644), (180, 860, 624)]
    p = np.array([(*C(a, b), z) for a, b, z in g])
    u, v = (p[:, 0] - 1700) / 700, (p[:, 1] - 1750) / 700
    k = np.linalg.lstsq(np.c_[np.ones(len(u)), u, v, u * u, u * v, v * v], p[:, 2] + 10, rcond=None)[0]

    def f(a, b):
        a, b = np.asarray(a, float), np.asarray(b, float)
        u, v = (a - 1700) / 700, (b - 1750) / 700
        return np.stack([a, b, k[0] + k[1] * u + k[2] * v + k[3] * u * u + k[4] * u * v + k[5] * v * v], -1)
    s = Skin(f, (0, 0, 1))
    q = [(*C(a, b), r) for a, b, r in ((183, 862, 50), (366, 862, 70), (430, 728, 300), (505, 632, 500), (602, 562, 500), (702, 522, 500), (842, 496, 60), (820, 370, 400), (793, 196, 90), (690, 184, 400), (560, 182, 500), (400, 189, 400), (292, 206, 90), (218, 400, 500), (188, 560, 500), (178, 690, 400))][::-1]
    out = [pane_(s, q, 0, 36)]
    z = lambda x, y: float(f(np.array(x), np.array(y))[2])
    # 손잡이: 우묵한 검은 판, 세로 손잡이, 열쇠 구멍
    c = np.array((948.0, 1594, z(980, 1594) + 6))
    X, Y = np.array((1.0, 0, 0)), np.array((0.10, 1, 0))
    out += [rbox(c, X, Y, 122, 236, [(-16, 0), (6, 0), (16, 5)], 24, CAP), quad([c + (a, b, 16.2) for a, b in ring2(80, 176, 18, 4)], COAT, (0, 0, 1)), bowl(c + (0, 0, 16.6), X, Y, 84, 180, [(0.2, 0), (0.4, 3)], 18, MESH)]
    out += [tubeq([c + (-22, -72, 14), c + (-22, -62, 40), c + (-12, 40, 44), c + (-10, 62, 16)], 24, 15, 6, CAP, (1, 0, 0), 2, 14), drum(14, 14, 24, CHROME, c + (30, -40, 0), (0, 0, 1), 20, 2), drum(9, 24, 25, COAT, c + (30, -40, 0), (0, 0, 1), 12), rbox(c + (30, 30, 16), X, Y, 26, 60, [(0, 0), (7, 0), (10, 3)], 8, COAT)]
    # 경첩 팔: 앞으로 갈수록 가늘다
    for (xa, ya), (xb, yb) in (((2262, 2352), (1935, 2372)), ((2352, 1846), (2000, 1806))):
        za, zb = z(xa - 40, ya) + 26, z(xb, yb) + 16
        out += [tubeq([(xa, ya, za - 6), (xa - 60, ya, za), (xb + 90, yb, zb + 4), (xb, yb, zb)], [18, 18, 14, 10], [84, 80, 46, 30], 5, CAP, (0, 1, 0), 2), drum(24, -52, 52, CAP, (xa + 6, ya, za - 10), (0, 1, 0), 18, 4)]
        out += [g for t in (0.12, 0.62, 0.90) for g in (drum(14, -14, 16 if t < 0.5 else 13, CAP, (xa + (xb - xa) * t, ya + (yb - ya) * t, za + (zb - za) * t), (0, 0, 1), 18, 3), drum(7, 10, 17 if t < 0.5 else 15, SILVER, (xa + (xb - xa) * t, ya + (yb - ya) * t, za + (zb - za) * t), (0, 0, 1), 12, 2))]
    # 안쪽 손잡이 봉
    out += [sweep([(*C(225, 560), 610), (*C(420, 540), 604), (*C(690, 500), 600)], 10, CAP, 8)]
    pair("cabdoor_306", *out)


def windows():
    # 앞유리
    fx = through([(C(0, iy)[1], C(ix, 0)[0] - 14) for ix, iy in ((166, 836), (158, 690), (172, 560), (212, 382), (266, 226), (276, 200))])
    f = lambda a, b: np.stack([fx(b) - 72 * (1 - (np.asarray(a, float) / 620) ** 2), np.asarray(b, float), np.asarray(a, float)], -1)
    s = Skin(f, (-1, 0, 0))
    y = lambda iy: C(0, iy)[1]
    L = [(588, y(832), 80), (612, y(690), 600), (616, y(560), 700), (600, y(382), 700), (566, y(214), 70)]
    pts = L[::-1] + [(-z, v, r) for z, v, r in L]
    out = [pane_(s, pts, 0, 40)]
    # 큰 와이퍼: 왼쪽 기둥의 모터에서 유리를 가로지른다
    P = lambda z, v, d: s.at([(z, v)], d)[0][0]
    a, b, c = P(548, 1838, 20), P(520, 1850, 46), P(286, 1886, 34)
    out += [rbox(P(552, 1836, -4), (0, 0, 1), (0, 1, 0), 74, 96, [(-34, 0), (6, 0), (16, 6)], 16, CAP) if False else drum(27, -6, 30, CAP, P(548, 1838, 0), (-1, 0, 0), 22, 5), drum(13, 28, 44, STEEL, P(548, 1838, 0), (-1, 0, 0), 14, 3)]
    out += [tubeq([a, b, (b + c) / 2 + (-6, 0, 0), c], [26, 24, 17, 13], [15, 14, 10, 8], 3, CAP, (1, 0, 0), 2)]
    bl = [P(z, 1886 + (z - 286) * 0.055, 14) for z in np.linspace(530, 42, 9)]
    out += [tubeq(bl, 9, 20, 3, CAP, (1, 0, 0), 1), tubeq([(p + (-14, 0, 0)) for p in bl[2:7]], 13, 9, 2, CAP, (1, 0, 0), 1), rbox(P(286, 1886, 26), (0, 0, 1), (0, 1, 0), 60, 30, [(0, 0), (10, 0), (13, 3)], 6, CAP) if False else box(P(286, 1886, 30)[0] - 6, P(286, 1886, 30)[0] + 12, 1872, 1900, 262, 310, CAP, 4)]
    for z in (-60, 0, 60):                               # 유리 아래의 흡기 덮개 살
        pass
    put("cabglass_307", *out)
    # 뒷유리
    fx2 = through([(C(0, iy)[1], C(ix, 0)[0] + 10) for ix, iy in ((866, 566), (862, 500), (842, 380), (818, 226), (815, 206))])
    g = lambda a, b: np.stack([fx2(b) + 30 * (1 - (np.asarray(a, float) / 580) ** 2), np.asarray(b, float), np.asarray(a, float)], -1)
    s = Skin(g, (1, 0, 0))
    R = [(450, y(562), 60), (556, y(498), 90), (560, y(380), 600), (540, y(212), 70)]
    out = [pane_(s, R + [(-z, v, r) for z, v, r in R[::-1]], 0, 34)]
    P = lambda z, v, d: s.at([(z, v)], d)[0][0]
    for z in (-400, 400):                                # 위 경첩과 옆의 가스 쇼바
        out += [rbox(P(z, y(232), 0), (0, 0, -1), (0, 1, 0), 92, 60, [(-4, 0), (12, 0), (18, 4)], 12, CAP), drum(11, 14, 22, SILVER, P(z - 24, y(232), 0), (1, 0, 0), 14, 2), drum(11, 14, 22, SILVER, P(z + 24, y(232), 0), (1, 0, 0), 14, 2)]
    out += [tube([P(-120, y(516), 2), P(-120, y(516), 40), P(120, y(516), 40), P(120, y(516), 2)], 10, CAP, 16, 10), rbox(P(0, y(530), 4), (0, 0, -1), (0, 1, 0), 110, 44, [(0, 0), (12, 0), (16, 4)], 10, CAP)]
    a, c = P(-30, y(250), 26), P(160, y(330), 26)
    out += [rbox(P(-30, y(246), 0), (0, 0, -1), (0, 1, 0), 120, 74, [(-3, 0), (26, 0), (34, 6)], 16, CAP), tubeq([a, a * 0.4 + c * 0.6 + (8, 0, 0), c], [18, 14, 10], [11, 9, 7], 2.5, CAP, (1, 0, 0), 1)]
    q = np.array([P(160 + t * 170, y(330) - t * 120, 12) for t in np.linspace(-1, 1, 7)])
    out += [tubeq(q, 8, 18, 2.5, CAP, (1, 0, 0), 1)]
    put("cabglass_308", *out)


# ── 지붕 ──
XR = [1128, 1240, 1458, 1676, 2112, 2396, 2632]
YT = through([(1128, 2618), (1240, 2662), (1458, 2702), (1676, 2726), (2112, 2766), (2396, 2771), (2632, 2759), (2740, 2751), (2842, 2738)])
YB = through([(1128, 2578), (1170, 2566), (1232, 2516), (1458, 2520), (1676, 2536), (2112, 2538), (2360, 2506), (2580, 2500)])
WR = through([(1128, 598), (1240, 612), (1458, 620), (1676, 624), (2112, 620), (2396, 612), (2632, 606), (2740, 612), (2842, 622)])
SECR = [(0, 1.0, 0), (0.30, 1.0, -4), (0.50, 1.0, -11), (0.535, 1.0, -17), (0.70, 1.0, -26), (0.83, 1.0, -40), (0.875, 1.0, -48), (0.908, 1.0, -62), (0.93, 0.62, -30), (0.985, 0.40, 0), (1.0, 0.36, 0), (1.0, 0.33, 0), (0.988, 0.28, 0), (0.975, 0.03, 0), (0.968, 0.0, 0), (0.94, 0.0, 0)]


def roofsec(x, yt, yb, w, bow=0.0, squash=1.0, nose=0.0, turn=62):
    """지붕의 단면. nose(0~1)는 앞 끝: 모서리가 둥글게 물러나고 옆의 접힌 선이 하나로 모인다."""
    h = yt - yb
    m = min(1, h / 150) ** (1 + nose)
    half = []
    for i, (k, q, d) in enumerate(SECR):
        if nose and i >= 8:
            k, q = k + (1 - k) * nose if i < 14 else k, q + (0.5 - q) * nose * (0.7 if i < 13 else 0)
        if not turn and i >= 14:                           # 뒤 챙: 아래 가장자리도 옆 끝까지
            k += (1 - k) * nose
        half.append((x - bow * (1 - k * k) + nose * turn * max(0, (k - 0.72) / 0.28) ** 2.6, yb + h * min(1, q) + d * squash * m, w * k))
    half = [(a, min(b, half[max(i - 1, 0)][1] if i else b), c) for i, (a, b, c) in enumerate(half)]
    return [(a, b, -c) for a, b, c in half[:0:-1]] + half


def roof():
    top = [roofsec(1140, 2574, 2570, 590, 44, 0.2, 1.0), roofsec(1127, 2581, 2571, 596, 46, 0.4, 1.0), roofsec(1122, 2596, 2572, 599, 46, 0.5, 1.0), roofsec(1126, 2610, 2573, 601, 46, 0.6, 1.0), roofsec(1141, 2622, 2572, 603, 46, 0.7, 0.96)]
    for x in np.r_[np.linspace(1178, 1440, 7), np.linspace(1500, 2632, 12)]:
        top.append(roofsec(x, float(YT(x)), float(YB(x)), float(WR(x)), 46 * (1 - ramp(1144, 1440, x)), 1.0, 1 - float(ramp(1130, 1300, x))))
    out = [shellm(top, TRED)]
    # 앞 챙 밑의 검은 등판: 등이 들어앉는다
    zs = np.linspace(-1, 1, 13)
    pan = [[(x - b * (1 - k * k), y, w * k) for k in zs] for x, y, w, b in ((1146, 2572, 560, 44), (1168, 2566, 566, 44), (1180, 2556, 566, 44), (1204, 2452, 560, 60), (1222, 2430, 556, 66))]
    out += [grid(pan, PLAS, (-1, -0.4, 0))]
    out += [sweep(np.array(pan[-1]) + (6, -4, 0), 10, CAP, 8)]
    for z in (-1, 1):                                    # 양 끝을 막는 옆판
        out += [side([(1150, 2574), (1222, 2430), (1300, 2420), (1300, 2520), (1240, 2530)], z * 568 - 6, z * 568 + 6, CAP)]
    # 천장과 옆 가장자리의 검은 띠
    out += [flat([(1230, -556), (1230, 556), (2600, 546), (2600, -546)], C(0, 178)[1], C(0, 172)[1], CLOTH)]
    out += [skinz([(1236, 2510), (1458, 2510), (1676, 2526), (2112, 2528), (2360, 2498), (2612, 2492)], s * 556, s * 602, CAP, 14) for s in (-1, 1)]
    # 뒤쪽 검은 부분: 뒤로 갈수록 넓어지고, 뒷면은 아래로 갈수록 앞으로 기운다
    st = [(2628, 2500, 0), (2632, 2506, -4), (2690, 2566, -3), (2760, 2640, -2), (2822, 2706, 0), (2842, 2728, 0)]
    rows = [roofsec(x, float(YT(x)) + q, yb, float(WR(x)) + (0 if i else -6), 0, 1.0, (0, 0, 0.35, 0.8, 1, 1)[i], 0) for i, (x, yb, q) in enumerate(st)]
    rows = [[(x - 34 * k * (z / 610) ** 2, y - 46 * k * abs(z / 610) ** 2.4, z) for x, y, z in r] for k, r in zip((0, 0.02, 0.25, 0.6, 0.9, 1.0), rows)]
    out += [shellm(rows, PLAS)]
    low = [[(r[0][0] + 1 + 34 * k * (1 - (z / 610) ** 2), r[0][1] + 46 * k * (1 - abs(z / 610) ** 2.4), z) for z in np.linspace(r[0][2], r[-1][2], 17)] for k, r in zip((0, 0.02, 0.25, 0.6, 0.9, 1.0), rows)]
    out += [grid(low, PLAS, (0.7, -0.7, 0)), quad([(rows[-1][i][0], rows[-1][i][1], rows[-1][i][2]) for i in range(len(rows[-1]))], PLAS, (1, 0, 0))]
    o, v = np.array((2606.0, 2486, 0)), np.array((214, 238, 0.0)) / np.linalg.norm((214, 238))
    out += [rbox(o + v * 150, (0, 0, -1), v, 760, 170, [(-6, -4), (6, 0), (10, 4)], 30, PLAS), *[rbox(o + v * (92 + i * 29) + np.array((0.74, -0.67, 0)) * 14, (0, 0, -1), v, 640, 9, [(-1, 0), (6, 1)], 3, CAP) for i in range(5)]]
    # 왼쪽 뒤의 공기구멍: 검은 판에 가로 살
    def wall(x, q):                                      # 옆면의 자리: q 0 아래 접힌 선 → 1 위 모서리
        r = roofsec(x, float(YT(x)), float(YB(x)), float(WR(x)))[len(SECR) - 1:]
        a, b = np.array(r[9]), np.array(r[7])
        return a + (b - a) * q
    a, b, c = wall(2330, 0.10), wall(2600, 0.10), wall(2330, 0.92)
    u, v = b - a, c - a
    v = v - u * (v @ u) / (u @ u)
    w, h = np.linalg.norm(u), np.linalg.norm(v)
    o = a + u / 2 + v / 2
    n = np.cross(u, v); n /= np.linalg.norm(n)
    lou = [rbox(o, u, v, w, h, [(-6, 0), (5, 0), (9, 4)], 18, PLAS), quad([o + n * 9.3 + u / w * a_ + v / h * b_ for a_, b_ in ring2(w - 34, h - 30, 10, 3)], MESH, n)]
    k = max(3, int((h - 34) // 15))
    lou += [quad([o + n * 9.8 + u / w * (s * (w / 2 - 20)) + v / h * ((i - (k - 1) / 2) * 15 + t) + n * d for s, t, d in ((-1, -5, 5), (1, -5, 5), (1, 5, 0), (-1, 5, 0))], PLAS, n) for i in range(k)]
    out += lou + [join(*lou).flip()]
    # 앞 가장자리 가운데의 카메라 자리, 윗면의 뚜껑 볼트
    again("roof_315"); put("roof_315", *out)
    # 왼쪽 앞의 가는 안테나 (라디오)
    put("audio_318", box(1130, 1170, 2470, 2516, 566, 606, CAP, 5), tube([(1150, 2500, 600), (1150, 2520, 640), (1150, 2560, 646)], 9, CAP, 20, 8), rod((1150, 2550, 646), (1150, 2640, 646), 7, CAP, 10), rod((1150, 2636, 646), (1156, 3020, 648), 2.6, CAP, 6))
    # 작업등
    lamp = [flood((1186 - 50 * (1 - (z / 560) ** 2), 2503, z), (-1, -0.22, 0.10 * z / 400), 136, 90, 60) for z in (290, 470)]
    again("lamp_336"); pair("lamp_336", lamp[0]); pair("lamp_336", lamp[1])
    again("lamp_337"); pair("lamp_337", flood((2752, 2545, 560), (1, -0.12, 0.06), 150, 96, 60), tubeq([(2600, 2480, 548), (2680, 2470, 560), (2700, 2500, 560)], 44, 12, 4, CAP, (0, 0, 1), 2, 14))


# ── 작은 등 · 손잡이 봉 · 거울 ──
def smalls():
    pipe = bent([(1000, 2052, 636), (968, 2052, 704), (815, 2070, 722), (700, 1945, 726), (672, 1865, 726), (650, 1330, 726), (706, 1260, 724), (860, 1264, 704), (936, 1264, 628)], 46)
    again("cabframe_303")
    inner = tube([(*C(210, 640), 604), (*C(232, 600), 566), (*C(290, 330), 548), (*C(300, 290), 566)], 11, CAP, 30, 10)
    foot = lambda *ps: [g for p in ps for g in (rbox(p, (1, 0, 0), (0, 1, 0), 70, 90, [(-10, 0), (6, 0), (9, 3)], 12, COAT), *[drum(8, 8, 16, SILVER, (p[0], p[1] + d, 628 if p[2] > 624 else 622), (0, 0, 1), 6, 2) for d in (-28, 28)])]
    put("cabframe_303", sweep(pipe, 16.5, COAT, 14), *foot((1006, 2052, 628), (940, 1264, 622)), inner)
    # 오른쪽 봉은 배기관에 물린 띠에서 끝난다
    short = bent([(1000, 2052, 636), (968, 2052, 704), (815, 2070, 722), (700, 1945, 726), (672, 1865, 726), (656, 1610, 726), (700, 1580, 682)], 46)
    put("cabframe_303", join(sweep(short, 16.5, COAT, 14), *foot((1006, 2052, 628)), inner).flip(), spin([(67, 1562), (74, 1564), (74, 1596), (67, 1598)], COAT, (740, 0, -640), (0, 1, 0), 36), *bolts([(800, 1580, -700)], (0.7, 0, -0.7), 9, 14, SILVER))
    # 방향지시등: 검은 통, 위는 주황, 아래는 맑은 렌즈. 렌즈 속의 결까지
    w = [rbox((622, 1838, 764), (0, 0, 1), (0, 1, 0), 88, 214, [(-32, 6), (-20, 0), (30, 0), (36, 4)], 20, CAP)]
    for y0, h, c, c2 in ((1890, 96, AMBER, (0.80, 0.36, 0.05)), (1787, 94, WHITE_, GREY)):
        w += [rbox((588, y0, 764), (0, 0, 1), (0, 1, 0), 74, h, [(-2, 0), (18, 1), (26, 7)], 16, c)]
        w += [box(561, 564, y0 - h / 2 + 14 + i * 12, y0 - h / 2 + 17 + i * 12, 764 - 26, 764 + 26, c2, 0) for i in range(int((h - 26) // 12) + 1)]
    w += [tubeq([(640, 1846, 756), (662, 1846, 740), (668, 1846, 728)], 40, 16, 4, CAP, (0, 1, 0), 2)]
    # 뒤: 기둥을 따라 선 맑은 띠 등과 흙받이 끝의 둥근 반사판
    rows = []
    for k in np.linspace(0, 1, 7):
        x, y, z, a = 2300 + 118 * k, 2414 - 612 * k, 646 + 96 * k ** 1.4, 26 + 30 * k
        rows.append((x, y, z, a))
    w += [mould([[(x + dx * 1.0, y, z + dz) for dx, dz in ((-24, -30), (22, -30), (26, -22), (26, a - 6), (18, a), (-18, a), (-24, a - 6))] for x, y, z, a in rows], CAP), mould([[(x + dx, y, zz) for dx, zz in ((-52, 566), (24, 566), (24, z + 4), (4, z + 10), (-30, z - 4), (-52, z - 26))] for x, y, z, a in rows], COAT)]
    w += [mould([[(x + dx, y, z + dz) for dx, dz in ((26, -14), (34, -10), (35, a - 14), (28, a + 4), (16, a + 9), (6, a + 9), (6, a - 4), (20, a - 8))] for x, y, z, a in rows], WHITE_)]
    for i in range(1, 12):
        k = i / 12
        x, y, z, a = 2300 + 118 * k, 2414 - 612 * k, 646 + 96 * k ** 1.4, 26 + 30 * k
        w += [box(x + 34, x + 37, y - 2, y + 2, z - 8, z + a - 14, GREY, 0)]
    w += [drum(43, 0, 9, COAT, (2962, 1366, 830), (0.8, 0.1, 0), 28, 3), spin([(37, 9), (33, 13), (0, 15)], (0.78, 0.06, 0.05), (2962, 1366, 830), (0.8, 0.1, 0), 28, True)]
    again("lamp_221"); pair("lamp_221", *w)
    again("lamp_223"); pair("lamp_223", flood((556, 2032, 764), (-1, -0.05, 0), 118, 98, 60), tubeq([(604, 2004, 764), (640, 1990, 752), (706, 1956, 726)], 30, 14, 4, CAP, (0, 1, 0), 2))
    again("lamp_224"); put("lamp_224", tube([(2500, 2494, 584), (2540, 2476, 612), (2600, 2470, 640), (2680, 2500, 700), (2690, 2580, 712), (2690, 2628, 712)], 11, CAP, 60, 12), spin([(0, 2620), (38, 2620), (38, 2640), (34, 2646), (0, 2646)], CAP, (2690, 0, 712), (0, 1, 0), 26), spin([(33, 2646), (33, 2720), (30, 2738), (20, 2748), (0, 2752)], AMBER, (2690, 0, 712), (0, 1, 0), 26, True), *[bar((2690 + 33.6 * math.cos(a), 2652, 712 + 33.6 * math.sin(a)), (2690 + 33 * math.cos(a), 2722, 712 + 33 * math.sin(a)), 2.4, 2.4, (0.80, 0.36, 0.05), (math.cos(a), 0, math.sin(a))) for a in np.arange(12) * math.pi / 6])
    again("lamp_338"); pair("lamp_338", flood((2962, 1545, 640), (1, 0.05, 0), 112, 86, 54), tubeq([(2900, 1500, 640), (2890, 1540, 640), (2906, 1548, 640)], 44, 10, 3, CAP, (0, 0, 1), 1, 6))
    # 거울: 등이 둥근 검은 집, 테 속의 거울, 꺾인 팔
    H = lambda c, wz, hy, d: [rbox(c, (0, 0, -1), (0, 1, 0), wz, hy, [(-d, wz * 0.30), (-d * 0.90, wz * 0.18), (-d * 0.62, wz * 0.07), (-d * 0.25, 1), (0, 0), (5, 3)], wz * 0.20, CAP), flip(rbox(c + (5.2, 0, 0), (0, 0, -1), (0, 1, 0), wz - 10, hy - 10, [(-3, 3), (0, 0)], wz * 0.17, CAP, False)), quad([c + (1.5 + 4, b, a) for a, b in ring2(wz - 16, hy - 16, wz * 0.15, 4)], (0.70, 0.75, 0.80), (1, 0, 0))]
    m = [*H(np.array((905.0, 2122, 868)), 186, 262, 74), tube([(1150, 2262, 610), (1120, 2336, 660), (1070, 2352, 740), (930, 2320, 856), (884, 2290, 868), (878, 2230, 868)], 12.5, CAP, 50, 12), rbox((1150, 2262, 604), (1, 0, 0), (0, 1, 0), 64, 96, [(-14, 0), (10, 0), (14, 4)], 14, CAP), drum(19, -40, 40, CAP, (878, 2256, 868), (0, 1, 0), 18, 5)]
    again("mirror_316"); pair("mirror_316", *m)
    again("mirror_r359"); pair("mirror_r359", *H(np.array((900.0, 1902, 868)), 168, 128, 58), tubeq([(866, 1990, 868), (862, 1950, 868)], 34, 14, 4, CAP, (1, 0, 0), 2))


# ── 발판 ──
def tray(x0, x1, y, z0, z1, color=CASE, deep=30, teeth=False):
    """발판 하나: 가장자리를 접은 금속판에 구멍을 숭숭. teeth면 톱니 난 검은 판."""
    s = Skin(lambda a, b: np.stack([np.asarray(a, float), np.full(np.shape(a), float(y)), np.asarray(b, float)], -1), (0, 1, 0))
    q = [(x0, z0, 8), (x1, z0, 8), (x1, z1, 30), (x0, z1, 30)]
    out = [plate(s, q, (), color, 80, 60, 5, deep, 0, (), 6)]
    o = outline(q, 0, 60)
    out += [dots(s, o, 34, 10.5, MESH, 0.7, (), 20, 8)]
    g = [(x, z) for x in np.arange(x0 + 34, x1 - 24, 34) for z in np.arange(z0 + 30, z1 - 22, 59)]
    out += [spin([(13.5, 0), (11.5, 4.5), (9.5, 4.5), (9.0, 0)], SILVER if color == CASE else color, (x, y, z), (0, 1, 0), 10) for x, z in g] if teeth else []
    return out


def steps():
    st = []
    for y, z1 in ((877, 872), (625, 896), (378, 914)):
        st += tray(892, 1216, y, 690, z1)
    x = 1222                                             # 뒤쪽의 검은 옆판: 위는 좁고 아래로 갈수록 발판을 따라 넓다
    s = Skin(lambda a, b: np.stack([np.full(np.shape(a), 1222.0), np.asarray(b, float), np.asarray(a, float)], -1), (1, 0, 0))
    st += [plate(s, [(660, 1100, 16), (660, 336, 20), (900, 336, 30), (902, 420, 40), (846, 700, 80), (790, 940, 60), (740, 1100, 30)], (), PLAS, 90, 50, 5, 16, 0, (), 8)]
    st += [plate(Skin(lambda a, b: np.stack([np.full(np.shape(a), 884.0), np.asarray(b, float), np.asarray(a, float)], -1), (-1, 0, 0)), [(660, 940, 16), (660, 336, 20), (800, 336, 30), (800, 420, 40), (770, 900, 60)], (), PLAS, 90, 50, 5, 12, 0, (), 8)]
    st += [box(886, 1214, y - 60, y - 6, 676, 690, PLAS, 3) for y in (877, 625, 378)]
    st += [g for x in (1180,) for y in (1040, 1000) for g in bolts([(x, y, 690)], (0, 0, 1), 9, 8)]
    again("step_246"); put("step_246", *st)
    r = [*tray(968, 1190, 885, -872, -700, CASE), *tray(790, 1064, 556, -905, -720, CASE), *tray(790, 1064, 318, -920, -726, PLAS, 34, True)]
    for x, w in ((782, 10), (1066, 10)):
        s = Skin(lambda a, b, x=x: np.stack([np.full(np.shape(a), float(x)), np.asarray(b, float), np.asarray(a, float)], -1), (1 if x > 900 else -1, 0, 0))
        r += [plate(s, [(-700, 640, 14), (-700, 280, 16), (-912, 280, 40), (-916, 360, 40), (-880, 640, 40)], [[(-742, 372, 16), (-742, 500, 16), (-856, 500, 16), (-866, 372, 16)]], PLAS, 90, 50, 4, w, 0, (), 8)]
    r += [side([(958, 640), (958, 940), (1200, 940), (1200, 640)], -700, -690, PLAS), *[bar((x, 900, -690), (x, 640, -690), 30, 10, COAT) for x in (800, 1050)]]
    put("step_246", *r)


# ── 통 · 배기 ──
def vat(x, z, levels, r, color, k=4):
    """둥근 네모 통: levels = [(높이, x 폭, z 폭)]."""
    return mould([[(x + a, y, z + b) for a, b in ring2(w, h, r, k)] for y, w, h in levels], color)


def tanks():
    # 요소수 통 (왼쪽 앞): 층진 플라스틱 통, 파란 마개
    d = [vat(738, 640, [(494, 206, 210), (502, 230, 236), (520, 244, 252), (560, 250, 258), (704, 254, 262), (712, 246, 254), (724, 246, 254), (732, 254, 262), (908, 256, 264), (930, 250, 258), (940, 236, 244)], 34, PLAS)]
    d += [vat(728, 632, [(936, 214, 214), (948, 226, 226), (1176, 232, 230), (1200, 222, 220), (1213, 196, 194)], 40, PLAS), *[rbox((728 + dx, 1070, 748), (1, 0, 0), (0, 1, 0), 58, 150, [(-6, 0), (1, 0), (4, 4)], 12, PLAS) for dx in (-60, 10, 80)]]
    d += [yd(52, 1213, 1236, PLAS, 690, 640, 28, 4), *[bar((690 + 52 * math.cos(a), 1244, 640 + 52 * math.sin(a)), (690 + 52 * math.cos(a), 1290, 640 + 52 * math.sin(a)), 9, 6, PLAS, (math.cos(a), 0, math.sin(a))) for a in np.arange(12) * math.pi / 6], yd(54, 1238, 1304, PLAS, 690, 640, 28, 8)]
    d += [rbox((744, 850, 772), (1, 0, 0), (0, 1, 0), 150, 168, [(-6, 0), (0, 0), (5, 3)], 14, CASE), zd(50, 772, 792, CASE, 744, 872, 28, 3), spin([(47, 790), (47, 822), (42, 832), (0, 834)], BLUE, (744, 872, 0), (0, 0, 1), 28), *[bar((744 + 47 * math.cos(a), 872 + 47 * math.sin(a), 794), (744 + 47 * math.cos(a), 872 + 47 * math.sin(a), 824), 8, 6, BLUE, (math.cos(a), math.sin(a), 0)) for a in np.arange(12) * math.pi / 6], quad([(690, 780, 777.4), (798, 780, 777.4), (798, 806, 777.4), (690, 806, 777.4)], WHITE_, (0, 0, 1))]
    d += [bar((x, 700, 226), (x, 480, 540), 18, 60, COAT) for x in (660, 820)] + [box(622, 850, 478, 494, 540, 740, COAT, 6)]
    again("def_17"); put("def_17", *d)
    # 연료통을 감싼 검은 가림판: 결을 낸 넓은 판
    s = Skin(lambda a, b: np.stack([np.asarray(a, float), np.asarray(b, float), 652 - 26 * ramp(520, 380, b)], -1), (0, 0, 1))
    f = [plate(s, [(880, 520, 40), (930, 384, 40), (1600, 384, 20), (1600, 800, 20), (1540, 876, 40), (880, 876, 20)], (), PLAS, 90, 50, 5, 22, 0, [[(x, 500) for x in np.linspace(890, 1590, 12)]], 7)]
    f += [plate(s, [(1250, 470, 24), (1560, 470, 24), (1560, 560, 24), (1250, 560, 24)], (), PLAS, 90, 50, 4, 12, 0, (), 0, None, 7), plate(s, [(1250, 600, 24), (1560, 600, 24), (1560, 790, 24), (1250, 790, 24)], (), PLAS, 90, 50, 4, 12, 0, (), 0, None, 7)]
    f += [skinz([(880, 880), (880, 520), (930, 388), (1600, 388)], 236, 640, COAT, 5)]
    f += [g for x, y in ((960, 830), (1210, 830), (1210, 430), (1580, 430)) for g in (drum(13, 0, 4, SILVER, s.at([(x, y)], 0)[0][0], (0, 0, 1), 18, 1), hexbolt(s.at([(x, y)], 3)[0][0], (0, 0, 1), 9, 7, SILVER))]
    again("fuel_12"); put("fuel_12", *f)
    # 오른쪽은 배기 상자 뒤로 물러나 있다
    g = [vat(1330, -412, [(440, 440, 280), (452, 468, 306), (480, 482, 320), (640, 486, 324), (648, 478, 316), (660, 478, 316), (668, 486, 324), (836, 484, 322), (852, 460, 300)], 40, PLAS)]
    g += [rbox((x, 740, -574), (-1, 0, 0), (0, 1, 0), 180, 130, [(-3, 0), (4, 0), (8, 5)], 22, PLAS) for x in (1220, 1440)] + [bar((x, 430, -250), (x, 430, -560), 40, 12, COAT) for x in (1160, 1500)]
    put("fuel_12", *g)
    h = [vat(1250, 445, [(410, 600, 360), (430, 660, 384), (700, 696, 390), (846, 696, 390), (862, 660, 380)], 40, CAP), vat(1320, -400, [(450, 400, 260), (840, 440, 280), (858, 420, 260)], 40, CAP)]
    h += [sweep(bent([(1100, 440, 250), (1100, 400, 160), (1100, 400, -160), (1160, 460, -270)], 60), 24, CAP, 14), tube([(960, 850, 560), (940, 920, 600), (930, 970, 640)], 30, CAP, 40, 14), drum(42, 0, 30, CAP, (928, 972, 644), (-0.2, 0.7, 0.68), 24, 5)]
    again("fuel_10"); put("fuel_10", *h)


def exhaust():
    X, Z = 726, -640
    n = lambda y, i, r: [(X + a, y, Z + b) for a, b in ring2(284 - 2 * i, 276 - 2 * i, r, 5)]
    c = [mould([n(884, 34, 60), n(892, 8, 70), n(906, 0, 74), n(1410, 0, 74), n(1440, 8, 74), n(1462, 30, 70), n(1476, 64, 55), n(1480, 84, 40)], COAT)]
    for y in (956, 1180, 1396):                          # 눌러 낸 띠
        c += [mould([n(y - 9, 0.5, 74), n(y - 6, -4, 76), n(y + 6, -4, 76), n(y + 9, 0.5, 74)], COAT, True, False)]
    for x, z in ((X - 143, Z), (X + 10, Z - 139)):       # 세로 이음 테와 볼트
        if x < X:
            c += [box(x - 16, x + 4, 900, 1440, z - 5, z + 5, COAT, 2), *[zd(9, z - 12, z + 12, SILVER, x - 8, y, 6, 2) for y in range(940, 1430, 80)]]
        else:
            c += [box(x - 5, x + 5, 900, 1440, z - 16, z + 4, COAT, 2), *[xd(9, x - 12, x + 12, SILVER, y, z - 8, 6, 2) for y in range(940, 1430, 80)]]
    c += [rbox((X - 66, 1290, Z - 138.5), (-1, 0, 0), (0, 1, 0), 92, 60, [(0, 0), (1.6, 0)], 6, (0.80, 0.68, 0.20))]
    again("scr_8"); put("scr_8", *c)
    px, pz = 740, -640
    a = np.radians(np.arange(16) * 22.5)
    s = [spin([(48, 1470), (64, 1486), (66, 1500), (66, 2186), (62, 2200), (48, 2208)], COAT, (px, 0, pz), (0, 1, 0), 40)]
    for i, y in enumerate(range(1552, 2160, 52)):        # 덮개에 뚫린 긴 구멍: 볼록한 테와 어두운 속
        for q in a + (0.196 if i % 2 else 0):
            n_, u = np.array((math.cos(q), 0, math.sin(q))), np.array((-math.sin(q), 0, math.cos(q)))
            o = np.array((px, y, pz)) + n_ * 66.4
            s += [quad([o + u * b * 0.9 + (0, h_, 0) for b, h_ in ((-6, -13), (-3, -17), (3, -17), (6, -13), (6, 13), (3, 17), (-3, 17), (-6, 13))], MESH, n_)]
    s += [spin([(66, y - 8), (70, y - 6), (70, y + 6), (66, y + 8)], COAT, (px, 0, pz), (0, 1, 0), 40) for y in (1520, 1850, 2178)]
    s += [tube([(px, 2190, pz), (px, 2400, pz), (px, 2486, pz - 26), (px, 2560, pz - 120)], 50, COAT, 120, 24), sweep([(px, 2486 + 58, pz - 26 - 74), (px, 2560 + 3, pz - 124)], 52.5, COAT, 24, False)]
    s += [drum(47, 0, 1.5, MESH, (px, 2562, pz - 122), (0, 0.62, -0.785), 24), rbox((px + 82, 2010, pz + 30), (0, 0, 1), (0, 1, 0), 44, 60, [(-30, 0), (60, 0)], 8, COAT), bar((px + 120, 2010, pz + 30), (px + 250, 2010, pz + 30), 40, 10, COAT)]
    again("stack_7"); put("stack_7", *s)
    # 배기 처리 통 밑의 넓은 상자 (전지 · 공구 상자): 각진 플라스틱 뚜껑
    z = -760
    b = [vat(858, z, [(590, 452, 196), (602, 474, 218), (630, 482, 226), (806, 482, 226), (812, 470, 214), (822, 470, 214), (828, 486, 230), (884, 484, 228), (900, 470, 214), (908, 446, 190)], 34, PLAS)]
    b += [rbox((x, 716, z - 113), (-1, 0, 0), (0, 1, 0), 190, 120, [(-4, 0), (3, 0), (7, 5)], 18, PLAS) for x in (748, 968)] + [rbox((x, 840, z - 116), (-1, 0, 0), (0, 1, 0), 44, 74, [(-2, 0), (8, 0), (12, 4)], 8, COAT) for x in (700, 1016)]
    put("battery_211", *b)


def dress():
    for name in ("ffender_72", "rfender_242", "rfender_243", "cabdoor_306", "cabglass_307", "cabglass_308"):
        again(name)
    wheels(); ffender(); weight(); rfender(); doors(); windows(); roof(); smalls(); steps(); tanks(); exhaust()
