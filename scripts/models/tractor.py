"""트랙터 모형이 같이 쓰는 색과 그리는 도구 (yt490.py, ym359.py). kit.py 위에 얹는다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 앞차축, y = 0은 땅.
모형마다 한 번씩 따로 돌리므로 mesh · nodes · made는 이 파일의 것을 그대로 채워 쓴다.
"""
import math

import numpy as np

from kit import *  # noqa: F403

TRED, COAT, CAP, CREAM, CLOTH = (0.66, 0.04, 0.085), (0.15, 0.155, 0.17), (0.13, 0.135, 0.15), (0.75, 0.685, 0.43), (0.215, 0.22, 0.235)   # CAP(검은 플라스틱)이 이보다 어두우면 화면이 고무로 알고 흙먼지를 입힌다
LOAD, ORANGE, GEAR = (0.84, 0.30, 0.17), (0.88, 0.42, 0.08), (0.50, 0.53, 0.56)


mesh, nodes, made = {}, [], {}
cos, sin, pi = math.cos, math.sin, math.pi


def place(name, shape, m=None):
    made[name] = made.get(name, 0) + 1
    nodes.append((name if made[name] == 1 else f"{name}-{made[name]}", shape, m))


def put(name, *raws):
    shape = f"{name}~{made.get(name, 0) + 1}"
    mesh[shape] = join(*raws)
    place(name, shape)


def pair(name, *raws):
    """왼쪽에 그린 것을 오른쪽에도."""
    shape = f"{name}~{made.get(name, 0) + 1}"
    mesh[shape] = join(*raws)
    place(name, shape)
    place(name, shape, put_at(mirror=True))


def xd(r, a, b, color, y, z, n=18, c=0.0):
    return drum(r, min(a, b), max(a, b), color, (0, y, z), (1, 0, 0), n, c)


def yd(r, a, b, color, x, z, n=18, c=0.0):
    return drum(r, min(a, b), max(a, b), color, (x, 0, z), (0, 1, 0), n, c)


def zd(r, a, b, color, x, y, n=18, c=0.0):
    return drum(r, min(a, b), max(a, b), color, (x, y, 0), (0, 0, 1), n, c)


def skinz(points, z0, z1, color, t=5):
    """옆에서 본 꺾인 선을 폭 방향으로 민 얇은 판."""
    p = np.asarray(points, float)
    d = np.gradient(p, axis=0)
    n = np.c_[-d[:, 1], d[:, 0]] / np.linalg.norm(d, axis=1)[:, None]
    return side([*map(tuple, p + n * t / 2), *map(tuple, (p - n * t / 2)[::-1])], z0, z1, color)


def planar(points, o, u, v, t, color):
    """o에서 u, v로 펼친 면의 윤곽을 두께 t로."""
    u, v = np.asarray(u, float), np.asarray(v, float)
    u, v = u / np.linalg.norm(u), v / np.linalg.norm(v)
    w = np.cross(u, v)
    m = np.array([u, v, w])
    r = slab(points, -t / 2, t / 2, color, "z")
    return Raw(r.p @ m + np.asarray(o, float), r.n @ m, r.c, r.t)


def rod(a, b, r, color=SILVER, n=10):
    return sweep([a, b], r, color, n)


def wire(points, r=6, color=WIRE, n=26, k=6):
    return sweep(curve(points, n), r, color, k)


def coil(a, b, r, w, turns, color=STEEL, m=8, k=5):
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    u = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0)); u /= np.linalg.norm(u)
    v = np.cross(d, u)
    t = np.linspace(0, turns * 2 * pi, int(turns * m) + 1)
    return sweep(a + (b - a) * (t / t[-1])[:, None] + r * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * v), w, color, k)


def gear(x, y, z, r, w, color=GEAR, n=None):
    """x축에 끼운 기어."""
    return sprocket(r, w, color, (x, y, z), n or max(14, int(r / 3.6)), (1, 0, 0), r * 0.34)


def bearing(x, y, z, r, w=20):
    return join(spin([(r * 0.62, x - w / 2), (r, x - w / 2), (r, x + w / 2), (r * 0.62, x + w / 2), (r * 0.62, x - w / 2)], SILVER, (0, y, z), (1, 0, 0), 24), *[xd(r * 0.12, x - w * 0.3, x + w * 0.56, STEEL, y + r * 0.81 * cos(t), z + r * 0.81 * sin(t), 6) for t in np.arange(8) * pi / 4])


def shaft(y, z, x0, x1, r, gears=(), ends=True):
    """x축 방향 축: 단이 진 봉, 기어들 (x, 반지름, 폭), 양 끝 베어링."""
    out = [xd(r, x0, x1, STEEL, y, z, 16, 3), xd(r * 0.8, x0 - 26, x1 + 26, SILVER, y, z, 14, 3)]
    out += [gear(x, y, z, g, w) for x, g, w in gears]
    return out + ([bearing(x, y, z, r * 1.9, 18) for x in (x0 - 10, x1 + 10)] if ends else [])


def pack(x0, x1, y, z, r, k=7):
    """다판 클러치 뭉치: 통과 그 속에 겹친 판."""
    w = (x1 - x0) / (2 * k + 1)
    return [spin([(r * 0.5, x0), (r, x0), (r, x0 + w * 1.4), (r * 0.5, x0 + w * 1.4)], IRON, (0, y, z), (1, 0, 0), 28), *[xd(r * (0.96 if i % 2 else 0.88), x0 + w * (1.8 + i * 1.7), x0 + w * (2.9 + i * 1.7), IRON if i % 2 else HOT, y, z, 28) for i in range(k)], *[bar((x0 + w, y + r * 0.98 * cos(t), z + r * 0.98 * sin(t)), (x1, y + r * 0.98 * cos(t), z + r * 0.98 * sin(t)), 22, 7, IRON, (0, cos(t), sin(t))) for t in np.arange(6) * pi / 3]]


def bolts(points, axis, r=9, h=9, color=STEEL):
    return [hexbolt(p, axis, r, h, color) for p in points]


def circle(c, r, k, axis="z", start=0.0):
    """원 위에 고르게 놓인 자리."""
    t = np.arange(k) * 2 * pi / k + start
    x, y, z = c
    return [(x + r * cos(a), y + r * sin(a), z) if axis == "z" else (x, y + r * cos(a), z + r * sin(a)) if axis == "x" else (x + r * cos(a), y, z + r * sin(a)) for a in t]


def box(x0, x1, y0, y1, z0, z1, color, c=6):
    return block(min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), min(z0, z1), max(z0, z1), color, c)


def plug(p, d, s=16, color=CAP):
    """커넥터 하나."""
    d = np.asarray(d, float) / np.linalg.norm(d)
    return bar(p, np.asarray(p, float) + d * s * 1.9, s * 1.2, s, color, (0, 1, 0) if abs(d[1]) < 0.8 else (1, 0, 0))


def fitting(p, d, r=11):
    """호스 끝의 너트."""
    d = np.asarray(d, float) / np.linalg.norm(d)
    return drum(r, -4, 26, STEEL, p, d, 6)


def oil(points, r=9, color=CAP, n=30, ends=True):
    """유압 호스: 끝에 너트."""
    p = [np.asarray(q, float) for q in points]
    out = [sweep(curve(p, n), r, color, 9)]
    if ends:
        out += [fitting(p[0], p[1] - p[0], r * 1.35), fitting(p[-1], p[-2] - p[-1], r * 1.35)]
    return join(*out)


def hull(rows, paint):
    """앞뒤로 이은 겉판: 단면마다 (x, y, z) 점의 수가 같다. 바깥이 앞면이 되게 스스로 고치고, 안쪽 면도 어둡게 넣는다."""
    g = np.array(rows, float)
    s = surf(g, paint)
    mid = g.mean(1)[:, None]
    if ((np.cross(np.gradient(g, axis=1), np.gradient(g, axis=0))) * (g - mid)).sum() < 0:
        s = Raw(s.p, -s.n, s.c, s.t[:, ::-1])
    dark = np.where(np.abs(s.c - GLASS).max(1)[:, None] < 1e-6, s.c, (0.12, 0.12, 0.13))     # 유리는 안에서 봐도 유리
    return join(s, Raw(s.p - s.n * 5, -s.n, dark, s.t[:, ::-1]))


def tyre(R, W, r0, lugs, lug, color=CAP):
    """농용 바퀴: 바깥쪽이 +z. R 겉 반지름, W 폭, r0 휠 반지름, 여덟 팔 자로 번갈아 난 lugs 쌍의 높은 돌기."""
    b, h = R - lug, W / 2
    prof = [(r0, -h * 0.80), (r0 + 14, -h * 0.90), (r0 + (b - r0) * 0.42, -h), (r0 + (b - r0) * 0.74, -h * 0.97), (b - 18, -h * 0.90), (b, -h * 0.72), (b + 5, 0)]
    prof += [(r, -z) for r, z in prof[-2::-1]]
    out = [spin(prof, RUBBER, (0, 0, 0), (0, 0, 1), 54, True)]
    for i in range(lugs * 2):
        s = 1 if i % 2 else -1
        a = pi * i / lugs
        rows = []
        for t in np.linspace(0, 1, 6):
            z = s * (-0.05 * h + 1.02 * h * t)
            q = a + 0.42 * (1 - t) ** 1.25 * (560 / R)
            top = R - max(0, t - 0.8) * 5 * 26
            low = b - 14 - max(0, t - 0.62) * 230          # 옆으로 넘어와 어깨까지 덮는다
            w0, w1 = (0.044 + 0.014 * t) * 560 / R * 1.05, (0.031 + 0.013 * t) * 560 / R * 1.05
            rows.append([(rr * cos(q + w), rr * sin(q + w), z) for rr, w in ((low, w0), (top, w1), (top, -w1), (low, -w0))])
        out.append(loft(rows, color))
    return out


def wheel(R, r0, W, dish, hub, holes, color=CREAM):
    """휠: 바깥 테(림), 안으로 우묵한 원판과 창 넷, 볼트 자리."""
    h = W / 2
    out = [spin([(r0 + 14, h * 0.80), (r0 + 16, h * 0.86), (r0 - 4, h * 0.88), (r0 - 10, h * 0.72), (r0 - 26, h * 0.60), (r0 - 34, h * 0.22), (r0 - 54, h * 0.10), (r0 - 54, -h * 0.30), (r0 - 26, -h * 0.60), (r0 - 10, -h * 0.72), (r0 - 4, -h * 0.88), (r0 + 16, -h * 0.86), (r0 + 14, -h * 0.80)], color, (0, 0, 0), (0, 0, 1), 54)]
    inner = r0 - 40
    out += [spin([(hub * 0.62, dish - 7), (hub * 1.5, dish - 7), (hub * 1.9, dish + 12), (inner * 0.78, dish + 26), (inner * 0.78, dish + 38), (hub * 1.85, dish + 25), (hub * 1.45, dish + 6), (hub * 0.62, dish + 6)], color, (0, 0, 0), (0, 0, 1), 44)]
    for i in range(4):                                     # 테와 원판을 잇는 넓은 다리 넷
        a = i * pi / 2 + pi / 4
        rows = [[(rr * cos(a + s * w), rr * sin(a + s * w), dish + 26 + dz + k * 10) for s, k in ((-1, 0), (1, 0), (1, 1), (-1, 1))] for rr, w, dz in ((inner * 0.70, 0.62, 0), (inner * 0.86, 0.42, 4), (inner + 4, 0.30, -6))]
        out.append(loft(rows, color))
        out += bolts([((inner * 0.93) * cos(a + q), (inner * 0.93) * sin(a + q), dish + 36) for q in (-0.13, 0.13)], (0, 0, 1), 13, 14, SILVER)
    out += bolts(circle((0, 0, dish + 6), hub * 1.12, holes), (0, 0, 1), 13, 13, SILVER)
    return out


def tread(x0, x1, y, z0, z1):
    """은색 발판: 테두리와 오톨도톨한 구멍."""
    out = [flat([(x0 + 30, z1), (x1 - 30, z1), (x1, z1 - 40), (x1, z0), (x0, z0), (x0, z1 - 40)], y, y + 26, CASE)]
    return out + [yd(13, y + 26, y + 33, SILVER, x, z, 8, 2) for x in np.arange(x0 + 40, x1 - 20, 48) for z in np.arange(z0 + 30, z1 - 20, 46)]


def sect(x, hw, y0, y1, c=0.24):
    """미션 케이스 한 단면: 모를 깎은 네모."""
    k = min(hw, (y1 - y0) / 2) * 2 * c
    return [(x, y0, -hw + k), (x, y0, hw - k), (x, y0 + k, hw), (x, y1 - k, hw), (x, y1, hw - k), (x, y1, -hw + k), (x, y1 - k, -hw), (x, y0 + k, -hw)]


CASE_ = (0.20, 0.205, 0.22)                               # 검게 칠한 주물


def rib(x, hw, y0, y1, w=12, g=14, c=0.24):
    """케이스를 두른 갈비(플랜지)."""
    return loft([sect(x - w / 2, hw + g, y0 - g, y1 + g, c), sect(x + w / 2, hw + g, y0 - g, y1 + g, c)], CASE_)


VC = (0.62, 0.65, 0.67)


def valve(x0, x1, y0, y1, z, s, sol=4, color=VC):
    """옆에 붙은 밸브 뭉치: 알루미늄 몸통, 솔레노이드 줄, 막음 볼트."""
    w = (x1 - x0) / (sol + 0.4)
    return [box(x0, x1, y0, y1, z, z + s * 52, color, 5), *[g for i in range(sol) for g in (yd(15, y1, y1 + 62, CAP, x0 + w * (i + 0.7), z + s * 26, 16, 4), yd(17, y1 + 20, y1 + 48, CASE, x0 + w * (i + 0.7), z + s * 26, 16, 2), box(x0 + w * (i + 0.7) - 9, x0 + w * (i + 0.7) + 9, y1 + 26, y1 + 44, z + s * 40, z + s * 62, CAP, 2))], *bolts([(x, y, z + s * 52) for x in (x0 + 12, x1 - 12) for y in (y0 + 12, y1 - 12)], (0, 0, s), 8, 7), *[zd(9, z + s * 52, z + s * 60, STEEL, x0 + (x1 - x0) * k, (y0 + y1) / 2, 6) for k in (0.3, 0.5, 0.7)]]


def rail(points, z, w, h, color=COAT, zs=None):
    """옆에서 본 점들을 잇는 각진 기둥. zs는 점마다의 z."""
    p = [np.array((*q, z if zs is None else zs[i]), float) for i, q in enumerate(points)]
    return [bar(a - (b - a) / np.linalg.norm(b - a) * 4, b + (b - a) / np.linalg.norm(b - a) * 4, w, h, color, (0, 0, 1)) for a, b in zip(p, p[1:])]


def gum(points, r=9):
    return sweep(points, r, RUBBER, 6)
