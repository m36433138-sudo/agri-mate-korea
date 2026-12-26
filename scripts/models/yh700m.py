"""보통형(범용) 콤바인 YH700M 전체 3D 모형을 만든다 (src/assets/models/yh700m.glb.gz).

실행:  v/bin/python scripts/models/yh700m.py <나올 파일.glb>   (v는 front_axle.py 머리말의 가상환경)
줄이기: yr8d.py 머리말과 같다.

근거
- 부품책 0CNP7-M03920의 본체 그림 1–224와 엔진 그림 1–18: 그림 하나에 조각 하나. 그림은 모두 왼쪽 뒤에서 본 모습이라 가까운 끝이 왼쪽, 먼 끝이 오른쪽이다.
- 부품책 표에 적힌 기종은 YH700MA(KR)이다. 겉모습은 YH700MA의 신문 기사 사진(왼쪽 앞), 크기는 얀마가 밝힌 YH700M의 전장 · 전폭 · 전고 · 크롤러. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 같은 계열인 엔진 · 캐빈 · 미션 · 크롤러는 YH6115(combine.py), 선별부 · 오거 · 짚 확산은 YH1150(yh1150.py)에서 그린 것을 옮겨 온다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 예취날. 왼쪽에 피더하우스와 탈곡부, 오른쪽에 캐빈 · 엔진 · 곡물탱크.
이름: 묶음_그림 번호. 엔진 책은 앞에 E (src/lib/yh700m.ts와 같아야 한다).
"""
import math
import os
import pickle
import re
import sys

import numpy as np

from kit import *  # noqa: F403

mesh, nodes, made = {}, [], {}
HOLE = (0.055, 0.06, 0.07)
cos, sin, pi = math.cos, math.sin, math.pi


def put(unit, *raws, fig=None, lid=False):
    name = (f"{unit}_{fig}" if fig else unit) + ("_lid" if lid else "")
    made[name] = made.get(name, 0) + 1
    if made[name] > 1:
        name = f"{name}-{made[name]}"
    mesh[name] = join(*raws)
    nodes.append((name, name, None))


# ══ 다른 모형에서 옮겨 오는 조각 ══════════════════════════════════════════════
def borrow():
    cache = os.path.join(os.environ["MODEL_CACHE"], "yh700m-parts.pkl") if os.environ.get("MODEL_CACHE") else None
    if cache and os.path.exists(cache):
        return pickle.load(open(cache, "rb"))
    keep_argv, sys.argv = sys.argv, sys.argv[:2]
    import combine
    import yh1150
    sys.argv = keep_argv
    got = {("C", n): combine.mesh[m] for n, m, tf in combine.nodes if tf is None and not re.match(r"^h[a-z]+$", n)}
    got.update({("Y", n): yh1150.mesh[m] for n, m, tf in yh1150.nodes if tf is None})
    if cache:
        pickle.dump(got, open(cache, "wb"))
    return got


old = borrow()


def names(book, *want):
    return [r for w in want for (b, k), r in old.items() if b == book and (k == w or k.startswith(w + "-") or (w.endswith("*") and k.startswith(w[:-1])))]


def bend(v, knots):
    """꺾은선으로 늘이고 줄인다 (끝은 이어서). 값과 기울기."""
    a, b = np.array([k[0] for k in knots], float), np.array([k[1] for k in knots], float)
    i = np.clip(np.searchsorted(a, v) - 1, 0, len(a) - 2)
    s = (b[i + 1] - b[i]) / (a[i + 1] - a[i])
    return b[i] + (v - a[i]) * s, s


def warp(r, **axes):
    p, n = r.p.copy(), r.n.copy()
    for k, axis in enumerate("xyz"):
        if axes.get(axis):
            p[:, k], s = bend(r.p[:, k], axes[axis])
            n[:, k] = n[:, k] / s
    ln = np.linalg.norm(n, axis=1, keepdims=True)
    return Raw(p, n / np.where(ln < 1e-9, 1, ln), r.c, r.t)


C = lambda *w, d=(0, 0, 0), **k: [warp(r, **k).move(*d) if k else r.move(*d) for r in names("C", *w)]   # YH6115
TW_ = dict(x=[(2039, 1600), (5060, 3900)], y=[(565, 575), (1404, 1250), (1712, 1500), (2391, 1960)], z=[(-120, -46), (14, 75), (930, 895), (1187, 1126)])
Y = lambda *w, d=(0, 0, 0), **k: [warp(r, **(k or TW_)).move(*d) for r in names("Y", *w)]                # YH1150 (탈곡부 자리로)
painted = lambda r, color: Raw(r.p, r.n, color, r.t)


# ══ 그리는 도구 ═════════════════════════════════════════════════════════
def z2(x, y, r, a, b, color, n=22, c=0.0):
    return drum(r, a, b, color, (x, y, 0), (0, 0, 1), n, c)


def ax(r, a, b, color, y, z, n=22, c=0.0):
    return drum(r, a, b, color, (0, y, z), (1, 0, 0), n, c)


def wheels(a, ra, b, rb, z):
    ring = lambda c, r, n: [(c[0] + r * cos(t), c[1] + r * sin(t)) for t in np.arange(n) * 2 * pi / n]
    return vloop(convex(ring(a, ra + 3, 20) + ring(b, rb + 3, 16)), z, 22, 8, 11, CHAIN)


def chain3(*w, z):
    pts = [(x + (r + 3) * cos(t), y + (r + 3) * sin(t)) for x, y, r in w for t in np.arange(18) * pi / 9]
    return vloop(convex(pts), z, 22, 8, 11, CHAIN)


def lefty(a, b, *k):
    r = screw((a[0], a[1], -a[2]), (b[0], b[1], -b[2]), *k)
    return Raw(r.p * (1, 1, -1), r.n * (1, 1, -1), r.c, r.t[:, ::-1])


def arc(x, y, r, a, b, n):
    return [(x + r * cos(math.radians(t)), y + r * sin(math.radians(t))) for t in np.linspace(a, b, n)]


def bearing(x, y, z, s=1, r=46, color=CASE):
    return [flange((x, y, z + s * 5), (0, 0, s), r * 2, 9, color), z2(x, y, r * 0.62, min(z, z + s * 30), max(z, z + s * 30), color, 18, 4)]


def gear(r, z0, z1, x, y, color=GREY, teeth=None):
    return sprocket(r, z1 - z0, color, (x, y, (z0 + z1) / 2), teeth or max(12, int(r / 4)), (0, 0, 1), r * 0.45)


def spring(a, b, r=13):
    return hose([a, b], r, STEEL, 9, 8, 8)


def panel(points, z, color, t=8, inset=0.93):
    """바깥이 왼쪽인 겉 커버: 가장자리가 접힌 판."""
    p = np.asarray(points, float); c = p.mean(0)
    k = lambda f, dz: [(*(c + (q - c) * f), z + dz) for q in p]
    return [loft([k(1, -34), k(1, -4), k(0.985, 0)], color), side([tuple(c + (q - c) * inset) for q in p], z - 1, z + t, color)]


# ══ 예취대 ════════════════════════════════════════════════════════════
ZH = 1010.0                                            # 옆판
FZ = (110.0, 650.0)                                    # 피더하우스 좌우
AX, AY = 520.0, 455.0                                  # 플랫폼 오거 축
Q = (900.0, 480.0)                                     # 플랫폼 구동축 (예취대 뒤)
PV = (880.0, 830.0)                                    # 승강암이 매달린 자리
SP = [(40, 200), (120, 390), (300, 560), (420, 740), (840, 790), (840, 205), (600, 165), (180, 170)]
pan = [(60, 222), (230, 208), *arc(AX, AY, 262, 218, 332, 12), (826, 440)]
hf = [side(SP, ZH, ZH + 7, BLACK), side(SP, -ZH - 7, -ZH, BLACK), bar((815, 770, -ZH), (815, 770, ZH), 70, 80, FRAME), bar((812, 226, -ZH), (812, 226, ZH), 60, 60, FRAME)]
hf += [bar((822, 250, z), (822, 740, z), 50, 44, FRAME) for z in (-ZH + 34, -640, -240, FZ[0] - 34, FZ[1] + 34, ZH - 34)]
hf += [sheet([(806, 470, a), (806, 470, b), (806, 735, b), (806, 735, a)], BLACK, 5) for a, b in ((-ZH, FZ[0]), (FZ[1], ZH))]
hf += [sheet([(832, 520, a), (832, 520, b), (832, 660, b), (832, 660, a)], MESHC, 4) for a, b in ((-600, -280), (-200, 60), (700, 940))]
hf += [shell(pan, -ZH, FZ[0], PLATE, 5), shell(pan[:-3], FZ[0], FZ[1], PLATE, 5), shell(pan, FZ[1], ZH, PLATE, 5), *[block(842, 900, 700, 770, z - 26, z + 26, FRAME, 5) for z in (-ZH + 30, ZH - 30, -80)]]
put("headframe", *hf, *[shell([(150, 158), (270, 100), (560, 96), (690, 146)], z - 70, z + 70, IRON, 8) for z in (-820, -260, 330, 820)], fig="23")
# 리프트 암: 왼쪽 옆판의 암과 스프링, 가로 봉 둘, 고무판
la = [sweep([(868, y, -ZH + 40), (868, y, ZH + 30)], 11, STEEL, 10) for y in (330, 420)]
la += [g for x, y in ((420, 420), (560, 300)) for g in (side(pill((x, y), (x + 95, y + 48), 24, 16), ZH + 16, ZH + 28, FRAME), z2(x, y, 13, ZH, ZH + 40, STEEL, 12), spring((x + 95, y + 48, ZH + 34), (x + 190, y + 10, ZH + 34)), nut(x + 95, y + 48, ZH + 28))]
la += [sweep([(515, 468, ZH + 40), (560, 620, ZH + 40), (640, 700, ZH + 40)], 9, STEEL, 8), side([*arc(690, 560, 160, 70, 150, 9), *arc(705, 575, 128, 150, 70, 9)], ZH + 30, ZH + 38, FRAME)]
put("liftarm", *la, *[sheet([(846, 250, a), (846, 250, b), (900, 330, b), (900, 330, a)], RUBBER, 7) for a, b in ((-900, -520), (-460, -120))], fig="24")

# 예취날
kz = np.linspace(-ZH + 34, ZH - 34, 27)
gd = [bar((44, 232, -ZH), (44, 232, ZH), 40, 12, IRON), bar((64, 248, -ZH), (64, 248, ZH), 22, 8, STEEL)]
for z in kz:
    gd += [loft([[(x, y + dy * h, z + dz * w) for dy, dz in ((-1, -1), (-1, 1), (1, 1), (1, -1))] for x, y, h, w in ((38, 232, 11, 15), (-20, 234, 10, 12), (-86, 230, 3, 3))], GOLD)]
gd += [sheet([(50, 242, z - 36), (50, 242, z + 36), (-44, 242, z)], BLADE, 3) for z in (kz[:-1] + kz[1:]) / 2]
put("knife", *gd, bar((280, 254, -ZH + 20), (20, 252, -ZH + 20), 10, 34, IRON), *[bar((56, 254, z), (20, 256, z), 26, 8, IRON) for z in np.linspace(-900, 900, 7)], fig="25")

# 예취날 구동 (오른쪽 빨간 덮개 속)
KB, KX, KY = -ZH - 118, 330.0, 420.0
put("knifedrive", pulley(*Q, 58, KB - 14, KB + 14, IRON), belt([(KX, KY, 78), (*Q, 56)], KB, 17, 11), pulley(760, 560, 36, KB - 13, KB + 13, STEEL), side(pill(Q, (760, 560), 28, 18), KB + 18, KB + 27, FRAME), sweep([(800, 540, KB + 34), (800, 290, KB + 34)], 7, STEEL, 8), spring((800, 530, KB + 34), (800, 440, KB + 34), 14), bar((212, 410, -ZH - 46), (212, 280, -ZH - 80), 24, 32, IRON, (0, 0, 1)), *[bar((x, 268, -ZH - 90), (x, 268, -ZH - 30), 7, 28, STEEL) for x in (196, 228)], sweep([(212, 268, -ZH - 34), (212, 262, -ZH + 22)], 9, STEEL, 10), fig="26")
put("knifedrive", block(258, 400, 350, 484, -ZH - 84, -ZH - 9, CASE, 22), disc(52, -ZH - 94, -ZH - 82, CASE, (KX, KY, 0), (0, 0, 1), 22), pulley(KX, KY, 80, KB - 15, KB + 15, IRON), sweep([(KX, KY, -ZH - 80), (KX, KY, KB - 20)], 14, STEEL, 12), disc(42, 398, 414, CASE, (0, 414, -ZH - 46), (1, 0, 0), 20), disc(32, 232, 260, CASE, (0, 414, -ZH - 46), (1, 0, 0), 20), sweep([(194, 414, -ZH - 46), (408, 414, -ZH - 46)], 14, STEEL, 12), hexbolt((300, 486, -ZH - 46), (0, 1, 0), 11, 14), fig="27")

# 디바이더: 옆판 앞에 붙는 흰 세모 뿔
def divider(s):
    a = s * (ZH + 8)
    cone = loft([[(x, y0 + (y1 - y0) * v, a + s * w * u) for u, v in ((0, 0), (1, 0.05), (1, 0.45), (0.1, 1), (0, 1))] for x, y0, y1, w in ((-585, 178, 190, 6), (-330, 182, 330, 60), (-60, 186, 476, 104), (110, 190, 520, 96))], WHITE)
    horn = [(300, 200), (60, 196), (-40, 210), (-60, 330), (20, 470), (130, 560), (300, 600)]
    return [cone, side(horn, a, a + s * 7, BLACK), sweep([(-300, 196, a + s * 20), (260, 190, a + s * 20)], 10, FRAME, 8), bar((130, 540, a + s * 14), (300, 640, a + s * 14), 30, 10, FRAME), shell([(-60, 186), (60, 160), (200, 164)], a - s * 10, a + s * 60, IRON, 6)]


put("divider", *divider(1), *divider(-1), fig="28")
RC = [(885, 700), (560, 640), (110, 420), (60, 300), (150, 176), (560, 142), (885, 190)]
put("sidecover", side(RC, -ZH - 158, -ZH - 150, RED), loft([[(x, y, z) for x, y in RC] for z in (-ZH - 150, -ZH - 12)], REDD, False), *[bar((*a, -ZH - 160), (*b, -ZH - 160), 12, 12, REDD, (0, 0, 1)) for a, b in (((880, 560), (420, 520)), ((420, 520), (150, 330)))], block(560, 640, 440, 456, -ZH - 164, -ZH - 156, BLACK, 3),
    side([(420, 720), (830, 760), (830, 230), (590, 190), (410, 330)], ZH + 52, ZH + 58, BLACK), *[nut(x, y, ZH + 58) for x, y in ((450, 700), (800, 730), (800, 270), (440, 340))], fig="30")

# 플랫폼 오거
AR = 128.0
put("paug", drum(AR, -ZH + 34, ZH - 34, PLATE, (AX, AY, 0), n=30, axis=(0, 0, 1)), lefty((AX, AY, -ZH + 34), (AX, AY, FZ[0] - 20), 232, 380, PLATE, 40, 22, 4), screw((AX, AY, FZ[1] + 20), (AX, AY, ZH - 34), 232, 380, PLATE, 40, 22, 4),
    *[g for i, z in enumerate(np.linspace(FZ[0] + 40, FZ[1] - 40, 5)) for t in (i * 1.05, i * 1.05 + pi) for g in (sweep([(AX - 32 + 50 * cos(t), AY + 20 + 50 * sin(t), z), (AX + 238 * cos(t), AY + 238 * sin(t), z)], 8, STEEL, 8), disc(16, AR - 2, AR + 13, CASE, (AX, AY, z), (cos(t), sin(t), 0), 12))],
    *[disc(56, AR - 6, AR + 5, STEEL, (AX, AY, z), (cos(t), sin(t), 0), 20) for z, t in ((-700, 1.1), (180, 2.2), (760, 0.9))], fig="32")
put("paug", *[g for s in (1, -1) for g in (z2(AX, AY, 118, *sorted((s * (ZH - 32), s * (ZH - 22))), IRON, 26), side([(AX - 84, AY - 90), (AX + 84, AY - 90), (AX + 84, AY + 90), (AX - 84, AY + 90)], *sorted((s * (ZH + 9), s * (ZH + 17))), FRAME), *bearing(AX, AY, s * (ZH + 17), s, 42), nut(AX + 60, AY + 70, s * (ZH + 17), s))], sweep([(AX, AY, -ZH - 40), (AX, AY, -ZH + 160)], 18, STEEL, 12), hexbolt((AX, AY - 90, ZH + 24), (0, -1, 0), 9, 60, STEEL), fig="33")
put("paug", *[sheet([(x0, y0, z), (x1, y1, z), (x1, y1, z - s * 60), (x0, y0, z - s * 90)], BODY, 5) for s, z in ((1, ZH - 6), (-1, -ZH + 6)) for (x0, y0), (x1, y1) in zip(arc(AX + 10, AY - 10, 268, 8, 88, 7), arc(AX + 10, AY - 10, 268, 8, 88, 7)[1:])], fig="34")
PZ = -ZH - 50
put("augdrive", sprocket(122, 12, GREY, (AX, AY, PZ), 34, (0, 0, 1), 36), chain3((AX, AY, 118), (*Q, 48), z=PZ), sprocket(44, 11, GREY, (740, 575, PZ), 13, (0, 0, 1), 18), side([(690, 540), (790, 540), (790, 690), (740, 720), (690, 690)], PZ + 12, PZ + 20, FRAME), nut(AX, AY, PZ - 12, -1, 22, STEEL), bar((720, 700, PZ + 16), (720, 700, PZ + 36), 12, 60, FRAME), fig="31")
put("headshaft", sweep([(*Q, 100), (*Q, KB - 22)], 18, STEEL, 14), sweep([(*Q, 20), (*Q, -ZH + 90)], 30, BLACK, 16), *bearing(*Q, 36, 1), *bearing(*Q, -ZH - 8, -1), sprocket(48, 12, GREY, (*Q, PZ), 15, (0, 0, 1), 28), sprocket(46, 11, GREY, (*Q, 84), 14, (0, 0, 1), 26), hexbolt((*Q, KB - 22), (0, 0, -1), 15, 14), sheet([(850, 400, -ZH - 8), (960, 400, -ZH - 8), (960, 400, -ZH - 40), (850, 400, -ZH - 40)], BLACK, 5), fig="15")

# ══ 릴 ═══════════════════════════════════════════════════════════════
CX, CY, RR, RE = 290.0, 985.0, 430.0, 905.0
RA = [math.radians(18 + 72 * i) for i in range(5)]
bat = [(CX + RR * cos(t), CY + RR * sin(t)) for t in RA]


def star(z, s):
    out = [ringed(112, 13, BLACK, (CX, CY, z), (0, 0, 1), 34, 8), z2(CX, CY, 100, z - 4, z + 4, BLACK, 30), *[z2(CX + 78 * cos(t), CY + 78 * sin(t), 11, z + s * 4 - 1, z + s * 4 + 1, HOLE, 10) for t in np.arange(10) * pi / 5]]
    for t in RA:
        c_, s_ = cos(t), sin(t)
        q = lambda r, w: (CX + r * c_ - w * s_, CY + r * s_ + w * c_)
        out += [side([q(100, -34), q(RR - 20, -24), q(RR + 14, -18), q(RR + 14, 18), q(RR - 20, 24), q(100, 34)], z - 9, z + 9, BLACK), side([q(170, -12), q(330, -10), q(330, 10), q(170, 12)], z + s * 9 - 1, z + s * 9 + 1, HOLE), sweep([(*q(RR, 0), z - 26), (*q(RR, 0), z + 26)], 24, CASE, 14)]
    return out


ties = lambda z: [sweep([(*a, z), (*b, z)], 6, STEEL, 6) for a, b in zip(bat, bat[1:] + bat[:1])]
put("reel", sweep([(CX, CY, -ZH - 66), (CX, CY, ZH + 66)], 24, IRON, 14), *[side([(CX + 70 * cos(t + s), CY + 70 * sin(t + s)) for t in (0.5, 2.6, 4.7) for s in (0,)], z - 5, z + 5, IRON) for z in (-RE + 24, RE - 24)], *star(RE, 1), *ties(RE + 20), fig="16")
put("reel", *star(-RE, -1), *ties(-RE - 20), fig="17")
wire = lambda x, y, z: sweep([(x + 6, y + 18, z), (x + 24, y - 6, z), (x + 10, y - 90, z), (x - 14, y - 190, z), (x - 40, y - 262, z)], 4, STEEL, 6, False)
put("reel", *[g for x, y in bat for g in (sweep([(x, y, -RE - 34), (x, y, RE + 34)], 18, BLACK, 12), bar((x + 4, y + 26, -RE + 20), (x + 4, y + 26, RE - 20), 6, 32, BLACK), *[h for z in np.linspace(-RE + 60, RE - 60, 12) for h in (wire(x, y, z), z2(x, y, 25, z - 10, z + 10, STEEL, 10))])], fig="18")
put("reel", *[g for s in (1, -1) for g in (block(CX - 58, CX + 58, CY - 92, CY - 34, *sorted((s * (ZH + 30), s * (ZH + 92))), CASE, 9), block(CX - 40, CX + 40, CY - 34, CY + 36, *sorted((s * (ZH + 40), s * (ZH + 82))), IRON, 10), *[sweep([(CX + dx, CY - 40, s * (ZH + 61)), (CX + dx, CY + 50, s * (ZH + 61))], 7, STEEL, 8) for dx in (-26, 26)])], side(pill((CX, CY), (CX + 60, CY + 74), 26, 18), -ZH - 24, -ZH - 14, FRAME), fig="19")
arm = [(-30, 868), (-30, 908), (560, 918), (720, 905), (860, 868), (912, 812), (880, 790), (820, 806), (700, 850), (420, 862)]
put("reelarm", *[side(arm, *sorted((s * (ZH + 34), s * (ZH + 78))), BLACK) for s in (1, -1)], sweep([(*PV, -ZH - 90), (*PV, ZH + 84)], 27, FRAME, 16), *[side([(690, 900), (740, 890), (700, 812), (640, 812)], *sorted((s * (ZH + 28), s * (ZH + 34))), FRAME) for s in (1, -1)], bar((500, 918, ZH + 56), (500, 1010, ZH + 56), 24, 8, FRAME), bar((600, 918, -ZH - 56), (600, 1010, -ZH - 56), 24, 8, FRAME), fig="20")
put("reelarm", *[g for s in (1, -1) for g in (cylinder((700, 480, s * (ZH + 44)), (470, 868, s * (ZH + 44)), 24, RED), block(670, 730, 450, 508, *sorted((s * (ZH + 8), s * (ZH + 70))), FRAME, 6))], tube([(700, 460, ZH + 60), (850, 430, ZH + 20), (880, 380, 700), (880, 360, -700), (850, 430, -ZH - 20), (700, 460, -ZH - 60)], 9, WIRE, 60, 8), *[disc(14, -14, 14, BRASS, (880, 362, z), (0, 0, 1), 12) for z in (-120, 0, 120)], fig="46")
RZ = -ZH - 100
put("reeldrive", sprocket(112, 11, GREY, (*PV, RZ), 34, (0, 0, 1), 30), sprocket(44, 11, GREY, (780, 640, RZ), 13, (0, 0, 1), 18), chain3((*PV, 112), (*Q, 40), (780, 640, 40), z=RZ), z2(*PV, 40, RZ + 12, RZ + 34, CASE, 18, 4), nut(780, 640, RZ - 8, -1), fig="21")
put("reeldrive", sprocket(118, 10, GREY, (CX, CY, RZ - 4), 34, (0, 0, 1), 0), *[z2(CX, CY, 136, z - 2, z + 2, BLACK, 32) for z in (RZ - 16, RZ + 8)], *[sprocket(40, 10, GREY, (x, y, RZ - 4), 12, (0, 0, 1), 18) for x, y in ((610, 1010), (640, 900))], vloop(convex([(CX + 121 * cos(t), CY + 121 * sin(t)) for t in np.arange(24) * pi / 12] + [(PV[0] + 44 * cos(t), PV[1] + 44 * sin(t)) for t in np.arange(14) * pi / 7]), RZ - 4, 22, 8, 11, CHAIN), side(pill((610, 1010), (640, 900), 20, 20), RZ + 8, RZ + 16, FRAME), sweep([(360, 930, RZ + 24), (610, 950, RZ + 24)], 7, STEEL, 8), spring((440, 935, RZ + 24), (560, 946, RZ + 24), 12), fig="22")
RV = [(1010, 700), (1010, 860), (900, 1010), (420, 1130), (150, 1120), (130, 960), (190, 860), (620, 852), (820, 700)]
put("reelcover", side(RV, -ZH - 172, -ZH - 164, RED), loft([[(x, y, z) for x, y in RV] for z in (-ZH - 164, -ZH - 84)], REDD, False), block(640, 720, 1000, 1014, -ZH - 178, -ZH - 170, BLACK, 3), side([(850, 380), (1000, 400), (1000, 760), (850, 760)], -ZH - 84, -ZH - 78, BLACK), sheet([(1000, 400, -ZH - 80), (1000, 400, -ZH - 8), (1000, 760, -ZH - 8), (1000, 760, -ZH - 80)], BLACK, 5), fig="29")

# ══ 피더하우스 ══════════════════════════════════════════════════════════
HP = [(850, 240), (850, 690), (1330, 1262), (1490, 1318), (1570, 1280), (1592, 1160), (1560, 1000), (1440, 900), (1010, 330)]
FA, FB = (1015.0, 450.0), (1490.0, 1120.0)             # 앞 드럼 · 뒤 구동축
Z0, Z1 = FZ
put("feedhouse", side(HP, Z0 - 7, Z0, BLACK), side(HP, Z1, Z1 + 7, BLACK), shell(HP[1:5], Z0, Z1, BLACK, 6), bar((850, 690, Z0 - 20), (850, 690, Z1 + 20), 60, 36, FRAME), bar((852, 250, Z0 - 20), (852, 250, Z1 + 20), 40, 30, FRAME), *[bar((1050 + 200 * i, 925 + 235 * i, Z0 + 30), (1050 + 200 * i, 925 + 235 * i, Z1 - 30), 30, 14, FRAME) for i in range(2)], *[g for z, s in ((Z0 - 7, -1), (Z1 + 7, 1)) for g in bearing(*FB, z, s, 44)], fig="38")
put("feedhouse", sheet([(1012, 336, Z0 + 4), (1012, 336, Z1 - 4), (1438, 902, Z1 - 4), (1438, 902, Z0 + 4)], FRAME, 6), *[bar((1012 + 142 * i, 330 + 189 * i, Z0 + 4), (1012 + 142 * i, 330 + 189 * i, Z1 - 4), 24, 14, FRAME) for i in range(4)], sheet([(1190, 1108, 190), (1190, 1108, 570), (1310, 1250, 570), (1310, 1250, 190)], IRON, 8), *[bar((846, y, z), (846, y + 240, z), 60, 8, FRAME) for y, z in ((330, Z0 - 40), (330, Z1 + 40))], fig="43")
put("feedhouse", sheet([(1440, 896, Z0), (1440, 896, Z1), (1580, 960, Z1), (1580, 960, Z0)], IRON, 6), sheet([(1575, 958, Z0), (1575, 958, Z1), (1610, 900, Z1), (1610, 900, Z0)], RUBBER, 6), *[hexbolt((1505, 922, z), (0, -1, 0), 8, 8) for z in np.linspace(Z0 + 50, Z1 - 50, 5)], fig="42")
put("feedcover", sheet([(960, 838, 210), (960, 838, 550), (1120, 1028, 550), (1120, 1028, 210)], FRAME, 9), *[hexbolt((960 + 160 * u, 846 + 190 * u, z), (-0.76, 0.64, 0), 8, 8) for u in (0.08, 0.92) for z in (230, 530)], fig="37")
put("feedchain", *[drum(108 if i % 2 else 118, a, b, IRON, (*FA, 0), (0, 0, 1), 28) for i, (a, b) in enumerate(((Z0 + 24, 210), (210, 240), (240, 500), (500, 530), (530, Z1 - 24)))], *[z2(*FA, 150, z - 3, z + 3, PLATE, 28) for z in (Z0 + 16, Z1 - 16)], *[g for z, s in ((Z0 - 7, -1), (Z1 + 7, 1)) for g in (*bearing(*FA, z, s, 40), sweep([(FA[0] + 40, FA[1] + 34, z + s * 18), (FA[0] + 170, FA[1] + 200, z + s * 18)], 8, STEEL, 8))], fig="40")
ring = convex([(FA[0] + 128 * cos(t), FA[1] + 128 * sin(t)) for t in np.arange(20) * pi / 10] + [(FB[0] + 92 * cos(t), FB[1] + 92 * sin(t)) for t in np.arange(16) * pi / 8])
sl = smooth(ring, 118)
put("feedchain", *[vloop(ring, z, 34, 16, 14, CHAIN) for z in (180, 580)], *[bar((*p, 150), (*p, 610), 30, 24, IRON) for p in sl], fig="41")
put("feeddrive", sweep([(*FB, Z0 - 50), (*FB, Z1 + 150)], 21, STEEL, 14), *[sprocket(92, 14, GREY, (*FB, z), 16, (0, 0, 1), 34) for z in (180, 580)], z2(*FB, 62, 205, 555, BLACK, 24, 4), *[hexbolt((FB[0], FB[1] + 62, z), (0, 1, 0), 8, 8) for z in (260, 380, 500)], fig="39")
put("feeddrive", sprocket(78, 11, GREY, (*FB, 84), 22, (0, 0, 1), 26), chain3((*Q, 46), (*FB, 78), z=84), *[sprocket(38, 11, GREY, (x, y, 84), 12, (0, 0, 1), 16) for x, y in ((1140, 830), (1230, 760))], bar((1160, 900, 92), (1230, 700, 92), 40, 10, FRAME), sweep([(1130, 900, 90), (1090, 1010, 90)], 9, STEEL, 8), fig="35")
put("feedcover", side([(850, 430), (850, 560), (1420, 1230), (1500, 1240), (1590, 1180), (1580, 1060), (1500, 1010)], 44, 50, BLACK), shell([(850, 562), (1420, 1232), (1500, 1242), (1590, 1182)], 50, Z0 - 8, BLACK, 5), bar((870, 700, Z1 + 26), (1330, 1250, Z1 + 26), 30, 46, BLACK), fig="36")
put("revcase", block(1410, 1580, 1040, 1210, Z1 + 34, Z1 + 110, CASE, 26), z2(*FB, 74, Z1 + 108, Z1 + 130, CASE, 26, 6), sprocket(96, 13, GREY, (*FB, Z1 + 146), 26, (0, 0, 1), 34), nut(*FB, Z1 + 156, 1, 20, STEEL), block(1390, 1600, 1200, 1320, Z1 + 30, Z1 + 60, CASE, 12), block(1420, 1560, 1050, 1200, Z0 - 60, Z0 - 40, CASE, 10), disc(46, 1000, 1042, CASE, (1490, 0, Z1 + 72), n=20, c=4), block(1580, 1640, 1130, 1180, Z1 + 40, Z1 + 90, BLACK, 5), fig="44")
put("revcase", sweep([(1530, 1210, Z1 + 80), (1530, 1420, Z1 + 80), (1560, 1560, Z1 + 80), (1500, 1590, Z1 + 80)], 8, STEEL, 8), sweep([(1535, 1330, Z1 + 80), (1535, 1330, Z0 - 30)], 8, STEEL, 8), block(1510, 1560, 1300, 1380, Z1 + 66, Z1 + 94, FRAME, 5), disc(18, 0, 60, BLACK, (1500, 1590, Z1 + 80), (-1, 0.1, 0), 12, 4), fig="45")

# ══ 탈곡부 뼈대 ═════════════════════════════════════════════════════════
TL, TR, LZ = 895.0, 75.0, 1052.0                       # 왼쪽 · 오른쪽 벽, 왼쪽 겉 커버
X0, X1 = 1880.0, 3900.0
RO = (1440.0, 485.0)                                   # 탈곡 로터 축 (y, z)
FN = (2228.0, 843.0)                                   # 입력축 = 풍구 축
C1, C2, SW = (2727.0, 732.0), (3230.0, 700.0), (3528.0, 885.0)
FR = (1700.0, 1215.0)                                  # 전방 로터 축
PK = (1770.0, 940.0)                                   # 카운터 풀리
legs = [bar((1600, 580, z), (1600, 1560, z), 80, 70, FRAME) for z in (TL - 40, TR + 40)] + [bar((1600, y, TR), (1600, y, TL), 60, 60, FRAME) for y in (1540,)] + [bar((1600, y, z), (X0 + 20, y, z), 56, 50, FRAME) for y in (1540, 1010, 600) for z in (TL - 30, TR + 30)] + [side([(1540, 575), (1680, 575), (1650, 700), (1560, 700)], z - 40, z + 40, FRAME) for z in (TL - 40, TR + 40)]
bulk = lambda x: front([(TR, 1000), (TR, 1560), (TL, 1560), (TL, 1000), (TL - 90, 1000), *[(RO[1] + 330 * cos(math.radians(t)), RO[0] + 330 * sin(math.radians(t))) for t in np.linspace(-38, -142, 12)], (TR + 90, 1000)], x, x + 6, BODY)
put("threshframe", *Y("lowerbody_73", "lowerbody_74"), *legs, *[bar((X0, 1555, z), (X1, 1555, z), 60, 60, FRAME) for z in (TL - 20, TR + 20)], *[bar((x, 1000, z), (x, 1540, z), 50, 40, FRAME) for x in (X0 + 10, 2700, X1 - 20) for z in (TL - 20, TR + 20)], sheet([(X0, 1000, TR + 2), (X1, 1000, TR + 2), (X1, 1540, TR + 2), (X0, 1540, TR + 2)], BODY, 5), bulk(X0), fig="47")
put("threshframe", *[g for x in (1640, 2300, 3000, 3780) for z in (TL - 30, TR + 30) for g in (block(x - 40, x + 40, 540, 574, z - 30, z + 30, IRON, 5), hexbolt((x, 574, z), (0, 1, 0), 11, 12))], fig="48")
put("threshframe", *Y("lowerbody_76"), sheet([(X1 + 4, 1250, TR), (X1 + 4, 1250, TL), (X1 + 4, 1560, TL), (X1 + 4, 1560, TR)], BODY, 6), *[bar((X1 + 8, 1255, z), (X1 + 8, 1555, z), 30, 20, FRAME) for z in (TR + 20, 360, 610, TL - 20)], fig="52")
put("threshframe", *Y("lowerbody_77"), sheet([(3560, 1010, TR + 10), (3560, 1010, TL - 10), (3890, 780, TL - 10), (3890, 780, TR + 10)], PLATE, 6), fig="54")
put("threshframe", *[sheet([(x, 588, TR + 12), (x, 588, TL - 12), (x + 210, 588, TL - 12), (x + 210, 588, TR + 12)], PLATE, 5) for x in (2560, 3080)], *[hexbolt((x + 30, 586, z), (0, -1, 0), 8, 8) for x in (2560, 3080) for z in (150, 820)], fig="93")
put("inlet", *Y("upperbody_80", x=[(2045, 1620), (2260, 1860)], y=[(1100, 1290), (1797, 1540)], z=[(35, 90), (930, 880)]), block(1640, 1860, 1548, 1590, 140, 700, FRAME, 8), fig="50")
put("inlet", shell([(1600, 950), (1680, 930), *arc(FR[0], FR[1], 235, 250, 330, 8), (X0, 1130)], TR + 14, TL - 14, PLATE, 6), *[side([(1840, 1100), (X0 + 40, 1100), (X0 + 40, 1500), (1840, 1500)], z - 3, z + 3, BODY) for z in (TR + 40, TL - 40)], fig="51")
put("inlet", side([(2420, 1080), (2560, 1020), (2660, 1120), (2660, 1320), (2540, 1400), (2420, 1300)], TR - 12, TR - 5, IRON), sheet([(2380, 1500, TR + 8), (2700, 1500, TR + 8), (2700, 1380, TR + 70), (2380, 1380, TR + 70)], IRON, 5), side([(3700, 1010), (3820, 1010), (3820, 1110), (3760, 1130)], TR + 8, TR + 14, IRON), fig="74")
put("openframe", *[bar((1960, y, TL + 24), (3870, y, TL + 24), 40, 34, FRAME) for y in (1190, 1540)], *[bar((x, 1190, TL + 24), (x, 1540, TL + 24), 40, 34, FRAME) for x in (1970, 2900, 3860)], sheet([(1980, 1200, TL + 12), (3850, 1200, TL + 12), (3850, 1530, TL + 12), (1980, 1530, TL + 12)], IRON, 5), *panel([(1985, 1180), (1985, 1610), (3890, 1610), (3905, 1500), (3890, 1180)], LZ, WHITE), *[bar((x, 1300, TL + 40), (x, 1300, LZ - 34), 40, 20, FRAME) for x in (2100, 2950, 3800)], block(3740, 3830, 1230, 1330, LZ + 4, LZ + 16, BLACK, 8), fig="75")

# ══ 로터 ═════════════════════════════════════════════════════════════
RD, RS = 235.0, 60.0
rot_ = [ax(RD, 2130, 3700, CASE, *RO, 40), ax(28, 1890, 3860, STEEL, *RO, 16), *[ax(RD + 12, x - 7, x + 7, IRON, *RO, 40) for x in (2130, 2650, 3180, 3700)], loft([[(x, RO[0] + r * sin(t), RO[1] + r * cos(t)) for t in np.arange(30) * pi / 15] for x, r in ((1905, 120), (1990, 170), (2130, RD))], CASE)]
for t in np.arange(6) * pi / 3:
    u, v = np.array((0, sin(t), cos(t))), np.array((0, cos(t), -sin(t)))
    o = np.array((0, *RO))
    rot_ += [bar(o + u * (RD + 14) + (2160, 0, 0), o + u * (RD + 14) + (3670, 0, 0), 46, 22, IRON, tuple(u)), *[sweep([o + u * (RD + 20) + (x, 0, 0), o + u * (RD + 78) + (x, 0, 0)], 8, STEEL, 7) for x in np.arange(2200, 3660, 104)]]
for k in (0, pi):                                     # 앞쪽 나사 날개
    rot_ += [sheet([(1920 + 210 * a / 6, RO[0] + r0 * sin(k + a * 0.55), RO[1] + r0 * cos(k + a * 0.55)), (1920 + 210 * a / 6, RO[0] + 300 * sin(k + a * 0.55), RO[1] + 300 * cos(k + a * 0.55)), (1920 + 210 * (a + 1) / 6, RO[0] + 300 * sin(k + (a + 1) * 0.55), RO[1] + 300 * cos(k + (a + 1) * 0.55)), (1920 + 210 * (a + 1) / 6, RO[0] + r0 * sin(k + (a + 1) * 0.55), RO[1] + r0 * cos(k + (a + 1) * 0.55))], IRON, 7) for a in range(6) for r0 in (130 + 14 * a,)]
put("drum", *rot_, *[ax(250, x, x + 6, BODY, *RO, 36) for x in (1886, 3822)], flange((3866, *RO), (1, 0, 0), 120, 12, CASE, (0, 1, 0)), ax(40, 3866, 3896, CASE, *RO, 18, 4), fig="71")
put("frontrotor", drum(118, 170, 800, CASE, (*FR, 0), (0, 0, 1), 30), sweep([(*FR, TR - 10), (*FR, TL + 40)], 20, STEEL, 14), *[bar((FR[0] + 128 * cos(t), FR[1] + 128 * sin(t), 180), (FR[0] + 128 * cos(t), FR[1] + 128 * sin(t), 790), 10, 44, IRON, (-sin(t), cos(t), 0)) for t in np.arange(4) * pi / 2 + 0.4], *[z2(*FR, 190, a, a + 7, BODY, 34) for a in (TR + 24, TL - 30)], side([(1610, 1010), (1790, 1010), (1790, 1420), (1610, 1420)], TL + 2, TL + 8, FRAME), *bearing(*FR, TL + 8, 1, 50), *bearing(*FR, TR - 4, -1, 46), fig="72")
con = [(RO[1] + 322 * cos(math.radians(t)), RO[0] + 322 * sin(math.radians(t))) for t in np.linspace(195, 348, 17)]
put("concave", *[bar((2140, y, z), (3680, y, z), 10, 12, MESHC, (0, y - RO[0], z - RO[1])) for z, y in con], *[sweep([(x, y, z) for z, y in con], 7, IRON, 6) for x in np.arange(2150, 3680, 85)], *[sweep([(x, y, z) for z, y in con], 14, FRAME, 8) for x in (2140, 2905, 3680)], fig="73")
put("drumcover", *Y("drumcover_83", "drumcover_84", "drumcover_85", x=[(2209, 1890), (4962, 3925)], y=[(1672, 1560), (2392, 1930)], z=[(17, 30), (1000, 1040)]), fig="53")
# 구동케이스: 앞 다리 위, 오른쪽에서 벨트로 받아 로터를 돌린다
DR = (1735.0, 1500.0)
put("drumdrive", block(1655, 1835, 1395, 1580, 440, 560, CASE, 28), z2(DR[0], DR[1], 80, 556, 590, CASE, 26, 6), ax(76, 1833, 1868, CASE, *RO, 26, 6), ax(26, 1866, 1892, STEEL, *RO, 16), *[hexbolt((DR[0] + 62 * cos(t), DR[1] + 62 * sin(t), 590), (0, 0, 1), 8, 8) for t in np.arange(6) * pi / 3], hexbolt((1700, 1582, 500), (0, 1, 0), 14, 14), fig="60")
put("drumdrive", block(1665, 1825, 1405, 1570, 372, 438, CASE, 26), sweep([(*DR, 380), (*DR, -10)], 20, STEEL, 14), z2(*DR, 56, 330, 374, CASE, 24, 5), sweep([(1690, 1590, 460), (1690, 1610, 640), (1670, 1610, 820), (1600, 1600, 840)], 9, STEEL, 8), side([(1640, 1400), (1690, 1400), (1690, 1570)], 566, 572, FRAME), fig="61")
RB = 20.0
put("drumdrive", pulley(*DR, 120, RB - 26, RB + 26, IRON, 2), pulley(*FN, 125, RB - 60, RB + 30, IRON, 4), belt([(*DR, 118), (*FN, 104)], RB, 40, 12), pulley(1990, 1240, 48, RB - 24, RB + 24, STEEL), side(pill((1990, 1240), (1900, 1120), 30, 24), RB + 30, RB + 40, FRAME), spring((1900, 1130, RB + 48), (1860, 1330, RB + 48), 15), pulley(2160, 960, 46, RB - 24, RB + 24, STEEL), fig="65")
put("drumdrive", sweep([(*FN, -60), (*FN, TL + 120)], 22, STEEL, 14), pulley(*FN, 92, TL + 60, TL + 100, IRON, 2), *bearing(*FN, TL + 8, 1, 62), *[bar((FN[0], FN[1], TR - 8), (FN[0] + 110 * a, FN[1] + 90 * b, TR - 8), 26, 14, CASE, (0, 0, 1)) for a in (-1, 1) for b in (-1, 1)], z2(*FN, 50, TR - 24, TR, CASE, 20, 4), fig="62")

# ══ 선별 · 풍구 · 컨베이어 ═══════════════════════════════════════════════
put("sieve", *Y("sieve_109"), fig="79")
put("sieve", *Y("sieve_110", "sieve_111"), fig="80")
put("sieve", *Y("sieve_112"), *[sheet([(2300, 1080, z), (3560, 1080, z), (3560, 1190, z + s * 36), (2300, 1190, z + s * 36)], IRON, 5) for z, s in ((TR + 34, -1), (TL - 34, 1))], fig="81")
put("swingarm", *Y("swing_106"), fig="76")
put("swingarm", *Y("swing_107"), fig="77")
put("swingarm", *Y("swing_108"), fig="78")
put("chaff", *Y("chaff_113", "chaff_114"), block(1640, 1730, 1390, 1480, TL + 10, TL + 60, FRAME, 6), sweep([(1690, 1480, TL + 40), (1700, 1580, TL + 40)], 8, STEEL, 8), disc(16, 0, 50, BLACK, (1700, 1575, TL + 40), (0.1, 1, 0), 12, 4), hose([(1690, 1400, TL + 40), (1800, 1300, TL + 46), (2350, 1120, TL + 46), (2480, 1060, TL + 30)], 6, WIRE, 22, 8, 30), fig="82")
put("fan", *Y("fan_115", "fan_116"), fig="84")
put("fan", *[side([(FN[0] + 60, FN[1] + 90), (FN[0] + 170, FN[1] + 30), (FN[0] + 150, FN[1] - 80), (FN[0] + 90, FN[1] - 20)], z, z + 5, IRON) for z in (TL + 6, TR - 12)], *[nut(FN[0] + 130, FN[1] + 10, z, s) for z, s in ((TL + 11, 1), (TR - 12, -1))], fig="83")
put("fan2", *Y("fan2_117", "fan2_118"), fig="85")
put("fan2", *Y("fan2_119"), sheet([(1840, 700, TR + 20), (1840, 700, TL - 20), (1900, 780, TL - 20), (1900, 780, TR + 20)], IRON, 5), fig="86")
put("conv1", *Y("conv1_120"), fig="87")
put("bucket", *Y("bucket_121"), fig="88")
put("bucket", *Y("bucket_122"), fig="89")
put("bucket", side(pill((C1[0] - 10, C1[1]), (C1[0] + 130, C1[1] + 20), 62, 50), -128, -78, CASE), side(pill((C1[0] - 10, C1[1]), (C1[0] + 130, C1[1] + 20), 68, 56), -136, -128, CASE), *[hexbolt((C1[0] + 60 + 105 * cos(t), C1[1] + 10 + 52 * sin(t), -136), (0, 0, -1), 8, 8) for t in np.arange(8) * pi / 4], sweep([(C1[0] + 130, C1[1] + 20, -80), (C1[0] + 130, C1[1] + 20, 60)], 14, STEEL, 12), fig="90")
UP = dict(x=[(3390, 2607), (3730, 2866)], y=[(2100, 1790), (2351, 1960)], z=[(-589, -470), (-100, -30)])
put("level", *Y("level_123", **UP), fig="91")
put("level", *Y("level_124", **UP), fig="92")
put("conv2", *Y("conv2_125"), fig="94")
PA, PB = np.array((3215.0, 690.0, 8.0)), np.array((2560.0, 1240.0, 8.0))
pd = (PB - PA) / np.linalg.norm(PB - PA)
put("pipe2", spin([(0, -34), (92, -34), (100, -20), (100, 26), (78, 44), (0, 44)], CASE, (C2[0], C2[1], TR - 60), (0, 0, 1), 30), drum(60, 20, 120, CASE, PA, pd, 24, 6), flange(PA + pd * 128, pd, 170, 12, CASE, (0, 0, 1)), block(3150, 3290, 566, 610, -30, 40, CASE, 8), fig="95")
put("pipe2", sweep([PA + pd * 130, PB], 78, WHITE, 26), block(2470, 2610, 1140, 1330, -62, 64, WHITE, 22), *[flange(PA + pd * k, pd, 172, 10, WHITE, (0, 0, 1)) for k in (150, 740)], *[hexbolt((2470 + 60 * i, 1332, -30), (0, 1, 0), 8, 8) for i in range(3)], fig="95", lid=True)
put("pipe2", screw(PA + pd * 60, PB, 62, 120, STEEL, 19, 14), bar(PB - (0, 60, 0), PB + (0, 60, 0), 100, 12, IRON), fig="96")

# ══ 왼쪽 벨트 · 앞 체인 ════════════════════════════════════════════════════
B1, B2, B3 = TL + 24, TL + 56, TL + 84
put("belts", belt([(*FN, 90), (*C1, 128), (*C2, 104)], B2 + 14, 16, 11), pulley(*C1, 130, B2, B2 + 28, IRON), pulley(*C2, 106, B2, B2 + 28, IRON), *[pulley(x, y, 40, B2, B2 + 28, STEEL) for x, y in ((2420, 700), (2560, 620), (2950, 640))], side(pill((2420, 700), (2360, 830), 24, 18), B2 - 12, B2 - 4, FRAME), spring((2360, 830, B2 - 4), (2380, 990, B2 - 4), 14), fig="63")
put("belts", pulley(*SW, 118, B1 - 4, B1 + 26, IRON), belt([(*C2, 58), (*SW, 116)], B1 + 11, 16, 11), pulley(*C2, 60, B1 - 4, B1 + 26, IRON), pulley(3390, 730, 36, B1 - 4, B1 + 26, STEEL), side(pill((3390, 730), (3440, 620), 24, 18), B1 + 28, B1 + 36, FRAME), spring((3440, 620, B1 + 40), (3600, 660, B1 + 40), 13), fig="64")
put("belts", pulley(*PK, 128, B1, B1 + 30, IRON), z2(*PK, 26, TL - 20, B1, CASE, 16), belt([(*FN, 90), (*PK, 126)], B1 + 15, 16, 11), pulley(*FN, 90, B1, B1 + 30, IRON), pulley(2010, 1010, 40, B1, B1 + 30, STEEL), side(pill((2010, 1010), (2080, 1090), 26, 18), B1 - 14, B1 - 5, FRAME), spring((2080, 1090, B1 - 2), (2180, 1130, B1 - 2), 13), fig="66")
put("belts", pulley(*FR, 142, B3 - 12, B3 + 14, IRON), belt([(*FR, 140), (*PK, 122)], B3 + 1, 16, 11), pulley(*PK, 124, B3 - 12, B3 + 14, IRON), sweep([(1560, 1190, B3 + 30), (1620, 1050, B3 + 34), (1690, 1060, B3 + 30)], 9, STEEL, 8), bar((1860, 900, B3), (1900, 1060, B3), 30, 8, FRAME), fig="67")
put("belts", pulley(1880, 1100, 40, B3 - 12, B3 + 14, STEEL), side(pill((1880, 1100), (1930, 1230), 24, 20), B3 - 24, B3 - 16, FRAME), spring((1930, 1230, B3 - 8), (1900, 1400, B3 - 8), 16), hose([(1900, 1400, B3 - 8), (1870, 1540, B3 - 20)], 6, WIRE, 20, 8, 12), fig="68")
HZ = Z1 + 146
put("belts", chain3((*FB, 96), (*FR, 52), (1575, 1330, 40), z=HZ), sprocket(52, 12, GREY, (*FR, HZ), 15, (0, 0, 1), 26), fig="69")
put("belts", sprocket(40, 12, GREY, (1575, 1330, HZ), 12, (0, 0, 1), 18), nut(1575, 1330, HZ + 8), side([(1380, 1050), (1440, 960), (1700, 1040), (1800, 1240), (1640, 1420), (1560, 1430)], HZ - 24, HZ - 18, FRAME), *[bar((*a, HZ), (*b, HZ), 40, 6, FRAME, (0, 0, 1)) for a, b in zip(arc(*FB, 118, 190, 300, 6), arc(*FB, 118, 190, 300, 6)[1:])], fig="70")

# ══ 겉 커버 ═══════════════════════════════════════════════════════════
FC = [(1350, 1300), (1296, 1440), (1322, 1620), (1426, 1772), (1600, 1866), (1900, 1915)]
fcs = [loft([[(x + 0.02 * abs(z - 520), y - 0.00022 * (z - 520) ** 2 * (0.4 if y < 1500 else 1), z) for x, y in FC] for z in np.linspace(TR - 40, LZ - 6, 9)], RED, False)]
put("frontcover", *fcs, side([(x + 10, y - (24 if y > 1500 else 10)) for x, y in FC] + [(1900, 1625), (1620, 1560), (1560, 1300)], LZ - 14, LZ - 6, RED), side([(x + 10, y - (24 if y > 1500 else 10)) for x, y in FC] + [(1900, 1625), (1620, 1540), (1560, 1300)], TR - 48, TR - 40, REDD), *[ringed(60, 9, BLACK, (1420, 1560, z), (0.6, 0, 0.8), 20, 8) for z in (300, 760)], fig="57")
put("frontcover", *[sheet([(1600, 1290, a), (1600, 1290, b), (1600, 1530, b), (1600, 1530, a)], BLACK, 6) for a, b in ((TR + 10, 420), (430, TL - 10))], front([(620, 1270), (900, 1270), (900, 1500), (760, 1560), (620, 1500)], 1580, 1588, BLACK), block(1500, 1580, 1420, 1500, 700, 860, FRAME, 6), fig="56")
fan_ = [(1560, 1180), (1560, 1300), (1620, 1500), (1760, 1600), (1975, 1615), (1975, 1180)]
put("leftcover", *panel(fan_, LZ, WHITE), *[bar((1640 + 6 * i, 1230 + 26 * i, LZ + 9), (1920, 1230 + 26 * i, LZ + 9), 12, 6, BLACK, (0, 0, 1)) for i in range(5)], *panel([(1555, 1165), (1545, 900), (1640, 620), (2690, 600), (2690, 1165)], LZ, WHITE), *panel([(2705, 1165), (2705, 600), (3820, 620), (3900, 720), (3900, 1165)], LZ, WHITE), *[block(x - 30, x + 30, y - 20, y + 20, LZ + 6, LZ + 16, BLACK, 5) for x, y in ((1610, 1110), (1690, 690), (2620, 1110), (2780, 1110), (3830, 1110), (1920, 1560))], fig="58")
put("leftcover", *[bar((x, y, TL + 8), (x, y, LZ - 34), 26, 12, FRAME) for x, y in ((1600, 1350), (2660, 1130), (2740, 640), (3860, 1130), (1700, 650))], *[sweep([(x, y, TL + 8), (x + 160, y, LZ - 40)], 7, STEEL, 8) for x, y in ((2560, 1175), (3600, 1175))], side([(1560, 900), (1660, 900), (1660, 1290), (1560, 1290)], TL + 6, TL + 12, BODY), fig="55")
put("leftcover", side([(3780, 1000), (3880, 1000), (3880, 1160), (3780, 1160)], TL + 8, TL + 15, IRON), side([(2060, 610), (2300, 610), (2360, 700), (2060, 700)], TL + 8, TL + 15, IRON), *[nut(x, y, TL + 15) for x, y in ((3800, 1140), (3860, 1020), (2080, 680), (2280, 630))], fig="49")
put("rearcover", front([(TR - 40, 1330), (LZ - 20, 1330), (LZ - 20, 1640), (LZ - 150, 1860), (LZ - 260, 1905), (TR + 140, 1905), (TR + 30, 1860), (TR - 40, 1640)], 3914, 3926, WHITE), block(3926, 3962, 1350, 1600, TR + 20, TL, WHITE, 14), *[bar((3964, y, TR + 50), (3964, y, TL - 40), 10, 8, IRON) for y in (1410, 1470, 1530)], fig="59")

# ══ 스프레더 (짚 절단 · 확산) ═══════════════════════════════════════════════
SX = dict(x=[(4998, 3905), (5099, 3950), (5552, 4350), (5762, 4520)], y=[(779, 690), (1398, 1290)], z=[(12, 70), (963, 900)])
SH = (4130.0, 895.0)                                   # 칼날 축
put("spreader", *Y("spreader_S1", **SX), fig="97")
put("spreader", *Y("spreader_S4", **SX), fig="100")
put("spreader", *[painted(r, BLACK) for r in Y("spreader_S6", **SX)], bar((3990, 730, 90), (3990, 730, 880), 60, 50, FRAME), fig="101")
put("spreader", *Y("spreader_S10", **SX), *[side([(4180, 850), (4260, 800), (4230, 720), (4150, 760)], z - 3, z + 3, STEEL) for z in (200, 360, 520, 680, 820)], fig="102")
put("spreader", *[painted(r, WHITE) for r in Y("spreader_S7", **SX)], tube([(3960, 1270, 110), (3960, 1330, 300), (3960, 1330, 800), (3960, 1270, 890)], 8, WIRE, 40, 8), fig="103")
put("spreader", sheet([(4330, 1080, 110), (4330, 1080, 860), (4840, 860, 960), (4840, 860, 10)], RED, 7), *[sheet([(4330, 1080, z), (4840, 860, z + s * 100), (4840, 760, z + s * 100), (4330, 900, z)], REDD, 6) for z, s in ((860, 1), (110, -1))], *[bar((4400, 1048, z), (4780, 886, z + (z - 485) * 0.12), 8, 40, REDD) for z in (300, 485, 670)], *[sheet([(4560, 960, z), (4800, 850, z + s * 30), (4800, 760, z + s * 30), (4600, 850, z)], RED, 6) for z, s in ((230, -1), (740, 1))], fig="104")
SC = [(3935, 700), (3915, 1330), (3990, 1400), (4260, 1400), (4330, 1250), (4330, 700)]
put("spreadcover", *panel(SC, LZ, WHITE, 6, 0.9), block(4060, 4140, 1080, 1130, LZ + 2, LZ + 14, BLACK, 5), sweep([(4340, 720, 950), (4340, 1280, 950)], 12, FRAME, 10), *[block(4320, 4360, y - 16, y + 16, 930, 975, FRAME, 4) for y in (760, 1240)], *[bar((4000, y, 900), (4000, y, LZ - 34), 40, 20, FRAME) for y in (760, 1300)], fig="98")
put("spreaddrive", pulley(*FN, 118, B3 + 6, B3 + 34, IRON), belt([(*FN, 116), (3860, 800, 48), (*SH, 60)], B3 + 20, 16, 11), pulley(*SH, 62, B3 + 6, B3 + 34, IRON), *[pulley(x, y, 40, B3 + 6, B3 + 34, STEEL) for x, y in ((2990, 960), (3190, 930), (3420, 800), (3860, 800))], side([(3330, 1000), (3650, 1000), (3650, 1070), (3330, 1070)], B3 - 6, B3 + 2, FRAME), side(pill((2990, 960), (3060, 1090), 24, 18), B3 - 6, B3 + 2, FRAME), spring((3060, 1090, B3 + 8), (2820, 1110, B3 + 8), 14), sweep([(*SH, 880), (*SH, B3 + 40)], 18, STEEL, 12), fig="99")

# ══ 곡물탱크 ══════════════════════════════════════════════════════════
KI, KO, KF, KR = -92.0, -1046.0, 2700.0, 3960.0        # 안쪽 · 바깥 · 앞 · 뒤
tk = [(KI, 930), (KI, 2330), (-700, 2330), (KO, 2010), (KO, 1180), (-560, 800), (-400, 800)]
put("tank", loft([[(x, y, z) for z, y in tk] for x in (KF, KR)], WHITE), block(KF - 26, KF - 4, 1500, 2200, -900, -200, WHITE, 6), block(KF - 26, KF - 4, 960, 1440, -760, -200, WHITE, 6), block(KF - 34, KF - 22, 1960, 2120, -760, -420, GLASS, 4), *[bar((x, 2336, -680), (x, 2336, KI - 20), 24, 12, (0.80, 0.81, 0.80)) for x in (2980, 3360, 3720)], fig="208")
put("tank", block(2860, 3420, 2334, 2352, -640, -160, WHITE, 5), *[block(x - 24, x + 24, 2352, 2368, -640, -600, BLACK, 4) for x in (2960, 3320)], tube([(2700, 1700, -960), (2660, 1720, -960), (2660, 2050, -960), (2700, 2070, -960)], 13, BLACK, 40, 10), *[block(x, x + 220, y, y + 150, KO - 10, KO - 2, (0.82, 0.83, 0.82), 3) for x, y in ((3560, 1340), (3300, 1560))], fig="209")
put("tanklock", block(2640, 2700, 1330, 1440, -170, -100, FRAME, 6), block(2600, 2680, 1580, 1630, -110, 40, FRAME, 6), sweep([(2670, 1390, -190), (2670, 1250, -700), (2680, 1240, -980)], 7, STEEL, 8), side(pill((2680, 1240), (2640, 1430), 20, 13), -1000, -990, RED), fig="210")
put("tankcover", sheet([(KF + 10, 1180, KO - 8), (KR - 10, 1180, KO - 8), (KR - 10, 660, KO - 2), (KF + 10, 660, KO - 2)], RED, 7), sheet([(KF + 10, 1210, KO - 9), (KR - 10, 1210, KO - 9), (KR - 10, 1180, KO - 9), (KF + 10, 1180, KO - 9)], REDD, 8), *[block(x - 34, x + 34, 1070, 1110, KO - 18, KO - 6, BLACK, 5) for x in (2900, 3740)], sheet([(KF - 8, 1000, -1030), (KF - 8, 1000, -780), (KF - 8, 1240, -780), (KF - 8, 1240, -1030)], WHITE, 6), fig="212")
AYL, AZ = 742.0, -480.0                                # 하단 오거
put("tank", *[sheet([(2760, 905 + 60 * i, -440 + 46 * i), (3900, 905 + 60 * i, -440 + 46 * i), (3900, 845 + 60 * i, -486 + 46 * i), (2760, 845 + 60 * i, -486 + 46 * i)], IRON, 6) for i in range(2)], sweep([(2700, 850, -478), (3960, 850, -478)], 11, STEEL, 10), side(pill((2676, 850), (2676, 960), 22, 14), -490, -478, FRAME), flange((3966, 850, -478), (1, 0, 0), 60, 8, FRAME, (0, 1, 0)), fig="213")

# ══ 배출 오거 ═════════════════════════════════════════════════════════
VX, VZ = 4070.0, -470.0
put("lowauger", *[sheet([(2720, AYL + b, AZ + a), (3950, AYL + b, AZ + a), (3950, AYL + d, AZ + c), (2720, AYL + d, AZ + c)], WHITE, 5) for (a, b), (c, d) in zip(arc(0, 0, 82, 170, 370, 10), arc(0, 0, 82, 170, 370, 10)[1:])], screw((2720, AYL, AZ), (3990, AYL, AZ), 66, 130, STEEL, 20, 14), fig="200")
put("lowauger", block(3975, 4165, AYL - 90, AYL + 90, AZ - 80, AZ + 90, CASE, 28), ax(62, 4163, 4184, CASE, AYL, AZ, 20, 5), flange((VX, AYL + 98, VZ), (0, 1, 0), 196, 14, CASE, (1, 0, 0)), *[hexbolt((4165, AYL + 66 * a, AZ + 62 * b), (1, 0, 0), 9, 8) for a in (-1, 1) for b in (-1, 1)], fig="201")
put("vauger", sweep([(VX, AYL + 104, VZ), (VX, 2270, VZ)], 80, WHITE, 26), screw((VX, AYL + 90, VZ), (VX, 2320, VZ), 66, 130, STEEL, 19, 14), *[flange((VX, y, VZ), (0, 1, 0), 194, 12, WHITE, (1, 0, 0)) for y in (AYL + 116, 2262)], ringed(98, 10, CASE, (VX, 2060, VZ), (0, 1, 0), 30, 8), fig="203")
put("vauger", bar((4130, 570, -330), (4130, 1500, -330), 70, 60, FRAME), block(4070, 4190, 556, 576, -400, -260, FRAME, 5), tube([(4130, 1490, -330), (4060, 1500, -100), (3930, 1500, 60)], 24, FRAME, 60, 12), ringed(92, 12, FRAME, (VX, 1480, VZ), (0, 1, 0), 28, 8), ringed(92, 12, FRAME, (VX, 2010, VZ), (0, 1, 0), 28, 8), bar((VX, 1480, VZ + 90), (4130, 1480, -330), 50, 30, FRAME), fig="202")
put("vauger", drum(44, 1960, 2110, BLACK, (4180, 0, -590), (0, 1, 0), 20, 6), block(4130, 4230, 1890, 1962, -640, -540, IRON, 10), drum(26, 1868, 1892, GREY, (4180, 0, -590), (0, 1, 0), 14), fig="211")
put("vauger", block(4120, 4250, 1880, 2130, -660, -650, BLACK, 3), block(4246, 4254, 1880, 2130, -655, -510, BLACK, 3), fig="214")
JP, PE = np.array((VX, 2430.0, VZ)), np.array((1560.0, 2430.0, 300.0))
jd = (PE - JP) / np.linalg.norm(PE - JP)
jl = float(np.linalg.norm(PE - JP))
sd = np.cross(jd, (0, 1, 0)); sd /= np.linalg.norm(sd)
put("elbow", block(VX - 104, VX + 104, 2320, 2526, VZ - 100, VZ + 100, WHITE, 40), drum(92, 60, 190, WHITE, JP, jd, 26, 6), drum(96, 2268, 2322, WHITE, (VX, 0, VZ), (0, 1, 0), 26), block(VX + 88, VX + 146, 2340, 2506, VZ - 78, VZ + 78, WHITE, 14), *[hexbolt((VX + 146, 2424 + 58 * sin(t), VZ + 58 * cos(t)), (1, 0, 0), 9, 8, STEEL) for t in np.arange(6) * pi / 3], fig="204")
put("elbow", cylinder((VX + 60, 2180, VZ + 130), tuple(JP + jd * 330 + sd * 0 + (0, -90, 60)), 30, BLACK), bar((VX + 60, 2180, VZ + 60), (VX + 60, 2180, VZ + 150), 60, 40, FRAME), bar(JP + jd * 330 + (0, -90, 20), JP + jd * 330 + (0, -90, 90), 60, 30, FRAME), fig="205")
half = jl * 0.55
put("hauger", sweep([JP + jd * 190, JP + jd * half], 78, WHITE, 26), sweep([JP + jd * half, PE], 78, WHITE, 26), flange(JP + jd * half, jd, 190, 14, WHITE), *[flange(JP + jd * k, jd, 184, 10, WHITE) for k in (196,)], drum(84, -30, 60, WHITE, PE, jd, 26, 10), block(PE[0] - 78, PE[0] + 78, 2250, 2400, PE[2] - 74, PE[2] + 74, WHITE, 12), block(PE[0] - 72, PE[0] + 72, 2100, 2252, PE[2] - 68, PE[2] + 68, GLASS, 8), screw(JP + jd * 120, PE, 62, 130, STEEL, 18, 12), disc(38, 0, 40, BLACK, JP + jd * (jl - 260) - (0, 96, 0), (-0.4, -1, 0), 20, 6), fig="206")
RP = JP + jd * 1500
put("augerrest", side([(RP[0] - 70, 1960), (RP[0] + 70, 1960), (RP[0] + 34, 2290), (RP[0] - 34, 2290)], RP[2] - 6, RP[2] + 6, FRAME), *[bar(RP + (0, -100 * cos(t) + 0, 100 * sin(t)), RP + (0, -100 * cos(t + 0.4), 100 * sin(t + 0.4)), 90, 9, FRAME, (0, cos(t + .2), -sin(t + .2))) for t in np.arange(-1.2, 1.1, 0.4)], *[sheet([RP + (-46, -92, -60), RP + (46, -92, -60), RP + (46, -92, 60), RP + (-46, -92, 60)], RUBBER, 8)], fig="207")
AC = (2560.0, 1000.0)                                  # 오거 클러치 풀리
put("augerclutch", block(2600, 2690, AYL - 80, AYL + 90, AZ - 90, AZ + 80, CASE, 20), sweep([(2560, AYL, AZ), (2720, AYL, AZ)], 16, STEEL, 12), *[gear(r, -4, 4, 0, 0).turn((0, 1, 0), 90).move(2690, y, AZ) for r, y in ((52, AYL), (34, AYL + 84))], sheet([(2694, AYL - 70, AZ - 80), (2694, AYL + 90, AZ - 80), (2694, AYL + 90, AZ + 74), (2694, AYL - 70, AZ + 74)], BLACK, 5), fig="198")
GX = lambda y, z, r, x=2566: drum(r, x - 16, x + 16, IRON, (0, y, z), (1, 0, 0), 26, 4)
put("augerclutch", GX(1010, -300, 92), GX(AYL, AZ, 84), GX(860, -300, 40), *[bar((2566, y0, z0), (2566, y1, z1), 26, 12, RUBBER, (0, z0 - z1, y1 - y0)) for (y0, z0), (y1, z1) in (((1010 + 60, -300 - 76), (AYL + 66, AZ - 60)), ((1010 - 80, -300 + 50), (AYL - 60, AZ + 66)))], bar((2560, 640, -300), (2560, 1010, -300), 60, 50, CASE), side(pill((2590, 860), (2640, 960), 22, 16), -330, -320, FRAME), spring((2640, 960, -325), (2640, 1130, -325), 14), sweep([(2480, 1010, -300), (2620, 1010, -300)], 17, STEEL, 12), fig="199")

# ══ 엔진 ═════════════════════════════════════════════════════════════
ED = (860, 0, 20)                                      # YH6115에서 엔진 · 캐빈을 옮기는 만큼
for a, b in ((1, 1), (2, 2), (3, 3), (4, 4), (8, 7), (9, 9)):
    put("engine", *C(f"engine_E{b}", d=ED), fig=f"E{a}")
put("engine", *C("engine_1", d=ED), tube([(1980, 1250, -270), (2040, 1330, -240), (2120, 1340, -230)], 13, STEEL, 40, 8), fig="1")
put("engine", *C("engine_2", d=ED), fig="2")
put("engine", *C("engine_3", d=ED), fig="4")
for a, b in ((5, "5"), (6, "6"), (10, "10"), (11, "12"), (12, "13"), (13, "14"), (14, "15"), (15, "16"), (16, "17"), (17, "18"), (18, "20")):
    put("engparts", *C(f"engparts_E{b}", d=ED), fig=f"E{a}")
DP = dict(x=[(1419, 2250), (1759, 2600)], y=[(1440, 1640), (1769, 1950)], z=[(-391, -215), (-148, 20)])
put("exhaust", *C("exhaust_E21", **DP), fig="E7")
put("exhaust", tube([(2120, 1210, -250), (2210, 1260, -150), (2300, 1400, -90), (2340, 1660, -90)], 34, HOT, 90, 14), hose([(2150, 1225, -215), (2210, 1262, -150)], 42, STEEL, 16, 14, 14), tube([(2600, 1800, -90), (2670, 1810, -80), (2690, 2020, -20), (2760, 2030, -10)], 34, HOT, 60, 14), sweep([(2740, 2030, -10), (3140, 2030, -10)], 58, BLACK, 22), sweep([(3130, 2030, -10), (3190, 2030, -10)], 40, IRON, 16), *[bar((x, 1930, -10), (x, 1975, -10), 40, 60, FRAME) for x in (2820, 3060)], side([(2220, 1560), (2300, 1560), (2290, 1700), (2240, 1700)], -10, -2, FRAME), fig="8")
gx = [sheet([(2220, 2000, -240), (2220, 2000, 40), (2640, 1985, 40), (2640, 1985, -240)], BLACK, 5), sheet([(2640, 1985, -240), (2640, 1985, 40), (2650, 1700, 40), (2650, 1700, -240)], BLACK, 5), *[bar((x, 2003, -215), (x, 2003, 15), 18, 4, HOLE) for x in range(2260, 2630, 40)], *[bar((2653, y, -215), (2653, y, 15), 4, 16, HOLE) for y in range(1740, 1970, 40)], bar((2230, 1580, -150), (2230, 2000, -150), 40, 10, BLACK)]
put("exhaust", *gx, fig="9")
put("airclean", sweep([(2170, 1900, -520), (2170, 1900, -180)], 112, BLACK, 28), *[ringed(113, 5, IRON, (2170, 1900, z), (0, 0, 1), 28, 6) for z in (-470, -230)], sweep([(2170, 1900, -560), (2170, 1900, -520)], 96, BLACK, 26), tube([(2170, 1900, -550), (2160, 1880, -640), (2140, 1700, -660), (2100, 1400, -560)], 44, BLACK, 90, 16), tube([(2170, 1900, -170), (2170, 1910, -70), (2160, 2080, -40), (2160, 2360, -40)], 52, BLACK, 100, 18), drum(74, 2350, 2400, BLACK, (2160, 0, -40), (0, 1, 0), 26, 8), drum(118, 2400, 2500, BLACK, (2160, 0, -40), (0, 1, 0), 30, 24), drum(128, 2385, 2408, BLACK, (2160, 0, -40), (0, 1, 0), 30, 6), fig="7")
put("radiator", *C("radiator_11", d=ED), fig="10")
put("radiator", tube([(1990, 1330, -650), (2040, 1520, -640), (2140, 1560, -690), (2150, 1500, -720)], 26, BLACK, 60, 14), tube([(1890, 900, -640), (1960, 830, -650), (2080, 830, -690), (2120, 850, -720)], 28, BLACK, 60, 14), tube([(2420, 1500, -760), (2470, 1420, -740), (2470, 1100, -740)], 12, BLACK, 40, 10), fig="11")
SCR = (2230.0, 1220.0)
put("radiator", bar((SCR[0] - 330, SCR[1], -960), (SCR[0] + 330, SCR[1], -960), 60, 8, IRON, (0, 0.4, 1)), drum(26, -975, -945, STEEL, (*SCR, 0), (0, 0, 1), 16), *[bar((SCR[0], SCR[1] - 360, -978), (SCR[0], SCR[1] + 360, -978), 30, 8, FRAME, (0, 0, 1))], bar((SCR[0] + 20, SCR[1] - 250, -700), (SCR[0] + 20, SCR[1] + 250, -700), 50, 8, IRON, (0.4, 0, 1)), fig="12")
EC = [(1750, 600), (1750, 1420), (1960, 1800), (2320, 1800), (2660, 1600), (2680, 600)]
put("screen", z2(*SCR, 336, -1072, -1064, MESHC, 44), ringed(338, 9, IRON, (*SCR, -1066), (0, 0, 1), 44, 6), *[bar((SCR[0], SCR[1], -1058), (SCR[0] + 334 * cos(t), SCR[1] + 334 * sin(t), -1058), 18, 8, IRON, (0, 0, 1)) for t in (0.5, 2.6, 4.7)], z2(*SCR, 60, -1082, -1070, IRON, 24, 4), bar((SCR[0], SCR[1], -1092), (SCR[0] + 330, SCR[1] - 120, -1092), 52, 16, BLACK, (0, 0, 1)), block(SCR[0] + 250, SCR[0] + 330, 960, 1050, -1040, -980, BLACK, 8), fig="13")
put("screen", spin([(0, -30), (128, -30), (136, -18), (136, 26), (0, 26)], BLACK, (2470, 1330, -330), (0, 0, 1), 30), block(2420, 2540, 1330, 1500, -356, -304, BLACK, 10), pulley(2470, 1330, 52, -296, -272, IRON), belt([(2470, 1330, 50), (2520, 1040, 46)], -284, 14, 9), pulley(2520, 1040, 48, -296, -272, IRON), block(2480, 2620, 1500, 1590, -560, -300, BLACK, 10), bar((2440, 1230, -330), (2380, 960, -330), 90, 36, BLACK, (0, 0, 1)), fig="14")
put("enginecover", disc_hole(EC, -1048, SCR, 340, RED), loft([[(x, y, z) for x, y in EC] for z in (-1044, -960)], REDD, False), ringed(342, 10, REDD, (*SCR, -1050), (0, 0, 1), 46, 6), side([(1980, 1700), (2300, 1700), (2540, 1590), (2540, 1570), (1920, 1570)], -1056, -1050, BLACK), *[block(2610, 2690, y - 20, y + 20, -1050, -990, FRAME, 5) for y in (720, 1500)], fig="171")
put("engineframe", *[bar((x, 610, z), (x, 1480, z), 44, 44, FRAME) for x, z in ((2640, -940), (2640, -120), (1770, -120))], bar((2640, 1470, -940), (2640, 1470, -120), 50, 50, FRAME), bar((1770, 1470, -120), (2640, 1470, -120), 50, 50, FRAME), bar((2640, 1000, -940), (2640, 1000, -120), 40, 40, FRAME), sheet([(2620, 1500, -930), (2620, 1500, -130), (2330, 1790, -130), (2330, 1790, -930)], BLACK, 6), *[side([(2620, 1500), (2330, 1500), (2330, 1790)], z - 3, z + 3, BLACK) for z in (-930, -130)], sheet([(2100, 1800, -930), (2100, 1800, -130), (2340, 1796, -130), (2340, 1796, -930)], FRAME, 6), fig="169")
put("engineframe", block(2240, 2420, 1590, 1606, -60, 80, FRAME, 4), *[bar((2240 + 180 * i, 1560, 10), (2240 + 180 * i, 1600, 10), 20, 90, FRAME) for i in range(2)], *[hexbolt((x, 1606, z), (0, 1, 0), 9, 8) for x in (2270, 2390) for z in (-30, 50)], fig="170")
# 연료탱크: 탈곡부 뒤 섀시 위에 가로로 누운 긴 통과 오른쪽 작은 통
FT = [(3950, 585), (3950, 760), (4000, 830), (4180, 830), (4240, 760), (4240, 585)]
put("fuel", loft([[(4095 + (x - 4095) * k, 700 + (y - 700) * k, z) for x, y in FT] for z, k in ((40, 0.86), (80, 1), (780, 1), (820, 0.86))], BLACK), *[loft([[(4095 + (x - 4095) * 1.03, 700 + (y - 700) * 1.03, z) for x, y in FT] for z in (z0, z0 + 40)], IRON) for z0 in (220, 600)], loft([[(4095 + (x - 4095) * k, 760 + (y - 700) * k * 1.3, z) for x, y in FT] for z, k in ((-330, 0.8), (-300, 0.92), (-60, 0.92), (-30, 0.8))], BLACK), drum(40, 0, 90, BLACK, (4095, 700, -36), (0, 0, 1), 18), drum(44, 830, 856, RED, (4095, 0, 430), (0, 1, 0), 18, 4), tube([(4150, 900, -200), (4270, 960, -260), (4320, 980, -420)], 36, BLACK, 60, 14), disc(46, -10, 26, BLACK, (4330, 985, -440), (0.5, 0.3, -0.8), 18, 6), sheet([(3960, 566, 60), (3960, 566, 800), (4230, 566, 800), (4230, 566, 60)], IRON, 5), fig="5")
put("fuel", drum(36, 1010, 1130, CASE, (2560, 0, -610), (0, 1, 0), 18, 4), drum(40, 1120, 1160, IRON, (2560, 0, -610), (0, 1, 0), 18, 4), drum(34, 960, 1010, GLASS, (2560, 0, -610), (0, 1, 0), 18, 6), drum(38, 1040, 1170, IRON, (2560, 0, -740), (0, 1, 0), 18, 6), block(2520, 2600, 1170, 1200, -780, -570, FRAME, 5), tube([(2560, 1150, -570), (2700, 900, -200), (3600, 640, -60), (3960, 700, 20)], 8, WIRE, 80, 8), tube([(2560, 1160, -660), (2400, 1180, -600), (2220, 1150, -560)], 8, WIRE, 60, 8), fig="6")

# ══ 캐빈 · 운전석 ════════════════════════════════════════════════════════
CD = ED
put("cabroof", *C("roof_297", d=CD), fig="175")
put("cabroof", *C("roof_298", d=CD), fig="176")
put("cabframe", *C("cabframe_299", "cabtrim_305", "cabtrim_306", "cabtrim_307", d=CD), fig="177")
put("cabframe", *C("cabframe_308", d=CD), bar((1100, 1010, 60), (2050, 1010, 60), 40, 50, FRAME), fig="189")
put("cabframe", *C("cabtrim_330", d=CD), block(1930, 1990, 1290, 1420, -10, 40, BLACK, 6), sweep([(1960, 1420, 14), (1950, 1500, 14)], 7, STEEL, 8), disc(14, 0, 36, BLACK, (1950, 1500, 14), (0, 1, 0), 12, 4), fig="174")
put("cabglass", *C("cabglass_301", d=CD), fig="178")
put("cabglass", *C("cabglass_302", d=CD), fig="179")
put("cabglass", *C("cabglass_303", "cabtrim_332", d=CD), sweep([(1130, 1830, -470), (1050, 2280, -560)], 8, BLACK, 8), bar((1060, 2100, -560), (1010, 2430, -560), 12, 18, BLACK), block(1090, 1150, 1770, 1840, -520, -420, BLACK, 8), fig="180")
LM = (1340, 420, 250)                                  # 왼쪽 거울: 앞 커버 왼쪽 위
put("cabdoor", *C("cabdoor_315", "cabdoor_316", "cabdoor_317", d=CD), fig="186")
put("cabdoor", *C("cabdoor_318", d=CD), *[block(2030, 2070, y - 26, y + 26, -1090, -1050, BLACK, 5) for y in (1300, 2300)], fig="187")
mr = names("C", "mirror_296")[0]
put("mirror", keep(mr, lambda m: m[:, 2] < 0).move(*CD), keep(mr, lambda m: m[:, 2] > 0).move(*LM), *[g for z, x, y, s in ((-1150, 1030, 1540, -1), (1010, 1330, 1420, 1)) for g in (disc(46, -20, 20, BLACK, (x, y, z), (-1, 0, 0), 22, 6), disc(40, 0, 4, LAMP, (x - 22, y, z), (-1, 0, 0), 20), tube([(x + 20, y, z), (x + 90, y, z), (x + 150, y - 30, z - s * 100)], 11, BLACK, 40, 8))], fig="172")
put("mirror", *[disc(38, 0, 9, (0.70, 0.05, 0.04), (3906, y, z), (1, 0, 0), 20, 2) for y, z in ((1540, TL + 40), (1540, -60))], tube([(3890, 1480, 60), (3920, 1500, 20), (3920, 1500, -60)], 13, FRAME, 30, 8), fig="173")
put("aircon", *C("aircon_311", d=CD), fig="181")
put("aircon", *C("aircon_309", d=CD), fig="182")
put("aircon", *C("aircon_310", d=CD), fig="183")
put("aircon", *C("aircon_313", d=CD), fig="184")
put("aircon", *C("aircon_312", "aircon_314", d=CD), fig="185")
put("aircon", *C("aircon_319", d=CD), fig="190")
put("aircon", tube([(2090, 1330, -430), (2140, 1480, -260), (2150, 1700, -120), (2130, 2100, -110)], 13, BLACK, 60, 10), tube([(2050, 1300, -430), (2110, 1500, -230), (2120, 1700, -90), (2100, 2100, -80)], 13, BLACK, 60, 10), *[drum(17, -14, 14, BRASS, p, (0, 1, 0), 12) for p in ((2130, 2100, -110), (2100, 2100, -80))], fig="3")
put("steering", *C("steering_241", d=CD), sweep([(1480, 1560, -494), (1430, 1230, -494)], 20, STEEL, 12), fig="133")
SZ = (1400.0, -494.0)
put("steering", block(1300, 1500, 930, 1030, -600, -390, CASE, 26), block(1290, 1510, 1026, 1050, -610, -380, CASE, 8), drum(56, 1050, 1100, CASE, (SZ[0], 0, SZ[1]), (0, 1, 0), 22, 6), *[hexbolt((1310 + 90 * i, 1050, z), (0, 1, 0), 8, 8) for i in range(3) for z in (-595, -395)], fig="129")
put("steering", sweep([(1430, 900, -494), (1430, 1230, -494)], 17, STEEL, 12), drum(44, 1100, 1118, GREY, (1430, 0, -494), (0, 1, 0), 18), drum(30, 1130, 1150, GREY, (1390, 0, -494), (0, 1, 0), 16), drum(62, 860, 888, IRON, (1430, 0, -494), (0, 1, 0), 24, 4), fig="130")
put("steering", *[g for z, s in ((-390, 1), (-600, -1)) for g in (side(pill((1340, 960), (1290, 890), 26, 18), *sorted((z + s * 10, z + s * 20)), IRON), z2(1340, 960, 16, *sorted((z, z + s * 30)), STEEL, 12))], drum(24, 0, 46, CASE, (1300, 980, -500), (-1, 0, 0), 16, 4), fig="131")
put("steering", *[sweep([(x, y, -650), (x, y, -340)], 13, STEEL, 12) for x, y in ((1370, 985), (1450, 960))], *[side(pill((x, y), (x + 40, y - 80), 22, 15), -346, -336, IRON) for x, y in ((1370, 985), (1450, 960))], fig="132")
put("frontcol", *C("frontcol_249", "cabtrim_304", d=CD), fig="134")
put("sidecol", *C("sidecol_245", d=CD), fig="135")
put("sidecol", side([(1420, 1080), (1920, 1080), (1920, 1400), (1420, 1500)], -40, -33, BLACK), sheet([(1412, 1080, -190), (1412, 1080, -40), (1412, 1520, -40), (1412, 1520, -190)], BLACK, 6), fig="136")
put("sidecol", *C("sidecol_246", d=CD), block(1960, 2080, 1420, 1520, -170, -50, BLACK, 10), fig="137")
put("levers", *C("levers_251", d=CD), fig="139")
put("levers", *C("levers_252", d=CD), fig="140")
put("levers", *C("levers_253", d=CD), fig="143")
put("levers", *C("levers_254", d=CD), fig="144")
put("levers", block(2100, 2140, 1360, 1460, -140, -60, FRAME, 5), hose([(2120, 1360, -100), (2200, 1200, -90), (2420, 1020, -160), (2560, 1010, -240)], 7, WIRE, 22, 8, 30), spring((2540, 1012, -232), (2610, 1000, -290), 12), fig="145")
put("levers", *C("brake_250", d=CD), fig="138")
put("links", bar((1560, 830, -150), (1560, 1000, -150), 12, 24, STEEL), *[drum(16, -10, 10, CASE, (1560, y, -150), (0, 0, 1), 12) for y in (830, 1000)], side(pill((1560, 1000), (1650, 1030), 22, 16), -142, -132, IRON), fig="141")
put("links", sweep([(1620, 1090, -200), (1620, 1090, 120)], 15, STEEL, 12), *[side(pill((1620, 1090), (1700, 1040), 22, 15), z, z + 9, IRON) for z in (-190, 100)], sweep([(1400, 1000, -330), (1700, 1042, -196)], 8, STEEL, 8), fig="142")
put("seat", *C("seat_271", d=CD), fig="156")
put("seat", *C("seat_272", d=CD), fig="157")
put("seat", *C("floor_267", d=CD), block(1690, 2110, 1190, 1210, -880, -140, BLACK, 5), side([(1690, 1060), (1700, 1200), (2110, 1200), (2110, 1060)], -890, -882, BLACK), sheet([(1692, 1060, -880), (1692, 1060, -140), (1692, 1200, -140), (1692, 1200, -880)], BLACK, 6), fig="154")
put("floor", *C("floor_265", "floor_266", "floor_268", "floor_269", "floor_270", "floor_273", "floor_274", d=CD), fig="155")

# ══ 유압 ═════════════════════════════════════════════════════════════
put("hydtank", sweep([(1760, 720, 250), (1760, 720, 760)], 122, BLACK, 26), *[ringed(124, 9, IRON, (1760, 720, z), (0, 0, 1), 28, 6) for z in (360, 650)], disc(62, 758, 776, CASE, (1760, 720, 0), (0, 0, 1), 22, 4), *[bar((1640, 596, z), (1880, 596, z), 30, 16, FRAME) for z in (360, 650)], tube([(1720, 830, 700), (1660, 900, 720), (1640, 1020, 740)], 16, BLACK, 40, 10), drum(24, 830, 870, CASE, (1790, 0, 640), (0, 1, 0), 14, 4), fig="146")
put("hydtank", drum(17, 1570, 1604, BRASS, (1610, 0, TL - 40), (0, 1, 0), 12, 3), drum(10, 1604, 1622, BLACK, (1610, 0, TL - 40), (0, 1, 0), 12, 3), fig="147")
put("valve", *C("valve_255", d=CD), fig="152")
put("hydpipe", *C("hydpipe_257", d=CD), fig="148")
put("hydpipe", *C("hydpipe_258", d=CD), fig="149")
put("hydpipe", *C("hydpipe_260", d=(750, 0, 20)), fig="150")
put("hydpipe", drum(46, 640, 800, WHITE, (1780, 0, -330), (0, 1, 0), 22, 8), block(1730, 1830, 800, 850, -380, -280, CASE, 10), tube([(1740, 820, -300), (1680, 860, -250), (1650, 800, -210)], 16, BLACK, 40, 10), tube([(1820, 820, -360), (1840, 900, -300), (1700, 940, -200)], 16, BLACK, 40, 10), fig="151")
put("headlift", cylinder((1690, 560, 380), (1130, 420, 380), 44, BLACK), block(1660, 1740, 520, 610, 330, 430, FRAME, 8), bar((1130, 400, 330), (1130, 400, 430), 70, 60, FRAME), fig="153")

# ══ 미션 · 주행부 (YH6115와 같은 계열) ════════════════════════════════════
UD = (740, 0, 0)
for a, b in ((108, "210"), (128, "203"), (107, "209"), (109, "211"), (124, "228"), (125, "229")):
    put("mission", *C(f"mission_{b}", d=UD), fig=str(a))
for a, b in ((111, "213"), (112, "214"), (113, "215"), (114, "216"), (115, "217"), (116, "218"), (117, "219"), (118, "220"), (119, "221"), (120, "222"), (121, "224"), (122, "225")):
    put("missiongear", *C(f"missiongear_{b}", d=UD), fig=str(a))
put("axle", *C("axle_212", d=UD), fig="110")
put("axle", *C("axle_226", d=UD), fig="123")
put("hst", *C("hst_227", d=UD), fig="105")
put("hst", *[ringed(46, 4, RUBBER, (1640 + dx, 690 + dy, -98), (0, 0, 1), 20, 6) for dx in (-60, 60) for dy in (-60, 60)], *[hexbolt((1640 + dx, 690 + dy, -412), (0, 0, -1), 11, 14) for dx in (-90, 90) for dy in (-120, 120)], fig="106")
put("drivebelt", *C("drivebelt_204", d=(800, 0, -20)), fig="126")
put("threshbelt", pulley(1990, 930, 92, -214, -140, IRON, 4), belt([(1990, 930, 90), (*FN, 122)], -40, 56, 13), pulley(1990, 930, 90, -74, -8, IRON, 4), side(pill((2090, 1040), (2020, 1110), 26, 18), -20, -10, FRAME), *[bar((*a, -40), (*b, -40), 70, 7, FRAME, (0, 0, 1)) for a, b in zip(arc(*FN, 150, -60, 60, 7), arc(*FN, 150, -60, 60, 7)[1:])], fig="127")
WD = (740, 0, 0)
# 크롤러: 책 Fig.160 · 162 · 163 · 164 · 166 (한쪽에 트랙롤러 6, 이퀄라이저 없음, 윗롤러 1, 가이드 2, 500×90×54, 아이들러 275)
T = [1890 + 0.95 * v for v in (0, 202, 510, 885, 1176, 1406)]
TR = tracks((1740, 372, 125), (T[-1] + 356, 300, 128), T, [], 575, 500, 54, 82, 0, [2770], [(T[0] - 60, T[2] + 64, [(T[0] + T[1]) / 2, (T[1] + T[2]) / 2]), (T[3] - 60, T[5] + 70, [(T[3] + T[4]) / 2, (T[4] + T[5]) / 2])], {"hump": (2175, 3225 - 60)}, 62, spokes=5)
put("crawler", both(*TR["crawler"]), fig="166")
for a, b in ((165, "sprocket"), (161, "idler"), (162, "rollers"), (163, "carriers"), (164, "guides")):
    put("wheels", both(*TR[b]), fig=str(a))
put("trackframe", both(*TR["frame"]), fig="160")
put("swing", *C("swing_290", d=WD), fig="167")
put("swing", *C("swing_291", d=WD), fig="168")
put("chassis", *C("chassis_275", x=[(444, 1190), (3494, 4300)]), fig="158")
put("chassis", *C("chassis_280", d=UD), fig="159")

# ══ 전장 ═════════════════════════════════════════════════════════════
put("battery", *C("battery_321", d=(830, 0, 20)), fig="191")
put("battery", block(1400, 1760, 628, 642, -970, -520, FRAME, 4), *[bar((x, 640, -745), (x, 700, -745), 12, 420, FRAME) for x in (1404, 1756)], fig="224")
put("harness", *C("harness_322", x=[(547, 1400), (3300, 4100)]), fig="192")
put("harness", tube([(1560, 900, 690), (1300, 700, 700), (1000, 560, 690), (880, 640, 500), (870, 640, -300)], 9, WIRE, 60, 8), block(980, 1040, 540, 590, 676, 706, BLACK, 5), block(860, 890, 620, 660, 200, 270, BLACK, 5), fig="193")
put("harness", tube([(1700, 1500, 60), (2300, 1520, 56), (3000, 1520, 56), (3700, 1500, 56), (3780, 1100, 50)], 9, WIRE, 60, 8), tube([(2700, 1520, 56), (2720, 1100, 50), (2740, 800, 40)], 7, WIRE, 60, 8), *[block(x - 24, x + 24, y - 18, y + 18, 30, 60, BLACK, 4) for x, y in ((2300, 1520), (3000, 1520), (3760, 1200))], fig="194")
put("harness", *C("harness_327", d=CD), fig="188")
put("control", block(3600, 3860, 1400, 1410, -40, 60, FRAME, 3), side([(3600, 1300), (3860, 1300), (3860, 1420), (3600, 1420)], 58, 64, FRAME), sheet([(3590, 1440, -50), (3870, 1440, -50), (3870, 1430, 60), (3590, 1430, 60)], IRON, 5), block(3760, 3840, 1412, 1432, -20, 40, BLACK, 4), fig="195")
put("control", drum(46, 2752, 2782, WHITE, (1500, 0, -520), (0, 1, 0), 24, 8), tube([(1546, 2760, -520), (1900, 2766, -520), (2250, 2740, -400)], 6, WIRE, 60, 8), fig="196")
put("control", block(3620, 3740, 1412, 1436, -30, 50, SILVER, 6), *[bar((3630 + 14 * i, 1438, -20), (3630 + 14 * i, 1438, 40), 5, 6, SILVER) for i in range(8)], fig="197")

if __name__ == "__main__":
    export(sys.argv[1], mesh, nodes)
