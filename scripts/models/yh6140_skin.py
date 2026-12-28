"""YH6140 전체 모형(combine.py 6140)의 겉모습: 판금 덮개, 캐빈 앞, 분초판, 크롤러, 배출구.

combine.py가 다 그린 뒤 6140일 때만 dress()를 불러 조각을 이름 그대로 두고 모양만 바꾼다. 다른 콤바인은 이 파일을 쓰지 않는다.
모양은 제품 사진과 카탈로그를 보고 비율로 맞췄다. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다. 상표는 그리지 않는다.

panel()이 바탕이다: 윤곽 하나를 가장자리가 둥글게 말린 얇은 판금으로 만든다(볼록한 정도와 접힌 면은 높이 함수로 준다).
판과 판 사이는 4~6 mm 띄우고 뒤에 어두운 바탕을 두어 틈이 틈으로 보이게 한다.
"""
import math

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial import Delaunay

from kit import *  # noqa: F403

WINE, WINED = (0.52, 0.016, 0.062), (0.40, 0.014, 0.05)            # 제품 사진의 깊은 와인색
MILK, MILKD = (0.872, 0.878, 0.874), (0.835, 0.84, 0.835)
HORN, HORNE = (0.800, 0.803, 0.797), (0.50, 0.505, 0.51)                                        # 분초판의 흰 플라스틱
SATIN, COAL = (0.135, 0.14, 0.15), (0.115, 0.12, 0.13)             # 무광 검은 판, 틈으로 보이는 어두운 바탕
NET, NETD = (0.19, 0.195, 0.205), (0.145, 0.15, 0.16)              # 회전스크린과 창의 망
SMOKE = (0.168, 0.176, 0.19)
TANK = (0.87, 0.876, 0.872)
CHROME, LENS = (0.77, 0.785, 0.79), (0.90, 0.93, 0.97)
R0, L0 = -1080.0, 40.0                                             # 캐빈의 오른쪽 · 왼쪽 벽 (combine.py와 같다)
X, Y, Z = np.eye(3)
norm = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# ══ 판금 ═══════════════════════════════════════════════════════════
def fil(points, r, k=5):
    """닫힌 윤곽의 모서리를 둥글린다. r은 하나거나 모서리마다."""
    p = [np.asarray(q, float) for q in points]
    r = [r] * len(p) if np.isscalar(r) else list(r)
    out = []
    for i, b in enumerate(p):
        u, v = p[i - 1] - b, p[(i + 1) % len(p)] - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        ang = math.acos(max(-1, min(1, float(u @ v))))
        if r[i] <= 0 or ang > math.pi - 0.03:
            out.append(b)
            continue
        d = min(r[i] / math.tan(ang / 2), lu * 0.48, lv * 0.48)
        o = b + (u + v) / np.linalg.norm(u + v) * d / math.cos(ang / 2)
        s, e = b + u * d - o, b + v * d - o
        a0 = math.atan2(s[1], s[0])
        da = (math.atan2(e[1], e[0]) - a0 + math.pi) % (2 * math.pi) - math.pi
        m = max(2, min(k, math.ceil(abs(da) / 0.28)))
        out += [o + np.linalg.norm(s) * np.array((math.cos(a0 + da * j / m), math.sin(a0 + da * j / m))) for j in range(m + 1)]
    return np.array(out)


def path(points, n=30, closed=False):
    """점들을 부드럽게 지나는 2차원 길."""
    return curve([(*q, 0) for q in points], n)[:, :2]


def dense(p, step):
    p, out = np.asarray(p, float), []
    for a, b in zip(p, np.roll(p, -1, 0)):
        m = max(1, math.ceil(np.linalg.norm(b - a) / step))
        out += [a + (b - a) * i / m for i in range(m)]
    return np.array(out)


def ccw(p):
    p = np.asarray(p, float)
    return p if np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]) > 0 else p[::-1]


def within(q, poly):
    a, b = poly, np.roll(poly, -1, 0)
    y = q[:, None, 1]
    hit = (a[:, 1] > y) != (b[:, 1] > y)
    with np.errstate(divide="ignore", invalid="ignore"):
        x = a[:, 0] + (y - a[:, 1]) * (b[:, 0] - a[:, 0]) / (b[:, 1] - a[:, 1])
    return (hit & (q[:, None, 0] < x)).sum(1) % 2 == 1


def far(q, rings):
    """윤곽까지의 거리."""
    best = np.full(len(q), 1e9)
    for p in rings:
        a, e = p, np.roll(p, -1, 0) - p
        t = np.clip(((q[:, None] - a) * e).sum(-1) / np.maximum((e * e).sum(-1), 1e-9), 0, 1)
        best = np.minimum(best, np.linalg.norm(q[:, None] - a - e * t[..., None], axis=-1).min(1))
    return best


SIDE_L, SIDE_R = ((0, 0, 0), X, Y, Z), ((0, 0, 0), X, Y, -Z)        # 왼쪽 옆면(+z를 본다), 오른쪽 옆면


def panel(out, high=0.0, r=12.0, skirt=30.0, color=MILK, holes=(), grid=130.0, frame=SIDE_L, folds=(), back=False, seg=None):
    """윤곽(u, v) 안을 채운 판금. high는 높이(수나 (n,2)→n 함수), r은 말린 가장자리의 반지름, skirt는 뒤로 접힌 깊이.
    윤곽 모서리의 반지름은 0(각진 모서리)이거나 r보다 커야 말린 가장자리가 겹치지 않는다. seg는 가장자리 점 간격(판 폭보다 짧게).
    folds는 꺾이는 선 [(a, b)]: 그 양옆에 점을 넣어 꺾임이 흐려지지 않게 한다. back이면 뒷면도 넣는다."""
    hz = high if callable(high) else (lambda q: np.full(len(q), float(high)))
    rings = [dense(ccw(out), seg or grid)] + [dense(ccw(h)[::-1], seg or grid) for h in holes]
    M = np.array([np.asarray(a, float) for a in frame[1:]]); o = np.asarray(frame[0], float)
    right = np.linalg.det(M) > 0
    ks = (0.0, 0.3, 1.0) if r > 5 else (0.0, 1.0) if r else (1.0,)

    def lift(P, k, I):                                              # 점의 높이와 법선: k는 가장자리에서 들어온 비율
        c = 1 - k
        t = math.sqrt(max(1 - c * c, 0))
        e = 0.5
        g = norm(np.c_[-(hz(P + (e, 0)) - hz(P - (e, 0))) / (2 * e), -(hz(P + (0, e)) - hz(P - (0, e))) / (2 * e), np.ones(len(P))])
        return np.c_[P, hz(P) - r * (1 - t)], norm(g * t + np.c_[-I, np.zeros(len(P))] * c)

    parts, last = [], []
    add = lambda p, n, t: parts.append(Raw(o + p @ M, n @ M, color, t if right else t[:, ::-1]))
    for p in rings:
        d0, d1 = norm(p - np.roll(p, 1, 0)), norm(np.roll(p, -1, 0) - p)
        n0, n1 = np.c_[-d0[:, 1], d0[:, 0]], np.c_[-d1[:, 1], d1[:, 0]]
        m, inw = (n0 + n1) / np.maximum(1 + (n0 * n1).sum(1), 0.4)[:, None], norm(n0 + n1)
        k = len(p)
        j = np.arange(k); j1 = (j + 1) % k
        row = [lift(p + m * r * f, f, inw) for f in ks]
        if skirt:
            q, side_n = row[0][0], np.c_[-inw, np.zeros(k)]
            row = [(q - (0, 0, skirt), side_n), (q, side_n)] + row[1:]
        for (p0, a0), (p1, a1) in zip(row, row[1:]):
            add(np.vstack([p0, p1]), np.vstack([a0, a1]), np.vstack([np.c_[j, j1, j1 + k], np.c_[j, j1 + k, j + k]]))
            if back:
                parts.append(Raw(parts[-1].p - parts[-1].n * 2.5, -parts[-1].n, color, parts[-1].t[:, ::-1]))
        last.append(p + m * r)
    lo, hi = rings[0].min(0), rings[0].max(0)
    gx, gy = (np.linspace(a, b, max(2, math.ceil((b - a) / grid) + 1)) for a, b in zip(lo, hi))
    q = np.array([(x + (gx[1] - gx[0]) * 0.5 * (i % 2), y) for i, y in enumerate(gy) for x in gx])
    for a, b in folds:
        a, b = np.asarray(a, float), np.asarray(b, float)
        e_ = np.clip(((q - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        q = q[np.linalg.norm(q - a - e_[:, None] * (b - a), axis=1) > 38]
        t = (b - a) / np.linalg.norm(b - a)
        s = np.linspace(0, 1, max(2, math.ceil(np.linalg.norm(b - a) / 48) + 1))[:, None]
        q = np.vstack([q] + [a + (b - a) * s + np.array((-t[1], t[0])) * e for e in (-5, 5)])
    ok = within(q, last[0]) & (far(q, last) > min(grid * 0.3, 14))
    for p in last[1:]:
        ok &= ~within(q, p)
    P = np.vstack(last + [q[ok]])
    T = Delaunay(P, qhull_options="Qbb Qc Qz").simplices
    g = P[T].mean(1)
    ok = within(g, last[0])
    for p in last[1:]:
        ok &= ~within(g, p)
    T = T[ok]
    v = P[T]
    area = (v[:, 1, 0] - v[:, 0, 0]) * (v[:, 2, 1] - v[:, 0, 1]) - (v[:, 1, 1] - v[:, 0, 1]) * (v[:, 2, 0] - v[:, 0, 0])
    T, area = T[np.abs(area) > 1e-2], area[np.abs(area) > 1e-2]
    w, n = lift(P, 1.0, np.zeros((len(P), 2)))
    add(w, n, np.where((area > 0)[:, None], T, T[:, ::-1]))
    if back:
        parts.append(Raw(parts[-1].p - parts[-1].n * 2.5, -parts[-1].n, color, parts[-1].t[:, ::-1]))
    return join(parts)


def hull(rows, color, mid=None, ends=(True, True), fold=(), closed=False):
    """줄지은 점들을 이은 면: 바깥(mid에서 먼 쪽)이 앞면. fold는 칸 방향으로 날카롭게 꺾이는 자리."""
    g = np.asarray(rows, float)
    if closed:
        g = np.concatenate([g, g[:, :1]], 1)
    cuts = [0, *sorted(fold), g.shape[1] - 1]
    s = join([surf(g[:, a:b + 1], lambda i, j: color) for a, b in zip(cuts, cuts[1:]) if b > a])
    mid = g.reshape(-1, 3).mean(0) if mid is None else np.asarray(mid, float)
    v = s.p[s.t]
    fn = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    if (fn * (v.mean(1) - mid)).sum() < 0:
        s = Raw(s.p, -s.n, s.c, s.t[:, ::-1])
    out = [s]
    for on, r, other in ((ends[0], g[0], g[1]), (ends[1], g[-1], g[-2])):
        if on:
            out.append(cap(r[:-1] if closed else r, r.mean(0) - other.mean(0), color))
    return join(out)


def cap(p, to, color):
    """평평한 다각형 하나 (to 쪽을 본다). 오목해도 된다."""
    p = np.asarray(p, float)
    c = p.mean(0)
    n = np.cross(p - c, np.roll(p, -1, 0) - c).sum(0)
    n = n / np.linalg.norm(n)
    n = n if n @ to > 0 else -n
    u = np.cross(n, Y if abs(n[1]) < 0.9 else X); u /= np.linalg.norm(u)
    v = np.cross(n, u)
    q = np.c_[(p - c) @ u, (p - c) @ v]
    d = np.linalg.norm(q - np.roll(q, 1, 0), axis=1) > 1e-3
    q = dense(ccw(q[d]), 60)
    t = Delaunay(q, qhull_options="Qbb Qc Qz Q12").simplices
    t = t[within(q[t].mean(1), q)]
    e = q[t]
    a, b = e[:, 1] - e[:, 0], e[:, 2] - e[:, 0]
    f = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
    t, f = t[np.abs(f) > 1e-2], f[np.abs(f) > 1e-2]
    return Raw(c + q[:, :1] * u + q[:, 1:] * v, np.tile(n, (len(q), 1)), color, np.where((f > 0)[:, None], t, t[:, ::-1]))


def label(o, u, v, w, h, color, t=1.6, r=4):
    """붙인 딱지."""
    u, v = norm(np.asarray(u, float)), norm(np.asarray(v, float))
    n, t = np.cross(u, v), max(t, 2.2)                              # 앱에 넣으며 면을 줄여도 판에 잠기지 않을 두께
    return panel(fil([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], r, 3), 0, 0, t, color, frame=(np.asarray(o, float) + n * t, u, v, n), grid=1e4)


def oval(a, b, n=28, c=(0, 0), p=2.0):
    t = np.arange(n) * 2 * math.pi / n
    f = lambda x: np.sign(x) * np.abs(x) ** (2 / p)
    return np.c_[c[0] + a * f(np.cos(t)), c[1] + b * f(np.sin(t))]


def dish(o, u, v, n, rows, color, m=28, p=2.0, ends=(False, True)):
    """타원 접시: rows는 (가로 반지름, 세로 반지름, n 쪽 높이)."""
    o, u, v, n = (np.asarray(k, float) for k in (o, u, v, n))
    ring = oval(1, 1, m, p=p)
    g = [o + ring[:, :1] * u * a + ring[:, 1:] * v * b + n * h for a, b, h in rows]
    g = np.array([[*r, r[0]] for r in g])
    s = surf(g, lambda i, j: color)
    f = np.cross(s.p[s.t[:, 1]] - s.p[s.t[:, 0]], s.p[s.t[:, 2]] - s.p[s.t[:, 0]])
    return s, (f * n).sum()


def bowl(o, u, v, n, rows, color, m=28, p=2.0):
    """n을 앞으로 보는 접시(전조등 속): 앞면이 n 쪽."""
    s, up = dish(o, u, v, n, rows, color, m, p)
    return s if up > 0 else Raw(s.p, -s.n, s.c, s.t[:, ::-1])


def ring_(o, u, v, n, a, b, w, h, color, m=28, p=2.0):
    """둥근 테: 안팎 벽과 앞면."""
    s, _ = dish(o, u, v, n, [(a, b, 0), (a, b, h * 0.7), (a - w * 0.25, b - w * 0.25, h), (a - w * 0.8, b - w * 0.8, h), (a - w, b - w, h * 0.7), (a - w, b - w, -h * 0.6)], color, m, p)
    f = np.cross(s.p[s.t[:, 1]] - s.p[s.t[:, 0]], s.p[s.t[:, 2]] - s.p[s.t[:, 0]])
    k = len(s.t) // 5                                               # 셋째 띠가 앞면
    return s if (f[2 * k:3 * k] @ np.asarray(n, float)).sum() > 0 else Raw(s.p, -s.n, s.c, s.t[:, ::-1])


def lamp_led(o, u, v, n, a, b, dots=((0, 0),), color=LENS, rim=SATIN):
    """LED 작업등: 검은 테, 은색 반사판, 알마다 볼록한 렌즈."""
    o, u, v, n = (np.asarray(k, float) for k in (o, u, v, n))
    out = [ring_(o, u, v, n, a, b, a * 0.13, 12, rim), bowl(o, u, v, n, [(a * 0.9, b * 0.9, 2), (a * 0.72, b * 0.72, -16), (0.1, 0.1, -20)], CHROME)]
    k = min(a, b) * 0.27
    for x, y in dots:
        c = o + u * x * a + v * y * b - n * 13
        out.append(bowl(c, u * k, v * k, n, [(1, 1, 0), (0.86, 0.86, k * 0.45), (0.5, 0.5, k * 0.75), (0.02, 0.02, k * 0.85)], color, 10))
    return out


# ══ 예취부 덮개 ══════════════════════════════════════════════════════
FOOT, LEAN = np.array((-560.0, 200.0)), math.radians(60)            # yh6115.py의 픽업케이스 자리
SU, NU = np.array((math.cos(LEAN), math.sin(LEAN), 0)), np.array((-math.sin(LEAN), math.cos(LEAN), 0))
L = lambda s, n, z=0.0: np.array((*FOOT, 0)) + SU * s + NU * n + Z * z
AX = L(1200, -92)
SLOPED = lambda z: (L(0, 0, z), SU, Z, NU)                           # 픽업케이스 앞면에 눕힌 판: u 위로, v 왼쪽, 높이는 앞으로


def pickcover(z):
    """픽업케이스 덮개 하나: 아래가 둥근 넓은 앞면, 위쪽 이음매, 맨 위 왼 모서리의 접힌 면과 손잡이 나사."""
    w, n0 = 96.0, 52.0
    crown = lambda q: n0 - 6.5 * (q[:, 1] / w) ** 2 - np.maximum(0, 60 - q[:, 0]) ** 2 * 0.0011
    fr = SLOPED(z)
    out = [panel(fil([(-78, -w), (872, -w), (872, w), (-78, w)], [74, 0, 0, 74], 7), crown, 15, 78, WINE, frame=fr, grid=100, seg=105),
           panel(fil([(877, -w), (946, -w), (946, w), (877, w)], 0), lambda q: n0 - 6.5 * (q[:, 1] / w) ** 2, 8, 66, WINE, frame=fr, grid=60, seg=60)]
    # 위 토막: -z 쪽 모서리가 위로 갈수록 넓게 접혀 들어간다
    f0, f1 = (985, -w + 6), (1132, -w + 66)
    nx = norm(np.array([f0[1] - f1[1], f1[0] - f0[0]], float))
    bev = lambda q: n0 - 2 - 4 * (q[:, 1] / w) ** 2 + np.minimum(0, (q - f0) @ nx) * 0.62
    out.append(panel(fil([(950, -w + 3), (1132, -w + 3), (1132, w - 3), (950, w - 3)], 0), bev, 12, 66, WINE, frame=fr, grid=60, seg=70, folds=[(f0, f1)]))
    k = L(1052, n0 - 3, z + 14)                                     # 빨간 나비 손잡이
    out += [spin([(21, 0), (21, 4), (13, 7), (12, 17), (7, 21), (0, 22)], WINE, k, NU, 14, True), bar(k + NU * 15 - SU * 26 + Z * 8, k + NU * 15 + SU * 26 - Z * 8, 9, 15, WINED, NU)]
    k = L(62, n0 - 3, z + 58)                                       # 아래 걸쇠
    out += [bar(k - Z * 20 + NU * 4, k + Z * 20 + NU * 4, 24, 8, WINE, NU), sweep([k - Z * 16 + NU * 11 + SU * 5, k + Z * 17 + NU * 13 - SU * 5], 5, WINED, 8)]
    # 틈 뒤의 어두운 바탕
    b = np.array([L(s, n, z + e) for s, n in ((-40, -34), (-40, 34), (1128, 34), (1128, -34)) for e in (-w + 7, w - 7)])
    out.append(cage([b[0], b[1], b[3], b[2]], b[6] - b[0], COAL))
    return out


def round_solid(section, zs, color, r=12):
    """(x, y) 단면을 z로 민 덩어리: 양 끝 모서리가 둥글다."""
    p = ccw(section)
    d0, d1 = norm(p - np.roll(p, 1, 0)), norm(np.roll(p, -1, 0) - p)
    n = norm(np.c_[-d0[:, 1], d0[:, 0]] + np.c_[-d1[:, 1], d1[:, 0]])
    z0, z1 = min(zs), max(zs)
    rows = []
    for z, k in ((z0, 1), (z0 + r * 0.29, 0.29), (z0 + r, 0), *[(z, 0) for z in sorted(zs)[1:-1]], (z1 - r, 0), (z1 - r * 0.29, 0.29), (z1, 1)):
        q = p + n * r * k
        rows.append(np.c_[q, np.full(len(q), z)])
    return hull(rows, color, closed=True)


def topcover():
    """앞 위를 가로지르는 넓은 빨간 덮개: 픽업케이스를 따라 누운 앞면, 꺾인 윗면, 뒤로 내려가는 면."""
    at = lambda s, n: tuple(L(s, n)[:2])
    sec = fil([at(1108, 14), at(1108, 64), at(1138, 73), at(1172, 77), at(1204, 76), at(1236, 70), (62, 1352), (150, 1346), (206, 1296), (200, 1262), (120, 1240)], [2, 12, 0, 0, 0, 24, 26, 40, 10, 2, 2], 5)
    out = [round_solid(sec, (-1012, 1012), WINE, 13)]
    a, b = L(1112, 63), L(1112, 63)                                  # 아랫단의 접힌 띠
    out.append(bar(a + Z * -1000 + NU * 1, b + Z * 1000 + NU * 1, 12, 6, WINED, NU))
    return out


def sidecover(s):
    """옆 덮개: 앞 모서리가 픽업케이스를 따라 눕고 뒤가 곧은 큰 판, 아래에 불룩한 기어박스 덮개."""
    side_ = SIDE_L if s > 0 else SIDE_R
    f = lambda k, n=44: tuple(L(k, n)[:2])
    out = [panel(fil([f(1102, 60), f(120), (-420, 215), (150, 215), (186, 260), (186, 1236), (60, 1236)], [0, 30, 20, 20, 20, 0, 0]), lambda q: 1012 - np.maximum(0, 90 - (q[:, 0] - (L(0, 44)[0] + (q[:, 1] - L(0, 44)[1]) * 0.577)) * 0.866) ** 2 * 0.0022, 16, 40, WINE, frame=side_, grid=150, seg=180, back=True)]
    # 기어박스 덮개: 앞 · 위가 비스듬히 깎인 상자
    B = [(-516, 204), (-470, 420), (-392, 486), (-140, 548), (100, 506), (138, 440), (138, 200), (62, 108), (-460, 108)]
    O = [(-404, 202), (-338, 372), (-296, 418), (-140, 446), (88, 420), (122, 396), (122, 206), (54, 122), (-392, 122)]
    out.append(frustum(B, O, s * 1006, s * 1124, WINE, 16))
    o = np.array((-170, 236, s * 1124.4))
    u = X * s                                                        # 바깥에서 보아 바로 읽히게
    out += [label(o, u, Y, 128, 48, YELLOW), label(o + u * 40 + Z * s * 1.4, u, Y, 40, 40, (0.93, 0.93, 0.90), 1), label(o + u * -42 + Z * s * 1.4, u, Y, 30, 30, AMBER, 1),
            *[bar(o + (dx, 120 + dy, 1), o + (dx, 120 + dy, 1 + s * 4), 74, 9, COAL, Y) for dx, dy in ((-10, 0), (-10, 22))]]
    return out


def frustum(low, high_, z0, z1, color, r=14, e=7.0):
    """밑 윤곽에서 위 윤곽으로 비스듬히 올라간 상자 (판금 덮개의 불룩한 곳): 모서리는 e만큼 둥글다."""
    B, O = filn(low, r), filn(high_, r)
    s = 1 if z1 > z0 else -1
    k = e / abs(z1 - z0)
    c = O.mean(0)
    inn = lambda d: O + norm(c - O) * d
    q = lambda p, z: np.c_[p, np.full(len(p), z)]
    rows = [q(B, z0), q(B + (O - B) * (1 - k * 1.4), z1 - s * e * 1.4), q(B + (O - B) * (1 - k * 0.3), z1 - s * e * 0.35), q(inn(e * 0.9), z1)]
    return hull(rows, color, closed=True, ends=(False, True))


def filn(points, r, m=3):
    """모서리마다 점 수가 같은 둥근 윤곽 (두 윤곽을 이을 때)."""
    p, out = [np.asarray(q, float) for q in points], []
    for i, b in enumerate(p):
        u, v = p[i - 1] - b, p[(i + 1) % len(p)] - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        d = min(r, lu * 0.45, lv * 0.45)
        s, e = b + u / lu * d, b + v / lv * d
        out += [(1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e for t in np.linspace(0, 1, m + 1)]
    return np.array(out)


def headlights(s):
    """예취부 옆 위 모서리의 둥근 등 둘: 위는 방향등과 후진 표시, 아래는 흰 작업등. 앞을 본다."""
    out = []
    for y, red in ((1192, True), (1066, False)):
        o = np.array((112, y, s * 1076.0))
        out += [spin([(58, 0), (60, 14), (58, 40), (46, 78), (24, 98), (0, 102)], SATIN, o, X, 22, True), ring_(o, Z, Y, -X, 61, 61, 9, 13, SATIN, 26), bowl(o, Z, Y, -X, [(54, 54, 2), (44, 44, -14), (0.1, 0.1, -18)], CHROME, 24)]
        if red:
            out += [bowl(o + (0, 0, s * 0), Z, Y, -X, [(50, 50, -2), (44, 44, 7), (26, 26, 12), (0.1, 0.1, 13)], (0.62, 0.03, 0.05), 22), bowl(o + (-9, -14, -s * 12), Z, Y, -X, [(27, 27, -2), (22, 22, 8), (0.1, 0.1, 11)], LENS, 18)]
        else:
            out += [bowl(o + (4, 17 * math.sin(t), 17 * math.cos(t)), Z, Y, -X, [(15, 15, 0), (12, 12, 7), (0.1, 0.1, 10)], LENS, 12) for t in np.arange(5) * 2 * math.pi / 5 + 0.3]
        out += [bar(o + (60, 0, 0), (o[0] + 62, y - 6, s * 1004), 26, 30, SATIN)]
    return out


def dustcover():
    """왼쪽 앞의 먼지 막는 덮개(짙은 투명 플라스틱): 위가 평평하고 바깥으로 비스듬히 내려온다."""
    q = [[(196, 1300, 1000), (196, 1300, 70)], [(222, 1352, 1000), (222, 1352, 70)], [(330, 1470, 760), (318, 1500, 70)], [(420, 1500, 700), (410, 1524, 70)], [(640, 1486, 690), (640, 1510, 70)]]
    top = hull([[np.asarray(a) + (np.asarray(b) - a) * t for t in np.linspace(0, 1, 7)] for a, b in q], SMOKE, (400, 900, 400), (False, False))
    e = [np.array(a, float) for a, _ in q]
    lowe = [np.array((p[0], 1290 + (p[0] - 196) * 0.0, 1000.0 - max(0, p[0] - 420) * 0.2)) for p in e]
    sl = hull([[a + (b - a) * t for t in np.linspace(0, 1, 5)] for a, b in zip(e[1:], lowe[1:])], SMOKE, (400, 900, 400), (False, False))
    out = [top, sl]
    for a, b in q[1:4]:
        out.append(sweep([np.asarray(a, float) + (0, 1, 0), np.asarray(b, float) + (0, 1, 0)], 5, SATIN, 6))
    out += [sweep([p + (0, 1, 0) for p in e], 7, SATIN, 6), bar((206, 1304, 1000), (206, 1304, 70), 26, 10, GREY), *[hexbolt((206, 1309, z), Y, 8, 6, STEEL) for z in (120, 400, 680, 950)]]
    return out


# ══ 분초판 ═════════════════════════════════════════════════════════
def spear(z, rows, color=HORN, n=9, thick=7.0, slot=True):
    """창 모양 분초판: rows는 (앞뒤 x, 등 높이 y, 반폭, 가장자리가 처진 깊이). 위가 넓고 둥글며 앞으로 길게 뾰족해진다."""
    r = np.asarray(rows, float)
    t = np.linspace(0, len(r) - 1, (len(r) - 1) * 3 + 1)
    q = np.array([[catmull(r[:, k], a) for k in range(4)] for a in t])
    q[:, 2] = np.maximum(q[:, 2], 1.2)
    c = q[:, :2]
    d = norm(np.gradient(c, axis=0)); up = np.c_[-d[:, 1], d[:, 0]]
    up = np.where(up[:, 1:] > 0, up, -up)
    g, lowg = [], []
    for (x, y, w, h), m in zip(q, up):
        u = np.sin(np.linspace(-1, 1, n) * math.pi / 2)
        f = np.abs(u) ** 2.2
        g.append([(x - m[0] * h * k, y - m[1] * h * k, z + w * v) for v, k in zip(u, f)])
        lowg.append([(x - m[0] * (h * k + thick * (0.3 if abs(v) > 0.99 else 1)), y - m[1] * (h * k + thick * (0.3 if abs(v) > 0.99 else 1)), z + w * v * (0.985)) for v, k in zip(u, f)])
    g, lowg = np.array(g), np.array(lowg)
    ref = g.reshape(-1, 3).mean(0) + (260, -260, 0)
    out = [hull(g, color, ref, (False, False))]
    under = hull(lowg, HORNE, ref, (False, False)); under = Raw(under.p, -under.n, under.c, under.t[:, ::-1])
    rim_ = np.concatenate([g[:, 0], g[-1], g[::-1, -1]]); rl = np.concatenate([lowg[:, 0], lowg[-1], lowg[::-1, -1]])
    out += [under, hull(np.stack([rim_, rl], 0), HORNE, (rim_.mean(0) + rl.mean(0)) / 2, (False, False))]
    if slot:
        i = int(len(q) * 0.70)
        p, m, e = q[i], up[i], d[i]
        o = np.array((p[0], p[1], z)) + np.array((m[0], m[1], 0)) * 1.4
        fr = (o, np.array((e[0], e[1], 0)), Z, np.array((m[0], m[1], 0)))
        out.append(panel(fil(pill((-17, 0), (17, 0), 9, 9, 7), 0), 0, 0.5, 2, COAL, frame=fr, grid=1e4))
    return out


def catmull(v, t):
    i = min(int(t), len(v) - 2); f = t - i
    a, b, c, d = v[max(i - 1, 0)], v[i], v[i + 1], v[min(i + 2, len(v) - 1)]
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3)


BIGLEAF = [(-1128, 40, 2, 3), (-1040, 58, 16, 14), (-945, 88, 30, 27), (-860, 132, 43, 36), (-790, 192, 58, 43), (-734, 262, 74, 47), (-690, 336, 82, 49), (-662, 392, 80, 46), (-648, 422, 66, 36), (-642, 434, 46, 24)]
SLIMLEAF = [(-1062, 36, 2, 2), (-985, 54, 10, 7), (-905, 92, 17, 11), (-838, 146, 24, 13), (-790, 206, 26, 13), (-760, 254, 17, 9), (-748, 276, 4, 3)]
YT = 92.0                                                           # 분초간 관 높이


def divider(z, outer=0):
    """큰 분초판 하나와 그것을 받치는 세로판, 흰 관, 볼트."""
    keel = [(-1100, 34), (-960, 62), (-860, 112), (-790, 170), (-742, 230), (-700, 160), (-672, 112), (-690, 60), (-860, 40), (-1010, 28)]
    out = [*spear(z, BIGLEAF), panel(fil(keel, [2, 40, 40, 40, 6, 20, 10, 10, 20, 10]), 5, 3, 8, MILKD, frame=((0, 0, z), X, Y, Z), grid=110), panel(fil(keel, [2, 40, 40, 40, 6, 20, 10, 10, 20, 10]), 5, 3, 8, MILKD, frame=((0, 0, z), X, Y, -Z), grid=110)]
    out += [bar((-850, YT - 12, z), (-640, YT, z), 44, 50, MILKD), *[hexbolt((x, y, z + e * 23), Z * e, 9, 8, STEEL) for x, y in ((-808, YT - 9), (-716, YT - 4)) for e in (1, -1)], bar((-690, YT, z), (-630, YT, z), 52, 58, FRAME)]
    for e in (1, -1):                                               # 벼를 가르는 가는 봉
        out.append(sweep(curve([(-700, 250, z + e * 60), (-650, 292, z + e * 96), (-585, 330, z + e * 150)], 8), 5, MILK, 7))
    if outer:                                                        # 바깥쪽 긴 받침판
        o = z + outer * 34
        out += [panel(fil([(-770, 118), (-700, 142), (-420, 126), (-250, 112), (-250, 64), (-760, 58)], [14, 14, 20, 8, 8, 14]), 0, 4, 10, MILKD, frame=((0, 0, o), X, Y, Z * outer), grid=150, back=True), *[hexbolt((x, 98, o), Z * outer, 9, 8, STEEL) for x in (-700, -610, -330)]]
    return out


def slimdivider(z):
    """작은 분초판: 가늘고 긴 흰 창, 검은 받침과 벼를 세우는 가는 봉."""
    out = [*spear(z, SLIMLEAF, slot=False, n=7, thick=5), bar((-895, 62, z), (-700, YT, z), 20, 26, FRAME), slab([(-860, 70), (-770, 190), (-700, 210), (-650, 120), (-660, 74)], z - 4, z + 4, SATIN, "z"), *[hexbolt((x, y, z + e * 4), Z * e, 7, 6, STEEL) for x, y in ((-800, 110), (-700, 110)) for e in (1, -1)]]
    for e in (1, -1):
        out.append(sweep(curve([(-740, 190, z), (-620, 330, z + e * 18), (-440, 470, z + e * 44), (-262, 520, z + e * 58)], 10), 4.5, CHROME, 6))
    return out


def header(head):
    """예취부 조각 셋. head는 yh6115.py에서 그린 자세한 예취부의 조각들."""
    zs = (870, 425, 225, -225, -425, -870)
    keepers = lambda *names: [r for k, r in head.items() if k.split("-")[0] in names]
    tubes = [325.0 * (3 - i) for i in range(7)]
    return {
        "hcover": [*topcover(), *sidecover(1), *sidecover(-1), *headlights(1), *headlights(-1), *dustcover()],
        "hpick": [*[g for z in zs for g in pickcover(z)], *keepers("pickchain", "pickshaft", "pickcase", "pickspeed")],
        "hdivider": [*[g for i in (0, 2, 4, 6) for g in divider(tubes[i], 1 if i == 0 else -1 if i == 6 else 0)], *[g for i in (1, 3, 5) for g in slimdivider(tubes[i])], *keepers("sideguide")],
    }


# ══ 캐빈 ═══════════════════════════════════════════════════════════
ZC, HW = (R0 + L0) / 2, (L0 - R0) / 2                               # 캐빈 가운데와 반폭
CABK = (0.165, 0.17, 0.18)                                          # 앞 아래 검은 판
GX = lambda y: 160 + (2500 - y) * 0.28                              # 앞유리 옆 끝의 x


def gx(y, t):
    """앞유리 면의 x (t는 -1 오른쪽 끝 ~ 1 왼쪽 끝): 가운데가 앞으로 나오고 양 끝은 기둥을 감싸 뒤로 돈다."""
    return GX(y) - 54 * (1 - t * t) + 34 * max(0, abs(t) - 0.955) / 0.045


ROOFX = [(-10, 2664, 2562, 587), (60, 2680, 2563, 590), (220, 2708, 2566, 592), (480, 2737, 2571, 592), (780, 2754, 2576, 590), (1040, 2757, 2574, 586), (1240, 2746, 2560, 580), (1380, 2716, 2530, 574), (1450, 2672, 2500, 568), (1500, 2600, 2466, 560), (1524, 2520, 2430, 552)]
UPR_ = [(0.965, -0.02), (1.0, 0.0), (1.0, 0.24), (0.985, 0.30), (0.985, 0.45), (0.955, 0.60), (0.89, 0.74), (0.76, 0.855), (0.52, 0.945), (0.26, 0.987)]


def roofring(x, hc, hb, w, grow=0.0):
    half = [(w * a + grow, hb + (hc - hb) * f + (grow if f > 0.1 else 0)) for a, f in UPR_]
    pts = half + [(0.0, hc + grow)] + [(-a, y) for a, y in half[::-1]]
    return np.array([(x, y, ZC + a) for a, y in pts])


ROOFC = [PchipInterpolator(np.array(ROOFX, float)[:, 0], np.array(ROOFX, float)[:, k]) for k in (1, 2, 3)]


def roofat(x):
    return [float(c(x)) for c in ROOFC]


def roof():
    """빨간 지붕 껍데기와 앞의 두꺼운 검은 챙(작업등 셋). 빨강과 검정의 경계는 옆에서 비스듬히 내려간다."""
    n = len(UPR_) * 2 + 1
    seam = lambda k: 26 + 330 * max(0.0, abs(k - (n - 1) / 2) / ((n - 1) / 2) - 0.42) ** 1.25 / 0.58 ** 1.25
    along = lambda x, j: x if x > 480 else seam(j) + (480 - seam(j)) * x / 480   # 앞쪽 줄은 경계선을 따라 모인다
    rows = [np.array([roofring(along(x, j), *roofat(along(x, j)))[j] for j in range(n)]) for x in (0, 110, 230, 350, 480, 640, 800, 940, 1060, 1170, 1270, 1340, 1390, 1430, 1465, 1495, 1512, 1524)]
    mid = (700, 2400, ZC)
    red = hull(rows, WINE, mid, (False, True), fold=(2, 3, n - 4, n - 3))
    lip = hull([[(p[0], p[1], p[2]), (p[0], p[1] - 4, ZC + (p[2] - ZC) * 0.94)] for p in ([r[0] for r in rows])], WINED, (700, 2700, ZC), (False, False))
    lip2 = hull([[(p[0], p[1], p[2]), (p[0], p[1] - 4, ZC + (p[2] - ZC) * 0.94)] for p in ([r[-1] for r in rows])], WINED, (700, 2700, ZC), (False, False))
    # 챙: 뒤 고리는 지붕을 따라가고 앞 고리는 모서리가 깎인 여덟모꼴
    faceh = [(0.90, 2482), (0.955, 2500), (0.975, 2536), (0.975, 2560), (0.965, 2580), (0.92, 2608), (0.84, 2632), (0.70, 2648), (0.48, 2658), (0.24, 2663)]
    F = np.array([(y, ZC + 592 * a) for a, y in faceh] + [(2664, ZC)] + [(y, ZC - 592 * a) for a, y in faceh[::-1]])
    cy = np.array((2584, ZC))
    top = []
    for e, g in ((5, -6), (5, 5), (-4, 8)):                          # 빨간 판 위로 조금 덮는다
        top.append(np.array([roofring(seam(j) + e, *roofat(seam(j) + e), g)[j] for j in range(n)]))
    front_ = lambda x, f: np.array([(x + (2584 - y) * 0.10, cy[0] + (y - cy[0]) * f, cy[1] + (z - cy[1]) * (1 - (1 - f) * 0.35)) for y, z in F])
    m = [a + (b - a) * t for a, b in ((top[2], front_(-26, 1.0)),) for t in (0.33, 0.67)]
    vis = hull([*top, *m, front_(-26, 1.0), front_(-42, 0.985), front_(-54, 0.94), front_(-58, 0.89)], SATIN, (300, 2560, ZC), (False, False))
    f = front_(-58, 0.89)
    out = [red, lip, lip2, vis]
    # 앞면: 등이 앉는 구멍을 뚫은 판
    o = np.array((-58, 2584, ZC)); V = norm(np.array((-0.10, 1, 0.0)) * (1, 1, 1)); U = -Z; W = np.cross(U, V)
    if W[0] > 0:
        U = Z; W = np.cross(U, V)
    uv = np.c_[(f - o) @ U, (f - o) @ V]
    lamps = [(u, 2) for u in (-388, 0, 388)]
    dents = [(u, -4) for u in (-196, 196)]
    holes = [oval(92, 50, 22, c, 2.4) for c in lamps] + [fil([(c[0] - 62, -30), (c[0] + 62, -30), (c[0] + 44, 34), (c[0] - 44, 34)], 14, 3) for c in dents]
    out.append(panel(uv, 5, 5.5, 0, SATIN, holes=holes, grid=90, seg=60, frame=(o, U, V, W)))
    for u, v in lamps:
        c = o + U * u + V * v
        out += [bowl(c, U, V, W, [(92, 50, -5), (84, 44, -24)], COAL, 22, 2.4), *lamp_led(c - W * 12, U, V, W, 82, 43, [(x, y) for x in (-0.58, -0.2, 0.2, 0.58) for y in (-0.36, 0.36)])]
    for u, v in dents:
        c = o + U * u + V * v
        out += [bar(c - W * 26 - U * 66, c - W * 26 + U * 66, 78, 4, COAL, W), ring_(c - W * 20 + V * 2, U, V, W, 27, 25, 6, 9, SATIN, 18), bowl(c - W * 20 + V * 2, U, V, W, [(22, 20, 2), (18, 16, -8), (0.1, 0.1, -9)], COAL, 14), *[hexbolt(c - W * 22 + U * k, W, 7, 7, STEEL) for k in (-46, 46)]]
    # 챙 밑면: 앞유리 위까지
    a = [(-40, 2484), (30, 2478), (150, 2492), (200, 2500)]
    out.append(hull([[(x, y, ZC + HW * k * (0.9 if x < 0 else 0.96)) for k in np.linspace(-1, 1, 5)] for x, y in a], COAL, (60, 2700, ZC), (False, False)))
    out += [bar((x0, 2540, z), (x1, 2534, z), 8, 60, SATIN) for x0, x1, z in ((180, 1180, R0 + 4), (180, 1180, L0 - 4))]
    out += [sweep([(86, 2640, R0 + 86), (84, 2706, R0 + 86)], 9, SATIN, 10), sweep([(84, 2700, R0 + 86), (74, 3010, R0 + 84)], [3.5, 1.6], SATIN, 6)]   # 안테나
    return out


def windshield():
    """기둥까지 덮는 한 장짜리 앞유리와 위에서 내려온 와이퍼."""
    ts = [-1, -0.985, -0.955, -0.8, -0.5, 0, 0.5, 0.8, 0.955, 0.985, 1]
    ys = [2492, 2280, 1960, 1660]
    g = np.array([[(gx(y, t), y, ZC + (HW + 2) * t) for t in ts] for y in ys])
    out = [hull(g, GLASS, (900, 2000, ZC), (False, False))]
    b = hull(g + (5, 0, 0), GLASS, (900, 2000, ZC), (False, False))
    out.append(Raw(b.p, -b.n, b.c, b.t[:, ::-1]))
    for r in (g[0], g[-1]):                                         # 유리의 두께가 보이는 초록 단면
        out.append(sweep(r + (2, 0, 0), 3.2, (0.24, 0.36, 0.37), 5))
    for k in (0, -1):
        out.append(sweep(g[:, k] + (2, 0, 0), 3.2, (0.24, 0.36, 0.37), 5))
    p0 = np.array((gx(2455, 0.1) - 14, 2455, ZC + 60)); p1 = np.array((gx(1980, -0.32) - 14, 1980, ZC - 190))
    out += [disc(24, -4, 26, SATIN, p0, (-1, 0.1, 0), 16, 4), sweep([p0 + (-12, 0, 0), p0 * 0.45 + p1 * 0.55 + (-12, 0, 0), p1 + (-6, 0, 0)], [8, 6, 5], SATIN, 7), sweep([p1 + (-2, 190, 40), p1 + (-2, -210, -46)], 6, SATIN, 6)]
    return out


def cabfront():
    """유리 아래의 앞 판: 가운데가 뾰족하게 내려온 턱과 그 밑으로 들어간 넓은 판, 오른쪽 문 아래 판, 난간."""
    ts = np.array([-1, -0.975, -0.9, -0.7, -0.45, -0.2, -0.03, 0.03, 0.2, 0.45, 0.7, 0.9, 0.975, 1])
    zz = lambda t: ZC + (HW + 4) * t
    vy = lambda t: 1462 + 128 * abs(t) ** 0.9
    out = []
    rows = [[(gx(1657, t) - 1, 1657, zz(t)) for t in ts], [(gx(1652, t) - 7, 1650, zz(t)) for t in ts], [(gx(1610, t) - 22 - 14 * (1 - abs(t)), 1612 - 6 * (1 - abs(t)), zz(t)) for t in ts],
            [(gx(1600, t) - 10 - 50 * (1 - abs(t)), vy(t) + 8, zz(t)) for t in ts], [(gx(1600, t) - 4 - 48 * (1 - abs(t)), vy(t), zz(t)) for t in ts], [(gx(1600, t) + 70, vy(t) - 10, zz(t)) for t in ts]]
    out.append(hull(rows, CABK, (900, 1500, ZC), (False, False)))
    lx = lambda y, t: 346 + (y - 960) * 0.092 - 50 * (1 - t * t) + 30 * max(0, abs(t) - 0.9) / 0.1
    out.append(hull([[(lx(y, t) + (e if k == 3 else 0), y if k < 3 else y + 0, zz(t)) for t in ts] for k, (y, e) in enumerate(((1606, 0), (1500, 0), (1240, 0), (956, 0)))], CABK, (900, 1200, ZC), (False, False)))
    out.append(hull([[(lx(956, t), 956, zz(t)) for t in ts], [(lx(956, t) + 16, 944, zz(t)) for t in ts], [(lx(956, t) + 90, 944, zz(t)) for t in ts]], COAL, (900, 1200, ZC), (False, False)))
    # 옆으로 이어지는 판
    for s, z in ((1, L0 + 2), (-1, R0 - 2)):
        out.append(panel([(gx(1652, 1) - 2, 1654), (gx(1600, 1) + 4, 1598), (lx(1560, 1), 1580), (lx(1240, 1), 1240), (lx(960, 1), 960), (540, 960), (540, 1654)], abs(z) if s > 0 else -z, 4, 14, CABK, grid=300, frame=SIDE_L if s > 0 else SIDE_R))
    # 오른쪽 문 아래: 앞이 비스듬한 상자와 옆 등
    out.append(panel(fil([(372, 700), (318, 956), (318, 1078), (880, 1078), (880, 1004), (620, 976), (560, 900), (556, 660), (440, 640)], [30, 14, 14, 14, 20, 50, 40, 24, 24]), -R0 + 8, 10, 44, CABK, grid=170, frame=SIDE_R))
    out += [label((470, 1030, R0 - 8), -X, Y, 74, 26, SATIN, 5, 8), label((470, 1030, R0 - 13), -X, Y, 60, 16, AMBER, 3, 6), label((500, 800, R0 - 8), -X, Y, 74, 44, (0.90, 0.90, 0.88), 1), label((500, 838, R0 - 9.4), -X, Y, 74, 14, YELLOW, 0.6, 1)]
    out.append(tube([(408, 1770, R0 - 4), (396, 1764, R0 - 58), (346, 1420, R0 - 66), (322, 1090, R0 - 58), (332, 1080, R0 - 4)], 13, SATIN, 34, 12))
    out.append(bar((540, 1046, R0 - 8), (430, 1046, R0 - 8), 20, 90, SATIN))
    return out


def mirror(c, w, h, yaw, depth=66):
    """둥근 네모 후사경: 검은 껍데기와 거울면. yaw는 위에서 보아 도는 각도(도), 0이면 뒤(+x)를 본다."""
    a = math.radians(yaw)
    F, S_ = np.array((math.cos(a), 0, math.sin(a))), np.array((-math.sin(a), 0, math.cos(a)))
    c = np.asarray(c, float)
    k = lambda f, d: np.array([c + S_ * u * f + Y * v * (1 - (1 - f) * w / h) + F * d for u, v in oval(w / 2, h / 2, 28, p=4.6)])
    out = [hull([k(0.45, -depth), k(0.80, -depth * 0.86), k(0.955, -depth * 0.55), k(1.0, -depth * 0.16), k(1.0, 4), k(0.97, 9), k(0.90, 9), k(0.88, 3)], SATIN, c - F * 10, (True, False), closed=True)]
    out.append(cap(k(0.885, 4), F, CHROME))
    return out


def mirrors():
    r = (196, 2010, R0 - 196)
    l = (-10, 1600, 1048)
    return [*mirror(r, 176, 316, 14), tube([(250, 2556, R0 + 20), (212, 2540, R0 - 60), (150, 2420, R0 - 196), (150, 1900, R0 - 196)], 11, SATIN, 50, 9), *[drum(16, -16, 16, SATIN, (150, y, R0 - 196), Y, 12, 3) for y in (2130, 1900)], *[bar((150, y, R0 - 196), (174, y, R0 - 196), 24, 20, SATIN) for y in (2130, 1900)],
            *mirror(l, 170, 306, -8), tube([(120, 1290, 990), (30, 1318, 1030), (-52, 1400, 1048), (-58, 1700, 1048)], 11, SATIN, 60, 9), *[bar((-58, y, 1048), (-34, y, 1048), 24, 20, SATIN) for y in (1500, 1690)], drum(20, -14, 14, SATIN, (120, 1288, 990), Y, 14, 4)]


# ══ 옆 덮개 ════════════════════════════════════════════════════════
LZU, LZL = 1110.0, 1086.0                                           # 왼쪽 위 · 아래 덮개가 나온 자리
UPOUT = fil([(1150, 1395), (1185, 1530), (1330, 1612), (3282, 1866), (3282, 1384), (1560, 1168), (1400, 1140), (1215, 1240)], [120, 110, 150, 16, 16, 260, 130, 110], 8)


def upz(q):
    """왼쪽 위 덮개의 높이: 가운데가 조금 부풀고 윗모서리는 넓게 눕는다."""
    top = 1612 + (q[:, 0] - 1330) * 0.1301
    d = top - q[:, 1]
    d = np.where(q[:, 0] < 1330, np.minimum(d, 1e3), d)
    soft = np.maximum(0, 84 - d)
    return LZU + 10 * (1 - np.exp(-far(q, [UPOUT]) / 60)) - np.where(q[:, 0] > 1200, soft ** 1.5 * 0.05, 0)


GLYPH = {  # 모델 이름 글자: 굵고 각진 숫자 (바깥 윤곽, 구멍, 다음 글자까지)
    "Y": ([(0.20, 0), (0.42, 0), (0.42, 0.40), (0.64, 1), (0.42, 1), (0.31, 0.64), (0.22, 1), (0, 1), (0.20, 0.40)], None, 0.67),
    "H": ([(0, 0), (0.21, 0), (0.21, 0.40), (0.41, 0.40), (0.41, 0), (0.62, 0), (0.62, 1), (0.41, 1), (0.41, 0.60), (0.21, 0.60), (0.21, 1), (0, 1)], None, 0.74),
    "6": ([(0.12, 0), (0.50, 0), (0.62, 0.11), (0.62, 0.50), (0.50, 0.62), (0.21, 0.62), (0.21, 0.81), (0.60, 0.81), (0.60, 1), (0.12, 1), (0, 0.89), (0, 0.11)], [(0.21, 0.19), (0.41, 0.19), (0.41, 0.43), (0.21, 0.43)], 0.70),
    "1": ([(0.12, 0), (0.34, 0), (0.34, 1), (0.17, 1), (0, 0.88), (0, 0.70), (0.12, 0.76)], None, 0.42),
    "4": ([(0.36, 0), (0.57, 0), (0.57, 0.20), (0.67, 0.20), (0.67, 0.38), (0.57, 0.38), (0.57, 1), (0.32, 1), (0, 0.42), (0, 0.20), (0.36, 0.20)], [(0.20, 0.38), (0.36, 0.38), (0.36, 0.67)], 0.74),
    "0": ([(0.12, 0), (0.50, 0), (0.62, 0.11), (0.62, 0.89), (0.50, 1), (0.12, 1), (0, 0.89), (0, 0.11)], [(0.21, 0.19), (0.41, 0.19), (0.41, 0.81), (0.21, 0.81)], 0.62)}


def model(level, frame, x, y, h, color=(0.20, 0.20, 0.215), slope=0.0, flip=1):
    """모델 이름 YH6140을 판 위에 붙인 도톰한 글자로. level은 글자 윗면의 높이(판이 부푼 만큼 낮아지지 않게 한 평면이다), (x, y)는 첫 글자 왼쪽 아래, h는 숫자 높이, flip -1은 오른쪽 옆면(글이 -x로 간다)."""
    out, at = [], 0.0
    for i, c in enumerate("YH6140"):
        k = h * (0.70 if i < 2 else 1.0)
        body, hole, adv = GLYPH[c]
        q = lambda p: [(x + flip * (at + (u + v * 0.20) * k), y + (at + u * k) * slope + v * k) for u, v in p]
        out.append(panel(fil(q(body), k * 0.03, 3), level, 0, 6, color, holes=[fil(q(hole), k * 0.02, 2)] if hole else (), grid=60, frame=frame, seg=60))
        at += (adv + (0.03 if i == 1 else 0)) * k
    return out


def onpanel(f, z=1):
    def on(q):
        e = 0.5
        n = norm(np.c_[-(f(q + (e, 0)) - f(q - (e, 0))), -(f(q + (0, e)) - f(q - (0, e))), np.ones(len(q))])
        return np.c_[q, f(q) * z], n * (1, 1, z)
    return on


def slats(poly, z, s, color, pitch=17, t=7):
    """네모진 망 자리를 채운 가는 가로 살. poly는 앞아래, 뒤아래, 뒤위, 앞위 (x, y)."""
    a, b, c, d = (np.asarray(p, float) for p in poly)
    n = max(3, int(max(np.linalg.norm(d - a), np.linalg.norm(c - b)) / pitch))
    out = [side([a, b, c, d], z - s * 9, z - s * 7, (0.55, 0.56, 0.57))]
    for i in range(n):
        f = (i + 0.5) / n
        p, q = a + (d - a) * f, b + (c - b) * f
        out.append(bar((*p, z - s * 3.5), (*q, z - s * 3.5), t, 9.5, color, (0, 1, 0)))
    return out


GRILLS = [[(1590, 905), (1930, 905), (1930, 1105), (1590, 1035)], [(1975, 905), (2300, 905), (2300, 1182), (1975, 1115)], [(2560, 960), (2715, 968), (2715, 1262), (2560, 1230)], [(2755, 970), (2910, 978), (2910, 1302), (2755, 1270)], [(2950, 980), (3105, 988), (3105, 1342), (2950, 1310)]]


def leftcover():
    """왼쪽 옆: 탄알처럼 앞이 둥근 흰 위 덮개, 망이 뚫린 흰 아래 덮개, 그 밑의 검은 턱."""
    out = [panel(UPOUT, upz, 20, 44, MILK, grid=105, seg=95), *model(LZU + 12.5, SIDE_L, 1760, 1396, 168, slope=0.10)]
    LOW = [(1236, 1120), (1330, 1200), (1600, 1290), (3330, 1500), (3560, 1410), (3588, 1300), (3500, 742), (1352, 742)]
    lz = lambda q: LZL + 8 * (1 - np.exp(-far(q, [np.array(LOW, float)]) / 120)) - np.maximum(0, 880 - q[:, 1]) * 0.03 - np.maximum(0, q[:, 0] - 3440) * 0.10
    recess = fil([(3352, 1100), (3420, 1096), (3432, 1270), (3372, 1282)], 26, 5)
    out.append(panel(fil(LOW, [26, 30, 0, 0, 60, 60, 60, 40]), lz, 16, 40, MILK, holes=[fil(g, 7, 2) for g in GRILLS] + [recess], grid=130, seg=120))
    for g in GRILLS:
        out += slats(g, float(lz(np.mean(g, 0)[None])[0]), 1, (0.74, 0.75, 0.75))
    out += [side([(3340, 1080), (3450, 1080), (3450, 1300), (3340, 1300)], LZL - 44, LZL - 40, COAL), bar((3388, 1130, LZL - 14), (3398, 1236, LZL - 14), 24, 22, SATIN, (0, 0, 1)), disc(15, 0, 12, CHROME, (3402, 1196, LZL - 6), Z, 16, 3)]
    # 덮개 뒤의 어두운 바탕 (이음매와 아래 틈)
    out += [side([(1300, 1190), (1420, 1230), (3300, 1470), (3300, 1330), (1500, 1120), (1320, 1140)], LZL - 30, LZL - 26, COAL), hull([[(x, 742, 1070), (x, 700, 1052), (x, 700, 1000)] for x in (1352, 3500)], COAL, (2400, 900, 900), (False, False))]
    out += [bar((1300, 690, 1050), (3540, 690, 1050), 46, 44, SATIN), *[bar((x, 684, 985), (x, 684, 1060), 60, 30, SATIN) for x in (1400, 2300, 3300)], *[bar((x, 712, 1074), (x + 60, 712, 1074), 8, 34, SATIN) for x in (1760, 2880)], bar((3300, 730, 1080), (3480, 722, 1080), 20, 30, SATIN)]
    for x, y, w in ((2220, 1366, 96), (3150, 1424, 90)):            # 노란 주의 딱지
        out.append(sticker(onpanel(upz), x, y, w, 26, YELLOW))
    out += [sticker(onpanel(lz), 2210, 820, 92, 26, AMBER), sticker(onpanel(lz), 1500, 1010, 40, 20, (0.75, 0.75, 0.74)), sticker(onpanel(lz), 2440, 1130, 50, 18, (0.75, 0.75, 0.74))]
    out.append(sweep([(x, y + 4, LZL + 11) for x, y in ((1222, 1232), (1300, 1186), (1410, 1144), (1560, 1168), (2400, 1273), (3282, 1383))], 7, COAL, 6))   # 위 덮개 밑의 그늘진 틈
    return out


def sticker(on, x, y, w, h, color):
    q = fil([(x, y), (x + w, y + w * 0.05), (x + w, y + h + w * 0.05), (x, y + h)], 3, 2)
    p, n = on(q)
    m = norm(n.mean(0))
    return hull([p - m * 2, p + m * 2.6], color, p.mean(0) - m * 0.1, (False, True), closed=True)


def cutterside():
    """왼쪽 뒤의 흰 커터 옆 덮개: 위 덮개와 이어져 보인다."""
    q = fil([(3290, 1386), (3290, 1867), (3790, 1908), (3806, 1870), (3806, 1470), (3760, 1440)], [0, 0, 24, 24, 30, 30])
    f = lambda p: LZU + 10 - np.maximum(0, p[:, 0] - 3700) ** 2 * 0.0016 - np.maximum(0, 84 - (1867 + (p[:, 0] - 3290) * 0.082 - p[:, 1])) ** 1.5 * 0.05
    return [panel(q, f, 18, 118, MILK, grid=110, seg=100), *[label((x, 1800, LZU + 10), X, Y, 60, 14, (0.62, 0.63, 0.63), 1.5, 3) for x in (3420, 3640)], label((3700, 1500, LZU + 11), X, Y, 80, 24, YELLOW, 1.4)]


SC, SR = np.array((1390.0, 1150.0)), 366.0                          # 회전스크린 (combine.py의 6140과 같다)
ENG = np.vstack([[(1842, 640), (1842, 1936), (1300, 1936)], path([(1300, 1936), (1205, 1740), (1062, 1450), (950, 1210), (908, 1010), (930, 836), (1012, 712), (1130, 654), (1260, 640)], 40)[1:]])
RZ = lambda q: 1106 + 12 * (1 - np.exp(-far(q, [ENG]) / 130))


def enginecover():
    """오른쪽 엔진실 덮개: 앞 아래가 크게 둥근 흰 판에 둥근 회전스크린 구멍과 그 위로 이어진 창."""
    ring = oval(SR + 9, SR + 9, 52, SC)
    arc = [SC + 448 * np.array((math.cos(t), math.sin(t))) for t in np.linspace(math.radians(118.3), math.radians(41.5), 13)]
    win = np.vstack([[(1726, 1868), (1372, 1868)], arc])
    out = [panel(ENG, RZ, 20, 44, MILK, holes=[ring, fil(win, [26, 40, 24, *[0] * 11, 24])], grid=120, seg=70, frame=SIDE_R)]
    out += [side([tuple(p) for p in SC + (win - SC) * 1.0], -1088, -1084, NET), *[bar((x, y0, -1090), (x, 1874, -1090), 3, 3, NETD) for x, y0 in ((1440, 1590), (1540, 1572), (1640, 1520))]]
    out += [hull([[(*(SC + (SR + 14) * np.array((math.cos(t), math.sin(t)))), z) for t in np.linspace(0, 2 * math.pi, 53)] for z in (-1092, -1040)], COAL, None, (False, False))]
    s = out[-1]; out[-1] = Raw(s.p, -s.n, s.c, s.t[:, ::-1])       # 구멍 안쪽 벽
    out += [sticker(onpanel(RZ, -1), 1700, 676, 90, 26, YELLOW), side([(1240, 700), (1230, 1880), (1290, 1880), (1300, 700)], -1060, -1044, PLATE), *[bar((1810, y, -1060), (1810, y, -1010), 40, 60, FRAME) for y in (900, 1300)]]
    return out


def screen():
    """도는 망: 겹겹이 둥근 골이 난 어두운 원판과 뒤에서 뻗은 은색 팔."""
    r = np.array([0, 40, 100, 104, 160, 164, 220, 224, 280, 284, 336, 341, SR - 14, SR])
    h = np.array([1099, 1099, 1098, 1095, 1098, 1095, 1098, 1095, 1098, 1095, 1098, 1095, 1098, 1090])
    out = [spin([(a, -b) for a, b in zip(r, h)][::-1], NET, (*SC, 0), n=60), spin([(SR, -1090), (SR, -1050)], NETD, (*SC, 0), n=60)]
    s = out[0]
    if s.n[:, 2].mean() > 0:
        out[0] = Raw(s.p, -s.n, s.c, s.t[:, ::-1])
    out += [bar((*(SC + 46 * d), -1099.5), (*(SC + (SR - 10) * d), -1099.5), 6, 3, NETD, (0, 0, 1)) for t in np.arange(6) * math.pi / 3 + 0.3 for d in [np.array((math.cos(t), math.sin(t)))]]
    e = SC + (432, 26)
    arm = pill(SC, e, 44, 52, 9)
    out += [frustum(arm, [tuple(np.array(p) * 0.9 + (SC + e) / 2 * 0.1) for p in arm], -1108, -1150, SILVER, 6, 6), z_disc(SC, 31, -1150, -1158, SATIN), z_disc(SC, 15, -1158, -1166, STEEL), z_disc(e, 24, -1150, -1157, SATIN), label(((SC + e) / 2)[0] * X + ((SC + e) / 2)[1] * Y + Z * -1150, -X, Y + X * -0.0, 118, 34, YELLOW, 1.5)]
    return out


def z_disc(c, r, z0, z1, color):
    return drum(r, min(z0, z1), max(z0, z1), color, (*c, 0), n=22, c=2)


TOPX = [(1852, 2410), (2100, 2402), (2400, 2384), (2700, 2358), (3000, 2324), (3250, 2288), (3440, 2256)]


def tankcover():
    """오른쪽 그레인탱크 덮개: 넓고 매끈한 흰 판. 위는 뒤로 가며 낮아지고 아래는 안으로 접혀 들어간다."""
    out_ = np.vstack([[(1852, 700)], TOPX, [(3440, 700)]])
    big = fil(out_, [0, 0, 0, 0, 0, 0, 0, 70, 24])
    hz = lambda q: 1108 + 10 * (1 - np.exp(-far(q, [out_]) / 80)) - np.maximum(0, 1246 - q[:, 1]) * 0.03 - np.maximum(0, 905 - q[:, 1]) * 0.48
    pocket = fil([(2040, 1380), (2140, 1376), (2140, 1530), (2040, 1534)], 24, 4)
    out = [panel(big, hz, 20, 44, MILK, holes=[pocket], grid=170, seg=160, frame=SIDE_R, folds=[((1870, 1246), (3425, 1246)), ((1870, 905), (3425, 905))])]
    out += [side([(2020, 1360), (2160, 1360), (2160, 1550), (2020, 1550)], -1070, -1066, COAL), bar((2090, 1400, -1096), (2090, 1510, -1096), 18, 26, SATIN, (0, 0, 1)), *model(1108 + 12.5, SIDE_R, 3330, 1690, 150, flip=-1)]
    # 엔진실 덮개 위의 토막
    q = fil([(1278, 1942), (1846, 1942), (1846, 2410), (1430, 2434), (1346, 2230)], [0, 0, 0, 60, 60])
    fz = lambda p: 1108 + 10 * (1 - np.exp(-far(p, [q]) / 120)) - np.maximum(0, p[:, 1] - 2330) ** 1.4 * 0.05
    out += [panel(q, fz, 18, 60, MILK, grid=130, seg=110, frame=SIDE_R)]
    out += [side([(1290, 1900), (1860, 1900), (1860, 2380), (1440, 2400), (1360, 2230)], -1066, -1062, COAL), side([(1800, 720), (1900, 720), (1900, 2380), (1800, 2380)], -1064, -1060, COAL)]
    out += [hull([[(x, 700, -1012 + 0), (x, 672, -1000), (x, 660, -960)] for x in (1852, 3440)], COAL, (2600, 900, -700), (False, False)), sticker(onpanel(hz, -1), 3290, 1160, 60, 22, WINE), sticker(onpanel(hz, -1), 2300, 1130, 60, 18, (0.72, 0.73, 0.73)), sticker(onpanel(hz, -1), 3060, 980, 60, 18, (0.72, 0.73, 0.73))]
    # 위 모서리에서 탱크 위로 넘어가는 띠
    out.append(hull([[(x, y - 18, -1112), (x, y - 5, -1106), (x, y, -1090), (x, y - 2, -1030)] for x, y in TOPX], MILK, (2600, 2000, -700), (False, False)))
    return out


def tanktop(t):
    """곡물탱크: 흰 칠, 옆 덮개와 이어지는 완만한 지붕, 그 위에 얹힌 점검 뚜껑."""
    top = lambda x: float(np.interp(x, [1400] + [a for a, _ in TOPX], [2438] + [b for _, b in TOPX]))
    recolor(t, (0.72, 0.74, 0.76), TANK)
    recolor(t, WHITE, TANK); recolor(t, MILK, TANK)
    f = t.p[t.t]
    keep_ = ~((f[:, :, 1].min(1) > 2070) & (np.ptp(f[:, :, 2], axis=1) > 5) | (f[:, :, 0].min(1) > 2230) & (f[:, :, 0].max(1) < 2670) & (f[:, :, 1].min(1) > 2280))
    t.t = t.t[keep_]                                                # 예전 지붕과 뚜껑
    up = t.p[:, 1] > 1990
    t.p[up, 1] += np.interp(t.p[up, 0], [1400, 1880, 2200, 3400], [26, 28, 67, 151])
    sec = lambda x: [(x, top(x) - 4, -1096), (x, top(x) + 5, -1000), (x, top(x) + 12, -800), (x, top(x) + 14, -560), (x, top(x) + 10, -330), (x, top(x) + 1, -160), (x, top(x) - 10, -108), (x, top(x) - 28, -80), (x, top(x) - 60, -70)]
    add = [hull([sec(x) for x in (1398, 1620, 1852, 2100, 2400, 2700, 3000, 3250, 3408)], TANK, (2400, 1500, -560), (False, False)), cap([(3408, top(3408) - 70, -70), *[(3408, y, z) for _, y, z in sec(3408)[::-1]], (3408, top(3408) - 70, -1090)], X, TANK)]
    x0, x1 = 2170, 2730
    u = norm(np.array((x1 - x0, top(x1) - top(x0), 0.0))); w = np.cross(u, -Z)
    o = np.array(((x0 + x1) / 2, (top(x0) + top(x1)) / 2 + 12, -565))
    add += [panel(fil([(-300, -310), (300, -310), (300, 310), (-300, 310)], 46), 10, 6, 14, MILKD, frame=(o, u, -Z, w), grid=300), panel(fil([(-272, -282), (272, -282), (272, 282), (-272, 282)], 36), 26, 10, 18, TANK, frame=(o, u, -Z, w), grid=280)]
    add += [tube([o + w * 24 + u * a - Z * 250 * 0 + Z * 236 + w * h for a, h in ((-60, 0), (-60, 34), (60, 34), (60, 0))], 8, SATIN, 14, 8), *[bar(o + w * 26 - Z * 270 + u * (a - 30), o + w * 26 - Z * 270 + u * (a + 30), 40, 16, SATIN, w) for a in (-180, 180)]]
    n = join(t, *add)
    t.p, t.n, t.c, t.t = n.p, n.n, n.c, n.t


# ══ 탈곡부 위와 뒤 ═══════════════════════════════════════════════════
RT = lambda x: 1996 + (x - 1300) * 0.066                            # 빨간 옆판 윗선
RB = lambda x: 1700 + (x - 1330) * 0.116                            # 아랫선


def hood():
    """탈곡통 앞의 네모난 빨간 덮개: 앞이 곧고 위가 뒤로 솟으며 모서리가 깎였다."""
    sec = lambda x, top, k: np.array([(x, y, z) for z, y in filn([(330 + k, 1610), (330 + k, top - 26), (372 + k, top), (962 - k, top), (1042 - k, top - 78), (1042 - k, 1610)], 14)])
    out = [hull([sec(1258, 1888, 14), sec(1262, 1900, 5), sec(1274, 1912, 0), sec(1660, 2034, 0)], WINE, (1500, 1700, 680), (True, False), closed=True)]
    out += [label((1260, 1700, 930), Z * 1, Y, 100, 84, (0.92, 0.92, 0.9), 1.5), label((1258.4, 1722, 930), Z, Y, 96, 28, YELLOW, 1), label((1258.4, 1686, 930), Z, Y, 96, 28, AMBER, 1), bar((1252, 1800, 560), (1252, 1800, 700), 14, 26, SATIN)]
    out += [*[hexbolt((1258, y, z), -X, 8, 6, STEEL) for y in (1650, 1860) for z in (380, 990)]]
    out.append(side([(1640, 1700), (1700, 1706), (1700, 1996), (1640, 1990)], 980, 984, COAL))   # 옆판과의 틈 뒤
    return out


def feedcover():
    """피드체인 위의 긴 빨간 옆판과 그 밑으로 보이는 체인."""
    x0, x1 = 1666, 3240
    q = [(x0, RB(x0) - 6), (x1, RB(x1)), (x1, RT(x1)), (x0, RT(x0))]
    f = lambda p: 1040 - np.maximum(0, 64 - (RT(p[:, 0]) - p[:, 1])) * 0.85
    out = [panel(q, f, 9, 34, WINE, grid=150, seg=150, folds=[((x0 + 12, RT(x0) - 64), (x1 - 12, RT(x1) - 64))])]
    t = lambda x: 1650 + (x - 1450) * 0.1301                        # 체인이 흰 덮개 윗모서리를 따라간다
    run_ = [np.array((x, t(x), 1048.0)) for x in np.arange(1420, 3230, 46)]
    for a, b in zip(run_, run_[1:]):
        out += [bar(a + (3, 0, 0), b - (3, 0, 0), 22, 20, CHAIN), sweep([(a + b) / 2, (a + b) / 2 + (0, 34, 6)], [8, 4], IRON, 5)]
    out += [bar((1420, t(1420) - 26, 1040), (3230, t(3230) - 26, 1040), 60, 24, SATIN)]
    # 손잡이와 딱지
    out += [side([(1790, 1846), (1850, 1852), (1850, 1912), (1790, 1906)], 1040, 1046, SATIN), bar((1846, 1900, 1060), (2010, 1912, 1060), 16, 26, SATIN), disc(14, 1040, 1064, SATIN, (1826, 1880, 0), Z, 14), label((1760, 1800, 1041), X, Y, 66, 44, AMBER, 1.4), label((1720, 1880, 1041), X, Y, 40, 30, YELLOW, 1.4), label((3150, 2000, 1041), X, Y, 40, 40, AMBER, 1.4)]
    return out


def drumcover():
    """위로 여는 탈곡통 덮개: 옆판 윗선에서 안쪽으로 완만하게 솟았다가 탱크 쪽으로 내려간다."""
    sec = lambda x, k=0.0: [(x, RT(x) - 22 + k, 966), (x, RT(x) + 5 + k, 950), (x, RT(x) + 34 + k, 820), (x, RT(x) + 40 + k, 640), (x, RT(x) + 40 + k, 420), (x, RT(x) + 24 + k, 300), (x, 1960 + k, 170), (x, 1860, 110)]
    out = [hull([sec(x) for x in (1664, 1700, 2150, 2636)], WINE, (2100, 1500, 500), (False, False)), hull([sec(1656, 8), sec(1700, 9), sec(1712, 0)], WINE, (1690, 1500, 500), (False, False))]
    for x in (1664, 2636):
        p = np.array(sec(x)); out.append(cap(np.vstack([p, [(x, 1700, 110), (x, 1700, 1000)]]), (1 if x > 2000 else -1, 0, 0), WINED))
    out += [*[hull([sec(x - 9, 3), sec(x, 6), sec(x + 9, 3)], WINED, (x, 1500, 500), (False, False)) for x in (1980, 2300)], tube([(1800, RT(1800) + 38, 500), (1800, RT(1800) + 84, 500), (1940, RT(1940) + 84, 500), (1940, RT(1940) + 38, 500)], 10, SATIN, 24, 8)]
    return out


def atdbox():
    """캐빈 뒤 탱크 앞의 검은 각진 상자(배기정화장치 덮개)와 뒤로 굽은 배기관."""
    out = []
    a = filn([(1420, 2090), (1420, 2300), (1560, 2404), (1880, 2404), (2030, 2270), (2030, 2090)], 14)
    b = np.array([p + (0, 0) for p in a])
    q = lambda p, z: np.c_[p, np.full(len(p), z)]
    c = a.mean(0)
    out.append(hull([q(a, -60), q(b, 196), q(c + (b - c) * 0.985, 206), q(c + (b - c) * 0.96, 210)], SATIN, closed=True))
    out += [hexbolt((*p, 210), Z, 10, 7, CHROME) for p in ((1470, 2140), (1980, 2140), (1470, 2290), (1900, 2340), (1580, 2350))]
    out += [sweep(curve([(1960, 2190, 60), (2100, 2200, 66), (2200, 2260, 70), (2260, 2400, 70)], 22), 52, COAL, 18), sweep([(2252, 2380, 70), (2270, 2424, 70)], 56, SATIN, 18), bar((1330, 2070, 60), (1430, 2070, 60), 160, 24, FRAME)]
    # 작업등: 기둥 위의 둥근 등
    o = np.array((1318, 2230, 128.0))
    out += [spin([(66, 0), (68, 16), (62, 44), (40, 74), (0, 84)], SATIN, o, X, 24, True), ring_(o, Z, Y, -X, 69, 69, 10, 12, SATIN, 26), bowl(o, Z, Y, -X, [(60, 60, 2), (46, 46, -20), (0.1, 0.1, -26)], CHROME, 24), bowl(o - X * 0, Z, Y, -X, [(22, 22, -22), (17, 17, -8), (0.1, 0.1, -4)], LENS, 16), sweep([(1356, 2170, 128), (1356, 1990, 110)], 11, SATIN, 10)]
    return out


def strawtop():
    """뒤 위쪽 빨간 덮개: 앞은 탈곡통 덮개와 이어지고 뒤는 가로로 긴 상자, 왼쪽 끝이 비스듬히 솟았다."""
    sec = lambda x, k=0.0: [(x, RT(x) - 90, 1040 if x > 3240 else 968), (x, RT(x) - 60, 1040 if x > 3240 else 968), (x, RT(x) - (6 if x > 3240 else 20) + k, 984 if x > 3240 else 966), (x, RT(x) + 30 + k, 820), (x, RT(x) + 34 + k, 420), (x, RT(x) + 10 + k, 200), (x, 1960, 60), (x, 1890, 40)]
    out = [hull([sec(x) for x in (2642, 3000, 3240, 3240.05)], WINE, (2950, 1500, 500), (False, False)), hull([sec(x)[1:] for x in (3240.1, 3240.2, 3500)], WINE, (3370, 1500, 500), (False, False)), hull([sec(x, -9) for x in (2622, 2660)], COAL, (2640, 1500, 500), (False, False))]
    # 가로 상자
    B = filn([(3452, 1900), (3492, 2196), (3536, 2236), (3726, 2236), (3768, 2190), (3768, 1968), (3740, 1900)], 14)
    out.append(round_solid(B, (-336, 1052), WINE, 12))
    # 왼쪽 끝에서 앞으로 내려오는 날개
    q = fil([(3238, RB(3238) + 60), (3238, RT(3238)), (3420, 2206), (3500, 2232), (3520, 1900), (3400, 1900), (3330, 2010)], [0, 0, 60, 20, 10, 30, 60])
    out.append(panel(q, 1046, 9, 40, WINE, grid=90, seg=70, back=True))
    out += [side([(3240, 1890), (3480, 1890), (3480, 2100), (3240, 2060)], 990, 996, COAL)]
    o = np.array((3768.5, 2080, 0.0))
    out += [label(o + Z * 960, -Z, Y, 60, 60, SATIN, 5, 8), label(o + Z * 960 + X * 5, -Z, Y, 46, 46, AMBER, 5, 8), label(o + Z * 380, -Z, Y, 120, 34, SATIN, 4, 6), label(o + Z * 60 + X * -0.0, -Z, Y, 90, 26, YELLOW, 1.4), label((3620, 2090, 1052.5), X, Y, 50, 50, SATIN, 5, 8), label((3620, 2090, 1057.5), X, Y, 38, 38, AMBER, 4, 8)]
    out += [disc(24, 0, 54, AMBER, (3600, 2240, 940), n=18, c=8), disc(30, -4, 6, SATIN, (3600, 2240, 940), n=18, c=2)]   # 경광등
    return out


def strawback():
    """상자 밑에서 비스듬히 내려오는 짙은 회색 뒤판."""
    fr = ((3745, 1900, 0), Z, norm(np.array((-58, 400, 0.0))), None)
    v = fr[2]; w = np.cross(Z, v); w = w if w[0] > 0 else -w
    return [panel(fil([(-330, -396), (1000, -396), (1000, -4), (-330, -4)], 0), 0, 8, 26, (0.20, 0.205, 0.215), grid=260, frame=(np.array(fr[0], float), Z, v, w)), *[bar(np.array((3745, 1900, z)) + v * -380 + w * 1, np.array((3745, 1900, z)) + v * -20 + w * 1, 26, 8, SATIN, w) for z in (60, 620)]]


def cutterback():
    """커터의 흰 뒤 덮개: 가운데가 접힌 넓은 판, 양쪽 걸쇠."""
    out = []
    sec = filn([(3800, 1500), (3822, 1496), (3852, 1440), (3866, 1196), (3850, 1172), (3790, 1172)], 10)
    out.append(round_solid(sec, (-330, 1004), MILK, 10))
    for z in (-240, 910):
        o = np.array((3862, 1300, z), float)
        out += [label(o + (-2, 0, 0), -Z, Y, 96, 70, SATIN, 5, 8), bar(o + (6, -18, -26), o + (6, 18, 22), 12, 16, CHROME, X)]
    out += [label((3865, 1236, 160), -Z, Y, 170, 30, (0.86, 0.84, 0.72), 1.3), label((3865.5, 1236, 220), -Z, Y, 40, 26, AMBER, 1.3)]
    out += [sheet([(3462, 1660, 62), (3462, 1660, 988), (3452, 1240, 988), (3452, 1240, 62)], BODY, 5), bar((3800, 1510, -330), (3800, 1510, 1004), 30, 14, SATIN)]
    return out


def curtain():
    """짚이 튀지 않게 늘어뜨린 검은 고무막: 물결이 지고 위에 누름쇠와 볼트."""
    zs = np.linspace(-326, 1086, 57)
    wave = lambda z, k: 10 * k * math.sin(z / 46.0) + 6 * k * math.sin(z / 19.0 + 1)
    g = [[(3866 + d + wave(z, k), y, z) for z in zs] for y, d, k in ((1176, 0, 0.1), (1040, 14, 0.5), (880, 34, 1), (700, 52, 1.5), (640, 56, 1.8))]
    out = [hull(g, RUBBERY, (3500, 900, 400), (False, False))]
    b = hull(np.array(g) - (6, 0, 0), RUBBERY, (3500, 900, 400), (False, False)); out.append(Raw(b.p, -b.n, b.c, b.t[:, ::-1]))
    out += [bar((3874, 1168, -326), (3874, 1168, 1080), 12, 40, SATIN), *[hexbolt((3880, 1168, z), X, 9, 7, STEEL) for z in np.linspace(-280, 1040, 9)]]
    out += [panel(fil([(3470, 1040), (3850, 1130), (3910, 660), (3560, 690)], 30), 1080, 5, 6, RUBBERY, grid=150, back=True), sheet([(3470, 1050, 60), (3470, 1050, 990), (3700, 860, 990), (3700, 860, 60)], BODY, 5)]
    return out


RUBBERY = (0.088, 0.091, 0.097)


def rearcorner():
    """오른쪽 뒤 모서리를 위에서 아래까지 감싸는 빨간 기둥 덮개와 뒤 등."""
    sec = lambda y, x1, z0, k: np.array([(x, y, z) for x, z in filn([(3446, -1118 + k), (3560, -1118 + k), (x1, -1010 + k * 0.6), (x1 + 8, -350), (3446, -350)], 18)])
    rows = [sec(690, 3650, 0, 90), sec(860, 3740, 0, 20), sec(1080, 3790, 0, 0), sec(2150, 3790, 0, 0), sec(2262, 3770, 0, 6), sec(2290, 3740, 0, 22)]
    out = [hull(rows, WINE, (3600, 1500, -700), closed=True)]
    o = np.array((3796, 1900, -470.0))
    out += [label(o, -Z, Y, 92, 330, SATIN, 10, 18)] + [label(o + X * 10 + Y * dy, -Z, Y, 70, h, c, 7, 12) for dy, h, c in ((92, 116, (0.62, 0.03, 0.05)), (-14, 80, AMBER), (-106, 84, (0.88, 0.89, 0.90)))]
    out += [label((3797, 1100, -640), -Z, Y, 130, 26, YELLOW, 1.4), block(3476, 3500, 1200, 1300, -1000, -860, DARK, 5)]
    return out


# ══ 배출 오거 ════════════════════════════════════════════════════════
JP = np.array((3560.0, 2560.0, -130.0))
PD = norm(np.array((330.0, 2470.0, 330.0)) - JP)
PU = norm(np.cross(np.cross(PD, Y), PD)); PS = np.cross(PD, PU)     # 관의 위, 관의 옆
ALONG = lambda k: JP + PD * k
KE = 3500.0                                                         # 관이 배출구 상자로 들어가는 자리


def augerpipe():
    a, b = ALONG(420), ALONG(KE + 40)
    out = [sweep([a, b], 106, MILK, 40)]
    for k, r, w, c in ((424, 117, 24, MILK), (1500, 109, 60, MILKD), (1530, 113, 14, SATIN), (2320, 109, 66, SATIN), (KE - 40, 114, 26, MILK)):
        out.append(sweep([ALONG(k), ALONG(k + 4), ALONG(k + w - 4), ALONG(k + w)], [r - 4, r, r, r - 4], c, 40))
    out += [bar(ALONG(470) - PU * 108, ALONG(2280) - PU * 108, 26, 10, MILKD, PU), sweep(curve([ALONG(700) + PS * 60 + PU * 100, ALONG(1200) + PS * 58 + PU * 104, ALONG(2300) + PS * 58 + PU * 104, ALONG(KE - 60) + PS * 56 + PU * 104], 16), 8, SATIN, 7)]
    out += [bar(ALONG(k) + PS * 58 + PU * 100, ALONG(k + 14) + PS * 58 + PU * 100, 34, 30, SATIN, PU) for k in (900, 1500, 2100, 2800, 3250)]
    # 관을 감고 늘어진 검은 호스
    t = np.linspace(-0.2, math.pi * 1.05, 16)
    out.append(sweep([ALONG(2160 + 90 * (i / 15)) + PS * -124 * math.cos(q) - PU * 126 * math.sin(q) for i, q in enumerate(t)], 15, SATIN, 10))
    out.append(screw(ALONG(KE + 30), ALONG(KE + 150), 82, 140, STEEL, 22, 14))
    return out


def boxring(k, w, h, r=26, dy=0.0, ds=0.0):
    p = filn([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], r, 3)
    return np.array([ALONG(k) + PS * (u + ds) + PU * (v + dy) for u, v in p])


def chutebox():
    """배출구: 관 끝을 감싸는 빨간 상자. 앞이 네모나게 열려 속의 회색 판이 보이고, 뒤쪽 모서리는 관 쪽으로 깎여 들어간다."""
    k1, k0 = KE + 400, KE - 20
    outer = [boxring(k0, 236, 232, 50, -4), boxring(k0 + 10, 244, 240, 50, -4), boxring(k0 + 116, 352, 322, 26, -14), boxring(k0 + 130, 360, 330, 24, -14), boxring(k1 - 8, 372, 342, 24, -14), boxring(k1, 366, 336, 24, -14)]
    out = [hull(outer, WINE, ALONG(KE + 200), (True, False), closed=True)]
    inner = [boxring(k1, 366, 336, 24, -14), boxring(k1 - 4, 352, 322, 20, -14), boxring(k1 - 230, 342, 312, 20, -14)]
    s = hull(inner, WINED, ALONG(KE + 200), (False, False), closed=True)
    out.append(Raw(s.p, -s.n, s.c, s.t[:, ::-1]))
    out.append(cap(inner[-1], PD, (0.20, 0.02, 0.04)))
    out += [bar(ALONG(k0 + 124) + PS * s_ * 60 + PU * 152, ALONG(k1 - 40) + PS * s_ * 60 + PU * 158, 10, 10, WINED, PU) for s_ in (-1, 1)]
    return out


def chuteplate():
    """배출구 속의 회색 판(여닫는 셔터)과 옆의 작업등 · 손잡이."""
    k = KE + 330
    q = np.array([ALONG(k + dk) + PS * u + PU * v for u, v, dk in ((-156, -162, 10), (60, -162, 10), (60, 74, -60), (-156, 74, -60))])
    n = np.cross(q[1] - q[0], q[2] - q[0]); n = norm(n); n = n if n @ PD > 0 else -n
    out = [hull([q[[0, 1]], q[[3, 2]]], (0.50, 0.51, 0.52), q.mean(0) - n * 50, (False, False)), sweep([q[3] + n * 6, q[2] + n * 6], 9, STEEL, 9), *[hexbolt(q[0] * (1 - a) + q[1] * a + n * 1 + PU * 20, n, 8, 6, STEEL) for a in (0.15, 0.85)]]
    o = ALONG(KE + 402) + PS * 167 + PU * -20                        # 앞 모서리의 네모난 손잡이
    out += [tube([o - PU * 46, o - PU * 46 + PD * 30, o + PU * 46 + PD * 30, o + PU * 46], 8, STEEL, 12, 8), bar(o - PU * 56, o + PU * 56, 26, 6, SATIN, PD)]
    o = ALONG(KE + 160) - PU * 188                                    # 아래를 비추는 등
    out += [spin([(0, -30), (44, -24), (50, 0), (50, 14)], SATIN, o, -PU, 20, True), bowl(o - PU * 14, PD, PS, -PU, [(46, 46, 0), (36, 36, 8), (0.1, 0.1, 11)], LENS, 18)]
    o = ALONG(KE + 90) + PS * -186 + PU * 10
    out += [bar(o - PD * 60, o + PD * 60, 60, 26, SATIN, PS), *[sweep(curve([o - PD * 50 + PU * dy, ALONG(KE - 80) - PS * 130 + PU * (dy + 10), ALONG(KE - 260) - PS * 100 + PU * 60], 12), 7, SATIN, 7) for dy in (-14, 14)]]
    return out


def augerrest():
    """오거 관을 얹는 흰 받침: 위가 관 모양으로 파인 판과 곧은 기둥."""
    x = 1262.0
    c = ALONG((JP[0] - x) / -PD[0])
    arc = [(c[2] + 116 * math.cos(t), c[1] + 116 * math.sin(t)) for t in np.linspace(math.radians(188), math.radians(362), 15)]
    pts = [(c[2] - 158, c[1] - 14), *arc, (c[2] + 158, c[1] + 8), (c[2] + 158, c[1] - 90), (c[2] + 60, c[1] - 236), (c[2] - 50, c[1] - 236), (c[2] - 158, c[1] - 120)]
    r = [8, *[0] * 15, 8, 20, 30, 30, 20]
    q = fil(pts, r, 4)
    out = [panel(q, 34, 5, 8, MILK, grid=70, seg=60, frame=((x, 0, 0), Z, Y, -X)), panel(q, 34, 5, 60, MILK, grid=70, seg=60, frame=((x, 0, 0), Z, Y, X))]
    p = [np.array((*(k),)) for k in arc]
    out.append(hull([[(x + e, b, a) for e in (-38, 38)] for a, b in [(c[2] + 110 * math.cos(t), c[1] + 110 * math.sin(t)) for t in np.linspace(math.radians(190), math.radians(350), 12)]], RUBBERY, (x, c[1] - 400, c[2]), (False, False)))
    out += [round_box((x - 32, x + 32), (1990, c[1] - 200), (c[2] - 52, c[2] + 44), MILK), bar((x, 2010, 20), (x, 2010, c[2]), 60, 40, FRAME), *[hexbolt((x - 34, y, c[2] - 4), -X, 9, 7, STEEL) for y in (2050, 2230)]]
    return out


def round_box(xs, ys, zs, color, r=9):
    p = filn([(xs[0], zs[0]), (xs[1], zs[0]), (xs[1], zs[1]), (xs[0], zs[1])], r)
    q = lambda y: np.array([(a, y, b) for a, b in p])
    return hull([q(ys[0]), q(ys[1])], color, closed=True)


# ══ 크롤러 ═════════════════════════════════════════════════════════
TW, TZ = 600.0, 600.0                                               # 폭과 가운데
WS, WI, WT = (1000.0, 372.0, 125.0), (1150 + 0.91 * 1966 + 108, 330.0, 95.0), [1150 + 0.91 * v for v in (0, 225, 1352, 1741, 1966)]


def trackpath(k):
    """combine.py의 바퀴 자리(스프로킷, 아이들러, 트랙롤러)를 감는 길."""
    ring = lambda x, y, r: [(x + r * math.cos(a), y + r * math.sin(a)) for a in np.arange(48) * math.pi / 24]
    c = np.asarray(convex([q for w in (WS, WI, (WT[0], 136, 82), (WT[-1], 136, 82)) for q in ring(*w)]), float)
    size = np.linalg.norm(np.diff(np.vstack([c, c[:1]]), axis=0), axis=1).sum()
    p = smooth(c, size / k)
    d = norm(np.roll(p, -1, 0) - np.roll(p, 1, 0)); n = np.c_[-d[:, 1], d[:, 0]]
    n = np.where(((n * (p - p.mean(0))).sum(1) > 0)[:, None], n, -n)
    return p, d, n


def crawler():
    """고무 크롤러 한쪽: 두꺼운 띠, 엇갈려 솟은 높은 러그, 안쪽 돌기."""
    p, d, n = trackpath(122)
    w = TW / 2
    sec = [(-w + 8, 2), (-w, 9), (-w, 24), (-w + 12, 33), (w - 12, 33), (w, 24), (w, 9), (w - 8, 2)]
    g = np.array([[(*(a + m * h), TZ + z) for z, h in sec] for a, m in zip(p, n)])
    g = np.concatenate([g, g[:1]])
    g = np.concatenate([g, g[:, :1]], 1)
    s = join([surf(g[:, a:b + 1], lambda i, j: RUBBER) for a, b in ((0, 3), (3, 4), (4, 7), (7, 8))])
    v = s.p[s.t]; f = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    top = np.abs(s.p[s.t].mean(1)[:, 1] - p[:, 1].max() - 33) < 3
    if f[top][:, 1].sum() < 0:
        s = Raw(s.p, -s.n, s.c, s.t[:, ::-1])
    out = [s]
    for i in range(0, 122, 2):
        a, m, t = p[i], n[i], d[i]
        e = 1 if i % 4 else -1
        at = lambda along, h, z: np.array((*(a + t * along + m * h), TZ + e * z))
        # 러그: 바깥 끝이 비스듬히 깎이고 끝으로 갈수록 얇아진다. 가운데를 조금 넘는다
        low = [at(-36, 22, -34), at(36, 22, -34), at(36, 22, w - 3), at(-36, 22, w - 3)]
        midl = [at(-19, 50, -20), at(19, 50, -20), at(19, 50, w - 10), at(-19, 50, w - 10)]
        high_ = [at(-11, 72, -6), at(11, 72, -6), at(11, 72, w - 26), at(-11, 72, w - 26)]
        out.append(boxes([low, midl, high_], RUBBER))
        low = [at(-23, 24, -w + 6), at(23, 24, -w + 6), at(23, 24, -40), at(-23, 24, -40)]
        high_ = [at(-12, 41, -w + 14), at(12, 41, -w + 14), at(12, 41, -48), at(-12, 41, -48)]
        out.append(boxes([low, high_], RUBBER))
        for k in (-1, 1):                                            # 안쪽 돌기 (바퀴가 빠지지 않게)
            c = [at(-17, 4, k * 40 - 14), at(17, 4, k * 40 - 14), at(17, 4, k * 40 + 14), at(-17, 4, k * 40 + 14)]
            h = [at(-9, -28, k * 40 - 7), at(9, -28, k * 40 - 7), at(9, -28, k * 40 + 7), at(-9, -28, k * 40 + 7)]
            out.append(boxes([c, h], RUBBER))
    return out


def boxes(rings, color):
    """네모 고리를 차례로 이은 각진 덩어리 (마지막 고리를 막는다). 면마다 법선이 곧다."""
    r = np.asarray(rings, float)
    mid = r.reshape(-1, 3).mean(0)
    f = [[r[i][j], r[i][(j + 1) % 4], r[i + 1][(j + 1) % 4], r[i + 1][j]] for i in range(len(r) - 1) for j in range(4)] + [list(r[-1])]
    q = np.array(f)
    n = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])
    o = (n * (q.mean(1) - mid)).sum(1) > 0
    q = np.where(o[:, None, None], q, q[:, ::-1]); n = np.where(o[:, None], n, -n)
    k = np.arange(len(q)) * 4
    return Raw(q.reshape(-1, 3), np.repeat(norm(n), 4, 0), color, np.vstack([np.c_[k, k + 1, k + 2], np.c_[k, k + 2, k + 3]]))


def sprocket_():
    """두 쪽으로 나뉜 구동 스프로킷: 넓은 이, 볼트 열한 개가 박힌 두툼한 고리, 가운데 허브."""
    x, y, r = WS
    m = 9
    t = [(x + r * q * math.cos(a), y + r * q * math.sin(a)) for i in range(m) for a, q in ((2 * math.pi * (i + k) / m, f) for k, f in ((-0.40, 0.80), (-0.27, 0.86), (-0.15, 1.0), (0.15, 1.0), (0.27, 0.86), (0.40, 0.80)))]
    zd = lambda R, a, b, c, k=0.0, n=30: drum(R, TZ + a, TZ + b, c, (x, y, 0), n=n, c=k)
    out = [frustum([tuple(p) for p in t], [tuple(np.array((x, y)) + (np.array(p) - (x, y)) * 0.985) for p in t], TZ - 26, TZ + 26, IRON, 0.1, 5), frustum([tuple(p) for p in t], [tuple(np.array((x, y)) + (np.array(p) - (x, y)) * 0.985) for p in t], TZ + 20, TZ - 26, IRON, 0.1, 5)]
    out += [zd(r * 0.80, 20, 40, DARK, 5, 36), zd(r * 0.47, 36, 62, SATIN, 5), zd(r * 0.36, 60, 74, SATIN, 4), zd(r * 0.24, 72, 84, DARK, 3), zd(r * 0.15, 82, 98, CHROME, 0, 6), zd(r * 0.40, -70, -24, DARK, 4)]
    out += [drum(11, TZ + 38, TZ + 50, IRON, (x + r * 0.63 * math.cos(a), y + r * 0.63 * math.sin(a), 0), n=10, c=2) for a in np.arange(11) * 2 * math.pi / 11 + 0.2]
    return out


# ══ 입히기 ══════════════════════════════════════════════════════════
def recolor(r, a, b, tol=0.012):
    m = np.abs(r.c - np.asarray(a)).max(1) < tol
    if m.any():
        r.c = np.where(m[:, None], np.asarray(b, float), r.c)


def dress(mesh, head):
    """combine.py가 그린 6140의 조각들을 새 겉모습으로 바꾼다. 이름과 차례는 그대로다."""
    for r in mesh.values():                                         # 남은 조각의 빨강과 흰색도 같은 칠로
        recolor(r, RED, WINE); recolor(r, REDD, WINED); recolor(r, WHITE, MILK)
    new = header(head)
    side_pane = lambda z: side([(250, 2500), (480, 2520), (480, 1690), (455, 1690)], z - 2.5, z + 2.5, GLASS)
    new |= {
        "roof_297": roof(), "cabglass_303": [*windshield(), side_pane(R0 + 10)], "cabtrim_304": cabfront(), "mirror_296": mirrors(),
        "leftcover_152": leftcover(), "cuttercover_K8": cutterside(), "enginecover_295": enginecover(), "tankcover_346": tankcover(), "tankcover_353": rearcorner(), "radiator_12": screen(),
        "drumcover_158": hood(), "feed_191": feedcover(), "drumcover_164": drumcover(), "tank_349": atdbox(), "strawtop_200": strawtop(), "strawtop_201": strawback(), "cuttercover_K7": cutterback(), "cuttercover_K9": curtain(),
        "augerpipe_343": augerpipe(), "augerpipe_344": chutebox(), "augerpipe_b332": chuteplate(), "augerrest_352": augerrest(),
        "harness_326": plugs([(3480, 1200, 80), (3490, 2000, 90), (3470, 2500, 60), *(ALONG(k) + PU * 118 for k in (500, 1500, 2600)), ALONG(KE - 30) + PU * 122], 9),
        "control_331": [block(1290, 1330, 1880, 1960, -420, -300, BLACK, 6), drum(30, 2754, 2766, SATIN, (900, 0, -200), Y, 22, 3), spin([(26, 2766), (28, 2772), (28, 2790), (20, 2799), (0, 2801)], MILK, (900, 0, -200), Y, 22, True), bar((900, 2751, -240), (900, 2751, -160), 60, 10, SATIN),
                        sweep([(930, 2756, -200), (990, 2757, -200), (1020, 2750, -200)], 5, SATIN, 6), drum(13, 2742, 2758, SATIN, (1022, 0, -200), Y, 14, 3)],   # 지붕 위 위성 안테나
        "crawler_289": both(*crawler()), "wheels_287": both(*sprocket_()),
    }
    for name, raws in new.items():
        assert name in mesh, name
        mesh[name] = join(*([raws] if isinstance(raws, Raw) else raws))
    for k in ("drumcover_157", "threshbody_142"):                   # 덮개 앞의 손잡이와 틀은 검은 칠
        recolor(mesh[k], STEEL, SATIN)
    for k in ("wheels_283", "wheels_284", "wheels_285", "wheels_288"):   # 아이들러와 롤러도 검은 칠
        recolor(mesh[k], IRON, (0.215, 0.22, 0.232))
    for k, r in mesh.items():                                       # 예취부 속: 실물처럼 검은 칠을 한 틀과 케이스
        if k.startswith("h") and "_" not in k:
            recolor(r, CASE, (0.265, 0.275, 0.29)); recolor(r, IRON, (0.222, 0.228, 0.234)); recolor(r, (0.36, 0.39, 0.43), (0.222, 0.228, 0.234)); recolor(r, GOLD, STEEL)
    recolor(mesh["threshbody_140"], GOLD, (0.44, 0.45, 0.46))       # 스테인리스 수망
    for k, c, d in (("counter_231", CASE, (0.33, 0.34, 0.355)), ("drum_159", CASE, (0.265, 0.275, 0.29)), ("fan_175", GREY, (0.265, 0.275, 0.29)), ("threshbody_141", STEEL, SATIN), ("feed_193", CASE, (0.33, 0.34, 0.355))):
        recolor(mesh[k], c, d)                                      # 예취부와 본체 사이로 보이는 케이스와 풀리: 검은 칠
    tanktop(mesh["tank_345"])
    return mesh


TOUCHED = ("hcover", "hdivider", "hpick", "roof_297", "leftcover_152", "enginecover_295", "tankcover_346", "crawler_289")
