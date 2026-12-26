"""콤바인 모형들이 같이 쓰는 색과 그리는 도구 (yh6115.py 예취부, combine.py 전체, yh1150.py 보통형 콤바인)."""
import math

import numpy as np

from soup import *  # noqa: F403

RED, REDD, WHITE, BLACK, FRAME = (0.60, 0.035, 0.10), (0.48, 0.03, 0.08), (0.90, 0.905, 0.90), (0.125, 0.13, 0.145), (0.175, 0.185, 0.21)
CASE, IRON, DARK, STEEL, BLADE = (0.62, 0.65, 0.67), (0.36, 0.39, 0.43), (0.24, 0.26, 0.29), (0.70, 0.72, 0.75), (0.78, 0.80, 0.82)
TINE, RUBBER, GOLD, LAMP, AMBER = (0.86, 0.86, 0.82), (0.10, 0.105, 0.12), (0.80, 0.70, 0.42), (0.86, 0.90, 0.95), (0.95, 0.52, 0.10)
CHAIN, GREY, PLATE = (0.42, 0.40, 0.36), (0.52, 0.55, 0.58), (0.30, 0.32, 0.35)
GLASS, MESHC, BODY, YELLOW, BLUE = (0.20, 0.27, 0.31), (0.33, 0.31, 0.28), (0.21, 0.225, 0.255), (0.88, 0.66, 0.12), (0.16, 0.30, 0.58)
WIRE, BRASS, HOT, SILVER = (0.16, 0.16, 0.17), (0.78, 0.62, 0.30), (0.62, 0.52, 0.42), (0.80, 0.82, 0.84)
bar_ = bar


def slab(points, a, b, color, axis="y"):
    """윤곽을 a..b 두께로 민 판. axis가 y면 (x, z) 윤곽, z면 (x, y) 윤곽. 오목해도 된다."""
    p = np.asarray(points, float)
    if np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]) < 0:
        p = p[::-1]
    tri, left = [], list(range(len(p)))
    cross = lambda i, j, k: (p[j][0] - p[i][0]) * (p[k][1] - p[i][1]) - (p[j][1] - p[i][1]) * (p[k][0] - p[i][0])
    while len(left) > 3:
        for m in range(len(left)):
            i, j, k = left[m - 1], left[m], left[(m + 1) % len(left)]
            if cross(i, j, k) > 1e-9 and not any(cross(i, j, q) >= 0 and cross(j, k, q) >= 0 and cross(k, i, q) >= 0 for q in left if q not in (i, j, k)):
                tri.append((i, j, k)); left.pop(m); break
        else:
            left.pop()
    tri.append(tuple(left))
    at = (lambda q, t: np.array([q[0], t, q[1]])) if axis == "y" else (lambda q, t: np.array([q[0], q[1], t]))
    up = np.array((0, 1, 0) if axis == "y" else (0, 0, 1), float)
    lo, hi = np.array([at(q, a) for q in p]), np.array([at(q, b) for q in p])
    def face(pts, n, t):
        t = [x if np.cross(pts[x[1]] - pts[x[0]], pts[x[2]] - pts[x[0]]) @ n > 0 else x[::-1] for x in t]
        return Raw(pts, np.tile(n, (len(pts), 1)), color, t)
    out = [face(hi, up, tri), face(lo, -up, tri)]
    for i in range(len(p)):
        j = (i + 1) % len(p)
        e = np.array([lo[i], lo[j], hi[j], hi[i]])
        d = p[j] - p[i]
        n = at((d[1], -d[0]), 0.0)
        n = n / np.linalg.norm(n)
        out.append(face(e, n, [(0, 1, 2), (0, 2, 3)]))
    return join(out)


def pill(a, b, ra, rb, n=10):
    """두 원을 감싼 윤곽 (체인케이스, 벨트 덮개)."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = math.atan2(*(b - a)[::-1])
    h = math.acos((ra - rb) / np.linalg.norm(b - a))
    arc = lambda c, r, s, e: [(c[0] + r * math.cos(x), c[1] + r * math.sin(x)) for x in np.linspace(s, e, n)]
    return arc(a, ra, t + h, t + 2 * math.pi - h) + arc(b, rb, t - h, t + h)


def gon(c, r, n, start=0.0):
    return [(c[0] + r * math.cos(start + 2 * math.pi * i / n), c[1] + r * math.sin(start + 2 * math.pi * i / n)) for i in range(n)]


def disc(r, a, b, color, at, axis=(0, 1, 0), n=20, c=0.0):
    return drum(r, a, b, color, at, axis, n, c)


def hexbolt(at, axis, r=9, h=9, color=GOLD):
    return drum(r, 0, h, color, at, axis, 6)


def ribs(at, r, length, axis, k, color, w=7):
    """주물 관의 테."""
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    return [disc(r + 5, -w / 2, w / 2, color, np.asarray(at, float) + a * length * (i + 0.5) / k, a, 18) for i in range(k)]


def flange(at, axis, size, t, color, up=(0, 1, 0), bolts=True):
    """네 귀가 있는 네모 플랜지."""
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    at = np.asarray(at, float)
    s = np.cross(a, up); s /= np.linalg.norm(s); v = np.cross(s, a)
    out = [bar(at - a * t / 2, at + a * t / 2, size, size * 0.72, color, up), bar(at - a * t / 2, at + a * t / 2, size * 0.72, size, color, up)]
    for i in (-1, 1):
        for j in (-1, 1):
            p = at + (s * i + v * j) * size * 0.39
            out.append(disc(size * 0.125, -t / 2 - 1, t / 2 + 1, color, p, a, 12))
            if bolts:
                out.append(hexbolt(p + a * (t / 2 + 1), a, 8, 8))
    return join(out)


def sprocket(r, t, color, at, teeth, axis=(0, 1, 0), hub=0.0):
    pts = []
    for i in range(teeth):
        a, s = 2 * math.pi * i / teeth, 2 * math.pi / teeth
        for k, q in ((-0.3, r * 0.84), (-0.12, r), (0.12, r), (0.3, r * 0.84)):
            pts.append((q * math.cos(a + s * k), q * math.sin(a + s * k)))
    w = slab(pts, -t / 2, t / 2, color)
    if hub:
        w = join(w, disc(hub, -t, t, color, (0, 0, 0), n=14))
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    d = np.cross((0, 1, 0), a)
    if np.linalg.norm(d) > 1e-6:
        w = w.turn(d, math.degrees(math.acos(max(-1, min(1, a[1])))))
    return w.move(*at)


def smooth(points, k):
    """닫힌 길을 k 간격으로 고르게."""
    p = np.asarray(points, float)
    p = np.vstack([p, p[:1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    m = max(6, int(round(s[-1] / k)))
    at = np.arange(m) * s[-1] / m
    return np.stack([np.interp(at, s, p[:, i]) for i in range(p.shape[1])], 1)


def loop(points, y, pitch, w, h, color, lug=0.0, every=2, lugc=None, side=1):
    """(x, z) 닫힌 길을 도는 체인. lug면 바깥쪽으로 삼각 돌기 (하부반송 체인)."""
    q = smooth(points, pitch)
    c = q.mean(0)
    area = np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])
    out = []
    for i in range(len(q)):
        a, b = q[i], q[(i + 1) % len(q)]
        d = (b - a) / np.linalg.norm(b - a)
        n = np.array([d[1], -d[0]]) * (1 if area > 0 else -1) * side
        a3, b3 = np.array([a[0] + d[0] * 2, y, a[1] + d[1] * 2]), np.array([b[0] - d[0] * 2, y, b[1] - d[1] * 2])
        out.append(bar(a3, b3, w, h, color))
        if lug and i % every == 0:
            m = (a + b) / 2
            base, tip = m + n * w * 0.4, m + n * (w * 0.5 + lug)
            out.append(slab([base - d * pitch * 0.42, base + d * pitch * 0.42, tip], y - h * 0.42, y + h * 0.42, lugc or color))
    return join(out)


def around(path, r):
    """길 양쪽을 감싼 윤곽: 체인이 도는 자리 (양 끝은 둥글게)."""
    p = [np.asarray(q, float) for q in path]
    left, right = [], []
    for i, q in enumerate(p):
        d = (p[min(i + 1, len(p) - 1)] - p[max(i - 1, 0)])
        d = d / np.linalg.norm(d)
        n = np.array([-d[1], d[0]])
        left.append(q + n * r); right.append(q - n * r)
    def cap(c, d):
        t = math.atan2(d[1], d[0])
        return [c + r * np.array([math.cos(t + x), math.sin(t + x)]) for x in np.linspace(-math.pi / 2, math.pi / 2, 7)[1:-1]]
    d0, d1 = p[0] - p[1], p[-1] - p[-2]
    return right + cap(p[-1], d1) + left[::-1] + cap(p[0], d0)


def sheet(points, color, t=4):
    """얇은 판 하나 (네모나 세모, 양면)."""
    p = np.asarray(points, float)
    n = np.cross(p[1] - p[0], p[2] - p[0]); n /= np.linalg.norm(n)
    out = []
    for s in (1, -1):
        tri = [(0, i, i + 1) for i in range(1, len(p) - 1)]
        out.append(Raw(p + n * s * t / 2, np.tile(n * s, (len(p), 1)), color, tri if s > 0 else [x[::-1] for x in tri]))
    return join(out)


def bar(a, b, w, h, color, up=(0, 1, 0)):
    """각관. up이 길이 방향과 나란하면 다른 쪽을 위로 본다."""
    d = np.asarray(b, float) - np.asarray(a, float)
    if np.linalg.norm(np.cross(d / np.linalg.norm(d), up)) < 0.05:
        up = (1, 0, 0) if abs(d[0]) < np.linalg.norm(d) * 0.7 else (0, 1, 0)
    return bar_(a, b, w, h, color, up)


def side(points, z0, z1, color):
    """옆에서 본 윤곽 (x, y)을 z0..z1 두께로."""
    return slab(points, min(z0, z1), max(z0, z1), color, "z")


def flat(points, y0, y1, color):
    """위에서 본 윤곽 (x, z)을 y0..y1 두께로."""
    return slab(points, y0, y1, color)


def front(points, x0, x1, color):
    """앞에서 본 윤곽 (z, y)을 x0..x1 두께로."""
    r = slab(points, 0, x1 - x0, color, "z")           # (z, y, x) → (x, y, z)
    return Raw(r.p[:, ::-1] + (x0, 0, 0), r.n[:, ::-1], r.c, r.t[:, ::-1])


def loft(rows, color, caps=True):
    """닫힌 단면들을 이은 모양. 단면마다 점 수가 같아야 한다. 바깥이 앞면이 되게 스스로 고친다."""
    g = np.array([[*r, r[0]] for r in rows], float)
    s = surf(g, lambda i, j: color)
    mid = np.array([np.mean(r, axis=0) for r in rows]).mean(0)
    a = s.p[s.t]
    vol = np.einsum("ij,ij->i", np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), a.mean(1) - mid).sum()
    if vol < 0:
        s = Raw(s.p, -s.n, s.c, s.t[:, ::-1])
    out = [s]
    if caps:
        for r, other in ((rows[0], rows[1]), (rows[-1], rows[-2])):
            p = np.asarray(r, float)
            n = np.cross(p[1] - p[0], p[2] - p[0]) + 1e-9
            for i in range(2, len(p) - 1):
                n = n + np.cross(p[i] - p[0], p[i + 1] - p[0])
            n /= np.linalg.norm(n)
            if n @ (p.mean(0) - np.mean(other, axis=0)) < 0:
                p, n = p[::-1], -n
            out.append(Raw(p, np.tile(n, (len(p), 1)), color, [(0, i, i + 1) for i in range(1, len(p) - 1)]))
    return join(out)


def belt(wheels, z, w=16, t=10, color=RUBBER, n=12):
    """바퀴들(x, y, 반지름)을 감은 벨트: 바깥 껍질."""
    pts = [(x + (r + t / 2) * math.cos(a), y + (r + t / 2) * math.sin(a)) for x, y, r in wheels for a in np.arange(n * 2) * math.pi / n]
    h = convex(pts)
    return join([bar((*a, z), (*b, z), w, t, color, np.cross((0, 0, 1), (*(np.asarray(b) - a), 0))) for a, b in zip(h, h[1:] + h[:1])])


def convex(points):
    p = sorted(set((round(x, 2), round(y, 2)) for x, y in points))
    half = []
    for row in (p, p[::-1]):
        h = []
        for q in row:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (q[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0]) <= 0:
                h.pop()
            h.append(q)
        half += h[:-1]
    return half


def pulley(x, y, r, z0, z1, color=IRON, grooves=1, hub=None, n=26, axis=(0, 0, 1), at=None):
    """벨트 풀리: 홈이 있는 바퀴와 허브."""
    w = (z1 - z0) / grooves
    prof = [(0, z0 + w * 0.12), (r * 0.8, z0 + w * 0.12), (r * 0.82, z0)]
    for i in range(grooves):
        a = z0 + w * i
        prof += [(r, a), (r, a + w * 0.12), (r * 0.9, a + w * 0.5), (r, a + w * 0.88)]
    prof += [(r, z1), (r * 0.82, z1), (r * 0.8, z1 - w * 0.12), (0, z1 - w * 0.12)]
    c = (x, y, 0) if at is None else at
    h = hub or max(16, r * 0.24)
    return join(spin(prof, color, c, axis, n), drum(h, z0 - 6, z1 + 8, STEEL, c, axis, 14))


def vloop(points, z, pitch, w, h, color, **k):
    """옆에서 본 길 (x, y)을 도는 체인."""
    return loop([(x, y) for x, y in points], -z, pitch, w, h, color, **k).turn((1, 0, 0), -90)


def screw(a, b, r, pitch, color, core=None, n=14, t=3):
    """오거: 축과 나사 날개."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ln = np.linalg.norm(b - a)
    d = (b - a) / ln
    u = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0)); u /= np.linalg.norm(u)
    v = np.cross(d, u)
    k = max(8, int(ln / pitch * n))
    core = core or r * 0.28
    th = np.arange(k + 1) * 2 * math.pi / n
    s = np.linspace(0, ln, k + 1)
    ring = np.cos(th)[:, None] * u + np.sin(th)[:, None] * v
    inner, outer = a + d * s[:, None] + ring * core * 0.9, a + d * s[:, None] + ring * r
    g = np.stack([inner, outer], 1)
    f = surf(g, lambda i, j: color)
    back = Raw(f.p + d * t, -f.n, f.c, f.t[:, ::-1])
    return join(sweep([a, b], core, STEEL, 10), f, back)


def shell(points, z0, z1, color, t=4):
    """옆에서 본 꺾인 선 (x, y)을 z0..z1로 민 얇은 판 (덮개, 홈통)."""
    return join([sheet([(*a, z0), (*b, z0), (*b, z1), (*a, z1)], color, t) for a, b in zip(points, points[1:])])


def nut(x, y, z, s=1, r=9, color=GOLD):
    return hexbolt((x, y, z), (0, 0, s), r, 8, color)


def keep(r, ok):
    """가운데가 ok인 삼각형만."""
    t = r.t[ok(r.p[r.t].mean(1))]
    used = np.unique(t)
    at = np.zeros(len(r.p), int); at[used] = np.arange(len(used))
    return Raw(r.p[used], r.n[used], r.c[used], at[t])


def roller(x, y, r, z0, z1, color=IRON, n=22):
    """가운데가 파인 바퀴 한 쌍."""
    m, w = (z0 + z1) / 2, (z1 - z0) * 0.26
    c = (x, y, 0)
    return join(spin([(0, z0 + 16), (r * 0.45, z0 + 16), (r * 0.72, z0 + 6), (r * 0.86, z0), (r, z0), (r, z0 + w), (r * 0.5, z0 + w + 14), (r * 0.5, z1 - w - 14), (r, z1 - w), (r, z1), (r * 0.86, z1), (r * 0.72, z1 - 6), (r * 0.45, z1 - 16), (0, z1 - 16)], color, c, n=n), drum(r * 0.3, z1 - 16, z1 + 6, STEEL, c, n=12))


def cylinder(a, b, r, color=BLACK, rod=0.42, k=0.6):
    """유압 실린더: 통과 봉, 양 끝 고리."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    m = a + (b - a) * k
    s = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (0, 0, 1)); s /= np.linalg.norm(s)
    return join(sweep([a + d * r * 0.6, m], r, color, 16), sweep([m - d * 14, m], r * 1.14, color, 16), sweep([m, b - d * r * 0.6], r * rod, SILVER, 12), *[drum(r * 0.72, -r * 0.7, r * 0.7, color, p, s, 14) for p in (a, b)], sweep([a + d * r * 1.6 + s * r, a + d * r * 1.6 + s * r * 1.7], r * 0.3, BRASS, 8))


def rim(points, z, h, color, top=0.0):
    """겉 커버: 윤곽을 안으로 조금 들인 볼록한 판 (바깥이 오른쪽)."""
    p = np.asarray(points, float); c = p.mean(0)
    k = lambda f: [(*(c + (q - c) * f), 0) for q in p]
    rows = [[(x, y, z + dz) for x, y, _ in k(f)] for f, dz in ((1, h), (1, h * 0.3), (0.975, 0))]
    return loft(rows, color, False), rows[-1]


def disc_hole(points, z, c, r, color, n=40):
    """바깥 윤곽과 둥근 구멍 사이를 채운 판 (오른쪽을 본다)."""
    p = [np.asarray(q[:2], float) for q in points]
    ring = []
    for i in range(n):                                 # 각도마다 바깥 윤곽과 만나는 곳
        a = 2 * math.pi * i / n
        d = np.array((math.cos(a), math.sin(a)))
        best = None
        for u, v in zip(p, p[1:] + p[:1]):
            m = np.array([d, u - v]).T
            if abs(np.linalg.det(m)) < 1e-9:
                continue
            t, s = np.linalg.solve(m, u - c)
            if t > 0 and -1e-6 <= s <= 1 + 1e-6:
                best = max(best or 0, t)
        ring.append((c + d * r, c + d * best))
    for q in p:                                        # 모서리가 잘리지 않게
        a = math.atan2(*(q - c)[::-1]) % (2 * math.pi)
        ring.append((c + (q - c) / np.linalg.norm(q - c) * r, q))
    ring.sort(key=lambda x: math.atan2(*(x[0] - c)[::-1]) % (2 * math.pi))
    out = []
    for (a, b), (e, f) in zip(ring, ring[1:] + ring[:1]):
        out.append(sheet([(*a, z), (*b, z), (*f, z), (*e, z)], color, 5))
    return join(out)


def run(a, b, r, y, lug, color, pitch=48):
    """두 자리 사이를 비스듬히 도는 배출 체인."""
    ln = np.linalg.norm((b - a)[[0, 2]])
    c = loop(around([(0, 0), (ln, 0)], r), 0, pitch, 12, 24, color, lug, 1, color)
    d = b - a
    c = c.turn((0, 0, 1), math.degrees(math.atan2(d[1], ln)))
    return c.turn((0, 1, 0), -math.degrees(math.atan2(d[2], d[0]))).move(*(a + (0, y, 0)))


def plugs(path, k, r=9, color=WIRE, size=17):
    """배선 묶음: 길을 따라 커넥터가 달린 전선."""
    q = curve(path, 40)
    at = q[np.linspace(3, len(q) - 4, k).astype(int)]
    return [sweep(q, r, color, 8), *[g for i, p in enumerate(at) for g in (sweep([p, p + (0, 34 * (1 if i % 2 else -1), 20)], r * 0.5, color, 6), block(*[v for c, h in zip(p + (0, 44 * (1 if i % 2 else -1), 24), (size, size * 0.7, size * 0.8)) for v in (c - h, c + h)], GREY if i % 3 else TINE, 3))]]


def tracks(S, I, T, E, z, width, links, rT, rE, carriers, guides, frame, rC=60.0, teeth=8, up=0.0, spokes=0, low=54.0):
    """크롤러 한 벌: 왼쪽 것을 조각 이름별로 돌려준다 (crawler sprocket idler rollers equalizers carriers guides frame).

    바퀴 수와 순서는 부품책의 트랙롤러 · 이퀄라이저 그림과 수량 칸, 자리는 트랙프레임 그림과 실물 옆모습에서 잰 비율이다.
    S 스프로킷 · I 아이들러 (x, y, 반지름), T 트랙롤러 x들, E 이퀄라이저 [(지점 x, 축까지 거리)], z 크롤러 가운데, links 크롤러 링크 수,
    carriers 윗롤러 x들, guides 크롤러가이드 [(앞, 뒤, [볼트 자리])], frame {hump: 스윙이 붙는 x들, tube: 아이들러가 드나드는 각관 (앞, 뒤)},
    up 이퀄라이저 지점이 축보다 높은 만큼(삼각 암), spokes 아이들러 살 수(0이면 한 덩이 바퀴), low 크롤러 안쪽 바닥 높이.
    """
    RY, EY = low + rT, low + rE
    top = lambda x: S[1] + S[2] + (I[1] + I[2] - S[1] - S[2]) * (x - S[0]) / (I[0] - S[0])
    ring = lambda x, y, r: [(x + r * math.cos(a), y + r * math.sin(a)) for a in np.arange(48) * math.pi / 24]
    c = np.asarray(convex([q for w in (S, I, (T[0], RY, rT), (T[-1], RY, rT)) for q in ring(*w)]), float)
    size = np.linalg.norm(np.diff(np.vstack([c, c[:1]]), axis=0), axis=1).sum()
    P = smooth(c, size / (2 * links))
    mid, out = P.mean(0), {}
    belt = []
    for i, a in enumerate(P):
        b = P[(i + 1) % len(P)]
        d = (b - a) / np.linalg.norm(b - a)
        n = np.array((-d[1], d[0]))
        n = n if n @ (a - mid) > 0 else -n
        at = lambda q, k, s, dz: np.array((*(q + n * k + d * s), z + dz))
        belt.append(bar(at(a, 14, 0, 0), at(b, 14, 0, 0), width, 26, RUBBER, (*n, 0)))
        if i % 2:
            continue
        m, s = (a + b) / 2, 1 if i % 4 else -1
        belt += [bar(at(m, 46, -19, s * (width / 4 + 4)), at(m, 46, 19, s * (width / 4 + 4)), width / 2 - 8, 40, RUBBER, (*n, 0)), bar(at(m, 30, -16, 0), at(m, 30, 16, 0), width, 16, RUBBER, (*n, 0))]
        belt += [bar(at(m, -12, -17, k * 40), at(m, -12, 17, k * 40), 26, 30, RUBBER, (*n, 0)) for k in (-1, 1)]
    out["crawler"] = belt

    t = [(S[2] * q * math.cos(a), S[2] * q * math.sin(a)) for i in range(teeth) for a, q in ((2 * math.pi * (i + k) / teeth, f) for k, f in ((-0.34, 0.76), (-0.15, 1.0), (0.15, 1.0), (0.34, 0.76)))]
    out["sprocket"] = [side([(S[0] + x, S[1] + y) for x, y in t], z - 17, z + 17, IRON), drum(S[2] * 0.62, z - 26, z + 26, DARK, (*S[:2], 0), n=28, c=5), drum(S[2] * 0.4, z - 66, z + 40, DARK, (*S[:2], 0), n=22, c=5), drum(S[2] * 0.24, z + 40, z + 72, STEEL, (*S[:2], 0), n=6)]
    out["sprocket"] += [nut(S[0] + S[2] * 0.52 * math.cos(a), S[1] + S[2] * 0.52 * math.sin(a), z + 26, 1, 7, STEEL) for a in np.arange(12) * math.pi / 6]

    r, at = I[2], (I[0], I[1], 0)
    if spokes:
        w = [spin([(r, z - 25), (r, z + 25), (r * 0.82, z + 25), (r * 0.82, z - 25), (r, z - 25)], IRON, at, n=34), drum(r * 0.32, z - 34, z + 34, IRON, at, n=22, c=4)]
        for a in np.arange(spokes) * 2 * math.pi / spokes + 0.3:
            u = np.array((math.cos(a), math.sin(a), 0))
            w.append(bar(np.array((*I[:2], z)) + u * r * 0.26, np.array((*I[:2], z)) + u * r * 0.85, 26, r * 0.2, IRON, (0, 0, 1)))
        w += [drum(24, z - 60, z + 60, STEEL, at, n=14)]
        for k in (-1, 1):                              # 아이들러 축을 잡고 프레임으로 들어가는 둥근 봉 둘
            w += [drum(15, T[-1] - 60, I[0] + 14, STEEL, (0, I[1], z + k * 52), (1, 0, 0), 14), side(pill((I[0] - 34, I[1]), (I[0] + 6, I[1]), 26, 24), z + k * 40, z + k * 64, FRAME), nut(*I[:2], z + k * 64, k, 14, STEEL)]
        w += [drum(9, T[-1] - 40, I[0] - r - 6, STEEL, (0, I[1], z), (1, 0, 0), 10), nut_x(I[0] - r - 26, I[1], z), block(I[0] - r - 20, I[0] - r - 6, I[1] - 18, I[1] + 18, z - 62, z + 62, FRAME, 2)]
    else:
        w = [spin([(0, z - 32), (r * 0.36, z - 32), (r * 0.48, z - 18), (r * 0.74, z - 18), (r * 0.8, z - 36), (r, z - 36), (r, z + 36), (r * 0.8, z + 36), (r * 0.74, z + 18), (r * 0.48, z + 18), (r * 0.36, z + 32), (0, z + 32)], IRON, at, n=30)]
        for k in (-1, 1):
            w += [drum(r * 0.42, min(z + k * 32, z + k * 46), max(z + k * 32, z + k * 46), DARK, at, n=22, c=3), side(pill((I[0] - 150, I[1]), (I[0] + 4, I[1]), 38, 26), z + k * 46, z + k * 60, FRAME), nut(*I[:2], z + k * 60, k, 14, STEEL)]
        w += [bar((T[-1] - 120, I[1], z), (I[0] - 104, I[1], z), 78, 70, FRAME), drum(10, T[-1] - 330, I[0] - 110, STEEL, (0, I[1] - 6, z + 66), (1, 0, 0), 10), nut_x(T[-1] - 326, I[1] - 6, z + 66), nut_x(T[-1] + 14, I[1] - 6, z + 66)]
    out["idler"] = w

    shaft = lambda x, y: drum(15, z - 214, z - 84, STEEL, (x, y, 0), n=12)
    out["rollers"] = [g for x in T for g in (roller(x, RY, rT, z - 92, z + 92, IRON, 24), shaft(x, RY))]
    eq = []
    for n, (x, h) in enumerate(E):
        py, ax = EY + 6 + up, (x - h, x + h)
        for q in ax:
            eq += [roller(q, EY, rE, z - 90, z + 90, IRON, 24), hexbolt((q, EY, z + 90), (0, 0, 1), 14, 14, STEEL), drum(rE * 0.56, z - 42, z + 42, FRAME, (q, EY, 0), n=20, c=4)]
        hull = convex(ring(ax[0], EY, rE * 0.5) + ring(ax[1], EY, rE * 0.5) + ring(x, py, 40))
        eq += [side(hull, z + k - 7, z + k + 7, FRAME) for k in (-26, 26)] if up else [side(hull, z - 26, z + 26, FRAME)]
        eq += [drum(38, z - 50, z + 50, FRAME, (x, py, 0), n=22, c=4), drum(26, z + 50, z + 60, IRON, (x, py, 0), n=20, c=3), hexbolt((x, py, z + 60), (0, 0, 1), 13, 12, STEEL), drum(20, z - 214, z - 50, STEEL, (x, py, 0), n=14)]
        a, b = ax[0] - 24, ax[1] + 24                  # 이퀄라이저에 볼트로 붙은 크롤러가이드
        eq += [side([(a, low + 42), (a + 46, low + 8), (b - 46, low + 8), (b, low + 42), (b - 16, low + 52), (b - 60, low + 28), (a + 60, low + 28), (a + 16, low + 52)], z - 14, z + 14, BLACK), side([(x - 34, low + 24), (x + 34, low + 24), (x + 22, EY), (x - 22, EY)], z - 12, z + 12, BLACK)]
    out["equalizers"] = eq

    out["carriers"] = [g for x in carriers for g in (roller(x, top(x) - rC - 1, rC, z - 76, z + 76, IRON, 20), bar((x, top(x) - rC - 1, 290), (x, top(x) - rC - 1, z - 70), 38, 38, FRAME))]
    out["guides"] = [g for a, b, pins in guides for g in (
        side([(a, low + 52), (a + 60, low + 8), (b - 60, low + 8), (b, low + 52), (b - 16, low + 62), (b - 74, low + 32), (a + 74, low + 32), (a + 16, low + 62)], z - 14, z + 14, BLACK),
        *[k for p in pins for k in (bar((p, low + 24, z), (p, RY + 70, z), 26, 32, BLACK, (0, 0, 1)), drum(24, z - 20, z + 20, BLACK, (p, RY + 74, 0), n=16), hexbolt((p, RY + 74, z + 20), (0, 0, 1), 12, 11, STEEL))])]

    a, b, h0 = T[0] - 70, T[-1] + 70, z - 162
    fr = [side([(a, RY + 26), (a, RY + 122), (a + 24, RY + 134), (b, RY + 134), (b, RY + 26), (b - 30, RY - 6), (a + 30, RY - 6)], h0 - 44, h0 + 44, FRAME)]
    fr += [disc(34, h0 - 50, z - 104, FRAME, (x, RY, 0), (0, 0, 1), 18) for x in T] + [disc(36, h0 - 50, z - 98, FRAME, (x, EY + 6 + up, 0), (0, 0, 1), 18) for x, _ in E]
    fr += [disc(19, h0, z - 18, FRAME, (p, RY + 74, 0), (0, 0, 1), 12) for _, _, pins in guides for p in pins]
    for x in frame.get("hump", ()):
        fr += [side([(x - 130, RY + 120), (x - 52, RY + 258), (x + 52, RY + 258), (x + 130, RY + 120)], h0 + k - 4, h0 + k + 4, FRAME) for k in (-42, 42)] + [disc(32, h0 - 56, h0 + 54, STEEL, (x, RY + 214, 0), (0, 0, 1), 18)]
    if "tube" in frame:
        p, q = frame["tube"]
        fr += [bar((p, I[1], z), (q, I[1], z), 104, 96, FRAME), bar((q, I[1], z), (q + 2, I[1], z), 82, 74, BLACK)] + [bar((x, I[1] - 20, h0), (x, I[1] - 20, z - 48), 20, 110, FRAME) for x in (p + 40, q - 60)]
    elif spokes:                                       # 아이들러 봉이 드나드는 관 둘과 깊은 뒤 판
        fr += [g for k in (-52, 52) for g in (disc(25, T[-1] - 150, T[-1] + 60, FRAME, (0, I[1], z + k), (1, 0, 0), 16),)] + [bar((x, I[1], h0), (x, I[1], z + 80), 16, 84, FRAME) for x in (T[-1] - 120, T[-1] + 40)]
        fr += [side([(T[-1] - 330, RY + 120), (T[-1] - 250, I[1] + 62), (T[-1] + 60, I[1] + 62), (T[-1] + 72, RY + 20), (T[-1] - 40, RY)], h0 + 40, h0 + 48, FRAME)]
    out["frame"] = fr
    return out


def nut_x(x, y, z, r=17, h=16):
    """앞뒤로 놓인 봉에 끼운 너트."""
    return hexbolt((x, y, z), (1, 0, 0), r, h, STEEL)
