"""존디어 트랙터 전체 3D 모형을 만든다 (src/assets/models/jd6m.glb.gz). 6M(6140M)의 겉모습을 바탕으로 한 대만 그리고, 다른 존디어 책도 이 모형의 자리로 찾는다.

실행:  v/bin/python scripts/models/jd6m.py <나올 파일.glb> [pics]   (v는 front_axle.py 머리말의 가상환경)
       pics는 목록에 쓸 작은 그림(src/assets/models/parts/jd6m*.webp)을 찍을 때만 쓴다: 부위(s-…), 묶음, 부품(묶음--부품)마다 하나씩 모아 놓는다.
줄이기: yr8d.py 머리말과 같다.

근거
- 존디어 부품책은 한 권에 도면이 1,400~1,900장이라 도면마다 조각을 두지 않는다. 책이 나뉜 묶음(src/lib/jdSections.ts)마다 도면 제목으로 가른 부품(src/lib/jdParts.ts)이 한 조각이다.
- 자리는 책의 묶음 차례와 농용 트랙터의 일반 배치로 잡았고, 속의 기어·밸브·운전석은 얀마 YT490 모형(yt490.py)의 것을 옮겨 색과 자리를 바꿔 쓴다.
- 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다. 상표와 로고는 그리지 않는다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 앞차축, y = 0은 땅.
이름: 묶음_부품 (ra-axle_boot, cb-glass_door …). 덮개로 떼어 낼 것은 뒤에 _lid, 기계에 정해진 자리가 없어 그 묶음만 볼 때 나오는 것(수리 키트, 표시, 따로 다는 것)은 _own. 오른쪽 짝은 맨 뒤에 _r.
"""
import re
import sys

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

import yt490 as Y
from tractor import *  # noqa: F403

G, YEL, BLK = (0.205, 0.46, 0.155), (0.97, 0.77, 0.05), (0.135, 0.14, 0.15)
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
        mesh2[name] = slim(join(*own_))
        nodes2.append((name, name, None))
        parts.setdefault(group, {}).setdefault(part, []).append(name)


def twin(group, part, *raws, **k):
    P(group, part, *raws, **k)
    P(group, part, *[r.flip() for r in raws], right=True, **k)


both_ = lambda *raws: [g for r in raws for g in ([*r, *[q.flip() for q in r]] if isinstance(r, list) else [r, r.flip()])]
PG = (0.90, 0.905, 0.90)
u3 = lambda d: np.asarray(d, float) / np.linalg.norm(d)
go = lambda p, d, k: tuple(np.asarray(p, float) + u3(d) * k)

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
ref = lambda name, to: [tint(r, to) for r in take(name)]


# ── 뼈대에 쓰는 모양 (부품으로 나누기 전) ──

arm = [side([(120, 560), (120, 640), (640, 700), (960, 706), (990, 660), (960, 616), (600, 600)], 96, 134, GD), side([(120, 560), (120, 640), (640, 700), (960, 706), (990, 660), (960, 616), (600, 600)], -134, -96, GD), box(300, 420, 590, 660, -100, 100, GD, 8), box(700, 790, 630, 690, -100, 100, GD, 8), zd(46, -180, 180, IRON, 966, 660, 24, 5)]
arm += both_(cylinder((-40, 700, 300), (-40, 1010, 268), 46, BLK, 0.55, 0.6), zd(20, 250, 350, STEEL, -40, 700, 14), box(-90, 10, 672, 720, 236, 270, GD, 4))
arm += [spin([(0, 0), (40, 8), (58, 34), (62, 70), (62, 130), (56, 160), (30, 182), (0, 186)], BLK, (180 + k * 150, 900, -300), (0, 1, 0), 26) for k in (0, 1)] + [oil([(180 + k * 150, 890, -300), (150 + k * 60, 820, -280), (-20, 860, -200 + k * 330)], 9, BLK) for k in (0, 1)]

fr = both_(side([(-560, 800), (-560, 1010), (-250, 1010), (-120, 930), (420, 900), (980, 900), (980, 780), (420, 770), (-60, 772), (-300, 760)], 196, 224, GD), *bolts([(x, y, 224) for x, y in ((-500, 870), (-500, 960), (-360, 880), (-360, 970), (520, 840), (620, 840), (860, 840), (940, 840))], (0, 0, 1), 12, 10))
fr += [box(-590, -556, 760, 1010, -230, 230, GD, 8), box(-540, -300, 950, 990, -200, 200, GD, 6), box(-60, 60, 780, 840, -200, 200, GD, 6), side([(-640, 720), (-640, 800), (-560, 830), (-560, 700)], -60, 60, GD), yd(20, 690, 850, STEEL, -612, 0, 16, 4)]

# ── 본네트: 뒤가 높고 앞으로 낮아지며, 코는 검은 그릴 ──
HX = [925, 700, 450, 200, -40, -260, -430, -550, -630, -668]
HT = [1742, 1728, 1700, 1660, 1606, 1540, 1476, 1420, 1366, 1318]
HB = [1300, 1270, 1210, 1120, 1040, 985, 960, 950, 952, 960]
HW = [404, 402, 398, 392, 384, 372, 358, 340, 312, 268]


def ring(i, g=0.0):
    t, b, w = HT[i] + g, HB[i], HW[i] + g
    h = t - b
    half = [(b, w * 0.95), (b + h * 0.30, w * 0.99), (b + h * 0.56, w), (b + h * 0.74, w * 0.965), (b + h * 0.865, w * 0.86), (b + h * 0.945, w * 0.66), (t - h * 0.012, w * 0.36), (t, w * 0.12)]
    return [(HX[i], y, z) for y, z in half] + [(HX[i], y, -z) for y, z in half[::-1]]


def at_x(x, k):
    """본네트 겉의 단면 점 k (0 아래 … 7 가운데 위)를 x에서."""
    i = min(max(sum(1 for q in HX if q > x) - 1, 0), len(HX) - 2)
    t = (HX[i] - x) / (HX[i] - HX[i + 1])
    a, b = np.array(ring(i)[int(k)]), np.array(ring(i + 1)[int(k)])
    c, d = np.array(ring(i)[min(int(k) + 1, 7)]), np.array(ring(i + 1)[min(int(k) + 1, 7)])
    f = k - int(k)
    return (a * (1 - t) + b * t) * (1 - f) + (c * (1 - t) + d * t) * f


def strip_on(x0, x1, k0, k1, color, off=3.0, n=12, m=3):
    """겉면을 따라 붙인 판: x0→x1, 단면 k0→k1 (끝에서 값이 다르면 (앞, 뒤))."""
    k0, k1 = (np.broadcast_to(np.asarray(k, float), 2) for k in (k0, k1))
    g = [[at_x(x, a + (b - a) * v) for v in np.linspace(0, 1, m + 1)] for x, a, b in zip(np.linspace(x0, x1, n + 1), np.linspace(*k0, n + 1), np.linspace(*k1, n + 1))]
    g = np.array(g)
    nrm = np.cross(np.gradient(g, axis=0), np.gradient(g, axis=1))
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    if (nrm[..., 2].mean() + nrm[..., 1].mean() * 0.4) < 0:
        nrm = -nrm
    r = surf(g + nrm * off, lambda i, j: color)
    if (r.n * nrm.reshape(-1, 3)).sum() < 0 if len(r.n) == nrm.size // 3 else r.n[:, 2].mean() < 0:
        r = Raw(r.p, -r.n, r.c, r.t[:, ::-1])
    return r


rows = [ring(i) for i in range(len(HX))]
hd = [hull(rows, lambda i, j: G)]
cen = np.array([-690, 1130, 0])
last = [np.array(p) for p in rows[-1]]
hd += [hull([[tuple(cen + (p - cen) * f + np.array((dx, 0, 0))) for p in last] for f, dx in ((1.0, 0), (0.95, -16), (0.86, -22), (0.80, -12))], lambda i, j: G if i < 2 else BLK), loft([[tuple(cen + (p - cen) * f + np.array((dx, 0, 0))) for p in last] for f, dx in ((0.81, -8), (0.80, -14))], Y.MESHB)]
hd += [bar((-700, y, -190), (-700, y, 190), 7, 10, COAT) for y in range(1000, 1290, 26)] + [bar((-704, 985, 0), (-704, 1290, 0), 30, 10, G)]
side_ = [strip_on(-520, -60, (0.35, 0.35), (2.2, 2.6), Y.MESHB, 3, 14, 6), strip_on(-10, 420, (0.2, 0.2), (1.7, 1.7), Y.MESHB, 3, 14, 5), strip_on(-560, 900, (2.72, 2.72), (2.92, 2.92), YEL, 4, 30, 1)]
side_ += [strip_on(x, x + 7, 0.35, 2.3, COAT, 5, 1, 6) for x in range(-490, -80, 46)] + [strip_on(x, x + 7, 0.2, 1.7, COAT, 5, 1, 5) for x in range(20, 400, 46)]
hd += both_(*side_)

fl = [box(990, 1640, 420, 800, 260, 660, BLK, 30), box(1060, 1560, 800, 850, 300, 620, BLK, 18), yd(54, 850, 880, BLK, 1010 + 70, 600, 22, 6), yd(46, 880, 906, YEL, 1010 + 70, 600, 20, 5), *[skinz([(x, 414), (x, 840)], 250, 666, IRON, 26) for x in (1120, 1480)]]

# ── 엔진: 초록 주물, 앞 냉각, 위 배기 후처리, 오른쪽 굴뚝 ──
E_ = {**CASTS, SILVER: (0.62, 0.65, 0.67)}
EN = {k: [tint(r, {**E_, (0.36, 0.38, 0.41): GD}) if k not in ("14", "15", "16", "19", "23", "24") else tint(r, {SILVER: (0.62, 0.65, 0.67)}) for r in v] for k, v in Y.en.items()}
eng = lambda *k: [r for i in k for r in EN[i]]
bit = lambda k, *i: [EN[k][n] for q in i for n in (range(*q) if isinstance(q, tuple) else (q,))]
CY, CYL = Y.CY, (132, 254, 376, 498)                      # 크랭크축 높이, 실린더 자리
P("e-block", "crank", *eng("9"), *[ringed(37, 4, BRASS, (x, CY, 0), (1, 0, 0), 22, 6) for x in (76, 193, 315, 437, 554)])
P("e-block", "piston", *eng("7", "8"))
P("e-block", "cam", *eng("6"))
P("e-block", "balancer", *eng("10"))
P("e-block", "pulley", *bit("24", 17, 18))
P("e-block", "block", *bit("1", (0, 23)), lid=True)
P("e-head", "cover", *bit("13", (0, 14)), lid=True)
P("e-head", "rocker", *eng("12"), *[yd(5, CY + 60, CY + 300, STEEL, x + k, 74, 8) for x in CYL for k in (-22, 22)])
P("e-head", "valve", *[g for x in CYL for k in (-22, 22) for g in (yd(4.5, CY + 190, CY + 330, SILVER, x + k, 34, 8), spin([(0, CY + 184), (19, CY + 184), (19, CY + 190), (5, CY + 206), (0, CY + 206)], SILVER, (x + k, 0, 34), (0, 1, 0), 18), coil((x + k, CY + 262, 34), (x + k, CY + 318, 34), 13, 2.4, 5, STEEL, 9, 4), yd(14, CY + 318, CY + 325, IRON, x + k, 34, 14))])
P("e-head", "head", *bit("11", (0, 15)))
P("e-gear", "lift", *bit("11", 15, 16, 17, 18))
P("e-gear", "house", *eng("4"))
P("e-gear", "wheel", *eng("2"))
P("e-gear", "plate", *eng("5"), squash(bit("1", 23)[0], 62, 70))
P("e-gear", "cover", *bit("1", (24, 40)), lid=True)
P("e-gear", "mount", *[tint(r, CASTS) for r in take("engblock_3")])
P("e-oil", "pan", eng("3")[0])
P("e-oil", "stick", tube([(430, 742, 140), (430, 900, 168), (440, 1110, 186)], 8, STEEL, 60, 10), ringed(15, 5, YEL, (440, 1128, 186), (0, 0, 1), 18, 6), yd(11, 1096, 1116, YEL, 440, 186, 12, 3), brk((430, 960, 150), 34, 40))
P("e-oil", "pump", *bit("5", 4), *eng("21"))
P("e-oil", "cooler", *bit("22", (0, 8), (11, 15)))
P("e-oil", "filter", *bit("22", 8, 9, 10))
P("e-oil", "fill", *bit("13", 14, 15))
P("e-oil", "vent", *bit("13", 16, 17))
P("e-water", "pump", *bit("23", 0), xd(16, -84, -40, STEEL, CY + 116, -66, 14, 3))
P("e-water", "pulley", *bit("23", 1))
P("e-water", "thermo", *bit("23", 2, 4))
P("e-water", "inlet", *bit("23", 3, 5, 6))
P("e-water", "belt", *bit("24", (13, 17), (19, 23)))
P("e-water", "heater", xd(24, 250, 330, STEEL, 860, 148, 18, 4), *plug((330, 860, 148), (1, 0, 0), 15), wire([(350, 860, 148), (430, 850, 190), (500, 900, 220), (520, 990, 210)], 6, BLK))
P("e-fuel", "pump", *eng("25"))
P("e-fuel", "inj", *eng("26", "27", "28"))
P("e-fuel", "filter", *eng("36"))
P("e-fuel", "line", *lines([(270, 1010, -330), (252, 1060, -260), (276, 1030, -170)], [(300, 1010, -430), (380, 1080, -330), (480, 1180, -190)], [(330, 990, -330), (420, 1010, -260), (470, 960, -190)], r=6))
P("e-air", "turbo", *eng("19"))
P("e-air", "exh", *eng("15", "16"))
P("e-air", "egr", *eng("18", "17"))
P("e-air", "intake", *eng("14"))
P("e-air", "dpf", *take("dpf_E7"))
P("e-elec", "starter", *eng("29"))
P("e-elec", "alt", *eng("30"))
P("e-elec", "harness", *eng("32"))
P("e-elec", "aid", *eng("31"), wire([(100, 1190, -165), (300, 1206, -176), (480, 1190, -165)], 5, BLK))
P("e-elec", "sensor", *eng("33"))
# 수리 키트: 기계에 자리가 없는 것은 그 묶음만 볼 때 나온다 (own)
GK = (0.30, 0.32, 0.35)
P("e-kit", "gasket", *[ringed(60, 5, GK, (CYL[i], CY + 209, 0), (0, 1, 0), 30, 8) for i in range(4)], *[box(72, 558, CY + 207, CY + 212, s * 124 - 8, s * 124 + 8, GK, 0) for s in (-1, 1)], *[box(x - 6, x + 6, CY + 207, CY + 212, -130, 130, GK, 0) for x in (76, 193, 315, 437, 554)])
kitbox = lambda x, z, w=150, d=110: [box(x - w, x + w, 0, 14, z - d, z + d, (0.62, 0.50, 0.34), 3), *[bar((x - w, 34, z + s * d), (x + w, 34, z + s * d), 8, 66, (0.66, 0.54, 0.37)) for s in (-1, 1)], *[bar((x + s * w, 34, z - d), (x + s * w, 34, z + d), 8, 66, (0.66, 0.54, 0.37)) for s in (-1, 1)]]
liner = lambda x, z, h=190: spin([(50, 0), (58, 0), (58, h - 14), (64, h - 14), (64, h), (50, h), (50, 0)], CASE, (x, 0, z), (0, 1, 0), 28)
pist = lambda x, z: [yd(49, 0, 74, SILVER, x, z, 28, 4), *[ringed(49, 2.2, IRON, (x, 62 - 10 * k, z), (0, 1, 0), 28, 5) for k in range(3)], zd(14, z - 52, z + 52, STEEL, x, 26, 14, 3)]
P("e-kit", "piston", liner(0, 420), *pist(150, 420), own=True)
P("e-kit", "bearing", *[spin([(34, 0), (39, 0), (39, 26), (34, 26), (34, 0)], BRASS, (x, 0, z), (0, 1, 0), 24) for x in (330, 430) for z in (380, 470)], *[ringed(44, 4, STEEL, (520, 6, 425), (0, 1, 0), 24, 6)], own=True)
P("e-kit", "bolt", *[g for i in range(6) for g in (yd(7, 0, 110, STEEL, 640 + (i % 3) * 44, 385 + (i // 3) * 60, 10), yd(13, 110, 122, STEEL, 640 + (i % 3) * 44, 385 + (i // 3) * 60, 6))], own=True)
P("e-kit", "pump", *[r.move(-170, -800, 860) for r in eng("25")], *[r.move(-160, -700, 960) for r in bit("22", 9)][:0], *[g for i in range(3) for g in (yd(11, 0, 80, STEEL, 230 + i * 40, 620, 12, 3), yd(14, 80, 100, BLK, 230 + i * 40, 620, 12, 3))], own=True)
P("e-kit", "engine", *[r.move(0, -700, -760) for r in (*bit("1", 0, 1, 2, 23), *bit("3", 0))], own=True)
P("e-kit", "all", *kitbox(430, 640), *[r.move(300, 14, 220) for r in (liner(60, 420, 120), *pist(180, 420))], own=True)
P("e-kit", "paint", yd(62, 0, 140, G, 700, 640, 30, 4), yd(65, 132, 144, STEEL, 700, 640, 30, 3), yd(50, 144, 147, GREY, 700, 640, 26, 1), sweep([(700, 124, 575), (700, 210, 605), (700, 212, 675), (700, 124, 705)], 3, STEEL, 6), own=True)

# ── 흡배기 · 연료 · 냉각 ──
P("ea-cool", "rad", *take("radiator_2"))
P("ea-cool", "fan", *[tint(r, {TINE: BLK}) for r in bit("24", (0, 13))], xd(24, -178, -140, STEEL, CY + 165, 50, 16, 4))
P("ea-cool", "belt", *bit("24", 23))
P("ea-cool", "screen", *take("radiator_19"), flat([(-300, -300), (-300, 300), (-296, 300), (-296, -300)], 860, 1410, Y.MESHB))
P("ea-cool", "cac", box(-352, -322, 1150, 1330, -250, 250, SILVER, 4), *[box(-356, -318, 1140, 1340, s * 268 - 20, s * 268 + 20, CASE, 5) for s in (-1, 1)], *[tube([(-340, 1250, s * 290), (-300, 1260, s * 320), (-120, 1240, s * 318), (60, 1200, s * 262)], 26, BLK, 60, 14) for s in (-1, 1)])
P("ea-cool", "oil", *take("oilcooler_198"))
P("ea-cool", "oilline", *take("oilcooler_199"))
P("ea-cool", "vent", hos([(430, 1284, -110), (470, 1250, -214), (470, 980, -238), (450, 760, -226)], 13), ringed(15, 3, STEEL, (440, 1280, -130), (0.4, -0.3, -1), 16, 5))
P("ea-cool", "duct", hos([(150, 1330, 262), (60, 1396, 270), (-120, 1400, 250), (-250, 1360, 180)], 34, BLK), *[ringed(37, 4, STEEL, p, (1, -0.2, 0.1), 22, 5) for p in ((120, 1356, 266), (-200, 1384, 214))])
P("ea-cool", "ac", *[hos([(540, 1110 + k * 34, 150 + k * 14), (680, 1130 + k * 34, 190), (840, 1120 + k * 34, 200), (980, 1150 + k * 34, 190)], 12) for k in (0, 1)])
P("ea-cool", "mount", *brk((120, 1000, 240), 90, 90, 70), *brk((40, 1010, -240), 80, 80, 60))
P("ea-ac", "comp", *comp("condenser_325", 0, 1, 2, 3, 4))
P("ea-ac", "cond", *comp("condenser_320", *range(10)))
P("ea-ac", "line", *comp("condenser_320", 10, 11, 12, 13))
P("ea-ac", "screen", box(-384, -378, 870, 1120, -270, 270, Y.MESHB, 0), *[bar((-381, y, -276), (-381, y, 276), 12, 10, BLK) for y in (870, 1120)], *[bar((-381, 870, z), (-381, 1120, z), 12, 10, BLK) for z in (-276, 276)])
P("ea-ac", "sensor", *sens((-330, 1108, 300), (0, 1, 0)))
P("ea-air", "cleaner", *comp("aircleaner_20", 0, 1, 2, 3, 4))
P("ea-air", "hose", *comp("aircleaner_20", 5, 6))
P("ea-air", "muffler", *clip("stack_7", lambda c: c[:, 1] > 1600))
P("ea-air", "guard", *[ringed(76, 5, BLK, (779, y, -616), (0, 1, 0), 30, 6) for y in (1700, 1900, 2100, 2300)], *[yd(4, 1690, 2310, BLK, 779 + 76 * cos(t), -616 + 76 * sin(t), 6) for t in np.arange(8) * pi / 4])
P("ea-air", "after", *[r.move(-40, 260, 0) for r in comp("dpf_E7", 0)], own=True)
P("ea-air", "heater", *heatr((560, 1010, -290)))
P("ea-exh", "scr", *take("scr_E24", "scr_9"))
P("ea-exh", "def", *take("def_17", "def_18", d=(-20, 0, 6)))
P("ea-exh", "pipe", *clip("stack_7", lambda c: c[:, 1] <= 1600), tube([(640, 1290, 60), (760, 1330, 40), (779, 1330, -300), (779, 1330, -616), (779, 1500, -616)], 40, SILVER, 90, 18), *[ringed(43, 5, STEEL, p, a, 24, 6) for p, a in (((779, 1330, -200), (0, 0, 1)), ((779, 1470, -616), (0, 1, 0)))])
P("ea-fuel", "tank", fl[0], fl[1])
P("ea-fuel", "cap", fl[2], fl[3], zd(6, 560, 640, BLK, 1080, 908, 8))
P("ea-fuel", "mount", *fl[4:], *[bar((x, 426, 240), (x, 426, 660), 60, 12, IRON) for x in (1120, 1480)])
P("ea-fuel", "guard", box(980, 1650, 396, 412, 250, 670, BLK, 6), *[bar((x, 390, 270), (x, 390, 650), 24, 14, COAT) for x in (1050, 1200, 1350, 1500, 1600)])
P("ea-fuel", "pump", *take("fuel_14"), *comp("fuelsys_E16", 0, 1, 2, 3))
P("ea-fuel", "line", *take("fuel_16"), *comp("fuelsys_E16", *range(4, 13)))
P("ea-fuel", "cooler", *take("fuelcooler_15"))
P("ea-fuel", "heater", *heatr((760, 860, -330)))
P("ea-cold", "aid", box(210, 330, 900, 980, -236, -170, SILVER, 8), *[bar((222 + k * 16, 906, -168), (222 + k * 16, 974, -168), 4, 5, (0.80, 0.42, 0.15)) for k in range(7)], *plug((330, 940, -205), (1, 0, 0), 14))
P("ea-cold", "water", xd(26, 420, 500, STEEL, 830, 150, 18, 4), wire([(500, 830, 150), (640, 850, 260), (820, 900, 330)], 7, BLK), *plug((820, 900, 330), (1, 0.2, 0.3), 24))
P("ea-cold", "fuel", *heatr((500, 990, -330)))
P("ea-cold", "harness", *loomp([(330, 940, -200), (520, 900, -290), (820, 960, -330), (980, 900, -360)], 7, 22))
P("ea-throttle", "foot", *take("accel_6"))
P("ea-throttle", "hand", *take("accel_5"))

# ── 전장 ──
P("el-batt", "batt", *[tint(r, {COAT: GD}) for r in comp("battery_211", 0, 1, 5, 6)])
P("el-batt", "mount", *comp("battery_211", 2, 3, 4), *[bar((x, 930, -720), (x, 660, -720), 10, 8, STEEL) for x in (612, 902)])
P("el-batt", "cable", *comp("battery_211", 7, 8, 9))
P("el-batt", "fuse", *take("battery_r203"), *[box(806 + i * 26, 824 + i * 26, 866, 886, -690 + (i % 2) * 40, -664 + (i % 2) * 40, c, 2) for i, c in enumerate((RED, YEL, BLUE, RED))])
P("el-batt", "alt", *grow(eng("30"), 1.02))
P("el-batt", "belt", *grow(bit("24", 23), 1.02))
P("el-batt", "starter", *grow(eng("29"), 1.02))
P("el-batt", "horn", *take("horn_232"))
P("el-batt", "sensor", *sens((560, 990, -260), (0, 0.4, -1)), *cbox(520, 600, 1010, 1040, -330, -260))
hl = [strip_on(-664, -430, (3.0, 3.1), (4.6, 4.0), LAMP, 7, 8, 4), strip_on(-664, -420, (2.94, 3.02), (3.0, 3.1), BLK, 8, 8, 1), strip_on(-664, -420, (4.6, 4.0), (4.68, 4.08), BLK, 8, 8, 1)]
wl = lambda x, y, z, s: [box(x - 26, x + 26, y - 46, y + 46, z - 62, z + 62, BLK, 12), box(*((x - 34, x - 26) if s < 0 else (x + 26, x + 34)), y - 36, y + 36, z - 52, z + 52, LAMP, 3)]
twin("el-lamp", "head", *hl)
twin("el-lamp", "work", *wl(1150, 2630, 470, -1), *wl(1140, 2630, 320, -1), *wl(2790, 2630, 480, 1), *[r for r in take("lamp_338")[:1]])
twin("el-lamp", "turn", box(1010, 1052, 1500, 1690, 800, 870, AMBER, 14), box(1010, 1052, 1390, 1500, 800, 870, LAMP, 12), bar((1040, 1560, 800), (1050, 1540, 640), 34, 14, BLK))
twin("el-lamp", "tail", box(2990, 3012, 1420, 1500, 720, 860, RED, 6), box(2990, 3008, 1360, 1412, 720, 860, AMBER, 6))
twin("el-lamp", "wide", box(2850, 2874, 2330, 2520, 720, 880, (0.90, 0.905, 0.90), 6), *[planar([(-80, -92 + k * 52), (80, -52 + k * 52), (80, -32 + k * 52), (-80, -72 + k * 52)], (2875, 2430, 800), (0, 0, 1), (0, 1, 0), 3, RED) for k in range(3)], bar((2860, 2420, 720), (2830, 2420, 650), 24, 14, BLK), own=True)
P("el-lamp", "beacon", yd(44, 2800, 2900, AMBER, 2640, -470, 24, 14), yd(48, 2770, 2800, BLK, 2640, -470, 24, 4))
P("el-lamp", "socket", *take("outlet_213"), xd(34, 2720, 2760, BLK, 1010, -210, 22, 6), xd(28, 2760, 2768, GREY, 1010, -210, 20, 2))
P("el-lamp", "alarm", *take("horn_233"))
P("el-lamp", "step", box(1180, 1236, 980, 1010, 640, 690, BLK, 5), box(1188, 1228, 972, 980, 648, 684, LAMP, 2))
P("el-lamp", "switch", *rock((1240, 1660, 210), (0, 0, 1), (-0.5, 0.86, 0)))
P("el-lamp", "wire", *loomp([(1120, 2560, 500), (1400, 2570, 560), (2000, 2570, 570), (2700, 2560, 520)], 8, 15), *loomp([(1120, 2560, -500), (1400, 2570, -560), (2000, 2570, -570), (2700, 2560, -520)], 8, 15))
P("el-lamp", "decal", *card((430, 1560, 420), (1, 0, 0), (0, 1, 0), 120, 40), own=True)
gp = [spin([(0, 0), (120, 0), (150, 12), (156, 40), (140, 84), (96, 116), (40, 130), (0, 132)], YEL, (1310, 2850, 0), (0, 1, 0), 38, True), box(1210, 1410, 2800, 2850, -90, 90, BLK, 10)]
P("el-gps", "recv", *gp)
P("el-gps", "screen", *take("meter_231", "meter_332"))
P("el-gps", "link", *cbox(2130, 2250, 2470, 2510, 240, 360, BLK), yd(5, 2510, 2620, BLK, 2190, 300, 8))
P("el-gps", "wire", *loomp([(1310, 2800, 60), (1260, 2600, 200), (1160, 2200, 560), (1200, 1500, 560), (1500, 1300, 420)], 8, 16))
P("el-gps", "cup", spin([(30, 1500), (40, 1500), (46, 1610), (52, 1610), (52, 1616), (42, 1616), (34, 1506), (30, 1506)], BLK, (1560, 0, -470), (0, 1, 0), 26), bar((1560, 1540, -470), (1560, 1540, -560), 30, 12, BLK))
P("el-ecu", "unit", *take("ecu_E19", "ecu_E20", "ecu_E21", "ecu_E22", "control_201", "control_202", "control_203"))
P("el-ecu", "fuse", *fuses((2250, 1330, 240)))
P("el-ecu", "conn", *[g for i, (c, k) in enumerate(((BLK, 34), (GREY, 26), (BLK, 20), ((0.55, 0.57, 0.6), 16))) for g in plug((2060 + i * 90, 1330, 60 + (i % 2) * 70), (0, 1, 0.3), k, c)], own=True)
P("el-ecu", "link", *cbox(1960, 2080, 2470, 2510, 240, 350, BLK), own=True)
P("el-ecu", "wire", *loomp([(-430, 880, 230), (-420, 830, 300), (-200, 820, 320), (100, 860, 310)], 9, 18))
P("el-ecu", "mount", *brk((2180, 1230, -330), 120, 70, 90))
P("el-ecu", "hood", strip_on(200, 480, (1.0, 1.0), (2.6, 2.6), G, 24, 8, 4), own=True)
P("el-wire", "engine", *take("harness_205"))
P("el-wire", "trans", *take("harness_207", "harness_208"))
P("el-wire", "cab", *take("harness_212"))
P("el-wire", "wire", *take("harness_209", "harness_210"))
P("el-wire", "socket", *take("outlet_342", "outlet_343"))
P("el-wire", "fuse", *fuses((2080, 1290, 300)))
P("el-wire", "recv", *[tint(r, {}) for r in take("meter_339", "meter_340")])
P("el-wire", "radar", box(1440, 1540, 380, 450, -330, -250, BLK, 10), planar([(-40, -34), (40, -34), (40, 34), (-40, 34)], (1546, 398, -290), (0, 0, 1), (0.6, -0.8, 0), 8, GREY), *brk((1490, 470, -290), 80, 60, 60))
P("el-wire", "alarm", *sound((2560, 1180, -330)))
twin("el-wire", "remote", box(2950, 3040, 1520, 1620, 766, 790, BLK, 6), *[zd(13, 788, 798, c, 2995, 1545 + k * 48, 14, 2) for k, c in ((0, YEL), (1, YEL))])
P("el-wire", "switch", *take("switch_214", "switch_219"), *rock((1980, 1720, -430), (1, 0, 0), (0, 0.3, 1), 3))
P("el-wire", "mount", *brk((2420, 1220, 330), 110, 70, 80), *cap_((2420, 1240, 430), (0, 1, 0), 24, BLK))

# ── 미션: 앞쪽이 파워쿼드(유성기어와 클러치), 뒤쪽이 레인지. 축은 y 683 높이 ──
MY = 683
planets = lambda x, r=96, w=40, y=MY: [gear(x, y, 0, r * 0.42, w, GEAR), *[g for t in np.arange(3) * 2 * pi / 3 + 0.5 for g in (gear(x, y + r * 0.66 * cos(t), r * 0.66 * sin(t), r * 0.27, w, GEAR), xd(r * 0.09, x - w * 0.7, x + w * 0.7, STEEL, y + r * 0.66 * cos(t), r * 0.66 * sin(t), 10))], spin([(r * 0.95, x - w / 2), (r * 1.1, x - w / 2), (r * 1.1, x + w / 2), (r * 0.95, x + w / 2), (r * 0.95, x - w / 2)], IRON, (0, y, 0), (1, 0, 0), 36)]
P("dt-pq", "house", *[tint(r, CASTS) for r in take("fhousing_74", "mcase_82", "mcase_84")], lid=True)
P("dt-pq", "front", front(gon((0, MY), 214, 26), 1246, 1262, SILVER), *bolts(circle((1246, MY, 0), 196, 10, "x"), (-1, 0, 0), 8, 7), *[g for i in range(4) for g in sol((1240, 760 - i * 44, -120), (-1, 0, 0), 14, 46)], box(1206, 1246, 600, 790, -150, -92, VC, 5))
P("dt-pq", "direct", *pack(1290, 1350, MY, 0, 128, 5))
P("dt-pq", "input", xd(26, 1180, 1420, STEEL, MY, 0, 18, 3), gear(1372, MY, 0, 52, 26), bearing(1398, MY, 0, 50))
P("dt-pq", "planet", *planets(1450), *planets(1590, 88))
P("dt-pq", "pbrake", *[r.move(0, 0, 0) for r in pack(1492, 1548, MY, 0, 158, 5)])
P("dt-pq", "clutch", *pack(1640, 1716, MY, 0, 124, 6))
P("dt-pq", "output", xd(24, 1420, 1840, STEEL, MY, 0, 18, 3), bearing(1752, MY, 0, 54), gear(1786, MY, 0, 70, 26))
P("dt-pq", "pinion", *shaft(560, 40, 1830, 2210, 26, [(1870, 74, 34)]), spin([(20, 2212), (62, 2212), (44, 2262), (20, 2262), (20, 2212)], GEAR, (0, 560, 40), (1, 0, 0), 24))
P("dt-pq", "ujoint", *ujoint((640, CY, 0), (1180, MY + 40, 0)))
P("dt-pq", "pump", *gpump((1300, 540, 120)))
P("dt-pq", "filter", *canister((1500, 470, 330), 52, 210, YEL, (1, 0, 0)), tube([(1500, 470, 330), (1420, 480, 300), (1380, 520, 200)], 20, BLK, 50, 12))
P("dt-pq", "park", *parkset(1760, 590, 130), wire([(1770, 640, 180), (1700, 860, 280), (1660, 1000, 330)], 8, BLK))
P("dt-pq", "shift", *fork(1880, 760, 90), rod((1700, 830, 90), (2040, 830, 90), 11, STEEL), box(1700, 1860, 914, 940, 30, 190, SILVER, 6))
P("dt-pq", "creeper", *shaft(560, -110, 1850, 2010, 20, [(1890, 48, 24), (1960, 64, 24)]))
P("dt-pq", "sensor", *sens((1650, 900, -60), (0, 1, 0)), *sens((1800, 680, 256), (0, 0, 1)))
P("dt-pq", "oil", *lines([(1300, 560, 150), (1380, 500, 230), (1560, 500, 256), (1760, 560, 262)], [(1280, 800, 170), (1400, 900, 230), (1600, 916, 150)], r=11))
P("dt-pq", "guard", box(1280, 1780, 412, 420, -200, 200, BLK, 4), *[bar((x, 416, -200), (x, 416, 200), 30, 16, BLK) for x in (1330, 1530, 1730)])
P("dt-range", "house", *[tint(r, CASTS) for r in take("mcase_81", "mcase_85")], lid=True)
P("dt-range", "shaft", *shaft(700, -90, 1840, 2230, 24, [(1890, 78, 30), (1960, 60, 30), (2040, 90, 30), (2140, 50, 30)]), *shaft(570, -100, 1840, 2230, 24, [(1890, 58, 30), (1960, 78, 30), (2040, 48, 30), (2140, 86, 30)]))
P("dt-range", "pinion", *shaft(598, 60, 1830, 2220, 28, [(1880, 84, 34), (2050, 66, 30)]), spin([(22, 2222), (70, 2222), (50, 2276), (22, 2276), (22, 2222)], GEAR, (0, 598, 60), (1, 0, 0), 24))
P("dt-range", "shift", *fork(1930, 730, -90), *fork(2090, 730, -90), rod((1840, 840, -90), (2240, 840, -90), 12, STEEL), rod((1840, 866, -50), (2240, 866, -50), 12, STEEL))
P("dt-range", "park", *parkset(2170, 640, 60), rod((2190, 700, 60), (2190, 930, 60), 9, STEEL))
P("dt-range", "sensor", *sens((2060, 780, 240), (0, 0.3, 1)), *sens((1960, 990, 90), (0, 1, 0)))
P("dt-gear", "clutch", *take("damper_76", "damper_77"), spin([(60, 560), (150, 548), (166, 560), (166, 584), (60, 588)], IRON, (0, CY, 0), (1, 0, 0), 32))
P("dt-gear", "ujoint", *take("damper_78", "input_79"))
P("dt-gear", "shaft", *take("input_89", "input_90", "clutch_93", "clutch_95", "reduce_97", "reduce_98", "reduce_99"))
P("dt-gear", "shift", *take("reduce_108"), *fork(1980, 800, 96), *fork(2120, 800, 96), rod((1840, 870, 96), (2240, 870, 96), 12, STEEL))
P("dt-gear", "pump", *gpump((1330, 520, -140)))
P("dt-gear", "filter", *canister((1520, 470, -330), 50, 200, YEL, (1, 0, 0)), tube([(1520, 470, -330), (1440, 480, -300), (1390, 510, -180)], 18, BLK, 50, 12))
P("dt-gear", "house", *[tint(r, CASTS) for r in take("dframe_139")][:0], front(gon((0, MY), 226, 26), 1806, 1822, GD), *bolts(circle((1822, MY, 0), 206, 12, "x"), (1, 0, 0), 8, 7))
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
P("dt-ivt", "filter", *canister((1560, 480, 340), 54, 220, YEL, (1, 0, 0)))
P("dt-ivt", "ctrl", *cbox(1500, 1640, 930, 975, -120, 20), *sens((1720, 880, 240), (0, 0.3, 1)))
P("dt-ivt", "park", *parkset(1790, 600, -150), *cables((1800, 700, -180), (1820, 1010, -330)))
P("dt-ivt", "oil", *lines([(1320, 600, -170), (1480, 520, -240), (1760, 560, -250)], r=11))
P("dt-ivt", "whole", loft([sect(1300, 200, 480, 890), sect(1500, 214, 460, 900), sect(1780, 220, 460, 905)], GD), rib(1310, 206, 476, 894), rib(1770, 222, 458, 907), lid=True)
P("dt-ivt", "guard", box(1300, 1780, 424, 432, -190, 190, BLK, 4))
P("dt-opt", "house", loft([sect(1690, 226, 446, 908), sect(1806, 232, 440, 910)], GD), rib(1698, 228, 444, 910), rib(1798, 234, 440, 912), lid=True)
P("dt-opt", "creeper", *take("reduce_m78"), *planets(1720, 80, 34))
P("dt-opt", "shaft", *shaft(560, 90, 1680, 1880, 24, [(1720, 70, 28), (1780, 50, 28), (1840, 82, 28)]))
P("dt-opt", "ujoint", *ujoint((1180, CY - 10, 0), (1680, MY + 30, 0)))
P("dt-opt", "clutch", *pack(1590, 1660, MY + 20, 0, 134, 6))
P("dt-opt", "shift", *take("reduce_m84"), *fork(1760, 720, 110))
P("dt-opt", "pump", *gpump((1650, 500, -150)), *canister((1660, 480, -320), 44, 150, YEL, (1, 0, 0)))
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
P("dt-oil", "suction", tube([(2090, 600, -350), (1900, 560, -330), (1600, 540, -300), (1300, 700, -270), (980, 960, -130)], 26, BLK, 90, 14), *[ringed(29, 4, STEEL, p, a, 22, 5) for p, a in (((1960, 575, -336), (1, 0.2, 0)), ((1040, 910, -162), (1, -0.8, -0.4)))], *take("filter_192"))
P("dt-oil", "gauge", *sight((2726, 700, 60)), *cap_((2100, 1000, -60), (0, 1, 0), 30, YEL), tube([(2100, 900, -60), (2100, 1000, -60)], 18, STEEL, 0, 12))
P("dt-oil", "valve", *valve(1900, 2120, 800, 880, 270, 1, 3))
P("dt-wire", "harness", *loomp([(1330, 800, 300), (1500, 860, 320), (1760, 850, 300), (1960, 880, 260), (2200, 900, 240)], 11, 18), *[wire([(x, 850, 310), (x + 10, 800, 306), (x + 10, 770, 290)], 6) for x in (1520, 1640, 1900, 2060)])
P("dt-wire", "plug", *plug((2230, 910, 246), (1, 0.3, 0), 26), *brk((2230, 890, 210), 60, 50, 50))
P("dt-wire", "adapter", *plug((1300, 780, 300), (-1, -0.2, 0), 26), wire([(1290, 780, 300), (1200, 800, 330), (1150, 860, 330)], 8), *plug((1150, 860, 330), (-0.3, 1, 0), 22))

# ── 뒤차축 ──
P("ra-axle", "axle", *[tint(r, CASTS) for r in take("rhousing_127")], lid=True)
P("ra-axle", "axle", *take("final_137"))
P("ra-axle", "final", *take("final_135"), *take("final_133"))
P("ra-axle", "boot", *both_(spin([(96, 676), (128, 676), (136, 690), (128, 700), (136, 712), (126, 724), (96, 726), (96, 676)], BLK, (2400, 736, 0), (0, 0, 1), 30)))
P("ra-axle", "oil", *both_(*lines([(2250, 900, 240), (2290, 960, 330), (2380, 930, 460), (2400, 900, 520)], r=8), *cap_((2470, 890, 430), (0, 1, 0), 20, BLK)))
P("ra-axle", "mount", *both_(*bolts(circle((2400, 740, 234), 190, 10), (0, 0, -1), 13, 12, STEEL), *[bar((2400 + 190 * cos(t), 740 + 190 * sin(t), 226), (2400 + 190 * cos(t), 740 + 190 * sin(t), 300), 10, 10, STEEL) for t in np.arange(10) * pi / 5]))
P("ra-diff", "gear", *take("rdiff_124", "rdiff_125"))
P("ra-diff", "house", *take("rdiff_126"), *[tint(r, CASTS) for r in ()])
P("ra-diff", "lock", *take("rlock_131"), *sol((2300, 830, -196), (0, 1, 0), 18, 58), spin([(60, -128), (96, -128), (96, -108), (60, -108), (60, -128)], GEAR, (2400, 680, 0), (0, 0, 1), 28))
P("ra-diff", "oil", *lines([(2240, 850, -150), (2200, 760, -210), (2260, 620, -214), (2380, 560, -190)], [(2560, 830, 150), (2600, 720, 180), (2560, 600, 170)], r=8))
P("ra-diff", "baffle", shell([(2220, 560), (2280, 478), (2400, 456), (2520, 478), (2580, 560)], -60, 110, SILVER, 5))
P("ra-diff", "sensor", *sens((2600, 640, 60), (1, 0, 0), 13))
P("ra-brake", "disk", *take("brake_164"))
P("ra-brake", "valve", box(2180, 2300, 862, 912, 80, 180, VC, 6), *[xd(15, 2150, 2180, STEEL, 886, z, 14, 3) for z in (104, 154)])
P("ra-brake", "pedal", *take("pedal_167"))
P("ra-brake", "line", *take("brake_166"), *lines([(1090, 1150, 200), (1200, 1000, 300), (1700, 930, 300), (2150, 890, 120)], r=6))
P("ra-brake", "bleed", *[g for z in (232, -232) for g in (yd(6, 900, 940, STEEL, 2420, z, 8), yd(9, 936, 950, BLK, 2420, z, 10))], *lines([(2420, 905, 232), (2350, 940, 180), (2300, 905, 140)], r=5))
P("ra-hand", "lever", *take("parking_170", "parking_171", "parking_172"))
P("ra-hand", "disk", *pack(2110, 2160, 780, 150, 74, 4))
P("ra-hand", "line", *fitset((2140, 900, 190)))

# ── 앞차축 ──
f_ = lambda *n: [tint(r, CASTS) for r in take(*n)]
P("fa-axle", "case", *f_("faxle_47"))
P("fa-axle", "knuckle", *f_("king_32", "fcase_60"))
P("fa-axle", "planet", *f_("fcase_53"), *both_(*[r.turn((0, 1, 0), -90).move(-2 * 0, 0, 0) for r in ()], *[g for t in np.arange(3) * 2 * pi / 3 for g in (sprocket(26, 26, GEAR, (52 * cos(t), 534 + 52 * sin(t), 772), 13, (0, 0, 1), 8),)], sprocket(24, 30, GEAR, (0, 534, 772), 12, (0, 0, 1), 8)))
P("fa-axle", "diff", *f_("fdiff_38"))
P("fa-axle", "flange", *take("fdiff_40"), xd(26, 190, 270, STEEL, 612, 60, 18, 3), xd(62, 262, 276, IRON, 612, 60, 26, 3), *bolts(circle((276, 612, 60), 46, 4, "x"), (1, 0, 0), 9, 10))
P("fa-axle", "joint", *take("fshaft_45"), *both_(*[g for z in (540, 590) for g in (box(-34, 34, 578, 646, z - 14, z + 14, IRON, 8), rod((-44, 612, z), (44, 612, z), 11, STEEL), rod((0, 568, z), (0, 656, z), 11, STEEL))]))
P("fa-axle", "tie", *[tint(r, {COAT: BLK}) for r in take("tierod_36")])
P("fa-axle", "cyl", *[tint(r, {COAT: BLK}) for r in take("pst_65")])
P("fa-axle", "brake", *lines([(80, 700, -120), (60, 730, -300), (20, 720, -470), (20, 640, -560)], [(80, 700, 120), (60, 730, 300), (20, 720, 470), (20, 640, 560)], r=6))
P("fa-axle", "stop", *both_(box(-70, -30, 640, 700, 470, 520, IRON, 5), yd(13, 700, 730, STEEL, -50, 495, 6)))
P("fa-axle", "guard", *both_(spin([(60, 512), (108, 512), (112, 524), (108, 536), (60, 536), (60, 512)], BLK, (0, 612, 0), (0, 0, 1), 28)), *sens((40, 800, -620), (0, 1, 0)), box(-40, 60, 786, 800, -690, -560, BLK, 4))
P("fa-axle", "susp", *f_("faxle_27", "faxle_30"))
P("fa-shaft", "shaft", *take("prop_42"))
P("fa-shaft", "guard", *[tint(r, {COAT: BLK}) for r in take("prop_55")])
P("fa-shaft", "susp", *brk((1360, 600, 60), 110, 90, 110, GD), bearing(1400, 566, 60, 58, 34))
P("fa-shaft", "lever", *lever((1900, 1230, 330), RED))
P("fa-steer", "wheel", *take("steer_64"))
P("fa-steer", "column", *take("steer_62", "steer_63"))
P("fa-steer", "unit", *take("pstvalve_67", "pstvalve_68"))
P("fa-steer", "line", *[tint(r, {COAT: BLK}) for r in take("pst_71")])
P("fa-steer", "cyl", *[tint(r, {COAT: BLK}) for r in grow(take("pst_65"), 1.02)])
P("fa-steer", "brake", *lines([(1110, 1100, -120), (1180, 960, -220), (1500, 900, -290), (2000, 900, -290), (2200, 880, -240)], r=6))
P("fa-steer", "harness", *loomp([(1080, 1230, 90), (1000, 1260, 150), (960, 1100, 230)], 8, 18))
P("fa-steer", "mount", *brk((1000, 1130, 130), 80, 90, 70))
P("fa-tls", "arm", *arm[:5])
P("fa-tls", "cyl", *arm[5:11])
P("fa-tls", "acc", *arm[11:13])
P("fa-tls", "line", *arm[13:15])
P("fa-tls", "valve", *valve(420, 580, 800, 870, -300, -1, 2))
P("fa-tls", "sensor", *sens((420, 760, 150), (0, 0.5, 1)), rod((440, 760, 220), (440, 650, 150), 5, STEEL))
P("fa-tls", "mount", *brk((700, 800, -230), 100, 80, 60, GD))

# ── 유압 ──
P("hy-pump", "pump", *[tint(r, {COAT: BLK, CASE: IRON}) for r in comp("hydpump_173", 0, 1)])
P("hy-pump", "drive", xd(20, 640, 770, STEEL, 1010, 56, 16, 3), gear(690, 1010, 56, 62, 24), xd(44, 740, 764, IRON, 1010, 56, 22, 3))
P("hy-pump", "line", *comp("hydpump_173", 2, 3), *[tint(r, {COAT: BLK}) for r in take("filter_190")])
P("hy-pump", "charge", *gpump((1330, 760, -290)))
P("hy-pump", "filter", *canister((1420, 690, -340), 50, 200, YEL, (1, 0, 0)), box(1370, 1420, 640, 750, -390, -290, VC, 8))
P("hy-pump", "tank", box(1010, 1500, 880, 1000, -300, -110, BLK, 24), yd(30, 1000, 1030, BLK, 1100, -200, 20, 4), *[bar((x, 876, -300), (x, 876, -110), 26, 10, COAT) for x in (1090, 1420)])
P("hy-pump", "cooler", *lines([(-290, 1120, 200), (-200, 1060, 300), (200, 960, 330), (700, 900, 320), (1100, 860, 300)], r=13))
P("hy-pump", "acc", *acc((1560, 880, -330)))
P("hy-pump", "mount", *brk((1560, 860, -250), 110, 90, 70))
SV = 2700
CC = [(0.16, 0.42, 0.72), (0.86, 0.2, 0.14), (0.95, 0.72, 0.08), (0.2, 0.55, 0.24), (0.55, 0.57, 0.6)]
P("hy-scv", "valve", *[g for i in range(5) for g in (box(SV, SV + 150, 1080, 1262, -150 + i * 62, -96 + i * 62, VC, 5), yd(13, 1262, 1290, STEEL, SV + 44, -123 + i * 62, 12, 3), xd(20, SV - 60, SV, BLK, 1220, -123 + i * 62, 16, 4))])
P("hy-scv", "coupler", *[g for i in range(5) for y in (1118, 1204) for g in (xd(18, SV + 150, SV + 180, STEEL, y, -123 + i * 62, 14, 3), xd(23, SV + 176, SV + 214, STEEL, y, -123 + i * 62, 18, 4))])
P("hy-scv", "dust", *[xd(27, SV + 216, SV + 236, CC[i], y, -123 + i * 62, 18, 4) for i in range(5) for y in (1118, 1204)])
P("hy-scv", "end", box(SV + 6, SV + 144, 1090, 1250, -184, -152, VC, 5), *bolts([(SV + 30 + k * 45, y, -184) for k in range(3) for y in (1108, 1232)], (0, 0, -1), 8, 7))
P("hy-scv", "inlet", box(SV + 6, SV + 144, 1090, 1250, 160, 214, VC, 5), *[zd(17, 214, 246, STEEL, SV + 50 + k * 60, 1170, 14, 3) for k in (0, 1)])
P("hy-scv", "rock", box(SV + 6, SV + 144, 1090, 1262, 222, 276, VC, 5), *sol((SV + 74, 1262, 249), (0, 1, 0), 18, 56))
P("hy-scv", "motor", *[g for i in range(5) for g in (box(SV - 116, SV - 60, 1194, 1248, -146 + i * 62, -100 + i * 62, BLK, 5),)])
P("hy-scv", "pb", *lines([(SV + 60, 1090, 236), (SV + 80, 1030, 280), (SV + 200, 1010, 300)], r=13), xd(28, SV + 196, SV + 250, STEEL, 1010, 300, 20, 5), xd(32, SV + 246, SV + 268, (0.86, 0.2, 0.14), 1010, 300, 20, 5))
P("hy-scv", "drain", box(SV + 160, SV + 230, 1024, 1062, -170, 180, BLK, 8), yd(34, 940, 1024, (0.86, 0.88, 0.86), SV + 196, 120, 22, 5), oil([(SV + 170, 1040, -160), (SV + 120, 960, -200), (SV + 130, 860, -190)], 8, BLK))
P("hy-scv", "line", *lines([(SV + 40, 1080, -100), (SV - 60, 1010, -160), (2500, 960, -290), (2100, 900, -300)], [(SV + 80, 1080, 60), (SV - 40, 980, 160), (2560, 900, 250)], r=11))
P("hy-scv", "mount", side([(2620, 1066), (2860, 1066), (2860, 1080), (2620, 1080)], -166, 178, BLK), *[bar((2640, 960, z), (SV + 10, 1072, z), 14, 40, BLK) for z in (-130, 140)])
P("hy-scv", "lever", *levers((2010, 1250, -430)), *[wire([(2010 + k * 8, 1240, -430 + k * 40), (2200, 1130, -360 + k * 30), (2480, 1180, -200 + k * 40), (2640, 1220, -120 + k * 62)], 5, BLK) for k in range(3)])
P("hy-mid", "valve", box(600, 800, 640, 760, -420, -330, VC, 6), *[yd(18, 760, 830, BLK, 630 + i * 46, -376, 16, 4) for i in range(4)])
P("hy-mid", "line", *[oil([(620 + i * 44, 650, -424), (560, 700 + i * 20, -470), (200, 900 + i * 16, -400), (-300, 900 + i * 18, -290), (-620, 880 + i * 26, -250)], 10, BLK, 40) for i in range(4)])
P("hy-mid", "coupler", box(-660, -636, 850, 990, -330, -210, BLK, 5), *[g for i in range(4) for g in (xd(18, -690, -660, STEEL, 880 + (i % 2) * 76, -300 + (i // 2) * 60, 16, 4), xd(23, -712, -690, CC[i], 880 + (i % 2) * 76, -300 + (i // 2) * 60, 16, 4))])
P("hy-mid", "drain", *lines([(800, 660, -340), (900, 620, -300), (1200, 560, -290)], r=8))
P("hy-mid", "wire", *loomp([(640, 840, -376), (760, 860, -380), (900, 960, -330)], 7, 16))
P("hy-mid", "mount", bar((700, 640, -330), (700, 760, -200), 90, 14, BLK), *bolts([(690, 760, -206), (730, 760, -230)], (0, 1, 0), 10, 9))

# ── 뒤작업기 ──
P("ri-lift", "shaft", *[tint(r, CASTS) for r in take("liftcase_175", "liftcase_179")])
P("ri-lift", "cyl", *[tint(r, {COAT: BLK}) for r in take("liftcyl_177")])
P("ri-lift", "valve", *take("cvalve_180", "cvalve_344"))
P("ri-lift", "sensor", *sens((2660, 1000, 90), (1, 0.2, 0.2)), *sens((2500, 1110, 60), (0, 1, 0)))
P("ri-lift", "draft", *both_(xd(24, 2680, 2790, STEEL, 520, 190, 16, 4), box(2660, 2690, 490, 550, 160, 220, BLK, 5)))
P("ri-lift", "lever", *lever((2060, 1230, 330), BLK), *cables((2060, 1230, 330), (2140, 1010, 60)))
P("ri-lift", "link", rod((2150, 1010, 40), (2470, 1080, 60), 8, STEEL), bar((2470, 1080, 60), (2500, 1000, 60), 30, 12, IRON))
P("ri-lift", "line", *lines([(2100, 960, -60), (2180, 1090, -100), (2400, 1120, -230), (2690, 900, -260)], [(2100, 960, 10), (2200, 1100, 120), (2420, 1120, 230), (2690, 900, 260)], r=8))
P("ri-lift", "pin", *both_(zd(18, 262, 330, STEEL, 2880, 1090, 14, 3), zd(26, 326, 336, STEEL, 2880, 1090, 6)))
ty = {COAT: BLK, RED: YEL}
P("ri-link", "top", *[tint(r, ty) for r in take("toplink_283")])
P("ri-link", "hook", *[tint(r, ty) for r in take("toplink_187", "toplink_189")], *both_(side([(2700, 980), (2700, 1060), (2790, 1090), (2830, 1060), (2790, 1040), (2760, 980)], 60, 74, BLK)))
P("ri-link", "lower", *[tint(r, ty) for r in take("lowlink_288")])
P("ri-link", "ball", *[tint(r, ty) for r in take("lowlink_291")])
P("ri-link", "lift", *[tint(r, ty) for r in take("liftlink_284", "liftlink_286")])
P("ri-link", "stab", *[tint(r, ty) for r in take("stabil_292")])
P("ri-link", "sway", *[tint(r, ty) for r in take("stabil_290")])
P("ri-link", "pin", *[g for i in range(3) for g in (zd(15, 440, 560, STEEL, 2960 + i * 70, 520, 14, 4), ringed(24, 4, STEEL, (2960 + i * 70, 548, 560), (1, 0, 0), 18, 5))], own=True)
P("ri-link", "cable", wire([(3340, 520, 356), (3300, 800, 380), (3080, 1200, 420), (2960, 1500, 420)], 5, BLK), yd(16, 1490, 1540, RED, 2960, 420, 14, 5))
P("ri-link", "valve", *valve(2560, 2660, 560, 620, -360, -1, 1), *lines([(2600, 620, -360), (2680, 800, -400), (2800, 900, -340)], r=7))
P("ri-link", "quick", *both_(side([(3300, 430), (3300, 960), (3340, 1000), (3380, 960), (3380, 430)], 330, 368, BLK), side([(3380, 430), (3440, 470), (3440, 520), (3400, 520), (3400, 480), (3380, 470)], 330, 368, BLK)), bar((3340, 980, -350), (3340, 980, 350), 60, 60, BLK), side([(3360, 960), (3360, 1060), (3420, 1080), (3440, 1040), (3400, 1030), (3400, 960)], -26, 26, BLK), own=True)
P("ri-link", "sensor", *sens((2700, 500, 240), (0.2, 0.3, 1)))
P("ri-link", "strap", *both_(sweep(curve([(2960, 470, 300), (2990, 620, 300), (2930, 760, 300)], 20), 8, RUBBER, 6), ringed(14, 3, STEEL, (2930, 770, 300), (0, 0, 1), 14, 5)))
P("ri-pto", "out", *[tint(r, {COAT: BLK}) for r in clip("ptoout_103", lambda c: np.abs(c[:, 2]) < 60)])
P("ri-pto", "guard", shell([(2740, 760), (2740, 800), (2900, 800), (2920, 740)], -130, 130, BLK, 6), *both_(side([(2740, 640), (2740, 800), (2900, 800), (2920, 740), (2800, 640)], 122, 130, BLK)))
P("ri-pto", "house", front(gon((0, 630), 150, 8, pi / 8), 2700, 2740, GD), *bolts(circle((2740, 630, 0), 132, 8, "x"), (1, 0, 0), 10, 9), xd(60, 2736, 2760, GD, 630, 0, 26, 4))
P("ri-pto", "clutch", *take("ptoclutch_80"), xd(34, 1990, 2060, STEEL, 800, 0, 20, 4))
P("ri-pto", "gear", *take("ptoclutch_100", "ptogear_102"))
P("ri-pto", "shift", *take("ptogear_107"), *lever((2050, 1240, 390), YEL))
P("ri-pto", "gauge", *sight((2742, 700, 110)), *cap_((2650, 800, 120), (0.3, 1, 0), 24, YEL))
P("ri-pto", "valve", *valve(1990, 2110, 880, 940, 60, 1, 2))
P("ri-pto", "sensor", *sens((2560, 720, -130), (0, 0.4, -1)), *cbox(2300, 2390, 1240, 1275, -300, -210))
P("ri-pto", "oil", *lines([(2060, 880, 40), (2120, 830, 60), (2300, 830, 70), (2480, 760, 90)], r=7))
P("ri-pto", "sign", *card((2925, 800, 0), (0, 0, -1), (-0.3, 0.95, 0), 110, 60))
P("ri-bar", "bar", bar((2520, 388, 0), (3130, 388, 0), 84, 36, BLK), yd(16, 360, 460, STEEL, 3090, 0, 14, 4), yd(26, 456, 466, STEEL, 3090, 0, 18, 3))
P("ri-bar", "support", *[tint(r, {COAT: GD}) for r in take("drawbar_295")], *both_(box(2660, 2700, 330, 470, 60, 90, GD, 6)))
P("ri-bar", "hitch", side([(3060, 410), (3200, 410), (3200, 430), (3110, 440), (3110, 520), (3200, 530), (3200, 550), (3060, 550)], -46, 46, BLK), spin([(0, 0), (22, 0), (22, 40), (30, 50), (34, 66), (28, 86), (0, 96)], STEEL, (3165, 550, 0), (0, 1, 0), 24))
P("ri-bar", "auto", side([(2920, 590), (3020, 590), (3020, 620), (2950, 630), (2950, 760), (3020, 770), (3020, 800), (2920, 800)], -60, 60, BLK), own=True)
P("ri-bar", "store", *both_(side([(1700, 380), (1700, 430), (1900, 430), (1900, 380)], 300, 312, BLK)), bar((1640, 372, 306), (2060, 372, 306), 60, 24, BLK), own=True)
P("ri-bar", "sign", *card((3020, 640, -200), (0, 0, -1), (0, 1, 0), 90, 60), own=True)
P("ri-hitch", "frame", *both_(side([(2770, 380), (2770, 860), (2830, 860), (2830, 380)], 66, 92, BLK), *[zd(9, 90, 98, STEEL, 2800, y, 10) for y in range(420, 850, 50)]))
P("ri-hitch", "auto", box(2790, 2960, 640, 760, -64, 64, BLK, 10), side([(2920, 590), (3020, 590), (3020, 620), (2950, 630), (2950, 790), (3020, 800), (3020, 830), (2920, 830)], -52, 52, BLK))
P("ri-hitch", "pin", yd(20, 570, 880, STEEL, 2990, 0, 16, 5), ringed(26, 6, STEEL, (2990, 906, 0), (0, 0, 1), 18, 6))
P("ri-hitch", "pickup", *both_(bar((2560, 330, 70), (3140, 330, 60), 40, 60, BLK)), side([(3110, 300), (3110, 360), (3210, 360), (3250, 420), (3270, 420), (3260, 330), (3200, 300)], -44, 44, IRON), cylinder((2620, 480, 0), (2960, 360, 0), 26, BLK, 0.5, 0.55))
P("ri-hitch", "wagon", bar((2830, 480, 0), (2990, 480, 0), 100, 60, BLK), spin([(0, 510), (26, 510), (26, 546), (36, 560), (40, 580), (32, 604), (0, 614)], STEEL, (2960, 0, 0), (0, 1, 0), 24))
P("ri-hitch", "lift", *both_(rod((2880, 900, 110), (3060, 370, 90), 13, STEEL, 12), zd(20, 80, 124, STEEL, 2880, 900, 14, 3)))
P("ri-hitch", "valve", *valve(2560, 2680, 420, 490, 240, 1, 1), *lines([(2620, 490, 250), (2660, 640, 260), (2640, 900, 250)], r=8))
P("ri-hitch", "control", *plug((2900, 960, 120), (0.4, 1, 0.2), 20), *loomp([(2900, 950, 120), (2760, 960, 200), (2600, 1040, 260)], 7, 16), box(3014, 3032, 1330, 1400, 640, 700, BLK, 6), xd(12, 3030, 3040, YEL, 1366, 670, 14, 2))
P("ri-hitch", "guard", shell([(2760, 880), (2850, 880), (2870, 840)], -130, 130, BLK, 6), *both_(box(2764, 2850, 780, 880, 124, 132, BLK, 3)))
P("ri-tbr", "valve", box(2560, 2680, 1140, 1240, 190, 300, VC, 6), *[yd(17, 1240, 1290, BLK, x, 246, 16, 4) for x in (2590, 2646)])
P("ri-tbr", "coupler", *[xd(24, 2850, 2912, c, 1010, 250 + k * 70, 18, 4) for k, c in enumerate(((0.86, 0.16, 0.12), (0.95, 0.72, 0.08)))], box(2832, 2852, 960, 1060, 210, 360, BLK, 4))
P("ri-tbr", "line", *[oil([(2680, 1180, 220 + k * 50), (2770, 1160, 260 + k * 40), (2830, 1010, 250 + k * 70)], 9, BLK, 26) for k in (0, 1)], oil([(2180, 500, -470), (2400, 760, -300), (2560, 1130, 180)], 9, BLK, 30))
P("ri-tbr", "acc", drum(92, 0, 460, BLK, (1720, 470, -470), (1, 0, 0), 30, 24), *[ringed(94, 6, STEEL, (x, 470, -470), (1, 0, 0), 30, 6) for x in (1820, 2080)])
P("ri-tbr", "comp", yd(46, 1010, 1100, IRON, 260, 190, 22, 4), *[yd(54, 1040 + k * 14, 1046 + k * 14, IRON, 260, 190, 22) for k in range(5)], box(206, 314, 930, 1012, 140, 240, CASE, 10), pulley(190, 965, 44, 0, 26, BLK, 2, axis=(0, 0, 1)).turn((0, 1, 0), 90).move(170, 0, 380))
P("ri-tbr", "inlet", *valve(2440, 2540, 1140, 1210, 200, 1, 1))
P("ri-tbr", "bleed", *[g for k in (0, 1) for g in (yd(6, 1290, 1330, STEEL, 2590 + k * 56, 246, 8), yd(9, 1326, 1340, BLK, 2590 + k * 56, 246, 10))], *lines([(2560, 1180, 200), (2440, 1100, 150), (2300, 940, 120)], r=5))
P("ri-tbr", "lever", *take("parking_171"), *cables((1960, 1240, 366), (2540, 1200, 250)))
P("ri-tbr", "wire", *loomp([(2600, 1290, 280), (2500, 1330, 330), (2300, 1300, 380)], 7, 16))
P("ri-tbr", "disk", *pack(2300, 2350, 640, 300, 86, 4), own=True)
P("ri-tbr", "label", *card((2700, 1290, 380), (1, 0, 0), (0, 1, 0), 90, 56), own=True)
P("ri-tbr", "mount", *brk((2620, 1110, 250), 130, 100, 90))

# ── 앞작업기 ──
P("fi-hitch", "arm", *both_(side([(-650, 700), (-650, 860), (-700, 900), (-1180, 560), (-1290, 520), (-1300, 450), (-1220, 440), (-760, 660)], 290, 330, BLK), drum(44, -30, 30, STEEL, (-1262, 482, 310), (0, 0, 1), 20, 6), cylinder((-900, 640, 240), (-660, 1010, 200), 40, BLK, 0.55, 0.6)), zd(38, -330, 330, GD, -690, 760, 24, 6))
P("fi-hitch", "mount", *both_(side([(-560, 700), (-560, 1040), (-700, 1040), (-760, 880), (-740, 690)], 168, 196, GD)))
P("fi-hitch", "top", rod((-690, 1000, 0), (-1120, 900, 0), 18, STEEL, 12), sweep([(-760, 984, 0), (-1010, 926, 0)], 27, BLK, 16), box(-1150, -1060, 870, 940, -40, 40, BLK, 8))
P("fi-hitch", "acc", *acc((-600, 1060, 130)))
P("fi-hitch", "valve", box(-660, -560, 1050, 1120, -160, -60, VC, 6), *sol((-610, 1120, -110), (0, 1, 0), 17, 52), box(-1000, -960, 1100, 1160, 300, 350, BLK, 6), xd(11, -1010, -1000, YEL, 1130, 325, 14, 2))
P("fi-hitch", "line", *lines([(-610, 1060, -140), (-700, 980, -190), (-660, 1000, -210)], [(-600, 1060, 110), (-640, 1000, 160), (-680, 980, 200)], [(-560, 1080, -90), (-300, 900, -200), (0, 780, -230)], r=9), *[xd(20, -770, -720, CC[i], 1090, 190 + i * 56, 16, 4) for i in (0, 1)])
P("fi-hitch", "guard", *both_(tube([(-620, 860, 210), (-880, 960, 210), (-800, 1330, 210), (-700, 1420, 210)], 22, BLK, 100, 14)), *[tube([(x, y, -210), (x, y, 210)], 15, BLK, 0, 12) for x, y in ((-850, 1060), (-822, 1220), (-790, 1340))])
P("fi-hitch", "wire", *loomp([(-900, 1130, 320), (-760, 1100, 280), (-560, 1010, 250), (-420, 920, 230)], 7, 16))
P("fi-hitch", "mower", *both_(*[ringed(22, 6, STEEL, (-1010 - k * 14, 600 - k * 34, 380), (0, 0, 1) if k % 2 else (1, 0, 0), 16, 5) for k in range(6)], box(-1020, -980, 610, 650, 350, 400, BLK, 5)))
P("fi-pto", "house", box(-880, -640, 560, 720, -130, 130, GD, 22), *bolts([(-882, y, z) for y in (584, 696) for z in (-104, 104)], (-1, 0, 0), 11, 9), xd(70, -910, -880, GD, 640, 0, 28, 6))
P("fi-pto", "shaft", xd(26, -1010, -910, SILVER, 640, 0, 18, 4), *[bar((-1005, 640 + 26 * cos(t), 26 * sin(t)), (-920, 640 + 26 * cos(t), 26 * sin(t)), 9, 8, SILVER, (0, cos(t), sin(t))) for t in np.arange(6) * pi / 3], xd(22, -640, -40, STEEL, 660, 0, 16, 3), xd(38, -640, -610, IRON, 660, 0, 20, 3), xd(38, -70, -40, IRON, 660, 0, 20, 3))
P("fi-pto", "guard", skinz([(-1010, 760), (-890, 760), (-880, 740)], -110, 110, BLK, 6), *both_(side([(-1010, 700), (-1010, 760), (-890, 760), (-890, 640)], 104, 110, BLK)))
P("fi-pto", "cooler", box(-560, -536, 600, 800, 160, 340, SILVER, 3), *[box(-564, -532, 606 + k * 26, 614 + k * 26, 166, 334, CASE, 0) for k in range(8)], *lines([(-548, 610, 160), (-640, 620, 130), (-660, 650, 120)], r=9))
P("fi-pto", "clutch", *pack(-800, -720, 640, 0, 92, 5))
P("fi-pto", "pulley", *grow(bit("24", 17, 18), 1.03), xd(30, -100, -40, STEEL, CY, 0, 18, 3))
P("fi-pto", "valve", *valve(-860, -740, 720, 770, -60, 1, 1), *gpump((-660, 600, -170), 0.7))
P("fi-pto", "elec", *cbox(-620, -540, 850, 885, -90, 0), *loomp([(-560, 880, -40), (-500, 960, -80), (-400, 960, -180)], 7, 15), *sens((-700, 720, 90), (0, 1, 0)))
P("fi-pto", "parts", gear(-690, 640, 0, 78, 30), gear(-690, 716, 40, 40, 30), bearing(-724, 640, 0, 50), bearing(-656, 640, 0, 50))
P("fi-pto", "sign", *card((-900, 790, 0), (0, 0, 1), (0, 1, 0), 100, 60), own=True)
P("fi-load", "mount", *both_(side([(330, 660), (330, 900), (470, 1010), (560, 1240), (600, 1560), (760, 1560), (770, 1400), (720, 1120), (830, 930), (830, 660)], 470, 500, GD), box(420, 560, 900, 1040, 226, 470, GD, 8), *bolts([(x, y, 500) for x, y in ((380, 720), (380, 860), (760, 720), (760, 880), (640, 1300), (700, 1480))], (0, 0, 1), 14, 11)))
P("fi-load", "coupler", box(600, 760, 1180, 1330, -590, -500, BLK, 10), *[drum(22, 0, 56, CC[i], (632 + (i % 2) * 90, 1220 + (i // 2) * 72, -590), (0, 0, -1), 18, 5) for i in range(4)], bar((680, 1340, -545), (560, 1460, -545), 24, 14, BLK))
P("fi-load", "line", *[oil([(630 + k * 40, 1180, -540), (660, 1000 - k * 20, -500), (700, 780, -420)], 10, BLK, 24) for k in range(3)])
P("fi-load", "wire", *loomp([(610, 1250, -500), (560, 1080, -470), (500, 900, -420)], 7, 16))
P("fi-load", "guard", *both_(tube([(-560, 900, 330), (-760, 930, 330), (-780, 1180, 330), (-720, 1300, 330)], 20, BLK, 90, 14)), *[tube([(x, y, -330), (x, y, 330)], 14, BLK, 0, 12) for x, y in ((-772, 1010), (-780, 1110), (-760, 1230))])

# ── 뼈대 · 바퀴 · 겉 ──
P("ch-frame", "frame", *fr)
P("ch-frame", "weight", *[box(-792, -700, 640, 1010, z, z + 58, G if k % 9 in (0, 8) else GD, 10) for k, z in enumerate(np.arange(-300, 300, 66.7))], *[box(-770, -720, 1010, 1040, z + 12, z + 46, BLK, 6) for z in np.arange(-300, 300, 66.7)])
P("ch-frame", "mount", box(-705, -560, 700, 760, -300, 300, BLK, 8), *bolts([(-690, 700, z) for z in (-240, -80, 80, 240)], (0, -1, 0), 14, 12))
P("ch-frame", "pick", box(-1420, -1080, 560, 980, -420, 420, GD, 40), *both_(zd(24, 420, 470, STEEL, -1180, 640, 16, 4)), side([(-1100, 960), (-1060, 960), (-1060, 1060), (-1100, 1060)], -50, 50, BLK), own=True)
P("ch-frame", "cover", *both_(side([(-60, 700), (-60, 772), (420, 772), (900, 782), (900, 700)], 226, 232, BLK)))
P("ch-frame", "radar", box(1100, 1200, 420, 490, 260, 340, BLK, 10), *brk((1150, 500, 300), 70, 50, 60))
# 바퀴와 휠을 따로 떼어 볼 때 비어 보이지 않게: 타이어 안쪽 면과 휠의 바깥쪽 면
lined = lambda r0, W: spin([(r0, W * 0.4), (r0 + 46, W * 0.36), (r0 + 60, 0), (r0 + 46, -W * 0.36), (r0, -W * 0.4)], RUBBER, (0, 0, 0), (0, 0, 1), 40, True)
barrel = lambda r0, W: spin([(r0 + 14, -W * 0.4), (r0 - 8, -W * 0.36), (r0 - 14, 0), (r0 - 8, W * 0.36), (r0 + 14, W * 0.4)], YEL, (0, 0, 0), (0, 0, 1), 40, True)
twin("ch-fwheel", "wheel", *[r.move(0, FY, 800) for r in (*tyre(588, 420, 352, 18, 48), lined(352, 420))])
twin("ch-fwheel", "disc", *[r.move(0, FY, 800) for r in (*wheel(588, 346, 420, -10, 92, 10, YEL), barrel(346, 420))])
twin("ch-fwheel", "hub", drum(120, 700, 790, YEL, (0, FY, 0), (0, 0, 1), 28, 6))
twin("ch-fwheel", "mount", *bolts(circle((0, FY, 862), 116, 10), (0, 0, 1), 13, 26, STEEL))
twin("ch-rwheel", "wheel", *[r.move(RX, RY, 745) for r in (*tyre(812, 540, 482, 21, 56), lined(482, 540))])
twin("ch-rwheel", "disc", *[r.move(RX, RY, 745) for r in (*wheel(812, 474, 540, 10, 122, 10, YEL), barrel(474, 540))])
twin("ch-rwheel", "hub", drum(150, 690, 760, IRON, (RX, RY, 0), (0, 0, 1), 30, 8))
twin("ch-rwheel", "mount", *bolts(circle((RX, RY, 842), 150, 10), (0, 0, 1), 15, 30, STEEL))
P("ch-rwheel", "cast", *[g.move(0, 900, 0) for g in (spin([(90, 0), (430, 0), (440, 20), (430, 60), (300, 90), (160, 60), (90, 60), (90, 0)], YEL, (RX, RY, 1300), (0, 0, 1), 44),)], own=True)
P("ch-rwheel", "dual", *[r.move(RX, RY, 1420) for r in tyre(700, 420, 420, 18, 48)], *[r.move(RX, RY, 1420) for r in wheel(700, 412, 420, 10, 122, 10, YEL)], own=True)
ww = lambda R, z, x, y: [spin([(90, z), (R, z), (R + 8, z + 10), (R + 8, z + 34), (R - 14, z + 46), (110, z + 46), (90, z + 36), (90, z)], YEL, (x, y, 0), (0, 0, 1), 44), *bolts(circle((x, y, z + 46), R * 0.62, 6), (0, 0, 1), 14, 14, STEEL)]
twin("ch-ww", "weight", *ww(300, 790, RX, RY))
twin("ch-ww", "mount", *[bar((RX + 200 * cos(t), RY + 200 * sin(t), 760), (RX + 200 * cos(t), RY + 200 * sin(t), 860), 16, 16, STEEL) for t in np.arange(6) * pi / 3 + 0.3])
P("ch-ww", "valve", *[g.move(RX, RY + 420, 960) for g in (yd(8, 0, 60, BRASS, 0, 0, 10, 2), yd(12, 60, 78, BLK, 0, 0, 12, 3), yd(20, -12, 0, RUBBER, 0, 0, 16, 3))], own=True)
P("ch-ww", "cast", *[spin([(90, 0), (330, 0), (340, 20), (330, 60), (240, 90), (140, 60), (90, 60), (90, 0)], YEL, (RX, RY, 1200), (0, 0, 1), 44)], own=True)
P("ch-hood", "hood", *hd, lid=True)
twin("ch-hood", "side", strip_on(-540, 470, (0.06, 0.06), (0.32, 0.18), BLK, 6, 14, 2), side([(905, 1010), (905, 1300), (700, 1270), (450, 1212), (300, 1150), (280, 940), (905, 900)], 356, 364, BLK))
twin("ch-hood", "badge", strip_on(500, 860, (2.98, 2.98), (3.5, 3.5), YEL, 6, 6, 2))
P("ch-hood", "support", *take("hoodframe_234", "hoodframe_235"))
P("ch-hood", "lift", *take("lock_270"), *both_(cylinder((240, 1180, 330), (520, 1520, 330), 13, BLK, 0.5, 0.6)))
P("ch-hood", "guard", *both_(tube([(-620, 1000, 280), (-800, 1010, 280), (-790, 1300, 280), (-680, 1380, 260)], 17, BLK, 80, 12)), *[tube([(x, y, -280), (x, y, 280)], 12, BLK, 0, 10) for x, y in ((-800, 1100), (-796, 1200))], own=True)
P("ch-hood", "wire", *loomp([(-420, 1300, 260), (-200, 1420, 300), (200, 1500, 320), (700, 1560, 330)], 8, 16), *fuses((640, 1500, 250)))
P("ch-hood", "cover", box(-480, -300, 1010, 1030, -200, 200, BLK, 6), *bolts([(x, 1030, z) for x in (-460, -320) for z in (-170, 170)], (0, 1, 0), 9, 7))
fdr = lambda g=0: [hull([[(560 * cos(a) * k + dx, FY + 640 * sin(a) * k, z) for z, k, dx in ((560, 0.985, 0), (600, 1.0, 0), (800, 1.012, 0), (985, 1.0, 0), (1005, 0.97, 0))] for a in np.linspace(0.42, 2.72, 16)], lambda i, j: BLK)]
twin("ch-ffen", "fender", *fdr())
twin("ch-ffen", "base", sweep(bent([(0, FY + 638, 800), (0, FY + 560, 560), (0, FY + 210, 560)], 60), 18, BLK, 10), box(-60, 60, FY + 612, FY + 634, 640, 900, BLK, 6))
twin("ch-ffen", "wide", hull([[(k * 556 * cos(a), FY + k * 636 * sin(a), z) for z, k in ((966, 1), (1060, 1), (1104, 0.97))] for a in np.linspace(0.5, 2.64, 14)], lambda i, j: COAT))
twin("ch-ffen", "stop", box(-40, 40, FY + 170, FY + 230, 500, 540, IRON, 6), xd(16, 40, 70, STEEL, FY + 200, 520, 6))
P("ch-ffen", "plate", box(-90, 90, 1180, 1190, 640, 800, BLK, 4), *cap_((150, 1186, 700), (0, 1, 0), 26, BLK), *cap_((150, 1186, 770), (0, 1, 0), 18, BLK), own=True)
P("ch-ffen", "kit", *brk((260, 1220, 720), 90, 80, 90), *bolts([(330 + i * 36, 1200, 720) for i in range(3)], (0, 1, 0), 12, 40), own=True)
P("ch-tool", "box", box(1250, 1560, 880, 1010, 640, 830, BLK, 14), box(1240, 1570, 1010, 1026, 634, 836, BLK, 6), drum(12, 0, 30, STEEL, (1405, 960, 830), (0, 0, 1), 10, 3))
P("ch-tool", "chock", side([(2940, 900), (2940, 1060), (2980, 1060), (3110, 900)], 520, 640, YEL), side([(2950, 890), (2950, 900), (3120, 900), (3120, 890)], 510, 650, BLK))
P("ch-tool", "smv", planar([(-140, -120), (140, -120), (170, -80), (26, 170), (-26, 170), (-170, -80)], (3022, 1240, -560), (0, 0, 1), (0, 1, 0), 6, RED), planar([(-105, -95), (105, -95), (0, 95)], (3029, 1240, -560), (0, 0, 1), (0, 1, 0), 4, AMBER))
P("ch-tool", "refl", *both_(box(3000, 3024, 1010, 1090, 600, 680, RED, 4), box(3010, 3016, 1000, 1100, 590, 690, BLK, 3)))
P("ch-tool", "plug", *cap_((2300, 1240, 500), (0, 1, 0), 28, BLK), *cap_((2380, 1240, 500), (0, 1, 0), 20, BLK), *brk((2480, 1240, 500), 90, 60, 70), own=True)

# ── 캐빈 겉 ──
st = [tint(r, {CASE: BLK, SILVER: IRON}) for y in (840, 610, 380) for r in tread(900, 1220, y, 690, 880)]
R0 = [(1010, 2650, 500), (1060, 2745, 585), (1300, 2806, 640), (1700, 2836, 652), (2200, 2836, 650), (2620, 2806, 636), (2800, 2760, 596), (2850, 2670, 530)]
rr = []
for x, y, w in R0:
    half = [(x, 2590, w * 0.985), (x, 2590 + (y - 2590) * 0.45, w), (x, 2590 + (y - 2590) * 0.80, w * 0.95), (x, y - 8, w * 0.80), (x, y, w * 0.45), (x, y + 4, 0)]
    rr.append(half + [(a, b, -c) for a, b, c in half[-2::-1]])
inn = [(1000, -500), (1000, 500), (1060, 580), (1300, 634), (2620, 630), (2800, 590), (2856, 524), (2856, -524), (2800, -590), (2620, -630), (1300, -634), (1060, -580)]
P("cb-roof", "outer", hull(rr, lambda i, j: G), loft([rr[0], [tuple(np.array(p) + (16, 0, 0)) for p in rr[0]]], G), loft([[tuple(np.array(p) - (16, 0, 0)) for p in rr[-1]], rr[-1]], G), lid=True)
P("cb-roof", "inner", flat(inn, 2574, 2592, BLK), box(1200, 2300, 2560, 2574, -420, 420, CLOTH, 6))
P("cb-roof", "hatch", box(1500, 2100, 2838, 2850, -300, 300, GLASS, 4), *[bar(a, b, 22, 18, BLK) for a, b in (((1500, 2844, -300), (2100, 2844, -300)), ((1500, 2844, 300), (2100, 2844, 300)), ((1500, 2844, -300), (1500, 2844, 300)), ((2100, 2844, -300), (2100, 2844, 300)))], own=True)
P("cb-roof", "light", *[g for z in (-160, 160) for g in wl(1004, 2660, z, -1)], yd(40, 2846, 2930, AMBER, 1240, 420, 22, 12))
P("cb-roof", "wire", *loomp([(1060, 2600, 420), (1500, 2610, 480), (2100, 2610, 480), (2700, 2600, 420)], 9, 18), *rock((1300, 2560, 0), (0, 0, 1), (1, 0, 0), 4))
P("cb-frame", "frame", *[tint(r, {COAT: BLK}) for r in take("cabframe_302", "cabframe_303")])
P("cb-frame", "mat", flat([(960, -500), (960, 500), (1300, 600), (2300, 560), (2300, -560), (1300, -600)], 1078, 1096, BLK), *[bar((x, 1098, -440), (x, 1098, 440), 14, 5, COAT) for x in range(1040, 1760, 90)])
P("cb-frame", "fender", *[tint(r, SHELL) for r in take("rfender_242")], lid=True)
P("cb-frame", "wide", *[tint(r, {COAT: BLK}) for r in take("rfender_243")], lid=True)
P("cb-frame", "susp", *both_(cylinder((2360, 860, 420), (2360, 1080, 420), 30, BLK, 0.5, 0.6), *acc((2300, 860, 340), 0.7)), *[tint(r, {COAT: BLK}) for r in take("cabframe_305")])
P("cb-frame", "splash", *both_(side([(1330, 640), (1330, 930), (1360, 1180), (1376, 1180), (1350, 930), (1350, 640)], 560, 860, BLK)))
P("cb-frame", "support", *brk((2060, 1180, -420), 240, 110, 120))
P("cb-frame", "uphol", *[tint(r, {COAT: BLK}) for r in take("seal_310", "seal_312", "seal_314")])
P("cb-frame", "cover", side([(1206, 340), (1226, 340), (1256, 700), (1256, 960), (1230, 960), (1206, 640)], 640, 880, BLK), box(1300, 1500, 1100, 1110, -300, 300, BLK, 4))
P("cb-frame", "label", *card((2490, 1500, 300), (0, 0, 1), (0, 1, 0), 90, 60), own=True)
P("cb-frame", "rops", *both_(tube([(2300, 1100, 640), (2300, 2300, 640), (2300, 2360, 0)], 32, BLK, 90, 12)), own=True)
P("cb-glass", "door", *take("cabdoor_306"), lid=True)
P("cb-glass", "front", *take("cabglass_307"), lid=True)
P("cb-glass", "window", *take("cabglass_308"), lid=True)
twin("cb-glass", "lock", box(1240, 1420, 1560, 1600, 672, 706, BLK, 10), xd(16, 1420, 1450, STEEL, 1580, 690, 12, 3), box(1200, 1240, 1540, 1620, 660, 680, BLK, 5))
P("cb-glass", "step", *st, side([(880, 340), (880, 1000), (910, 1000), (910, 340)], 668, 690, BLK))
P("cb-glass", "roof", *[tint(r, {G: G}) for r in ()], hull([[(x, y + 60, z) for x, y, z in q] for q in rr[1:-1]], lambda i, j: G), own=True)
P("cb-glass", "wall", front([(-480, 940), (480, 940), (470, 1240), (300, 1330), (-300, 1330), (-470, 1240)], 940, 950, BLK), *[xd(40, 936, 952, BLK, y, z, 20, 3) for y, z in ((1100, -200), (1160, 220))])
P("cb-glass", "wiper", rod((960, 2230, 0), (930, 1700, 260), 7, BLK), bar((930, 1960, 60), (905, 1500, 400), 14, 20, BLK), xd(30, 940, 1000, BLK, 2240, 0, 18, 5))
twin("cb-mirror", "mirror", *[tint(r, {COAT: BLK}) for r in take("mirror_316")[:1]], box(1014, 1056, 1840, 1980, 806, 984, BLK, 18), box(1056, 1062, 1856, 1966, 822, 968, LAMP, 2))
P("cb-mirror", "radio", *take("audio_318"), yd(4, 2836, 3300, BLK, 1200, 540, 8), yd(12, 2826, 2850, BLK, 1200, 540, 12))
P("cb-mirror", "sun", planar([(-430, 0), (430, 0), (430, 260), (-430, 260)], (1080, 2520, 0), (0, 0, 1), (-0.25, -0.97, 0), 5, (0.26, 0.29, 0.33)), rod((1084, 2524, -440), (1084, 2524, 440), 13, BLK, 12))
P("cb-mirror", "cup", spin([(30, 1420), (42, 1420), (50, 1540), (56, 1540), (56, 1548), (44, 1548), (34, 1428), (30, 1428)], BLK, (2220, 0, 420), (0, 1, 0), 26), box(2280, 2460, 1330, 1470, 340, 500, BLK, 12))
P("cb-mirror", "store", box(1650, 1730, 1250, 1400, 330, 420, BLK, 10), box(2000, 2200, 1250, 1330, 380, 560, BLK, 12), box(1990, 2210, 1330, 1342, 372, 568, COAT, 5))
P("cb-mirror", "wiper", rod((2520, 2360, 0), (2500, 2000, 200), 6, BLK), bar((2500, 2150, 60), (2496, 1820, 280), 12, 18, BLK), xd(26, 2500, 2550, BLK, 2370, 0, 18, 4))
P("cb-mirror", "switch", *rock((1240, 1620, -210), (0, 0, 1), (-0.5, 0.86, 0), 3), *key_((1230, 1560, -200)))
P("cb-mirror", "mount", *cap_((1180, 2380, 480), (1, 0, 0), 22, BLK), *brk((1200, 2340, 420), 70, 50, 60), own=True)
P("cb-wash", "tank", box(2350, 2520, 1240, 1420, -480, -330, PG, 26), yd(30, 1420, 1456, BLUE, 2400, -400, 22, 5), yd(20, 1210, 1250, BLK, 2460, -400, 16, 3), wire([(2460, 1216, -400), (2500, 1400, -500), (2480, 2100, -560), (2300, 2560, -480), (1200, 2600, -200)], 6, BLK))
P("cb-wash", "wiper", *grow([rod((960, 2230, 0), (930, 1700, 260), 7, BLK), bar((930, 1960, 60), (905, 1500, 400), 14, 20, BLK)], 1.004), *take("washer_319")[:0], rod((2510, 1700, 40), (2516, 2040, 160), 6, BLK), bar((2516, 1900, 0), (2520, 2200, 240), 12, 18, BLK), xd(28, 2480, 2540, BLK, 1690, 40, 18, 4))
P("cb-wash", "valve", xd(13, 2380, 2430, BLK, 1500, -420, 12, 3), xd(6, 2350, 2380, BLK, 1500, -420, 8), xd(6, 2430, 2460, BLK, 1500, -420, 8))
P("cb-wash", "mount", *cap_((2540, 1640, 180), (1, 0, 0), 24, BLK), *brk((2440, 1470, -300), 70, 50, 60))
P("cb-trim", "panel", *take("trim_240", "trim_241"))
P("cb-trim", "mat", flat([(1000, -440), (1000, 440), (1300, 520), (1800, 420), (1800, -420), (1300, -520)], 1104, 1112, (0.20, 0.205, 0.215)), *[bar((x, 1114, -380), (x, 1114, 380), 12, 5, (0.17, 0.175, 0.185)) for x in range(1060, 1780, 60)])
P("cb-trim", "head", flat([(1100, -520), (1100, 520), (1300, 580), (2500, 580), (2500, -580), (1300, -580)], 2540, 2556, (0.42, 0.42, 0.40)), *[box(x, x + 130, 2528, 2540, z - 40, z + 40, BLK, 4) for x in (1300, 2100) for z in (-360, 360)])
P("cb-trim", "post", *[tint(r, {COAT: BLK}) for r in take("seal_311")])
P("cb-trim", "fender", *both_(side([(1900, 1120), (1960, 1420), (2200, 1540), (2440, 1500), (2440, 1120)], 540, 556, CLOTH)))
P("cb-trim", "console", box(1700, 2360, 1120, 1400, -590, -470, BLK, 20), box(1740, 1900, 1400, 1412, -580, -480, COAT, 5))
P("cb-trim", "elec", *rock((2100, 1420, -530), (1, 0, 0), (0, 0.2, 1), 4), *[yd(15, 1398, 1420, STEEL, 2260 + k * 46, -530, 14, 3) for k in (0, 1)])
P("cb-ac", "unit", *take("aircon_321"))
P("cb-ac", "line", *take("aircon_322"))
P("cb-ac", "flow", *take("duct_324"), *[r for r in take("aircon_323")])
P("cb-ac", "louver", *[g for x in (1240, 1640, 2040) for s in (-1, 1) for g in (yd(38, 2500, 2512, BLK, x, s * 330, 22, 3), *[box(x - 30, x + 30, 2494, 2500, s * 330 - 24 + k * 16, s * 330 - 18 + k * 16, COAT, 0) for k in range(4)])])
P("cb-ac", "filter", *[g for s in (-1, 1) for g in (box(2520, 2800, 2620, 2670, s * 420 - 120, s * 420 + 120, BLK, 5), *[box(2532 + k * 22, 2540 + k * 22, 2612, 2620, s * 420 - 108, s * 420 + 108, (0.86, 0.84, 0.78), 0) for k in range(12)])])
P("cb-ac", "comp", *grow(comp("condenser_325", 0, 1, 2, 3, 4), 1.02))
P("cb-ac", "cond", *grow(comp("condenser_320", *range(10)), 1.02), yd(34, 900, 1080, BLK, -250, -330, 20, 6))
P("cb-ac", "sensor", *sens((1140, 2420, 60), (0.4, -1, 0)))
P("cb-ac", "ctrl", *rock((1500, 2540, -330), (0, 0, 1), (1, 0, 0), 2), *[g for z in (-250, -190) for g in (yd(20, 2516, 2540, BLK, 1500, z, 20, 4),)])
P("cb-ac", "cup", spin([(30, 1420), (42, 1420), (50, 1540), (56, 1540), (56, 1548), (44, 1548), (34, 1428), (30, 1428)], BLK, (2200, 0, 300), (0, 1, 0), 26), box(2280, 2460, 1330, 1470, 240, 420, BLK, 12), own=True)
CL = (0.24, 0.235, 0.225)
P("cb-seat", "seat", *[tint(r, {CLOTH: CL}) for r in take("seat_248")])
P("cb-seat", "cushion", box(1700, 2120, 1400, 1440, -200, 200, CL, 16), side([(2130, 1470), (2110, 1960), (2140, 1970), (2170, 1470)], -190, 190, CL), box(2150, 2210, 2100, 2210, -110, 110, CL, 24), own=True)
P("cb-seat", "susp", *[bar(a, b, 26, 14, BLK) for s in (-1, 1) for a, b in (((1760, 1130, s * 150), (2110, 1270, s * 150)), ((1760, 1270, s * 150), (2110, 1130, s * 150)))], box(1740, 2140, 1106, 1130, -180, 180, BLK, 6), box(1740, 2140, 1270, 1292, -180, 180, BLK, 6), cylinder((1830, 1140, 60), (2060, 1260, 60), 16, YEL, 0.5, 0.6))
P("cb-seat", "air", spin([(0, 1132), (60, 1132), (74, 1152), (62, 1176), (76, 1204), (64, 1232), (60, 1256), (0, 1256)], RUBBER, (1920, 0, -40), (0, 1, 0), 28, True), box(2000, 2090, 1140, 1210, -120, -50, BLK, 8), wire([(2000, 1170, -90), (1960, 1150, -80), (1930, 1140, -60)], 5, BLK))
P("cb-seat", "belt", *both_(sweep(curve([(2130, 1330, 230), (2050, 1430, 220), (1960, 1470, 120), (1940, 1476, 20)], 24), 9, BLK, 4), box(2110, 2160, 1290, 1350, 214, 250, BLK, 8)), box(1916, 1960, 1466, 1490, -34, 34, RED, 5))
P("cb-seat", "arm", *both_(box(1800, 2090, 1630, 1670, 230, 290, CL, 14), bar((2080, 1640, 260), (2110, 1500, 250), 30, 20, BLK)))
P("cb-seat", "lumbar", box(2170, 2196, 1540, 1700, -140, 140, CL, 10), box(2220, 2280, 1500, 1760, -170, 170, BLK, 10))
P("cb-seat", "rail", *both_(bar((1700, 1300, 140), (2160, 1300, 140), 34, 20, STEEL)), bar((1690, 1310, -160), (1690, 1310, 160), 12, 12, BLK), *sens((1900, 1330, 0), (0, 1, 0)))
P("cb-seat", "tilt", *both_(rod((1760, 1330, 200), (1700, 1360, 250), 9, BLK, 10), drum(16, 0, 60, YEL, (1700, 1360, 250), (-0.6, 0.1, 0.2), 14, 6)))
P("cb-seat", "wire", *loomp([(1900, 1330, 30), (2000, 1310, 130), (2150, 1240, 170), (2200, 1160, 170)], 7, 16), *rock((2120, 1480, 230), (1, 0, 0), (0, 1, 0), 1))
P("cb-seat", "guest", box(1560, 1860, 1320, 1360, 380, 560, CL, 14), side([(1860, 1360), (1850, 1660), (1880, 1666), (1900, 1360)], 390, 550, CL), bar((1700, 1320, 470), (1700, 1130, 470), 60, 30, BLK))
P("cb-seat", "label", *card((2290, 1640, 0), (0, 0, 1), (0, 1, 0), 90, 60), own=True)
P("cb-seat", "base", box(1720, 2160, 1070, 1104, -190, 190, BLK, 8), *bolts([(x, 1104, z) for x in (1750, 2130) for z in (-160, 160)], (0, 1, 0), 11, 9))
twin("cb-decal", "decal", strip_on(120, 420, (3.02, 3.02), (3.75, 3.75), YEL, 5, 8, 2), strip_on(560, 820, (3.02, 3.02), (3.5, 3.5), YEL, 5, 6, 2))
P("cb-decal", "warn", *card((520, 1960, 420), (1, 0, 0), (0, 1, 0), 120, 80), own=True)
P("cb-decal", "conn", *[g for i, k in enumerate((34, 28, 22, 18)) for g in plug((180 + i * 90, 1940, 420), (0, 1, 0), k, (BLK, GREY, BLK, SILVER)[i])], own=True)
P("cb-decal", "chart", *card((-80, 1960, 420), (1, 0, 0), (0, 1, 0), 110, 90, False), own=True)
P("cb-rops", "rops", *both_(sweep(bent([(2330, 1240, 470), (2330, 2520, 470), (2330, 2560, 0)], 90), 34, BLK, 14)))
P("cb-rops", "canopy", hull([[(x, y, z) for y, z in ((2600, -640), (2660, -560), (2690, 0), (2660, 560), (2600, 640))] for x in (1150, 1300, 2300, 2620)], lambda i, j: G), own=True)

# ── 운전 ──
P("os-cons", "dash", *take("meter_230"), box(1200, 1290, 1600, 1760, -170, 170, BLK, 12))
P("os-cons", "cowl", *take("dash_238", "dash_239"))
P("os-cons", "switch", *rock((1262, 1640, 0), (0, 0, 1), (-0.5, 0.86, 0), 5), *take("switch_216"))
P("os-cons", "key", *key_((1250, 1590, -110)))
P("os-cons", "console", box(1720, 2320, 1130, 1380, -580, -470, BLK, 22), box(1760, 1960, 1380, 1440, -570, -480, BLK, 12))
P("os-cons", "accel", *grow(take("accel_6"), 1.01))
P("os-cons", "clutch", *Y.pd(60, 38), rod((1090, 1300, 60), (1000, 1180, 60), 7, STEEL), zd(18, 20, 100, BLK, 1000, 1180, 14, 3))
P("os-cons", "power", *[g for k in (0, 1) for g in (yd(17, 1386, 1410, STEEL, 2020 + k * 56, -524, 16, 3), yd(12, 1410, 1420, BLK, 2020 + k * 56, -524, 14, 2))], *fuses((2160, 1390, -524), 0.7))
P("os-cons", "cable", *brk((1950, 1100, 200), 110, 60, 80), *cables((1950, 1120, 200), (1960, 960, 240)))
P("os-cons", "lever", *levers((2060, 1400, -420), 2))
P("os-pedal", "pedal", *[g for z in (120, 200) for g in Y.pd(z - 30, 34)])
P("os-pedal", "clutch", *[r.move(0, 0, -90) for r in Y.pd(0, 38)], rod((1090, 1300, -90), (1000, 1190, -90), 7, STEEL))
P("os-pedal", "valve", box(960, 1030, 1140, 1210, 110, 220, VC, 6), *[xd(14, 920, 960, STEEL, 1175, z, 14, 3) for z in (138, 192)])
P("os-pedal", "line", *lines([(930, 1170, 138), (860, 1080, 180), (900, 940, 260), (1200, 900, 300)], [(930, 1170, 192), (840, 1070, 240), (890, 920, 300), (1200, 880, 330)], r=6))
P("os-pedal", "throttle", *grow(take("accel_6"), 1.01))
P("os-pedal", "button", *sens((1060, 1360, 120), (0, 1, 0)), *sens((1060, 1360, 180), (0, 1, 0)))
P("os-shift", "lever", *take("shift_271", "shift_272"), *lever((1980, 1250, 420), BLK))
P("os-shift", "cable", *take("shift_274"), *cables((1980, 1240, 420), (2010, 960, 200)), *cables((1900, 1240, 420), (1900, 960, 180)))
P("os-shift", "pto", *take("ptolever_275", "ptolever_276", "ptolever_277"))
P("os-shift", "console", box(1820, 2220, 1110, 1330, 350, 460, BLK, 16), box(1810, 2230, 1330, 1342, 344, 466, COAT, 4))
P("os-shift", "unit", *cbox(1960, 2100, 1120, 1160, 480, 600))
P("os-shift", "switch", *rock((2110, 1350, 400), (1, 0, 0), (0, 0.2, 1), 2), *loomp([(2110, 1330, 420), (2160, 1200, 470), (2100, 1150, 520)], 7, 15))
P("os-shift", "alarm", *sound((2520, 1200, 300)))
P("os-hyd", "multi", *joy((1980, 1700, -480)))
P("os-hyd", "rock", *take("armrest_250"), *[g for g in (yd(24, 1760, 1778, BLK, 1720, -350, 22, 4), yd(18, 1778, 1784, YEL, 1720, -350, 20, 2))])
P("os-hyd", "lever", *take("scvlever_280"), *take("armrest_253"))
P("os-hyd", "cable", *take("scvlever_281"))
P("os-hyd", "switch", *grow(take("switch_214", "switch_219"), 1.004), *rock((1830, 1764, -350), (1, 0, 0), (0, 0.1, 1), 3))
P("os-hyd", "remote", *both_(box(2950, 3034, 1410, 1500, 772, 790, BLK, 6), *[zd(12, 788, 798, c, 2992, 1430 + k * 44, 14, 2) for k, c in ((0, YEL), (1, YEL))]))
P("os-hyd", "creep", *lever((2120, 1240, 420), (0.95, 0.45, 0.1)))
P("os-hyd", "hand", *grow(take("parking_170", "parking_171"), 1.004))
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
e-block_crank e-block_piston e-block_cam e-block_balancer e-block_pulley e-head_rocker e-head_valve e-head_head e-gear_lift e-gear_lift-2 e-gear_wheel e-oil_pump e-oil_fill e-oil_vent e-water_pump
e-water_pulley e-water_thermo e-fuel_pump e-fuel_inj e-air_turbo e-air_intake e-elec_alt e-elec_aid e-elec_sensor e-elec_sensor-3 e-elec_sensor-4 e-kit_gasket ea-cool_belt ea-cool_ac ea-ac_sensor
ea-air_hose ea-cold_aid ea-cold_fuel el-batt_sensor el-ecu_mount dt-pq_direct dt-pq_planet dt-pq_pbrake dt-pq_clutch dt-pq_output dt-pq_pinion dt-pq_park dt-pq_shift dt-pq_sensor dt-range_pinion
dt-range_shift dt-range_park dt-range_sensor dt-gear_house dt-gear_pbrake dt-gear_pinion dt-gear_park dt-gear_pedal dt-gear_ctrl dt-ivt_hydro dt-ivt_shaft dt-ivt_ctrl dt-opt_creeper dt-opt_shaft
dt-opt_clutch dt-opt_shift dt-opt_sensor dt-mfwd_clutch dt-mfwd_brake dt-oil_gauge dt-oil_gauge-2 ra-diff_gear ra-diff_house ra-diff_lock ra-diff_oil ra-diff_sensor ra-brake_bleed ra-brake_bleed-2
fa-axle_joint fa-shaft_susp hy-pump_drive ri-pto_clutch ri-pto_gear ri-pto_shift-2 ri-pto_gauge-2 ri-pto_valve ri-pto_sensor-2 ri-pto_oil ri-tbr_mount fi-hitch_acc fi-hitch_valve fi-pto_pulley
fi-pto_parts ch-hood_cover cb-trim_elec cb-seat_belt cb-seat_wire os-cons_key os-cons_clutch os-pedal_clutch os-pedal_button os-shift_switch os-hyd_creep
""".split())
named = {n: re.sub(r"(-\d+)?$", r"_in\1", n, count=1) if n in INNER else n for n in mesh2}

if __name__ == "__main__":
    export(sys.argv[1], *(pictures() if "pics" in sys.argv else ({named[n]: m for n, m in mesh2.items()}, [(named[n],) * 2 + (at,) for n, _, at in nodes2])))
