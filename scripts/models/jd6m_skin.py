"""존디어 6M급 트랙터의 겉모습: 본네트, 앞얼굴, 바퀴, 캐빈, 지붕, 흙받이, 발판, 앞 링크. jd6m.py가 가져다 부품 이름을 붙인다.

공개된 제품 사진(6M의 앞·옆·뒤·위)을 보고 비율과 곡면을 옮겨 그린 것이다. 사진은 저장소에 두지 않고, 상표·로고는 그리지 않는다. 잰 값이 아니므로 치수로 쓰면 안 된다.

그리는 방법
- 겉판은 모두 shell()로 만든다: 곡면 함수 하나를 정하고 그 위의 영역을 잘라 두께와 접힌 모서리가 있는 판으로. 그래서 판과 판 사이에 틈이 생기고 모서리에 빛이 걸린다.
- 본네트는 body(s, h) 곡면 하나다. s는 코 가운데 0 → 옆으로 꺾이는 곳 1 → 뒤 끝 2, h는 어깨선에서 아래로 내려온 길이. 헤드램프, 그릴, 옆 망, 노란 줄이 모두 이 곡면 위의 영역이라 서로 어긋나지 않는다.
- 기둥과 관은 run(): 둥근 모서리 단면을 길을 따라 민 것.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 앞차축. 왼쪽만 그리고 오른쪽은 뒤집는다.
"""
import numpy as np
from scipy.interpolate import PchipInterpolator as Pchip

import jdreal as R
from tractor import *  # noqa: F403

GRN, YLW = (0.158, 0.485, 0.132), (0.985, 0.865, 0.015)
BLK = (0.135, 0.14, 0.15)                                 # 검은 플라스틱
INK = (0.105, 0.108, 0.115)                               # 그릴 속, 틈
MESH1, MESH2 = (0.15, 0.154, 0.163), (0.122, 0.125, 0.133)  # 촘촘한 망의 살과 구멍
TIRE, TIRE2 = (0.182, 0.183, 0.187), (0.212, 0.213, 0.217)
CHM = (0.775, 0.785, 0.79)                              # 거울 같은 크롬
CHR, WHT, LENS = (0.80, 0.815, 0.83), (0.90, 0.92, 0.94), (0.88, 0.91, 0.95)
BEIGE, BEIGE2 = (0.80, 0.765, 0.69), (0.815, 0.79, 0.73)     # 실내
GLS = (0.20, 0.27, 0.31)
UP, OUT = (0, 1, 0), (0, 0, 1)

nz = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
lin = lambda a, b, n: np.linspace(a, b, n)


# ── 도구 ──
def shell(F, us, vs, c, t=4.0, b=2.5, away=(0, 0, 0), off=0.0, back=(0.12, 0.12, 0.13), paint=None, single=False, edge=None, seam=()):
    """곡면 F(u, v)를 us × vs 칸으로 나눈 판. b는 접힌 모서리의 둥글기, t는 두께, away는 안쪽에 있는 한 점(그 반대가 겉). single이면 겉 한 장만 (유리, 속판). seam은 거울 짝과 이어지는 가장자리 (0 u처음, 2 v처음): 접지 않고 법선을 가운데로 맞춘다."""
    us, vs = np.asarray(us, float), np.asarray(vs, float)
    F_ = lambda u, v: np.asarray(F(np.clip(u, us[0], us[-1]), np.clip(v, vs[0], vs[-1])), float)
    g = F_(*np.meshgrid(us, vs, indexing="ij"))
    if b:
        lu, lv = np.linalg.norm(np.diff(g, axis=0), axis=2).sum(0).mean(), np.linalg.norm(np.diff(g, axis=1), axis=2).sum(1).mean()
        eu, ev = min(b / max(lu, 1), 0.3 / len(us)) * (us[-1] - us[0]), min(b / max(lv, 1), 0.3 / len(vs)) * (vs[-1] - vs[0])
        us, vs = np.r_[us[0], us[0] + eu, us[1:-1], us[-1] - eu, us[-1]], np.r_[vs[0], vs[0] + ev, vs[1:-1], vs[-1] - ev, vs[-1]]
    U, V = np.meshgrid(us, vs, indexing="ij")
    p = F_(U, V)
    du, dv = (us[-1] - us[0]) * 2e-3, (vs[-1] - vs[0]) * 2e-3
    tu, tv = F_(U + du, V) - F_(U - du, V), F_(U, V + dv) - F_(U, V - dv)
    n = nz(np.cross(tu, tv))
    bad = np.linalg.norm(n, axis=2) < 0.5
    if bad.any():                                          # 한 점으로 모인 줄은 옆줄의 법선으로
        good = np.where(~bad)
        for i, j in zip(*np.where(bad)):
            k = np.argmin(((p[good] - p[i, j]) ** 2).sum(1))
            n[i, j] = n[good[0][k], good[1][k]]
    flip = (n * (p - np.asarray(away, float))).sum() < 0
    if flip:
        n = -n
    m, k = len(us), len(vs)
    q, nn = p + n * off, n.copy()
    if b:
        for e, (ij, tan) in enumerate((((0, slice(None)), -nz(tu)[0]), ((m - 1, slice(None)), nz(tu)[-1]), ((slice(None), 0), -nz(tv)[:, 0]), ((slice(None), k - 1), nz(tv)[:, -1]))):
            if e in seam:
                q[ij][..., 2] = 0
                nn[ij][..., 2] = 0
                continue
            q[ij] -= n[ij] * b * 0.75
            nn[ij] = nn[ij] + tan
        nn = nz(nn)
    I, J = np.meshgrid(np.arange(m - 1), np.arange(k - 1), indexing="ij")
    a = (I * k + J).ravel()
    quad = np.stack([a, a + k, a + k + 1, a + 1], 1)
    tri = lambda f, fl: np.vstack([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])[:, ::-1 if fl else 1]
    if paint is None:
        out = [Raw(q.reshape(-1, 3), nn.reshape(-1, 3), c, tri(quad, flip))]
    else:
        col = np.array([paint(i, j) for i, j in zip(I.ravel(), J.ravel())])
        out = []
        for cc in np.unique(col, axis=0):
            f = tri(quad[(col == cc).all(1)], flip)
            use, inv = np.unique(f, return_inverse=True)
            out.append(Raw(q.reshape(-1, 3)[use], nn.reshape(-1, 3)[use], cc, inv.reshape(-1, 3)))
    if single:
        return join(*out)
    low = p + n * (off - t)
    out.append(Raw(low.reshape(-1, 3), -n.reshape(-1, 3), back or c, tri(quad, not flip)))
    # 둘레의 두께
    ring = [(i, 0) for i in range(m)] + [(m - 1, j) for j in range(1, k)] + [(i, k - 1) for i in range(m - 2, -1, -1)] + [(0, j) for j in range(k - 2, 0, -1)]
    ii, jj = np.array(ring).T
    A, B = q[ii, jj], low[ii, jj]
    d = np.roll(A, -1, 0) - A
    w = nz(np.cross(n[ii, jj], d))
    w = w * (1 if (w * tanout(tu, tv, ii, jj, m, k)).sum() > 0 else -1)
    o = np.arange(len(A)); o2 = np.roll(o, -1)
    P_ = np.concatenate([A, A[o2], B[o2], B])
    N_ = np.concatenate([w, w, w, w])
    L = len(A)
    f = np.stack([o, o + L, o + 2 * L, o + 3 * L], 1)
    r = Raw(P_, N_, edge or c, tri(f, False))
    x = r.p[r.t]
    if (np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]) * r.n[r.t[:, 0]]).sum() < 0:
        r.t = r.t[:, ::-1]
    return join(*out, r)


def tanout(tu, tv, ii, jj, m, k):
    """둘레 점에서 판 바깥으로 향하는 쪽."""
    a, b = nz(tu)[ii, jj], nz(tv)[ii, jj]
    return a * ((ii == m - 1).astype(float) - (ii == 0))[:, None] + b * ((jj == k - 1).astype(float) - (jj == 0))[:, None]


def rails(lo, hi, f=None):
    """두 선 사이의 영역: u는 선을 따라, v는 lo → hi. lo, hi는 (a, b) 점들이고 셋째 값이 있으면 그 점의 u."""
    def one(q):
        q = np.asarray(q, float)
        u = q[:, 2] if q.shape[1] > 2 else np.r_[0, np.cumsum(np.linalg.norm(np.diff(q[:, :2], axis=0), axis=1))]
        u = (u - u[0]) / (u[-1] - u[0])
        return Pchip(u, q[:, 0]), Pchip(u, q[:, 1])
    (a0, b0), (a1, b1) = one(lo), one(hi)
    g = lambda u, v: (a0(u) * (1 - v) + a1(u) * v, b0(u) * (1 - v) + b1(u) * v)
    return g if f is None else lambda u, v: f(*g(u, v))


def rounded(pts, f=0.0, k=3, closed=False):
    """꺾인 선의 모서리를 f만큼 둥글린 점과 법선(진행 방향의 오른쪽). 평평한 곳은 평평하게 보인다. f는 하나거나 점마다."""
    q = np.asarray(pts, float)
    m = len(q)
    f = np.broadcast_to(np.asarray(f, float), (m,))
    seg = (np.roll(q, -1, 0) - q)[: m if closed else m - 1]
    ln = np.maximum(np.linalg.norm(seg, axis=1), 1e-9)
    d = seg / ln[:, None]
    nn = np.stack([d[:, 1], -d[:, 0]], 1)
    P_, N_ = [], []
    for i in range(m):
        if not closed and i in (0, m - 1):
            P_.append(q[i]); N_.append(nn[0] if i == 0 else nn[-1])
            continue
        a, b = (i - 1) % m, i
        c = float(np.clip(d[a] @ d[b], -1, 1))
        ang = math.acos(c)
        if ang < 0.02:
            P_.append(q[i]); N_.append(nn[b])
            continue
        s = min(f[i] * math.tan(ang / 2), ln[a] * 0.48, ln[b] * 0.48)
        if s < 0.05:
            P_ += [q[i], q[i]]; N_ += [nn[a], nn[b]]
            continue
        r = s / math.tan(ang / 2)
        sg = 1 if d[a][0] * d[b][1] - d[a][1] * d[b][0] > 0 else -1
        o = q[i] - d[a] * s - nn[a] * r * sg
        kk = max(1, min(k, math.ceil(ang / 0.35)))
        for j in range(kk + 1):
            w = ang * j / kk * sg
            v = np.array([nn[a][0] * math.cos(w) - nn[a][1] * math.sin(w), nn[a][0] * math.sin(w) + nn[a][1] * math.cos(w)])
            P_.append(o + v * r * sg); N_.append(v)
    return np.array(P_), np.array(N_)


def lathe(prof, c, at=(0, 0, 0), axis=(0, 0, 1), n=56, f=0.0, k=3):
    """(반지름, 축 위치) 윤곽을 돌린 것. 축 위치가 커지는 순서로 적으면 바깥이 겉."""
    p, nn = rounded(prof, f, k)
    ax = np.asarray(axis, float) / np.linalg.norm(axis)
    u = nz(np.cross(ax, (0, 1, 0) if abs(ax[1]) < 0.9 else (1, 0, 0)))
    v = np.cross(ax, u)
    a = np.arange(n + 1) * 2 * pi / n
    ring = np.cos(a)[:, None] * u + np.sin(a)[:, None] * v
    m = len(p)
    P_ = (ring[None] * p[:, 0, None, None] + ax * p[:, 1, None, None]).reshape(-1, 3) + at
    N_ = (ring[None] * nn[:, 0, None, None] + ax * nn[:, 1, None, None]).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(m - 1), np.arange(n), indexing="ij")
    a0 = (i * (n + 1) + j).ravel()
    keep_ = np.repeat(np.linalg.norm(np.diff(p, axis=0), axis=1) > 1e-6, n)
    a0 = a0[keep_]
    t = np.vstack([np.stack([a0, a0 + 1, a0 + n + 2], 1), np.stack([a0, a0 + n + 2, a0 + n + 1], 1)])
    return Raw(P_, N_, c, t)


def rsec(w, h, r=8):
    """모서리가 둥근 네모 단면 (폭 w, 높이 h)."""
    return rounded([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], r, 2, True)


def run(path, sec, c, up=UP, grow=None, caps=True):
    """단면을 길을 따라 민 것. 단면의 첫째 축은 길 × up, 둘째는 up 쪽. grow는 점마다의 (폭, 높이) 배율. up은 하나거나 점마다."""
    path = np.asarray(path, float)
    m = len(path)
    s, sn = sec if isinstance(sec, tuple) else rounded(sec, 0, 1, True)
    d = nz(np.gradient(path, axis=0))
    up = np.broadcast_to(np.asarray(up, float), path.shape)
    a = nz(np.cross(d, up))
    b = np.cross(a, d)
    g = np.ones((m, 2)) if grow is None else np.broadcast_to(np.asarray(grow, float), (m, 2))
    k = len(s)
    p = path[:, None] + a[:, None] * (s[None, :, 0] * g[:, None, 0])[..., None] + b[:, None] * (s[None, :, 1] * g[:, None, 1])[..., None]
    n = a[:, None] * sn[None, :, 0, None] + b[:, None] * sn[None, :, 1, None]
    i, j = np.meshgrid(np.arange(m - 1), np.arange(k), indexing="ij")
    i, j = i.ravel(), j.ravel()
    j2 = (j + 1) % k
    A, B, C, D = i * k + j, i * k + j2, (i + 1) * k + j2, (i + 1) * k + j
    r = Raw(p.reshape(-1, 3), n.reshape(-1, 3), c, np.vstack([np.stack([A, B, C], 1), np.stack([A, C, D], 1)]))
    x = r.p[r.t]
    if (np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]) * r.n[r.t[:, 0]]).sum() < 0:
        r.t = r.t[:, ::-1]
    out = [r]
    if caps:
        for q, e in ((p[0], -d[0]), (p[-1], d[-1])):
            t = np.array([(0, x, x + 1) for x in range(1, k - 1)])
            x = q[t]
            if (np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]) @ e).sum() < 0:
                t = t[:, ::-1]
            out.append(Raw(q, np.tile(e, (k, 1)), c, t))
    return join(*out)


rbar = lambda a, b, w, h, c, r=6, up=UP: run([a, b], rsec(w, h, r), c, up)
pipe = lambda pts, r, c=BLK, bend=60, n=12: sweep(bent(pts, bend), r, c, n)


def cut(r, a, n=(0, 0, 1)):
    """평면 (n·p = a)으로 자른다. (n쪽 조각, 반대쪽 조각). 색이 갈리는 선이 톱니가 되지 않게."""
    n, out = np.asarray(n, float), []
    col = r.c if np.ndim(r.c) == 2 else None
    for s in (1, -1):
        P_, N_, T_ = [], [], []
        for t in r.t:
            p, m = r.p[t], r.n[t]
            d = (p @ n - a) * s
            if (d < 0).all():
                continue
            q = []
            for i in range(3):
                j = (i + 1) % 3
                if d[i] >= 0:
                    q.append((p[i], m[i]))
                if (d[i] >= 0) != (d[j] >= 0):
                    k = d[i] / (d[i] - d[j])
                    q.append((p[i] + (p[j] - p[i]) * k, m[i] + (m[j] - m[i]) * k))
            o = len(P_)
            P_ += [x for x, _ in q]; N_ += [x for _, x in q]
            T_ += [(o, o + i, o + i + 1) for i in range(1, len(q) - 1)]
        out.append(Raw(np.array(P_), nz(np.array(N_)), r.c if col is None else tuple(col[0]), np.array(T_)))
    return out


def wear(r, k):
    """색을 k배."""
    return Raw(r.p, r.n, np.clip(r.c * k, 0, 1), r.t)


def tilt(raws, d, at, up=UP):
    """−x를 보고 그린 것을 d 쪽으로 돌려 at에 놓는다."""
    x = -nz(np.asarray(d, float))
    z = nz(np.cross(x, up))
    m = np.stack([x, np.cross(z, x), z])
    return [Raw(r.p @ m + np.asarray(at, float), r.n @ m, r.c, r.t) for r in (raws if isinstance(raws, list) else [raws])]


# ── 본네트 곡면 ──
HF, HD, HP, HR = -560.0, 262.0, 2.75, 915.0               # 코끝, 꺾이는 깊이, 앞얼굴의 둥글기, 뒤 끝
HS = HF + HD
_W = Pchip([-330, -170, 100, 500, 930], [292, 312, 334, 347, 351])
_T = Pchip([-600, -560, -500, -400, -298, -100, 200, 550, 930], [1590, 1598, 1609, 1625, 1640, 1664, 1695, 1720, 1738])
_Q = Pchip([0, 0.3, 0.55, 0.74, 0.87, 0.945, 0.982, 1], [0, 3, 11, 25, 42, 57, 70, 90])
_K = Pchip([0, 0.5, 1.0, 1.25, 2.0], [0.44, 0.52, 0.88, 1, 1])
_B = Pchip([-60, 0, 120, 300, 480, 800], [0, 0, 5, 7, 2, -14])


def _cs(s):
    t = np.clip(s, 0, 1) * pi / 2
    return np.cos(t) ** (2 / HP), np.sin(t) ** (2 / HP)


sx = lambda x: np.where(np.asarray(x, float) >= HS, 1 + (np.asarray(x, float) - HS) / (HR - HS), np.arccos(np.clip((HS - np.asarray(x, float)) / HD, 0, 1) ** (HP / 2)) / (pi / 2))
sz = lambda z: np.arcsin(np.clip(np.asarray(z, float) / _W(HS), 0, 1) ** (HP / 2)) / (pi / 2)
_xo = lambda s: np.where(s < 1, HS - HD * _cs(s)[0], HS + (s - 1) * (HR - HS))
y0 = lambda s: _T(_xo(np.asarray(s, float))) - 90 * _K(np.clip(s, 0, 2))        # 어깨선(접힌 곳)의 높이


def body(s, h):
    """본네트 옆과 앞얼굴: 어깨선에서 h만큼 내려온 곳."""
    s, h = np.broadcast_arrays(np.asarray(s, float), np.asarray(h, float))
    c, sn = _cs(s)
    rake = 0.175 * np.maximum(h, 0)
    x = np.where(s < 1, HS - (HD - rake) * c, HS + (s - 1) * (HR - HS))
    w = np.where(s < 1, _W(HS) * sn, _W(np.clip(x, -330, 930)))
    z = w + _B(np.clip(h, -60, 800)) * np.where(s < 1, sn, 1) - np.where(s < 1, 0.05 * np.maximum(h, 0) * c * sn, 0)
    return np.stack([x, y0(s) - h, z], -1)


def cap(s, q):
    """본네트 윗면: 가운데(q 0)에서 어깨선(q 1)까지, 1을 넘으면 body를 따라 아래로 (1.1이면 10 mm)."""
    s, q = np.broadcast_arrays(np.asarray(s, float), np.asarray(q, float))
    c, sn = _cs(s)
    k = np.minimum(q, 1)
    x = np.where(s < 1, HS - k * HD * c, HS + (s - 1) * (HR - HS))
    z = np.where(s < 1, k * _W(HS) * sn, k * _W(np.clip(x, -330, 930)))
    y = _T(x) - _Q(k) * _K(s)
    p = np.stack([x, y, z], -1)
    return np.where((q > 1)[..., None], body(s, (q - 1) * 100), p)


at_y = lambda s, y: y0(s) - y                              # 높이 y를 h로
SX = lambda pts: [(float(sx(x)), float(at_y(sx(x), y)), *r) for x, y, *r in pts]      # 옆에서 본 (x, y) → (s, h)
SH = lambda pts: [(float(sx(x)), h, *r) for x, h, *r in pts]
SZ = lambda pts: [(float(sz(z)), h, *r) for z, h, *r in pts]                          # 앞에서 본 (z, h) → (s, h)
HC = (0, 1100, 0)                                          # 본네트 속의 한 점


def on_body(s, h, off=0.0):
    """겉면의 점과 법선 하나."""
    e = 1e-3
    a, b = body(s + e, h) - body(max(s - e, 0), h), body(s, h + 1) - body(s, h - 1)
    n = nz(np.cross(a, b))
    p = body(s, h)
    if n @ (p - np.array([200 if s > 0.9 else 0, 1100, 0])) < 0:
        n = -n
    return p + n * off, n


# 노란 줄 아래, 망 옆 가장자리, 옆판과 아래 판의 틈
SEAM = Pchip([-470, -330, -235, -130, 0, 200, 500, 930], [1084, 1116, 1163, 1218, 1260, 1292, 1307, 1312])
LAMP_LO = [(58, 34), (74, 92), (106, 130), (160, 140), (205, 132), (240, 116)]                     # 헤드램프 아래 선 (앞에서 본 z, h)
LAMP_LO2 = [(-452, 98), (-400, 68), (-350, 30)]              # 이어서 옆 (x, h)


def hood_top():
    """윗판: 가운데가 살짝 솟고 어깨에서 둥글게 꺾여 헤드램프 위로 얇은 챙처럼 나온다."""
    s = np.r_[lin(0, 0.9, 13), lin(1.0, 2, 17)]
    q = np.r_[0, 0.2, 0.4, 0.55, 0.68, 0.78, 0.86, 0.92, 0.955, 0.98, 1.0, 1.08, 1.16]
    return shell(cap, s, q, GRN, 7, 4, HC, back=INK, seam=(0, 2))


def hood_side():
    """옆판: 망의 비스듬한 가장자리에서 뒤 끝까지. 앞 아래는 혀처럼 가늘게 그릴 밑으로 이어진다."""
    top = SX([(-452, 1100, 0), (-330, 1147, 0.13), (-236, 1200, 0.25), (-193, 1250, 0.31)])
    e = float(sx(-48))
    hi = top + [(float(sx(-120)), 0.5 * (at_y(sx(-193), 1250) + 17), 0.38), (e, 17, 0.45), (float(sx(200)), 17, 0.62), (2.0, 17, 1)]
    lo = SX([(-452, float(SEAM(-452)), 0), (-330, float(SEAM(-330)), 0.13), (-236, float(SEAM(-236)), 0.25), (-193, float(SEAM(-193)), 0.31), (-120, float(SEAM(-120)), 0.38), (-48, float(SEAM(-48)), 0.45), (200, float(SEAM(200)), 0.62), (915, float(SEAM(915)), 1)])
    u = np.r_[0, 0.065, 0.13, 0.19, 0.25, 0.28, 0.31, 0.345, 0.38, 0.415, 0.45, lin(0.52, 1, 9)]
    lerp = lambda pts: (lambda t: (np.interp(t, [p[2] for p in pts], [p[0] for p in pts]), np.interp(t, [p[2] for p in pts], [p[1] for p in pts])))
    a, b = lerp(lo), lerp(hi)
    f = lambda t, v: body(a(t)[0] * (1 - v) + b(t)[0] * v, a(t)[1] * (1 - v) + b(t)[1] * v)
    return shell(f, u, lin(0, 1, 11), GRN, 6, 3.5, HC, back=INK)


def hood_low():
    """아래 판: 앞뒤 둘로 나뉜 민판. 그릴 밑에는 검은 턱."""
    gap = 5
    f = lambda x0, x1, y1: (lambda u, v: (lambda x: body(sx(x + (1 - v) * -30 * (x0 > -400)), (1 - v) * at_y(sx(x), y1) + v * (at_y(sx(x), SEAM(x)) + gap)))(x0 + (x1 - x0) * u))
    front_ = lambda u, v: body(u * float(sx(-452)), (1 - v) * at_y(u * float(sx(-452)), 1000.0) + v * at_y(u * float(sx(-452)), 1078 - 0 * u))
    return [shell(front_, lin(0, 1, 10), lin(0, 1, 3), BLK, 6, 3.5, HC, back=INK),
            shell(f(-448, -128, 990.0), lin(0, 1, 16), lin(0, 1, 7), GRN, 6, 3, HC, back=INK),
            shell(f(-122, 905, 985.0), lin(0, 1, 14), lin(0, 1, 6), GRN, 6, 3.5, HC, back=INK)]


def hood_liner():
    """판 사이 틈으로 속이 비치지 않게 받치는 검은 속판."""
    deep = lambda s: np.clip((1.12 - s) / 0.12, 0, 1)[..., None]
    a = shell(lambda s, h: body(s, h) + (np.array(HC) + (0, 260, 0) - body(s, h)) * 0.13 * deep(s), np.r_[lin(0, 0.9, 10), lin(1, 2, 14)], lin(4, 500, 6), INK, single=True, b=0, off=-24, away=HC)
    return [a, Raw(a.p, -a.n, a.c, a.t[:, ::-1])]


def stripe():
    """노란 줄: 망 뒤에서 뾰족하게 시작해 뒤로 갈수록 넓어진다."""
    wide = Pchip([-150, -60, 100, 400, 930], [3, 17, 34, 47, 55])
    f = lambda x, v: body(sx(x), 1 + v * wide(x))
    return shell(f, np.r_[-150, -120, -80, -30, lin(40, 912, 12)], lin(0, 1, 4), YLW, 3, 0.8, HC, off=1.6, back=YLW)


def louvres(row="up"):
    """옆의 빗살 구멍: 검은 망이 든 비스듬한 홈 셋과 눌러 접은 테, 가로지르는 초록 살."""
    out = []
    for i in range(3):
        if row == "up":
            x, y1, y2, lean, w = 166 + i * 92, 1318.0, 1516.0 + i * 5, 74, 60
        else:
            x, y1, y2, lean, w = 128 + i * 86, 1128.0, 1262.0 + i * 4, 48, 54
        f = lambda u, v, d=0.0: body(sx(x + (v - 0.5) * lean + (u - 0.5) * (w - d)), at_y(sx(x + (v - 0.5) * lean), y1 + d / 2 + (y2 - y1 - d) * v))
        out.append(shell(f, lin(0, 1, 6), lin(0, 1, 15), INK, single=True, b=0, off=1.2, away=HC, paint=lambda a, b: MESH1 if (a + b) % 2 else INK))
        rim = [(0, 0), (1, 0), (1, 1), (0, 1), (0, 0)]
        for (a, b), (c, d) in zip(rim, rim[1:]):
            g = lambda t, k, a=a, b=b, c=c, d=d: f(a + (c - a) * t + (k - 0.5) * 0.075 * (b != d), b + (d - b) * t + (k - 0.5) * 0.026 * (a != c))
            out.append(shell(g, lin(0, 1, 7 if b != d else 3), lin(0, 1, 2), GRN, 5, 1.6, HC, off=3.6))
    if row == "up":
        for y in (1448,):
            g = lambda u, v: body(sx(142 + u * 330), at_y(sx(142 + u * 330), y + u * 14 + (v - 0.5) * 11))
            out.append(shell(g, lin(0, 1, 8), lin(0, 1, 2), GRN, 5, 2, HC, off=5.5))
    return out


def lettering(text="6140M", x=14, y=None, size=44, right=False):
    """옆에 붙은 모델 번호 (글자만, 로고 없음)."""
    import cadquery as cq
    w = cq.Workplane("XY").text(text, size, 1.0, fontPath="/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf", halign="left", valign="bottom")
    r = solid(w, YLW, 0.5, 0.4)
    top = r.n[:, 2] > 0.5
    use = np.unique(r.t[top[r.t].all(1)])
    back = np.zeros(len(r.p), int); back[use] = np.arange(len(use))
    p, t = r.p[use], back[r.t[top[r.t].all(1)]]
    y = float(y0(sx(x + 60))) - 92 if y is None else y
    if right:
        x, p = x + p[:, 0].max(), p * (-1, 1, 1)
    q = np.array([on_body(float(sx(x + a)), float(at_y(sx(x + a), y + b)), 1.7) for a, b, _ in p])
    out = Raw(q[:, 0], q[:, 1], YLW, t)
    if right:
        out = out.flip()
    v = out.p[out.t]
    return out if (np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]) * out.n[out.t[:, 0]]).sum() > 0 else Raw(out.p, out.n, out.c, out.t[:, ::-1])


# ── 앞얼굴 ──
_low = lambda s: at_y(s, 1096.0)                           # 그릴 아래 끝


def lamp_low(s):
    """헤드램프 아래 선의 h."""
    pts = SZ(LAMP_LO) + SH(LAMP_LO2)
    return np.interp(s, [p[0] for p in pts], [p[1] for p in pts])


_LL = tuple(zip(*[(p[0], p[1]) for p in SZ(LAMP_LO) + SH(LAMP_LO2)]))


def side_mesh():
    """그릴에서 옆으로 감아 도는 검은 망: 뒤 가장자리가 비스듬하다."""
    s0 = float(sz(236))
    lo = [(s0, float(_low(s0)))] + SX([(-452, 1106), (-330, 1154), (-245, 1203), (-216, 1236)])
    e = float(sx(-66))
    hi = [(s0, float(lamp_low(s0)) + 12)] + SH([(-452, 110), (-400, 80), (-350, 41), (-315, 22), (-240, 20), (-150, 20)]) + [(e, 20)]
    uh = [0, 0.12, 0.24, 0.36, 0.44, 0.60, 0.80, 1.0]
    ul = [0, 0.18, 0.60, 0.90, 1.0]
    f = rails([(*p, u) for p, u in zip(lo, ul)], [(*p, u) for p, u in zip(hi, uh)], body)
    us, vs = lin(0, 1, 47), lin(0, 1, 40)
    pan = shell(f, us, vs, MESH1, 5, 3, HC, off=-3, back=INK, paint=lambda i, j: BLK if i < 3 or j < 3 or i > 44 or j > 37 else (MESH1 if (i + j) % 2 else MESH2))
    # 뒤와 아래를 두른 가는 테
    rim = shell(lambda u, v: f(1 - 0.018 * v, 0.02 + 0.96 * u), lin(0, 1, 12), lin(0, 1, 2), BLK, 5, 2, HC, off=2)
    return [pan, rim]


def grille():
    """가운데 그릴: 어두운 망 앞에 세로 살. 아래로 갈수록 좁아진다."""
    e = float(sz(236))
    top = lambda s: np.interp(s, *_LL) + 2
    back = shell(lambda s, v: body(s, top(s) + v * (_low(s) - top(s))), lin(0, e, 21), lin(0, 1, 61), INK, single=True, b=0, off=-15, away=HC, paint=lambda i, j: MESH1 if j % 2 else INK)
    out = [back]
    sec = rounded([(-13, -16), (13, -16), (9, 13), (-9, 13)], 4, 2, True)
    for z in (52, 98, 144, 190, 232):
        s = float(sz(z))
        a, b = float(lamp_low(s)) + 10, float(_low(s)) - 2 if z < 150 else float(at_y(s, 1238.0))
        h = lin(a, b, 9)
        q = [on_body(s, x, 0) for x in h]
        out.append(run([p for p, _ in q], sec, BLK, [n for _, n in q]))
    # 가운데 넓은 살: 헤드램프 사이로 뾰족하게 올라간다
    mid = lambda u, v: body(u * np.interp(v, [0, 0.16, 0.34, 1], [float(sz(50)), float(sz(40)), float(sz(26)), float(sz(24))]), 18 + v * (_low(0.0) - 20))
    out.append(shell(mid, lin(0, 1, 5), lin(0, 1, 14), BLK, 12, 4, HC, off=9, back=INK))
    # 위와 아래 테
    out.append(shell(lambda s, v: body(s, _low(s) - 12 + v * 16), lin(0, e, 16), lin(0, 1, 2), BLK, 14, 4, HC, off=6, back=INK))
    return out


def fog():
    """그릴 아래쪽의 모난 검은 집에 든 안개등."""
    s = float(sz(204))
    p, n = on_body(s, float(at_y(s, 1186.0)), 0)
    d = nz(np.array([-1.0, 0.02, 0.24]))
    pf = [(-64, 38), (-56, 48), (58, 42), (84, 30), (72, -24), (50, -48), (-44, -48), (-60, -34)]
    ring = lambda k, x: [(x, b * k, a * k) for a, b in pf]
    o = [loft([ring(1.06, 30), ring(1.0, -4), ring(0.95, -12), ring(0.86, -12)], BLK, False), loft([ring(0.86, -12), ring(0.66, 14), ring(0.60, 15)], BLK, False), loft([ring(0.62, 14.5), ring(0.05, 15)], BLK)]
    o = [_front_x(r) for r in o]
    o += [_front_x(lathe([(33, 12), (34, -4), (31, -7), (28, -4), (24, 6), (0, 10)][::-1], CHM, (2, 0, 0), (1, 0, 0), 30, 2)), _front_x(lathe([(27, -3), (22, -6), (12, -8), (0, -8.5)][::-1], (0.60, 0.635, 0.665), (2, 0, 0), (1, 0, 0), 26, 5))]
    return tilt(o, d, p + n * 6)


def _front_x(r):
    """−x를 보는 모양: 세모와 법선이 어긋났으면 맞춘다."""
    v = r.p[r.t]
    fn = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    n = r.n if fn[:, 0].sum() * r.n[r.t[:, 0]][:, 0].sum() >= 0 and r.n[:, 0].mean() < 0 else -r.n
    bad = (fn * n[r.t[:, 0]]).sum(1) < 0
    return Raw(r.p, n, r.c, np.where(bad[:, None], r.t[:, ::-1], r.t))


def head_lamp():
    """헤드램프: 챙 밑에서 옆으로 길게 감아 도는 눈. 검은 테, 은빛 속, 둥근 등 둘."""
    s1 = float(sz(44))
    hi = [(s1, 14, 0)] + [(float(sz(z)), 13, u) for z, u in ((106, 0.17), (160, 0.35), (205, 0.51), (240, 0.64))] + [(float(sx(x)), 13, u) for x, u in ((-452, 0.76), (-400, 0.88), (-338, 1.0))]
    lo = [(p[0], p[1], u) for p, u in zip(SZ(LAMP_LO) + SH(LAMP_LO2), (0, 0.07, 0.17, 0.35, 0.51, 0.64, 0.76, 0.88, 1.0))]
    f = rails(lo, hi, body)
    ins = lambda k: (lambda u, v: f(k * 0.42 + (1 - k * 0.80) * u, k + (1 - 2 * k) * v))
    us = lin(0, 1, 27)
    out = []
    # 검은 테: 겉에서 안으로 말려 들어간다
    loop = np.array([(u, 0) for u in us] + [(1, v) for v in lin(0, 1, 5)[1:]] + [(u, 1) for u in us[::-1][1:]] + [(0, v) for v in lin(1, 0, 7)[1:]])
    L, V = loop.T
    rows = []
    for k, d in ((0.0, -6), (0.012, 3), (0.055, 6), (0.085, 2), (0.10, -40)):
        u, v = k * 0.42 + (1 - k * 0.80) * L, k + (1 - 2 * k) * V
        p = f(u, v)
        e = 2e-3
        n = nz(np.cross(f(np.clip(u + e, 0, 1), v) - f(np.clip(u - e, 0, 1), v), f(u, np.clip(v + e, 0, 1)) - f(u, np.clip(v - e, 0, 1))))
        n = np.where((n * (p - np.array(HC, float))).sum(1, keepdims=True) < 0, -n, n)
        rows.append(p + n * d)
    g = np.array(rows)
    r = surf(g, lambda i, j: BLK if i < 2 else (0.86, 0.875, 0.89))
    v = r.p[r.t]
    fn = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    if (fn * (v.mean(1) - np.array([-250, 1430, 150.0]))).sum() < 0:
        r = Raw(r.p, -r.n, r.c, r.t[:, ::-1])
    out.append(r)
    out.append(shell(ins(0.10), lin(0, 1, 27), lin(0, 1, 13), CHM, single=True, b=0, off=-40, away=HC, paint=lambda i, j: CHM if j % 3 else (0.70, 0.715, 0.73)))
    # 둥근 등 둘: 앞을 보는 것과 옆 앞을 보는 것
    for (s, h), rr, d in (((float(sz(120)), 74), 47, (-1, 0.0, 0.10)), ((float(sz(226)), 70), 44, (-1, 0.0, 0.34))):
        p, n = on_body(s, h, -30)
        o = [lathe([(rr * 1.10, -30), (rr * 1.12, -8), (rr * 1.10, 2), (rr * 1.02, 4), (rr * 0.98, 0)], BLK, (0, 0, 0), (-1, 0, 0), 36, 3), _front_x(lathe([(rr * 0.99, 1), (rr * 0.94, -8), (rr * 0.80, -17), (rr * 0.60, -23), (rr * 0.40, -25)], CHM, (0, 0, 0), (-1, 0, 0), 36, 3)),
             _front_x(lathe([(rr * 0.44, -26), (rr * 0.46, -12), (rr * 0.43, -7), (rr * 0.40, -8)], BLK, (0, 0, 0), (-1, 0, 0), 28, 2)), _front_x(lathe([(rr * 0.41, -9), (rr * 0.36, 0), (rr * 0.24, 6), (rr * 0.10, 8), (0, 8.5)], LENS, (0, 0, 0), (-1, 0, 0), 26, 5))]
        o += [_front_x(bar((13, rr * 0.5 * cos(t), rr * 0.5 * sin(t)), (6, rr * 0.92 * cos(t), rr * 0.92 * sin(t)), 2.4, 5, CHR, (0, -sin(t), cos(t)))) for t in np.arange(8) * pi / 4]
        out += tilt(o, d, p)
    return out


# ── 바퀴 ──
def tyre(Ro, W, r0, lugs, lug=52, c=TIRE, c2=TIRE2, twist=0.30):
    """농용 래디얼 타이어 (겉이 +z): 불룩한 옆면에 가는 테, 휘어 나온 높은 돌기가 어깨를 넘어 옆면까지 내려온다."""
    b, S, h = Ro - lug, Ro - lug - r0, W / 2
    half = [(r0 + 10, h * 0.70), (r0 + 15, h * 0.79), (r0 + 28, h * 0.845), (r0 + S * 0.145, h * 0.90), (r0 + S * 0.16, h * 0.925), (r0 + S * 0.19, h * 0.915), (r0 + S * 0.24, h * 0.935), (r0 + S * 0.26, h * 0.955), (r0 + S * 0.28, h * 0.950), (r0 + S * 0.40, h * 0.980), (r0 + S * 0.50, h * 0.992), (r0 + S * 0.525, h * 1.022), (r0 + S * 0.575, h * 1.022), (r0 + S * 0.60, h * 0.992), (r0 + S * 0.76, h * 0.965), (b - 26, h * 0.90), (b - 8, h * 0.82), (b, h * 0.70), (b + 6, h * 0.35), (b + 8, 0)]
    prof = [(r, -z) for r, z in half] + half[-2::-1]
    out = [spin(prof, c, (0, 0, 0), (0, 0, 1), 72, True)]
    # 돌기의 길: (꼭대기 r, z), (밑 r, z), 원둘레 쪽 자리, 폭 (밑, 꼭대기)
    st = []
    for t in lin(0, 1, 7):
        z = h * (-0.07 + 0.93 * t)
        st.append((Ro - 9 * (z / h) ** 2, z, b - 2, z, twist * (1 - t) ** 1.25 * (760 / Ro), 33 + 9 * t, 21 + 9 * t))
    st += [(Ro - 17, h * 0.955, b - 30, h * 0.80, -0.006, 43, 31), (b + 2, h * 1.03, b - 60, h * 0.86, -0.020, 43, 32), (b - S * 0.18, h * 1.045, b - S * 0.32, h * 0.90, -0.034, 40, 28), (b - S * 0.36, h * 0.985, b - S * 0.40, h * 0.93, -0.044, 34, 23)]
    st = np.array(st)
    q = st[:, 4]
    path = np.stack([q * Ro, np.where(np.arange(len(st)) < 7, st[:, 1], st[6, 1] + np.cumsum(np.r_[np.zeros(7), 30, 60, 60, 60][: len(st)]))], 1)
    d = nz(np.gradient(path, axis=0))
    pts = []
    for (rt, zt, rb, zb, a, wb, wt), (dx, dz), i in zip(st, d, range(len(st))):
        row = []
        cs_, sn_ = dz, -dx                                 # 길에 직각인 쪽 (원둘레, 폭)
        for rr, zz, w in ((rb, zb, -wb), (rt - 7, zt, -wt - 3), (rt, zt, -wt + 4), (rt, zt, wt - 4), (rt - 7, zt, wt + 3), (rb, zb, wb)):
            an = a + w * cs_ / Ro
            z_ = zz + (w * sn_ if i < 7 else 0)
            row.append((rr * cos(an), rr * sin(an), z_))
        pts.append(row)
    g = np.array(pts)
    one = []
    for k in range(5):
        for a, b in ((0, 8), (7, len(g))):
            one.append(surf(g[a:b, k:k + 2], lambda i, j: c2 if k == 2 else c))
    e0 = g[0]
    one.append(Raw(e0, np.tile((0, 0, -1.0), (6, 1)), c, [(0, i, i + 1) for i in range(1, 5)]))
    e1 = g[-1]
    one.append(Raw(e1, np.tile((0, 0, 1.0), (6, 1)), c, [(0, i, i + 1) for i in range(1, 5)]))
    r = join(*one)
    v = r.p[r.t]                                           # 세모마다 바깥을 보게
    axis_pt = g.reshape(-1, 6, 3).mean(1)
    cen = v.mean(1)
    near = axis_pt[np.argmin(((cen[:, None] - axis_pt[None]) ** 2).sum(2), 1)]
    fn = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    out_dir = cen - near * 0.985
    t = np.where(((fn * out_dir).sum(1) < 0)[:, None], r.t[:, ::-1], r.t)
    n = r.n.copy()
    fn2 = np.where(((fn * out_dir).sum(1) < 0)[:, None], -fn, fn)
    s = np.zeros(len(n)); np.add.at(s, r.t.ravel(), np.repeat((fn2 * n[r.t[:, 0]]).sum(1), 3))
    n[s < 0] *= -1
    left = Raw(r.p, n, r.c, t)
    right = left.flip()
    for i in range(lugs):
        a = 360 * i / lugs
        out += [left.turn((0, 0, 1), a), right.turn((0, 0, 1), a + 180 / lugs)]
    return out


def rim(r0, W, zd, c=YLW):
    """림: 바깥 테, 층진 속, 원판이 붙는 자리 zd까지와 그 뒤."""
    h = W / 2
    o = [(r0 - 60, zd - 6), (r0 - 58, zd + 26), (r0 - 34, zd + 60), (r0 - 30, h * 0.40), (r0 - 14, h * 0.50), (r0 - 11, h * 0.68), (r0 + 2, h * 0.74), (r0 + 5, h * 0.80), (r0 + 22, h * 0.835), (r0 + 24, h * 0.86), (r0 + 16, h * 0.875), (r0 + 2, h * 0.86)]
    face_ = lathe(o[::-1], c, (0, 0, 0), (0, 0, 1), 72, 7)
    lip = lathe([(r0 + 2, h * 0.70), (r0 + 26, h * 0.80), (r0 + 27, h * 0.86), (r0 + 20, h * 0.885), (r0 + 4, h * 0.868)], c, (0, 0, 0), (0, 0, 1), 72, 4)
    back = lathe([(r0 + 4, -h * 0.868), (r0 + 20, -h * 0.885), (r0 + 26, -h * 0.80), (r0 + 4, -h * 0.72)], c, (0, 0, 0), (0, 0, 1), 72, 4)
    inn = lathe([(r0 - 60, zd - 8), (r0 - 34, zd - 60), (r0 - 14, -h * 0.55), (r0 - 4, -h * 0.80), (r0 + 6, -h * 0.868)], c, (0, 0, 0), (0, 0, 1), 72, 6)
    fix = lambda r, s: r if ((r.n[:, :2] * r.p[:, :2]).sum(1)).mean() * s > 0 else Raw(r.p, -r.n, r.c, r.t[:, ::-1])
    return [fix(face_, -1), lip, back, fix(inn, -1)]


def disc_front(r0, zd, c=YLW):
    """앞바퀴 원판: 가운데가 조금 솟은 두꺼운 판."""
    a = lathe([(0, zd + 34), (128, zd + 34), (196, zd + 34), (212, zd + 28), (r0 - 82, zd + 2), (r0 - 56, zd + 6)][::-1], c, f=14, n=64)
    b = lathe([(0, zd + 16), (200, zd + 16), (r0 - 82, zd - 14), (r0 - 56, zd - 10)], c, f=8, n=64)
    return [_face(a, 1), _face(b, -1)]


def disc_rear(r0, zd, c=YLW):
    """뒷바퀴 원판: 깊이 들어앉아 가운데로 갈수록 솟고, 여덟 군데가 눌려 있다."""
    a = lathe([(0, zd + 56), (150, zd + 56), (222, zd + 56), (242, zd + 44), (r0 - 150, zd + 22), (r0 - 96, zd - 4), (r0 - 56, zd + 2)][::-1], c, f=16, n=72)
    b = lathe([(0, zd + 38), (226, zd + 38), (r0 - 150, zd + 4), (r0 - 96, zd - 22), (r0 - 56, zd - 16)], c, f=8, n=72)
    rr = (242 + r0 - 150) / 2 + 6
    holes = [lathe([(0, 1.0), (11, 1.0), (12, 0)][::-1], (0.10, 0.10, 0.10), (rr * cos(t), rr * sin(t), zd + 34.5), (0, 0, 1), 16) for t in np.arange(8) * pi / 4 + 0.2]
    return [_face(a, 1), _face(b, -1), *[_face(h, 1) for h in holes]]


def _face(r, s):
    """z축 쪽 s를 보게."""
    return r if r.n[:, 2].mean() * s > 0 else Raw(r.p, -r.n, r.c, r.t[:, ::-1])


def hub_front(z0, z1, c=YLW):
    """앞바퀴 허브: 감속기가 든 굵은 통이 밖으로 튀어나온다."""
    o = [lathe([(134, z0), (134, z0 + 10), (120, z0 + 18), (117, z1 - 12), (104, z1), (0, z1)], c, f=6, n=48), lathe([(24, z1), (24, z1 + 4), (0, z1 + 4)], c, (0, 0, 0), n=20, f=2), drum(8, z1, z1 + 7, ZINC, (66, 30, 0), (0, 0, 1), 6)]
    return [*o, *[drum(6.5, z1, z1 + 5, c, (90 * cos(t), 90 * sin(t), 0), (0, 0, 1), 6) for t in np.arange(6) * pi / 3 + 0.4]]


ZINC = (0.755, 0.77, 0.785)


def hub_rear(z0, z1, c=YLW):
    return [lathe([(150, z0), (150, z0 + 14), (138, z0 + 20), (112, z0 + 26), (104, z1 - 10), (94, z1), (0, z1)], c, f=6, n=48), lathe([(46, z1), (44, z1 + 8), (0, z1 + 8)], c, n=28, f=3)]


# ── 앞 흙받이 ──
_FR = Pchip([4, 20, 50, 80, 98, 108], [672, 676, 684, 700, 726, 752])


def front_fender(FY, z0=528, z1=1012):
    """얇고 넓은 검은 흙받이: 앞 끝이 살짝 들리고, 뒤로 타이어를 따라 내려온다. 바깥 모서리는 아래로 접혔다."""
    edge = Pchip([0, 0.02, 0.06, 0.13, 0.3, 0.7, 0.87, 0.94, 0.98, 1], [-30, -9, -1, 4, 9, 9, 4, -1, -9, -34])
    def f(u, v):
        th = 5 + 101 * u
        end = np.minimum(1 - u, u * 1.25)
        tap = np.clip(end / 0.09, 0, 1)
        w = 1 - 0.16 * (1 - np.sqrt(np.clip(1 - (1 - tap) ** 2, 0, 1)))
        z = (z0 + z1) / 2 + (v - 0.5) * (z1 - z0) * w
        q = _FR(th) + edge(v)
        t = np.radians(th)
        return np.stack([q * np.cos(t), FY + q * np.sin(t), z], -1)
    return shell(f, np.r_[0, 0.02, 0.05, 0.09, lin(0.15, 0.85, 14), 0.91, 0.95, 0.98, 1], np.r_[0, 0.02, 0.06, 0.13, 0.3, 0.5, 0.7, 0.87, 0.94, 0.98, 1], BLK, 5, 2, (0, FY, 770), back=(0.125, 0.13, 0.14))


# ── 뒤 흙받이 ──
_RO = Pchip([30, 45, 60, 90, 120, 145, 170], [1002, 1008, 1020, 1036, 1042, 1032, 1012])


def rear_fender(RX, RY):
    """초록 흙받이: 캐빈 벽에서 바퀴 위로 둥글게 넘어간다."""
    dr = Pchip([0, 0.12, 0.35, 0.6, 0.8, 0.93, 1], [2, 0, -3, -14, -36, -62, -84])
    def f(u, v):
        th = 48 + 119 * u
        t = np.radians(th)
        tail = np.clip((0.08 - u) / 0.08, 0, 1) ** 2 * 26
        c = np.clip((0.10 - u) / 0.10, 0, 1) ** 2.2 * 0.34         # 안쪽 끝 모서리를 둥글린다
        v = c + (1 - c) * v
        q = _RO(th) + dr(v)
        return np.stack([RX + q * np.cos(t), RY + q * np.sin(t) - tail, 596 + 274 * v], -1)
    return shell(f, lin(0, 1, 26), np.r_[0, 0.12, 0.25, 0.4, 0.55, 0.68, 0.8, 0.88, 0.95, 1], GRN, 6, 3.5, (RX, RY, 700), back=BLK)


def rear_wide(RX, RY):
    """검은 바깥 흙받이: 넓은 타이어를 덮도록 부풀고 끝이 안으로 말린다."""
    zz = Pchip([0, 0.2, 0.45, 0.7, 0.88, 0.96, 1], [864, 906, 965, 1030, 1078, 1092, 1082])
    dr = Pchip([0, 0.2, 0.45, 0.7, 0.88, 0.96, 1], [-76, -82, -96, -124, -165, -200, -214])
    def f(u, v):
        th = 38 + 131 * u
        t = np.radians(th)
        q = _RO(th) + dr(v)
        end = np.clip(np.minimum(u, 1 - u) / 0.07, 0, 1)
        pull = (1 - np.sqrt(np.clip(1 - (1 - end) ** 2, 0, 1))) * 46
        return np.stack([RX + q * np.cos(t), RY + q * np.sin(t), zz(v) - pull * v], -1)
    lip = run([(RX + (_RO(th) - 79) * cos(math.radians(th)), RY + (_RO(th) - 79) * sin(math.radians(th)), 866) for th in lin(40, 167, 30)], rsec(9, 12, 3), BLK, (0, 0, 1))
    return [shell(f, np.r_[0, 0.02, 0.045, 0.07, lin(0.12, 0.9, 20), 0.93, 0.955, 0.98, 1], np.r_[0, 0.1, 0.2, 0.33, 0.45, 0.58, 0.7, 0.8, 0.88, 0.94, 1], BLK, 6, 3, (RX, RY, 900), back=BLK), lip]


def wheel_house(RX, RY):
    """흙받이 안쪽 벽 (검은 판): 캐빈 옆 아래에서 바퀴 안쪽을 막는다."""
    arc = [(RX + (_RO(th) - 8) * cos(math.radians(th)), RY + (_RO(th) - 8) * sin(math.radians(th))) for th in lin(58, 165, 22)]
    return [side(arc + [(1480, 1000), (1700, 1000), (1860, 1120), (2500, 1120), (2760, 1300)], 584, 596, BLK), R.rbox(3030, 3044, 1372, 1512, 612, 856, BLK, 6)]


# ── 캐빈 ──
CY0, CY1 = 1040.0, 2352.0                                  # 문턱, 처마
_CZ = Pchip([960, 1130, 1450, 1820, 2150, 2330, 2450], [520, 556, 606, 634, 632, 616, 590])
_CT = Pchip([900, 1040, 1350, 1700, 2100, 2360], [0.935, 0.955, 0.995, 1.0, 0.975, 0.945])
cz = lambda x, y: _CZ(x) * _CT(y)
cabside = lambda x, y: np.stack(np.broadcast_arrays(x, y, cz(x, y)), -1)
_FX = lambda z, y: 1108 - (1108 - 972) * (1 - np.clip(np.abs(z) / 540, 0, 1) ** 2.3) + (y - 1700) * -0.012      # 앞유리의 휨
_BX = lambda z, y: 2372 + (2446 - 2372) * (1 - np.clip(np.abs(z) / 590, 0, 1) ** 2.4) + (y - 1700) * -0.035
CC = (1700, 1700, 0)

glass = lambda F, us, vs, away=CC: shell(F, us, vs, GLS, single=True, b=0, away=away)
RXY = (2400.0, 740.0)


def fender_line(x, gap=0.0):
    """뒤 흙받이 윗선의 높이 (문과 옆 창의 아래 가장자리)."""
    x = np.asarray(x, float)
    y = np.full(np.broadcast(x).shape, 1000.0)
    for _ in range(3):
        th = np.degrees(np.arctan2(np.maximum(y - RXY[1], 1), x - RXY[0]))
        q = _RO(np.clip(th, 30, 170)) + 4 + gap
        y = RXY[1] + np.sqrt(np.maximum(q ** 2 - (x - RXY[0]) ** 2, 0))
    return y


def pillars():
    """기둥과 위아래 틀: 가는 검은 기둥, 굵은 뒤 기둥, 문턱, 처마."""
    col = lambda x0, x1, y0_, y1, w, d, inset=0, n=9, c=BLK, r=9: run([(x0 + (x1 - x0) * t, y0_ + (y1 - y0_) * t, float(cz(x0 + (x1 - x0) * t, y0_ + (y1 - y0_) * t)) - d / 2 - inset) for t in lin(0, 1, n)], rsec(w, d, r), c, OUT)
    a = [col(1140, 1132, CY0 - 10, CY1, 62, 58), col(1828, 1812, 1600, CY1, 50, 46), col(2318, 2292, 1560, CY1, 96, 62, 2)]
    xs = lin(1112, 1430, 8)
    a.append(run([(x, CY0 - 6, float(cz(x, CY0)) - 30) for x in xs], rsec(52, 60, 10), BLK, OUT))
    a.append(run([(x, CY1 - 8, float(cz(x, CY1)) - 34) for x in lin(1100, 2330, 14)], rsec(64, 66, 10), BLK, OUT))
    # 흙받이를 따라 문 아래에서 옆 창 밑까지 두른 검은 테
    th = lin(163, 101, 20)
    line = [(RXY[0] + (_RO(t) + 14) * cos(math.radians(t)), RXY[1] + (_RO(t) + 14) * sin(math.radians(t))) for t in th]
    a.append(run([(x, y, float(cz(x, y)) - 16) for x, y in line], rsec(30, 34, 8), BLK, OUT))
    return a


def cross_bars():
    """좌우를 잇는 앞뒤 틀: 앞 처마, 앞 밑, 뒤 처마, 뒤 밑."""
    zz = lin(-520, 520, 15)
    o = [run([(float(_FX(z, CY1)) + 26, CY1 - 14, z) for z in zz], rsec(56, 52, 8), BLK, UP), run([(float(_BX(z, CY1)) - 26, CY1 - 14, z) for z in lin(-560, 560, 13)], rsec(56, 60, 8), BLK, UP), run([(float(_BX(z, 1540)) - 22, 1540, z) for z in lin(-588, 588, 13)], rsec(70, 60, 10), BLK, UP)]
    o.append(run([(float(_FX(z, 1110)) + 22, 1110, z) for z in zz], rsec(60, 48, 8), BLK, UP))
    # 뒤 아래 벽
    o.append(shell(lambda z, y: np.stack(np.broadcast_arrays(_BX(z, 1500) - 20, y, z), -1), lin(-590, 590, 13), lin(1080, 1536, 5), BLK, 8, 3, CC, back=BEIGE))
    o.append(flat([(985, -470), (985, 470), (1110, 520), (1460, 580), (2380, 580), (2420, 400), (2420, -400), (2380, -580), (1460, -580), (1110, -520)], CY0 - 6, 1078, BLK))
    return o


def door():
    """왼쪽 문: 틀 없는 큰 유리에 검은 띠, 아래는 흙받이를 따라 굽는다."""
    x0, x1 = 1168, 1806
    low = lambda x: np.maximum(CY0 + 26, np.where(x > 1405, fender_line(np.maximum(x, 1405), 34), 0))
    f = lambda x, v: cabside(x, low(x) + v * (CY1 - 46 - low(x)))
    us = np.r_[lin(x0, 1400, 6), lin(1425, x1, 14)]
    vs = lin(0, 1, 12)
    out = [glass(f, us, vs)]
    m = 26.0
    band = lambda F, a, b: shell(F, a, b, BLK, 5, 1.8, CC, off=2.5, back=BLK)
    out += [band(lambda x, v: cabside(x0 + x * m, low(x0 + x * m) + v * (CY1 - 46 - low(x0 + x * m))), lin(0, 1, 2), vs), band(lambda x, v: cabside(x1 - m * 0.8 + x * m * 0.8, low(x1 - m + x * m) + v * (CY1 - 46 - low(x1 - m + x * m))), lin(0, 1, 2), vs),
            band(lambda x, v: cabside(x, CY1 - 46 - m * v), us, lin(0, 1, 2)), band(lambda x, v: cabside(x, low(x) + m * v), us, lin(0, 1, 2))]
    return out


def door_handle():
    """문손잡이: 세로로 긴 검은 받침에 우묵한 손잡이."""
    x, y = 1236, 1560
    z = float(cz(x, y))
    o = [run(bent([(x - 26, y - 96, z + 6), (x - 30, y + 96, z + 6), (x + 30, y + 100, z + 6), (x + 34, y - 92, z + 6), (x - 26, y - 96, z + 6)], 26), rsec(15, 14, 5), BLK, OUT, caps=False), planar([(-28, -90), (30, -90), (30, 92), (-30, 92)], (x + 2, y + 2, z + 1), (1, 0, 0), (0, 1, 0), 5, (0.16, 0.165, 0.178)), R.rod_(9, -8, 6, ZINC, (x + 4, y - 60, z + 4), (0, 0, 1), 16, 2)]
    # 문틀 뒤의 경첩 둘
    return o + [R.rbox(1792, 1846, yy - 16, yy + 16, float(cz(1820, yy)) - 6, float(cz(1820, yy)) + 16, BLK, 5) for yy in (1700, 2230)]


def windshield():
    f = lambda z, y: np.stack(np.broadcast_arrays(_FX(z, y), y, z * np.where(y < 1700, _CT(y), _CT(y))), -1)
    o = [glass(f, lin(-532, 532, 25), lin(1134, CY1 - 34, 6))]
    band = lambda a, b, c, d: shell(f, a, b, BLK, 5, 1.8, CC, off=2.5, back=BLK)
    return o + [band(lin(-532, 532, 21), [CY1 - 66, CY1 - 34], 0, 0), band(lin(-532, 532, 21), [1130, 1156], 0, 0), *[band(sorted([s * 532, s * 508]), lin(1134, CY1 - 34, 6), 0, 0) for s in (-1, 1)]]


def side_window(s=1):
    """문 뒤의 옆 창."""
    x0, x1 = 1846, 2268
    low = lambda x: np.maximum(fender_line(x, 34), 0)
    f = lambda x, v: cabside(x, low(x) + v * (CY1 - 44 - low(x)))
    vs = lin(0, 1, 7)
    us = lin(x0, x1, 9)
    band = lambda F, a, b: shell(F, a, b, BLK, 5, 1.6, CC, off=2.5, back=BLK)
    return [glass(f, us, vs), band(lambda x, v: cabside(x, CY1 - 44 - 22 * v), us, lin(0, 1, 2)), band(lambda x, v: cabside(x, low(x) + 22 * v), us, lin(0, 1, 2)), band(lambda x, v: f(x0 + x * 20, v), lin(0, 1, 2), vs), band(lambda x, v: f(x1 - 20 + x * 20, v), lin(0, 1, 2), vs)]


def rear_window():
    f = lambda z, y: np.stack(np.broadcast_arrays(_BX(z, y), y, z), -1)
    band = lambda a, b: shell(f, a, b, BLK, 5, 1.8, CC, off=2.5, back=BLK)
    return [glass(f, lin(-548, 548, 17), lin(1572, CY1 - 44, 5)), band(lin(-548, 548, 15), [CY1 - 70, CY1 - 44]), band(lin(-548, 548, 15), [1572, 1600]), band([-548, -524], lin(1572, CY1 - 44, 5)), band([524, 548], lin(1572, CY1 - 44, 5)),
            *[R.rbox(2400, 2462, CY1 - 58, CY1 - 26, z - 34, z + 34, BLK, 6) for z in (-360, 360)], R.rbox(2446, 2478, 1590, 1622, -46, 46, BLK, 7)]


# ── 지붕 ──
_OL = [(1012, 0), (1006, 130), (996, 270), (1002, 400), (1036, 502), (1110, 574), (1260, 616), (1560, 644), (1900, 652), (2180, 642), (2330, 610), (2412, 540), (2442, 420), (2452, 210), (2454, 0)]


def _outline(push=0.0, notch=0.0):
    """지붕 둘레 (위에서 본 것), push만큼 밖으로. notch는 앞 가운데를 뒤로 물리는 깊이."""
    p = np.array(_OL, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    fx, fz = Pchip(s / s[-1], p[:, 0]), Pchip(s / s[-1], p[:, 1])
    def g(t):
        t = np.asarray(t, float)
        a = np.abs(t)
        x, z = fx(a), fz(a)
        e = 1e-3
        dx, dz = fx(np.clip(a + e, 0, 1)) - fx(np.clip(a - e, 0, 1)), fz(np.clip(a + e, 0, 1)) - fz(np.clip(a - e, 0, 1))
        ln = np.hypot(dx, dz)
        nx, nz_ = -dz / ln, dx / ln
        x = x + nx * push + notch * np.clip(1 - (z / 235.0) ** 4, 0, 1) * (a < 0.3)
        return x, (z + nz_ * push) * np.where(t < 0, -1, 1)
    return g


_RT = Pchip([980, 1150, 1500, 2000, 2300, 2460], [2486, 2500, 2514, 2510, 2494, 2476])
_RD = Pchip([0, 0.5, 0.75, 0.88, 0.955, 0.985, 1], [0, 5, 16, 30, 48, 60, 78])


_ARCH = lambda z: 34 * (1 - np.clip(np.abs(np.asarray(z, float)) / 700, 0, 1) ** 2.4)      # 가운데가 이만큼 솟는다
_side = lambda t: (lambda k: k * k * (3 - 2 * k))(np.clip((np.abs(t) - 0.26) / 0.16, 0, 1))      # 앞 모서리의 등 자리를 지나면 초록이 더 내려온다


def roof_cap():
    """지붕 위 초록 뚜껑: 얇고 가장자리가 둥글게 꺾인다. 앞 가운데는 수신기 자리만큼 뒤로 물러났다."""
    o = _outline(4, 118)
    def f(t, q):
        x, z = o(t)
        cx = np.clip(x, 1330, 2150)
        X, Z_ = cx + q * (x - cx), q * z
        return np.stack([X, _RT(np.clip(X, 980, 2460)) + _ARCH(Z_) - _RD(q) * (1 + 0.72 * _side(t)), Z_], -1)
    t = np.r_[lin(-1, -0.5, 13), lin(-0.44, -0.10, 14), lin(-0.075, 0.075, 7), lin(0.10, 0.44, 14), lin(0.5, 1, 13)]
    cap_ = shell(f, t, np.r_[0, 0.25, 0.5, 0.65, 0.78, 0.88, 0.94, 0.975, 1], GRN, 8, 4, (1700, 2300, 0), back=INK)
    # 위에 눌러 놓은 낮은 단 (환기구 뚜껑 자리)
    pad = shell(lambda x, z: np.stack(np.broadcast_arrays(x, _RT(x) + _ARCH(z) - _RD(np.clip(np.abs(z) / 640, 0, 1)) + 0 * z, z), -1), lin(1560, 2240, 9), lin(-330, 330, 9), GRN, 9, 5, (1700, 2300, 0), off=7)
    return [cap_, pad]


def roof_band():
    """초록 뚜껑 밑의 검은 처마: 앞은 등이 박힌 챙, 옆은 가는 띠."""
    rows = []
    t = np.r_[lin(-1, -0.45, 14), lin(-0.42, 0.42, 45), lin(0.45, 1, 14)]
    for push, y in ((-40, 2434), (-10, 2427), (-1, 2414), (3, 2396), (0, 2370), (-10, 2352), (-46, 2344), (-120, 2342)):
        a, b = _outline(push)(t), _outline(push - 15)(t)
        k = _side(t)
        x, z = a[0] * (1 - k) + b[0] * k, a[1] * (1 - k) + b[1] * k
        rows.append(np.stack([x, y + _ARCH(z) * np.interp(y, [2342, 2352, 2440], [0.0, 0.35, 1.0]) * (np.abs(t) < 0.5) - k * np.interp(y, [2352, 2452], [0, 74]), z], 1))
    g = np.array(rows)
    r = surf(g, lambda i, j: BLK)
    d = (r.n * (r.p - np.array([1700, 2400, 0]))).sum()
    return r if d > 0 else Raw(r.p, -r.n, r.c, r.t[:, ::-1])


def roof_lamps():
    """앞 처마 모서리의 타원 작업등 둘 (왼쪽)."""
    out = []
    for z, x, d, w in ((262, 996, (-1, -0.16, 0.10), 84), (430, 1012, (-1, -0.16, 0.42), 78)):
        k = w / 84
        out += tilt(_oval_lamp(80 * k, 46 * k), d, (x - 4, 2397 + 0.72 * float(_ARCH(z)), z))
    return out


def _oval_lamp(a, b, depth=26):
    """−x를 보는 타원 등: 검은 테, 은빛 속, 볼록한 유리와 세로 결."""
    el = lambda ka, kb, x, n=32: [(x, kb * math.sin(t), ka * math.cos(t)) for t in np.arange(n) * 2 * pi / n]
    o = [loft([el(a * 0.86, b * 0.80, 40), el(a, b, 22), el(a, b, -8), el(a * 0.95, b * 0.93, -14)], BLK), loft([el(a * 0.95, b * 0.93, -14), el(a * 0.88, b * 0.84, -13)], BLK, False), loft([el(a * 0.90, b * 0.86, -8), el(a * 0.88, b * 0.84, -15), el(a * 0.66, b * 0.62, -21), el(a * 0.30, b * 0.28, -24)], LENS)]
    return o + [bar((-23.4 + abs(z) * 0.09, -b * 0.5, z * a / 80), (-23.4 + abs(z) * 0.09, b * 0.5, z * a / 80), 2.6, 2.4, CHR, (1, 0, 0)) for z in (-42, -21, 0, 21, 42)]


def beacon(x, z, y):
    """모서리에 세운 주황 경광등과 대."""
    A = (0.90, 0.37, 0.02)
    o = [rod((x, y - 20, z), (x, y + 74, z), 9, BLK, 14), lathe([(20, 58), (22, 66), (16, 74), (0, 76)], BLK, (x, y, z), UP, 20, 3), lathe([(40, 76), (53, 80), (54, 108), (49, 116), (0, 116)], BLK, (x, y, z), UP, 32, 4), lathe([(48, 114), (50, 128), (50, 156), (46, 178), (36, 192), (18, 199), (0, 200)], A, (x, y, z), UP, 32, 9)]
    return o + [*[bar((x + 50 * cos(t), y + 124, z + 50 * sin(t)), (x + 49 * cos(t), y + 166, z + 49 * sin(t)), 3, 3, (0.80, 0.30, 0.02), (cos(t), 0, sin(t))) for t in np.arange(16) * pi / 8], rbar((x - 4, y - 24, z), (x + 60, y - 30, z - (30 if z > 0 else -30)), 26, 10, BLK, 3)]


def gps():
    """앞 가운데의 위성 수신기: 초록 밑판에 노란 둥근 머리."""
    el = lambda a, b, y, dx=0, n=36, e=2.5: [(1090 + dx + a * np.sign(math.cos(t)) * abs(math.cos(t)) ** (2 / e), y, b * np.sign(math.sin(t)) * abs(math.sin(t)) ** (2 / e)) for t in np.arange(n) * 2 * pi / n]
    base = [el(92, 98, 2482, 4), el(112, 118, 2490), el(118, 124, 2508, -2), el(116, 122, 2532, -2)]
    dome = [el(115, 121, 2533, -2), el(116, 122, 2546, -2), el(108, 114, 2574), el(88, 96, 2598, 4), el(54, 62, 2613, 8), el(14, 16, 2618, 10)]
    return [r.move(0, 28, 0) for r in (loft(base, GRN), loft(dome, YLW), R.rbox(1030, 1160, 2440, 2486, -70, 70, BLK, 8), rbar((1096, 2452, -170), (1096, 2452, 170), 40, 22, BLK, 5))]


# ── 거울과 등 ──
def mirror():
    """거울 (왼쪽): 처마 모서리에서 앞 옆으로 뻗은 납작한 팔 끝에 크고 납작한 거울이 매달린다."""
    p = [(1118, 2290, 540), (1040, 2322, 700), (930, 2340, 890), (890, 2338, 960)]
    q = curve(p, 16)
    o = [run(q, rsec(24, 58, 8), BLK, UP, grow=[(1, 1 - 0.42 * t) for t in lin(0, 1, len(q))]), R.rbox(1092, 1140, 2246, 2334, 520, 566, BLK, 8), pipe([(892, 2342, 955), (872, 2352, 1010), (872, 2300, 1016), (878, 2190, 1016)], 12, BLK, 30, 12)]
    def pane(cy, h, w, z=1016, x=880):
        """검은 등판은 앞(−x), 거울면은 뒤(+x)."""
        pf = lambda k, dz=0: [(z + dz + (w / 2 * k) * np.sign(math.cos(t)) * abs(math.cos(t)) ** (2 / 6), cy + (h / 2 * (k + (1 - k) * (1 - w / h))) * np.sign(math.sin(t)) * abs(math.sin(t)) ** (2 / 6)) for t in np.arange(40) * 2 * pi / 40]
        ring = lambda k, dx: [(x + dx, b, a) for a, b in pf(k)]
        return [loft([ring(0.62, -58), ring(0.84, -50), ring(0.97, -26), ring(1.0, 0), ring(0.985, 14), ring(0.93, 16)], BLK), loft([ring(0.93, 16.5), ring(0.92, 18)], (0.77, 0.80, 0.83))]
    o += pane(2098, 268, 196) + pane(1896, 118, 184)
    return [*o, R.rbox(846, 884, 2120, 2196, 992, 1040, BLK, 10), R.rbox(858, 880, 1946, 1972, 950, 1082, BLK, 6)]


def signal():
    """앞 기둥에서 나온 팔의 방향등(반은 주황, 반은 맑은 유리)과 그 위 작업등."""
    o = [run(curve([(1130, 1610, 520), (1085, 1612, 600), (1050, 1616, 690), (1046, 1618, 752)], 12), rsec(40, 74, 12), BLK, UP, grow=[(1, 1 - 0.3 * t) for t in lin(0, 1, 13)][:13])]
    el = lambda a, b, x, n=30: [(x, b * math.sin(t), a * math.cos(t)) for t in np.arange(n) * 2 * pi / n]
    lens = lambda c: loft([el(62, 40, -10), el(60, 38, -34), el(48, 28, -50), el(24, 14, -57), el(4, 3, -58)], c)
    o += tilt([loft([el(50, 30, 40), el(66, 44, 14), el(68, 46, -10), el(62, 40, -13)], BLK), cut(lens((0.93, 0.42, 0.03)), 0)[0], cut(lens(LENS), 0)[1]], (-1, 0, 0.22), (1040, 1622, 790))
    o += [rod((1056, 1650, 690), (1056, 1700, 690), 9, BLK, 12)]
    return o, tilt(_oval_lamp(70, 48), (-1, -0.10, 0.12), (1052, 1746, 692))


# ── 왼쪽 통 · 발판 · 배기 ──
def _pot(rows, c, f=0.30, n=44):
    """높이마다 (y, x0, x1, z0, z1)인 둥근 네모 단면을 이은 플라스틱 통."""
    e = 5.0
    ring = lambda y, a, b, c0, d: [((a + b) / 2 + (b - a) / 2 * np.sign(math.cos(t)) * abs(math.cos(t)) ** (2 / e), y, (c0 + d) / 2 + (d - c0) / 2 * np.sign(math.sin(t)) * abs(math.sin(t)) ** (2 / e)) for t in np.arange(n) * 2 * pi / n]
    return loft([ring(*r) for r in rows], c)


def tank():
    """왼쪽 앞바퀴 뒤의 검은 연료통: 앞은 흙받이를 따라 우묵하고 위가 어깨처럼 둥글다."""
    PL = (0.128, 0.132, 0.142)
    body_ = _pot([(652, 890, 1052, 430, 838), (664, 872, 1066, 416, 852), (700, 858, 1074, 408, 862), (800, 832, 1078, 404, 868), (920, 800, 1080, 400, 868), (1040, 764, 1080, 400, 862), (1130, 742, 1078, 400, 850), (1190, 744, 1070, 404, 826), (1226, 768, 1050, 420, 796), (1240, 800, 1020, 446, 764)], PL)
    neck = lathe([(74, 1222), (66, 1240), (54, 1256), (52, 1276), (0, 1276)], PL, (968, 0, 690), UP, 36, 6)
    return [body_, neck]


def tank_cap():
    """초록 연료 뚜껑."""
    o = [lathe([(50, 1276), (54, 1280), (54, 1304), (46, 1312), (0, 1313)], GRN, (968, 0, 690), UP, 36, 5), rbar((930, 1318, 690), (1006, 1318, 690), 16, 15, GRN, 5)]
    return o + [bar((968 + 54 * cos(t), 1282, 690 + 54 * sin(t)), (968 + 54 * cos(t), 1302, 690 + 54 * sin(t)), 6, 4, GRN, (cos(t), 0, sin(t))) for t in np.arange(18) * pi / 9]


def def_tank():
    """그 아래의 요소수 통과 파란 뚜껑."""
    PL = (0.128, 0.132, 0.142)
    o = [_pot([(392, 922, 1040, 500, 790), (404, 902, 1060, 480, 812), (430, 892, 1068, 470, 826), (560, 880, 1072, 440, 846), (636, 874, 1068, 424, 852), (646, 890, 1054, 438, 838)], PL)]
    return o + [lathe([(52, -6), (50, 8), (40, 10), (38, 2)], BLK, (985, 560, 846), OUT, 32, 3), lathe([(38, 0), (38, 20), (32, 26), (0, 27)], (0.10, 0.32, 0.68), (985, 560, 846), OUT, 30, 4), *[bar((985 + 38 * cos(t), 560 + 38 * sin(t), 850), (985 + 38 * cos(t), 560 + 38 * sin(t), 864), 6, 4, (0.10, 0.32, 0.68), (cos(t), sin(t), 0)) for t in np.arange(12) * pi / 6]]


def steps(s=1):
    """초록 사다리: 양옆 판과 구멍 난 발판 셋, 맨 아래는 고무로 매단 발판."""
    o = []
    sid = [(1112, 430), (1112, 1010), (1150, 1030), (1168, 1030), (1168, 430)]
    o.append(R.out_([(1400, 418), (1400, 700), (1452, 960), (1470, 1036), (1330, 1036), (1330, 418)], 7, GRN, [], 14, (0, 0, 566)))
    o.append(R.out_(sid, 7, GRN, [], 10, (0, 0, 566)))
    for i, (y, z1) in enumerate(((930, 790), (690, 836), (450, 866))):
        x1 = 1408 if i else 1436
        o.append(R.out_([(1108, 574), (x1, 574), (x1, z1 - 20), (x1 - 20, z1), (1128, z1), (1108, z1 - 20)], 6, GRN, [(x, z, 15) for x in np.arange(1158, x1 - 30, 58) for z in np.arange(624, z1 - 24, 58)], 0, (0, y, 0), (1, 0, 0), (0, 0, 1)))
        o += [rbar((1112, y - 14, z1 - 3), (x1 - 4, y - 14, z1 - 3), 7, 36, GRN, 2), *[rbar((x, y - 14, 574), (x, y - 14, z1 - 4), 7, 34, GRN, 2) for x in (1112, x1 - 4)]]
        # 옆판에서 발판 끝까지 이어 주는 세로 판
    o += [R.out_([(574, 418), (866, 418), (866, 470), (838, 700), (792, 944), (760, 1030), (574, 1030)], 6, GRN, [], 16, (1410, 0, 0), (0, 0, 1), (0, 1, 0))]
    y = 236
    o += [R.out_([(1128, 600), (1390, 600), (1390, 850), (1370, 870), (1148, 870), (1128, 850)], 6, GRN, [(x, z, 15) for x in np.arange(1172, 1380, 58) for z in np.arange(646, 850, 58)], 0, (0, y, 0), (1, 0, 0), (0, 0, 1)), rbar((1130, y - 10, 867), (1388, y - 10, 867), 7, 30, GRN, 2), *[rbar((x, y, 720), (x, 440, 720), 8, 150, BLK, 3, (0, 0, 1)) for x in (1132, 1386)]]
    return o


def grab_rails(s=1):
    """문 앞뒤의 검은 손잡이 관."""
    return [pipe([(1106, 1330, 566), (1092, 1330, 640), (1092, 1980, 640), (1110, 2010, 560)], 13, BLK, 46, 12), pipe([(1090, 1050, 600), (1078, 1060, 668), (1078, 1300, 660), (1100, 1330, 610)], 12, BLK, 40, 12)]


def stack():
    """오른쪽 배기관: 매끈한 검은 통이 위로 서고 끝이 앞으로 굽어 비스듬히 잘렸다."""
    x, z = 1004, -640
    tip = curve([(x, 2388, z), (x, 2450, z), (x - 14, 2512, z), (x - 52, 2570, z), (x - 104, 2612, z)], 16)
    o = [lathe([(60, 1496), (62, 1502), (62, 2372), (58, 2384), (46, 2392), (44, 2400)], BLK, (x, 0, z), UP, 36, 5), sweep(tip, np.r_[np.full(len(tip) - 2, 45.0), 45.5, 46.0], BLK, 26, False), sweep(tip[::-1], 41, INK, 22, False)]
    r = o[2]
    o[2] = Raw(r.p, -r.n, r.c, r.t[:, ::-1])
    a = tip[-1]; d = nz(tip[-1] - tip[-2])
    return [*o, ringed(43.5, 2.8, BLK, a, d, 30, 6)]


def canister():
    """그 아래 굵은 검은 통 (요소수 촉매)."""
    x, z = 1004, -640
    return [lathe([(70, 742), (92, 756), (116, 800), (128, 860), (132, 940), (132, 1300), (126, 1350), (104, 1400), (78, 1440), (66, 1470), (64, 1500)], BLK, (x, 0, z), UP, 44, 16), lathe([(134, 1286), (137, 1292), (137, 1306), (134, 1312)], (0.155, 0.16, 0.17), (x, 0, z), UP, 44, 2), lathe([(0, 742), (70, 742)], BLK, (x, 0, z), UP, 30)]


def stack_guard():
    """배기관을 기둥에 잡아 주는 띠와 받침."""
    x, z = 1004, -640
    return [*[lathe([(63, y - 16), (68, y - 14), (68, y + 14), (63, y + 16)], (0.155, 0.16, 0.17), (x, 0, z), UP, 36, 2) for y in (1560, 2230)], rbar((x + 56, 2230, z + 14), (1118, 2230, -556), 12, 40, BLK, 3), rbar((x + 56, 1560, z + 14), (1118, 1560, -580), 12, 40, BLK, 3), *[R.rod_(8, 66, 84, ZINC, (x, y, z), (0.3, 0, -1), 6, 2) for y in (1560, 2230)]]


def right_cover():
    """오른쪽 발판 앞의 검은 배터리 집."""
    PL = (0.128, 0.132, 0.142)
    return [_pot([(410, 900, 1050, -790, -470), (424, 880, 1068, -812, -452), (470, 868, 1076, -830, -440), (600, 850, 1080, -842, -430), (700, 840, 1082, -838, -424), (736, 850, 1074, -824, -432), (748, 876, 1050, -800, -460)], PL), R.rbox(930, 1020, 540, 600, -848, -838, (0.80, 0.09, 0.07), 6), R.rod_(16, 0, 14, BLK, (975, 570, -848), (0, 0, -1), 18, 3)]


# ── 앞 링크 ──
def hitch_arms():
    """접어 올린 앞 링크 팔 (왼쪽): 끝에 갈고리."""
    p = [(-606, 452), (-570, 478), (-566, 560), (-604, 720), (-632, 900), (-622, 960), (-606, 1006), (-620, 1062), (-660, 1086), (-704, 1074), (-722, 1040), (-700, 1022), (-684, 1042), (-660, 1036), (-652, 1010), (-672, 980), (-694, 930), (-690, 760), (-668, 560), (-650, 462)]
    return [R.out_(p, 34, GRN, [(-608, 520, 21), (-664, 880, 9)], 7, (0, 0, 262)), R.rod_(30, 196, 312, GRN, (-608, 520, 0), OUT, 30, 4), R.rod_(20, 308, 322, ZINC, (-608, 520, 0), OUT, 28, 3), R.rod_(9, 322, 330, ZINC, (-608, 520, 0), OUT, 6, 1), pipe([(-672, 900, 302), (-690, 905, 326), (-694, 800, 326), (-680, 790, 302)], 5, ZINC, 16, 8)]


def hitch_mount():
    """앞 링크를 받치는 옆판 (왼쪽)과 볼트."""
    p = [(-150, 978), (-440, 978), (-540, 960), (-562, 910), (-574, 640), (-590, 560), (-560, 486), (-470, 470), (-400, 512), (-330, 620), (-250, 690), (-150, 730)]
    o = [R.out_(p, 22, GRN, [(-520, 900, 13), (-520, 840, 13), (-470, 780, 16), (-430, 620, 13)], 18, (0, 0, 232))]
    return o + [g for x, y in ((-200, 900), (-200, 840), (-200, 780), (-262, 924), (-262, 750)) for g in (R.rod_(17, 254, 260, ZINC, (x, y, 0), OUT, 20, 1), R.rod_(12, 258, 272, ZINC, (x, y, 0), OUT, 6, 2))]


def hitch_mid():
    """가운데: 아래 가로축, 들어 올리는 실린더, 윗 링크 걸이, 구멍 난 앞판."""
    o = [R.rod_(40, -262, 262, GRN, (-608, 520, 0), OUT, 34, 5), *[R.rod_(46, z - 16, z + 16, GRN, (-608, 520, 0), OUT, 34, 4) for z in (-120, 120)]]
    o.append(R.out_([(-172, 820), (172, 820), (172, 990), (120, 1010), (-120, 1010), (-172, 990)], 16, GRN, [(z, y, 14) for z in (-140, 140) for y in (850, 900, 950)] + [(z, 960, 10) for z in (-70, 70)], 14, (-560, 0, 0), (0, 0, 1), (0, 1, 0)))
    for z in (-42, 42):
        o.append(R.out_([(-560, 860), (-560, 1040), (-600, 1096), (-650, 1096), (-668, 1060), (-640, 1020), (-650, 960), (-620, 880)], 14, GRN, [(-628, 1066, 13), (-622, 990, 11), (-606, 920, 11)], 8, (0, 0, z - 7)))
    o += [R.rod_(12, -58, 58, ZINC, (-628, 1066, 0), OUT, 18, 2)]
    for z in (-140, 140):
        o += [R.rod_(27, 0, 210, GRN, (-612, 610, z), (0.10, 1, 0), 26, 4), R.rod_(16, 200, 300, ZINC, (-612, 610, z), (0.10, 1, 0), 20, 2), R.rod_(24, z - 18, z + 18, GRN, (-608, 596, 0), OUT, 24, 3), R.rod_(22, z - 16, z + 16, GRN, (-581, 905, 0), OUT, 24, 3)]
    return o


def pto_cover():
    """노란 앞 동력축 덮개: 모서리가 둥근 네모."""
    e = 4.6
    ring = lambda k, x: [(x, 706 + 104 * k * np.sign(math.sin(t)) * abs(math.sin(t)) ** (2 / e), 116 * k * np.sign(math.cos(t)) * abs(math.cos(t)) ** (2 / e)) for t in np.arange(44) * 2 * pi / 44]
    o = [loft([ring(0.98, -566), ring(1.0, -580), ring(1.0, -664), ring(0.985, -682), ring(0.95, -692)], YLW), loft([ring(0.95, -692), ring(0.90, -695)], YLW, False), loft([ring(0.90, -695), ring(0.02, -699)], YLW, False)]
    return [*o, planar([(-26, -12), (26, -12), (26, 12), (-26, 12)], (-699, 706, -14), (0, 0, 1), (0, 1, 0), 3, INK), R.rod_(15, 0, 34, (0.70, 0.715, 0.73), (-690, 706, -16), (-1, 0, 0), 20, 3)]


def tail_lamp():
    """뒤 흙받이 끝에 얹힌 붉은 등: 위에서 보면 타원, 안쪽 반은 주황."""
    el = lambda a, b, y, n=36: [(a * math.cos(t), y, b * math.sin(t)) for t in np.arange(n) * 2 * pi / n]
    RD, OR = (0.74, 0.05, 0.035), (0.90, 0.40, 0.03)
    dome = [el(74, 96, 10), el(72, 94, 24), el(60, 82, 38), el(36, 52, 47), el(5, 8, 50)]
    lens = loft(dome, RD)
    a, b = cut(lens, -18)
    b = Raw(b.p, b.n, OR, b.t)
    o = [loft([el(78, 100, -30), el(84, 106, -4), el(82, 104, 10), el(75, 97, 13)], BLK), a, b]
    th = math.radians(66)
    q = float(_RO(66)) - 4
    m = [r.turn((0, 0, 1), -(90 - 58)) for r in o]
    return [r.move(RXY[0] + q * cos(th), RXY[1] + q * sin(th) - 6, 716) for r in m]


# ── 겉을 받치는 것과 캐빈 속 ──
def fender_stay(FY):
    """앞 흙받이를 너클에서 받치는 관과 판."""
    return [pipe([(0, FY + 686, 880), (0, FY + 686, 470), (0, FY + 180, 470)], 15, BLK, 60, 14), R.rbox(-70, 70, FY + 692, FY + 700, 600, 900, BLK, 3), R.rbox(-46, 46, FY + 150, FY + 250, 452, 470, BLK, 5)]


def fender_edge(FY):
    """앞 흙받이 바깥에 붙는 고무 자락."""
    th = np.radians(lin(17, 97, 22))
    q = _FR(np.degrees(th)) - 24
    up = np.stack([np.cos(th), np.sin(th), 0 * th], 1)
    return [run(up * q[:, None] + (0, FY, 1018), rsec(34, 7, 3), (0.118, 0.121, 0.128), up)]


def tool_box():
    """연료통 위의 검은 공구함: 뚜껑 턱과 걸쇠."""
    o = [R.rbox(806, 1056, 1236, 1352, 390, 612, BLK, 12), R.rbox(800, 1062, 1346, 1374, 384, 618, BLK, 10)]
    return o + [R.rbox(916, 946, 1322, 1366, 612, 622, ZINC, 3), R.rbox(850, 1012, 1262, 1318, 610, 614, (0.155, 0.16, 0.17), 2)]


def rear_lamp():
    """지붕 뒤 모서리의 타원 등 (왼쪽)."""
    return tilt(_oval_lamp(66, 42), (0.62, -0.12, 0.78), (2404, 2384, 556))


def roof_floor():
    """지붕 밑의 검은 바닥판."""
    x, z = _outline(-70)(lin(-1, 1, 41)[:-1])
    return [flat([(float(a), float(b)) for a, b in zip(x, z)][::-1], 2336, 2343, BLK)]


def headliner():
    """천장: 베이지색, 가장자리가 둥글게 내려온다."""
    w = lambda x: cz(x, 2300) - 36
    f = lambda x, v: np.stack(np.broadcast_arrays(x, 2292 - 40 * np.abs(v) ** 9 - 26 * np.clip((1150 - x) / 90, 0, 1) ** 2, v * w(x)), -1)
    return [shell(f, np.r_[1066, 1090, 1130, lin(1210, 2300, 9), 2350], np.r_[-1, -0.97, -0.92, -0.85, lin(-0.7, 0.7, 7), 0.85, 0.92, 0.97, 1], BEIGE2, 8, 3, (1700, 2600, 0), back=BLK)]


def dome_light():
    """천장 가운데 실내등과 앞쪽 머리 위 콘솔."""
    return [R.rbox(1600, 1720, 2274, 2292, -52, 52, BEIGE, 8), R.rbox(1612, 1708, 2270, 2278, -40, 40, WHT, 5), R.rbox(1100, 1330, 2262, 2292, -330, 330, BEIGE, 12)]


def post_trim():
    """앞·가운데·뒤 기둥 안쪽을 덮은 베이지 판."""
    col = lambda x0, x1, y0_, y1, w, inset: run([(x0 + (x1 - x0) * t, y0_ + (y1 - y0_) * t, float(cz(x0 + (x1 - x0) * t, y0_ + (y1 - y0_) * t)) - inset) for t in lin(0, 1, 7)], rsec(w, 18, 6), BEIGE2, OUT)
    return [col(1144, 1140, 1130, 2280, 54, 66), col(1828, 1814, 1600, 2280, 46, 56), col(2314, 2292, 1560, 2280, 88, 74)]


def pillar_trim():
    """문 둘레의 고무 테."""
    line = [(1184, 1080), (1184, 2292), (1790, 2292), (1794, 1660)]

    pts = bent([(x, y, 0) for x, y in line], 40)
    return [run([(x, y, float(cz(x, y)) - 20) for x, y, _ in pts], rsec(14, 22, 5), INK, OUT)]


def sill_cover():
    """문턱 아래의 검은 옆판."""
    return [shell(lambda x, y: np.stack(np.broadcast_arrays(x, y, 562 + 0 * x), -1), lin(1112, 1486, 5), lin(840, 1032, 3), BLK, 6, 3, CC, back=BLK)]


def inner_wall():
    """흙받이 안쪽을 덮은 실내 벽."""
    return [shell(lambda x, v: np.stack(np.broadcast_arrays(x, 1090 + v * (fender_line(x) - 1070), np.minimum(cz(x, 1300) - 44, 548)), -1), lin(1470, 2360, 14), lin(0, 1, 6), BEIGE, 6, 3, (1900, 1300, 0), off=0, back=BEIGE)]


def inner_fender():
    """흙받이 위의 어두운 선반."""
    return [shell(lambda x, v: np.stack(np.broadcast_arrays(x, fender_line(x) + 22, 530 + v * (cz(x, 1700) - 30 - 530)), -1), lin(1500, 2340, 16), lin(0, 1, 3), (0.27, 0.27, 0.275), 6, 3, (1900, 900, 0), back=BLK)]


def fire_wall():
    """본네트 뒤와 앞유리 밑을 막는 검은 판과 앞유리 밑 덮개."""
    p = [(-470, 960), (470, 960), (520, 1040), (520, 1132), (-520, 1132), (-520, 1040)]
    return [front(p, 944, 954, BLK), shell(lambda z, v: np.stack(np.broadcast_arrays(916 + v * (_FX(z, 1140) - 922), 1128 + 8 * v, z), -1), lin(-500, 500, 13), lin(0, 1, 3), BLK, 6, 3, (1000, 900, 0))]


def dash():
    """핸들 기둥과 계기판의 검은 덮개."""
    DK = (0.165, 0.168, 0.176)
    return [_pot([(1092, 1000, 1190, -250, 250), (1200, 1000, 1200, -240, 240), (1360, 1010, 1230, -200, 200), (1470, 1040, 1270, -150, 150), (1540, 1090, 1310, -120, 120)], DK), _pot([(1520, 1080, 1310, -128, 128), (1600, 1100, 1350, -150, 150), (1700, 1120, 1400, -168, 168), (1760, 1130, 1400, -166, 166), (1786, 1150, 1370, -150, 150)], DK)]


def ducts():
    """천장 속의 바람길."""
    return [run([(x, 2318, s * z) for x, z in ((1120, 330), (1300, 360), (1960, 360), (2140, 260), (2200, 160))], rsec(110, 40, 12), BLK, UP) for s in (-1, 1)]


def stickers():
    """연료통 옆과 문턱의 작은 안내 딱지."""
    o = []
    for x, y, z, w, h, c in ((960, 940, 869, 46, 30, (0.90, 0.905, 0.90)), (1300, 1000, 566.5, 60, 16, YLW)):
        o += [planar([(-w, -h), (w, -h), (w, h), (-w, h)], (x, y, z), (1, 0, 0), (0, 1, 0), 2, c), *[planar([(-w * 0.8, h * (0.5 - k * 0.45)), (w * 0.8, h * (0.5 - k * 0.45)), (w * 0.8, h * (0.66 - k * 0.45)), (-w * 0.8, h * (0.66 - k * 0.45))], (x, y, z + 2), (1, 0, 0), (0, 1, 0), 0.8, INK) for k in range(3)]]
    return o
