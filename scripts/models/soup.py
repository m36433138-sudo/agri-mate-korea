"""큰 모형(기계 한 대)에 쓰는 가벼운 모양: 굽은 관, 주름 호스, 각관, 곡면, 두께 있는 띠. 삼각형을 바로 만들어 CadQuery보다 훨씬 빠르다.

모양 하나 = Raw(자리, 법선, 색, 삼각형). CadQuery로 만든 것은 solid()로 바꿔 같이 쓴다. 단위는 mm.
"""
import math

import numpy as np
from pygltflib import (GLTF2, Accessor, Attributes, Buffer, BufferView, Material, Mesh, Node, PbrMetallicRoughness,
                       Primitive, Scene)


class Raw:
    def __init__(self, p, n, c, t):
        self.p, self.n, self.t = np.asarray(p, float), np.asarray(n, float), np.asarray(t, int).reshape(-1, 3)
        c = np.asarray(c, float)
        self.c = np.tile(c, (len(self.p), 1)) if c.ndim == 1 else c

    def move(self, x=0, y=0, z=0):
        return Raw(self.p + (x, y, z), self.n, self.c, self.t)

    def turn(self, axis, deg, at=(0, 0, 0)):
        m = rot(axis, deg)
        return Raw((self.p - at) @ m.T + at, self.n @ m.T, self.c, self.t)

    def flip(self):
        """반대쪽(z를 뒤집은 것)."""
        return Raw(self.p * (1, 1, -1), self.n * (1, 1, -1), self.c, self.t[:, ::-1])


def rot(axis, deg):
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    r = math.radians(deg)
    return np.eye(3) + math.sin(r) * k + (1 - math.cos(r)) * k @ k


def join(*rs):
    rs = [r for x in rs for r in (x if isinstance(x, (list, tuple)) else [x])]
    base, t = 0, []
    for r in rs:
        t.append(r.t + base)
        base += len(r.p)
    return Raw(np.vstack([r.p for r in rs]), np.vstack([r.n for r in rs]), np.vstack([r.c for r in rs]), np.vstack(t))


def both(*rs):
    """왼쪽에 만든 것을 오른쪽에도."""
    a = join(*rs)
    return join(a, a.flip())


def solid(w, color, tol=0.8, ang=0.6):
    """CadQuery 모양 → Raw."""
    ps, ns, ts, base = [], [], [], 0
    for s in w.vals():
        for f in s.Faces():
            vs, tri = f.tessellate(tol, ang)
            if not tri:
                continue
            p, t = np.array([v.toTuple() for v in vs]), np.array(tri)
            n, c = np.zeros_like(p), np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
            for k in range(3):
                np.add.at(n, t[:, k], c)
            ln = np.linalg.norm(n, axis=1, keepdims=True)
            ps.append(p); ns.append(np.where(ln > 1e-12, n / np.maximum(ln, 1e-12), [0, 1, 0])); ts.append(t + base)
            base += len(p)
    return Raw(np.vstack(ps), np.vstack(ns), color, np.vstack(ts))


def bent(points, r):
    """꺾인 곳을 반지름 r로 둥글린 길."""
    q = [np.asarray(p, float) for p in points]
    out = [q[0]]
    for a, b, c in zip(q, q[1:], q[2:]):
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        ang = math.acos(max(-1, min(1, float(u @ v))))
        if ang > math.pi - 0.02 or r <= 0:
            out.append(b)
            continue
        d = min(r / math.tan(ang / 2), lu * 0.49, lv * 0.49)
        rr = d * math.tan(ang / 2)
        m = (u + v) / np.linalg.norm(u + v)
        o = b + m * rr / math.sin(ang / 2)
        s, e = b + u * d - o, b + v * d - o
        turn = math.pi - ang
        k = max(2, math.ceil(math.degrees(turn) / 18))
        ax = np.cross(s, e)
        out += [o + rot(ax, math.degrees(turn) * i / k) @ s for i in range(k + 1)]
    return np.array(out + [q[-1]])


def curve(points, n=24):
    """점들을 부드럽게 지나는 길 (호스)."""
    q = np.asarray(points, float)
    q = np.vstack([2 * q[0] - q[1], q, 2 * q[-1] - q[-2]])
    out, segs = [], len(q) - 3
    for i in range(segs):
        a, b, c, d = q[i:i + 4]
        k = max(2, n // segs)
        for t in np.arange(k + (i == segs - 1)) / k:
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out)


def frames(path):
    d = np.gradient(path, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    u = np.cross(d[0], (0, 1, 0) if abs(d[0][1]) < 0.9 else (1, 0, 0))
    u /= np.linalg.norm(u)
    us = [u]
    for i in range(1, len(d)):
        u = us[-1] - d[i] * (us[-1] @ d[i])
        us.append(u / np.linalg.norm(u))
    us = np.array(us)
    return d, us, np.cross(d, us)


def sweep(path, r, color, n=12, caps=True):
    """둥근 관. r은 하나거나 점마다."""
    path = np.asarray(path, float)
    d, u, v = frames(path)
    r = np.broadcast_to(np.asarray(r, float), (len(path),))
    a = np.arange(n) * 2 * math.pi / n
    ring = np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * v[:, None]
    p, nor = (path[:, None] + ring * r[:, None, None]).reshape(-1, 3), ring.reshape(-1, 3)
    t = []
    for i in range(len(path) - 1):
        for j in range(n):
            k = (j + 1) % n
            t += [(i * n + j, i * n + k, (i + 1) * n + k), (i * n + j, (i + 1) * n + k, (i + 1) * n + j)]
    out = [Raw(p, nor, color, t)]
    if caps:
        for i, s in ((0, -1), (len(path) - 1, 1)):
            q = path[i] + ring[i] * r[i]
            tri = [(0, j, j + 1) if s > 0 else (0, j + 1, j) for j in range(1, n - 1)]
            out.append(Raw(q, np.tile(d[i] * s, (n, 1)), color, tri))
    return join(out)


def tube(points, r, color, bend=60, n=12):
    return sweep(bent(points, bend), r, color, n)


def hose(points, r, color, pitch=22, n=12, k=40):
    """주름 호스."""
    q = curve(points, k)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    m = max(4, int(s[-1] / pitch) * 2)
    at = np.linspace(0, s[-1], m + 1)
    q = np.stack([np.interp(at, s, q[:, i]) for i in range(3)], 1)
    return sweep(q, np.where(np.arange(m + 1) % 2, r, r * 0.86), color, n)


def bar(a, b, w, h, color, up=(0, 1, 0)):
    """a에서 b까지 각관: w는 옆 너비, h는 up 쪽 높이."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    s = np.cross(d, up)
    s /= np.linalg.norm(s)
    v = np.cross(s, d)
    return cage([a - s * w / 2 - v * h / 2, a + s * w / 2 - v * h / 2, a + s * w / 2 + v * h / 2, a - s * w / 2 + v * h / 2], b - a, color)


def cage(quad, along, color):
    """네모 하나를 along만큼 민 상자."""
    q = np.asarray(quad, float)
    e = q + along
    out, mid = [], (q.mean(0) + e.mean(0)) / 2
    for f in ([*q], [*e], *[[q[i], q[(i + 1) % 4], e[(i + 1) % 4], e[i]] for i in range(4)]):
        f = np.array(f)
        n = np.cross(f[1] - f[0], f[2] - f[0])
        n /= np.linalg.norm(n)
        if n @ (f.mean(0) - mid) < 0:
            f, n = f[::-1], -n
        out.append(Raw(f, np.tile(n, (4, 1)), color, [(0, 1, 2), (0, 2, 3)]))
    return join(out)


def block(x0, x1, y0, y1, z0, z1, color, c=0.0):
    """상자. c는 모서리를 깎는 폭."""
    if not c:
        return cage([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], (0, 0, z1 - z0), color)
    lo, hi = np.array([x0, y0, z0], float), np.array([x1, y1, z1], float)
    out = []
    corner = lambda s, keep: np.array([(hi if s[k] > 0 else lo)[k] - (0 if k == keep else s[k] * c) for k in range(3)])
    def face(pts, n):
        pts, n = np.array(pts), np.asarray(n, float) / np.linalg.norm(n)
        if np.cross(pts[1] - pts[0], pts[2] - pts[0]) @ n < 0:
            pts = pts[::-1]
        out.append(Raw(pts, np.tile(n, (len(pts), 1)), color, [(0, i, i + 1) for i in range(1, len(pts) - 1)]))
    for k in range(3):
        a, b = [i for i in range(3) if i != k]
        for s in (-1, 1):
            v = []
            for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                e = [0, 0, 0]; e[k], e[a], e[b] = s, sa, sb
                v.append(corner(e, k))
            n = [0, 0, 0]; n[k] = s
            face(v, n)
    for k in range(3):                       # 모서리
        a, b = [i for i in range(3) if i != k]
        for sa in (-1, 1):
            for sb in (-1, 1):
                v = []
                for s, keep in ((-1, a), (1, a), (1, b), (-1, b)):
                    e = [0, 0, 0]; e[k], e[a], e[b] = s, sa, sb
                    v.append(corner(e, keep))
                n = [0, 0, 0]; n[a], n[b] = sa, sb
                face(v, n)
    for sx in (-1, 1):                       # 꼭짓점
        for sy in (-1, 1):
            for sz in (-1, 1):
                face([corner((sx, sy, sz), k) for k in range(3)], (sx, sy, sz))
    return join(out)


def spin(profile, color, at=(0, 0, 0), axis=(0, 0, 1), n=32, soft=False):
    """(반지름, 축 방향 위치) 점들을 돌린 모양. 바깥에서 볼 때 위치가 커지는 순서로 적는다."""
    ax = np.asarray(axis, float) / np.linalg.norm(axis)
    u = np.cross(ax, (0, 1, 0) if abs(ax[1]) < 0.9 else (1, 0, 0))
    u /= np.linalg.norm(u)
    v = np.cross(ax, u)
    a = np.arange(n + 1) * 2 * math.pi / n
    ring = np.cos(a)[:, None] * u + np.sin(a)[:, None] * v
    q = np.asarray(profile, float)
    seg = np.diff(q, axis=0)
    nn = np.stack([seg[:, 1], -seg[:, 0]], 1)
    ln = np.linalg.norm(nn, axis=1, keepdims=True)
    nn = nn / np.maximum(ln, 1e-9)
    out = []
    for i in range(len(q) - 1):
        if ln[i] < 1e-6:
            continue
        n0 = n1 = nn[i]
        if soft:
            n0 = nn[max(i - 1, 0)] + nn[i]
            n1 = nn[min(i + 1, len(nn) - 1)] + nn[i]
            n0, n1 = n0 / np.linalg.norm(n0), n1 / np.linalg.norm(n1)
        p = np.vstack([ring * q[i, 0] + ax * q[i, 1], ring * q[i + 1, 0] + ax * q[i + 1, 1]]) + at
        nor = np.vstack([ring * n0[0] + ax * n0[1], ring * n1[0] + ax * n1[1]])
        t = []
        for j in range(n):
            b = n + 1
            if q[i, 0] > 1e-6:
                t.append((j, j + 1, b + j + 1))
            if q[i + 1, 0] > 1e-6:
                t.append((j, b + j + 1, b + j))
        out.append(Raw(p, nor, color, t))
    return join(out)


def drum(r, a, b, color, at=(0, 0, 0), axis=(0, 0, 1), n=28, c=0.0):
    """막힌 원기둥: 축을 따라 a..b."""
    return spin([(0, a), (r - c, a), (r, a + c), (r, b - c), (r - c, b), (0, b)] if c else [(0, a), (r, a), (r, b), (0, b)], color, at, axis, n)


def ringed(R, r, color, at, axis, n=36, m=10):
    """고리(핸들, 부품의 둥근 테)."""
    a = np.arange(m + 1) * 2 * math.pi / m
    return spin([(R + r * math.cos(x), r * math.sin(x)) for x in a], color, at, axis, n, True)


def surf(grid, paint):
    """점 격자(줄 × 칸 × 3)로 만든 곡면. paint(i, j)는 칸의 색(없으면 비운다). 양면에서 보이게 뒤집은 면도 넣지 않으므로 바깥이 앞면이 되게 적는다."""
    g = np.asarray(grid, float)
    du, dv = np.gradient(g, axis=1), np.gradient(g, axis=0)
    nor = np.cross(du, dv)
    ln = np.linalg.norm(nor, axis=2, keepdims=True)
    nor = nor / np.maximum(ln, 1e-9)
    by = {}
    for i in range(g.shape[0] - 1):
        for j in range(g.shape[1] - 1):
            c = paint(i, j)
            if c is not None:
                by.setdefault(tuple(c), []).append((i, j))
    out = []
    for c, cells in by.items():
        ids, p, n, t = {}, [], [], []
        def at(i, j):
            if (i, j) not in ids:
                ids[(i, j)] = len(p); p.append(g[i, j]); n.append(nor[i, j])
            return ids[(i, j)]
        for i, j in cells:
            a, b, cc, d = at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)
            t += [(a, b, cc), (a, cc, d)]
        out.append(Raw(p, n, c, t))
    return join(out)


def stud(h, w, color):
    """겉에 난 작은 돌기: 밑변 2w의 사각뿔이 y로 h만큼 (음수면 아래로)."""
    q = np.array([(-w, 0, -w), (-w, 0, w), (w, 0, w), (w, 0, -w)], float)
    p = np.array([v for i in range(4) for v in (q[i], q[(i + 1) % 4], (0, h, 0))])
    n = np.repeat(np.cross(p[1::3] - p[::3], p[2::3] - p[::3]), 3, axis=0)
    t = np.arange(12).reshape(-1, 3)
    if h < 0:
        n, t = -n, t[:, ::-1]
    return Raw(p, n / np.linalg.norm(n, axis=1, keepdims=True), color, t)


def strip(top, low, z0, z1, color):
    """옆에서 본 위 선과 아래 선 사이를 z0..z1 두께로 (묘탑재대의 판, 칸막이)."""
    a, b, out = [np.asarray((*q, 0.0)) for q in top], [np.asarray((*q, 0.0)) for q in low], []
    dz = np.array([0, 0, z1 - z0])
    def quad(p, n):
        p = np.array(p)
        if np.cross(p[1] - p[0], p[2] - p[0]) @ n < 0:
            p = p[::-1]
        return Raw(p, np.tile(n / np.linalg.norm(n), (4, 1)), color, [(0, 1, 2), (0, 2, 3)])
    o = np.array([0, 0, z0])
    for i in range(len(a) - 1):
        up = np.cross(a[i + 1] - a[i], (0, 0, 1))
        up = up if up @ (a[i] - b[i]) > 0 else -up
        out += [quad([a[i] + o, a[i + 1] + o, a[i + 1] + o + dz, a[i] + o + dz], up), quad([b[i] + o, b[i + 1] + o, b[i + 1] + o + dz, b[i] + o + dz], -up),
                quad([a[i] + o, a[i + 1] + o, b[i + 1] + o, b[i] + o], np.array([0, 0, -1.0])), quad([a[i] + o + dz, a[i + 1] + o + dz, b[i + 1] + o + dz, b[i] + o + dz], np.array([0, 0, 1.0]))]
    for i, j in ((0, 1), (-1, -2)):
        out.append(quad([a[i] + o, b[i] + o, b[i] + o + dz, a[i] + o + dz], a[i] - a[j]))
    return join(out)


def skin(r, step=2.5):
    """바깥에서 보이는 삼각형만 남긴다 (주물 속, 구멍 안쪽을 버린다): 26방향에서 점으로 찍어 가장 앞에 있는 면을 고른다."""
    a, b, c = r.p[r.t[:, 0]], r.p[r.t[:, 1]], r.p[r.t[:, 2]]
    n = np.cross(b - a, c - a)
    long = np.maximum.reduce([np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1), np.linalg.norm(a - c, axis=1)])
    k = np.clip(np.ceil(long / step).astype(int), 1, 60)
    pts, own = [], []
    for m in np.unique(k):
        ids = np.where(k == m)[0]
        i, j = np.meshgrid(np.arange(m), np.arange(m))
        keep = i + j < m
        u, v = ((i[keep] + 1 / 3) / m), ((j[keep] + 1 / 3) / m)
        pts.append((a[ids, None] + (b - a)[ids, None] * u[None, :, None] + (c - a)[ids, None] * v[None, :, None]).reshape(-1, 3))
        own.append(np.repeat(ids, len(u)))
    pts, own, seen = np.vstack(pts), np.concatenate(own), np.zeros(len(r.t), bool)
    for d in [np.array((x, y, z), float) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if x or y or z]:
        d /= np.linalg.norm(d)
        s = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0))
        s /= np.linalg.norm(s)
        q = np.stack([pts @ s, pts @ np.cross(d, s)], 1)
        q = ((q - q.min(0)) / (step * 1.3)).astype(int)
        cell, deep = q[:, 0] * (q[:, 1].max() + 1) + q[:, 1], pts @ d
        top = np.full(cell.max() + 1, -np.inf)
        np.maximum.at(top, cell, deep)
        ok = (deep > top[cell] - step * 1.6) & ((n @ d)[own] > 0)
        seen[own[ok]] = True
    used = np.unique(r.t[seen])
    at = np.zeros(len(r.p), int)
    at[used] = np.arange(len(used))
    return Raw(r.p[used], r.n[used], r.c[used], at[r.t[seen]])


def export(path, meshes, nodes):
    """meshes: {이름: Raw}, nodes: [(이름, 모양 이름, 4×4 행렬 또는 None)]. 같은 모양은 한 번만 담고 자리만 여러 번 적는다."""
    g = GLTF2(scene=0, scenes=[Scene(nodes=[])], materials=[Material(pbrMetallicRoughness=PbrMetallicRoughness(metallicFactor=0.2, roughnessFactor=0.55))])
    blob, total, where = bytearray(), 0, {}
    def view(a, target, comp, kind, mm=False):
        raw = a.tobytes()
        raw += b"\0" * (-len(raw) % 4)
        g.bufferViews.append(BufferView(buffer=0, byteOffset=len(blob), byteLength=len(raw), target=target))
        blob.extend(raw)
        g.accessors.append(Accessor(bufferView=len(g.bufferViews) - 1, componentType=comp, count=a.size if kind == "SCALAR" else len(a), type=kind,
                                    min=a.min(0).tolist() if mm else None, max=a.max(0).tolist() if mm else None))
        return len(g.accessors) - 1
    for key, r in meshes.items():
        used = sum(1 for _, m, _ in nodes if m == key)
        total += len(r.t) * used
        lo, hi = np.round(r.p.min(0)).astype(int), np.round(r.p.max(0)).astype(int)
        print(f"{key:12s} {len(r.t):6d} x{used}  {lo} {hi}")
        at = Attributes(POSITION=view((r.p / 1000).astype(np.float32), 34962, 5126, "VEC3", True), NORMAL=view(r.n.astype(np.float32), 34962, 5126, "VEC3"),
                        COLOR_0=view((r.c ** 2.2).astype(np.float32), 34962, 5126, "VEC3"))
        g.meshes.append(Mesh(name=key, primitives=[Primitive(attributes=at, indices=view(r.t.astype(np.uint32).reshape(-1), 34963, 5125, "SCALAR"), material=0)]))
        where[key] = len(g.meshes) - 1
    for name, key, m in nodes:
        m = None if m is None else np.asarray(m, float).copy()
        if m is not None:
            m[:3, 3] /= 1000
        g.nodes.append(Node(name=name, mesh=where[key], matrix=None if m is None else m.T.reshape(-1).tolist()))
        g.scenes[0].nodes.append(len(g.nodes) - 1)
    g.buffers.append(Buffer(byteLength=len(blob)))
    g.set_binary_blob(bytes(blob))
    g.save_binary(path)
    print("그려지는 삼각형", total, "크기", round(len(blob) / 1e6, 2), "MB")


def put_at(x=0, y=0, z=0, mirror=False, tilt=0.0):
    """자리: z축으로 tilt만큼 기울이고, mirror면 z를 뒤집고, 옮긴다."""
    m = np.eye(4)
    m[:3, :3] = np.diag([1, 1, -1 if mirror else 1]) @ rot((0, 0, 1), tilt)
    m[:3, 3] = (x, y, z)
    return m
