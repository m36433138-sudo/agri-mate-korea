"""겉판을 진짜 판금처럼 그리는 도구: 굽은 면 위에 윤곽을 그려 잘라 내고, 가장자리를 둥글게 접어 두께를 준다. soup.py의 Raw를 만든다.

면은 F(a, b) → 자리 (n×3)로 적는다. a, b는 mm에 가까운 펼친 좌표라야 삼각형이 고르게 나온다.
윤곽은 (a, b) 또는 (a, b, 모서리 반지름)의 목록이다.
"""
import math

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial import Delaunay

from soup import Raw, join


def through(points):
    """(x, y) 점들을 넘치지 않게 부드럽게 지나는 함수."""
    p = np.array(sorted(map(tuple, points)), float)
    f = PchipInterpolator(p[:, 0], p[:, 1], extrapolate=False)
    return lambda x: f(np.clip(x, p[0, 0], p[-1, 0]))


def area(q):
    q = np.asarray(q, float)
    r = np.roll(q, -1, axis=0)
    return float((q[:, 0] * r[:, 1] - r[:, 0] * q[:, 1]).sum() / 2)


def outline(points, r=0.0, step=30.0, k=5):
    """모서리를 둥글리고 고르게 나눈 닫힌 윤곽 (반시계 방향)."""
    q = [(p[0], p[1], p[2] if len(p) > 2 else r) for p in points]
    out = []
    for i, (a, b, rr) in enumerate(q):
        p, u, v = np.array((a, b), float), np.array(q[i - 1][:2], float), np.array(q[(i + 1) % len(q)][:2], float)
        u, v = u - p, v - p
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        ang = math.acos(max(-1.0, min(1.0, float(u @ v))))
        if rr <= 0 or ang > math.pi - 0.06:
            out.append(p)
            continue
        d = min(rr / math.tan(ang / 2), lu * 0.48, lv * 0.48)
        rr = d * math.tan(ang / 2)
        o = p + (u + v) / np.linalg.norm(u + v) * rr / math.sin(ang / 2)
        s, e = p + u * d - o, p + v * d - o
        turn = math.pi - ang
        n = max(2, min(12, math.ceil(turn / math.pi * 2 * k), math.ceil(rr * turn / 3)))
        sign = 1 if s[0] * e[1] - s[1] * e[0] > 0 else -1
        out += [o + np.array((math.cos(sign * turn * j / n) * s[0] - math.sin(sign * turn * j / n) * s[1], math.sin(sign * turn * j / n) * s[0] + math.cos(sign * turn * j / n) * s[1])) for j in range(n + 1)]
    if area(out) < 0:
        out = out[::-1]
    full = []
    for a, b in zip(out, out[1:] + out[:1]):
        n = max(1, math.ceil(np.linalg.norm(b - a) / step))
        full += [a + (b - a) * j / n for j in range(n)]
    return np.array(full)


def normals2(q, free=None):
    """닫힌 윤곽의 점마다 안쪽을 보는 방향과 늘림 (모서리에서도 일정한 폭으로 들어가게). free(점)이 참인 변은 들이지 않는다(가운데 이음선)."""
    d = np.roll(q, -1, axis=0) - q
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    n = np.c_[-d[:, 1], d[:, 0]]                         # 변마다 왼쪽(안쪽)
    w = np.ones(len(q))
    if free is not None:
        w = np.where(free(q) & free(np.roll(q, -1, axis=0)), 0.0, 1.0)
    out = np.zeros_like(q)
    for i in range(len(q)):
        a, b, wa, wb = n[i - 1], n[i], w[i - 1], w[i]
        m = np.array([a, b])
        det = a[0] * b[1] - a[1] * b[0]
        out[i] = np.linalg.solve(m, (wa, wb)) if abs(det) > 0.02 else (a * wa + b * wb) / max(wa + wb, 1)
        ln = np.linalg.norm(out[i])
        if ln > 2.2:
            out[i] *= 2.2 / ln
    return out, w


def within(p, loop):
    """점들이 닫힌 윤곽 안에 있는가."""
    x, y = p[:, 0][:, None], p[:, 1][:, None]
    a, b = loop, np.roll(loop, -1, axis=0)
    c = (a[:, 1] > y) != (b[:, 1] > y)
    with np.errstate(divide="ignore", invalid="ignore"):
        hit = c & (x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0])
    return hit.sum(1) % 2 == 1


def far(p, loop):
    """윤곽까지의 거리."""
    a, b = loop, np.roll(loop, -1, axis=0)
    d = b - a
    t = np.clip(((p[:, None] - a) * d).sum(2) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
    return np.linalg.norm(p[:, None] - a - d * t[..., None], axis=2).min(1)


class Skin:
    """굽은 면 하나. out은 바깥을 대충 가리키는 방향(또는 자리마다 방향을 주는 함수)."""

    def __init__(self, f, out=(0, 1, 0), e=1.5):
        self.f, self.out, self.e = f, out, e

    def at(self, q, off=0.0):
        """면 위의 자리, 바깥 법선. off만큼 바깥으로 띄운다."""
        q = np.atleast_2d(np.asarray(q, float))
        e = self.e
        p = self.f(q[:, 0], q[:, 1])
        n = np.cross(self.f(q[:, 0] + e, q[:, 1]) - self.f(q[:, 0] - e, q[:, 1]), self.f(q[:, 0], q[:, 1] + e) - self.f(q[:, 0], q[:, 1] - e))
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        o = self.out(p) if callable(self.out) else np.asarray(self.out, float)
        n = np.where((n * o).sum(1, keepdims=True) < 0, -n, n)
        return p + n * np.asarray(off, float).reshape(-1, 1), n


def fill(s, loop, holes=(), color=(1, 0, 0), step=60.0, off=0.0, folds=(), back=0.0, dark=(0.12, 0.12, 0.13)):
    """윤곽 안을 삼각형으로 채운다. folds는 꺾인 선들: 그 선을 따라 변이 놓이게 점을 넣는다. back은 안쪽 면을 그만큼 뒤에."""
    loops = [np.asarray(loop, float), *[np.asarray(h, float) for h in holes]]
    lo, hi = loops[0].min(0), loops[0].max(0)
    h = step * 0.866
    g = np.array([(x + (step / 2 if j % 2 else 0), y) for j, y in enumerate(np.arange(lo[1] + h * 0.6, hi[1], h)) for x in np.arange(lo[0] + step * 0.3, hi[0], step)]).reshape(-1, 2)
    line = []
    for f in folds:
        f = np.asarray(f, float)
        for a, b in zip(f, f[1:]):
            n = max(1, math.ceil(np.linalg.norm(b - a) / 26))
            line += [a + (b - a) * k / n for k in range(n)]
        line.append(f[-1])
    keep = lambda p, gap: np.logical_and.reduce([within(p, loops[0]), *[~within(p, q) for q in loops[1:]], *[far(p, q) > gap for q in loops]])
    line = np.array(line).reshape(-1, 2)
    if len(line):
        line = line[keep(line, 2.5)]
    if len(g):
        g = g[keep(g, step * 0.42)]
    if len(line) and len(g):
        g = g[np.linalg.norm(g[:, None] - line, axis=2).min(1) > step * 0.36]
    p = np.vstack([*loops, line, g])
    t = Delaunay(p, qhull_options="Qbb Qc QJ").simplices if len(p) > 3 else np.array([[0, 1, 2]])
    m = p[t].mean(1)
    a2 = np.abs(np.cross(np.c_[p[t[:, 1]] - p[t[:, 0]], np.zeros(len(t))], np.c_[p[t[:, 2]] - p[t[:, 0]], np.zeros(len(t))])[:, 2])
    t = t[np.logical_and.reduce([within(m, loops[0]), *[~within(m, q) for q in loops[1:]], a2 > 0.05])]
    x, n = s.at(p, off)
    flat = np.cross(x[t[:, 1]] - x[t[:, 0]], x[t[:, 2]] - x[t[:, 0]])
    t = np.where((flat * n[t].mean(1)).sum(1, keepdims=True) < 0, t[:, ::-1], t)
    r = Raw(x, n, color, t)
    return join(r, Raw(x - n * back, -n, dark, t[:, ::-1])) if back else r


def fold(s, base, inn, w, color, r=5.0, deep=16.0, k=3):
    """가장자리를 안쪽으로 둥글게 접은 띠. base: 접기 시작하는 점들, inn: 안쪽을 보는 방향(normals2)."""
    out = -inn
    _, n = s.at(base)
    e = 1.0
    a, _ = s.at(base)
    b, _ = s.at(base + out * e)
    side = b - a
    side /= np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-9)
    rows = []
    for j in range(k + 1):
        q = math.pi / 2 * j / k
        p, _ = s.at(base + out * r * math.sin(q))
        rows.append((p - n * r * (1 - math.cos(q)), n * math.cos(q) + side * math.sin(q)))
    if deep > r:
        p, _ = s.at(base + out * r)
        rows.append((p - n * deep, side))
    m, u = len(base), len(rows)
    p, nn = np.vstack([q[0] for q in rows]), np.vstack([q[1] for q in rows])
    t = []
    for j in range(u - 1):
        for i in range(m):
            if w[i] == 0:
                continue
            i2 = (i + 1) % m
            t += [(j * m + i, j * m + i2, (j + 1) * m + i2), (j * m + i, (j + 1) * m + i2, (j + 1) * m + i)]
    t = np.array(t)
    f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    t = np.where((f * nn[t].mean(1)).sum(1, keepdims=True) < 0, t[:, ::-1], t)
    return Raw(p, nn, color, t)


def plate(s, points, holes=(), color=(1, 0, 0), step=60.0, edge=30.0, r=5.0, deep=16.0, round_=0.0, folds=(), back=6.0, free=None, off=0.0, k=3):
    """굽은 면에서 오려 낸 판: 윤곽과 구멍의 가장자리를 둥글게 접는다."""
    z = s if not off else Skin(lambda a, b: s.at(np.c_[a, b], off)[0], s.out)
    out, loops = [], []
    for i, q in enumerate((points, *holes)):
        q = outline(q, round_, edge)
        n, w = normals2(q, free)
        if i:
            n = -n
        base = q + n * r
        loops.append(base)
        out.append(fold(z, base, n, w, color, r, deep, k))
    return join(fill(z, loops[0], loops[1:], color, step, 0.0, folds, back), *out)


def recess(s, outer, inner, color, d0=0.0, d1=22.0, wall=10.0, step=24.0):
    """구멍 둘레를 안으로 비스듬히 접은 테: 바깥 윤곽(깊이 d0)에서 안쪽 윤곽(깊이 d1)까지, 끝은 wall만큼 더 꺾는다. 두 윤곽의 점 수는 같다."""
    def dense(q):
        q = np.asarray(q, float)
        return q
    a, b = dense(outer), dense(inner)
    pa, na = s.at(a, -d0)
    pb, nb = s.at(b, -d1)
    pc = pb - nb * wall
    out, m = [], len(a)
    cen = pb.mean(0)
    for p, q in ((pa, pb), (pb, pc)):
        e = np.roll(p, -1, axis=0) - p
        n = np.cross(e, q - p)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        n = np.where((n * (cen - p + na * 60)).sum(1, keepdims=True) < 0, -n, n)
        c = n + np.roll(n, 1, axis=0)                     # 점마다: 완만한 곳은 이어지게, 모서리는 각지게
        c /= np.maximum(np.linalg.norm(c, axis=1, keepdims=True), 1e-9)
        for i in range(m):
            j = (i + 1) % m
            v = np.array([p[i], p[j], q[j], q[i]])
            nn = [c[i] if c[i] @ n[i] > 0.9 else n[i], c[j] if c[j] @ n[i] > 0.9 else n[i]]
            t = [(0, 1, 2), (0, 2, 3)]
            f = np.cross(v[1] - v[0], v[2] - v[0])
            if np.linalg.norm(f) < 1e-6:
                f = np.cross(v[2] - v[0], v[3] - v[0])
            if f @ n[i] < 0:
                t = [x[::-1] for x in t]
            out.append(Raw(v, [nn[0], nn[1], nn[1], nn[0]], color, t))
    return join(out)


def cuts(loop, a, b):
    """직선 a→b가 윤곽 안에 있는 구간들 (0..1)."""
    loop = np.asarray(loop, float)
    p, q = loop, np.roll(loop, -1, axis=0)
    d, e = np.subtract(b, a), q - p
    den = d[0] * e[:, 1] - d[1] * e[:, 0]
    ok = np.abs(den) > 1e-9
    w = p[ok] - a
    t = (w[:, 0] * e[ok][:, 1] - w[:, 1] * e[ok][:, 0]) / den[ok]
    u = (w[:, 0] * d[1] - w[:, 1] * d[0]) / den[ok]
    t = np.sort(t[(u >= 0) & (u < 1)])
    return [(t[i], t[i + 1]) for i in range(0, len(t) - 1, 2) if t[i + 1] - t[i] > 1e-4]


def net(s, loop, base, wire, pitch=11.0, w=4.0, off=0.0, turns=(0, 90), step=90.0, up=1.6):
    """촘촘한 망: 바탕판 위에 가는 살을 여러 방향으로. 구멍을 하나씩 뚫지 않아 가볍다."""
    loop = np.asarray(loop, float)
    out = [fill(s, loop, (), base, step, off)]
    c, r = loop.mean(0), np.linalg.norm(loop - loop.mean(0), axis=1).max() + 5
    for k, deg in enumerate(turns):
        d = np.array((math.cos(math.radians(deg)), math.sin(math.radians(deg))))
        m = np.array((-d[1], d[0]))
        for v in np.arange(-math.floor(r / pitch), math.floor(r / pitch) + 1) * pitch:
            a, b = c + m * v - d * r, c + m * v + d * r
            for t0, t1 in cuts(loop, a, b):
                n = max(1, math.ceil((t1 - t0) * 2 * r / step))
                q = np.array([a + (b - a) * (t0 + (t1 - t0) * i / n) for i in range(n + 1)])
                p0, n0 = s.at(q - m * w / 2, off + up + k * 0.5)
                p1, _ = s.at(q + m * w / 2, off + up + k * 0.5)
                t = [x for i in range(n) for x in ((2 * i, 2 * i + 1, 2 * i + 3), (2 * i, 2 * i + 3, 2 * i + 2))]
                p = np.empty((2 * n + 2, 3)); p[::2], p[1::2] = p0, p1
                f = np.cross(p[t[0][1]] - p[t[0][0]], p[t[0][2]] - p[t[0][0]])
                if f @ n0[0] < 0:
                    t = [x[::-1] for x in t]
                out.append(Raw(p, np.repeat(n0, 2, axis=0), wire, t))
    return join(out)


def dots(s, loop, pitch=20.0, r=7.0, color=(0.105, 0.105, 0.115), off=0.8, holes=(), gap=None, n=6):
    """벌집처럼 놓은 구멍 (면에 붙인 어두운 육각 점)."""
    loop = np.asarray(loop, float)
    lo, hi = loop.min(0), loop.max(0)
    h = pitch * 0.866
    g = np.array([(x + (pitch / 2 if j % 2 else 0), y) for j, y in enumerate(np.arange(lo[1], hi[1], h)) for x in np.arange(lo[0], hi[0], pitch)])
    gap = r * 1.2 if gap is None else gap
    g = g[within(g, loop) & (far(g, loop) > gap)]
    for q in holes:
        q = np.asarray(q, float)
        g = g[~within(g, q) & (far(g, q) > gap)]
    a = np.arange(n) * 2 * math.pi / n + math.pi / 6
    q = (g[:, None] + r * np.c_[np.cos(a), np.sin(a)]).reshape(-1, 2)
    p, nn = s.at(q, off)
    t = np.array([(i * n, i * n + j, i * n + j + 1) for i in range(len(g)) for j in range(1, n - 1)])
    f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    t = np.where((f * nn[t[:, 0]]).sum(1, keepdims=True) < 0, t[:, ::-1], t)
    return Raw(p, nn, color, t)


def trace(s, points, off=0.0, step=40.0, close=False):
    """면을 따라가는 선의 자리들 (sweep의 길)."""
    q = [np.asarray(p, float) for p in points] + ([np.asarray(points[0], float)] if close else [])
    path = [a + (b - a) * k / n for a, b in zip(q, q[1:]) for n in [max(1, math.ceil(np.linalg.norm(b - a) / step))] for k in range(n)] + [q[-1]]
    return s.at(np.array(path), off)[0]
