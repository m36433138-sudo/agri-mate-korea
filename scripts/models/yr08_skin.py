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

WHITE, RED, WINE = (0.90, 0.905, 0.90), (0.66, 0.035, 0.075), (0.56, 0.04, 0.115)
NAVY, BLACK, COAT, FRAME = (0.175, 0.195, 0.225), (0.085, 0.09, 0.10), (0.13, 0.135, 0.15), (0.20, 0.21, 0.24)
CHROME, STEEL, GREY, ALU = (0.78, 0.785, 0.79), (0.68, 0.70, 0.73), (0.74, 0.76, 0.77), (0.80, 0.81, 0.79)
LED, SMOKE, ORANGE, GOLD = (0.95, 0.96, 0.97), (0.27, 0.30, 0.29), (0.93, 0.48, 0.10), (0.80, 0.70, 0.42)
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
        shape, u, v = u.shape, u.ravel(), v.ravel()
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
    i, j = len(t) // 2, len(s) // 2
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
FRONT = [(2.46, 1.03), (2.59, 1.6), (2.77, 2.18), (2.93, 2.73), (3.04, 3.27), (3.17, 3.81), (3.35, 4.12), (3.6, 4.28), (4.3, 4.14), (6.3, 4.07), (8.2, 3.98), (8.36, 3.75), (8.12, 2.14), (7.62, 0.95), (7.2, 0.36), (6.6, 0.03), (5.6, 0.03), (4.6, 0.03), (3.3, 0.05), (2.88, 0.5), (2.46, 1.03)]      # 흰 테의 바깥
MOUTH = [(3.46, 1.01), (3.55, 1.47), (3.68, 2.0), (3.79, 2.55), (3.93, 2.98), (4.1, 3.12), (4.4, 3.2), (5.0, 3.23), (5.8, 3.24), (6.8, 3.22), (7.72, 3.15), (7.68, 2.9), (7.3, 1.95), (6.85, 0.92), (6.6, 0.55), (6.2, 0.33), (5.4, 0.29), (4.7, 0.28), (3.86, 0.30), (3.62, 0.66), (3.46, 1.01)]     # 바람구멍


def lamp():
    """헤드램프: 검은 통 속에 계단진 반사판과 LED 셋, 아래쪽을 따라가는 주간등."""
    hi = [(1.36, 2.47), (1.55, 2.72), (1.82, 3.27), (2.05, 3.8), (2.28, 4.2), (2.5, 4.38), (2.74, 4.40)]
    lo = [(1.38, 2.43), (1.75, 2.50), (2.39, 2.77), (2.62, 3.28), (2.72, 3.89), (2.76, 4.2), (2.78, 4.36)]
    mix = lambda k: [tuple(np.array(a) * (1 - k) + np.array(b) * k) for a, b in zip(hi, lo)]
    out = [sheet(HOOD, hi, lo, BLACK, 0.0, 26, 8, across=[(0, 2), (0.06, 1), (0.1, -20), (0.5, -26), (0.9, -20), (0.94, 1), (1, 2)], roll="")]
    face = lambda u, v: 7.0 * ((u * 9.0 + v * 2.0) % 1.0) - 3.0
    out += [sheet(HOOD, mix(0.12), mix(0.50), CHROME, -15, 44, 5, lift=face, roll=""), sheet(HOOD, mix(0.50), mix(0.86), CHROME, -11, 44, 5, lift=lambda u, v: 6.0 * ((u * 8.0 - v * 2.6) % 1.0) - 3.0, roll="")]
    out.append(sheet(HOOD, mix(0.86), mix(0.945), LED, -3, 24, 3, deep=5, gap=0.004))
    for (u, v), r in (((2.02, 2.95), 17), ((2.25, 3.38), 19), ((2.46, 3.86), 17)):
        c, n = HOOD.at(u, v), HOOD.normal(u, v)
        n = n * 0.55 + np.array([-0.45, -0.05, 0.05])      # 등은 앞을 본다
        out.append(both(spin([(r + 4, -22), (r + 4, 2), (r, 3), (r - 3, -4), (r - 7, -10), (0, -12)], CHROME, c - n * 8, n, 22), spin([(0, 0), (r * 0.5, -1), (r * 0.42, 3), (0, 5)][::-1], LED, c - n * 17, n, 16, True)))
    return out


def bonnet():
    keep = lambda q, k0, k1: q[k0:k1]
    out = [surf(HOOD.put(*np.meshgrid(np.linspace(-10.7, 10.7, 70), np.linspace(0, 7.6, 30)), -13.0), lambda i, j: BLACK)]
    rise = lambda u, v: 4.5 * np.clip((v - 2.7) / 0.9, 0, 1) ** 2 * (3 - 2 * np.clip((v - 2.7) / 0.9, 0, 1)) + 3.0 * np.clip((v - 6.30) / 0.16, 0, 1)
    spine = [(0, v) for _, v in RIDGE]
    out += [sheet(HOOD, spine, [(u - 0.05, v) for u, v in RIDGE], RED, 1.5, 54, 8, roll="se", gap=0.0, lift=rise), sheet(HOOD, [(u - 0.05, v) for u, v in RIDGE], RIDGE, RED, 1.5, 54, 2, roll="se", gap=0.0, across=[(0, 0), (1, 0)], lift=lambda u, v: 0 * u + rise(u, v) * np.linspace(1, 0, len(u))[:, None] + (3.0 * np.clip((v - 6.30) / 0.16, 0, 1)) * np.linspace(0, 1, len(u))[:, None]),
            sheet(HOOD, RIDGE, EDGE, RED, 1.5, 70, 24, roll="bse", gap=0.0, lift=lambda u, v: 3.0 * np.clip((v - 6.30) / 0.16, 0, 1) * np.clip((3.2 - u) / 0.5, 0, 1))]
    out.append(sheet(HOOD, [(0, 0.02), (1.96, 0.02)], [(0, 1.0), (0.87, 1.0)], RED, 1.5, 24, 10, roll="be", gap=0.0))
    out.append(sheet(HOOD, [(0.93, 1.05), (1.0, 1.5), (1.12, 1.92), (1.32, 2.36), (1.80, 2.43), (2.45, 2.69), (2.70, 3.25), (2.80, 3.85), (2.86, 4.35), (3.0, 4.93), (4.4, 4.90), (8.42, 4.64)],
                     [(2.40, 1.05), (2.52, 1.55), (2.65, 2.0), (2.75, 2.35), (2.82, 2.6), (2.90, 2.9), (2.98, 3.3), (3.11, 3.8), (3.28, 4.16), (3.56, 4.35), (4.4, 4.21), (8.42, 4.05)], NAVY, 0, 60, 12, gap=0.0))
    out.append(sheet(HOOD, [(2.03, 0.02), (3.2, 0.02)], [(0.94, 0.985), (2.4, 0.985)], BLACK, 0, 16, 10, gap=0.0))
    out.append(sheet(HOOD, [(6.75, 0.03), (7.3, 0.36), (7.72, 0.95), (8.22, 2.15), (8.47, 3.75), (8.5, 4.64)], [(10.6, 0.03), (10.6, 0.36), (10.6, 0.95), (10.6, 2.15), (10.6, 3.75), (10.6, 4.64)], NAVY, 0, 26, 10))
    out.append(sheet(HOOD, FRONT, MOUTH, WHITE, 0, 110, 9, roll="", across=[(0, -8), (0.02, 2), (0.06, 6.5), (0.13, 9), (0.45, 11), (0.72, 10), (0.80, 6), (1, -15)]))
    q = [(3.78, 0.30), (3.56, 0.66), (3.40, 1.0), (3.49, 1.47), (3.62, 2.0), (3.74, 2.55), (3.88, 3.0), (4.36, 3.24)], [(6.26, 0.33), (6.70, 0.66), (6.95, 1.0), (7.15, 1.47), (7.38, 2.0), (7.62, 2.55), (7.76, 3.0), (7.78, 3.18)]
    out.append(sheet(HOOD, *q, (0.10, 0.115, 0.11), -17, 16, 8, roll=""))
    out.append(lattice(HOOD, q[0] + q[1][::-1], -10, SMOKE))
    return out + lamp()
