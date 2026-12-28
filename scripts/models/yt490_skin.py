"""YT490 계열 트랙터의 겉모습 (yt490.py가 마지막에 dress()로 부른다).

부품을 찾는 이름은 그대로 두고 겉에 보이는 조각만 실물 사진(YT488A · YT5101)에서 읽은 선으로 다시 그린다. 앞 · 양옆 사진 다섯 장의 카메라 자리를 풀어서 특징점의 자리를 얻었고,
바퀴 사이와 캐빈 자리는 yt490.py의 것에 맞췄다. 잰 값이 아니라 비율이다. 얀마 글자와 마크는 넣지 않는다.
jd6m.py가 yt490.py의 조각을 빌려 쓰므로 yt490.py의 옛 조각은 고치지 않고, 여기서 새로 그려 바꿔 끼운다.

좌표는 yt490.py와 같다: x 뒤, y 위, z 왼쪽 (mm).
"""
import math

import numpy as np

import tractor as T
from panels import Skin, cuts, dots, far, fill, fold, net, normals2, outline, plate, recess, through, trace, within
from tractor import *  # noqa: F403

CHROME, WHITE_, LENS, MESH, MESHD, WIREC = (0.74, 0.765, 0.785), (0.86, 0.90, 0.95), (0.10, 0.16, 0.275), (0.105, 0.105, 0.115), (0.45, 0.028, 0.06), (0.17, 0.175, 0.19)
MESHC = (0.56, 0.04, 0.08)                               # 윗판의 붉은 그물
PLAS = (0.17, 0.175, 0.19)                               # 결이 있는 검은 플라스틱 (흙받이 · 통 · 발판 틀)


def again(name):
    """같은 이름의 옛 조각을 지운다. 이어서 put · pair로 새로 그린다."""
    for n, s, _ in [q for q in T.nodes if q[0] == name or (q[0].startswith(name + "-") and q[0][len(name) + 1:].isdigit())]:
        T.mesh.pop(s, None) if s.startswith(name + "~") else None
    T.nodes[:] = [q for q in T.nodes if not (q[0] == name or (q[0].startswith(name + "-") and q[0][len(name) + 1:].isdigit()))]
    T.made.pop(name, None)


def quad(p, color, out=None):
    """네 점(또는 여러 점)의 평평한 면."""
    p = np.asarray(p, float)
    n = np.cross(p[1] - p[0], p[2] - p[0])
    n = n / np.linalg.norm(n)
    t = [(0, i, i + 1) for i in range(1, len(p) - 1)]
    if out is not None and n @ np.asarray(out, float) < 0:
        n, t = -n, [x[::-1] for x in t]
    return Raw(p, np.tile(n, (len(p), 1)), color, t)


def mould(rows, color, close=True, cap=True, vote=False):
    """단면들을 이은 덩어리: 완만한 모서리는 이어 보이고 꺾인 곳은 각지게. 단면마다 점의 수가 같다."""
    g = np.array(rows, float)
    m, k = g.shape[:2]
    cen = g.mean(1)
    fn = np.zeros((m - 1, k if close else k - 1, 3))
    for i in range(m - 1):
        for j in range(fn.shape[1]):
            a, b, c, d = g[i, j], g[i, (j + 1) % k], g[i + 1, (j + 1) % k], g[i + 1, j]
            n = np.cross(c - a, d - b)
            if n @ ((a + b + c + d) / 4 - (cen[i] + cen[i + 1]) / 2) < 0:
                n = -n
            fn[i, j] = n / max(np.linalg.norm(n), 1e-9)
    if vote:                                             # 심하게 비틀린 덩어리: 바깥쪽을 면마다가 아니라 전체의 감긴 방향으로 정한다
        raw = np.array([[np.cross(g[i + 1, (j + 1) % k] - g[i, j], g[i + 1, j] - g[i, (j + 1) % k]) for j in range(fn.shape[1])] for i in range(m - 1)])
        q = raw / np.maximum(np.linalg.norm(raw, axis=2, keepdims=True), 1e-9)
        fn = q * (1 if (fn * q).sum() > 0 else -1)
    p, nn, t = [], [], []
    for i in range(m - 1):
        for j in range(fn.shape[1]):
            f, b = fn[i, j], len(p)
            for ii, jj in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)):
                acc = np.zeros(3)
                for u in (ii - 1, ii):
                    for v in (jj - 1, jj):
                        v2 = v % k if close else v
                        if 0 <= u < m - 1 and 0 <= v2 < fn.shape[1] and fn[u, v2] @ f > 0.72:
                            acc += fn[u, v2]
                p.append(g[ii, jj % k]); nn.append(acc / max(np.linalg.norm(acc), 1e-9))
            a, bb, c, d = p[b:b + 4]
            for tri in ((0, 1, 2), (0, 2, 3)):
                q = np.array([p[b + x] for x in tri])
                w = np.cross(q[1] - q[0], q[2] - q[0])
                if np.linalg.norm(w) > 1e-6:
                    t.append(tuple(b + x for x in (tri if w @ f > 0 else tri[::-1])))
    out = [Raw(p, nn, color, t)]
    if cap and close:
        out += [quad(g[0], color, cen[0] - cen[1]), quad(g[-1], color, cen[-1] - cen[-2])]
    return join(out)


def ring2(w, h, r, k=3):
    """모서리가 둥근 네모 단면의 점들 (가운데 0, 0)."""
    r = min(r, w / 2 - 0.01, h / 2 - 0.01)
    return [(sx * (w / 2 - r) + r * math.cos(a), sy * (h / 2 - r) + r * math.sin(a)) for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for a in np.radians(a0 + np.linspace(0, 90, k + 1))]


def tubeq(path, w, h, r, color, up=(0, 1, 0), k=2, bend=0):
    """모서리가 둥근 각관을 길을 따라 (바깥 손잡이, 팔). w는 옆, h는 up 쪽. 크기는 하나거나 점마다."""
    q = bent(path, bend) if bend else np.asarray(path, float)
    d = np.gradient(q, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    w, h = np.broadcast_to(w, len(q)), np.broadcast_to(h, len(q))
    rows = []
    for i in range(len(q)):
        s = np.cross(d[i], up); s /= max(np.linalg.norm(s), 1e-9)
        v = np.cross(s, d[i])
        rows.append([q[i] + s * a + v * b for a, b in ring2(w[i], h[i], r, k)])
    return mould(rows, color)


# ── 본네트 옆판과 앞얼굴: 한 장의 굽은 면. T는 가운데(0)에서 모서리(360)를 돌아 옆(1750)까지 펼친 길, 다른 하나는 높이 y ──
TS = [360, 460, 620, 820, 1070, 1370, 1750]
Z2 = through([(880, 146), (922, 168), (1020, 240), (1092, 306), (1155, 314), (1266, 308), (1353, 300), (1500, 292)])           # 앞모서리의 반폭
X2 = through([(880, -622), (922, -618), (1020, -592), (1092, -556), (1155, -528), (1266, -482), (1353, -452), (1500, -430)])
ZS = [through(q) for q in (
    [(880, 170), (922, 205), (1020, 274), (1092, 330), (1155, 338), (1266, 334), (1353, 326), (1500, 318)],
    [(880, 205), (928, 240), (1013, 288), (1064, 322), (1110, 338), (1250, 342), (1349, 334), (1440, 324), (1500, 318)],
    [(880, 262), (928, 288), (1000, 318), (1064, 340), (1156, 356), (1260, 360), (1350, 352), (1440, 339), (1520, 322)],
    [(880, 300), (928, 322), (1060, 351), (1200, 366), (1350, 368), (1450, 357), (1546, 332), (1600, 318)],
    [(880, 330), (928, 345), (1100, 361), (1300, 371), (1400, 371), (1500, 362), (1592, 337), (1650, 318)],
    [(880, 345), (1100, 362), (1300, 371), (1430, 371), (1540, 362), (1636, 339), (1700, 318)])]
XS = [lambda y: X2(y) + 96, *[(lambda v: lambda y: np.full(np.shape(y), float(v)))(v) for v in (-300, -100, 150, 450, 852)]]
PHI = through([(0, 0), (0.12, 0.012), (0.33, 0.085), (0.51, 0.217), (0.68, 0.40), (0.83, 0.633), (0.957, 0.90), (1, 1)])


def body0(t, y):
    """꺾임과 주름을 넣기 전의 면."""
    t, y = np.asarray(t, float), np.asarray(y, float)
    z2, x2 = Z2(y), X2(y)
    k = np.clip(np.abs(t) / 360, 0, 1)
    xf, zf = -634 + (x2 + 634) * PHI(k), z2 * k
    zv, xv = np.stack([z2, *[f(y) for f in ZS]], -1), np.stack([x2, *[f(y) for f in XS]], -1)
    j = np.clip(np.searchsorted(TS, np.abs(t), side="right") - 1, 0, len(TS) - 2)
    ts = np.array(TS, float)
    a, b = ts[j], ts[j + 1]
    u = (np.abs(t) - a) / (b - a)
    pick = lambda v, i: np.take_along_axis(v, i[..., None], -1)[..., 0]

    def hermite(v):
        s = np.diff(v, axis=-1) / np.diff(ts)
        m = np.zeros_like(v)                              # 가운데 점의 기울기. 모서리(첫 두 점)는 꺾인 채로 둔다
        m[..., 0], m[..., 1], m[..., -1] = s[..., 0], s[..., 1], s[..., -1]
        h = np.diff(ts)
        for i in range(2, v.shape[-1] - 1):
            m[..., i] = (s[..., i - 1] * h[i] + s[..., i] * h[i - 1]) / (h[i - 1] + h[i])
        p, q, sj = pick(v, j), pick(v, j + 1), pick(s, np.minimum(j, s.shape[-1] - 1))
        m0, m1 = np.where(j == 0, sj, pick(m, j)), np.where(j == 0, sj, pick(m, j + 1))
        w = b - a
        return p * (1 + 2 * u) * (1 - u) ** 2 + q * u * u * (3 - 2 * u) + m0 * w * u * (1 - u) ** 2 - m1 * w * u * u * (1 - u)
    face = np.abs(t) <= 360
    return np.stack([np.where(face, xf, hermite(xv)), y, np.where(face, zf, hermite(zv)) * np.where(t < 0, -1, 1)], -1)


smooth_ = lambda a, b, v: (lambda k: k * k * (3 - 2 * k))(np.clip((v - a) / (b - a), 0, 1))
LINE1 = through([(-430, 1274), (-330, 1307), (-150, 1364), (88, 1438), (157, 1461), (280, 1483)])       # 위 통풍구 위의 접힌 선 (뒤로 가며 사라진다)
LINE2 = through([(-440, 1152), (-384, 1172), (-46, 1251), (40, 1278), (170, 1306)])                     # 두 통풍구 사이의 접힌 선
FLANGE = np.array([(-60, 1560), (-96, 1500), (-128, 1452), (-190, 1408), (-330, 1361), (-440, 1322), (-700, 1322), (-700, 1560)], float)   # 헤드라이트를 두른 도톰한 테


def relief(p):
    x, y = p[..., 0], p[..., 1]
    d1, d2 = LINE1(x) - y, LINE2(x) - y
    dip = lambda d, w: np.where(d > 0, d / w * np.exp(1 - d / w), 0.0)       # 선에서 바로 꺾여 들어갔다가 아래로 가며 서서히 돌아온다
    out = -10 * dip(d1, 36) * smooth_(280, 40, x) * smooth_(-430, -350, x) * smooth_(0, 26, y - LINE2(x))
    out -= 11 * dip(d2, 40) * smooth_(175, -30, x) * smooth_(-445, -380, x)
    q = np.stack([x, y], -1).reshape(-1, 2)
    d = far(q, FLANGE) * np.where(within(q, FLANGE), 1, -1)
    out += (6.0 * smooth_(-12, 12, d) * smooth_(-90, -210, q[:, 0]) * smooth_(-520, -440, q[:, 0])).reshape(x.shape)
    return out - 6 * smooth_(974, 968, y) * smooth_(250, 200, np.abs(p[..., 2])) * (x < -560)


def body(t, y):
    p = body0(t, y)
    e = 2.0
    n = np.cross(body0(t + e, y) - body0(t - e, y), body0(t, y + e) - body0(t, y - e))
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    n *= np.where((n * np.stack([np.where(np.abs(t) < 300, -1.0, 0), 0 * y, np.sign(t) + 0.0], -1)).sum(-1, keepdims=True) < 0, -1, 1)
    return p + n * relief(p)[..., None]


BODY = Skin(body, lambda p: np.c_[np.where(np.abs(p[:, 2]) < 250, -1.0, -0.15), np.zeros(len(p)), np.where(np.abs(p[:, 2]) < 250, 0.0, np.sign(p[:, 2]))])
BASE = Skin(body0, BODY.out)                               # 주름이 없는 면 (곧은 선을 그을 때)
TT = np.linspace(360, 1750, 1400)


def zy(z, y, *r):
    """앞에서 본 자리 (z, y) → 면 위의 (T, y)."""
    return (360 * z / float(Z2(y)), y, *r)


def xy(x, y, *r):
    """옆에서 본 자리 (x, y) → 면 위의 (T, y)."""
    return (float(np.interp(x, body0(TT, np.full(len(TT), float(y)))[:, 0], TT)), y, *r)


XC = through([(830, 1637), (508, 1600), (129, 1546), (-145, 1508), (-300, 1488), (-445, 1462), (-640, 1400)])                 # 꺾인 모서리(윗판의 가장자리)의 높이
XT = through([(830, 1816), (499, 1793), (246, 1768), (10, 1741), (-213, 1692), (-308, 1648), (-393, 1592), (-478, 1530), (-562, 1470), (-627, 1433), (-660, 1412)])   # 가운데 등줄기
XW = through([(830, 339), (508, 337), (129, 334), (-145, 331), (-300, 325), (-445, 313), (-660, 300)])
SEC = through([(0, 1), (0.02, 0.9985), (0.30, 0.955), (0.55, 0.885), (0.72, 0.76), (0.86, 0.465), (0.94, 0.20), (1.0, 0.0), (1.02, -0.06)])   # 가운데 1 → 모서리 0


def crown(x, s):
    k = np.abs(s) / 480
    c = XC(x)
    return np.stack([x, c + (XT(x) - c) * SEC(np.minimum(k, 1.02)), XW(x) * k * np.where(s < 0, -1, 1)], -1)


TOP = Skin(crown, (0, 1, 0))
_nose = through([(0, -644), (60, -632), (120, -606), (180, -569), (235, -519), (275, -459), (303, -385)])
NOSE = [(z, float(_nose(z))) for z in (0, 22, 44, 66, 88, 110, 132, 154, 176, 196, 216, 234, 250, 264, 276, 287, 296, 303)] + [(311, -347), (318, -310)]    # 위에서 본 앞코 (z, x)


def sz(x, z):
    return 480 * z / float(XW(x))


def bonnet():
    seam = lambda q: np.abs(q[:, 1]) < 1e-6
    # 윗판: 가운데 등줄기에서 나눠 한쪽만 그린다. 앞코는 그릴 위로 나온 챙
    top = [(852, 0), (-644, 0), *[(x, sz(x, z)) for z, x in NOSE[1:]], (-210, 478), (-145, 480), (129, 480), (508, 480), (852, 480, 30)]
    win = [(-26, 346, 26), (-88, 436, 24), (-150, 436), (-240, 434), (-330, 424, 60), (-420, 378, 90), (-500, 246, 90), (-543, 66, 22), (-534, 48, 12), (-52, 78, 30)]
    hole = outline(win, 0, 24)
    out = [plate(TOP, top, [win], TRED, 58, 34, 5, 24, 0, [[(x, 5) for x in np.linspace(842, -600, 40)], *[[(x, q) for x in np.linspace(842, -330, 34)] for q in (300, 345, 388, 412, 432, 456, 470)]], 8, lambda q: np.abs(q[:, 1]) < 1e-6)]
    out += [net(TOP, hole, MESHC, MESHD, 9.5, 4.2, -5, (28, -28), 42, 1.4)]
    # 옆판과 앞얼굴
    arch = [(830, 1436), (680, 1404), (560, 1378), (432, 1341), (350, 1300), (276, 1244), (210, 1186), (155, 1128), (112, 1062), (88, 1000), (78, 934)]
    b = [(0, 926), zy(100, 925), zy(166, 923, 6), (460, 924, 10), xy(-300, 930), xy(-100, 932), xy(78, 934, 8), *[xy(*q) for q in arch[-2:0:-1]], (1750, 1436, 4), (1750, 1630, 4), xy(508, 1593), xy(129, 1539), xy(-118, 1504, 6), xy(-150, 1482, 24),
         xy(-190, 1441, 40), xy(-330, 1393), xy(-440, 1354, 20), zy(286, 1347), zy(206, 1337), zy(178, 1337, 5), zy(168, 1329, 3), zy(224, 1322, 3), zy(236, 1303, 14), zy(233, 1250, 14), zy(219, 1232, 14), zy(156, 1166, 14), zy(146, 1134, 14), zy(136, 1046, 14), zy(127, 1026, 14), zy(108, 1013, 10), (0, 991)]
    ll = [zy(249, 1328, 6), zy(280, 1340, 10), zy(291, 1334, 12), zy(300, 1273), zy(311, 1159), zy(309, 1095, 16), zy(290, 1068, 16), zy(238, 1022, 12), zy(218, 1019), zy(150, 1016, 8), zy(145, 1026, 6), zy(156, 1143, 14), zy(167, 1167, 14), zy(240, 1236, 14), zy(252, 1257, 14)]
    uvo, uvi = [(90, 1435), (-318, 1308), (-394, 1169), (-46, 1249)], [(45, 1418), (-306, 1300), (-352, 1184), (-28, 1262)]
    lvo, lvi = [(-62, 1200), (-408, 1118), (-456, 1022), (-150, 1062)], [(-84, 1186), (-398, 1111), (-422, 1032), (-140, 1072)]
    o = lambda q, r: outline([xy(*p, k) for p, k in zip(q, r)], 0, 34)
    H = [o(uvo, (6, 22, 4, 10)), o(lvo, (6, 20, 4, 10))]

    def match(a, q, r):                                   # 바깥 윤곽의 점마다 안쪽 윤곽의 짝
        c = np.array([xy(*p) for p in q])
        base = np.array([xy(*p) for p in r])
        out_ = []
        for p in a:                                       # 네 모서리로 정한 자리 옮김 (바깥 네모 → 안쪽 네모)
            w = 1 / np.maximum(np.linalg.norm(c - p, axis=1), 1e-6)
            u, v = quv(c, p)
            out_.append((base[0] * (1 - u) + base[1] * u) * (1 - v) + (base[3] * (1 - u) + base[2] * u) * v)
        return np.array(out_)
    fold_ = [[xy(x, float(LINE1(x)) - d) for x in np.linspace(270, -420, 28)] for d in (-1.5, 1.5, 18, 36)] + [[xy(x, float(LINE2(x)) - d) for x in np.linspace(165, -436, 24)] for d in (-1.5, 1.5, 20, 40)]
    fold_ += [[(t, y) for y in np.linspace(930, 1340, 16)] for t in (357, 363, 456, 464)] + [[zy(z, y) for z in np.linspace(0, 205, 9)] for y in (975, 967)]
    fold_ += [[xy(x + k * 5, y - k * 10) for x, y in FLANGE[1:6]] for k in (-1.2, 0, 1.2)]
    n_ = []
    for h, q, r in zip(H, (uvo, lvo), (uvi, lvi)):
        k, w = normals2(h)
        inn = match(h, q, r)
        n_ += [recess(BODY, h, inn, TRED, 0.0, 26, 8), net(BODY, inn, MESH, WIREC, 10.5, 3.4, -31, (15, -75), 90, 1.2)]
    out += [half(b, ll, H, fold_), *n_]
    # 앞 그물: 위 그릴과 큰 그릴을 한 장으로 (붉은 테 뒤에 들어가 있다)
    g = outline([(0, 1424), zy(100, 1430), zy(178, 1332), zy(246, 1332), zy(250, 1250), zy(232, 1226), zy(170, 1162), zy(160, 1134), zy(150, 1042), zy(118, 1002), (0, 982)], 0, 60)
    out += [net(BODY, g, MESH, WIREC, 9.0, 3.0, -26, (0, 90), 70, 1.0)]
    out += [mould([[BODY.at([zy(z + dx * 7.5, y + dx * 5)], d)[0][0] for dx, d in ((-1, -22), (-1, -3), (-0.55, 2), (0.55, 2), (1, -3), (1, -22))] for z, y in ((103, 1432), (122, 1406), (146, 1370), (174, 1328))], TRED)]
    out += [sweep(trace(BASE, [(0, 1301), zy(60, 1310), zy(118, 1321), zy(172, 1332)], -13, 30), 3.6, TRED, 6)]
    # 크롬 날개와 가운데 단검: 앞으로 각이 선 칼 모양
    P = lambda z, y, d: BODY.at([zy(z, y)], d)[0][0]
    wing = lambda z, hi, lo, un, d: [P(z, hi, -8), P(z, hi, d * 0.55), P(z, lo, d), P(z, un, d * 0.45), P(z, un, -8)]
    out += [mould([wing(34, 1291, 1270, 1259, 21), wing(110, 1309, 1293, 1284, 17), wing(190, 1328, 1318, 1312, 12), wing(283, 1349, 1346, 1343, 6)], CHROME)]
    out += [mould([[(-634 + 26, y0 + 2, 0), (-634 - 27, y0 - 12, 0), (-634 - 24, y1 - 13, 0), (-634 + 26, y1, 0)][::1], [P(34, y0, -20), P(34, y0, 21), P(34, y1, 21), P(34, y1, -20)]], COAT, True, False) for y0, y1 in ((1295, 1257),)]
    for y in (1287, 1276, 1265):
        out += [mould([[(-634 - 29, y - 12, 0), (-634 - 30, y - 18, 0), (-634 - 10, y - 18, 0), (-634 - 10, y - 12, 0)], [P(35, y, 23), P(35, y - 6.5, 23), P(35, y - 6.5, 0), P(35, y, 0)]], CHROME, True, False)]
    dag = [(1246, 19, 30), (1180, 16.5, 28), (1111, 13, 25), (1050, 10, 22), (1000, 7, 18), (984, 0.6, 12)]
    out += [quadstrip([[(-634 - d, y, 0) for y, w, d in dag], [P(w, y, d * 0.38) for y, w, d in dag], [P(w, y, -14) for y, w, d in dag]], CHROME, (-1, 0, 0.6))]
    # 옆판 밑으로 보이는 검은 가림판
    out += [grid([[BODY.at([q], -20)[0][0], BODY.at([q], -26)[0][0] * (1, 0, 1) + (0, 836, 0)] for q in [(0, 930), zy(90, 930), zy(158, 930), (460, 930), xy(-300, 932), xy(-100, 934), xy(60, 936)]], PLAS, (-0.6, 0, 1))]
    # 턱 밑의 검은 테, 윗판과 옆판 사이의 검은 고무
    out += [tubeq(trace(BODY, [(0, 917), zy(100, 916), zy(160, 914), (450, 914), xy(-300, 920), xy(60, 924)], -8, 60), 16, 15, 5, PLAS)]
    out += [sweep(TOP.at([(x, 474) for x in np.linspace(842, -300, 16)], -16)[0], 9, MESH, 6)]
    pair("bonnet_236", *out)
    # 등줄기 위의 은색 칼 장식
    y = lambda x: float(XT(x))
    bl = [[(x, y(x) - 6, -w), (x, y(x) + h * 0.45, -w), (x, y(x) + h, 0), (x, y(x) + h * 0.45, w), (x, y(x) - 6, w)] for x, w, h in ((-222, 15, 3), (-206, 17, 13), (-150, 16.5, 15), (60, 14, 14), (180, 11, 12), (222, 7, 5))]
    put("bonnet_236", mould(bl, CHROME), box(40, 150, y(95) + 12, y(95) + 15, -4, 4, COAT, 0).turn((0, 0, 1), 5.5, (95, y(95) + 13, 0)))


def quv(c, p):
    """네모 c(0→1이 u, 0→3이 v) 안의 점 p의 (u, v)."""
    u, v = 0.5, 0.5
    for _ in range(12):
        f = (c[0] * (1 - u) + c[1] * u) * (1 - v) + (c[3] * (1 - u) + c[2] * u) * v - p
        fu = (c[1] - c[0]) * (1 - v) + (c[2] - c[3]) * v
        fv = (c[3] * (1 - u) + c[2] * u) - (c[0] * (1 - u) + c[1] * u)
        d = np.linalg.solve(np.array([fu, fv]).T, f)
        u, v = u - d[0], v - d[1]
    return min(1, max(0, u)), min(1, max(0, v))


def quadstrip(cols, color, out):
    """세로줄들 사이를 잇는 각진 면들 (줄 사이는 꺾인다)."""
    r = []
    for a, b in zip(cols, cols[1:]):
        for i in range(len(a) - 1):
            q = np.array([a[i], b[i], b[i + 1], a[i + 1]], float)
            if np.linalg.norm(np.cross(q[1] - q[0], q[2] - q[0])) < 1e-3:
                q = q[[0, 2, 3, 1]]
            r.append(quad(q, color, out))
    return join(r)


def half(b, ll, H, folds):
    """붉은 옆판 + 앞얼굴 테: 바깥 윤곽과 등 구멍은 둥글게 접고, 통풍구는 비스듬한 테와 바로 만난다."""
    free = lambda q: np.abs(q[:, 0]) < 1e-6
    out, loops = [], []
    for i, q in enumerate((b, ll)):
        q = outline(q, 0, 30)
        n, w = normals2(q, free)
        n = -n if i else n
        base = q + n * 4
        loops.append(base)
        out.append(fold(BODY, base, n, w, TRED, 4, 17, 3))
    return join(fill(BODY, loops[0], [loops[1], *H], TRED, 44, 0.0, folds, 7), *out)


def lamps():
    """헤드라이트: 앞은 우묵한 반사판과 전구, 옆은 길게 감긴 빛 띠. 아래쪽 등은 붉은 테 속에 들어앉은 렌즈."""
    out = []
    a1, a2, a3, a4 = [np.array(p, float) for p in ((-601, 1434, 120), (-494, 1443, 319), (-456, 1354, 342), (-563, 1343, 206))]
    n = np.cross(a2 - a1, a4 - a1); n /= np.linalg.norm(n)
    n = n if n[0] < 0 else -n
    Q = lambda u, v, d=0.0: (a1 * (1 - u) + a2 * u) * (1 - v) + (a4 * (1 - u) + a3 * u) * v - n * d
    ring = lambda k, d, k2=None: [Q(k, k2 or k, d), Q(1 - k, k2 or k, d), Q(1 - k, 1 - (k2 or k), d), Q(k, 1 - (k2 or k), d)]
    frame = [ring(0, 34), ring(0, 0), ring(0.022, -4, 0.05), ring(0.05, -4, 0.12), ring(0.06, 6, 0.14)]
    for (a, b), c in zip(zip(frame, frame[1:]), (PLAS, WHITE_, WHITE_, CHROME)):
        for i in range(4):
            q = np.array([a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]])
            m = np.mean([*a, *b], axis=0)
            out.append(quad(q, c, (q.mean(0) - m) if c is not CHROME else (m - q.mean(0)) + n * 5))
    us, vs = np.linspace(0.06, 0.94, 41), np.linspace(0.14, 0.86, 9)
    dep = lambda u, v: 6 + 50 * (1 - max(abs(u - 0.5) / 0.44, abs(v - 0.5) / 0.36) ** 2.2) + (5.5 if round((u - 0.06) / 0.022) % 2 else 0.0) * min(1, (1 - max(abs(u - 0.5) / 0.44, abs(v - 0.5) / 0.36)) * 5)
    g = np.array([[Q(u, v, dep(u, v)) for v in vs] for u in us])
    r = surf(g, lambda i, j: CHROME)
    out.append(r if (r.n @ n).mean() > 0 else Raw(r.p, -r.n, r.c, r.t[:, ::-1]))
    c = Q(0.5, 0.48, 40)
    out += [spin([(40, 4), (43, 12), (40, 22), (34, 24), (30, 6), (40, 4)], CHROME, c, n, 30), drum(15, 0, 34, STEEL, c, n, 20, 4), drum(11, 34, 37, (0.5, 0.53, 0.57), c, n, 18, 2), spin([(27, 2), (27, 8), (0, 12)], WHITE_, c, n, 24)]
    # 옆으로 감긴 띠: 위는 흰 빛 띠, 아래는 어두운 크롬
    s = lambda t, a, b: np.asarray(a, float) * (1 - t) + np.asarray(b, float) * t
    tops, mids, lows = [], [], []
    for t in np.linspace(0, 1, 9):
        x = -494 + 349 * t
        z = float(body0(np.array(xy(x, float(XC(x)) - 14)[0]), np.array(float(XC(x)) - 14.0))[2]) if x > -330 else 0
        zt = np.interp(x, [-494, -456, -400, -330, -250, -145], [319, 326, 333, 337, 338, 334])
        yt = np.interp(x, [-494, -460, -145], [1443, 1453, 1501])
        xb = np.interp(t, [0, 0.8, 0.93, 1], [-456, -196, -160, -147]); yb = np.interp(xb, [-456, -196, -160, -147], [1354, 1441, 1478, 1499])
        zb = np.interp(xb, [-456, -400, -330, -196, -147], [342, 345, 347, 345, 336])
        tp, bt = np.array((x, yt, zt)), np.array((xb, yb, zb))
        tops.append(tp); lows.append(bt); mids.append(tp * 0.36 + bt * 0.64 + (0, 0, 9 * (1 - t ** 3)))
    tops, mids, lows = map(np.array, (tops, mids, lows))
    lay = lambda A, B, c, off=0.0: grid([A + (0, 0, off), B + (0, 0, off)], c, (0, 0, 1))
    out += [lay(tops, mids, WHITE_), lay(mids, lows, CHROME)]
    i0, i1 = tops * 0.72 + mids * 0.28, tops * 0.25 + mids * 0.75
    k = [1, 2, 3, 4, 5, 6]
    loop = [*i0[k], *i1[k][::-1]]
    out += [sweep(np.array([*loop, loop[0]]) + (0, 0, 1.0), 1.6, GREY, 5), sweep(mids + (0, 0, 0.5), 2.2, CHROME, 5), sweep(tops, 2.6, WHITE_, 5), sweep(lows + (0, 0, -1), 3.2, COAT, 5)]
    # 윗면: 챙 밑으로 올라가는 맑은 덮개
    rear = np.array([(-470, 1478, 200), (-400, 1492, 262), (-300, 1500, 300), (-145, 1503, 322)])
    fr = np.array([a1, Q(0.45, 0), Q(0.8, 0), a2])
    out += [grid([fr, fr * 0.5 + rear * 0.5 + (0, 3, 0), rear], WHITE_, (0, 1, 0)), grid([tops[::2][:5], (tops[::2][:5] + (0, 2, -30))], WHITE_, (0, 1, 0))]
    # 아래쪽 등
    F = lambda pts: outline([zy(*p) for p in pts], 0, 26)
    base = F([(251, 1327, 6), (280, 1338, 10), (289, 1332, 12), (298, 1273), (309, 1159), (307, 1095, 16), (288, 1070, 16), (237, 1024, 12), (218, 1021), (152, 1018, 8), (147, 1026, 6), (158, 1143, 14), (169, 1166, 14), (242, 1235, 14), (254, 1256, 14)])
    n2, w2 = normals2(base)
    out += [plate(BODY, [tuple(q) for q in base], (), CHROME, 48, 26, 3, 24, 0, (), 0, None, -13, 2)]
    band = F([(255, 1322, 5), (276, 1331, 8), (281, 1322), (287, 1262, 10), (264, 1230, 10), (199, 1139, 12), (189, 1075, 6), (188, 1027, 4), (157, 1026, 4), (167, 1140, 12), (177, 1161, 12), (249, 1230, 12), (260, 1253, 12)])
    out += [plate(BODY, [tuple(q) for q in band], (), WHITE_, 40, 26, 3, 12, 0, (), 0, None, -3, 2)]
    out += [strands(BODY, band, 7.0, 2.2, GREY, -2.2, 22)]
    edge = F([(292, 1330, 6), (299, 1273), (308, 1160), (306, 1097, 14), (287, 1073, 14), (236, 1027, 10), (196, 1026, 4), (197, 1036), (232, 1037, 10), (279, 1080, 12), (296, 1102, 12), (298, 1160), (290, 1262)])
    out += [plate(BODY, [tuple(q) for q in edge], (), WHITE_, 40, 26, 2.5, 10, 0, (), 0, None, -5, 2)]
    c, nn = BODY.at([zy(247, 1136)], -12)
    c, d = c[0], nn[0] * 0.75 + np.array((-1, 0, 0)) * 0.25
    d /= np.linalg.norm(d)
    out += [spin([(37, -8), (41, 0), (40, 9), (35, 11), (32, 3)], CHROME, c, d, 32), spin([(32, 1), (30, 7), (24, 13), (14, 17), (0, 18.5)], (0.40, 0.48, 0.58), c, d, 28, True)]
    for y0, h in ((1086, 11), (1068, 9)):
        out += [plate(BODY, [zy(207, y0 - h, 3), zy(207, y0 + h - 4, 3), zy(262 if y0 > 1080 else 246, y0 + h, 3), zy(256 if y0 > 1080 else 236, y0 - h, 3)], (), CHROME if y0 > 1080 else WHITE_, 60, 40, 2, 12, 0, (), 0, None, -1, 2)]
    pair("headlamp_220", *out)


def grid(rows, color, out):
    """점 줄들을 이은 매끈한 면."""
    r = surf(np.array(rows, float), lambda i, j: color)
    return r if (r.n @ np.asarray(out, float)).mean() > 0 else Raw(r.p, -r.n, r.c, r.t[:, ::-1])


def strands(s, loop, pitch, w, color, off, deg=0):
    """윤곽 안을 채우는 가는 줄무늬 (빛 띠의 결)."""
    d = np.array((math.cos(math.radians(deg)), math.sin(math.radians(deg)))); m = np.array((-d[1], d[0]))
    c, R = loop.mean(0), np.linalg.norm(loop - loop.mean(0), axis=1).max() + 5
    out = []
    for v in np.arange(-int(R / pitch), int(R / pitch) + 1) * pitch:
        a, b = c + m * v - d * R, c + m * v + d * R
        for t0, t1 in cuts(loop, a, b):
            q = np.array([a + (b - a) * t for t in (t0 + 0.004, t1 - 0.004)])
            p0, n0 = s.at(q - m * w / 2, off); p1, _ = s.at(q + m * w / 2, off)
            out.append(quad([p0[0], p0[1], p1[1], p1[0]], color, n0[0]))
    return join(out)


def sidecover():
    """본네트 뒤쪽 아래의 검은 구멍판: 둥근 아치를 따라 도톰한 테, 가운데는 벌집 구멍."""
    arch = [(830, 1428), (680, 1396), (560, 1370), (432, 1333), (350, 1292), (276, 1236), (212, 1180), (160, 1122), (118, 1058), (95, 998), (86, 934)]
    o = [*[xy(*q) for q in arch], xy(200, 910, 14), xy(520, 900, 20), (1750, 900, 14)]
    pill_ = [xy(x, y, 30) for x, y in ((620, 1236), (760, 1236), (760, 1322), (620, 1322))]
    out = [plate(BODY, o, (), PLAS, 90, 40, 5, 20, 0, (), 6, None, -7, 2)]
    hole = outline([xy(*q) for q in ((818, 1372), (680, 1346), (560, 1318), (440, 1284), (360, 1240), (300, 1190), (262, 1150), (300, 1120), (300, 1040), (440, 1000), (560, 960), (818, 960))], 14, 60)
    out += [dots(BODY, hole, 21, 7.6, MESH, -5.6, [outline(pill_, 0, 20)])]
    out += [plate(BODY, pill_, (), PLAS, 60, 24, 4, 14, 0, (), 0, None, 4, 2)]
    out += [plate(BODY, [xy(*q) for q in ((250, 1158, 16), (178, 1090, 16), (150, 1000, 16), (262, 992, 16), (276, 1100, 16))], (), PLAS, 60, 30, 5, 14, 0, (), 0, None, 2, 2)]
    for x, y in ((700, 1280), (470, 1190), (780, 1010)):
        p, n = BODY.at([xy(x, y)], -6)
        out += [drum(17, 0, 13, PLAS, p[0], n[0], 20, 4), drum(9, 12, 16, COAT, p[0], n[0], 8, 2)]
    pair("sidecover_237", *out)


def shift(x=0.0, y=0.0, z=0.0, sz=1.0):
    m = np.diag((1.0, 1.0, sz, 1.0))
    m[:3, 3] = x, y, z
    return m


FIT = {**{f"ecu_E{i}": shift(y=90) for i in (21, 22)}, "oilcooler_199": shift(sz=0.76), "radiator_2": shift(sz=0.77), "radiator_19": shift(sz=0.75), "oilcooler_198": shift(sz=0.80), "condenser_320": shift(y=36, sz=0.74), "hoodframe_234": shift(sz=0.84), "meter_339": shift(x=190, y=-40), "aircleaner_20": shift(sz=0.90), "hoodframe_235": shift(sz=0.92), "ecu_E19": shift(x=70, y=90, z=-30), "ecu_E20": shift(x=70, y=90, z=-40), "scr_E24": shift(x=-46, y=-62), "horn_335": shift(x=-150, y=68)}
TUCK = ("harness_205", "condenser_320", "fuel_16", "radiator_2", "radiator_19", "oilcooler_198", "oilcooler_199", "water_E13")     # 보닛 앞쪽의 밑단 밖으로 나온 자리만 안으로 눌러 넣는 조각


GLYPH = {                                               # 획으로 그린 글자: 너비와 (0~1 높이의) 획들
    "Y": (0.72, [[(0, 1), (0.36, 0.48), (0.72, 1)], [(0.36, 0.52), (0.36, 0)]]),
    "T": (0.68, [[(0, 0.91), (0.68, 0.91)], [(0.34, 0.95), (0.34, 0)]]),
    "5": (0.60, [[(0.60, 0.91), (0.09, 0.91), (0.09, 0.57), (0.44, 0.57), (0.51, 0.49), (0.51, 0.17), (0.43, 0.09), (0, 0.09)]]),
    "1": (0.34, [[(0, 0.80), (0.16, 0.90), (0.25, 0.90), (0.25, 0)]]),
    "3": (0.60, [[(0, 0.91), (0.43, 0.91), (0.51, 0.83), (0.51, 0.60), (0.44, 0.52), (0.14, 0.52)], [(0.44, 0.52), (0.51, 0.44), (0.51, 0.17), (0.43, 0.09), (0, 0.09)]]),
    "A": (0.74, [[(0.03, 0), (0.37, 0.97), (0.71, 0)], [(0.16, 0.28), (0.58, 0.28)]])}


def badge(word="YT5113A", x0=560.0, y0=1510.0, h=46.0):
    """옆판의 도톰한 은색 모델 이름. 앱의 모형에는 넣지 않고 홈페이지 사진에만 쓴다."""
    out = []
    for s in (1, -1):                                    # 오른쪽은 뒤집어 찍히지 않게 따로 놓는다
        x = 0.0
        w = sum(GLYPH[c][0] + 0.20 for c in word) * h
        for c in word:
            for st in GLYPH[c][1]:
                q = np.array(st) * h
                t = np.gradient(q, axis=0)
                t = np.array([q[1] - q[0], *[(q[i] - q[i - 1]) / np.linalg.norm(q[i] - q[i - 1]) + (q[i + 1] - q[i]) / np.linalg.norm(q[i + 1] - q[i]) for i in range(1, len(q) - 1)], q[-1] - q[-2]])
                t /= np.linalg.norm(t, axis=1, keepdims=True)
                e = np.array([(q[min(i + 1, len(q) - 1)] - q[max(min(i, len(q) - 2), 0)]) for i in range(len(q))])
                e /= np.linalg.norm(e, axis=1, keepdims=True)
                k = np.c_[-t[:, 1], t[:, 0]]
                k *= np.minimum(1.6, 1 / np.maximum(0.4, np.abs((k * np.c_[-e[:, 1], e[:, 0]]).sum(1))))[:, None]
                rows = []
                for a, b in zip(q, k):
                    row = []
                    for u, d in ((-4.4, 0), (-4.0, 3.6), (-2.6, 4.8), (2.6, 4.8), (4.0, 3.6), (4.4, 0)):
                        c_ = a + b * u
                        dx = x + c_[0] + c_[1] * 0.20
                        row.append(BODY.at([xy(x0 + dx if s > 0 else x0 + w - dx, y0 + c_[1])], d - 0.6)[0][0])
                    rows.append(row)
                out.append(mould(rows, CHROME) if s > 0 else mould([[(p[0], p[1], -p[2]) for p in r_] for r_ in rows], CHROME))
            x += (GLYPH[c][0] + 0.20) * h
    put("bonnet_236", *out)


def dress(name=False):
    """yt490.py가 다 그린 뒤 겉 조각을 새것으로 바꾼다. name이면 옆판에 모델 이름을 붙인다."""
    for n in ("bonnet_236", "headlamp_220", "sidecover_237"):
        again(n)
    bonnet(); lamps(); sidecover()
    if name:
        badge()
    import yt490_outer
    yt490_outer.dress()
    # 새 겉판 밖으로 비집고 나오는 속 부품을 조금 옮긴다
    for i, (n, s, m) in enumerate(T.nodes):
        base = n.split("-")[0]
        if base in FIT:
            k = np.eye(4) if m is None else np.array(m, float)
            T.nodes[i] = (n, s, FIT[base] @ k)
        if base in TUCK:
            q = T.mesh[s]
            e = FIT.get(base, np.eye(4))[2, 2]
            p = q.p.copy()
            lim = (206 + 110 * np.clip((p[:, 0] + 80) / 140, 0, 1) + 100 * np.clip((p[:, 1] - 900) / 250, 0, 1)) / e
            on = p[:, 0] < 60
            p[on, 2] = np.clip(p[on, 2], -lim[on], lim[on])
            T.mesh[s] = Raw(p, q.n, q.c, q.t)
