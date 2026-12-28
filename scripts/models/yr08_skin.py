"""신모델 이앙기(YR08 · YR06)의 겉모습. yr8d.py가 신모델을 그릴 때만 불러, 여기 있는 조각은 옛 모델의 모양 대신 이것으로 놓는다 (이름과 도면 번호는 그대로).

근거: YR08 제품 사진과 카탈로그의 옆 · 위 · 뒤 사진, 부품책 0CNP7-M04580. 앞바퀴 자리와 공개된 축거 · 윤거로 사진의 카메라를 되짚어, 사진에 보이는 선(본네트의 판 가름, 헤드램프, 발판, 예비묘대 …)을 이 좌표로 옮겨 적었다.
잰 값이 아니라 비율이므로 치수를 찾는 데 쓰면 안 된다. 상표와 글자는 그리지 않는다.
좌표는 yr8d.py와 같다: x 뒤, y 위, z 왼쪽, 원점은 앞바퀴 축 바로 아래 땅.
"""
import math

import cadquery as cq
import numpy as np

import shapes as S
from soup import *  # noqa: F403

WHITE, RED, WINE, DEEP = (0.90, 0.905, 0.90), (0.58, 0.028, 0.065), (0.42, 0.03, 0.075), (0.50, 0.03, 0.08)      # DEEP: 예비묘판 · 묘탑재대 · 매트의 짙은 빨강
NAVY, BLACK, COAT, FRAME = (0.175, 0.195, 0.225), (0.085, 0.09, 0.10), (0.13, 0.135, 0.15), (0.20, 0.21, 0.24)
CHROME, STEEL, GREY, ALU = (0.78, 0.785, 0.79), (0.68, 0.70, 0.73), (0.74, 0.76, 0.77), (0.80, 0.81, 0.79)
LED, SMOKE, ORANGE, GOLD = (0.95, 0.96, 0.97), (0.27, 0.30, 0.29), (0.93, 0.48, 0.10), (0.80, 0.70, 0.42)
IRON, YELLOW, TYRE = (0.30, 0.325, 0.36), (0.96, 0.76, 0.08), (0.12, 0.125, 0.13)
SIX = S.N == 6


def cad(w, color, tol=1.0, ang=0.5):
    return solid(w, color, tol, ang)


def rbox(x0, x1, y0, y1, z0, z1, r, color, sel=None, tol=0.8, ang=0.5):
    return cad(S.soft(S.box(x0, x1, y0, y1, z0, z1), sel, r), color, tol, ang)


def polyz(points, z0, z1, color, r=0):
    w = cq.Workplane("XY").polyline(points).close().extrude(z1 - z0).translate((0, 0, z0))
    return cad(S.soft(w, "|Z", r) if r else w, color)


def polyy(points, y0, y1, color, r=0, top=0):
    w = S.plate(points, y0, y1, r)
    return cad(S.soft(w, ">Y", top) if top else w, color)


def hexbolt(at, axis, r=9, h=9, color=GOLD):
    return drum(r, 0, h, color, at, axis, 6)


# ══ 매끈한 곡면 위에 판을 얹는 도구 ═════════════════════════════════
class Shell:
    """줄 × 칸의 점을 부드럽게 지나는 면. u · v는 매듭 값(대략 100mm가 1). fold에 적은 줄에서는 꺾인다."""

    def __init__(self, rows, us, vs, fold=(), even=True):
        self.q, self.us, self.vs, self.fold, self.even = np.asarray(rows, float), np.asarray(us, float), np.asarray(vs, float), set(fold), even

    @staticmethod
    def slope(p, k, cut=()):
        """매듭마다의 기울기. 앞뒤 칸의 기울기를 칸 길이로 나눠 섞는다. 꺾이는 매듭은 (왼쪽, 오른쪽)이 다르다."""
        d = np.diff(p, axis=0) / np.diff(k)[:, None]
        a, b = np.vstack([d[:1], d]), np.vstack([d, d[-1:]])
        h = np.diff(k); w = np.r_[1, h[1:] / (h[:-1] + h[1:]), 0][:, None]
        m = a * w + b * (1 - w); m[0], m[-1] = d[0], d[-1]
        lo, hi = m.copy(), m.copy()
        for i in cut:
            lo[i], hi[i] = d[i - 1], d[i]
        return lo, hi

    @staticmethod
    def along(p, k, t, lo, hi):
        i = np.clip(np.searchsorted(k, t, "right") - 1, 0, len(k) - 2)
        h = k[i + 1] - k[i]; s = (t - k[i]) / h
        return ((2 * s ** 3 - 3 * s ** 2 + 1)[:, None] * p[i] + (s ** 3 - 2 * s ** 2 + s)[:, None] * h[:, None] * hi[i] + (3 * s ** 2 - 2 * s ** 3)[:, None] * p[i + 1] + (s ** 3 - s ** 2)[:, None] * h[:, None] * lo[i + 1])

    def at(self, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        shape, side, u, v = u.shape, np.where(u.ravel() < 0, -1.0, 1.0), np.abs(u.ravel()) if self.even else u.ravel(), v.ravel()
        out = np.zeros((len(u), 3))
        rows = []
        for r in self.q:
            k = self.us
            if self.even:      # 가운데(z=0)에서 좌우가 이어지게
                r, k = np.vstack([r[1] * (1, 1, -1), r]), np.r_[-k[1], k]
            lo, hi = self.slope(r, k); rows.append(self.along(r, k, u, lo, hi))
        rows = np.array(rows)
        for j in range(len(u)):
            lo, hi = self.slope(rows[:, j], self.vs, self.fold); out[j] = self.along(rows[:, j], self.vs, v[j:j + 1], lo, hi)[0]
        if self.even:
            out[:, 2] *= side
        return out.reshape(*shape, 3)

    def normal(self, u, v, e=0.04):
        a = self.at(u + e, v) - self.at(np.asarray(u) - e, v)
        w = np.asarray(v, float)
        f = next(iter(self.fold), None)
        up, dn = np.minimum(w + e, self.vs[-1]), np.maximum(w - e, self.vs[0])
        if f is not None:      # 꺾이는 줄을 넘어가지 않게
            c = self.vs[f]; up = np.where(w < c, np.minimum(up, c), up); dn = np.where(w >= c, np.maximum(dn, c), dn)
        n = np.cross(a, self.at(u, up) - self.at(u, dn))
        return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)

    def put(self, u, v, up):
        return self.at(u, v) + self.normal(u, v) * np.asarray(up, float)[..., None]


def sample(q, s):
    """(u, v) 꺾은선을 길이로 고르게 나눠 s(0~1) 자리를 읽는다."""
    q = np.asarray(q, float); k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; k /= k[-1]
    return np.stack([np.interp(s, k, q[:, 0]), np.interp(s, k, q[:, 1])], -1)


def smooth(points, n=60):
    """(u, v) 점들을 부드럽게 지나는 선."""
    return curve([(*p, 0) for p in points], n)[:, :2]


ROLL = np.array([(0.0, -1.0), (0.010, -0.45), (0.022, -0.17), (0.04, -0.04), (0.065, 0.0)])      # 판의 가장자리: (안으로 들어온 거리, 겉에서 내려간 비율)


def pairs(a, b, s):
    """짝지은 두 선(점 수가 같다)을 s(0~1) 자리에서 읽는다."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    k = np.linalg.norm(np.diff(a, axis=0), axis=1) + np.linalg.norm(np.diff(b, axis=0), axis=1)
    k = np.r_[0, np.cumsum(k)] / k.sum()
    return [np.stack([np.interp(s, k, q[:, 0]), np.interp(s, k, q[:, 1])], -1) for q in (a, b)]


def sheet(shell, a, b, color, up=0.0, m=30, n=12, deep=9.0, gap=0.02, roll="abse", lift=None, across=None, mirror=True):
    """짝지은 두 선 a · b 사이를 덮는 판 하나. roll에 적은 가장자리(a, b, 시작 s, 끝 e)는 둥글게 말려 deep만큼 들어간다. lift(u, v)는 더 도드라지는 높이, across는 a에서 b로 가며 바뀌는 높이 [(0~1, 높이)]."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    la = (np.linalg.norm(np.diff(a, axis=0), axis=1).sum() + np.linalg.norm(np.diff(b, axis=0), axis=1).sum()) / 2
    lw = np.linalg.norm(a - b, axis=1).max()

    def rail(k, length, first, last):
        d = np.minimum((gap + ROLL[:, 0]) / length, np.linspace(0.02, 0.24, len(ROLL)))
        head, tail = (d, ROLL[:, 1]) if first else (np.zeros(1), np.zeros(1)), (1 - d[::-1], ROLL[::-1, 1]) if last else (np.ones(1), np.zeros(1))
        mid = np.linspace(head[0][-1], tail[0][0], k)[1:-1]
        return np.r_[head[0], mid, tail[0]], np.r_[head[1], np.zeros(len(mid)), tail[1]]
    s, hs = rail(m, la, "s" in roll, "e" in roll)
    t, ht = rail(n, lw, "a" in roll, "b" in roll)
    if across is not None:
        k = np.array(across, float); t = np.unique(np.r_[k[:, 0], np.linspace(k[0, 0], k[-1, 0], n)]); ht = np.interp(t, k[:, 0], k[:, 1]) / deep
    pa, pb = pairs(a, b, s)
    uv = pa[None] * (1 - t[:, None, None]) + pb[None] * t[:, None, None]
    h = up + (np.minimum(hs[None], ht[:, None]) if across is None else hs[None] + ht[:, None]) * deep
    if lift is not None:
        h = h + lift(uv[..., 0], uv[..., 1])
    g = shell.put(uv[..., 0], uv[..., 1], h)
    i, j = min(len(t) // 2, len(t) - 2), min(len(s) // 2, len(s) - 2)
    c = np.cross(g[i, j + 1] - g[i, j], g[i + 1, j] - g[i, j])
    r = surf(g if c @ shell.normal(*uv[i, j]) > 0 else g[::-1], lambda i, j: color)
    return both(r) if mirror else r


def inside(q, u, v):
    """(u, v)가 닫힌 선 q 안인가."""
    q = np.asarray(q, float); hit = np.zeros(np.shape(u), bool)
    for (x0, y0), (x1, y1) in zip(q, np.roll(q, -1, 0)):
        if y0 != y1:
            hit ^= ((y0 > v) != (y1 > v)) & (u < (x1 - x0) * (v - y0) / (y1 - y0) + x0)
    return hit


def lattice(shell, q, up, color, pitch=0.16, wide=0.022, tilt=0.6, thick=3.0):
    """닫힌 선 q 안을 채우는 마름모 그물 (바람구멍)."""
    q = np.asarray(q, float); lo, hi = q.min(0), q.max(0); out = []
    for s_ in (1, -1):
        for c in np.arange(lo[0] - (hi[1] - lo[1]) * tilt, hi[0] + (hi[1] - lo[1]) * tilt, pitch):
            v = np.linspace(lo[1], hi[1], 90); u = c + s_ * tilt * (v - (lo[1] if s_ > 0 else hi[1])) * 1.0
            ok = np.where(inside(q, u, v))[0]
            if len(ok) < 4:
                continue
            v = np.linspace(v[ok[0]], v[ok[-1]], max(3, int((v[ok[-1]] - v[ok[0]]) / 0.3) + 2)); u = np.interp(v, np.linspace(lo[1], hi[1], 90), c + s_ * tilt * (np.linspace(lo[1], hi[1], 90) - (lo[1] if s_ > 0 else hi[1])))
            row = lambda d, h: shell.put(u + d, v, np.full(len(u), h))
            g = np.array([row(-wide, up - thick), row(-wide, up), row(wide, up), row(wide, up - thick)])
            for k in range(3):
                e = g[k:k + 2]; f = np.cross(e[0, 1] - e[0, 0], e[1, 0] - e[0, 0]); want = shell.normal(u[0], v[0]) if k == 1 else (e[0, 0] - g[3 - k if k else 3, 0])
                out.append(surf(e if f @ want > 0 else e[::-1], lambda i, j: color))
    return both(join(*out))


# ══ 본네트 (Fig.70 자리): 빨간 코, 짙은 뺨, 헤드램프, 옆을 감싸는 흰 테와 바람구멍 ═══
U = [0, 1.1, 2.4, 3.2, 3.6, 6.6, 9.4, 10.7]
V = [0, 1, 2.1, 3.2, 4.4, 6.4, 7.6]
HOOD = Shell([
    [(-738, 812, 0), (-734, 812, 110), (-706, 812, 230), (-672, 808, 300), (-636, 806, 322), (-400, 806, 322), (-120, 806, 310), (0, 806, 300)],
    [(-842, 891, 0), (-826, 900, 110), (-788, 922, 246), (-762, 933, 318), (-728, 940, 344), (-420, 948, 345), (-120, 948, 322), (10, 948, 305)],
    [(-812, 1000, 0), (-797, 1003, 110), (-756, 1020, 235), (-716, 1030, 308), (-678, 1034, 334), (-400, 1036, 340), (-110, 1036, 320), (25, 1036, 304)],
    [(-757, 1101, 0), (-740, 1102, 112), (-690, 1104, 235), (-624, 1108, 300), (-568, 1110, 325), (-360, 1112, 335), (-100, 1112, 318), (35, 1112, 302)],
    [(-655, 1165, 0), (-642, 1168, 112), (-562, 1176, 225), (-460, 1180, 292), (-392, 1181, 314), (-250, 1181, 322), (-80, 1181, 314), (42, 1181, 298)],
    [(-411, 1293, 0), (-406, 1290, 115), (-350, 1280, 212), (-272, 1270, 260), (-222, 1264, 274), (-120, 1260, 285), (-20, 1258, 286), (46, 1258, 276)],
    [(-296, 1374, 0), (-298, 1370, 118), (-292, 1356, 204), (-262, 1342, 238), (-224, 1336, 248), (-130, 1331, 252), (-30, 1328, 250), (44, 1326, 240)]], U, V, fold=(1,))

EDGE = [(0.87, 1.05), (0.94, 1.49), (1.05, 1.88), (1.42, 2.65), (1.76, 3.5), (2.1, 4.3), (2.87, 5.01), (4.6, 4.97), (7.0, 4.76), (10.66, 4.72), (10.66, 6.2), (10.66, 7.57)]      # 빨간 판의 바깥 선
RIDGE = [(0.70, 1.05), (0.70, 1.5), (0.71, 1.95), (0.74, 2.84), (0.77, 3.6), (0.74, 4.4), (0.76, 4.9), (0.79, 5.4), (0.85, 5.9), (0.95, 6.5), (1.1, 7.0), (1.25, 7.57)]          # 가운데 도드라진 곳의 능선
mid_ = HOOD.at(np.full(len(V), 4.6), np.array(V, float))      # 매듭 사이가 넓은 곳에서 옆으로 부풀지 않게 한 칸을 더 넣는다
chord = HOOD.q[:, 4, 2] + (HOOD.q[:, 5, 2] - HOOD.q[:, 4, 2]) / 3
mid_[:, 2] = chord + (mid_[:, 2] - chord) * np.array([0.8, 0.75, 0.62, 0.45, 0.35, 0.35, 0.35])
mid_[:, 0] = HOOD.q[:, 4, 0] + (HOOD.q[:, 5, 0] - HOOD.q[:, 4, 0]) * 0.42
U = U[:5] + [4.6] + U[5:]
HOOD = Shell(np.insert(HOOD.q, 5, mid_, axis=1), U, V, HOOD.fold, HOOD.even)
TURN = np.radians(np.arange(0, 91, 15))              # 뒤 위 모서리를 둥글게 돈다
FRONT = [(2.46, 1.03), (2.59, 1.6), (2.77, 2.18), (2.93, 2.73), (3.04, 3.27), (3.17, 3.81), (3.35, 4.12), (3.62, 4.27), (3.92, 4.20), (4.35, 4.15), (5.0, 4.11), (6.2, 4.07), *[(7.5 + 0.76 * math.sin(t), 3.24 + 0.79 * math.cos(t)) for t in TURN], (8.12, 2.14), (7.62, 0.95), (7.2, 0.36), (6.6, 0.03), (5.6, 0.03), (4.6, 0.03), (3.3, 0.05), (2.88, 0.5), (2.46, 1.03)]      # 흰 테의 바깥
MOUTH = [(3.46, 1.01), (3.55, 1.47), (3.68, 2.0), (3.79, 2.55), (3.93, 2.98), (4.01, 3.07), (4.14, 3.14), (4.35, 3.19), (4.7, 3.22), (5.15, 3.23), (5.75, 3.24), (6.4, 3.23), *[(7.04 + 0.52 * math.sin(t), 2.70 + 0.51 * math.cos(t)) for t in TURN], (7.3, 1.95), (6.85, 0.92), (6.6, 0.55), (6.2, 0.33), (5.4, 0.29), (4.7, 0.28), (3.86, 0.30), (3.62, 0.66), (3.46, 1.01)]     # 바람구멍


def lamp():
    """헤드램프: 검은 통 속에 계단진 반사판과 LED 셋, 아래쪽을 따라가는 주간등."""
    hi = [(1.35, 2.46), (1.48, 2.72), (1.72, 3.27), (1.94, 3.8), (2.13, 4.2), (2.40, 4.46), (2.72, 4.52)]
    lo = [(1.38, 2.43), (1.75, 2.50), (2.39, 2.77), (2.62, 3.28), (2.72, 3.89), (2.76, 4.2), (2.78, 4.36)]
    mix = lambda k: [tuple(np.array(a) * (1 - k) + np.array(b) * k) for a, b in zip(hi, lo)]
    out = [sheet(HOOD, hi, lo, BLACK, 0.0, 26, 8, across=[(0, 2), (0.06, 1), (0.1, -20), (0.5, -26), (0.9, -20), (0.94, 1), (1, 2)], roll="")]
    # 보석처럼 깎인 반사판: 칸마다 가운데가 솟거나 꺼진 네모뿔
    rnd, p, n, c, t = np.random.default_rng(8), [], [], [], []
    (a1, b1), cols, rows = pairs(mix(0.05), mix(0.87), np.linspace(0.01, 0.985, 15)), 14, 5
    k = np.linspace(0, 1, rows + 1)[:, None, None]; uv = a1 * (1 - k) + b1 * k
    deep = -9.0 - 9.0 * np.sin(np.linspace(0.12, 0.96, rows + 1) * math.pi); q = np.stack([HOOD.put(r[:, 0], r[:, 1], d) for r, d in zip(uv, deep)])
    for i in range(rows):
        for j in range(cols):
            ring_ = [q[i, j], q[i, j + 1], q[i + 1, j + 1], q[i + 1, j]]; m = uv[i:i + 2, j:j + 2].reshape(-1, 2).mean(0); up = HOOD.normal(*m)
            top = np.mean(ring_, axis=0) + up * rnd.uniform(3, 8) * rnd.choice((1, 1, -1)); shade = rnd.choice((0.90, 0.80, 0.78, 0.60))
            for e in range(4):
                x, y = ring_[e], ring_[(e + 1) % 4]; w = np.cross(y - x, top - x); x, y, w = (x, y, w) if w @ up > 0 else (y, x, -w)
                t.append((len(p), len(p) + 1, len(p) + 2)); p += [x, y, top]; n += [w / np.linalg.norm(w)] * 3; c += [(shade, shade, shade + 0.01)] * 3
    out.append(both(Raw(p, n, c, t)))
    out.append(sheet(HOOD, mix(0.86), mix(0.945), LED, -3, 24, 3, deep=5, gap=0.004))
    for (u, v), r in (((1.93, 2.86), 14), ((2.17, 3.30), 16), ((2.40, 3.80), 15)):
        c, n = HOOD.at(u, v), HOOD.normal(u, v)
        n = n * 0.55 + np.array([-0.45, -0.05, 0.05])      # 등은 앞을 본다
        out.append(both(spin([(r + 4, -22), (r + 4, 2), (r, 3), (r - 3, -4), (r - 7, -10), (0, -12)], CHROME, c - n * 8, n, 22), spin([(0, 0), (r * 0.5, -1), (r * 0.42, 3), (0, 5)][::-1], LED, c - n * 17, n, 16, True)))
    return out


def bonnet():
    keep = lambda q, k0, k1: q[k0:k1]
    out = [surf(HOOD.put(*np.meshgrid(np.linspace(-8.4, 8.4, 50), np.linspace(0, 5.6, 16)), -30.0), lambda i, j: BLACK)]
    rise = lambda u, v: 4.5 * np.clip((v - 2.7) / 0.9, 0, 1) ** 2 * (3 - 2 * np.clip((v - 2.7) / 0.9, 0, 1)) + 3.0 * np.clip((v - 6.30) / 0.16, 0, 1)
    spine = [(0, v) for _, v in RIDGE]
    out += [sheet(HOOD, spine, [(u - 0.05, v) for u, v in RIDGE], RED, 1.5, 54, 8, roll="se", gap=0.0, lift=rise), sheet(HOOD, [(u - 0.05, v) for u, v in RIDGE], RIDGE, RED, 1.5, 54, 2, roll="se", gap=0.0, across=[(0, 0), (1, 0)], lift=lambda u, v: 0 * u + rise(u, v) * np.linspace(1, 0, len(u))[:, None] + (3.0 * np.clip((v - 6.30) / 0.16, 0, 1)) * np.linspace(0, 1, len(u))[:, None]),
            sheet(HOOD, RIDGE, EDGE, RED, 1.5, 70, 24, roll="bse", gap=0.0, lift=lambda u, v: 3.0 * np.clip((v - 6.30) / 0.16, 0, 1) * np.clip((3.2 - u) / 0.5, 0, 1))]
    out.append(sheet(HOOD, [(0, 0.02), (1.96, 0.02)], [(0, 1.0), (0.87, 1.0)], RED, 1.5, 24, 10, roll="be", gap=0.0))
    out.append(sheet(HOOD, [(0.93, 1.05), (1.0, 1.5), (1.12, 1.92), (1.32, 2.36), (1.80, 2.43), (2.45, 2.69), (2.70, 3.25), (2.80, 3.85), (2.86, 4.35), (3.0, 4.93), (4.4, 4.90), (8.42, 4.64)],
                     [(2.40, 1.05), (2.52, 1.55), (2.65, 2.0), (2.75, 2.35), (2.82, 2.6), (2.90, 2.9), (2.98, 3.3), (3.11, 3.8), (3.28, 4.16), (3.56, 4.35), (4.4, 4.21), (8.42, 4.05)], NAVY, 0, 60, 12, gap=0.0))
    out.append(sheet(HOOD, [(2.03, 0.02), (3.2, 0.02)], [(0.94, 0.985), (2.4, 0.985)], BLACK, 0, 16, 10, gap=0.0))
    out.append(sheet(HOOD, [(6.75, 0.03), (7.3, 0.36), (7.72, 0.95), (8.22, 2.15), (8.47, 3.75), (8.5, 4.64)], [(10.6, 0.03), (10.6, 0.36), (10.6, 0.95), (10.6, 2.15), (10.6, 3.75), (10.6, 4.64)], NAVY, 0, 26, 10, lift=lambda u, v: -46.0 * np.clip((u - 8.55) / 0.5, 0, 1)))
    out.append(sheet(HOOD, FRONT, MOUTH, WHITE, 0, 110, 9, roll="", across=[(0, -8), (0.02, 2), (0.06, 6.5), (0.13, 9), (0.45, 11), (0.72, 10), (0.80, 6), (1, -15)]))
    q = [(3.72, 0.22), (3.50, 0.62), (3.36, 1.0), (3.45, 1.47), (3.58, 2.0), (3.69, 2.55), (3.82, 3.04), (4.30, 3.33)], [(6.40, 0.22), (6.78, 0.62), (7.05, 1.0), (7.25, 1.47), (7.48, 2.0), (7.70, 2.55), (7.86, 3.0), (7.88, 3.28)]
    out.append(sheet(HOOD, *q, (0.115, 0.13, 0.127), -24, 16, 8, roll=""))
    out.append(lattice(HOOD, q[0] + q[1][::-1], -20, (0.135, 0.15, 0.147), 0.105, 0.016))
    return out + lamp()


# ══ 매끈한 판금 도구 ══════════════════════════════════════════════
def toward(g, color, out):
    """점 격자를 곡면으로. out(가운데에서 바깥을 가리키는 방향)을 보게 뒤집는다."""
    g = np.asarray(g, float); i, j = min(g.shape[0] // 2, g.shape[0] - 2), min(g.shape[1] // 2, g.shape[1] - 2)
    c = np.cross(g[i, j + 1] - g[i, j], g[i + 1, j] - g[i, j])
    return surf(g if c @ np.asarray(out, float) > 0 else g[::-1], lambda i, j: color)


def fold(line, section, color, side=1):
    """위에서 본 선(x, z)을 따라 도는 접힌 판. section은 [(바깥으로, 높이)] 또는 선의 자리 s(0~1)를 받아 그것을 주는 함수. 법선 방향이 반대면 side=-1."""
    q = np.asarray(line, float); d = np.gradient(q, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
    n = np.c_[-d[:, 1], d[:, 0]] * side
    k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; k /= k[-1]
    sec = np.array([section(s) if callable(section) else section for s in k], float)      # 자리 × 점 × 2
    g = np.stack([q[:, None, 0] + n[:, None, 0] * sec[..., 0], sec[..., 1], q[:, None, 1] + n[:, None, 1] * sec[..., 0]], -1).transpose(1, 0, 2)
    m, j = g.shape[0] // 2, len(q) // 2
    return toward(g, color, (n[j, 0], 0.35, n[j, 1]))


def flat(points, y, color):
    """위를 보는 얇은 판 (볼록한 윤곽)."""
    q = np.array([(x, y, z) for x, z in points], float); c = q.mean(0)
    p = np.vstack([c, q]); n = len(q); t = [(0, i + 1, (i + 1) % n + 1) for i in range(n)]
    if np.cross(p[t[0][1]] - c, p[t[0][2]] - c)[1] < 0:
        t = [(a, b2, b1) for a, b1, b2 in t]
    return Raw(p, np.tile((0, 1.0, 0), (len(p), 1)), color, t)


def pad(x0, x1, y0, y1, z0, z1, color, r=16, tol=1.2):
    """모서리를 둥글린 폭신한 덩어리."""
    return rbox(x0, x1, y0, y1, z0, z1, r, color, None, tol, 0.6)


def ribbon(points, w, h, color, up=(0, 1, 0)):
    """길을 따라 굽는 납작한 띠 (w 너비, h 두께)."""
    q = np.asarray(points, float); d = np.gradient(q, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
    s = np.cross(d, up); s /= np.linalg.norm(s, axis=1, keepdims=True); v = np.cross(s, d); out = []
    c = [q - s * w / 2 - v * h / 2, q + s * w / 2 - v * h / 2, q + s * w / 2 + v * h / 2, q - s * w / 2 + v * h / 2]
    for k in range(4):
        a, b = c[k], c[(k + 1) % 4]; m = (a + b) / 2 - q; out.append(toward(np.array([a, b]), color, m[len(q) // 2]))
    for e, sgn in ((0, -1), (-1, 1)):
        f = np.array([[c[0][e], c[1][e]], [c[3][e], c[2][e]]]); out.append(toward(f, color, d[e] * sgn))
    return join(*out)


# ══ 조작패널 · 핸들 · 레버 ═════════════════════════════════════════
HUB, TILT = np.array([-20.0, 1485.0, 0.0]), math.radians(20.6)
AX = np.array([math.sin(TILT), math.cos(TILT), 0.0])


def dash():
    """본네트 위 끝에서 이어지는 빨간 테, 그 안에 내려앉은 검은 판, 앞쪽 뚜껑, 스위치 무리, 컵 자리."""
    u = np.linspace(0, 10.7, 26); top = HOOD.at(u, np.full(len(u), 7.6))
    side = np.vstack([top[:, [0, 2]], curve([(44, 240, 0), (74, 206, 0), (92, 140, 0), (98, 60, 0), (99, 0, 0)], 22)[1:, :2]])
    lift = lambda x: 1374.0 - 0.141 * (x + 296.0)
    def ring(points, c, close=False):      # (안으로, 위로)
        q = side; d = np.gradient(q, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); n = np.c_[d[:, 1], -d[:, 0]]
        if ((q - q.mean(0) * (1, 0.5)) * n).sum(1).mean() > 0:
            n = -n
        n[0] = (1, 0); n[-1] = (-1, 0)
        g = np.array([np.c_[q[:, 0] + n[:, 0] * a, lift(q[:, 0]) + h, q[:, 1] + n[:, 1] * a] for a, h in points])
        j = 8; c0 = np.cross(g[1, j + 1] - g[1, j], g[2 if len(points) > 2 else 1, j] - g[1 if len(points) > 2 else 0, j])
        return both(surf(g if c0[1] > 0 or (abs(c0[1]) < 1 and c0 @ (-n[j, 0], 0, -n[j, 1]) > 0) else g[::-1], lambda i, j: c))
    out = [ring([(0, -34), (0.6, -2), (4, 4), (9, 6), (26, 3), (31, -1), (34, -8), (35, -30)], RED)]
    d = np.gradient(side, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); q = side + np.c_[-d[:, 1], d[:, 0]] * (1 if side[8, 1] > 0 and d[8, 0] < 0 else -1) * 24      # 테 안의 검은 바닥
    q = np.vstack([q[q[:, 1] > 0], [(q[-1, 0], 0), (q[0, 0], 0)]]); p = np.vstack([[(-110, 0)], q]); p = np.c_[p[:, 0], lift(p[:, 0]) - 25, p[:, 1]]; n = len(q)
    t = [(0, i + 1, (i + 1) % n + 1) for i in range(n)]; up = np.cross(p[1] - p[0], p[2] - p[0])[1] > 0
    out.append(both(Raw(p, np.tile((0.14, 0.99, 0), (n + 1, 1)), COAT, t if up else [(i, k, j) for i, j, k in t])))
    rear = side[len(top) - 3:]      # 뒤를 감싸 내려가는 면
    k = np.array([(0, 0), (3, -8), (0, -40), (-2, -44), (-10, -52), (-34, -120), (-64, -210)], float)
    d = np.gradient(rear, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); n = np.c_[-d[:, 1], d[:, 0]]; n = n if n[-1, 0] > 0 else -n
    g = np.array([np.c_[rear[:, 0] + n[:, 0] * a, lift(rear[:, 0]) + h, rear[:, 1] + n[:, 1] * a] for a, h in k])
    out += [both(toward(g[:4], RED, (1, 0.2, 0.3))), both(toward(g[3:], COAT, (1, -0.2, 0.3)))]
    on = lambda r: join(r).turn((0, 0, 1), -8.0, (-296, 0, 0)).move(0, 1374 - 24, 0)      # 높이 0 = 검은 판
    lid = [pad(-262, -118, 2, 24, -118, 118, COAT, 9), *[block(-246, -132, 22, 31, z - 5, z + 5, COAT, 3) for z in (-58, 0, 58)]]
    cup = [spin([(46, 0), (46, 10), (40, 13), (35, 10), (34, -26), (0, -26)][::-1][::-1], COAT, (-196, 0, 176), (0, 1, 0), 26, True)]
    GRN, LCD = (0.10, 0.36, 0.24), (0.30, 0.36, 0.38)
    meter = [pad(-96, 52, 0, 16, -132, 128, COAT, 7), block(-72, -20, 15, 18, -96, 40, LCD), block(4, 38, 15, 18, -112, 108, GRN), block(-76, -18, 15, 18, 60, 116, GRN), *[drum(11, 17, 27, COAT, (21, 0, z), (0, 1, 0), 14, 2) for z in (-88, -46, -4)], drum(16, 17, 32, ORANGE, (21, 0, 42), (0, 1, 0), 18, 3), drum(16, 17, 30, COAT, (-46, 0, 88), (0, 1, 0), 18, 3), drum(13, 17, 28, RED, (21, 0, 84), (0, 1, 0), 16, 3)]
    pods = [both(pad(-88, 30, 0, 12, 142, 204, COAT, 6)), block(-74, 14, 11, 14, 152, 194, GRN), block(-74, 14, 11, 14, -194, -152, GRN), *[drum(10, 12, 22, COAT, (x, 0, z), (0, 1, 0), 14, 2) for x in (-54, -8) for z in (-172, 172)]]
    knob = [drum(8, 8, 58, STEEL, (12, 0, -196), (0, 1, 0), 10), spin([(0, 52), (13, 54), (18, 66), (15, 80), (0, 86)], GOLD, (12, 0, -196), (0, 1, 0), 16, True)]
    return out + [on([*lid, *cup, *meter, *pods, *knob])]


def handle():
    """핸들: 손잡이 테, 가운데 넓은 뚜껑, 좌우의 납작한 살 둘과 아래 살."""
    e = np.cross(AX, (0, 0, 1)); e = e if e[0] > 0 else -e      # 운전석 쪽
    out = [ringed(188, 15, COAT, HUB, AX, 56, 12)]
    for a, b, w in ((np.array([0, 0, 1.0]), 0.18, 40), (np.array([0, 0, -1.0]), 0.18, 40), (e, 0, 52)):
        d = a + e * b; d /= np.linalg.norm(d); t = np.linspace(0, 1, 9)
        q = np.array([HUB + d * (34 + 148 * k) - AX * (30 * math.cos(k * math.pi / 2) ** 1.4 + 2) for k in t]); s = np.cross(d, AX)
        for up in (1, -1):
            r = [q + s * (w / 2 * (1 - 0.28 * math.sin(k_ * math.pi)) if False else w / 2) * j + AX * up * h for j, h in ((-1, 0), (-0.8, 6), (0, 8), (0.8, 6), (1, 0))]; out.append(toward(np.array(r), COAT, AX * up))
    cap = lambda k, h: [(k * 62 * math.copysign(abs(math.cos(a)) ** 0.8, math.cos(a)), h, k * 86 * math.copysign(abs(math.sin(a)) ** 0.8, math.sin(a))) for a in np.linspace(0, 2 * math.pi, 29)]
    m = np.stack([e, AX, np.cross(e, AX)], 0); g = np.array([cap(k, h) for k, h in ((0.86, -52), (1.0, -40), (1.0, -26), (0.93, -14), (0.7, -8), (0.35, -5), (0.02, -4))]) @ m + HUB
    c = np.cross(g[2, 8] - g[2, 7], g[3, 7] - g[2, 7]); out.append(surf(g if c @ (g[2, 7] - HUB) > 0 else g[::-1], lambda i, j: COAT))
    out.append(spin([(0, 0), (22, 0), (25, -1), (27, -4)][::-1], RED, HUB - AX * 3.5, AX, 24, True))
    return out


def shaft():
    base = HUB - AX * 175
    return [tube([HUB - AX * 330, HUB - AX * 46], 12, STEEL, 0, 14), spin([(54, 0), (50, 14), (34, 40), (29, 64), (24, 88), (0, 90)], COAT, base - AX * 6, AX, 22, True), *[drum(6, -26, 26, GOLD, HUB - AX * k, (0, 0, 1), 10) for k in (318, 296)]]


def column():
    foot, head = np.array([-126.0, 716, 0]), HUB - AX * 330
    return [tube([foot, (-122, 960, 0), head], 30, FRAME, 200, 16), rbox(-190, -60, 706, 726, -62, 62, 8, FRAME, "|Y"), drum(48, 590, 706, (0.62, 0.65, 0.67), (-126, 0, 0), (0, 1, 0), c=5), block(-150, -118, 780, 940, -95, 95, FRAME, 4),
            *[bar((-134, 730, s * 50), (-104, 1180, s * 78), 8, 34, FRAME, (0, 0, 1)) for s in (1, -1)], block(-150, -70, 1168, 1180, -90, 90, FRAME, 3), *[hexbolt((x, 726, z), (0, 1, 0), 9, 8) for x in (-172, -78) for z in (-44, 44)]]


def shiftlever():
    """핸들 왼쪽의 주변속레버: 홈이 난 판에서 나와 앞으로 눕는 주황 손잡이."""
    grip = curve([(-104, 1386, 176), (-108, 1398, 206), (-112, 1404, 240), (-112, 1405, 272), (-110, 1400, 292)], 16)
    return [sweep(grip, np.interp(np.linspace(0, 1, len(grip)), [0, 0.12, 0.6, 0.92, 1], [9, 13, 15, 14, 8]), ORANGE, 14), rbox(-140, -70, 1356, 1378, 196, 300, 9, COAT), tube([(-70, 900, 214), (-66, 1240, 214), (-100, 1360, 210)], 8, STEEL, 60, 10), rbox(-150, 20, 1318, 1330, 196, 236, 5, COAT, "|Y"), block(-140, 10, 1329, 1333, 210, 222, BLACK),
            block(-100, -40, 860, 912, 184, 220, FRAME, 4), drum(12, 178, 234, STEEL, (-70, 886, 0), n=14), tube([(-70, 870, 210), (-80, 620, 204), (120, 600, 164)], 6, STEEL, 30, 8), *[drum(10, 196, 218, STEEL, c, n=10) for c in ((-70, 870, 0), (-80, 622, 0))]]


def handlever():
    return [tube([(-40, 1110, -216), (-20, 1300, -226), (6, 1392, -238)], 6, STEEL, 60, 10), spin([(0, 0), (12, 2), (17, 16), (14, 34), (0, 40)], ORANGE, (6, 1386, -238), (0.15, 1, -0.1), 16, True), polyz([(-60, 1090), (-60, 1132), (-24, 1140), (-20, 1090)], -224, -216, STEEL, 5),
            tube([(-44, 1100, -212), (-120, 1040, -190), (-240, 960, -120), (-300, 900, -60)], 4, BLACK, 60, 6)]


# ══ 발판 ═══════════════════════════════════════════════════════════
FLOOR, STAGE = 821.0, 1046.0                         # 앞 발판과 의자 뒤 높은 판의 높이
NOSE = curve([(-880, 0, 0), (-878, 130, 0), (-868, 245, 0), (-827, 375, 0), (-764, 492, 0), (-694, 584, 0), (-640, 624, 0), (-560, 636, 0), (-430, 637, 0), (-300, 636, 0)], 54)[:, :2]
WALL = curve([(352, 0, 0), (352, 160, 0), (354, 300, 0), (374, 374, 0), (430, 448, 0), (520, 546, 0), (606, 640, 0), (664, 684, 0), (740, 694, 0), (905, 694, 0)], 60)[:, :2]
LIP = [(-70, -8), (-34, -2), (-14, 0), (-5, -4), (0, -13), (3, -42), (5, -82), (4, -122), (0, -138), (-6, -143), (-15, -141), (-17, -118)]


def apron():
    """앞을 감싸는 흰 치마: 위 모서리가 둥글게 접히고 아래가 안으로 말린다."""
    out = [fold(NOSE, [(a, FLOOR + h) for a, h in LIP], WHITE)]
    side = [(-290, 636), (-100, 636), (200, 636), (352, 636)]
    low = [(-70, -8), (-34, -2), (-14, 0), (-5, -4), (0, -13), (1, -34), (0, -58), (-4, -68), (-12, -70), (-14, -58)]
    out.append(fold(np.array(side, float), [(a, FLOOR + h) for a, h in low], WHITE))
    out += [polyz([(-304, FLOOR - 140), (-304, FLOOR - 4), (-298, FLOOR - 4), (-298, FLOOR - 140)], 560, 634, WHITE), polyz([(-290, FLOOR - 68), (-290, FLOOR - 4), (-284, FLOOR - 4), (-284, FLOOR - 68)], 560, 634, WHITE)]
    return out


def grid_floor():
    """바닥: 흰 판, 옆 앞의 살창, 발 놓는 자리의 빨간 매트."""
    out = [polyy([(-812, 0), (-808, 180), (-772, 330), (-690, 490), (-600, 572), (-300, 574), (354, 574), (354, 96), (60, 96), (56, 262), (-300, 296), (-560, 282), (-690, 214), (-752, 110), (-764, 0)], FLOOR - 16, FLOOR - 5, WHITE)]
    out.append(fold(curve([(-752, 0, 0), (-740, 110, 0), (-682, 206, 0), (-556, 272, 0), (-300, 286, 0), (40, 258, 0)], 40)[:, :2], [(12, FLOOR - 6), (6, FLOOR + 2), (0, FLOOR + 8), (-6, FLOOR + 6), (-8, FLOOR - 14)], WHITE))
    out += [drum(r, FLOOR - 5.2, FLOOR - 4, FRAME, (x, 0, z), (0, 1, 0), 14) for x, z, r in ((-640, 392, 13), (-600, 432, 8), (-560, 392, 8), (-480, 420, 13), (-440, 470, 8), (-520, 520, 8), (-600, 520, 13), (-420, 540, 8), (-700, 420, 8), (-380, 400, 8))]
    # 살창: 흰 틀 안에 앞뒤로 가는 살과 비스듬한 살
    hole = [(-268, 424), (-268, 566), (326, 566), (326, 366), (-60, 366)]
    inner = lambda x: float(np.interp(x, [-268, -60, 326], [424, 366, 366]))
    out += [polyy(hole, FLOOR - 5, FLOOR - 3.6, BLACK)]
    rim = [(*hole[i], *hole[(i + 1) % 5]) for i in range(5)]
    out += [bar((a, FLOOR - 1, b), (c, FLOOR - 1, d), 12, 8, WHITE) for a, b, c, d in rim]
    for z in (416, 466, 516):
        x0 = -268 if z > 424 else float(np.interp(z, [366, 424], [-60, -268])); out.append(bar((x0, FLOOR - 1.4, z), (326, FLOOR - 1.4, z), 10, 7, WHITE))
    for x in np.arange(-232, 300, 62):
        a, b = float(x), float(min(x + 44, 326)); out.append(bar((a, FLOOR - 1.9, inner(a)), (b, FLOOR - 1.9, inner(a) + (566 - inner(a)) * (b - a) / 44), 9, 6, WHITE))
    # 매트
    mat = [(-96, 330), (-150, 296), (-150, 262), (-60, 258), (24, 206), (60, 96), (340, 96), (340, 346), (-30, 346)]
    m = S.plate([(x, z) for x, z in mat], FLOOR - 6, FLOOR + 6, 14)
    out.append(cad(S.soft(m, ">Y", 4), DEEP, 1.2, 0.6))
    out += [ribbon([(x, FLOOR + 6.5, 106 if x > 60 else 214), (x + 26, FLOOR + 6.5, 226 if x > 60 else 276), (x, FLOOR + 6.5, 334)], 7, 5, WINE) for x in np.arange(-48, 300, 38)]
    out += [ribbon([(x, FLOOR + 6.5, 232), (min(x + 330, 322), FLOOR + 6.5, 232)], 6, 5, WINE) for x in (0,)]
    return out


def pedestal():
    """의자 밑의 흰 상자: 앞은 곧게 서고 옆은 비스듬히 벌어져 뒷바퀴 위로 넘어간다. 옆면에 빨간 무늬."""
    sec = [(12, FLOOR - 6), (5, FLOOR - 1), (0, FLOOR + 10), (0, 900), (0, 960), (-1, 1004), (-5, 1024), (-13, 1038), (-26, STAGE - 1), (-60, STAGE)]
    out = [fold(WALL, sec, WHITE)]
    out += [polyy([(400, 0), (402, 250), (430, 372), (560, 520), (660, 632), (740, 650), (905, 650), (905, 0)], STAGE - 10, STAGE - 0.6, WHITE), block(899, 905, STAGE - 60, STAGE - 4, 0, 690, WHITE)]
    out += [polyz([(740, 960), (740, STAGE - 6), (905, STAGE - 6), (905, 986)], 688, 693, WHITE)]
    top, low = [(0.429, 940), (0.434, 948), (0.445, 952), (0.519, 965), (0.629, 982), (0.734, 994)], [(0.429, 836), (0.47, 836), (0.554, 838), (0.566, 888), (0.60, 924), (0.734, 990)]
    k = np.linspace(0, 1, 22); a, b = pairs(top, low, k); t = np.linspace(0, 1, 6)[:, None, None]; uv = a * (1 - t) + b * t
    out.append(toward(wall(uv[..., 0], uv[..., 1], 2.2), RED, (-0.7, 0, 0.7)))
    # 환기구 두 줄, 가운데 뚜껑
    out += [block(664 + 26 * k, 680 + 26 * k, STAGE - 1.2, STAGE + 0.6, z, z + 84, BLACK) for k in range(6) for z in (268, 366)]
    out += [drum(8, STAGE - 1.2, STAGE + 1.5, FRAME, (x, 0, z), (0, 1, 0), 12) for x, z in ((590, 470), (850, 300), (850, 560), (700, 560))]
    return out


def wall(s, y, up=0.0):
    """의자 밑 상자 옆면의 점: s는 앞에서부터의 길이(0~1)."""
    k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(WALL, axis=0), axis=1))]; k /= k[-1]
    x, z = np.interp(s, k, WALL[:, 0]), np.interp(s, k, WALL[:, 1]); e = 0.01
    d = np.stack([np.interp(np.asarray(s) + e, k, WALL[:, 0]) - np.interp(np.asarray(s) - e, k, WALL[:, 0]), np.interp(np.asarray(s) + e, k, WALL[:, 1]) - np.interp(np.asarray(s) - e, k, WALL[:, 1])], -1); d /= np.linalg.norm(d, axis=-1, keepdims=True)
    return np.stack([x - d[..., 1] * up, np.asarray(y, float) * np.ones_like(x), z + d[..., 0] * up], -1)


def hooks():
    """치마 앞의 검은 걸이 셋."""
    out = []
    for z, up in ((-298, 0), (0, 26), (298, 0)):
        x = float(np.interp(abs(z), NOSE[:30, 1], NOSE[:30, 0]))
        out += [rbox(x - 15, x + 4, FLOOR - 150, FLOOR - 40 + up, z - 17, z + 17, 6, BLACK, "|X"), rbox(x - 24, x - 8, FLOOR - 146, FLOOR - 112, z - 21, z + 21, 5, BLACK), drum(7, -24, 24, STEEL, (x - 16, FLOOR - 128, z), (0, 0, 1), 10)]
    return out


def bumper():
    """코 밑의 검은 뼈대: 양옆에서 내려와 가로지르는 굵은 관, 가운데의 가는 관, 작업등, 주름 호스, 밑판."""
    out = [tube([(-560, 690, s * 652), (-800, 690, s * 652), (-812, 560, s * 640), (-812, 556, s * 250)], 14, BLACK, 74, 14) for s in (1, -1)]
    out += [tube([(-690, 560, -196), (-846, 648, -196), (-846, 650, 60), (-836, 560, 318), (-700, 548, 330)], 11, BLACK, 60, 12)]
    out += [block(-822, -806, 548, 668, z - 26, z + 26, FRAME, 3) for z in (-238, 306)] + [block(-816, -800, 640, 668, -260, 330, FRAME, 3), block(-816, -796, 548, 566, -264, 332, FRAME, 3)]
    out += [polyz([(-800, 548), (-744, 486), (-500, 470), (-300, 480), (-300, 492), (-500, 484), (-740, 500), (-794, 556)], -150, 210, COAT), drum(13, 0, 10, CHROME, (-822, 612, 262), (-1, 0, 0), 18, 2), drum(6, 9, 13, BLACK, (-822, 612, 262), (-1, 0, 0), 12)]
    out += [rbox(-852, -770, 604, 670, -470, -384, 8, COAT), rbox(-857, -851, 612, 662, -460, -394, 4, CHROME, "|X"), *[block(-859, -857, 616 + 11 * k, 619 + 11 * k, -458, -396, SMOKE) for k in range(4)], rbox(-836, -740, 616, 664, -380, -262, 6, BLACK)]
    out.append(hose([(-700, 640, 344), (-770, 636, 372), (-790, 622, 440), (-760, 604, 520), (-660, 596, 560)], 40, BLACK, 16, 16, 40))
    return out


# ══ 의자 ═══════════════════════════════════════════════════════════
def seat():
    """앉는 자리와 등받이: 옆을 감싸는 테두리와 가로로 누빈 방석, 앞으로 뻗은 팔걸이."""
    L, B = (0.125, 0.138, 0.148), (0.145, 0.158, 0.168)
    cush = [pad(0, 424, 0, 76, -218, 218, L, 30), *[pad(14 + 74 * k, 86 + 74 * k, 44, 98, -150, 150, B, 17) for k in range(5)], both(pad(24, 414, 34, 112, 146, 226, L, 26)), pad(-14, 60, 18, 84, -196, 196, L, 26)]
    back = [pad(0, 72, 0, 452, -206, 206, L, 30), *[pad(-24, 40, 20 + 76 * k, 94 + 76 * k, -140 + 5 * k, 140 - 5 * k, B, 17) for k in range(5)], both(pad(-40, 52, 24, 372, 134, 214, L, 26)), pad(-14, 60, 400, 462, -176, 176, L, 26)]
    arm = [pad(-250, 36, -18, 20, 236, 284, L, 13), tube([(20, 0, 246), (40, -40, 240), (52, -120, 222)], 11, BLACK, 24, 10)]
    lever = [tube([(420, 1104, -230), (380, 1104, -262)], 6, STEEL, 0, 8), rbox(330, 384, 1096, 1114, -272, -250, 6, ORANGE)]
    return [join(*cush).turn((0, 0, 1), -5).move(262, 1156, 0), join(*back).turn((0, 0, 1), -11).move(606, 1172, 0), both(join(*arm).turn((0, 0, 1), 3).move(612, 1444, 0)), *lever]


def rails():
    y = 1108
    return [block(300, 650, y, y + 20, -150, 150, FRAME, 5), both(rbox(290, 660, y - 22, y, 116, 150, 4, STEEL, "|X"), block(306, 672, y - 30, y - 20, 108, 158, FRAME)), tube([(262, y - 14, -110), (232, y - 18, -110), (232, y - 18, 110), (262, y - 14, 110)], 7, STEEL, 20, 8), polyz([(300, y + 20), (300, y + 44), (640, y + 26), (640, y + 20)], -140, 140, BLACK)]


def suspension():
    """의자를 받치는 뼈대: 접히는 다리와 고무 주름통."""
    a, b = STAGE, 1080.0
    return [both(block(330, 660, a - 1, a + 10, 118, 152, FRAME, 2), bar((350, a + 8, 134), (380, b + 2, 134), 34, 26, FRAME, (1, 0, 0)), bar((640, a + 8, 134), (610, b + 2, 134), 34, 26, FRAME, (1, 0, 0)), *[hexbolt((x, a + 10, 134), (0, 1, 0), 8, 7) for x in (420, 570)]),
            *[rbox(400 - 6 * (k % 2), 590 + 6 * (k % 2), a + 1 + 10 * k, a + 10 + 10 * k, -88 - 6 * (k % 2), 88 + 6 * (k % 2), 4, BLACK, "|Y") for k in range(4)], bar((420, a + 24, -150), (420, a + 24, 150), 26, 10, FRAME)]


# ══ 예비묘대 · 안테나 아치 ═════════════════════════════════════════
PX, QX, PZ = -645.0, -225.0, 660.0                     # 앞 기둥, 뒤 기둥, 옆 자리
SHELF = [1101, 1305, 1520, 1734][:3 if SIX else 4]
PEAK = SHELF[-1] + 66


def tray():
    """예비묘판 한 장: 길게 난 살 사이가 비치고, 앞 양 모서리가 도드라진다. 바깥이 조금 높다. 놓는 자리(at)의 원점은 기둥 옆 안쪽 모서리."""
    x0, x1, w = -350, 344, 388
    # 살의 등은 지붕처럼 세운다: 판판하면 낮게 볼 때 하늘이 그대로 비쳐 하얗게 보인다
    roof = lambda z: (toward(np.array([[(x0 + 16, y, z + d), (x1 - 4, y, z + d)] for d, y in ((0, 4), (11.5, 13))]), DEEP, (0, 1, -0.7)), toward(np.array([[(x0 + 16, y, z + d), (x1 - 4, y, z + d)] for d, y in ((11.5, 13), (23, 4))]), DEEP, (0, 1, 0.7)))
    r = [q for z in np.linspace(22, w - 45, 11) for q in (block(x0 + 16, x1 - 4, 0, 4, z, z + 23, DEEP), *roof(z))]
    r += [block(x, x + 30, -7, 7, 14, w - 10, DEEP, 2) for x in (x0 + 12, -190, -12, 166, x1 - 32)]
    r += [cad(S.soft(S.soft(S.box(x0, x1, -10, 26, w - 20, w), "|Y", 9), ">Y", 5), DEEP, 1.2, 0.6), cad(S.soft(S.box(x0, x1, -8, 20, 0, 18), ">Y", 5), DEEP, 1.2, 0.6), cad(S.soft(S.box(x1 - 18, x1, -8, 24, 4, w - 6), ">Y", 5), DEEP, 1.2, 0.6), block(x0, x0 + 18, -8, 12, 20, w - 20, DEEP, 2)]
    big = cq.Workplane("YZ").polyline([(-14, w - 142), (30, w - 136), (56, w - 112), (63, w - 70), (56, w - 28), (38, w), (-14, w)]).close().extrude(128).translate((x0 - 16, 0, 0))
    small = cq.Workplane("YZ").polyline([(-12, -2), (34, 0), (44, 12), (42, 52), (24, 74), (-12, 80)]).close().extrude(96).translate((x0 - 16, 0, 0))
    r += [cad(S.soft(big, None, 8), DEEP, 1.2, 0.6), cad(S.soft(small, None, 7), DEEP, 1.2, 0.6)]
    r += [ribbon([(x, -16, -30), (x, -14, w - 26)], 26, 9, WHITE, (1, 0, 0) if False else (0, 1, 0)) for x in (x0 + 274, x1 - 116)]
    return [join(*r).turn((1, 0, 0), -8.5)]


def trays():
    out = [tube([(QX, 706, PZ), (QX, PEAK, PZ), (PX + 40, PEAK + 34, PZ), (PX + 6, PEAK + 60, PZ)], 16, WHITE, 90, 16), tube([(PX, 706, PZ), (PX, PEAK + 60, PZ)], 17, WHITE, 0, 16)]
    out += [drum(22, y - 66, y - 18, WHITE, (x, 0, PZ), (0, 1, 0), 18, 4) for y in SHELF for x in (PX, QX)]
    out += [polyz([(x - 14, y - 66), (x - 14, y - 26), (x + 24, y - 22), (x + 24, y - 60)], PZ + 16, PZ + 40, WHITE, 5) for y in SHELF for x in (PX, QX)]
    out += [block(x - 46, x + 46, 688, 700, 560, 684, WHITE, 3) for x in (PX, QX)] + [drum(24, 698, 790, WHITE, (x, 0, PZ), (0, 1, 0), 18, 4) for x in (PX, QX)] + [hexbolt((x + k, 700, PZ + 2), (0, 1, 0), 8, 8) for x in (PX, QX) for k in (-34, 34)] + [hexbolt((x, y, PZ + 20), (0, 0, 1), 8, 10) for x in (PX, QX) for y in (724, 764)]
    # 기둥을 타고 내려오는 전선과 묶음
    out += [ringed(19, 3.5, BLACK, (PX, y, PZ), (0, 1, 0), 16, 6) for y in (940, 1420)]
    return [both(*out)]


def antenna():
    """자율주행 안테나: 접히는 아치 위의 둥근 검은 상자, 관을 따라가는 전선."""
    top, hinge = 2500.0, 2272.0
    out = [both(tube([(PX, PEAK + 50, PZ), (PX, hinge - 10, PZ + 6)], 16, WHITE, 0, 16), tube([(PX - 44, hinge - 44, PZ + 10), (PX - 46, hinge + 70, PZ + 10), (PX - 70, top - 100, PZ - 34), (PX - 66, top, 392), (PX - 62, top + 8, 0)], 16, WHITE, 90, 16),
                polyz([(PX - 74, hinge - 96), (PX + 22, hinge - 96), (PX + 30, hinge + 26), (PX - 6, hinge + 48), (PX - 74, hinge + 48)], PZ - 18, PZ - 12, WHITE, 8), polyz([(PX - 74, hinge - 96), (PX + 22, hinge - 96), (PX + 30, hinge + 26), (PX - 6, hinge + 48), (PX - 74, hinge + 48)], PZ + 26, PZ + 32, WHITE, 8),
                *[drum(9, -24, 40, GOLD, (PX + x, hinge + y, PZ), (0, 0, 1), 6) for x, y in ((8, -76), (8, -20), (-52, 26))], *[drum(20, y, y + 44, WHITE, (PX, 0, PZ + 2), (0, 1, 0), 18, 4) for y in (PEAK + 90, hinge - 170)],
                *[ringed(18, 3.5, BLACK, (PX, y, PZ + 2), (0, 1, 0), 16, 6) for y in (PEAK + 170, PEAK + 330)])]
    cx = PX - 62
    dome = [(1.0, 0), (1.03, 14), (1.03, 44), (0.99, 66), (0.90, 82), (0.74, 90), (0.40, 95), (0.01, 97)]
    ring = lambda k, h: [(cx + k * 128 * math.copysign(abs(math.cos(a)) ** 0.55, math.cos(a)), top + 48 + h, k * 172 * math.copysign(abs(math.sin(a)) ** 0.55, math.sin(a))) for a in np.linspace(0, 2 * math.pi, 41)]
    out += [toward(np.array([ring(*q) for q in dome[:5]]), COAT, (0, 0.2, 1.0) if False else (math.cos(math.radians(180)), 0.2, 0)), toward(np.array([ring(*q) for q in dome[4:]]), COAT, (0, 1, 0)), rbox(cx - 126, cx + 126, top + 38, top + 50, -168, 168, 46, FRAME, "|Y")]
    out += [both(polyz([(cx - 60, top + 20), (cx - 80, top + 40), (cx + 80, top + 40), (cx + 60, top + 20)], 96, 104, WHITE), block(cx - 24, cx + 24, top - 14, top + 24, 88, 112, WHITE, 3))]
    out += [sweep(curve([(cx + 60, top + 36, -30), (cx + 10, top - 26, -80), (cx + 26, top - 14, -200), (PX - 50, top - 22, -390), (PX - 44, top - 110, -616), (PX - 22, hinge - 30, -644), (PX + 10, hinge - 180, -640), (PX + 26, PEAK + 260, -650), (PX + 20, PEAK + 120, -646), (PX + 24, 1500, -640), (PX + 22, 1000, -640), (PX + 24, 850, -634)], 110), 5, BLACK, 8), hose([(cx + 90, top + 40, -40), (cx + 60, top + 10, -60), (cx + 10, top - 22, -84)], 9, BLACK, 8, 10, 14)]
    return out


# ══ 화면 · 거울 · 표시봉 ═══════════════════════════════════════════
def display():
    """오른쪽 뒤 기둥에서 나온 검은 각팔 끝에서 운전석을 보는 화면과 스위치 상자."""
    a, b = np.array([-190.0, 1236, -590]), np.array([-116.0, 1488, -416])
    out = [rbox(QX - 34, QX + 42, 1196, 1272, -700, -626, 8, COAT), drum(26, 1190, 1280, COAT, (QX, 0, -PZ), (0, 1, 0), 18, 4), rbox(-222, -164, 1206, 1266, -634, -566, 8, COAT), bar(a, b, 40, 34, COAT), drum(30, -38, 38, COAT, b, (0.75, 0, -0.66), 20, 5), drum(12, -46, 46, STEEL, b, (0.75, 0, -0.66), 10)]
    screen = [rbox(-26, 26, -78, 78, -118, 118, 12, COAT), rbox(22, 29, -58, 60, -100, 100, 5, (0.30, 0.42, 0.44), "|X"), *[drum(7, 26, 31, FRAME, (0, -68, z), (1, 0, 0), 12) for z in range(-72, 73, 36)], rbox(-44, -20, -50, 50, -70, 70, 8, BLACK), *[block(-46, -43, y - 3, y + 3, -56, 56, FRAME) for y in (-30, -10, 10, 30)]]
    keys = [rbox(-26, 26, -52, 52, -56, 56, 10, COAT), *[block(25, 30, y - 15, y + 15, z - 17, z + 17, (0.50, 0.52, 0.54), 2) for y in (-24, 24) for z in (-28, 28)], rbox(-46, -22, -30, 34, -36, 36, 8, BLACK)]
    aim = lambda r, p, t, k: join(*r).turn((0, 0, 1), t).turn((0, 1, 0), k).move(*p)
    out += [aim(screen, (-86, 1608, -372), 14, -24), aim(keys, (-44, 1524, -470), 26, -24), tube([b + (0, 20, 0), b + (6, 70, 20), (-104, 1590, -384)], 13, COAT, 20, 12), tube([b + (10, 6, -8), (-74, 1512, -452)], 11, COAT, 0, 10)]
    out += [sweep(curve([(-110, 1560, -420), (-170, 1500, -470), (-190, 1380, -520), (-216, 1290, -604), (QX + 20, 1150, -636), (QX + 18, 900, -636)], 40), 5, BLACK, 7), sweep(curve([(-60, 1560, -460), (-120, 1440, -480), (-160, 1420, -500), (-196, 1300, -560)], 20), 4, BLACK, 6)]
    # 기둥 사이 받침
    out += [block(PX, QX, 984, 992, -648, -606, COAT, 1), block(PX, QX, 1028, 1036, -648, -606, COAT, 1), *[drum(22, 980, 1040, COAT, (x, 0, -PZ), (0, 1, 0), 16, 3) for x in (PX, QX)], *[block(x, x + 8, 990, 1030, -644, -610, COAT) for x in (-560, -470, -380, -310)]]
    return out


def mirror():
    top = PEAK + 204.0; c = np.array([-300.0, top, -572])
    m = [pad(-13, 16, -66, 66, -92, 92, COAT, 11), rbox(14, 18.5, -54, 54, -80, 80, 10, (0.62, 0.78, 0.93) if False else CHROME, "|X"), rbox(-24, -10, -20, 20, -22, 22, 6, BLACK), spin([(0, -14), (11, -10), (14, 0), (11, 10), (0, 14)], CHROME, (-28, 0, 0), (0, 1, 0), 14, True)]
    return [join(*m).turn((0, 0, 1), -8).turn((0, 1, 0), 16).move(*c), sweep(curve([c + (-28, -4, 0), (-316, top - 104, -604), (-296, top - 184, -624), (-262, top - 234, -640)], 20), 6, BLACK, 10), drum(20, PEAK - 60, PEAK - 24, COAT, (QX, 0, -PZ), (0, 1, 0), 16, 3), rbox(-280, -224, PEAK - 58, PEAK - 28, -668, -622, 5, COAT)]


def cmarker():
    q = curve([(-846, 706, 6), (-872, 760, 6), (-892, 900, -76), (-906, 1100, -126), (-930, 1300, -168), (-948, 1450, -196)], 40)
    g = curve([(-944, 1420, -190), (-960, 1540, -212), (-976, 1660, -232)], 16)
    return [sweep(q, np.interp(np.linspace(0, 1, len(q)), [0, 0.3, 1], [8, 7, 5.5]), BLACK, 10), sweep(g, np.interp(np.linspace(0, 1, len(g)), [0, 0.12, 0.7, 0.95, 1], [6, 13, 17, 14, 8]), COAT, 14), rbox(-866, -826, 690, 724, -22, 32, 6, BLACK)]


def smarker():
    """옆 표시봉: 앞으로 눕지 않고 옆으로 뻗은 검은 막대 끝에 노란 추."""
    x, y, z = -300, 856, 1240 if SIX else 1300
    return [both(rbox(x - 30, x + 34, y - 26, y + 26, 640, 700, 6, COAT), sweep([(x, y, 660), (x - 6, y - 2, 900), (x - 10, y - 4, z + 24)], [10, 9, 7], BLACK, 12), rbox(x - 24, x + 4, y - 16, y + 10, z - 14, z + 14, 5, COAT), tube([(x - 10, y + 70, z), (x - 10, 520, z)], 4.5, YELLOW, 0, 8), spin([(0, -20), (13, -15), (19, 0), (14, 14), (6, 24), (0, 26)], YELLOW, (x - 10, 506, z), (0, 1, 0), 18, True))]


# ══ 바퀴 ═══════════════════════════════════════════════════════════
def lug(turn, side, R, r0, z0, z1, sweep_deg, w0, w1, m=7, drop=26):
    """물갈퀴 하나: 옆벽에서 솟아 가운데로 휘며 넘어간다. 단면은 위가 좁다."""
    t = np.linspace(0, 1, m); z = side * (z0 + (z1 - z0) * t); a = np.radians(turn + sweep_deg * t ** 1.15)
    top = R - drop * (1 - np.sin(np.clip(t * 2.0, 0, 1) * math.pi / 2)) - 5 * t ** 3; w = w0 + (w1 - w0) * t
    row = lambda k, h, dz=0: np.stack([np.cos(a) * h - np.sin(a) * w * k, np.sin(a) * h + np.cos(a) * w * k, z + side * dz], -1)
    g = np.array([row(-1.0, r0), row(-0.72, top - 9), row(-0.5, top), row(0.5, top), row(0.72, top - 9), row(1.0, r0)])
    out = [toward(g[[1, 2, 3, 4]], TYRE, (math.cos(a[m // 2]), math.sin(a[m // 2]), 0)),
           toward(g[[0, 5]], TYRE, (-math.cos(a[m // 2]), -math.sin(a[m // 2]), 0))]      # 타이어 옆으로 나온 곳은 안쪽도 보인다
    for k, s_ in ((slice(0, 2), -1), (slice(4, 6), 1)):
        out.append(toward(g[k], TYRE, (-math.sin(a[m // 2]) * s_, math.cos(a[m // 2]) * s_, 0)))
    for e, s_ in ((0, side), (-1, -side)):
        q = g[:, e]; c = np.cross(q[2] - q[0], q[4] - q[0]); q = q if c[2] * s_ > 0 else q[::-1]; out.append(Raw(q, np.tile((0, 0, float(s_)), (6, 1)), TYRE, [(0, i, i + 1) for i in range(1, 5)]))
    return join(*out)


def tyre():
    """앞바퀴 고무: 둥근 옆벽과 테두리, 좌우로 어긋난 큰 물갈퀴."""
    wall_ = [(232, -20), (238, -33), (248, -39), (262, -44), (276, -45), (287, -39), (294, -26), (297, 0), (294, 26), (287, 39), (276, 45), (262, 44), (248, 39), (238, 33), (232, 20)]
    out = [spin(wall_, TYRE, n=64, soft=True), *[ringed(255, 2.6, TYRE, (0, 0, z), (0, 0, 1), 56, 6) for z in (-42.5, 42.5)]]
    for k in range(15):
        for side in (1, -1):
            out.append(lug(24 * k + (12 if side < 0 else 0), side, 325, 262, 64, -8, 19, 27, 17, 8, 30))
    return out


def disc():
    """흰 원판: 앞뒤 두 면을 따로 그려 두께가 있다 (안쪽에서 봐도 희다). 가운데 허브 자리의 홈과 볼트."""
    out = [spin([(0, -6), (62, -6), (74, 2), (150, -1), (208, -9), (219, -16), (231, -17), (236, -22), (239, -22), (239, 22), (236, 22), (231, 17), (222, 16), (212, 8), (150, 12), (78, 16), (64, 9), (0, 9)], WHITE, n=72, soft=False)]
    out += [spin([(232, 21), (236, 24.5), (241, 21)][::-1], WHITE, n=64, soft=True), spin([(241, -21), (236, -24.5), (232, -21)][::-1], WHITE, n=64, soft=True)]
    for k in range(4):
        a = math.radians(90 * k + 28); c = np.array([math.cos(a), math.sin(a)]) * 92; t = np.array([-math.sin(a), math.cos(a)])
        for h0, h1 in ((15.5, 17.2), (-1.0, 0.6)):
            out.append(rbox(-13, 13, -30, 30, h0, h1, 9, FRAME, "|Z", 1.2, 0.6).turn((0, 0, 1), math.degrees(a)).move(c[0], c[1], 0))
    out += [spin([(0, 32), (17, 32), (22, 28), (24, 14), (46, 14), (50, 11), (50, 8)][::-1], FRAME, n=28), *[hexbolt((36 * math.cos(a), 36 * math.sin(a), 13), (0, 0, 1), 6, 9, CHROME) for a in np.arange(4) * math.pi / 2 + 0.5]]
    return out


def rearwheel():
    """뒷바퀴: 가는 고무 테에 옆으로 벌어진 물갈퀴, 넓적한 살 여섯."""
    out = [spin([(388, -13), (398, -26), (416, -31), (432, -28), (441, -16), (444, 0), (441, 16), (432, 28), (416, 31), (398, 26), (388, 13), (384, 0), (388, -13)], TYRE, n=72, soft=True)]
    for k in range(16):
        for side in (1, -1):
            out.append(lug(22.5 * k + (11.25 if side < 0 else 0), side, 470, 420, 86, -8, 11, 30, 18, 7, 22))
    out += [spin([(0, -46), (40, -46), (46, -40), (46, -14), (104, -8), (108, -4), (108, 6), (104, 10), (46, 16), (44, 40), (38, 46), (0, 46)], IRON, n=40), spin([(376, -10), (388, -11), (388, 11), (376, 10), (374, 0), (376, -10)], IRON, n=60)]
    for k in range(6):
        a = math.radians(60 * k); d, t = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0]); s = np.linspace(0, 1, 9); r = 84 + 298 * s; w = 34 - 34 * 0.52 * np.sin(s * math.pi * 0.62) + 10 * s ** 5
        for up in (1, -1):
            q = np.array([[d * r[i] + t * w[i] * j + (0, 0, up * h) for i in range(9)] for j, h in ((-1, 3), (-0.86, 7), (-0.55, 7.5), (-0.42, 13), (0.42, 13), (0.55, 7.5), (0.86, 7), (1, 3))]); out.append(toward(q, IRON, (0, 0, up)))
        for j in (1, -1):
            q = np.array([[d * r[i] + t * w[i] * j + (0, 0, h) for i in range(9)] for h in (-3, 3)]); out.append(toward(q, IRON, t * j))
        out.append(hexbolt((78 * math.cos(a + 0.52), 78 * math.sin(a + 0.52), 9), (0, 0, 1), 9, 9, STEEL))
    return out


# ══ 옆 발판 (8조): 낮은 칸 넷, 높은 칸 셋, 그 밑의 창 난 옆판, 난간, 내려 디디는 고리 ═══════════
LO, HI, SI, SO = 806.0, 1032.0, 700.0, 892.0


def slats(x0, x1, y, n):
    """길쭉한 구멍이 두 줄로 난 발판 칸들."""
    w = (x1 - x0) / n; out = []
    slot = cq.Workplane("XZ").pushPoints([(x, z) for x in np.linspace(-w / 2 + 25, w / 2 - 25, 4) for z in (-44, 44)]).slot2D(66, 17, 90).extrude(-20)
    p = cad(S.soft(S.box(-w / 2 + 3, w / 2 - 3, 0, 8, -SW, SW), "|Y", 16).cut(slot), WHITE, 1.2, 0.6)
    return [p.move(x0 + w * (k + 0.5), y, (SI + SO) / 2) for k in range(n)]


SW = (SO - SI) / 2 - 4


def ladder():
    a, b, c = 40.0, 330.0, 1010.0
    out = slats(a, b, LO, 3) + slats(b + 10, c - 90, HI, 5) + [tube([(a - 8, LO - 2, SI - 60), (a - 8, LO - 2, SO), (b, LO - 2, SO)], 12, WHITE, 40, 10), tube([(b + 4, HI - 4, SI - 30), (b + 4, HI - 4, SO), (c - 86, HI - 4, SO), (c - 86, HI - 4, SI - 40)], 12, WHITE, 34, 10)]
    out += [block(x - 6, x + 6, LO - 10, LO, 640, SO, WHITE) for x in (a + 92, a + 194)] + [block(x - 6, x + 6, HI - 10, HI, 680, SO, WHITE) for x in (450, 566, 682, 798)]
    # 바깥 옆판: 창 둘이 나고 가운데가 세모꼴로 접힌 얇은 판
    w = cq.Workplane("XY").polyline([(b - 90, LO - 6), (b - 60, 900), (b - 10, 1000), (b + 24, HI - 4), (c - 84, HI - 4), (c - 84, LO - 6)]).close().extrude(4).translate((0, 0, SO + 8))
    for q in ([(b - 34, 830), (b - 10, 906), (b + 34, 990), (b + 200, 1000), (b + 236, 960), (b + 236, 830)], [(b + 284, 830), (b + 284, 960), (b + 320, 1000), (c - 124, 1000), (c - 124, 830)]):
        w = w.cut(S.soft(cq.Workplane("XY").polyline(q).close().extrude(20).translate((0, 0, SO)), "|Z", 12))
    out += [cad(w, WHITE), polyz([(b + 206, 1008), (b + 314, 1008), (b + 268, 930), (b + 252, 930)], SO + 11, SO + 16, WHITE, 4), *[bar((x, y, SO + 13), (x2, y2, SO + 13), 9, 14, WHITE, (0, 0, 1)) for x, y, x2, y2 in ((b - 34, 868, b + 236, 868), (b + 284, 868, c - 124, 868))]]
    # 그 아래의 긴 보: 뒤쪽이 아치로 파였다
    beam = [(a + 20, LO - 6), (a + 30, 770), (a + 120, 742), (a + 180, 700), (a + 300, 700), (a + 420, 728), (a + 560, 738), (a + 650, 712), (a + 690, 672), (a + 800, 672), (c - 84, 704), (c - 84, LO - 6)]
    out += [polyz([(b - 6, LO + 8), (b + 40, 1010), (c - 110, 1010), (c - 110, LO + 8)], SO - 22, SO - 16, BLACK), polyz(beam, SO + 2, SO + 7, WHITE), fold([(a + 20, SO + 7), (c - 84, SO + 7)], [(-9, LO + 2), (0, LO - 2), (3, LO - 10), (3, LO - 22), (-2, LO - 28)], WHITE), *[drum(7, SO + 6, SO + 8.5, BLACK, (a + 214 + 30 * k, 722, 0), n=14) for k in range(3)], *[bar((x, LO - 14, 634), (x, LO - 14, SO + 4), 26, 18, WHITE) for x in (a + 150, 700)]]
    return out


def ladder_rail():
    """잡고 오르는 둥근 손잡이."""
    z = SO + 34; x0, x1 = 700, 912
    return [tube([(x0, 760, z - 16), (x0, 860, z), (x0, 1398, z), (x1, 1398, z), (x1, 1046, z), (x1 + 34, 1046, z - 30)], 14, WHITE, 62, 14), *[hexbolt((x0, y, z + 2), (0, 0, 1), 9, 14) for y in (790, 1000)], bar((x0, 1000, z), (x0, 1000, SO + 8), 26, 26, WHITE), bar((x1, 1060, z), (x1, 1060, SO + 8), 26, 26, WHITE)]


def ladder_foot():
    """아래로 비스듬히 내려온 접이식 디딤대: 넓은 옆판 둘과 구멍 난 디딤판."""
    z = SO + 8; out = []
    for x in (742, 896):
        q = [(706, z - 4), (706, z + 6), (490, z + 74), (474, z + 74), (462, z + 60), (470, z + 30), (680, z - 40)]
        out.append(cad(S.soft(cq.Workplane("YZ").polyline(q).close().extrude(6).translate((x, 0, 0)), None, 2), WHITE))
    t = S.soft(S.box(746, 898, 468, 476, z + 20, z + 78), "|Y", 9)
    for x in np.linspace(776, 868, 3):
        t = t.cut(S.cyl(12, (x, 460, z + 48), (0, 1, 0), 30))
    return out + [cad(t, WHITE), tube([(748, 640, z + 20), (896, 640, z + 20)], 8, WHITE, 0, 10), *[hexbolt((x, 690, z + 8), (0, 0, 1), 9, 8) for x in (770, 870)]]


def step6():
    """6조의 관으로 만든 디딤대."""
    t = S.soft(S.box(280, 530, 484, 491, 624, 692), "|Y", 10)
    for x in np.linspace(312, 498, 5):
        t = t.cut(S.cyl(15, (x, 470, 654), (0, 1, 0), 40))
    return [tube([(250, 770, 626), (254, 640, 634), (260, 488, 694), (550, 488, 694), (558, 640, 634), (562, 770, 626)], 13, WHITE, 46, 14), cad(t, WHITE), *[block(x - 16, x + 16, 730, 800, 612, 634, WHITE, 3) for x in (250, 562)]]


def grab6():
    return [tube([(500, 760, 664), (500, 900, 700), (500, 1424, 704), (640, 1424, 704), (770, 1424, 704), (800, 1424, 640)], 14, WHITE, 70, 14), tube([(790, 1340, 664), (560, 1340, 704), (560, 1070, 704), (560, 1046, 690)], 10, WHITE, 50, 12), *[hexbolt((500, y, 700), (0, 0, 1), 8, 20) for y in (940, 1010)]]


# ══ 측조시비기 ═════════════════════════════════════════════════════
TUB, PANE, RIM = (0.205, 0.205, 0.235), (0.36, 0.36, 0.415), (0.155, 0.158, 0.178)
PER = S.N // 2                                         # 한쪽의 칸 수
HEND = 850.0 * S.N / 8 + (14 if SIX else 0)             # 비료통의 한쪽 길이


def hopper():
    """비료통: 칸마다 볼록한 짙게 비치는 통, 위의 뚜껑과 이음, 양 끝의 검은 마구리."""
    side = lambda k: [(1010 + 6 * k, 1284), (950, 1306), (926, 1330), (912, 1420), (904, 1560), (904, 1588)]
    back = lambda k: [(1168, 1284), (1236, 1306), (1258, 1330), (1272, 1420), (1282, 1560), (1282, 1588)]
    out = []; a, w = 14.0, (HEND - 14) / PER
    prof = np.array([(1168, 1284), (1010, 1284), (962, 1300), (934, 1324), (920, 1360), (906, 1560), (905, 1590)], float); rear = np.array([(1010, 1284), (1168, 1284), (1218, 1300), (1250, 1324), (1264, 1360), (1280, 1560), (1281, 1590)], float)
    mid = np.array([1093.0, 1440.0])
    def loft(q, z0, z1, color, ins, sgn, z=(0, 5, 14, 26)):
        zs = [z0 + v for v in z] + [z1 - v for v in z[::-1]]; e = [ins + 11, ins + 5, ins + 1.5, ins]; e = e + e[::-1]
        d = q - mid; d = d / np.linalg.norm(d, axis=1, keepdims=True)
        g = np.array([[(*(p - n * k), zz) for zz, k in zip(zs, e)] for p, n in zip(q, d)])
        return toward(g, color, (sgn, 0.0, 0.0))
    for k in range(PER):
        z0, z1 = a + w * k, a + w * (k + 1)
        out += [loft(prof, z0, z1, TUB, 0, -1), loft(rear, z0, z1, TUB, 0, 1)]
        # 밝게 비치는 속: 앞뒤 면의 가운데에 살짝 도드라진 판, 속의 비료 높이가 비치는 줄
        for q, sg in ((prof, -1), (rear, 1)):
            for y0, y1, c in ((1372, 1452, (0.30, 0.30, 0.35)), (1460, 1556, PANE)):
                xs = lambda y: float(np.interp(y, q[3:, 1], q[3:, 0])) + sg * 2.4
                g = np.array([[(xs(y) - sg * (3 if v in (0, 3) else 0), y, z0 + 22 + (w - 44) * t) for t in (0, 0.03, 0.97, 1)] for v, y in enumerate(np.linspace(y0, y1, 4))]); out.append(toward(g, c, (sg, 0, 0)))
        out += [block(900, 1290, 1572, 1588, z0 + 1, z1 - 1, RIM, 4)]
    # 뚜껑: 앞뒤가 둥글게 넘어가는 얇은 덮개. 칸마다 조금 볼록하다
    lid = [(898, 1586), (893, 1600), (893, 1626), (900, 1642), (916, 1652), (960, 1658), (1093, 1662), (1226, 1658), (1270, 1652), (1286, 1642), (1293, 1626), (1293, 1600), (1288, 1586)]
    for k in range(PER):
        z0, z1 = a + w * k + 1, a + w * (k + 1) - 1; zs = [z0, z0 + 3, z0 + 12, z1 - 12, z1 - 3, z1]; dip = [7, 2.5, 0, 0, 2.5, 7]
        g = np.array([[(x + (dd if x < 960 else -dd if x > 1226 else 0) * (0.6), y - (dd if y > 1630 else 0), z) for z, dd in zip(zs, dip)] for x, y in lid]); out.append(toward(g, TUB, (0, 1, 0)))
        out += [polyy([(950, z0 + 26), (950, z1 - 26), (1236, z1 - 26), (1236, z0 + 26)], 1655, 1665, PANE, 22, 3)]
    out += [rbox(884, 896, 1560, 1624, a + w * (k + 0.5) - 26, a + w * (k + 0.5) + 26, 4, BLACK) for k in range(PER) if k % 2]
    cap = S.soft(S.soft(cq.Workplane("XY").polyline([(980, 1290), (926, 1336), (898, 1580), (898, 1650), (1290, 1650), (1290, 1580), (1262, 1336), (1200, 1290)]).close().extrude(26).translate((0, 0, HEND - 3)), "|Z", 16), ">Z", 7)
    out += [cad(cap, COAT, 1.0, 0.5), rbox(960, 1226, 1420, 1590, HEND + 20, HEND + 26, 12, (0.17, 0.175, 0.195), "|Z")]
    return [both(*out)]


def blower_drum():
    """흰 송풍기: 둥근 통과 바깥 뚜껑, 볼트 셋, 공기통으로 가는 목."""
    z = HEND + 262; c = (1100, 1190, 0)
    out = [spin([(0, z - 96), (120, z - 96), (138, z - 90), (146, z - 74), (147, z - 30), (152, z - 26), (152, z - 16), (147, z - 12), (143, z + 6), (128, z + 16), (96, z + 21), (40, z + 23), (0, z + 23)], WHITE, c, n=56, soft=True)]
    out += [ringed(150, 2.5, GREY, (c[0], c[1], z - 21), (0, 0, 1), 48, 6), *[hexbolt((c[0] + 92 * math.cos(a), c[1] + 92 * math.sin(a), z + 20), (0, 0, 1), 7, 7, GREY) for a in np.radians((60, 180, 300))], drum(16, z + 20, z + 27, GREY, c, n=18, c=3)]
    out += [rbox(c[0] - 12, c[0] + 152, c[1] + 78, c[1] + 148, z - 88, z - 14, 16, WHITE), hose([(c[0] + 146, c[1] + 112, z - 60), (c[0] + 172, c[1] + 50, z - 110), (c[0] + 80, c[1] - 56, z - 220), (c[0] + 46, c[1] - 58, HEND - 60)], 38, BLACK, 15, 16, 26), rbox(c[0] - 70, c[0] + 20, c[1] - 156, c[1] - 128, z - 100, z - 20, 6, FRAME), bar((c[0] - 30, c[1] - 140, z - 70), (c[0] - 60, c[1] - 124, HEND - 60), 40, 16, FRAME)]
    return out


def blower_motor():
    z = HEND + 262
    return [drum(56, z - 176, z - 96, COAT, (1100, 1190, 0), c=9), *[ringed(57, 2.5, FRAME, (1100, 1190, z - 160 + 13 * k), (0, 0, 1), 24, 6) for k in range(5)], drum(20, z - 190, z - 176, BLACK, (1100, 1190, 0), n=16, c=4)]


def facing(r):
    """삼각형의 앞뒤를 법선에 맞춘다 (어긋난 것은 뒷면으로 보여 까맣게 찍힌다)."""
    c = np.cross(r.p[r.t[:, 1]] - r.p[r.t[:, 0]], r.p[r.t[:, 2]] - r.p[r.t[:, 0]]); bad = (c * r.n[r.t].sum(1)).sum(1) < 0
    return Raw(r.p, r.n, r.c, np.where(bad[:, None], r.t[:, ::-1], r.t))


def fit(unit, r):
    """시비기의 나머지: 높아진 비료통에 맞춰 뒤 높은 판 위로 올리고 옆으로 좁힌다. 신모델의 발판이 높아진 만큼 페달도 올린다."""
    u = unit.split("_")[0]; k = HEND / (1004.0 - (4 - PER) * 250)
    p = r.p.copy()
    if u == "pedals":
        p[:, 1] += 84
    elif unit == "battery":                          # 배터리 스위치: 앞 발판 위
        p[:, 1] += 74; p[:, 2] -= 40
    elif u in ("meter", "airtank", "hopper", "fframe") or unit in ("blower_184", "blower_185"):
        up = np.interp(p[:, 1], [775, 1000, 3000], [0, 82, 82])
        p[:, 1] += up if u == "fframe" or unit == "blower_185" else 82
        if unit != "fframe_180":
            p[:, 2] *= k
    elif u == "fhoses":
        w = np.clip((1760 - p[:, 0]) / 560, 0, 1); w = w * w * (3 - 2 * w)
        p[:, 1] += 82 * w; p[:, 2] *= 1 - (1 - k) * w
    else:
        return r
    return Raw(p, r.n, tint(r) if u == "fhoses" else r.c, r.t)


def tint(r):
    """비료가 지나는 호스: 신모델은 속이 어둡게 비치는 짙은 회색."""
    c = np.array(r.c, float); c = np.tile(c, (len(r.p), 1)) if c.ndim == 1 else c.copy()
    c[(c[:, 0] > c[:, 2] + 0.1) & (c[:, 0] > 0.6)] = (0.33, 0.35, 0.385)
    return c


# ══ 묘탑재대 ═══════════════════════════════════════════════════════
G = {}                                                 # yr8d.py의 이름들 (묘탑재대 면을 따라가는 tpath · on_tray, 칸 자리)
LINE = (0.80, 0.815, 0.82)


def bed(a, b):
    """흰 판: 세로로 가는 골이 난 윗부분, 벨트 사이의 흰 살, 뒷면의 보강, 굵은 빨간 칸막이."""
    T, on, P, LEN, HALF = (G[k] for k in ("tpath", "on_tray", "PITCH", "LEN", "HALF")); own = [k for k in G["LANES"][:-1] if a - 1 <= k * P < b - 1]
    tb = [strip(T(0, LEN), T(0, LEN, -7), a, b, WHITE)]
    for k in own:
        z0 = k * P; n = 14; z = np.linspace(z0 + 22, z0 + P - 22, n * 4 + 1); lift = np.tile([4, 9, 9, 4], n + 1)[:len(z)]
        q = {h: T(566, LEN - 16, h, 200) for h in (4, 9)}
        g = np.array([[(*q[h][i], zz) for zz, h in zip(z, lift)] for i in range(len(q[4]))]); c = np.cross(g[1, 1] - g[1, 0], g[2, 0] - g[1, 0])
        tb.append(surf(g if c[0] + c[1] > 0 else g[::-1], lambda i, j: WHITE if j % 4 == 1 else LINE))
        tb += [strip(T(56, 566, 8, 120), T(56, 566, -2, 120), z0 + P / 2 - 15, z0 + P / 2 + 15, WHITE), *[on(rbox(-26, 26, 8, 12, -6, 6, 3, FRAME, "|Y"), s, 0, z0 + P / 2) for s in (150, 330, 480)], *[strip(T(56, 566, 6, 120), T(56, 566, -2, 120), *sorted((z0 + e, z0 + e + d)), WHITE) for e, d in ((14, 9), (P - 14, -9))]]
        tb += [strip(T(590, LEN - 30, -6, 400), T(590, LEN - 30, -11, 400), z0 + 46 + 40 * i, z0 + 52 + 40 * i, WHITE) for i in range(6)]
        tb += [on(rbox(-46, 40, -26, -8, z0 + 133, z0 + 145, 3, BLACK), 300), on(block(-60, -46, -24, -10, z0 + 132, z0 + 146, WHITE), 300), sweep(G["tline"](180, 720, -18, z0 + 139, 180), 3.5, BLACK, 5)]
    tb += [strip(T(6, 44, -8), T(6, 44, -30), a, b, FRAME), strip(T(704, 742, -36), T(704, 742, -62), a, b, WHITE), strip(T(914, 958, -36), T(914, 958, -44), a, b, ALU), strip(T(914, 922, -44), T(914, 922, -72), a, b, ALU)]
    tb += [strip(T(0, LEN, -7), T(0, LEN, -36), k * P + i - 4, k * P + i + 4, DEEP) for k in G["LANES"] for i in (-15, 15) if a - 1 <= k * P + i <= b + 1]
    return tb


def wall_red(a, b):
    """칸막이: 위가 둥근 굵은 빨간 테. 맨 바깥 둘은 더 높고 긴 구멍이 났다."""
    T, on, P, LEN, HALF = (G[k] for k in ("tpath", "on_tray", "PITCH", "LEN", "HALF")); out = []
    for k in G["LANES"]:
        z = k * P
        if not a - 1 <= z <= b + 1 or (z == b and b < HALF):
            continue
        end = abs(z) == HALF; h = 46 if end else 32; w = 13; z = z + (w - 6 if z == a and a > -HALF else 0)
        s = [(-w, -2), (-w, h - 9), (-w + 3, h - 3), (-w + 8, h), (w - 8, h), (w - 3, h - 3), (w, h - 9), (w, -2)]
        c = {y: T(0, LEN, y, 100) for y in {q[1] for q in s}}
        for i in ((0, 2), (1, 7), (6, 8)):
            q = s[i[0]:i[1]] if i != (1, 7) else s[1:7]
            out.append(toward(np.array([[(*p, z + d) for p in c[y]] for d, y in q]), DEEP, {(0, 2): (0, 0, -1), (1, 7): (1, 1, 0), (6, 8): (0, 0, 1)}[i]))
        for e in (0, LEN):
            q = np.array([(*T(e, e + 1, y)[0], z + d) for d, y in s]); n = np.cross(q[2] - q[0], q[-1] - q[0]); d = T(0, 10)[-1] - T(0, 10)[0] if e == 0 else T(LEN - 10, LEN)[0] - T(LEN - 10, LEN)[-1]
            q = q if n[:2] @ d < 0 else q[::-1]; n = np.cross(q[2] - q[0], q[-1] - q[0]); out.append(Raw(q, np.tile(n / np.linalg.norm(n), (len(q), 1)), DEEP, [(0, i, i + 1) for i in range(1, len(q) - 1)]))
        if end:
            sg = 1 if z > 0 else -1
            out += [on(rbox(-44, 44, 8, 26, *sorted((sg * (w - 1), sg * (w + 1.2))), 8, BLACK, "|Z"), s_, 0, z) for s_ in (240, 480, 720, 960)] + [on(join(rbox(-16, 16, 30, 44, *sorted((sg * w, sg * (w + 16))), 4, FRAME), drum(24, *sorted((sg * (w + 14), sg * (w + 26))), ORANGE, (0, 46, 0), n=22, c=5)), 905, 0, z)]
    return out


def crown():
    """맨 위 빨간 덧판: 칸마다 비스듬한 긴 구멍 넷, 둥근 모서리."""
    on, P, LEN = G["on_tray"], G["PITCH"], G["LEN"]; out = []
    p = S.box(-196, 6, 0, 6, -P / 2 + 3, P / 2 - 3).edges("|Y and <X").fillet(26)
    for k in range(4):
        p = p.cut(cq.Workplane("XZ").center(-100, (k - 1.5) * 62).slot2D(120, 24, 11).extrude(-20).translate((0, -5, 0)))
    p = cad(p, DEEP, 1.0, 0.5); lip = [rbox(-198, -188, 0, 20, -P / 2 + 26, P / 2 - 26, 4, DEEP), block(-60, 4, 0, 16, -P / 2 + 4, -P / 2 + 10, DEEP), block(-60, 4, 0, 16, P / 2 - 10, P / 2 - 4, DEEP)]
    return [on(join(p, *lip), LEN, 6, (k + 0.5) * P) for k in G["LANES"][:-1]]


def holders():
    """모판을 누르는 가는 철사: 칸마다 세로 셋, 위를 가로지르는 봉에서 칸마다 세모꼴로 선 철사."""
    T, on, P, HALF = (G[k] for k in ("tpath", "on_tray", "PITCH", "HALF")); out = []; at = lambda s, off, z: (*T(s, s + 1, off)[0], z)
    for i in G["LANES"][:-1]:
        z = i * P + P / 2; q = T(60, 560, 62, 90)
        out += [sweep(np.c_[q, np.full(len(q), z + k)], 4, STEEL, 6) for k in (-80, 0, 80)]
        out += [sweep(np.array([at(566, 66, z - 118), at(820, 74, z - 118), at(960, 96, z - 60), at(836, 76, z), at(960, 96, z + 60), at(820, 74, z + 118), at(566, 66, z + 118)]), 3.2, BLACK, 6)]
    out += [sweep(np.array([at(828, 80, -HALF - 20), at(828, 80, HALF + 20)]), 5, BLACK, 8)]
    out += [on(join(bar((0, 26, 0), (0, 84, 0), 20, 8, BLACK, (1, 0, 0)), rbox(-34, 12, 76, 90, -9, 9, 4, BLACK), bar((-26, 84, 0), (-78, 104, 0), 12, 8, BLACK, (0, 0, 1))), 828, 0, k * P) for k in G["LANES"] if abs(k) < S.N / 2 and int(k) % 2 == 0]
    return out


def windmill():
    """풍차 마커: 가운데 구멍이 난 테, 휜 살 셋, 비스듬히 꺾인 날개 여섯."""
    r = [ringed(118, 9, YELLOW, (0, 0, 0), (0, 1, 0), 44, 10), spin([(0, -14), (24, -14), (27, -8), (27, 8), (24, 14), (0, 14)], YELLOW, (0, 0, 0), (0, 1, 0), 20), spin([(0, -24), (12, -24), (12, 24), (0, 24)], STEEL, (0, 0, 0), (0, 1, 0), 12)]
    for k in range(3):
        a = math.radians(120 * k); r.append(ribbon([(math.cos(a + 0.55 * t) * (22 + 94 * t), 0, math.sin(a + 0.55 * t) * (22 + 94 * t)) for t in np.linspace(0, 1, 8)], 22, 9, YELLOW))
    for k in range(6):
        a = math.radians(60 * k + 20); d, t = np.array([math.cos(a), 0, math.sin(a)]), np.array([-math.sin(a), 0, math.cos(a)])
        r += [bar(d * 118, d * 158, 18, 9, YELLOW), ribbon([d * 156 - t * 34 + (0, -14, 0), d * 162 - t * 10 + (0, -3, 0), d * 166 + t * 14 + (0, 6, 0), d * 178 + t * 34 + (0, 12, 0)], 34, 7, YELLOW)]
    return r


# ══ 뒤로 보이는 조작부 받침 ═════════════════════════════════════════
def cowl():
    """핸들 기둥을 감싸는 검은 덮개: 조작패널 밑에서 바닥까지."""
    y = [FLOOR - 4, 900, 1010, 1108, 1180]; w = [150, 168, 196, 222, 236]; x = [24, 10, 0, 4, 22]
    g = np.array([[(xx - 34, yy, ww), (xx - 6, yy, ww - 8), (xx, yy, ww - 34), (xx + 6, yy, 0), (xx, yy, 34 - ww), (xx - 6, yy, 8 - ww), (xx - 34, yy, -ww)] for xx, yy, ww in zip(x, y, w)], float)
    side_ = [both(toward(np.array([[(-296, yy, ww + 20), (-150, yy, ww + 12), (xx - 34, yy, ww)] for xx, yy, ww in zip(x, y, w)], float), COAT, (0, 0, 1)))]
    return [toward(g, COAT, (1, 0, 0)), *side_, rbox(-2, 14, 1010, 1090, -60, 60, 8, FRAME, "|X"), *[block(12, 15, 1024 + 14 * k, 1029 + 14 * k, -46, 46, BLACK) for k in range(5)]]


def centre():
    """두 발 사이의 가운데 판: 빨간 매트를 깐 미션 덮개."""
    m = S.plate([(64, -98), (64, 98), (350, 98), (350, -98)], FLOOR - 14, FLOOR + 8, 4)
    return [cad(S.soft(m, ">Y", 4), DEEP), *[ribbon([(x, FLOOR + 8.5, -92), (x, FLOOR + 8.5, 92)], 7, 5, WINE) for x in np.arange(92, 340, 38)]]


def chassis():
    """본체 프레임: 코 밑의 관만 새 뼈대로 바꾼다."""
    return [*G["front"], both(*[r for i, r in enumerate(G["rail"]) if i != 5]), block(540, 580, 726, 760, -470, 470, FRAME), *bumper()]


def pieces(names=None):
    """{조각 이름: (모양을 만드는 함수, 놓는 자리 또는 None)}. yr8d.py의 put이 신모델을 놓을 때 같은 이름의 모양 대신 이것을 쓴다. names는 yr8d.py의 이름들."""
    global G
    G = names if names is not None else G
    from soup import put_at as at
    one = lambda *f: (lambda: [r for g in f for r in g()], None)
    side = lambda *f: (lambda: [both(*[r for g in f for r in g()])], None)
    two = lambda f: (f, [at(), at(mirror=True)])
    out = {"bonnet": one(bonnet), "panel": one(dash), "wheel_84": one(handle), "wheel_85": one(shaft), "column_86": one(column, cowl), "levers_92": one(shiftlever), "levers_97": one(handlever),
           "deck_74": (lambda: [both(*apron(), *grid_floor()), *hooks()], None), "deck_75": one(centre), "deck_76": side(pedestal), "frame": one(chassis), "seat_80": one(seat), "seat_81": one(rails), "seat_82": one(suspension),
           "trays_167": (tray, [at((PX + QX) / 2, y - 44, s * (PZ + 34), s < 0) for s in (1, -1) for y in SHELF]), "trays_164": one(trays), "antenna": one(antenna), "display": one(display), "mirror": one(mirror), "cmarker": one(cmarker), "smarker": one(smarker),
           "fwheel_63": (tyre, [at(0, 325, s * 610, s < 0) for s in (1, -1)]), "fwheel_232": (disc, [at(0, 325, s * 610, s < 0) for s in (1, -1)]), "rwheel": (rearwheel, [at(1200, 475, s * 615, s < 0) for s in (1, -1)]),
           "hopper_205": one(hopper), "blower_183": one(blower_drum), "blower_182": one(blower_motor), "tabletop_149": one(crown), "press_152": one(holders)}
    out.update({"sidestep_77": two(step6), "sidestep_79": two(grab6)} if SIX else {"sidestep_78": two(ladder), "sidestep_79": two(ladder_rail), "sidestep_77": two(ladder_foot)})
    panel = lambda n, f, kind: (lambda: [r for a, b, m in G["SIDES"] if m[kind] == n for r in f(a, b)], None)
    out.update({f"table_{n}": panel(n, bed, "plate") for n in (131, 141)}, **{f"table_{n}": panel(n, wall_red, "whole") for n in (130, 140)})
    out["marker_172"] = (lambda: [both(join(*windmill()).turn((0, 0, 1), 22).turn((1, 0, 0), 14).move(1694, 1446, G["MZ"] + 82))], None)
    return out
