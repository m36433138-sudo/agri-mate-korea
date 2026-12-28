"""존디어 트랙터 전체 3D 모형을 만든다 (src/assets/models/jd6m.glb.gz). 6M(6140M)의 겉모습을 바탕으로 한 대만 그리고, 다른 존디어 책도 이 모형의 자리로 찾는다.

실행:  v/bin/python scripts/models/jd6m.py <나올 파일.glb> [pics]   (v는 front_axle.py 머리말의 가상환경)
       pics는 목록에 쓸 작은 그림(src/assets/models/parts/jd6m*.webp)을 찍을 때만 쓴다: 부위(s-…), 묶음, 부품(묶음--부품)마다 하나씩 모아 놓는다.
줄이기: simplify.mjs 머리말대로 한다 (다른 모형보다 부품이 많아 조각마다 조금 더 줄인다).

근거
- 존디어 부품책은 한 권에 도면이 1,400~1,900장이라 도면마다 조각을 두지 않는다. 책이 나뉜 묶음(src/lib/jdSections.ts)마다 도면 제목으로 가른 부품(src/lib/jdParts.ts)이 한 조각이다.
- 자리는 책의 묶음 차례와 농용 트랙터의 일반 배치로 잡았고, 속의 기어·밸브·운전석은 얀마 YT490 모형(yt490.py)의 것을 옮겨 색과 자리를 바꿔 쓴다.
- 부품 낱개의 생김새는 공개된 제품 사진을 보고 그렸다 (jdreal.py). 사진이 없는 것은 이름과 일반 구조로 그렸다.
- 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다. 상표와 로고는 그리지 않는다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 앞차축, y = 0은 땅.
이름: 묶음_부품 (ra-axle_boot, cb-glass_door …). 덮개로 떼어 낼 것은 뒤에 _lid, 기계에 정해진 자리가 없어 그 묶음만 볼 때 나오는 것(수리 키트, 표시, 따로 다는 것)은 _own. 오른쪽 짝은 맨 뒤에 _r.
"""
import re
import sys

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

import jd6m_skin as K_
import jdreal as R
import yt490 as Y
from tractor import *  # noqa: F403

G, YEL, BLK = K_.GRN, K_.YLW, (0.135, 0.14, 0.15)
GD = (0.17, 0.385, 0.13)                                  # 주물에 칠한 조금 어두운 초록
RX, RY, FY = Y.RX, Y.RY, Y.FY

old, mesh2, nodes2, made2 = {}, {}, [], {}
for name, shape, m in Y.nodes:
    r = Y.mesh[shape]
    if m is not None:
        q = np.asarray(m, float)
        r = Raw(r.p @ q[:3, :3].T + q[:3, 3], r.n @ q[:3, :3].T, r.c, r.t[:, ::-1] if np.linalg.det(q[:3, :3]) < 0 else r.t)
    old.setdefault(re.sub(r"-\d+$", "", name), []).append(r)


def tint(r, to):
    """색을 바꾼다: {옛 색: 새 색}. 없는 색은 그대로."""
    c = r.c.copy()
    for a, b in to.items():
        c[np.abs(r.c - np.array(a)).max(1) < 0.004] = b
    return Raw(r.p, r.n, c, r.t)


PAINT = (0.36, 0.39, 0.43)
ENG = __import__("engine101")
CASTS = {COAT: GD, CASE_: GD, CASE: GD, IRON: GD, TRED: G, getattr(ENG, "PAINT", PAINT): GD, getattr(ENG, "LID", COAT): BLK}
SHELL = {TRED: G, COAT: BLK, CREAM: YEL}


def take(*names, to=None, d=(0, 0, 0)):
    return [(tint(r, to) if to else r).move(*d) for n in names for r in old[n]]


def comp(name, *idx):
    """옛 조각의 이어진 덩어리들 가운데 idx번째만 (한 조각에 필터와 호스가 같이 든 것을 가를 때)."""
    r = old[name][0]
    ids = np.unique(np.round(r.p, 1), axis=0, return_inverse=True)[1].reshape(-1)
    tri = ids[r.t]
    n = int(tri.max()) + 1
    lab = connected_components(coo_matrix((np.ones(len(tri) * 2), (np.r_[tri[:, 0], tri[:, 1]], np.r_[tri[:, 1], tri[:, 2]])), shape=(n, n)), False)[1][tri[:, 0]]
    order = list(dict.fromkeys(lab))
    return [Raw(r.p, r.n, r.c, r.t[lab == order[i]]) for i in idx]


def clip(name, ok):
    """옛 조각에서 가운데가 ok인 삼각형만."""
    return [keep(r, ok) for r in old[name]]


def slim(r):
    """쓰지 않는 점을 버린다."""
    use = np.unique(r.t)
    back = np.zeros(len(r.p), int)
    back[use] = np.arange(len(use))
    return Raw(r.p[use], r.n[use], r.c[use], back[r.t])


def grow(rs, k):
    """엔진 책과 본체 책에 같은 부품(시동모터, 발전기)이 따로 있어 같은 자리에 한 번 더 그릴 때: 겹쳐 깜박이지 않게 조금 키운다."""
    p = np.concatenate([r.p for r in rs])
    c = (p.min(0) + p.max(0)) / 2
    return [Raw((r.p - c) * k + c, r.n, r.c, r.t) for r in rs]


def squash(r, x0, x1):
    a, b = r.p[:, 0].min(), r.p[:, 0].max()
    p = r.p.copy()
    p[:, 0] = x0 + (p[:, 0] - a) / (b - a) * (x1 - x0)
    return Raw(p, r.n, r.c, r.t)


parts = {}


def apart(rs, most=4):
    """멀리 떨어져 있는 것들(앞뒤 작업등, 센서 셋)은 덩어리마다 따로 낸다: 그 묶음만 볼 때 한데 모아 보여 준다."""
    rs = [g for r in rs for g in (r if isinstance(r, list) else [r])]
    lo, hi = [r.p.min(0) for r in rs], [r.p.max(0) for r in rs]
    dia = lambda ids: np.linalg.norm(np.max([hi[i] for i in ids], 0) - np.min([lo[i] for i in ids], 0))
    room = 60
    while True:
        sets = [{i} for i in range(len(rs))]
        for i in range(len(rs)):
            for j in range(i):
                if (np.maximum(lo[i], lo[j]) - np.minimum(hi[i], hi[j])).max() < room:
                    a, b = next(x for x in sets if i in x), next(x for x in sets if j in x)
                    if a is not b:
                        sets.remove(b)
                        a |= b
        if len(sets) <= most:
            break
        room *= 1.5
    if len(sets) < 2 or dia(range(len(rs))) < 2.0 * max(dia(x) for x in sets):
        return [rs]
    return [[rs[i] for i in sorted(x)] for x in sorted(sets, key=dia, reverse=True)]


def P(group, part, *raws, lid=False, own=False, right=False):
    """묶음의 부품 하나. lid는 속을 가리는 덮개, own은 기계에 자리가 없는 것, right는 왼쪽 것을 뒤집은 오른쪽 짝."""
    key = f"{group}_{part}" + ("_lid" if lid else "_own" if own else "") + ("_r" if right else "")
    seen = []
    for own_ in apart(raws):
        lo, hi = np.min([r.p.min(0) for r in own_], 0), np.max([r.p.max(0) for r in own_], 0)
        size, mid = hi - lo, (hi + lo) / 2
        # 왼쪽과 같은 것이 오른쪽에도 있으면 짝이다: 묶음만 볼 때는 하나만 보인다
        pair = not right and any(np.abs(size - s).max() < 12 and np.abs(mid * (1, 1, -1) - m).max() < 14 for s, m in seen)
        seen.append((size, mid))
        own_key = key + ("_r" if pair else "")
        made2[own_key] = made2.get(own_key, 0) + 1
        name = own_key if made2[own_key] == 1 else f"{own_key}-{made2[own_key]}"
        mesh2[name] = slim(tint(join(*own_), {SILVER: R.ST}))
        nodes2.append((name, name, None))
        parts.setdefault(group, {}).setdefault(part, []).append(name)


mirror = {}                                                # 오른쪽 이름 → 왼쪽 모양: 파일에는 왼쪽만 담고 거울로 한 번 더 놓는다


def twin(group, part, *raws, **k):
    had = set(mesh2)
    P(group, part, *raws, **k)
    for n in [n for n in mesh2 if n not in had]:
        r = re.sub(r"(-\d+)?$", r"_r\1", n, count=1)
        assert r not in mesh2, r
        mesh2[r], mirror[r] = mesh2[n].flip(), n
        nodes2.append((r, n, put_at(mirror=True)))
        parts[group][part].append(r)


def flat_(x):
    return [x] if isinstance(x, Raw) else [r for q in x for r in flat_(q)]


def seat0(raws, k=1.0, mid=True):
    """새 모양을 k배 해서 가운데를 0에 (mid가 아니면 제 원점 그대로)."""
    rs = flat_(raws)
    c = (np.min([r.p.min(0) for r in rs], 0) + np.max([r.p.max(0) for r in rs], 0)) / 2 if mid else 0
    return [Raw((r.p - c) * k, r.n, r.c, r.t) for r in rs]


def seat(raws, to, how="max"):
    """jdreal의 모양을 기계의 자리에 놓는다. to는 (x0, x1, y0, y1, z0, z1). max면 가장 긴 쪽을, x·y·z면 그 방향을 맞추고 box면 상자에 꼭 맞춘다."""
    rs = flat_(raws)
    lo, hi = np.min([r.p.min(0) for r in rs], 0), np.max([r.p.max(0) for r in rs], 0)
    a = np.array(to, float).reshape(3, 2)
    size, want = hi - lo, a[:, 1] - a[:, 0]
    k = want / size if how == "box" else np.full(3, want.max() / size.max() if how == "max" else (want / size)["xyz".index(how)])
    out = []
    for r in rs:
        n = r.n / k
        out.append(Raw((r.p - (lo + hi) / 2) * k + a.mean(1), n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9), r.c, r.t))
    return out


both_ = lambda *raws: [g for r in raws for g in ([*r, *[q.flip() for q in r]] if isinstance(r, list) else [r, r.flip()])]
PG = (0.90, 0.905, 0.90)
gear, bearing, pack, shaft, valve, ZN = R.gear, R.bearing, R.pack, R.shaft, R.manifold, R.ZN      # 트랙터 도구의 것보다 실물에 가깝다
u3 = lambda d: np.asarray(d, float) / np.linalg.norm(d)
go = lambda p, d, k: tuple(np.asarray(p, float) + u3(d) * k)

conn_ = lambda p, d, s: R.conn(p, d, s)
pipe_ = lambda r, p, d, h, c=YEL: R.rod_(r, 0, h, c, p, d, 16, 3)
ring_grip = lambda p: [ringed(15, 4, YEL, (p[0], p[1] + 14, p[2]), (0, 0, 1), 20, 6)]
brk1 = lambda p: R.out_([(-16, -14), (24, -14), (24, 14), (-16, 14)], 4, BLK, [(14, 0, 5)], 5, p, (1, 0, 0), (0, 1, 0))
# ── 여러 부품에 쓰는 작은 것들 ──
plug1 = plug
plug = lambda p, d, s=20, c=BLK: [plug1(p, d, s, c), wire([go(p, d, -4), go(p, d, -30), tuple(np.add(go(p, d, -54), (0, -14, 6)))], s * 0.36, c)]
lines = lambda *paths, r=9, c=STEEL: [g for p in paths for g in (sweep(curve(p, 18), r, c, 8), fitting(p[0], np.subtract(p[1], p[0]), r * 1.45), fitting(p[-1], np.subtract(p[-2], p[-1]), r * 1.45))]
hos = lambda path, r, c=RUBBER: [sweep(curve(path, 20), r, c, 12), *[sweep([np.asarray(q, float) - u3(np.subtract(q2, q)) * -8, np.asarray(q, float) + u3(np.subtract(q2, q)) * 20], r * 1.12, STEEL, 14) for q, q2 in ((path[0], path[1]), (path[-1], path[-2]))]]
sens = lambda p, d, r=12: [drum(r, 0, r * 2.2, STEEL, p, d, 6, 2), drum(r * 0.86, r * 2.2, r * 5, BLK, p, d, 14, 3), wire([go(p, d, r * 4.9), go(p, d, r * 7.4), tuple(np.add(go(p, d, r * 8.4), (18, 16, 0)))], r * 0.4)]
sol = lambda p, d, r=19, h=56: [drum(r * 0.6, 0, h * 0.3, STEEL, p, d, 12, 2), drum(r, h * 0.24, h, BLK, p, d, 20, 4), drum(r * 0.42, h, h * 1.12, STEEL, p, d, 6), plug1(np.add(go(p, d, h * 0.62), np.array((0, 0, r)) if abs(u3(d)[2]) < 0.5 else (0, r, 0)), (0, 0, 1) if abs(u3(d)[2]) < 0.5 else (0, 1, 0), r * 0.62, BLK)]
brk = lambda p, w=90, h=80, d=60, c=BLK: [box(p[0] - w / 2, p[0] + w / 2, p[1], p[1] + 8, p[2] - d / 2, p[2] + d / 2, c, 2), box(p[0] - w / 2, p[0] + w / 2, p[1], p[1] + h, p[2] - d / 2, p[2] - d / 2 + 8, c, 2), *bolts([(p[0] + s * w * 0.3, p[1] + 8, p[2] + d * 0.16) for s in (-1, 1)], (0, 1, 0), min(w, 90) * 0.10, 8), *bolts([(p[0] + s * w * 0.3, p[1] + h * 0.68, p[2] - d / 2 + 8) for s in (-1, 1)], (0, 0, 1), min(w, 90) * 0.10, 8)]
canister = lambda p, r, h, c, d=(0, 1, 0): [drum(r, 0, h, c, p, d, 32, 9), drum(r * 1.03, 8, 30, BLK, p, d, 32, 3), drum(r * 0.94, -26, 0, SILVER, p, d, 28, 3)]
card = lambda o, u, v, w, h, warn=True: [planar([(-w, -h), (w, -h), (w, h), (-w, h)], o, u, v, 4, PG), planar([(-w * 0.92, h * 0.62), (w * 0.92, h * 0.62), (w * 0.92, h * 0.9), (-w * 0.92, h * 0.9)], np.add(o, np.cross(u3(u), u3(v)) * 4), u, v, 2, YEL), *([planar([(-w * 0.8, -h * 0.72), (-w * 0.12, -h * 0.72), (-w * 0.46, h * 0.42)], np.add(o, np.cross(u3(u), u3(v)) * 4), u, v, 2, AMBER)] if warn else []), *[planar([(0 if warn else -w * 0.8, h * (0.3 - k * 0.32) - 3), (w * 0.8, h * (0.3 - k * 0.32) - 3), (w * 0.8, h * (0.3 - k * 0.32) + 5), (0 if warn else -w * 0.8, h * (0.3 - k * 0.32) + 5)], np.add(o, np.cross(u3(u), u3(v)) * 4), u, v, 2, BLK) for k in range(4)]]
rock = lambda p, u, v, k=3: [g for i in range(k) for g in (planar([(-17, -26), (17, -26), (17, 26), (-17, 26)], np.add(p, u3(u) * (i - (k - 1) / 2) * 42), u, v, 16, BLK), planar([(-12, 2), (12, 2), (12, 20), (-12, 20)], np.add(np.add(p, u3(u) * (i - (k - 1) / 2) * 42), np.cross(u3(u), u3(v)) * 12), u, v, 10, (0.24, 0.25, 0.27)), planar([(-4, -14), (4, -14), (4, -8), (-4, -8)], np.add(np.add(p, u3(u) * (i - (k - 1) / 2) * 42), np.cross(u3(u), u3(v)) * 16), u, v, 2, (0.95, 0.72, 0.08)))]
loomp = lambda path, r=10, s=18: [sweep(curve(path, 24), r, WIRE, 7), plug1(path[0], np.subtract(path[0], path[1]), s, BLK), plug1(path[-1], np.subtract(path[-1], path[-2]), s, BLK), *[ringed(r * 1.15, r * 0.28, GREY, tuple(curve(path, 24)[i]), curve(path, 24)[i + 1] - curve(path, 24)[i], 10, 4) for i in (6, 12, 18)]]
cap_ = lambda p, d, r, c=BLK: [drum(r, 0, r * 0.4, c, p, d, 26, 3), drum(r * 0.66, -r * 0.6, 0, c, p, d, 22, 2), drum(r * 0.5, r * 0.4, r * 0.7, c, p, d, 6, 2)]
fuses = lambda p, k=1.0: [box(p[0] - 90 * k, p[0] + 90 * k, p[1], p[1] + 30 * k, p[2] - 62 * k, p[2] + 62 * k, BLK, 5), *[box(p[0] + (-74 + i * 26) * k, p[0] + (-56 + i * 26) * k, p[1] + 30 * k, p[1] + 46 * k, p[2] + z * k, p[2] + (z + 34) * k, c, 2) for z, cs in ((-50, (RED, BLUE, YEL, RED, YEL, BLUE)), (-6, (YEL, RED, BLUE, YEL, RED, YEL))) for i, c in enumerate(cs)], *[box(p[0] + (-70 + i * 50) * k, p[0] + (-34 + i * 50) * k, p[1] + 30 * k, p[1] + 58 * k, p[2] + 34 * k, p[2] + 58 * k, BLK, 3) for i in range(3)]]
sound = lambda p: [drum(48, 0, 26, BLK, p, (1, 0, 0), 28, 6), drum(30, 26, 36, GREY, p, (1, 0, 0), 24, 3), *[ringed(22 - k * 7, 1.6, BLK, (p[0] + 37, p[1], p[2]), (1, 0, 0), 20, 4) for k in range(3)], *brk((p[0] - 12, p[1] - 96, p[2]), 50, 60, 60), bar((p[0] + 10, p[1] - 90, p[2]), (p[0] + 10, p[1] - 40, p[2]), 16, 8, STEEL)]
cbox = lambda x0, x1, y0, y1, z0, z1, c=SILVER: [box(x0, x1, y0, y1, z0, z1, c, 5), *[box(x0 + (x1 - x0) * k, x0 + (x1 - x0) * (k + 0.34), (y0 + y1) / 2 - 10, (y0 + y1) / 2 + 10, z1, z1 + 24, BLK, 3) for k in (0.1, 0.56)], *[box(x0 + 8, x1 - 8, y1, y1 + 6, z0 + (z1 - z0) * q, z0 + (z1 - z0) * q + 6, c, 0) for q in np.linspace(0.1, 0.86, 6)]]
heatr = lambda p: [drum(26, 0, 78, SILVER, p, (1, 0, 0), 24, 5), *[drum(10, 0, 26, STEEL, (p[0] + k, p[1] + 22, p[2]), (0, 1, 0), 10, 2) for k in (18, 58)], *plug((p[0] + 78, p[1], p[2]), (1, 0, 0), 14)]
gpump = lambda p, k=1.0: [drum(62 * k, -46 * k, 46 * k, CASE, p, (1, 0, 0), 28, 8 * k), drum(70 * k, -8 * k, 8 * k, CASE, p, (1, 0, 0), 28, 3 * k), xd(14 * k, p[0] - 96 * k, p[0] - 46 * k, STEEL, p[1], p[2], 14, 3 * k), gear(p[0] - 84 * k, p[1], p[2], 44 * k, 18 * k), *[drum(20 * k, 50 * k, 84 * k, STEEL, p, (0.2, 1, s * 0.7), 16, 3 * k) for s in (-1, 1)]]
fork = lambda x, y, z: [side([(x - 12, y + 60), (x + 12, y + 60), (x + 12, y + 110), (x - 12, y + 110)], z - 26, z + 26, IRON), *[sweep([(x, y + 60 * cos(t), z + 74 * sin(t)) for t in np.linspace(0.1 * s, 1.9 * s, 9)], 9, BRASS, 8) for s in (-1, 1)], xd(20, x - 20, x + 20, IRON, y + 108, z, 14, 3)]
parkset = lambda x, y, z: [gear(x, y, z, 74, 26, IRON, 14), side([(x - 14, y + 78), (x + 14, y + 78), (x + 14, y + 100), (x + 6, y + 112), (x - 14, y + 104)], z - 70, z + 30, GOLD), xd(9, x - 30, x + 30, STEEL, y + 92, z - 70, 10, 2)]
ujoint = lambda a, b: [rod(tuple(np.add(a, (70, 0, 0))), tuple(np.add(b, (-70, 0, 0))), 22, STEEL, 18), *[g for p, s in ((a, 1), (b, -1)) for g in (xd(62, p[0] - 8 * s, p[0] + 8 * s, IRON, p[1], p[2], 26, 3), *[bar((p[0] + 10 * s, p[1] + q * 34, p[2]), (p[0] + 56 * s, p[1] + q * 34, p[2]), 34, 16, IRON) for q in (-1, 1)], yd(11, p[1] - 44, p[1] + 44, STEEL, p[0] + 44 * s, p[2], 12, 2), zd(11, p[2] - 44, p[2] + 44, STEEL, p[0] + 44 * s, p[1], 12, 2), *[bar((p[0] + 34 * s, p[1], p[2] + q * 34), (p[0] + 80 * s, p[1], p[2] + q * 34), 16, 34, IRON) for q in (-1, 1)])]]
sight = lambda p: [drum(34, 0, 16, CASE, p, (1, 0, 0), 26, 3), drum(24, 14, 20, (0.93, 0.78, 0.38), p, (1, 0, 0), 24, 2), *bolts([(p[0] + 16, p[1] + 27 * s, p[2]) for s in (-1, 1)], (1, 0, 0), 6, 5)]
acc = lambda p, k=1.0: [drum(48 * k, 0, 96 * k, BLK, p, (0, 1, 0), 28, 30 * k), ringed(48 * k, 3 * k, COAT, (p[0], p[1] + 48 * k, p[2]), (0, 1, 0), 28, 5), drum(16 * k, -26 * k, 4, STEEL, p, (0, 1, 0), 6, 2), drum(9 * k, 96 * k, 108 * k, STEEL, p, (0, 1, 0), 6)]
lever = lambda p, c: [box(p[0] - 46, p[0] + 46, p[1], p[1] + 12, p[2] - 28, p[2] + 28, BLK, 4), rod((p[0], p[1] + 8, p[2]), (p[0] + 30, p[1] + 230, p[2]), 9, STEEL, 12), drum(24, 0, 66, c, (p[0] + 28, p[1] + 222, p[2]), (0.13, 1, 0), 20, 14)]
levers = lambda p, k=3: [g for i in range(k) for g in lever((p[0], p[1], p[2] + i * 62), (BLK, YEL, RED)[i])]
cables = lambda a, b: [wire([a, tuple(np.add(a, (10, -60, 10))), tuple((np.add(a, b)) / 2 + np.array((40 + k * 30, 0, 20))), tuple(np.add(b, (0, 50, 0))), b], 6, BLK, 18, 6) for k in (0, 1)] + [rod(tuple(np.add(p, (0, -4, 0))), tuple(np.add(p, (0, 44, 0))), 9, STEEL, 10) for p in (a, b)]
fitset = lambda p: [g for i in range(3) for g in (drum(13, 0, 22, STEEL, (p[0] + i * 46, p[1], p[2]), (0, 1, 0), 6, 2), drum(9, 22, 44, STEEL, (p[0] + i * 46, p[1], p[2]), (0, 1, 0), 14, 2), drum(9, -20, 0, STEEL, (p[0] + i * 46, p[1], p[2]), (0, 1, 0), 14, 2))]
key_ = lambda p: [drum(18, 0, 14, STEEL, p, (-0.86, 0.5, 0), 20, 2), bar(go(p, (-0.86, 0.5, 0), 10), go(p, (-0.86, 0.5, 0), 44), 12, 3, SILVER), drum(17, 0, 7, BLK, tuple(np.add(go(p, (-0.86, 0.5, 0), 56), (0, 0, -3))), (0, 0, 1), 20, 2)]
joy = lambda p: [yd(36, p[1], p[1] + 14, BLK, p[0], p[2], 24, 4), spin([(0, 14), (26, 14), (16, 46), (14, 70), (22, 90), (26, 130), (22, 160), (0, 168)], BLK, p, (0, 1, 0), 22, True), *[drum(6, 0, 5, c, (p[0] - 24 + 2 * k, p[1] + 118 + k * 18, p[2] + (k % 2) * 14 - 7), (-1, 0.2, 0), 10, 1) for k, c in enumerate((YEL, GREY, (0.95, 0.45, 0.1)))]]
# 실물 모양으로 바꾼 것들
hose_ = R.ac_line
lines = lambda *paths, r=9, c=STEEL: [g for q in paths for g in (R.hyd_line(q, r) if c is STEEL else R.ac_line(q, r))]
sens = lambda p, d, r=12: [*[g.move(*p) for g in R.sensor(d=u3(d), cap=BLK, r=r, tip=False)], wire([go(p, d, r * 4.0), go(p, d, r * 6.6), tuple(np.add(go(p, d, r * 7.8), (18, 16, 0)))], r * 0.34, BLK)]
sol = lambda p, d, r=19, h=56: R.solenoid(p, d, r, h)
acc = lambda p, k=1.0: [g.move(*p) for g in seat0(R.accumulator(), 0.9 * k, False)]
gpump = lambda p, k=1.0: [g.move(*p) for g in seat0(R.gear_pump(), 0.92 * k, False)]
ujoint = lambda a, b: aim(R.drive_shaft(float(np.linalg.norm(np.subtract(b, a))) + 40, R.B, 24), a, b)
cbox = lambda x0, x1, y0, y1, z0, z1, c=SILVER: seat(R.ecu(), (x0, x1, y0, y1, z0, z1), "box")
fuses = lambda p, k=1.0: [g.move(*p) for g in seat0(R.fuse_box(), k, False)]
sound = lambda p: [g.move(p[0], p[1] - 40, p[2]) for g in R.horn()]
loomp = lambda path, r=10, s=18: R.harness(path, r)
heatr = lambda p: [g.move(*p) for g in R.heater()]
cap_ = lambda p, d, r, c=BLK: [R.turned([(0, 0), (r * 0.94, 0), (r, r * 0.06), (r, r * 0.42), (r * 0.9, r * 0.5), (0, r * 0.52)], c, p, d, 34, r * 0.08), R.rod_(r * 0.7, -r * 0.5, 0, c, p, d, 26, 1), R.rod_(r * 0.42, r * 0.5, r * 0.9, c, p, d, 6, r * 0.06), *[R.rod_(r * 0.06, r * 0.08, r * 0.38, c, tuple(np.add(p, q)), d, 6, 0) for q in R.around(d, r, 18)]]


def aim(raws, a, b):
    """x축을 따라 그린 모양을 a와 b 사이에 놓는다."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x = u3(b - a)
    z = u3(np.cross(x, (0, 1, 0)))
    m = np.stack([x, np.cross(z, x), z])
    return [Raw(r.p @ m + (a + b) / 2, r.n @ m, r.c, r.t) for r in flat_(raws)]


def aim_y(raws, a, b, roll=0):
    """+y로 뻗은 모양을 a에서 b 쪽으로 돌려 놓는다. roll은 제 축으로 돌리는 각."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    y = u3(b - a)
    x = u3(np.array((1.0, 0, 0)) - y * y[0])
    m = np.stack([x, y, np.cross(x, y)])
    return [Raw(r.p @ m + a, r.n @ m, r.c, r.t) for r in [q.turn((0, 1, 0), roll) if roll else q for q in flat_(raws)]]


ref = lambda name, to: [tint(r, to) for r in take(name)]


# ── 뼈대에 쓰는 모양 (부품으로 나누기 전) ──

arm = [side([(120, 560), (120, 640), (640, 700), (960, 706), (990, 660), (960, 616), (600, 600)], 96, 134, GD), side([(120, 560), (120, 640), (640, 700), (960, 706), (990, 660), (960, 616), (600, 600)], -134, -96, GD), box(300, 420, 590, 660, -100, 100, GD, 8), box(700, 790, 630, 690, -100, 100, GD, 8), zd(46, -180, 180, IRON, 966, 660, 24, 5)]
arm += both_(cylinder((-40, 700, 300), (-40, 1010, 268), 46, BLK, 0.55, 0.6), zd(20, 250, 350, STEEL, -40, 700, 14), box(-90, 10, 672, 720, 236, 270, GD, 4))
arm += [spin([(0, 0), (40, 8), (58, 34), (62, 70), (62, 130), (56, 160), (30, 182), (0, 186)], BLK, (180 + k * 150, 900, -300), (0, 1, 0), 26) for k in (0, 1)] + [oil([(180 + k * 150, 890, -300), (150 + k * 60, 820, -280), (-20, 860, -200 + k * 330)], 9, BLK) for k in (0, 1)]

fr = both_(side([(-560, 800), (-560, 1010), (-250, 1010), (-120, 930), (420, 900), (980, 900), (980, 780), (420, 770), (-60, 772), (-300, 760)], 196, 224, GD), *bolts([(x, y, 224) for x, y in ((-500, 870), (-500, 960), (-360, 880), (-360, 970), (520, 840), (620, 840), (860, 840), (940, 840))], (0, 0, 1), 12, 10))
fr += [R.rbox(-556, -300, 790, 990, -174, 174, GD, 16), box(-60, 60, 780, 840, -200, 200, GD, 6)]
KS = K_
sm = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))


def tuck(raws, most):
    """본네트 밖으로 삐져나오는 것을 안으로 모은다: |z|가 200을 넘는 만큼만 줄여 most 안에."""
    rs = flat_(raws)
    top = max(np.abs(r.p[:, 2]).max() for r in rs)
    k = min(1, (most - 200) / max(top - 200, 1))
    return [Raw(np.c_[r.p[:, :2], np.sign(r.p[:, 2]) * np.where(np.abs(r.p[:, 2]) > 200, 200 + (np.abs(r.p[:, 2]) - 200) * k, np.abs(r.p[:, 2]))], r.n, r.c, r.t) for r in rs]


def low(raws, dy=0.0):
    """천장에 붙는 것을 캐빈 높이에 맞춰 내리고, 뒤 유리보다 뒤에 있던 것은 앞으로 당긴다."""
    out = []
    for r in flat_(raws):
        p = r.p.copy()
        up = sm(1800, 2400, r.p[:, 1])
        p[:, 1] += up * (dy - 212)
        p[:, 0] -= 150 * sm(1500, 2400, r.p[:, 0]) * up
        out.append(Raw(p, r.n, r.c, r.t))
    return out


# ── 엔진: 초록 주물, 앞 냉각, 위 배기 후처리, 오른쪽 굴뚝 ──
E_ = {**CASTS, SILVER: (0.62, 0.65, 0.67)}
EN = {k: [tint(r, {**E_, (0.36, 0.38, 0.41): GD}) if k not in ("14", "15", "16", "19", "23", "24") else tint(r, {SILVER: (0.62, 0.65, 0.67)}) for r in v] for k, v in Y.en.items()}
eng = lambda *k: [r for i in k for r in EN[i]]
bit = lambda k, *i: [EN[k][n] for q in i for n in (range(*q) if isinstance(q, tuple) else (q,))]
CY, CYL = Y.CY, (132, 254, 376, 498)                      # 크랭크축 높이, 실린더 자리
P("e-block", "crank", *seat(R.crank(), (9, 602, 775, 984, -61, 61)))
P("e-block", "piston", *[g for x, s in zip(CYL, (1, -1, -1, 1)) for g in R.piston((x, CY + 34 * s + 124, 0), 0.82)])
P("e-block", "cam", *seat(R.cam(), (50, 552, 961, 1030, -98, -29)))
P("e-block", "balancer", *[g for s in (-1, 1) for g in seat(R.balancer(), (150, 442, 700, 755, s * 46 - 30, s * 46 + 30))])
P("e-block", "pulley", *seat(R.damper(), (-60, -34, 784, 975, -96, 96), "max"), *[r.move(-74, CY, 0) for r in (R.ribbed(72, -16, 16, BLK), R.rod_(66, -14, 8, BLK, (0, 0, 0), (1, 0, 0), 34), R.rod_(20, -26, -14, STEEL, (0, 0, 0), (1, 0, 0), 6, 2))])
P("e-block", "block", *seat(R.block(), (69, 560, 768, 1090, -146, 146), "box"), lid=True)
P("e-head", "cover", *seat(R.valve_cover(), (73, 556, 1184, 1276, -115, 116), "box"), lid=True)
P("e-head", "rocker", xd(11, 92, 540, STEEL, 1206, 0, 16, 2), *[g for x in CYL for k in (-22, 22) for g in ([r.turn((0, 1, 0), 90).move(x + k, 1206, 0) for r in seat0(R.rocker(), 0.8)] + [yd(4.5, 962, 1196, STEEL, x + k, 36, 8, 1)])])
P("e-head", "valve", *[r.move(x + k, 1064, -34) for x in CYL for k in (-22, 22) for r in R.valve_set(146)])
P("e-head", "head", *seat(R.cyl_head(), (69, 560, 1090, 1184, -130, 130), "box"))
P("e-gear", "lift", *bit("11", 15, 16, 17, 18))
P("e-gear", "house", *seat(R.bell(), (527, 624, 653, 1116, -240, 241), "box"))
P("e-gear", "wheel", *seat(R.flywheel(), (602, 648, 684, 1075, -195, 195), "box"))
P("e-gear", "plate", *seat(R.gear_plate(), (13, 70, 728, 1112, -192, 192), "box"))
P("e-gear", "cover", *seat(R.gear_cover(), (-22, 16, 739, 1100, -192, 192), "box"), lid=True)
P("e-gear", "mount", *[tint(r, CASTS) for r in take("engblock_3")])
P("e-oil", "pan", *seat(R.oil_pan(), (62, 567, 594, 768, -152, 152), "box"))
P("e-oil", "stick", tube([(430, 742, 140), (430, 900, 168), (440, 1090, 186)], 7, ZN, 60, 10), pipe_(11, (440, 1078, 185), (0.05, 1, 0.09), 26), *ring_grip((440, 1106, 187)), brk1((430, 960, 158)))
P("e-oil", "pump", *seat(R.oil_pump(), (-22, 61, 808, 935, 40, 168)))
P("e-oil", "cooler", *seat([r.turn((1, 0, 0), -90) for r in R.plate_cooler(7)], (96, 238, 900, 1032, -214, -125)))
P("e-oil", "filter", *seat([*[r.move(0, -152, 0) for r in R.oil_filter()], *R.filter_head()], (117, 207, 684, 906, -238, -129), "y"))
P("e-oil", "fill", *bit("13", 14, 15))
P("e-oil", "vent", *seat(R.breather(), (370, 500, 1127, 1294, -183, -5), "y"))
P("e-water", "pump", *seat(R.water_pump(), (-84, 2, 910, 1082, -152, 20), "y"))
P("e-water", "pulley", *[r.move(-62, 995, -66) for r in (R.ribbed(52, -16, 16, R.DK), R.pipe(50, 46, -18, 18, R.DK, ax=(1, 0, 0), n=34), R.rod_(47, -4, 4, R.DK, (0, 0, 0), (1, 0, 0), 32), *bolts([(-9, 24 * cos(t), 24 * sin(t)) for t in np.arange(4) * pi / 2], (-1, 0, 0), 6, 6, ZN), R.rod_(12, -12, 4, R.DK, (0, 0, 0), (1, 0, 0), 20))])
P("e-water", "thermo", *seat(R.thermostat(), (-30, 34, 1190, 1262, -50, 14)))
P("e-water", "inlet", *bit("23", 3, 5, 6))
P("e-water", "belt", *seat(R.tensioner(), (-98, 4, 990, 1114, -246, -80)), *seat(R.idler(), (-84, -30, 800, 880, 70, 150)))
P("e-water", "heater", xd(24, 250, 330, STEEL, 860, 148, 18, 4), *plug((330, 860, 148), (1, 0, 0), 15), wire([(350, 860, 148), (430, 850, 190), (500, 900, 220), (520, 990, 210)], 6, BLK))
P("e-fuel", "pump", *seat(R.inj_pump(), (230, 386, 905, 1050, -225, -105)))
P("e-fuel", "inj", *[r.turn((0, 1, 0), 180).move(CYL[-1] - 24, 1160, -150) for r in seat0(R.fuel_rail(4, 122), 1.0, False)], *[r.turn((1, 0, 0), 8).move(x, 1046, -34) for x in CYL for r in seat0(R.injector(), 1.12, False)], *[g for x in CYL for g in (wire([(x - 24, 1148, -196), (x - 26, 1230, -190), (x - 14, 1250, -120), (x, 1180, -62)], 4, ZN, 16, 6),)])
P("e-fuel", "filter", *tuck([*seat(R.fuel_filter(), (225, 345, 770, 1055, -479, -269), "y"), *[r.move(120, 0, 0) for r in seat(R.fuel_filter(), (225, 345, 770, 1055, -479, -269), "y")]], 288))
P("e-fuel", "line", *tuck([*lines([(270, 1010, -330), (252, 1060, -260), (276, 1030, -170)], [(300, 1010, -430), (380, 1080, -330), (480, 1180, -190)], [(330, 990, -330), (420, 1010, -260), (470, 960, -190)], r=6)], 288))
P("e-air", "turbo", *seat(R.turbo(), (69, 291, 1140, 1350, 116, 300)))
P("e-air", "exh", *seat([r.turn((0, 1, 0), 180) for r in R.exh_manifold()], (89, 540, 1070, 1200, 119, 269), "x"))
P("e-air", "egr", *seat(R.egr_cooler(), (150, 560, 1170, 1240, -279, -180), "x"), *seat(R.egr_valve(), (560, 690, 1120, 1250, -260, -160)), tube([(590, 1160, -170), (640, 1200, 0), (590, 1160, 170), (520, 1130, 200)], 20, R.DK, 80, 14))
P("e-air", "intake", *seat(R.throttle(), (118, 230, 1120, 1250, -330, -167)))
P("e-air", "dpf", *seat(R.aftertreat(), (0, 678, 1190, 1546, -132, 268), "x"))
P("e-elec", "starter", *seat([r.turn((0, 1, 0), 180) for r in R.starter()], (344, 562, 786, 939, -241, -109)))
P("e-elec", "alt", *seat(R.alternator(), (-103, 92, 1004, 1219, -274, -90)))
P("e-elec", "harness", *R.harness([(90, 1060, 210), (110, 1250, 60), (330, 1300, -40), (600, 1290, -120), (640, 1080, -240), (560, 820, -250)], 13, [((220, 1290, 0), (0, -1, 0.3)), ((420, 1306, -70), (0, -1, 0.2)), ((640, 1150, -210), (-1, -0.4, 0))]))
P("e-elec", "aid", *[r.turn((1, 0, 0), -24).move(x + 40, 1100, -92) for x in CYL for r in seat0(R.glow_plug(), 0.9, False)], wire([(150, 1184, -136), (300, 1200, -150), (430, 1190, -142), (540, 1184, -136)], 4.5, BLK))
P("e-elec", "sensor", *[g for p, d, c in (((40, 1150, -120), (-0.3, 0.8, -0.5), 0), ((320, 806, -150), (0, -0.2, -1), 1), ((300, 806, 150), (0, -0.2, 1), 0), ((610, 940, 172), (0.2, 0.3, 1), 1)) for g in [r.move(*p) for r in seat0(R.sensor(d=d, cap=BLK if c else (0.27, 0.16, 0.11)), 1.2, False)]])
# 수리 키트: 기계에 자리가 없는 것은 그 묶음만 볼 때 나온다 (own)
GK = (0.30, 0.32, 0.35)
P("e-kit", "gasket", *[r.move(0, 1084 - CY - 200, 0) for r in R.head_gasket(CYL)])
kitbox = lambda x, z, w=150, d=110: [box(x - w, x + w, 0, 14, z - d, z + d, (0.62, 0.50, 0.34), 3), *[bar((x - w, 34, z + s * d), (x + w, 34, z + s * d), 8, 66, (0.66, 0.54, 0.37)) for s in (-1, 1)], *[bar((x + s * w, 34, z - d), (x + s * w, 34, z + d), 8, 66, (0.66, 0.54, 0.37)) for s in (-1, 1)]]
liner = lambda x, z, h=190: spin([(50, 0), (58, 0), (58, h - 14), (64, h - 14), (64, h), (50, h), (50, 0)], CASE, (x, 0, z), (0, 1, 0), 28)
pist = lambda x, z: [yd(49, 0, 74, SILVER, x, z, 28, 4), *[ringed(49, 2.2, IRON, (x, 62 - 10 * k, z), (0, 1, 0), 28, 5) for k in range(3)], zd(14, z - 52, z + 52, STEEL, x, 26, 14, 3)]
P("e-kit", "piston", *R.liner((0, 0, 420)), *[r.move(0, 44, 0) for r in R.piston((170, 0, 420), 1.0, False)], own=True)
P("e-kit", "bearing", *[r.move(300, 0, 380) for r in R.shells()], own=True)
P("e-kit", "bolt", *[g for i in range(6) for g in (yd(7, 0, 110, STEEL, 640 + (i % 3) * 44, 385 + (i // 3) * 60, 10), yd(13, 110, 122, STEEL, 640 + (i % 3) * 44, 385 + (i // 3) * 60, 6))], own=True)
P("e-kit", "pump", *seat(R.inj_pump(), (76, 236, 0, 170, 606, 754)), *seat(R.injector(), (276, 320, 0, 200, 640, 684), "y"), own=True)
P("e-kit", "engine", *[r.move(0, -700, -760) for r in (*seat(R.block(), (69, 560, 768, 1090, -146, 146), "box"), *seat(R.gear_cover(), (30, 69, 739, 1100, -192, 192), "box"), *seat(R.oil_pan(), (62, 567, 594, 768, -152, 152), "box"), *seat(R.cyl_head(), (69, 560, 1090, 1184, -130, 130), "box"))], own=True)
P("e-kit", "all", *kitbox(430, 640), *[r.move(370, 14, 640) for r in seat0(R.liner(), 0.8, False)], *R.piston((500, 60, 640), 0.8, False), own=True)
P("e-kit", "paint", yd(62, 0, 140, G, 700, 640, 30, 4), yd(65, 132, 144, STEEL, 700, 640, 30, 3), yd(50, 144, 147, GREY, 700, 640, 26, 1), sweep([(700, 124, 575), (700, 210, 605), (700, 212, 675), (700, 124, 705)], 3, STEEL, 6), own=True)

# ── 흡배기 · 연료 · 냉각 ──
P("ea-cool", "rad", *seat(R.radiator(), (-262, -170, 838, 1410, -280, 280), "box"), front([(-280, 838), (280, 838), (280, 1410), (-280, 1410)], -168, -160, BLK), R.pipe(262, 250, -166, -104, BLK, (0, 1080, 20), (1, 0, 0), 50, 2))
P("ea-cool", "fan", *[r.move(-134, CY + 165, 24) for r in seat0(R.fan(), 0.74)], *[r.move(-100, CY + 165, 24) for r in seat0(R.fan_drive(), 0.72)])
P("ea-cool", "belt", *bit("24", 23))
P("ea-cool", "screen", *[bar((-292, y, -272), (-292, y, 272), 5, 4, BLK) for y in range(866, 1410, 18)], *[bar((-292, 862, z), (-292, 1408, z), 14, 10, BLK) for z in (-268, 0, 268)])
P("ea-cool", "cac", *tuck([*seat(R.intercooler(), (-352, -300, 1150, 1340, -300, 300), "box"), *[g for s in (-1, 1) for g in (tube([(-310, 1245, s * 280), (-280, 1260, s * 322), (-120, 1240, s * 318), (60, 1200, s * 262)], 26, BLK, 60, 14), *R.band((-250, 1258, s * 321), (1, -0.1, 0), 26.5), *R.band((20, 1212, s * 278), (1, -0.25, -s * 0.3), 26.5))]], 288))
P("ea-cool", "oil", *seat(R.oil_cooler(), (-312, -280, 872, 1140, -288, 288), "box"))
P("ea-cool", "oilline", *tuck([*take("oilcooler_199")], 288))
P("ea-cool", "vent", hos([(430, 1284, -110), (470, 1250, -214), (470, 980, -238), (450, 760, -226)], 13), ringed(15, 3, STEEL, (440, 1280, -130), (0.4, -0.3, -1), 16, 5))
P("ea-cool", "duct", hose([(150, 1330, 262), (60, 1396, 270), (-120, 1400, 250), (-250, 1360, 180)], 34, BLK, 20, 14, 40), *R.band((132, 1346, 264), (1, -0.6, 0), 35), *R.band((-226, 1368, 195), (1, 0.3, 0.5), 35))
P("ea-cool", "ac", *[hos([(540, 1110 + k * 34, 150 + k * 14), (680, 1130 + k * 34, 190), (840, 1120 + k * 34, 200), (980, 1150 + k * 34, 190)], 12) for k in (0, 1)])
P("ea-cool", "mount", *brk((120, 1000, 240), 90, 90, 70), *brk((40, 1010, -240), 80, 80, 60))
P("ea-ac", "comp", *seat(R.ac_comp(), (4, 226, 1032, 1156, 174, 298)))
P("ea-ac", "cond", *seat(R.condenser(), (-340, -314, 876, 1116, -240, 240), "box"))
P("ea-ac", "line", *tuck([*seat(R.dryer(), (-356, -300, 812, 1080, -374, -314), "y"), *R.ac_line([(-330, 1086, -344), (-300, 1096, -300), (-120, 1060, -250), (40, 1090, 100), (112, 1096, 240)])], 288))
P("ea-ac", "screen", box(-384, -378, 870, 1120, -270, 270, Y.MESHB, 0), *[bar((-381, y, -232), (-381, y, 232), 12, 10, BLK) for y in (870, 1120)], *[bar((-381, 870, z), (-381, 1120, z), 12, 10, BLK) for z in (-232, 232)])
P("ea-ac", "sensor", *[r.move(-330, 1070, 210) for r in seat0(R.sensor(d=(0, 1, 0), cap=BLK), 1.3, False)])
P("ea-air", "cleaner", *seat(R.air_cleaner(), (-472, -272, 1218, 1424, -230, 176)))
P("ea-air", "hose", *tuck([*comp("aircleaner_20", 5, 6)], 288))
P("ea-air", "muffler", *K_.stack())
P("ea-air", "guard", *K_.stack_guard())
P("ea-air", "after", *[r.move(-40, 260, 0) for r in comp("dpf_E7", 0)], own=True)
P("ea-air", "heater", *[r.move(560, 1010, -290) for r in R.heater()])
P("ea-exh", "scr", *K_.canister())
P("ea-exh", "def", *K_.def_tank(), *[r.move(990, 628, 560) for r in seat0(R.def_header(), 0.7, False)], *seat(R.def_pump(), (880, 1050, 450, 610, 290, 400)), *seat(R.def_injector(), (806, 878, 930, 1036, -430, -366), "y"), wire([(960, 610, 340), (900, 760, 262), (860, 860, 120), (850, 960, -200), (846, 1000, -390)], 6, BLK, 26, 6))
P("ea-exh", "pipe", tube([(640, 1290, 60), (720, 1240, 0), (760, 1040, -190), (830, 890, -330), (900, 870, -460), (960, 870, -560)], 42, (0.40, 0.40, 0.41), 90, 22), *[ringed(45, 5, STEEL, p, a, 24, 6) for p, a in (((760, 1040, -190), (0.3, -1, -0.8)), ((880, 874, -426), (0.4, -0.1, -1)))])
P("ea-fuel", "tank", *K_.tank())
P("ea-fuel", "cap", *K_.tank_cap())
P("ea-fuel", "mount", *[r for x in (880, 1030) for r in (K_.rbar((x, 700, 226), (x, 700, 420), 60, 14, G, 3), K_.rbar((x, 700, 412), (x, 1120, 412), 60, 12, G, 3, (0, 0, 1)))])
P("ea-fuel", "guard", R.rbox(888, 1064, 376, 386, 470, 832, BLK, 4), *[R.rbox(x - 14, x + 14, 384, 640, 846, 852, BLK, 3) for x in (900, 1052)])
P("ea-fuel", "pump", *tuck([*seat(R.fuel_pump(), (420, 640, 760, 830, -350, -280)), *R.band((500, 795, -315), (1, 0, 0), 31), *R.band((580, 795, -315), (1, 0, 0), 31), *seat(R.fuel_filter(), (252, 380, 860, 1120, -378, -260), "y")], 288))
P("ea-fuel", "line", *tuck([*take("fuel_16"), *comp("fuelsys_E16", *range(4, 13))], 288))
P("ea-fuel", "cooler", *seat(R.oil_cooler(), (-354, -322, 1080, 1230, -330, -60), "box"), *R.ac_line([(-300, 1180, -60), (-200, 1200, 60), (60, 1190, 110), (240, 1160, 124)], 9))
P("ea-fuel", "heater", *[r.move(760, 860, -330) for r in R.heater()])
P("ea-cold", "aid", *[r.move(210, 905, -205) for r in seat0(R.heater(110), 1.1, False)])
P("ea-cold", "water", *seat(R.block_heater(), (420, 640, 804, 920, 124, 300)))
P("ea-cold", "fuel", *tuck([*[r.move(500, 990, -330) for r in R.heater()]], 288))
P("ea-cold", "harness", *R.harness([(330, 940, -200), (520, 900, -290), (820, 960, -330), (980, 900, -360)], 9))
P("ea-throttle", "foot", *take("accel_6"))
P("ea-throttle", "hand", *take("accel_5"))

# ── 전장 ──
P("el-batt", "batt", *seat(R.battery(), (862, 1062, 434, 640, -806, -480), "box"))
P("el-batt", "mount", *K_.right_cover())
P("el-batt", "cable", *[wire([(910 + k * 80, 646, -560 - k * 120), (900, 712, -500 - k * 60), (820, 720, -420), (700, 800, -330), (560, 862, -200 - k * 24)], 9, (RED, BLK)[k], 30, 8) for k in (0, 1)])
P("el-batt", "fuse", *seat(R.cutoff(), (880, 970, 650, 734, -740, -660)), *[r.move(1010, 676, -600) for r in seat0(R.link_fuse(), 0.8, False)])
P("el-batt", "alt", *grow(seat(R.alternator(), (-103, 92, 1004, 1219, -274, -90)), 1.02))
P("el-batt", "belt", *grow(bit("24", 23), 1.02))
P("el-batt", "starter", *grow(seat([r.turn((0, 1, 0), 180) for r in R.starter()], (344, 562, 786, 939, -241, -109)), 1.02))
P("el-batt", "horn", *seat(R.horn(), (-420, -367, 1134, 1270, 120, 212), "y"))
P("el-batt", "sensor", *tuck([*[r.move(560, 980, -290) for r in seat0(R.ecu(90, 74, 30), 1.0, False)], *[r.move(560, 960, -250) for r in seat0(R.sensor(d=(0, 0.5, 1)), 1.2, False)]], 288))
twin("el-lamp", "head", *K_.head_lamp())
SG, WL = K_.signal()
twin("el-lamp", "work", *K_.roof_lamps(), *WL, *K_.rear_lamp())
twin("el-lamp", "turn", *SG)
twin("el-lamp", "tail", *K_.tail_lamp())
twin("el-lamp", "wide", box(2850, 2874, 2330, 2520, 720, 880, (0.90, 0.905, 0.90), 6), *[planar([(-80, -92 + k * 52), (80, -52 + k * 52), (80, -32 + k * 52), (-80, -72 + k * 52)], (2875, 2430, 800), (0, 0, 1), (0, 1, 0), 3, RED) for k in range(3)], bar((2860, 2420, 720), (2830, 2420, 650), 24, 14, BLK), own=True)
P("el-lamp", "beacon", *K_.beacon(1110, 566, 2440), *K_.beacon(1110, -566, 2440))
P("el-lamp", "socket", *[r.move(2700, 1010, -210) for r in seat0(R.trailer_socket(), 1.0, False)], wire([(2690, 1010, -210), (2620, 1000, -220), (2560, 960, -240)], 9, BLK))
P("el-lamp", "alarm", *[r.turn((0, 1, 0), 180).move(2630, 1290, 300) for r in seat0(R.horn(), 0.9, False)])
P("el-lamp", "step", R.rbox(1180, 1236, 984, 1012, 640, 690, BLK, 5), R.rbox(1186, 1230, 976, 986, 646, 684, R.GLA, 3), *[r.move(1236, 1000, 665) for r in R.conn((0, 0, 0), (1, 0, 0), 9, BLK)])
P("el-lamp", "switch", *[r.turn((0, 1, 0), 90).turn((0, 0, 1), -60).move(1240, 1650, 210) for r in R.rocker_switch(3)])
P("el-lamp", "wire", *low([*loomp([(1120, 2580, 500), (1400, 2590, 540), (2000, 2590, 550), (2560, 2580, 500)], 8, 15), *loomp([(1120, 2580, -500), (1400, 2590, -540), (2000, 2590, -550), (2560, 2580, -500)], 8, 15)]))
P("el-lamp", "decal", *card((430, 1560, 420), (1, 0, 0), (0, 1, 0), 120, 40), own=True)
gp = [spin([(0, 0), (120, 0), (150, 12), (156, 40), (140, 84), (96, 116), (40, 130), (0, 132)], YEL, (1310, 2850, 0), (0, 1, 0), 38, True), box(1210, 1410, 2800, 2850, -90, 90, BLK, 10)]
P("el-gps", "recv", *K_.gps())
P("el-gps", "screen", *[r.turn((0, 1, 0), 180).turn((0, 0, 1), 16).move(1420, 1830, -400) for r in R.display()], R.sweep(curve([(1700, 1440, -500), (1600, 1520, -480), (1480, 1700, -430), (1330, 1830, -400)], 18), 13, BLK, 12))
P("el-gps", "link", *cbox(1900, 2020, 2310, 2350, 240, 360, BLK), yd(5, 2350, 2440, BLK, 1960, 300, 8))
P("el-gps", "wire", *loomp([(1110, 2430, 60), (1160, 2340, 220), (1158, 2200, 500), (1190, 1500, 510), (1500, 1300, 420)], 8, 16))
P("el-gps", "cup", spin([(30, 1500), (40, 1500), (46, 1610), (52, 1610), (52, 1616), (42, 1616), (34, 1506), (30, 1506)], BLK, (1560, 0, -470), (0, 1, 0), 26), bar((1560, 1540, -470), (1560, 1540, -560), 30, 12, BLK))
P("el-ecu", "unit", *[r.turn((0, 0, 1), 90).move(-420, 976, 145) for r in seat0(R.ecu(230, 180, 46))], *[r.move(2240, 1250, -330) for r in R.ecu(230, 110, 44)], *[r.move(1840, 1250, -330) for r in R.ecu(170, 110, 44)])
P("el-ecu", "fuse", *[r.move(2250, 1330, 240) for r in R.fuse_box()], *[r.move(2330, 1362, 210 + k * 34) for k in range(2) for r in R.relay_()])
P("el-ecu", "conn", *[g for i, (n, k) in enumerate(((12, 1.0), (6, 0.8), (4, 0.62), (2, 0.5))) for g in [r.move(2060 + i * 92, 1300, 60 + (i % 2) * 70) for r in seat0(R.plug_(n, (R.B, (0.42, 0.43, 0.45), (0.20, 0.30, 0.52), R.B)[i]), k, False)]], own=True)
P("el-ecu", "link", *[r.move(2020, 2470, 300) for r in R.ecu(120, 100, 36)], own=True)
P("el-ecu", "wire", *loomp([(-430, 880, 230), (-420, 830, 300), (-200, 820, 320), (100, 860, 310)], 9, 18))
P("el-ecu", "mount", *brk((2180, 1230, -330), 120, 70, 90))
P("el-ecu", "hood", *K_.louvres(), own=True)
P("el-wire", "engine", *R.harness([(-420, 900, 180), (-200, 1000, 215), (80, 1200, 190), (400, 1210, 150), (620, 1130, -40), (640, 960, -260), (850, 900, -480)], 15, [((-100, 1050, 212), (0, -1, 0.3)), ((250, 1212, 172), (0, 1, 0.3)), ((520, 1180, 60), (0, 1, 0)), ((640, 1000, -200), (-1, -0.2, 0))]), *[r.move(300, 1190, 150) for r in seat0(R.fuse_box(), 0.6, False)])
P("el-wire", "trans", *R.harness([(1110, 1040, 260), (1300, 960, 250), (1700, 900, 220), (2200, 860, 160), (2500, 820, 60), (2700, 780, -200)], 13, [((1400, 945, 245), (0, -1, 0.3)), ((1800, 890, 212), (0, -1, 0.3)), ((2300, 850, 130), (0, -1, 0.3)), ((2580, 810, -20), (0, -1, 0))]))
P("el-wire", "cab", *R.harness([(1010, 1060, 440), (1170, 1250, 490), (1176, 1700, 516), (1186, 2230, 476), (1320, 2322, 440), (1800, 2326, 380), (2180, 2322, 200)], 11, [((1176, 1500, 512), (0.6, 0, -1)), ((1500, 2324, 415), (0, 1, 0)), ((2000, 2324, 300), (0, 1, 0))]))
P("el-wire", "wire", *R.harness([(300, 900, -460), (700, 880, -440), (1200, 900, -300), (1700, 940, -60), (2100, 1060, 160), (2330, 1340, 290)], 12, [((900, 890, -390), (0, -1, 0)), ((1500, 925, -160), (0, 1, 0.2)), ((1950, 1010, 80), (0, 1, 0.4))]))
P("el-wire", "socket", *[r.move(2700, 1010, 230) for r in seat0(R.trailer_socket(), 1.0, False)], *[r.turn((0, 0, 1), 90).move(2000, 1400, 540) for r in seat0(R.trailer_socket(), 0.8, False)])
P("el-wire", "fuse", *fuses((2080, 1290, 300)))
P("el-wire", "recv", *[r.move(1500, 2830, 200) for r in seat0(R.gps_dome(), 0.8, False)], own=True)
P("el-wire", "radar", *R.radar_((1490, 420, -290)))
P("el-wire", "alarm", *sound((2560, 1180, -330)))
twin("el-wire", "remote", *R.remote_((2995, 1570, 778)))
P("el-wire", "switch", *[r.move(1950, 1690, -430) for r in R.rocker_switch(5)])
P("el-wire", "mount", *brk((2420, 1220, 330), 110, 70, 80), *cap_((2420, 1240, 430), (0, 1, 0), 24, BLK))

# ── 미션: 앞쪽이 파워쿼드(유성기어와 클러치), 뒤쪽이 레인지. 축은 y 683 높이 ──
MY = 683
planets = lambda x, r=96, w=40, y=MY: [gear(x, y, 0, r * 0.42, w, GEAR), *[g for t in np.arange(3) * 2 * pi / 3 + 0.5 for g in (gear(x, y + r * 0.66 * cos(t), r * 0.66 * sin(t), r * 0.27, w, GEAR), xd(r * 0.09, x - w * 0.7, x + w * 0.7, STEEL, y + r * 0.66 * cos(t), r * 0.66 * sin(t), 10))], spin([(r * 0.95, x - w / 2), (r * 1.1, x - w / 2), (r * 1.1, x + w / 2), (r * 0.95, x + w / 2), (r * 0.95, x - w / 2)], IRON, (0, y, 0), (1, 0, 0), 36)]
P("dt-pq", "house", *[tint(r, CASTS) for r in take("fhousing_74", "mcase_82", "mcase_84")], lid=True)
P("dt-pq", "front", front(gon((0, MY), 214, 26), 1246, 1262, SILVER), *bolts(circle((1246, MY, 0), 196, 10, "x"), (-1, 0, 0), 8, 7), *[g for i in range(4) for g in sol((1240, 760 - i * 44, -120), (-1, 0, 0), 14, 46)], box(1206, 1246, 600, 790, -150, -92, VC, 5))
P("dt-pq", "direct", *pack(1290, 1350, MY, 0, 128, 5))
P("dt-pq", "input", *shaft(MY, 0, 1200, 1410, 26, [(1372, 52, 26)]))
P("dt-pq", "planet", *[r.move(1450, MY, 0) for r in R.planet_set(104, 44)], *[r.move(1590, MY, 0) for r in R.planet_set(90, 40)])
P("dt-pq", "pbrake", *[r.move(0, 0, 0) for r in pack(1492, 1548, MY, 0, 158, 5)])
P("dt-pq", "clutch", *[r.move(1670, MY, 0) for r in R.clutch_drum(124, 100)])
P("dt-pq", "output", *shaft(MY, 0, 1440, 1820, 26, [(1786, 70, 26)]))
P("dt-pq", "pinion", *shaft(560, 40, 1830, 2210, 26, [(1870, 74, 34)]), spin([(20, 2212), (62, 2212), (44, 2262), (20, 2262), (20, 2212)], GEAR, (0, 560, 40), (1, 0, 0), 24))
P("dt-pq", "ujoint", *ujoint((640, CY, 0), (1180, MY + 40, 0)))
P("dt-pq", "pump", *gpump((1300, 540, 120)))
P("dt-pq", "filter", *seat(R.hyd_filter(), (1400, 1720, 410, 530, 270, 390)), *hose_([(1430, 480, 280), (1380, 500, 240), (1370, 540, 190)], 18))
P("dt-pq", "park", *parkset(1760, 590, 130), wire([(1770, 640, 180), (1700, 860, 280), (1660, 1000, 330)], 8, BLK))
P("dt-pq", "shift", *R.shift_fork(1880, 760, 90))
P("dt-pq", "creeper", *shaft(560, -110, 1850, 2010, 20, [(1890, 48, 24), (1960, 64, 24)]))
P("dt-pq", "sensor", *sens((1650, 900, -60), (0, 1, 0)), *sens((1800, 680, 256), (0, 0, 1)))
P("dt-pq", "oil", *lines([(1300, 560, 150), (1380, 500, 230), (1560, 500, 256), (1760, 560, 262)], [(1280, 800, 170), (1400, 900, 230), (1600, 916, 150)], r=11))
P("dt-pq", "guard", box(1280, 1780, 412, 420, -200, 200, BLK, 4), *[bar((x, 416, -200), (x, 416, 200), 30, 16, BLK) for x in (1330, 1530, 1730)])
P("dt-range", "house", *[tint(r, CASTS) for r in take("mcase_81", "mcase_85")], lid=True)
P("dt-range", "shaft", *shaft(700, -90, 1840, 2230, 24, [(1890, 78, 30), (1960, 60, 30), (2040, 90, 30), (2140, 50, 30)]), *shaft(570, -100, 1840, 2230, 24, [(1890, 58, 30), (1960, 78, 30), (2040, 48, 30), (2140, 86, 30)]))
P("dt-range", "pinion", *shaft(598, 60, 1830, 2220, 28, [(1880, 84, 34), (2050, 66, 30)]), spin([(22, 2222), (70, 2222), (50, 2276), (22, 2276), (22, 2222)], GEAR, (0, 598, 60), (1, 0, 0), 24))
P("dt-range", "shift", *R.shift_fork(1930, 730, -90), *R.shift_fork(2090, 730, -90))
P("dt-range", "park", *parkset(2170, 640, 60), rod((2190, 700, 60), (2190, 930, 60), 9, STEEL))
P("dt-range", "sensor", *sens((2060, 780, 240), (0, 0.3, 1)), *sens((1960, 990, 90), (0, 1, 0)))
P("dt-gear", "clutch", *[r.move(596, CY, 0) for r in R.dry_clutch(180)])
P("dt-gear", "ujoint", *aim(R.drive_shaft(620, R.G_, 26), (640, CY, 0), (1260, MY + 20, 0)))
P("dt-gear", "shaft", *take("input_89", "input_90", "clutch_93", "clutch_95", "reduce_97", "reduce_98", "reduce_99"))
P("dt-gear", "shift", *[r.move(1980, 700, 96) for r in R.synchro(62)], *R.shift_fork(1980, 730, 96), *[r.move(2120, 700, 96) for r in R.synchro(62)], *R.shift_fork(2120, 730, 96))
P("dt-gear", "pump", *gpump((1330, 520, -140)))
P("dt-gear", "filter", *seat(R.hyd_filter(), (1420, 1720, 420, 530, -390, -270)), *hose_([(1450, 480, -330), (1400, 500, -260), (1380, 520, -190)], 16))
P("dt-gear", "house", *[r.move(1814, MY, 0) for r in R.bell(172, 54)], bearing(1794, MY, 0, 68), *[g for t in (0.8, 2.4, 4.0, 5.5) for g in (R.pipe(26, 15, 1782, 1796, GD, (0, MY + 118 * cos(t), 118 * sin(t)), (1, 0, 0), 24), R.rod_(14, 1786, 1792, R.ZN, (0, MY + 118 * cos(t), 118 * sin(t)), (1, 0, 0), 20, 1))])
P("dt-gear", "valve", *valve(1420, 1700, 830, 890, 290, 1, 4), *sens((1720, 860, 300), (1, 0, 0)))
P("dt-gear", "pbrake", *pack(1700, 1770, MY, 0, 150, 6))
P("dt-gear", "pinion", *take("rdiff_125")[:0], *shaft(580, 0, 2010, 2230, 28, [(2060, 60, 30)]), spin([(22, 2232), (66, 2232), (46, 2284), (22, 2284), (22, 2232)], GEAR, (0, 580, 0), (1, 0, 0), 24))
P("dt-gear", "park", *parkset(2200, 660, -150))
P("dt-gear", "oil", *lines([(1400, 560, -200), (1600, 520, -240), (1850, 560, -236)], [(1420, 880, -120), (1640, 930, -60), (1900, 930, 40)], r=10))
P("dt-gear", "pedal", *[r.move(0, 0, 30) for r in Y.pd(60, 38)])
P("dt-gear", "ctrl", *cables((1880, 1000, 220), (1960, 1240, 330)))
P("dt-ivt", "hydro", *take("ihmt_117"))
P("dt-ivt", "shaft", *take("ihmt_92", "ihmt_91"))
P("dt-ivt", "clutch", *valve(1300, 1500, 560, 640, 280, 1, 3))
P("dt-ivt", "pump", *gpump((1300, 560, -120)))
P("dt-ivt", "filter", *seat(R.hyd_filter(), (1480, 1800, 424, 535, 284, 395)))
P("dt-ivt", "ctrl", *cbox(1500, 1640, 930, 975, -120, 20), *sens((1720, 880, 240), (0, 0.3, 1)))
P("dt-ivt", "park", *parkset(1790, 600, -150), *cables((1800, 700, -180), (1820, 1010, -330)))
P("dt-ivt", "oil", *lines([(1320, 600, -170), (1480, 520, -240), (1760, 560, -250)], r=11))
P("dt-ivt", "whole", loft([sect(1300, 200, 480, 890), sect(1500, 214, 460, 900), sect(1780, 220, 460, 905)], GD), rib(1310, 206, 476, 894), rib(1770, 222, 458, 907), lid=True)
P("dt-ivt", "guard", box(1300, 1780, 424, 432, -190, 190, BLK, 4))
P("dt-opt", "house", loft([sect(1690, 226, 446, 908), sect(1806, 232, 440, 910)], GD), rib(1698, 228, 444, 910), rib(1798, 234, 440, 912), lid=True)
P("dt-opt", "creeper", *take("reduce_m78"), *[r.move(1720, MY, 0) for r in R.planet_set(84, 36)])
P("dt-opt", "shaft", *shaft(560, 90, 1680, 1880, 24, [(1720, 70, 28), (1780, 50, 28), (1840, 82, 28)]))
P("dt-opt", "ujoint", *ujoint((1180, CY - 10, 0), (1680, MY + 30, 0)))
P("dt-opt", "clutch", *[r.move(1630, MY + 20, 0) for r in R.clutch_drum(128, 90)])
P("dt-opt", "shift", *take("reduce_m84"), *R.shift_fork(1760, 690, 110))
P("dt-opt", "pump", *gpump((1650, 500, -150)), *seat(R.hyd_filter(), (1600, 1830, 430, 520, -365, -275)))
P("dt-opt", "valve", *valve(1640, 1800, 900, 950, -60, 1, 2), *acc((1720, 960, -170)))
P("dt-opt", "sensor", *sens((1740, 908, 150), (0, 1, 0)))
P("dt-opt", "lock", *lines([(1700, 920, 60), (1860, 960, 100), (2100, 940, 120), (2240, 900, 160)], r=8))
P("dt-opt", "oil", *lines([(1700, 600, 240), (1820, 540, 260), (1960, 560, 256)], r=12))
P("dt-mfwd", "clutch", *take("fwd_115", "fwd_116"))
P("dt-mfwd", "house", *take("fwd_111", "fwd_114"), box(1620, 2090, 430, 480, 0, 200, GD, 14), *bolts([(x, 430, z) for x in (1650, 1850, 2060) for z in (16, 184)], (0, -1, 0), 10, 8))
P("dt-mfwd", "cover", box(1560, 1614, 440, 560, 30, 170, GD, 16), *bolts([(1560, y, z) for y in (460, 540) for z in (50, 150)], (-1, 0, 0), 9, 8), *sens((1590, 560, 100), (0, 1, 0)))
P("dt-mfwd", "valve", *sol((1700, 470, 204), (0, 0, 1), 20, 60), *lines([(1720, 480, 210), (1760, 560, 262), (1820, 640, 262)], r=6))
P("dt-mfwd", "brake", *pack(1880, 1930, 524, 100, 66, 4))
P("dt-mfwd", "oil", *lines([(1600, 450, 60), (1500, 440, 100), (1420, 480, 160)], r=11))
P("dt-oil", "line", *take("mpipe_118", "mpipe_119", "mpipe_120"))
P("dt-oil", "lock", *take("mpipe_196", "mpipe_197"))
P("dt-oil", "suction", *hose_([(2090, 600, -350), (1900, 560, -330), (1600, 540, -300), (1300, 700, -270), (980, 960, -130)], 26))
P("dt-oil", "gauge", *sight((2726, 700, 60)), *cap_((2100, 1000, -60), (0, 1, 0), 34, BLK), R.rod_(20, -100, 0, ZN, (2100, 1000, -60), (0, 1, 0), 24, 1))
P("dt-oil", "valve", *valve(1900, 2120, 800, 880, 270, 1, 3))
P("dt-wire", "harness", *loomp([(1330, 800, 300), (1500, 860, 320), (1760, 850, 300), (1960, 880, 260), (2200, 900, 240)], 11, 18), *[wire([(x, 850, 310), (x + 10, 800, 306), (x + 10, 770, 290)], 6) for x in (1520, 1640, 1900, 2060)])
P("dt-wire", "plug", *[r.move(2230, 880, 230) for r in seat0(R.plug_(12), 1.1, False)], *brk((2230, 872, 210), 60, 50, 50))
P("dt-wire", "adapter", *[r.turn((0, 0, 1), 90).move(1320, 780, 300) for r in seat0(R.plug_(8), 1.0, False)], wire([(1330, 780, 300), (1250, 790, 330), (1170, 830, 334)], 8, BLK), *[r.move(1160, 850, 330) for r in seat0(R.plug_(6, (0.42, 0.43, 0.45)), 0.9, False)])

# ── 뒤차축 ──
P("ra-axle", "axle", *[tint(r, CASTS) for r in take("rhousing_127")], lid=True)
P("ra-axle", "axle", *take("final_137"))
P("ra-axle", "final", *take("final_135"), *take("final_133"))
P("ra-axle", "boot", *both_(spin([(96, 676), (128, 676), (136, 690), (128, 700), (136, 712), (126, 724), (96, 726), (96, 676)], BLK, (2400, 736, 0), (0, 0, 1), 30)))
P("ra-axle", "oil", *both_(*lines([(2250, 900, 240), (2290, 960, 330), (2380, 930, 460), (2400, 900, 520)], r=8), *cap_((2470, 890, 430), (0, 1, 0), 20, BLK)))
P("ra-axle", "mount", *both_(*bolts(circle((2400, 740, 234), 190, 10), (0, 0, -1), 13, 12, STEEL), *[bar((2400 + 190 * cos(t), 740 + 190 * sin(t), 226), (2400 + 190 * cos(t), 740 + 190 * sin(t), 300), 10, 10, STEEL) for t in np.arange(10) * pi / 5]))
P("ra-diff", "gear", *take("rdiff_124", "rdiff_125"), *[r.move(2400, 680, 0) for r in seat0(R.drum_gear(40, 60), 1.0, False)])
P("ra-diff", "house", *take("rdiff_126"), *[tint(r, CASTS) for r in ()])
P("ra-diff", "lock", *take("rlock_131"), *sol((2300, 830, -196), (0, 1, 0), 18, 58), spin([(60, -128), (96, -128), (96, -108), (60, -108), (60, -128)], GEAR, (2400, 680, 0), (0, 0, 1), 28))
P("ra-diff", "oil", *lines([(2240, 850, -150), (2200, 760, -210), (2260, 620, -214), (2380, 560, -190)], [(2560, 830, 150), (2600, 720, 180), (2560, 600, 170)], r=8))
P("ra-diff", "baffle", shell([(2220, 560), (2280, 478), (2400, 456), (2520, 478), (2580, 560)], -60, 110, SILVER, 5))
P("ra-diff", "sensor", *sens((2600, 640, 60), (1, 0, 0), 13))
P("ra-brake", "disk", *take("brake_164"))
P("ra-brake", "valve", *seat(R.hyd_block(0, 120, 0, 52, 0, -1, 1), (2150, 2300, 862, 960, 80, 180)))
P("ra-brake", "pedal", *take("pedal_167"))
P("ra-brake", "line", *take("brake_166"), *lines([(1090, 1150, 200), (1200, 1000, 300), (1700, 930, 300), (2150, 890, 120)], r=6))
P("ra-brake", "bleed", *[g for z in (232, -232) for g in (R.rod_(8, 0, 9, R.BRASS, (2420, 896, z), (0, 1, 0), 6, 1), R.rod_(5, 9, 34, R.BRASS, (2420, 896, z), (0, 1, 0), 12, 1), R.rod_(6.4, 24, 30, R.BRASS, (2420, 896, z), (0, 1, 0), 12, 1), R.rod_(7, 32, 46, BLK, (2420, 896, z), (0, 1, 0), 14, 2))], *lines([(2420, 905, 232), (2350, 940, 180), (2300, 905, 140)], r=5))
P("ra-hand", "lever", *take("parking_170", "parking_171", "parking_172"))
P("ra-hand", "disk", *pack(2110, 2160, 780, 150, 74, 4))
P("ra-hand", "line", *fitset((2140, 900, 190)))

# ── 앞차축 ──
f_ = lambda *n: [tint(r, CASTS) for r in take(*n)]
P("fa-axle", "case", *f_("faxle_47"))
P("fa-axle", "knuckle", *f_("king_32", "fcase_60"))
P("fa-axle", "planet", *f_("fcase_53"), *[r.turn((0, 1, 0), 90).move(0, 534, 772) for r in R.planet_set(92, 26)])
P("fa-axle", "diff", *f_("fdiff_38"))
P("fa-axle", "flange", *take("fdiff_40"), xd(26, 190, 270, STEEL, 612, 60, 18, 3), xd(62, 262, 276, IRON, 612, 60, 26, 3), *bolts(circle((276, 612, 60), 46, 4, "x"), (1, 0, 0), 9, 10))
P("fa-axle", "joint", *take("fshaft_45"), *both_(*[r.turn((0, 1, 0), 90).move(0, 612, 565) for r in seat0(R.cross(), 0.72, False)]))
P("fa-axle", "tie", *aim(R.tie_rod_end(), (150, 520, 470), (220, 545, 560)))
P("fa-axle", "cyl", *[r.turn((0, 1, 0), 90).move(196, 617, 0) for r in R.steer_cylinder(1000)])
P("fa-axle", "brake", *lines([(80, 700, -120), (60, 730, -300), (20, 720, -470), (20, 640, -560)], [(80, 700, 120), (60, 730, 300), (20, 720, 470), (20, 640, 560)], r=6))
P("fa-axle", "stop", *both_(R.rbox(-72, -28, 640, 690, 468, 522, R.G_, 5), R.rod_(12, 686, 716, ZN, (-50, 0, 495), (0, 1, 0), 18, 1), R.rod_(19, 714, 728, ZN, (-50, 0, 495), (0, 1, 0), 6, 2), R.rod_(19, 690, 700, ZN, (-50, 0, 495), (0, 1, 0), 6, 2)))
P("fa-axle", "guard", *both_(R.pipe(112, 60, 512, 536, BLK, (0, 612, 0), (0, 0, 1), 40, 4), *[ringed(70 + k * 12, 2, BLK, (0, 612, 537), (0, 0, 1), 36, 4) for k in range(3)]), *sens((40, 800, -620), (0, 1, 0)), R.rbox(-40, 60, 786, 800, -690, -560, BLK, 3))
P("fa-axle", "susp", *f_("faxle_27", "faxle_30"))
P("fa-shaft", "shaft", *aim(R.drive_shaft(1440, R.B, 26), (190, 575, 60), (1620, 575, 60)))
P("fa-shaft", "guard", *[tint(r, {COAT: BLK}) for r in take("prop_55")])
P("fa-shaft", "susp", *brk((1360, 600, 60), 110, 90, 110, GD), bearing(1400, 566, 60, 58, 34))
P("fa-shaft", "lever", *R.shift_lever((1900, 1230, 330), RED))
P("fa-steer", "wheel", *[r.turn((0, 0, 1), 28).move(1450, 1910, 0) for r in R.steering_wheel()])
P("fa-steer", "column", *[r.turn((0, 0, 1), 28).move(1330, 1690, 0) for r in seat0(R.steering_column(), 1.0, False)])
P("fa-steer", "unit", *[r.turn((0, 0, 1), 90).move(1075, 1130, 0) for r in seat0(R.steering_unit(), 1.0)])
P("fa-steer", "line", *hose_([(178, 668, 230), (420, 760, 262), (800, 900, 200), (1060, 1110, 60)], 10), *hose_([(178, 668, -230), (420, 760, -230), (800, 880, -140), (1090, 1110, -40)], 10))
P("fa-steer", "cyl", *[r.turn((0, 1, 0), 90).move(196, 617, 0) for r in R.steer_cylinder(1016)])
P("fa-steer", "brake", *lines([(1110, 1100, -120), (1180, 960, -220), (1500, 900, -290), (2000, 900, -290), (2200, 880, -240)], r=6))
P("fa-steer", "harness", *loomp([(1080, 1230, 90), (1040, 1210, 150), (1010, 1100, 230)], 8, 18))
P("fa-steer", "mount", *brk((1030, 1100, 130), 80, 90, 70))
P("fa-tls", "arm", *arm[:5])
P("fa-tls", "cyl", *both_(*seat(R.tls_cylinder(), (-92, 38, 667, 1042, 230, 350), "y")))
P("fa-tls", "acc", *tuck([*acc((190, 930, -300), 1.3), *acc((330, 930, -300), 1.3)], 288))
P("fa-tls", "line", *hose_([(-20, 810, -300), (60, 860, -326), (190, 890, -300)], 9), *hose_([(-20, 810, 139), (120, 850, 100), (260, 870, -120), (339, 900, -290)], 9))
P("fa-tls", "valve", *valve(420, 580, 800, 870, -300, -1, 2))
P("fa-tls", "sensor", *sens((420, 760, 150), (0, 0.5, 1)), rod((440, 760, 220), (440, 650, 150), 5, STEEL))
P("fa-tls", "mount", *brk((700, 800, -230), 100, 80, 60, GD))

# ── 유압 ──
P("hy-pump", "pump", *seat(R.hyd_pump(), (733, 989, 900, 1101, -16, 150)))
P("hy-pump", "drive", *shaft(1010, 56, 650, 760, 18, [(690, 62, 26)]))
P("hy-pump", "line", *hose_([(870, 930, 60), (1100, 800, 160), (1500, 740, 240), (2000, 760, 300), (2700, 1080, 220)], 14), *hose_([(900, 940, 100), (1100, 760, -120), (1300, 720, -260)], 20))
P("hy-pump", "charge", *gpump((1330, 760, -290)))
P("hy-pump", "filter", *seat(R.hyd_filter(), (1330, 1640, 630, 750, -391, -278)))
P("hy-pump", "tank", R.rbox(1010, 1500, 880, 1000, -300, -110, BLK, 22), *cap_((1100, 1000, -200), (0, 1, 0), 34), *[R.rbox(x - 13, x + 13, 872, 1004, -304, -106, COAT, 3) for x in (1210, 1400)], *R.hyd_line([(1010, 900, -200), (960, 880, -200), (930, 860, -180)], 12))
P("hy-pump", "cooler", *tuck([*seat(R.oil_cooler(), (-262, -230, 880, 1020, 60, 320), "box"), *hose_([(-240, 1000, 250), (-140, 990, 300), (200, 960, 330), (700, 900, 320), (1100, 860, 300)], 13)], 288))
P("hy-pump", "acc", *acc((1560, 880, -330)))
P("hy-pump", "mount", *brk((1560, 860, -250), 110, 90, 70))
SV = 2700
CC = [(0.16, 0.42, 0.72), (0.86, 0.2, 0.14), (0.95, 0.72, 0.08), (0.2, 0.55, 0.24), (0.55, 0.57, 0.6)]
P("hy-scv", "valve", *[r.move(SV + 74, 1080, -123 + i * 62) for i in range(5) for r in R.scv_section()])
P("hy-scv", "coupler", *[r.move(SV + 176, y, -123 + i * 62) for i in range(5) for y in (1118, 1204) for r in seat0(R.coupler(), 0.82)])
P("hy-scv", "dust", *[r.move(SV + 222, y, -123 + i * 62) for i in range(5) for y in (1118, 1204) for r in seat0(R.dust_cap(CC[i])[:-1], 0.84, False)])
P("hy-scv", "end", R.rbox(SV + 2, SV + 148, 1086, 1256, -184, -154, R.G_, 5), *[R.rod_(9, 0, 10, ZN, (SV + 30 + k * 45, y, -184), (0, 0, -1), 6, 1.5) for k in range(3) for y in (1108, 1232)])
P("hy-scv", "inlet", R.rbox(SV + 2, SV + 148, 1086, 1256, 160, 214, R.G_, 5), *[g for k in (0, 1) for g in (R.rod_(19, 0, 12, ZN, (SV + 50 + k * 56, 1170, 214), (0, 0, 1), 6, 2), R.rod_(15, 12, 34, ZN, (SV + 50 + k * 56, 1170, 214), (0, 0, 1), 20, 1))])
P("hy-scv", "rock", R.rbox(SV + 2, SV + 148, 1086, 1262, 222, 278, R.G_, 5), *[g for x in (SV + 46, SV + 106) for g in sol((x, 1262, 250), (0, 1, 0), 15, 56)], *[R.pipe(16, 10, 0, 3, ZN, (SV + 40 + k * 60, 1150, 278), (0, 0, 1), 22) for k in (0, 1)])
P("hy-scv", "motor", *[g for i in range(5) for g in sol((SV - 58, 1194, -123 + i * 62), (-1, 0, 0), 24, 66)])
P("hy-scv", "pb", *hose_([(SV + 60, 1090, 236), (SV + 80, 1030, 280), (SV + 160, 1010, 300)], 12), *[r.move(SV + 210, 1010, 300) for r in seat0(R.coupler(), 0.95)], *[r.move(SV + 262, 1010, 300) for r in seat0(R.dust_cap()[:-1], 0.9, False)])
P("hy-scv", "drain", box(SV + 160, SV + 230, 1024, 1062, -170, 180, BLK, 8), yd(34, 940, 1024, (0.86, 0.88, 0.86), SV + 196, 120, 22, 5), oil([(SV + 170, 1040, -160), (SV + 120, 960, -200), (SV + 130, 860, -190)], 8, BLK))
P("hy-scv", "line", *lines([(SV + 40, 1080, -100), (SV - 60, 1010, -160), (2500, 960, -290), (2100, 900, -300)], [(SV + 80, 1080, 60), (SV - 40, 980, 160), (2560, 900, 250)], r=11))
P("hy-scv", "mount", side([(2620, 1066), (2860, 1066), (2860, 1080), (2620, 1080)], -166, 178, BLK), *[bar((2640, 960, z), (SV + 10, 1072, z), 14, 40, BLK) for z in (-130, 140)])
P("hy-scv", "lever", *[g for i, c in enumerate((BLK, YEL, RED)) for g in R.shift_lever((2010, 1250, -430 + i * 62), c, 0.8)], *[wire([(2010 + k * 8, 1240, -430 + k * 40), (2200, 1130, -360 + k * 30), (2480, 1180, -200 + k * 40), (2640, 1220, -120 + k * 62)], 5, BLK) for k in range(3)])
P("hy-mid", "valve", *seat(R.manifold(0, 200, 0, 90, 0, 1, 4), (600, 800, 640, 840, -430, -330)))
P("hy-mid", "line", *[oil([(620 + i * 44, 650, -424), (560, 700 + i * 20, -470), (200, 900 + i * 16, -400), (-300, 900 + i * 18, -290), (-620, 880 + i * 26, -250)], 10, BLK, 40) for i in range(4)])
P("hy-mid", "coupler", *[r.move(250, -10, -64) for r in flat_([R.out_([(850, -330), (990, -330), (990, -210), (850, -210)], 10, BLK, [(862, -320, 5), (978, -220, 5)], 6, (-650, 0, 0), (0, 1, 0), (0, 0, 1)), *[g for i in range(4) for g in ([r.turn((0, 1, 0), 180).move(-684, 882 + (i % 2) * 76, -300 + (i // 2) * 60) for r in seat0(R.coupler(), 0.7)] + [r.turn((0, 1, 0), 180).move(-720, 882 + (i % 2) * 76, -300 + (i // 2) * 60) for r in seat0(R.dust_cap(CC[i])[:-1], 0.72, False)])]])])
P("hy-mid", "drain", *lines([(800, 660, -340), (900, 620, -300), (1200, 560, -290)], r=8))
P("hy-mid", "wire", *loomp([(640, 840, -376), (760, 860, -380), (900, 960, -330)], 7, 16))
P("hy-mid", "mount", bar((700, 640, -330), (700, 760, -200), 90, 14, BLK), *bolts([(690, 760, -206), (730, 760, -230)], (0, 1, 0), 10, 9))

# ── 뒤작업기 ──
P("ri-lift", "shaft", *[tint(r, CASTS) for r in take("liftcase_175")], R.rod_(40, -262, 262, R.ST, (2560, 1060, 0), (0, 0, 1), 30, 3), *both_(*[r.turn((0, 0, 1), 14).move(2560, 1060, 236) for r in R.lift_arm(320)]))
P("ri-lift", "cyl", *both_(*seat(R.tls_cylinder(), (2650, 2782, 440, 1111, 210, 299), "y")))
P("ri-lift", "valve", *take("cvalve_180", "cvalve_344"))
P("ri-lift", "sensor", *sens((2660, 1000, 90), (1, 0.2, 0.2)), *sens((2500, 1110, 60), (0, 1, 0)))
P("ri-lift", "draft", *both_(R.turned([(0, 2650), (26, 2650), (28, 2654), (28, 2690), (20, 2694), (20, 2786), (18, 2790), (0, 2790)], ZN, (0, 520, 190), (1, 0, 0), 26, 2), *conn_((2646, 520, 190), (-1, 0, 0), 15)))
P("ri-lift", "lever", *R.shift_lever((2060, 1230, 330), BLK), *cables((2060, 1230, 330), (2140, 1010, 60)))
P("ri-lift", "link", rod((2150, 1010, 40), (2470, 1080, 60), 8, STEEL), bar((2470, 1080, 60), (2500, 1000, 60), 30, 12, IRON))
P("ri-lift", "line", *lines([(2100, 960, -60), (2180, 1090, -100), (2400, 1120, -230), (2690, 900, -260)], [(2100, 960, 10), (2200, 1100, 120), (2420, 1120, 230), (2690, 900, 260)], r=8))
P("ri-lift", "pin", *both_(R.rod_(18, 262, 334, ZN, (2880, 1090, 0), (0, 0, 1), 24, 2), R.rod_(30, 326, 334, ZN, (2880, 1090, 0), (0, 0, 1), 28, 1), ringed(20, 3, ZN, (2880, 1072, 274), (0, 0, 1), 22, 6)))
ty = {COAT: BLK, RED: YEL}
P("ri-link", "top", *aim(R.top_link(700), (2730, 1010, 0), (3400, 890, 0)))
P("ri-link", "hook", *[tint(r, ty) for r in take("toplink_187", "toplink_189")], *both_(side([(2700, 980), (2700, 1060), (2790, 1090), (2830, 1060), (2790, 1040), (2760, 980)], 60, 74, BLK)))
P("ri-link", "lower", *both_(*aim(R.draft_link(790)[:1] + R.draft_link(790)[1:], (2560 - 370, 480, 250), (2925, 380, 330))))
P("ri-link", "ball", *aim(R.draft_link(420), (2900, 470, 330), (3340, 470, 400)))
P("ri-link", "lift", *both_(*[r.move(2915, 815, 330) for r in R.lift_link(730)]))
P("ri-link", "stab", *both_(*aim(R.sway_chain(620), (2600, 420, 150), (3180, 420, 350))))
P("ri-link", "sway", *both_(*aim(R.turnbuckle(380), (2600, 400, 200), (2960, 340, 290))))
P("ri-link", "pin", *[g for i in range(3) for g in (R.turned([(0, 432), (24, 432), (24, 444), (15, 446), (15, 548), (11, 562), (0, 562)], ZN, (2960 + i * 70, 520, 0), (0, 0, 1), 26, 2), ringed(24, 3, ZN, (2960 + i * 70, 548, 540), (1, 0, 0), 22, 6))], own=True)
P("ri-link", "cable", wire([(3340, 520, 356), (3300, 800, 380), (3080, 1200, 420), (2960, 1500, 420)], 5, BLK), yd(16, 1490, 1540, RED, 2960, 420, 14, 5))
P("ri-link", "valve", *valve(2560, 2660, 560, 620, -360, -1, 1), *lines([(2600, 620, -360), (2680, 800, -400), (2800, 900, -340)], r=7))
P("ri-link", "quick", *both_(R.out_([(3300, 430), (3300, 960), (3340, 1000), (3380, 960), (3380, 430)], 38, BLK, [(3340, 520, 15), (3340, 900, 12)], 6, (0, 0, 330)), R.out_([(3370, 420), (3420, 420), (3450, 460), (3440, 540), (3410, 540), (3408, 480), (3370, 480)], 38, BLK, [], 3, (0, 0, 330))), R.rbox(3308, 3372, 950, 1012, -350, 350, BLK, 5), R.out_([(3330, 1000), (3420, 1000), (3440, 1040), (3430, 1086), (3400, 1086), (3398, 1046), (3330, 1060)], 70, BLK, [], 3, (0, 0, -35)))
P("ri-link", "sensor", *sens((2700, 500, 240), (0.2, 0.3, 1)))
P("ri-link", "strap", *both_(R.sweep(curve([(2960, 470, 300), (2990, 620, 300), (2930, 760, 300)], 24), 9, RUBBER, 10), ringed(15, 4, ZN, (2930, 772, 300), (0, 0, 1), 22, 6), ringed(15, 4, ZN, (2960, 458, 300), (0, 0, 1), 22, 6)))
P("ri-pto", "out", *[r.move(2775, 640, 0) for r in seat0(R.pto_shaft(), 1.0, False)])
P("ri-pto", "guard", *[r.move(2830, 760, 0) for r in seat0(R.pto_guard(), 1.0, False)])
P("ri-pto", "house", R.turned([(56, 2694), (146, 2694), (150, 2698), (150, 2714), (136, 2720), (96, 2730), (74, 2744), (70, 2752), (56, 2752), (56, 2694)], R.G_, (0, 630, 0), (1, 0, 0), 48, 3), *[R.rod_(10, 0, 9, ZN, (2714, 630 + 134 * cos(t), 134 * sin(t)), (1, 0, 0), 6, 1.5) for t in np.arange(10) * pi / 5], R.pipe(56, 38, 2742, 2754, RUBBER, (0, 630, 0), (1, 0, 0), 36, 1))
P("ri-pto", "clutch", *[r.move(1930, 800, 0) for r in R.clutch_drum(84, 130)])
P("ri-pto", "gear", *take("ptoclutch_100", "ptogear_102"))
P("ri-pto", "shift", *R.shift_fork(2440, 658, 94), *R.shift_lever((2050, 1240, 390), YEL))
P("ri-pto", "gauge", *sight((2742, 700, 110)), *cap_((2650, 800, 120), (0.3, 1, 0), 24, YEL))
P("ri-pto", "valve", *valve(1990, 2110, 880, 940, 60, 1, 2))
P("ri-pto", "sensor", *sens((2560, 720, -130), (0, 0.4, -1)), *cbox(2300, 2390, 1240, 1275, -300, -210))
P("ri-pto", "oil", *lines([(2060, 880, 40), (2120, 830, 60), (2300, 830, 70), (2480, 760, 90)], r=7))
P("ri-pto", "sign", *card((2925, 800, 0), (0, 0, -1), (-0.3, 0.95, 0), 110, 60))
P("ri-bar", "bar", *[r.move(2825, 392, 0) for r in seat0(R.drawbar(610), 1.0, False)])
P("ri-bar", "support", *[tint(r, {COAT: GD}) for r in take("drawbar_295")], *both_(box(2660, 2700, 330, 470, 60, 90, GD, 6)))
P("ri-bar", "hitch", *[r.move(3130, 540, 0) for r in R.hitch_ball()], R.out_([(3060, 410), (3200, 410), (3200, 440), (3100, 440), (3100, 520), (3200, 520), (3200, 536), (3060, 536)], 92, R.G_, [], 5, (0, 0, -46)))
P("ri-bar", "auto", side([(2920, 590), (3020, 590), (3020, 620), (2950, 630), (2950, 760), (3020, 770), (3020, 800), (2920, 800)], -60, 60, BLK), own=True)
P("ri-bar", "store", *both_(side([(1700, 380), (1700, 430), (1900, 430), (1900, 380)], 300, 312, BLK)), bar((1640, 372, 306), (2060, 372, 306), 60, 24, BLK), own=True)
P("ri-bar", "sign", *card((3020, 640, -200), (0, 0, -1), (0, 1, 0), 90, 60), own=True)
P("ri-hitch", "frame", *both_(R.out_([(2770, 380), (2770, 860), (2830, 860), (2830, 380)], 26, R.G_, [(2800, y, 11) for y in range(420, 850, 50)], 4, (0, 0, 66))))
P("ri-hitch", "auto", box(2790, 2960, 640, 760, -64, 64, BLK, 10), side([(2920, 590), (3020, 590), (3020, 620), (2950, 630), (2950, 790), (3020, 800), (3020, 830), (2920, 830)], -52, 52, BLK))
P("ri-hitch", "pin", R.turned([(0, 556), (12, 560), (20, 580), (20, 880), (28, 882), (28, 894), (0, 896)], ZN, (2990, 0, 0), (0, 1, 0), 28, 2), ringed(26, 6, ZN, (2990, 916, 0), (0, 0, 1), 26, 8))
P("ri-hitch", "pickup", *both_(R.rbox(2560, 3140, 300, 360, 48, 88, R.G_, 5)), *[r.move(3080, 340, 0) for r in seat0(R.pull_hook(), 0.95, False)], *aim(R.cylinder_(360, 28, R.B), (2620, 490, 0), (2960, 380, 0)))
P("ri-hitch", "wagon", *[r.move(2920, 510, 0) for r in seat0(R.hitch_ball(90), 1.0, False)], R.rbox(2830, 3000, 446, 508, -50, 50, R.G_, 6))
P("ri-hitch", "lift", *both_(*aim([r.turn((0, 0, 1), -90) for r in R.turnbuckle(300)][:0] + R.turnbuckle(540), (2880, 900, 110), (3060, 370, 90))))
P("ri-hitch", "valve", *valve(2560, 2680, 420, 490, 240, 1, 1), *lines([(2620, 490, 250), (2660, 640, 260), (2640, 900, 250)], r=8))
P("ri-hitch", "control", *plug((2900, 960, 120), (0.4, 1, 0.2), 20), *loomp([(2900, 950, 120), (2760, 960, 200), (2600, 1040, 260)], 7, 16), box(3014, 3032, 1330, 1400, 640, 700, BLK, 6), xd(12, 3030, 3040, YEL, 1366, 670, 14, 2))
P("ri-hitch", "guard", *[r.move(2816, 840, 0) for r in seat0(R.pto_guard(), 0.9, False)])
P("ri-tbr", "valve", *seat(R.air_valve(), (2560, 2680, 1140, 1260, 180, 310)))
P("ri-tbr", "coupler", *[r.move(2880, 1010, 235 + k * 100) for k, c in enumerate(((0.80, 0.09, 0.07), (0.88, 0.70, 0.06))) for r in seat0(R.air_coupler(c), 1.0, False)], R.rbox(2828, 2842, 950, 1070, 180, 390, BLK, 3))
P("ri-tbr", "line", *[g for k in (0, 1) for g in hose_([(2680, 1180, 220 + k * 50), (2770, 1160, 260 + k * 40), (2830, 1010, 235 + k * 100)], 9)], *hose_([(2180, 500, -470), (2400, 760, -300), (2560, 1130, 180)], 9))
P("ri-tbr", "acc", *[r.move(1950, 470, -470) for r in R.air_tank(470, 94)])
P("ri-tbr", "comp", *seat(R.air_comp(), (150, 320, 921, 1102, 130, 250), "y"))
P("ri-tbr", "inlet", *seat(R.air_dryer(), (2420, 2560, 1140, 1400, 180, 300), "y"))
P("ri-tbr", "bleed", *[g for k in (0, 1) for g in (yd(6, 1290, 1330, STEEL, 2590 + k * 56, 246, 8), yd(9, 1326, 1340, BLK, 2590 + k * 56, 246, 10))], *lines([(2560, 1180, 200), (2440, 1100, 150), (2300, 940, 120)], r=5))
P("ri-tbr", "lever", *seat(R.hand_brake(), (1724, 2060, 1174, 1532, 330, 400)), *cables((1960, 1240, 366), (2540, 1200, 250)))
P("ri-tbr", "wire", *loomp([(2600, 1290, 280), (2500, 1330, 330), (2300, 1300, 380)], 7, 16))
P("ri-tbr", "disk", *pack(2300, 2350, 640, 300, 86, 4), own=True)
P("ri-tbr", "label", *card((2700, 1290, 380), (1, 0, 0), (0, 1, 0), 90, 56), own=True)
P("ri-tbr", "mount", *brk((2620, 1110, 250), 130, 100, 90))

# ── 앞작업기 ──
P("fi-hitch", "arm", *both_(*K_.hitch_arms()), *K_.hitch_mid())
P("fi-hitch", "mount", *both_(*K_.hitch_mount()))
P("fi-hitch", "top", *aim(R.top_link(520), (-660, 1010, 0), (-1130, 890, 0)), own=True)
P("fi-hitch", "acc", *acc((-420, 1000, 110)))
P("fi-hitch", "valve", *seat(R.manifold(0, 110, 0, 70, 0, 1, 1), (-470, -370, 996, 1080, -150, -50)))
P("fi-hitch", "line", *hose_([(-440, 1030, -140), (-520, 1010, -150), (-600, 930, -140), (-600, 850, -140)], 9), *hose_([(-400, 1050, -90), (-240, 900, -160), (0, 780, -200)], 9), *[g for i in range(2) for g in ([r.turn((0, 1, 0), 180).move(-600, 868, -92 + i * 184) for r in seat0(R.coupler(), 0.6)] + [r.turn((0, 1, 0), 180).move(-634, 868, -92 + i * 184) for r in seat0(R.dust_cap(CC[i])[:-1], 0.6, False)])])
P("fi-hitch", "guard", *both_(tube([(-620, 860, 210), (-880, 960, 210), (-800, 1330, 210), (-700, 1420, 210)], 22, BLK, 100, 14)), *[tube([(x, y, -210), (x, y, 210)], 15, BLK, 0, 12) for x, y in ((-850, 1060), (-822, 1220), (-790, 1340))], own=True)
P("fi-hitch", "wire", *loomp([(-556, 960, 150), (-500, 1010, 150), (-440, 1000, 150), (-300, 900, 170)], 7, 14))
P("fi-hitch", "mower", *both_(*[ringed(22, 6, STEEL, (-1010 - k * 14, 600 - k * 34, 380), (0, 0, 1) if k % 2 else (1, 0, 0), 16, 5) for k in range(6)], box(-1020, -980, 610, 650, 350, 400, BLK, 5)), own=True)
P("fi-pto", "house", *[r.move(330, 30, 0) for r in flat_([R.rbox(-880, -640, 560, 720, -130, 130, R.G_, 20), R.turned([(40, -912), (74, -912), (78, -908), (78, -896), (90, -884), (90, -876), (40, -876), (40, -912)], R.G_, (0, 640, 0), (1, 0, 0), 36, 3), *[R.rod_(11, 0, 10, ZN, (-880, y, z), (-1, 0, 0), 6, 2) for y in (584, 696) for z in (-104, 104)], *[R.rod_(9, 0, 9, ZN, (x, 720, z), (0, 1, 0), 6, 1.5) for x in (-850, -670) for z in (-104, 104)]])])
P("fi-pto", "shaft", *[r.turn((0, 1, 0), 180).move(-570, 670, 0) for r in seat0(R.pto_shaft(), 0.9, False)], *aim(R.drive_shaft(250, R.B, 22), (-305, 670, 0), (-62, 670, 0)))
P("fi-pto", "guard", *K_.pto_cover())
P("fi-pto", "cooler", *seat(R.oil_cooler(), (-296, -266, 640, 820, -170, 170), "box"), *hose_([(-280, 650, 130), (-330, 640, 120), (-380, 660, 110)], 9))
P("fi-pto", "clutch", *[r.move(330, 30, 0) for r in flat_([*[r.move(-760, 640, 0) for r in R.clutch_drum(92, 90)]])])
P("fi-pto", "pulley", *grow(bit("24", 17, 18), 1.03), xd(30, -100, -40, STEEL, CY, 0, 18, 3))
P("fi-pto", "valve", *[r.move(380, 30, 0) for r in flat_([*valve(-860, -740, 720, 770, -60, 1, 1), *gpump((-660, 600, -170), 0.7)])])
P("fi-pto", "elec", *cbox(-620, -540, 850, 885, -90, 0), *loomp([(-560, 880, -40), (-500, 960, -80), (-400, 960, -180)], 7, 15), *sens((-700, 720, 90), (0, 1, 0)))
P("fi-pto", "parts", *[r.move(330, 30, 0) for r in flat_([*[gear(-690, 640, 0, 78, 30), gear(-690, 716, 40, 40, 30), bearing(-740, 640, 0, 50), bearing(-644, 640, 0, 50)]])])
P("fi-pto", "sign", *card((-900, 790, 0), (0, 0, 1), (0, 1, 0), 100, 60), own=True)
P("fi-load", "mount", *both_(R.out_([(440, 690), (440, 900), (500, 980), (640, 980), (700, 900), (840, 900), (840, 690)], 26, R.G_, [(480, 730, 12), (800, 730, 12), (480, 850, 12), (800, 850, 12), (570, 930, 20)], 18, (0, 0, 236)), *[R.rod_(17, 262, 272, ZN, (x, y, 0), (0, 0, 1), 6, 2) for x in (540, 740) for y in (750, 850)]))
P("fi-load", "coupler", *[r.move(120, -480, 140) for r in flat_([R.rbox(600, 760, 1180, 1330, -590, -510, BLK, 12), *[g for i in range(4) for g in ([r.turn((0, 1, 0), 90).move(632 + (i % 2) * 90, 1220 + (i // 2) * 72, -610) for r in seat0(R.coupler(), 0.72)] + [r.turn((0, 1, 0), 90).move(632 + (i % 2) * 90, 1220 + (i // 2) * 72, -648) for r in seat0(R.dust_cap(CC[i])[:-1], 0.74, False)])], R.sweep(curve([(680, 1330, -545), (650, 1400, -545), (560, 1460, -545)], 10), 11, BLK, 12), R.rod_(16, 0, 70, (0.80, 0.09, 0.07), (590, 1440, -545), (-0.8, 0.5, 0), 20, 5)])])
P("fi-load", "line", *[oil([(750 + k * 40, 700, -400), (760, 740 - k * 14, -340), (740, 790, -290)], 10, BLK, 24) for k in range(3)])
P("fi-load", "wire", *loomp([(730, 770, -360), (680, 800, -320), (600, 860, -280)], 7, 14))
P("fi-load", "guard", *both_(tube([(-560, 900, 330), (-760, 930, 330), (-780, 1180, 330), (-720, 1300, 330)], 20, BLK, 90, 14)), *[tube([(x, y, -330), (x, y, 330)], 14, BLK, 0, 12) for x, y in ((-772, 1010), (-780, 1110), (-760, 1230))], own=True)

# ── 뼈대 · 바퀴 · 겉 ──
P("ch-frame", "frame", *fr)
P("ch-frame", "weight", *[r.move(-792, 610, z) for k, z in enumerate(np.arange(-300, 300, 66.7)) for r in R.front_weight()], own=True)
P("ch-frame", "mount", *both_(R.rbox(-540, -200, 748, 792, 60, 176, GD, 8), *bolts([(x, 748, 120) for x in (-500, -400, -300, -240)], (0, -1, 0), 14, 12)))
P("ch-frame", "pick", R.rbox(-1420, -1080, 560, 980, -420, 420, R.G_, 40), *both_(R.rod_(24, 418, 470, ZN, (-1180, 640, 0), (0, 0, 1), 26, 3), R.rod_(40, 416, 426, R.G_, (-1180, 640, 0), (0, 0, 1), 30, 3)), R.out_([(-1160, 960), (-1060, 960), (-1060, 1070), (-1090, 1090), (-1130, 1090), (-1160, 1070)], 40, R.G_, [(-1110, 1046, 20)], 5, (0, 0, -20)), *[R.rbox(-1424, -1416, 620, 920, z - 60, z + 60, tuple(0.8 * v for v in R.G_), 3) for z in (-260, 0, 260)], own=True)
P("ch-frame", "cover", *both_(side([(-60, 700), (-60, 772), (420, 772), (900, 782), (900, 700)], 226, 232, BLK)))
P("ch-frame", "radar", *R.radar_((1150, 455, 300)))
FZ, RZ = 760, 785                                          # 바퀴 가운데의 z
twin("ch-fwheel", "wheel", *[r.move(0, FY, FZ) for r in flat_(K_.tyre(605, 510, 335, 18, 50, twist=0.33))])
twin("ch-fwheel", "disc", *[r.move(0, FY, FZ) for r in flat_([K_.rim(335, 510, 40), K_.disc_front(335, 40)])])
twin("ch-fwheel", "hub", *[r.move(0, FY, 0) for r in K_.hub_front(FZ + 74, FZ + 190)])
twin("ch-fwheel", "mount", *[g for t in np.arange(10) * pi / 5 for g in R.wheel_bolt((165 * cos(t), FY + 165 * sin(t), FZ + 74), 1.0)])
twin("ch-rwheel", "wheel", *[r.move(RX, RY, RZ) for r in flat_(K_.tyre(805, 600, 440, 21, 56, twist=0.27))])
twin("ch-rwheel", "disc", *[r.move(RX, RY, RZ) for r in flat_([K_.rim(440, 600, -20), K_.disc_rear(440, -20)])])
twin("ch-rwheel", "hub", *[r.move(RX, RY, 0) for r in K_.hub_rear(RZ + 36, RZ + 88)])
twin("ch-rwheel", "mount", *[g for t in np.arange(10) * pi / 5 for g in R.wheel_bolt((RX + 186 * cos(t), RY + 186 * sin(t), RZ + 36), 1.15)])
P("ch-rwheel", "cast", *[r.move(RX, RY + 900, 1300) for r in R.wheel_weight(440, 100)], own=True)
P("ch-rwheel", "dual", *[r.move(RX, RY, 1500) for r in flat_([K_.tyre(805, 600, 440, 21, 56, twist=0.27), K_.rim(440, 600, -20), K_.disc_rear(440, -20)])], own=True)
ww = lambda R, z, x, y: [spin([(90, z), (R, z), (R + 8, z + 10), (R + 8, z + 34), (R - 14, z + 46), (110, z + 46), (90, z + 36), (90, z)], YEL, (x, y, 0), (0, 0, 1), 44), *bolts(circle((x, y, z + 46), R * 0.62, 6), (0, 0, 1), 14, 14, STEEL)]
twin("ch-ww", "weight", *ww(290, 688, RX, RY))
twin("ch-ww", "mount", *[g for t in np.arange(6) * pi / 3 + 0.3 for g in (R.rod_(9, 660, 770, ZN, (RX + 200 * cos(t), RY + 200 * sin(t), 0), (0, 0, 1), 16, 1), R.rod_(17, 732, 746, ZN, (RX + 200 * cos(t), RY + 200 * sin(t), 0), (0, 0, 1), 6, 2), *[ringed(9.2, 1, ZN, (RX + 200 * cos(t), RY + 200 * sin(t), 740 + k * 5), (0, 0, 1), 16, 4) for k in range(5)])])
P("ch-ww", "valve", *[r.move(RX, RY + 430, 960) for r in R.tire_valve()], own=True)
P("ch-ww", "cast", *[r.move(RX, RY, 1200) for r in R.wheel_weight(340, 90)], own=True)
P("ch-hood", "hood", *both_(*flat_([K_.hood_top(), K_.hood_low(), K_.hood_liner(), K_.grille(), K_.fog()])), lid=True)
twin("ch-hood", "side", *flat_([K_.hood_side(), K_.side_mesh(), K_.louvres(), K_.louvres("low")]), lid=True)
P("ch-hood", "badge", *both_(K_.stripe()), K_.lettering(), K_.lettering(right=True), lid=True)
P("ch-hood", "support", *[tube([(x, 900, -w), (x, h - 70, -w), (x, h, -w + 90), (x, h, w - 90), (x, h - 70, w), (x, 900, w)], 14, BLK, 60, 12) for x, w, h in ((820, 296, 1620), (120, 292, 1560))], *both_(K_.rbar((-440, 1000, 140), (-400, 1420, 140), 40, 12, BLK, 3, (1, 0, 0))))
P("ch-hood", "lift", *both_(*aim(R.gas_strut(440), (240, 1180, 290), (520, 1500, 290))), *[r.move(-400, 1130, 0) for r in R.latch_()], wire([(-420, 1120, 10), (-200, 1300, 200), (400, 1400, 290), (780, 1420, 296)], 5, BLK))
P("ch-hood", "guard", *both_(tube([(-620, 1000, 280), (-800, 1010, 280), (-790, 1300, 280), (-680, 1380, 260)], 17, BLK, 80, 12)), *[tube([(x, y, -280), (x, y, 280)], 12, BLK, 0, 10) for x, y in ((-800, 1100), (-796, 1200))], own=True)
P("ch-hood", "wire", *loomp([(-400, 1300, 240), (-200, 1410, 262), (200, 1480, 280), (700, 1520, 286)], 8, 16), *fuses((640, 1500, 220)))
P("ch-hood", "cover", box(-480, -300, 1010, 1030, -200, 200, BLK, 6), *bolts([(x, 1030, z) for x in (-460, -320) for z in (-170, 170)], (0, 1, 0), 9, 7))
twin("ch-ffen", "fender", K_.front_fender(FY))
twin("ch-ffen", "base", *K_.fender_stay(FY))
twin("ch-ffen", "wide", *K_.fender_edge(FY))
P("ch-ffen", "stop", *both_(R.rbox(-40, 40, FY + 170, FY + 230, 500, 540, R.G_, 6), R.rod_(13, 34, 64, ZN, (0, FY + 200, 520), (1, 0, 0), 18, 1), R.rod_(20, 62, 76, ZN, (0, FY + 200, 520), (1, 0, 0), 6, 2), R.rod_(20, 38, 48, ZN, (0, FY + 200, 520), (1, 0, 0), 6, 2)))
P("ch-ffen", "plate", box(-90, 90, 1180, 1190, 640, 800, BLK, 4), *cap_((150, 1186, 700), (0, 1, 0), 26, BLK), *cap_((150, 1186, 770), (0, 1, 0), 18, BLK), own=True)
P("ch-ffen", "kit", *brk((260, 1220, 720), 90, 80, 90), *bolts([(330 + i * 36, 1200, 720) for i in range(3)], (0, 1, 0), 12, 40), own=True)
P("ch-tool", "box", *K_.tool_box())
P("ch-tool", "chock", *[r.move(2520, 1130, -430) for r in seat0(R.chock_(), 0.95, False)])
P("ch-tool", "smv", planar([(-140, -120), (140, -120), (170, -80), (26, 170), (-26, 170), (-170, -80)], (2462, 1340, -380), (0, 0, 1), (0, 1, 0), 6, RED), planar([(-105, -95), (105, -95), (0, 95)], (2469, 1340, -380), (0, 0, 1), (0, 1, 0), 4, AMBER))
P("ch-tool", "refl", *both_(*[r.move(2984, 1400, 730) for r in seat0(R.reflector_(), 0.9)]))
P("ch-tool", "plug", *[g for x, k in ((2300, 1.0), (2400, 0.72)) for g in [r.move(x, 1230, 500) for r in seat0(R.hydr_plug(), k, False)]], own=True)

# ── 캐빈 겉 ──
P("cb-roof", "outer", *K_.roof_cap(), K_.roof_band(), lid=True)
P("cb-roof", "inner", *K_.roof_floor())
P("cb-roof", "hatch", box(1560, 2140, 2520, 2532, -300, 300, GLASS, 4), *[bar(a, b, 22, 18, BLK) for a, b in (((1560, 2526, -300), (2140, 2526, -300)), ((1560, 2526, 300), (2140, 2526, 300)), ((1560, 2526, -300), (1560, 2526, 300)), ((2140, 2526, -300), (2140, 2526, 300)))], own=True)
P("cb-roof", "light", *K_.dome_light())
P("cb-roof", "wire", *low([*loomp([(1100, 2600, 400), (1500, 2610, 460), (2100, 2610, 460), (2560, 2600, 400)], 9, 18), *rock((1420, 2486, 0), (0, 0, 1), (1, 0, 0), 4)]))
P("cb-frame", "frame", *both_(*K_.pillars()), *K_.cross_bars())
P("cb-frame", "mat", flat([(960, -500), (960, 500), (1300, 600), (2300, 560), (2300, -560), (1300, -600)], 1078, 1096, BLK), *[bar((x, 1098, -440), (x, 1098, 440), 14, 5, COAT) for x in range(1040, 1760, 90)])
P("cb-frame", "fender", *both_(K_.rear_fender(RX, RY)), lid=True)
P("cb-frame", "wide", *both_(*K_.rear_wide(RX, RY)), lid=True)
P("cb-frame", "susp", *both_(cylinder((2360, 860, 420), (2360, 1080, 420), 30, BLK, 0.5, 0.6), *acc((2300, 860, 340), 0.7)), *[tint(r, {COAT: BLK}) for r in take("cabframe_305")])
P("cb-frame", "splash", *both_(K_.wheel_house(RX, RY)))
P("cb-frame", "support", *brk((2060, 1180, -420), 240, 110, 120))
P("cb-frame", "uphol", *both_(*K_.pillar_trim()))
P("cb-frame", "cover", box(1300, 1500, 1100, 1110, -300, 300, BLK, 4), *both_(*K_.sill_cover()))
P("cb-frame", "label", *card((2490, 1500, 300), (0, 0, 1), (0, 1, 0), 90, 60), own=True)
P("cb-frame", "rops", *both_(tube([(2300, 1100, 640), (2300, 2200, 640), (2300, 2260, 0)], 32, BLK, 90, 12)), own=True)
P("cb-glass", "door", *both_(*K_.door()), lid=True)
P("cb-glass", "front", *K_.windshield(), lid=True)
P("cb-glass", "window", *both_(*K_.side_window()), *K_.rear_window(), lid=True)
twin("cb-glass", "lock", *K_.door_handle())
P("cb-glass", "step", *both_(*K_.steps(), *K_.grab_rails()))
P("cb-glass", "roof", *[Raw(r.p + (0, 40, 0), r.n, r.c, r.t) for r in K_.roof_cap()], own=True)
P("cb-glass", "wall", *K_.fire_wall())
P("cb-glass", "wiper", *aim_y(R.wiper_(600), (952, 2262, 0), (944, 1700, 240), 0))
twin("cb-mirror", "mirror", *K_.mirror())
P("cb-mirror", "radio", *[r.move(1260, 2262, -240) for r in R.radio_()], *both_(*[r.turn((0, 0, 1), 90).move(2240, 2272, 420) for r in R.speaker_()]), R.rod_(3, 2440, 2800, BLK, (2330, 0, 470), (-0.12, 1, 0), 10, 1), R.turned([(0, 2446), (15, 2446), (16, 2452), (12, 2470), (7, 2486), (0, 2488)], BLK, (2330, 0, 470), (-0.12, 1, 0), 20, 2))
P("cb-mirror", "sun", planar([(-430, 0), (430, 0), (430, 84), (-430, 84)], (1052, 2302, 0), (0, 0, 1), (-0.12, -0.99, 0), 5, (0.26, 0.29, 0.33)), rod((1054, 2304, -440), (1054, 2304, 440), 13, BLK, 12))
P("cb-mirror", "cup", spin([(30, 1420), (42, 1420), (50, 1540), (56, 1540), (56, 1548), (44, 1548), (34, 1428), (30, 1428)], BLK, (2130, 0, 420), (0, 1, 0), 26), box(2180, 2350, 1330, 1470, 340, 500, BLK, 12))
P("cb-mirror", "store", box(1650, 1730, 1250, 1400, 330, 420, BLK, 10), box(2000, 2200, 1250, 1330, 380, 560, BLK, 12), box(1990, 2210, 1330, 1342, 372, 568, COAT, 5))
P("cb-mirror", "wiper", *aim_y(R.wiper_(380), (2462, 2250, 0), (2478, 1870, 180), 180))
P("cb-mirror", "switch", *[r.turn((0, 0, 1), -60).move(1240, 1620, -250) for r in R.rocker_switch(1)], *[r.turn((0, 0, 1), -60).move(1240, 1620, -210) for r in R.rocker_switch(1)], *[r.turn((0, 1, 0), 180).move(1240, 1560, -160) for r in R.key_switch()])
P("cb-mirror", "mount", *cap_((1180, 2250, 440), (1, 0, 0), 22, BLK), *brk((1200, 2200, 400), 70, 50, 60), own=True)
P("cb-wash", "tank", box(2230, 2390, 1240, 1420, -480, -330, PG, 26), yd(30, 1420, 1456, BLUE, 2280, -400, 22, 5), yd(20, 1210, 1250, BLK, 2340, -400, 16, 3), wire([(2340, 1216, -400), (2370, 1400, -500), (2300, 2100, -560), (2240, 2310, -500), (1200, 2330, -200)], 6, BLK))
P("cb-wash", "wiper", *aim_y(R.wiper_(600), (954, 2262, 6), (946, 1700, 246), 0), *aim_y(R.wiper_(380), (2470, 1640, 40), (2462, 2000, 170), 180))
P("cb-wash", "valve", xd(13, 2260, 2310, BLK, 1500, -420, 12, 3), xd(6, 2230, 2260, BLK, 1500, -420, 8), xd(6, 2310, 2340, BLK, 1500, -420, 8))
P("cb-wash", "mount", *cap_((2462, 1600, 180), (1, 0, 0), 20, BLK), *brk((2320, 1470, -300), 70, 50, 60))
P("cb-trim", "panel", *both_(*K_.inner_wall()))
P("cb-trim", "mat", flat([(1000, -440), (1000, 440), (1300, 520), (1800, 420), (1800, -420), (1300, -520)], 1104, 1112, (0.20, 0.205, 0.215)), *[bar((x, 1114, -380), (x, 1114, 380), 12, 5, (0.17, 0.175, 0.185)) for x in range(1060, 1780, 60)])
P("cb-trim", "head", *K_.headliner())
P("cb-trim", "post", *both_(*K_.post_trim()))
P("cb-trim", "fender", *both_(*K_.inner_fender()))
P("cb-trim", "console", box(1700, 2360, 1120, 1400, -590, -470, BLK, 20), box(1740, 1900, 1400, 1412, -580, -480, COAT, 5))
P("cb-trim", "elec", *rock((2100, 1420, -530), (1, 0, 0), (0, 0.2, 1), 4), *[yd(15, 1398, 1420, STEEL, 2260 + k * 46, -530, 14, 3) for k in (0, 1)])
P("cb-ac", "unit", *[r.move(2170, 2384, 0) for r in seat0(R.cab_core(), 0.9)], R.rbox(1960, 2330, 2268, 2282, -330, 330, BLK, 4))
P("cb-ac", "line", *hose_([(187, 1080, 240), (420, 1120, 280), (900, 1090, 300), (1080, 1150, 440), (1150, 1300, 500), (1150, 2000, 500), (1200, 2330, 440), (1900, 2350, 330)], 12), *hose_([(187, 1060, 260), (420, 1090, 300), (900, 1060, 320), (1090, 1120, 470), (1176, 1300, 512), (1176, 2000, 512), (1240, 2350, 460), (1900, 2370, 330)], 9))
P("cb-ac", "flow", *K_.ducts())
P("cb-ac", "louver", *[g for x in (1300, 1640, 1960) for s in (-1, 1) for g in (yd(40, 2262, 2276, BLK, x, s * 360, 26, 3), *[box(x - 30, x + 30, 2257, 2263, s * 360 - 24 + k * 16, s * 360 - 18 + k * 16, COAT, 0) for k in range(4)])])
P("cb-ac", "filter", *[g.move(2290, 2400, s * 400) for s in (-1, 1) for g in seat0(R.recirc_filter(), 0.8)])
P("cb-ac", "comp", *seat(R.ac_comp(), (1, 228, 1031, 1158, 172, 299)))
P("cb-ac", "cond", *tuck([*seat(R.condenser(), (-342, -314, 874, 1119, -278, 282), "box"), *seat(R.dryer(), (-300, -230, 880, 1110, -370, -310), "y")], 270))
P("cb-ac", "sensor", *sens((1200, 2276, 60), (0.4, -1, 0)))
P("cb-ac", "ctrl", *[r.turn((0, 0, 1), 180).move(1500, 2272, -350) for r in R.rocker_switch(1)], *[g for z in (-270, -200) for g in (R.turned([(0, 0), (24, 0), (25, 4), (20, 26), (0, 28)], (0.12, 0.122, 0.13), (1500, 2274, z), (0, -1, 0), 26, 3), bar((1500, 2246, z), (1500, 2244, z + 18), 4, 2.4, (0.88, 0.89, 0.90), (0, -1, 0)))])
P("cb-ac", "cup", spin([(30, 1420), (42, 1420), (50, 1540), (56, 1540), (56, 1548), (44, 1548), (34, 1428), (30, 1428)], BLK, (2200, 0, 300), (0, 1, 0), 26), box(2280, 2460, 1330, 1470, 240, 420, BLK, 12), own=True)
CL = (0.24, 0.235, 0.225)
P("cb-seat", "seat", *[r.move(1925, 1316, 0) for r in R.seat_full((0.17, 0.172, 0.18))])
P("cb-seat", "cushion", *[r.move(1900, 1390, 0) for r in seat0([R.cushion_(235, 230, 120, R.YV, 0.16)], 0.95)], *[r.turn((0, 0, 1), 80).move(2190, 1700, 0) for r in seat0([R.cushion_(250, 220, 110, R.YV, 0.12)], 0.95)], *[r.turn((0, 0, 1), 80).move(2230, 2060, 0) for r in seat0([R.cushion_(82, 140, 90, R.YV, 0.05)], 0.95)], own=True)
P("cb-seat", "susp", *[r.move(1930, 1106, 0) for r in R.seat_susp(196)])
P("cb-seat", "air", spin([(0, 1132), (60, 1132), (74, 1152), (62, 1176), (76, 1204), (64, 1232), (60, 1256), (0, 1256)], RUBBER, (1920, 0, -40), (0, 1, 0), 28, True), box(2000, 2090, 1140, 1210, -120, -50, BLK, 8), wire([(2000, 1170, -90), (1960, 1150, -80), (1930, 1140, -60)], 5, BLK))
P("cb-seat", "belt", *[r.turn((0, 1, 0), 90).move(2090, 1350, 236) for r in R.seat_belt()])
P("cb-seat", "arm", *both_(*[r.move(1985, 1548, 258) for r in (R.cushion_(150, 32, 42, (0.13, 0.135, 0.15), 0.0, 16),)], bar((2090, 1556, 258), (2140, 1420, 250), 30, 14, BLK), R.rod_(18, 236, 276, BLK, (2090, 1556, 0), (0, 0, 1), 20, 3)))
P("cb-seat", "lumbar", *[r.turn((0, 0, 1), 80).move(2190, 1610, 0) for r in seat0([R.cushion_(110, 170, 46, (0.16, 0.165, 0.18), 0.05)])], *[r.move(2232, 1560, 120) for r in seat0(R.motor_gear(), 0.8)])
P("cb-seat", "rail", *both_(bar((1700, 1300, 140), (2160, 1300, 140), 34, 20, STEEL)), bar((1690, 1310, -160), (1690, 1310, 160), 12, 12, BLK), *sens((1900, 1330, 0), (0, 1, 0)))
P("cb-seat", "tilt", *both_(R.rod_(9, 0, 74, BLK, (1770, 1330, 200), (-0.75, 0.25, 0.5), 16, 1), R.turned([(0, 66), (12, 66), (17, 76), (18, 110), (14, 126), (0, 128)], (0.16, 0.36, 0.14), (1770, 1330, 200), (-0.75, 0.25, 0.5), 22, 4)))
P("cb-seat", "wire", *loomp([(1900, 1330, 30), (2000, 1310, 130), (2150, 1240, 170), (2200, 1160, 170)], 7, 16), *rock((2120, 1480, 230), (1, 0, 0), (0, 1, 0), 1))
P("cb-seat", "guest", *[r.move(1710, 1310, 470) for r in (R.cushion_(150, 90, 56, (0.15, 0.155, 0.17), 0.1),)], *[r.turn((0, 0, 1), 84).move(1880, 1510, 470) for r in seat0([R.cushion_(140, 84, 46, (0.15, 0.155, 0.17), 0.08)])], bar((1700, 1320, 470), (1700, 1130, 470), 60, 30, BLK), R.rod_(16, 390, 550, BLK, (1866, 1340, 0), (0, 0, 1), 18, 2))
P("cb-seat", "label", *card((2290, 1640, 0), (0, 0, 1), (0, 1, 0), 90, 60), own=True)
P("cb-seat", "base", R.out_([(1720, -190), (2160, -190), (2160, 190), (1720, 190)], 12, BLK, [(1750, -160, 9), (2130, -160, 9), (1750, 160, 9), (2130, 160, 9), (1940, 0, 70)], 20, (0, 1078, 0), (1, 0, 0), (0, 0, -1)), *[R.rod_(12, 1090, 1104, ZN, (x, 0, z), (0, 1, 0), 6, 2) for x in (1750, 2130) for z in (-160, 160)], *[R.rbox(1730, 2150, 1088, 1098, z - 14, z + 14, BLK, 3) for z in (-110, 110)])
twin("cb-decal", "decal", *K_.stickers())
P("cb-decal", "warn", *card((520, 1960, 420), (1, 0, 0), (0, 1, 0), 120, 80), own=True)
P("cb-decal", "conn", *[g for i, (n, k) in enumerate(((12, 1.0), (8, 0.8), (4, 0.62), (2, 0.5))) for g in [r.move(180 + i * 92, 1900, 420) for r in seat0(R.plug_(n, (R.B, (0.42, 0.43, 0.45), R.B, (0.20, 0.30, 0.52))[i]), k, False)]], own=True)
P("cb-decal", "chart", *card((-80, 1960, 420), (1, 0, 0), (0, 1, 0), 110, 90, False), own=True)
P("cb-rops", "rops", *both_(tube([(2322, 1200, 566), (2300, 2310, 566)], 19, BLK, 0, 14)), K_.rbar((2300, 2322, -560), (2300, 2322, 560), 40, 24, BLK, 4))
P("cb-rops", "canopy", hull([[(x, y, z) for y, z in ((2470, -640), (2530, -560), (2560, 0), (2530, 560), (2470, 640))] for x in (1050, 1200, 2200, 2460)], lambda i, j: G), own=True)

# ── 운전 ──
P("os-cons", "dash", *[r.turn((0, 1, 0), 180).turn((0, 0, 1), 24).move(1378, 1692, 0) for r in R.cluster()])
P("os-cons", "cowl", *K_.dash())
P("os-cons", "switch", *[r.turn((0, 1, 0), 90).turn((0, 0, 1), -60).move(1372, 1574, 66) for r in R.rocker_switch(5)], *[r.turn((0, 1, 0), 180).turn((0, 0, 1), 24).move(1330, 1610, -128) for r in R.turn_knob()])
P("os-cons", "key", *[r.turn((0, 1, 0), 180).turn((0, 0, 1), 24).move(1366, 1570, -84) for r in R.key_switch()])
P("os-cons", "console", box(1720, 2320, 1130, 1380, -580, -470, BLK, 22), box(1760, 1960, 1380, 1440, -570, -480, BLK, 12))
P("os-cons", "accel", *[r.move(1130, 1200, -224) for r in seat0(R.pedal((0.86, 0.40, 0.08)), 0.8, False)], coil((1120, 1190, -190), (1060, 1090, -190), 9, 2, 8, ZN))
P("os-cons", "clutch", *[r.move(1190, 1330, 50) for r in seat0(R.pedal(), 1.0, False)])
P("os-cons", "power", *[g for k in (0, 1) for g in (R.turned([(0, 0), (20, 0), (21, 3), (21, 8), (15, 10), (15, 3), (0, 3)], (0.12, 0.122, 0.13), (2020 + k * 58, 1390, -524), (0, 1, 0), 24, 1), R.rod_(14, -40, 4, (0.12, 0.122, 0.13), (2020 + k * 58, 1390, -524), (0, 1, 0), 22, 1))], *[r.move(2180, 1390, -524) for r in seat0(R.fuse_box(), 0.7, False)])
P("os-cons", "cable", *brk((1950, 1100, 200), 110, 60, 80), *cables((1950, 1120, 200), (1960, 960, 240)))
P("os-cons", "lever", *[g for i, c in enumerate((BLK, YEL)) for g in R.shift_lever((2060, 1400, -420 + i * 62), c, 0.9)])
P("os-pedal", "pedal", *[r.move(1190, 1330, z) for z in (108, 196) for r in seat0(R.pedal(), 1.0, False)])
P("os-pedal", "clutch", *[r.move(1190, 1330, -90) for r in seat0(R.pedal(), 1.0, False)])
P("os-pedal", "valve", *seat(R.brake_valve(), (856, 936, 990, 1064, 100, 230)))
P("os-pedal", "line", *lines([(890, 1000, 138), (860, 960, 180), (900, 900, 230), (1200, 880, 240)], [(890, 1000, 192), (850, 950, 230), (890, 880, 250), (1200, 860, 270)], r=6))
P("os-pedal", "throttle", *[r.move(1130, 1200, -224) for r in seat0(R.pedal((0.86, 0.40, 0.08)), 0.82, False)], coil((1120, 1190, -190), (1060, 1090, -190), 9, 2, 8, ZN))
P("os-pedal", "button", *sens((1060, 1360, 120), (0, 1, 0)), *sens((1060, 1360, 180), (0, 1, 0)))
P("os-shift", "lever", *R.shift_lever((1880, 1250, 420), BLK), *R.shift_lever((1980, 1250, 420), YEL), *[r.turn((0, 1, 0), -90).move(1330, 1670, 60) for r in R.turn_knob(150)])
P("os-shift", "cable", *take("shift_274"), *cables((1980, 1240, 420), (2010, 960, 200)), *cables((1900, 1240, 420), (1900, 960, 180)))
P("os-shift", "pto", *R.shift_lever((2060, 1250, 420), YEL), *cables((2060, 1240, 420), (2440, 880, 240)), R.turned([(0, 0), (26, 0), (28, 4), (28, 22), (22, 32), (0, 34)], YEL, (2160, 1342, 400), (0, 1, 0), 28, 3))
P("os-shift", "console", box(1820, 2220, 1110, 1330, 350, 460, BLK, 16), box(1810, 2230, 1330, 1342, 344, 466, COAT, 4))
P("os-shift", "unit", *[r.move(2030, 1130, 540) for r in R.ecu(150, 110, 40)])
P("os-shift", "switch", *[r.move(2095, 1345, 400) for r in R.rocker_switch(2)], *R.harness([(2110, 1330, 420), (2160, 1200, 470), (2100, 1150, 520)], 7))
P("os-shift", "alarm", *sound((2520, 1200, 300)))
P("os-hyd", "multi", *[r.move(1980, 1690, -480) for r in R.aux_joystick()])
P("os-hyd", "rock", *take("armrest_250"), *[g for g in (yd(24, 1760, 1778, BLK, 1720, -350, 22, 4), yd(18, 1778, 1784, YEL, 1720, -350, 20, 2))])
P("os-hyd", "lever", *[g for k, c in enumerate(((0.80, 0.09, 0.07), (0.88, 0.70, 0.06), (0.12, 0.45, 0.18), (0.13, 0.135, 0.15))) for g in ([r.move(2060 + k * 0, 1720, -520 + k * 38) for r in R.finger_lever(c)])])
P("os-hyd", "cable", *take("scvlever_281"))
P("os-hyd", "switch", *[r.move(1800, 1766, -380) for r in R.rocker_switch(4)], *[g for k in range(2) for g in (R.turned([(0, 0), (20, 0), (21, 3), (17, 20), (0, 22)], (0.12, 0.122, 0.13), (2000 + k * 60, 1766, -380), (0, 1, 0), 26, 3), bar((2000 + k * 60, 1788, -380), (2000 + k * 60, 1788, -364), 4, 2, (0.88, 0.89, 0.90), (0, 1, 0)))])
twin("os-hyd", "remote", *R.remote_((2966, 1500, 700)))
P("os-hyd", "creep", *R.shift_lever((2120, 1240, 420), (0.95, 0.45, 0.1)))
P("os-hyd", "hand", *seat(R.hand_brake(), (1723, 2010, 1229, 1532, 330, 390)))
P("os-hyd", "cover", box(1940, 2180, 1690, 1698, -600, -500, BLK, 4), *cap_((2220, 1694, -550), (0, 1, 0), 22, BLK), own=True)
P("os-hyd", "mount", *brk((2060, 1600, -640), 110, 80, 80), own=True)

# ── 필터 일람: 책 맨 뒤의 필터만 모은 그림 ──
K = (0.86, 0.84, 0.78)
pleat = lambda x, z, r, h, c=K, top=(0.2, 0.55, 0.24): [spin([(r * 0.5, 0), (r, 0), (r, 14), (r * 0.94, 16)], top, (x, 0, z), (0, 1, 0), 30), yd(r * 0.93, 14, h - 14, c, x, z, 40), *[yd(5, 14, h - 14, (0.74, 0.70, 0.60), x + r * 0.93 * cos(t), z + r * 0.93 * sin(t), 5) for t in np.arange(26) * pi / 13], yd(r, h - 16, h, top, x, z, 30, 4)]
can = lambda x, z, r, h, c: [yd(r, 0, h, c, x, z, 32, 10), yd(r * 1.03, h - 40, h - 14, BLK, x, z, 32, 3), yd(r * 0.5, h, h + 16, STEEL, x, z, 20, 3)]
flat_ = lambda x, z, w, d, h: [box(x, x + w, 0, h, z, z + d, BLK, 6), *[box(x + 12 + i * (w - 24) / 12, x + 14 + (i + 0.6) * (w - 24) / 12, h, h + 5, z + 14, z + d - 14, K, 0) for i in range(12)]]
P("ov", "list", *[r.move(700, -30, 0) for r in (*pleat(0, -640, 150, 420), *pleat(330, -640, 92, 380, (0.9, 0.9, 0.86), (0.86, 0.45, 0.1)), *can(620, -660, 78, 250, G), *can(840, -660, 66, 210, YEL), *can(60, -240, 82, 330, BLK), *can(280, -240, 60, 190, (0.86, 0.88, 0.9)), *flat_(430, -330, 330, 210, 60), *flat_(840, -330, 240, 170, 46), *pleat(140, 130, 60, 200, K, (0.16, 0.42, 0.72)), *pleat(330, 130, 60, 230, K, (0.86, 0.2, 0.14)), *can(520, 130, 50, 150, G))])
leaf = lambda s: loft([[(1980 + s * x, 24 + y - t, z) for x, y, t in ((0, 26, 0), (60, 44, 0), (190, 34, 0), (250, 12, 0), (250, 12, 10), (190, 12, 22), (60, 12, 22), (0, 12, 14))] for z in ((-190, 160) if s > 0 else (160, -190))], PG)
P("ov-index", "book", leaf(1), leaf(-1), box(1722, 2238, 0, 12, -200, 170, G, 4), *[box(1980 + s * (40 + (i % 2) * 14), 1980 + s * 210, 60, 62, -150 + i * 44, -138 + i * 44, GREY, 0) for s in (-1, 1) for i in range(7)])


# ── 목록에 쓰는 작은 그림 ──
DIR = {"e": (-0.75, 0.5, 1), "ea": (-0.8, 0.5, 0.95), "el": (-0.8, 0.45, 1), "dt": (-0.6, 0.5, 1), "ra": (0.85, 0.5, 1), "fa": (-1, 0.5, 0.95), "hy": (0.6, 0.6, 1), "ri": (1, 0.5, 0.95), "fi": (-1, 0.5, 0.95), "ch": (-0.85, 0.42, 1), "cb": (-0.85, 0.4, 1), "os": (-0.5, 0.6, 1), "ov": (-0.35, 0.95, 1)}
# 여기저기 흩어져 있거나 겹쳐 보여 한눈에 안 들어오는 묶음은 대표 부품 몇 개를 나란히
PICK = {
    "e-gear": "house wheel plate", "e-kit": "piston gasket bolt", "e-elec": "starter alt", "el-lamp": "head beacon turn work", "el-gps": "recv screen", "el-ecu": "unit fuse conn", "el-batt": "batt alt starter",
    "ch-ww": "weight valve", "ch-tool": "box chock smv", "ch-ffen": "fender base", "cb-wash": "tank wiper", "cb-mirror": "mirror radio cup", "cb-decal": "warn conn chart", "cb-ac": "unit comp filter", "cb-trim": "mat console post",
    "os-shift": "lever unit console", "os-hyd": "multi rock lever", "os-cons": "dash switch key", "os-pedal": "pedal throttle valve", "ra-brake": "disk pedal valve", "ra-diff": "gear house lock", "ea-fuel": "tank pump cap", "ea-cool": "rad fan duct", "ea-cold": "fuel water",
    "dt-gear": "clutch shaft valve", "dt-pq": "house planet direct", "dt-ivt": "hydro whole pump", "dt-opt": "creeper pump clutch", "dt-wire": "harness plug", "dt-oil": "suction gauge valve", "hy-pump": "pump filter tank", "hy-scv": "valve coupler", "hy-mid": "valve coupler line",
    "fa-shaft": "shaft lever", "fa-steer": "wheel unit cyl", "fa-tls": "cyl acc valve", "ri-lift": "shaft cyl valve", "ri-pto": "clutch out gear", "ri-hitch": "auto pickup pin", "ri-tbr": "coupler comp acc", "fi-pto": "house shaft clutch", "fi-load": "mount coupler line",
}


def pictures():
    """부품마다(묶음--부품) 하나, 묶음마다 하나, 부위마다(s-…) 하나. 흩어진 것은 한데 모으고 크기를 맞춘다."""
    span = lambda r: r.p.max(0) - r.p.min(0)

    def fit(r, k=None, to=1000.0):
        c = (r.p.max(0) + r.p.min(0)) / 2
        return Raw((r.p - c) * (k or to / max(np.linalg.norm(span(r)), 1)), r.n, r.c, r.t)

    def lay(rs, d, same=False):
        """보는 쪽에서 왼쪽부터 나란히. same이면 서로의 크기를 그대로 두되 너무 작은 것은 키운다."""
        right = u3((d[2], 0, -d[0]))
        big = max(np.linalg.norm(span(r)) for r in rs)
        x, out = 0.0, []
        for r in rs:
            size = np.linalg.norm(span(r))
            q = fit(r, k=1000 / big * max(1, (big / size) ** 0.6)) if same else fit(r)
            s = q.p @ right
            q.p = q.p + right * (x - s.min())
            x += (s.max() - s.min()) + 90
            out.append(q)
        return join(*out)

    def half(r):
        z = r.p[r.t][:, :, 2]
        across = ((z.min(1) < -3) & (z.max(1) > 3)).any()
        return r if across or r.p[:, 2].min() > -60 or r.p[:, 2].max() < 60 else slim(keep(r, lambda c: c[:, 2] >= 0))

    def one(g, p):
        ns = [n for n in parts[g][p] if not re.search(r"_r(-\d+)?$", n)]
        rs = [mesh2[n] for n in ns]
        # 옆으로 누워 보이거나 뒷면만 보이는 것은 돌려 놓는다
        if (g, p) == ("fa-steer", "wheel"):
            rs = [r.turn((0, 0, 1), 58) for r in rs]
        if (g, p) == ("ch-tool", "smv"):
            rs = [r.turn((0, 1, 0), 180) for r in rs]
        if g == "ov":
            return lay(rs, DIR["ov"], True)
        return fit(half(rs[0])) if len(rs) == 1 else lay([half(r) for r in rs], DIR[g.split("-")[0]], True)
    out = {f"{g}--{p}": one(g, p) for g, ps in parts.items() for p in ps}
    group = lambda g: join(*[mesh2[n] for ns in parts[g].values() for n in ns if "_own" not in n] or [mesh2[n] for ns in parts[g].values() for n in ns])
    row = lambda sec, *ks: lay([out[k] for k in ks], DIR[sec])
    whole = {g: group(g) for g in parts}
    groups = {g: row(g.split("-")[0], *[f"{g}--{p}" for p in PICK[g].split()]) if g in PICK else whole[g] for g in parts}
    sections = {
        "s-e": join(*[whole[k] for k in ("e-block", "e-head", "e-oil", "e-water", "e-fuel", "e-air", "e-gear")]), "s-ea": row("ea", "ea-cool--rad", "ea-air--cleaner", "ea-fuel--tank"), "s-el": row("el", "el-batt--batt", "el-lamp--work", "el-ecu--fuse"),
        "s-dt": join(whole["dt-range"], *[mesh2[n] for ns in parts["dt-pq"].values() for n in ns]), "s-ra": join(whole["ra-axle"], whole["ra-diff"]), "s-fa": join(whole["fa-axle"], whole["fa-shaft"]), "s-hy": row("hy", "hy-scv--valve", "hy-scv--coupler", "hy-pump--pump"),
        "s-ri": join(whole["ri-link"], whole["ri-lift"], whole["ri-bar"]), "s-fi": join(whole["fi-hitch"], whole["fi-pto"]), "s-ch": join(*[whole[k] for k in ("ch-hood", "ch-frame", "ch-fwheel", "ch-ffen")]),
        "s-cb": join(*[whole[k] for k in ("cb-frame", "cb-glass", "cb-roof")], *[mesh2[n] for n in parts["cb-mirror"]["mirror"]]), "s-os": row("os", "fa-steer--wheel", "os-hyd--multi", "os-hyd--rock"), "s-ov": whole["ov"],
    }
    out = {k: slim(fit(r)) for k, r in {**out, **groups, **sections}.items()}
    return out, [(k, k, None) for k in out]


# 조립한 모습에서 어느 쪽으로 돌려도 겉으로 안 보이는 것 (26방향에서 재 보았다): 이름에 _in을 붙여, 전체를 볼 때는 그리지 않는다
INNER = set("""
e-block_crank e-block_piston e-block_cam e-block_balancer e-block_pulley e-head_rocker e-head_valve e-head_head e-gear_lift e-gear_lift-2 e-gear_house e-gear_wheel e-gear_plate e-gear_mount
e-oil_stick e-oil_pump e-oil_cooler e-oil_fill e-oil_vent e-water_pump e-water_pulley e-water_thermo e-water_inlet e-water_belt e-water_belt-2 e-fuel_pump e-fuel_inj e-air_turbo e-air_exh e-air_egr
e-air_intake e-air_dpf e-elec_alt e-elec_harness e-elec_aid e-elec_sensor e-elec_sensor-2 ea-cool_rad ea-cool_fan ea-cool_belt ea-cool_cac ea-cool_oil ea-cool_vent ea-cool_duct ea-cool_ac ea-ac_comp
ea-ac_cond ea-ac_sensor ea-air_cleaner ea-air_hose ea-air_heater ea-exh_pipe ea-fuel_cooler ea-cold_aid ea-cold_fuel el-batt_alt el-batt_sensor el-lamp_work el-lamp_work_r el-ecu_mount el-wire_engine
el-wire_trans el-wire_socket-2 el-wire_switch dt-pq_direct dt-pq_input dt-pq_planet dt-pq_pbrake dt-pq_clutch dt-pq_output dt-pq_pinion dt-pq_filter dt-pq_park dt-pq_shift dt-pq_creeper dt-pq_sensor
dt-range_shaft dt-range_pinion dt-range_shift dt-range_park dt-range_sensor dt-gear_clutch dt-gear_shaft dt-gear_shift dt-gear_house dt-gear_valve dt-gear_pbrake dt-gear_pinion dt-gear_park
dt-gear_pedal dt-gear_ctrl dt-ivt_hydro dt-ivt_shaft dt-ivt_clutch dt-ivt_ctrl dt-ivt_ctrl-2 dt-ivt_guard dt-opt_creeper dt-opt_shaft dt-opt_ujoint dt-opt_clutch dt-opt_shift dt-opt_valve
dt-opt_sensor dt-opt_lock dt-mfwd_clutch dt-mfwd_clutch-2 dt-mfwd_cover dt-mfwd_brake dt-mfwd_oil dt-oil_line dt-oil_gauge dt-oil_gauge-2 dt-wire_plug dt-wire_adapter ra-axle_axle ra-axle_axle_r
ra-axle_final ra-diff_gear ra-diff_house ra-diff_lock ra-diff_oil ra-diff_baffle ra-diff_sensor ra-brake_disk ra-brake_line ra-brake_bleed ra-brake_bleed-2 ra-hand_lever ra-hand_disk ra-hand_line
fa-axle_diff fa-axle_flange fa-axle_joint fa-axle_joint_r fa-shaft_shaft fa-shaft_susp fa-steer_unit fa-tls_mount hy-pump_pump hy-pump_drive ri-lift_shaft ri-lift_valve ri-lift_sensor ri-lift_link
ri-link_sensor ri-pto_clutch ri-pto_gear ri-pto_shift ri-pto_gauge-2 ri-pto_valve ri-pto_sensor-2 ri-pto_oil ri-tbr_comp fi-hitch_mount fi-hitch_acc fi-hitch_valve fi-pto_clutch fi-pto_pulley
fi-pto_elec fi-pto_parts ch-hood_cover cb-trim_elec cb-ac_filter cb-ac_filter_r cb-ac_comp cb-ac_cond cb-seat_susp cb-seat_air cb-seat_belt cb-seat_base os-cons_key os-cons_console os-cons_power
os-cons_cable os-pedal_button os-shift_lever os-shift_cable os-shift_pto os-shift_console os-shift_unit os-shift_switch os-hyd_creep
""".split())
named = {n: re.sub(r"(-\d+)?$", r"_in\1", n, count=1) if n in INNER else n for n in mesh2}

if __name__ == "__main__":
    export(sys.argv[1], *(pictures() if "pics" in sys.argv else ({named[n]: m for n, m in mesh2.items() if n not in mirror}, [(named[n], named[of], at) for n, of, at in nodes2])))
