"""보통형 콤바인 YH1150 전체 3D 모형을 만든다 (src/assets/models/yh1150.glb.gz).

실행:  v/bin/python scripts/models/yh1150.py <나올 파일.glb>   (v는 front_axle.py 머리말의 가상환경)
줄이기: yr8d.py 머리말과 같다.

근거
- 부품책(본체 · 엔진 · 스프레더)의 그림 이름과 부품 이름: 그림 하나에 조각 하나. 책의 그림 가운데 미션 · 크롤러 · 전장 · 캐빈 유리 쪽은 등록되어 있지 않아서 그 자리는 그림 번호 없이 모양만 있다.
- 겉모습은 앞 왼쪽 · 앞 오른쪽 · 왼쪽 옆(덮개를 벗긴 것까지)에서 찍은 실물 사진, 속은 탈곡통 · 그물망 · 피더 체인 · 초퍼를 분해한 사진을 보고 비율로 맞췄다.
  전체 크기와 크롤러 · 릴 · 탈곡통의 크기는 얀마가 밝힌 같은 계열의 제원. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 엔진(4TNV94F 계열)과 캐빈은 YH6115와 같은 계열이라 combine.py에서 그린 것을 옮겨 온다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 예취날. 왼쪽에 피더하우스와 탈곡통(앞뒤로 누움), 오른쪽에 캐빈 · 곡물탱크 · 엔진.
이름: 묶음_그림 번호. 엔진 책은 앞에 E, 스프레더 책은 S (src/lib/yh1150.ts와 같아야 한다).
"""
import math
import os
import pickle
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


def z2(x, y, r, a, b, color, n=22, c=0.0):
    return drum(r, a, b, color, (x, y, 0), (0, 0, 1), n, c)


def ax(r, a, b, color, y, z, n=22, c=0.0):
    return drum(r, a, b, color, (0, y, z), (1, 0, 0), n, c)


def across(mid, *rs):
    """왼쪽에 그린 것을 mid 면에 비춰 오른쪽에 놓는다."""
    out = []
    for r in rs:
        out += across(mid, *r) if isinstance(r, (list, tuple)) else [r.flip().move(z=2 * mid)]
    return out


def wheels(a, ra, b, rb, z):
    """두 스프로켓을 감은 체인."""
    ring = lambda c, r, n: [(c[0] + r * cos(t), c[1] + r * sin(t)) for t in np.arange(n) * 2 * pi / n]
    return vloop(convex(ring(a, ra + 3, 20) + ring(b, rb + 3, 16)), z, 24, 8, 12, CHAIN)


def lefty(a, b, *k):
    """왼나사 오거."""
    r = screw((a[0], a[1], -a[2]), (b[0], b[1], -b[2]), *k)
    return Raw(r.p * (1, 1, -1), r.n * (1, 1, -1), r.c, r.t[:, ::-1])


def arc(x, y, r, a, b, n):
    """(x, y) 둘레의 호 위 점들 (도)."""
    return [(x + r * cos(math.radians(t)), y + r * sin(math.radians(t))) for t in np.linspace(a, b, n)]


def bearing(x, y, z, s=1, r=52, color=CASE):
    """벽에 붙은 베어링 자리: 네모 플랜지와 둥근 통. s는 바깥 방향."""
    return [flange((x, y, z + s * 6), (0, 0, s), r * 2, 10, color), z2(x, y, r * 0.62, min(z, z + s * 34), max(z, z + s * 34), color, 18, 4)]


# ══ 플랫폼(예취대) ══════════════════════════════════════════════════════
ZH = 1295.0                                            # 디바이더 안쪽
FZ = (90.0, 790.0)                                     # 피더하우스 좌우
AX, AY = 610.0, 486.0                                  # 플랫폼 오거 축
SP = [(30, 208), (120, 440), (330, 640), (470, 862), (960, 905), (960, 215), (700, 172), (200, 176)]
hf = [side(SP, ZH, ZH + 8, BLACK), side(SP, -ZH - 8, -ZH, BLACK), bar((940, 880, -ZH), (940, 880, ZH), 80, 100, FRAME), bar((935, 232, -ZH), (935, 232, ZH), 70, 70, FRAME)]
hf += [bar((942, 270, z), (942, 840, z), 56, 50, FRAME) for z in (-ZH + 40, -860, -420, FZ[0] - 40, FZ[1] + 40, ZH - 40)]
hf += [sheet([(918, 560, a), (918, 560, b), (918, 850, b), (918, 850, a)], BLACK, 5) for a, b in ((-ZH, FZ[0]), (FZ[1], ZH))] + [sheet([(918, 740, FZ[0]), (918, 740, FZ[1]), (918, 850, FZ[1]), (918, 850, FZ[0])], BLACK, 5)]
hf += [bar((912, 700, -ZH), (912, 700, FZ[0]), 24, 10, FRAME), bar((912, 700, FZ[1]), (912, 700, ZH), 24, 10, FRAME), *[bar((960, 905, z), (1010, 960, z), 40, 60, FRAME) for z in (-ZH + 20, ZH - 20)]]
put("headframe", *hf, fig="34")
skid = lambda z: [shell([(170, 158), (300, 96), (640, 90), (790, 150)], z - 80, z + 80, IRON, 8), bar((300, 104, z), (300, 176, z), 60, 30, FRAME), bar((640, 98, z), (640, 172, z), 60, 30, FRAME)]
put("headframe", *[g for z in (-1080, -360, 380, 1080) for g in skid(z)], sweep([(560, 150, -1200), (560, 150, 1200)], 12, STEEL, 8), *[bar((560, 150, z), (420, 120, z), 10, 40, FRAME) for z in (-1080, 1080)], fig="35")
floor = [(70, 224), (250, 210), (360, 214), *arc(AX, AY, 288, 218, 330, 12), (912, 470)]
put("floor", shell(floor, -ZH, FZ[0], PLATE, 5), shell(floor[:-3], FZ[0], FZ[1], PLATE, 5), shell(floor, FZ[1], ZH, PLATE, 5), *[sheet([(300, 216, a), (300, 216, b), (330, 232, b), (330, 232, a)], STEEL, 4) for a, b in ((-ZH + 20, -300), (-280, 480), (500, ZH - 20))], *[bar((905, y, a), (905, y, b), 26, 8, STEEL) for y in (520,) for a, b in ((-ZH, FZ[0] - 10), (FZ[1] + 10, ZH))], fig="36")
put("floor", sheet([(52, 236, -ZH), (52, 236, ZH), (240, 222, ZH), (240, 222, -ZH)], BODY, 5), bar((62, 214, -ZH), (62, 214, ZH), 30, 40, BODY), fig="37")

# 예취날: 손가락(수확에지) 34개와 삼각 날
kz = np.linspace(-ZH + 38, ZH - 38, 34)
gd = [bar((46, 240, -ZH), (46, 240, ZH), 40, 12, IRON), bar((66, 256, -ZH), (66, 256, ZH), 22, 8, STEEL)]
for z in kz:
    gd += [loft([[(x, y + dy * h, z + dz * w) for dy, dz in ((-1, -1), (-1, 1), (1, 1), (1, -1))] for x, y, h, w in ((40, 240, 11, 15), (-20, 242, 10, 12), (-86, 238, 3, 3))], GOLD)]
gd += [sheet([(52, 250, z - 36), (52, 250, z + 36), (-44, 250, z)], BLADE, 3) for z in (kz[:-1] + kz[1:]) / 2]
put("knife", *gd, bar((300, 264, -ZH + 18), (20, 262, -ZH + 18), 10, 34, IRON), bar((300, 252, -ZH + 34), (20, 252, -ZH + 34), 34, 8, IRON), *[bar((58, 262, z), (20, 264, z), 26, 8, IRON) for z in np.linspace(-1160, 1160, 9)], fig="41")

# 디바이더: 뿔처럼 치켜든 옆판과 뾰족한 코
HORN = [(330, 215), (60, 206), (-90, 214), (-210, 270), (-282, 420), (-284, 620), (-232, 800), (-196, 660), (-96, 560), (110, 560), (330, 642)]


def divider(s, color=BLACK):
    a = s * (ZH + 9)
    nose = loft([[(x, y + h * sin(t), s * (ZH + 34) + w * cos(t)) for t in np.arange(10) * pi / 5] for x, y, h, w in ((-300, 236, 6, 5), (-190, 252, 34, 24), (-40, 268, 52, 34), (150, 280, 58, 34), (330, 290, 56, 20))], color)
    return [side(HORN, a, a + s * 8, color), nose, sweep([(-260, 250, a + s * 6), (300, 236, a + s * 6)], 15, FRAME, 10), sweep([(-284, 420, a + s * 4), (-284, 620, a + s * 4), (-236, 796, a + s * 4)], 7, FRAME, 8), bar((180, 560, a + s * 14), (240, 330, a + s * 14), 34, 12, FRAME), shell([(-150, 196), (-20, 172), (180, 166)], a - s * 40, a + s * 60, IRON, 6)]


put("divider", *divider(1), fig="42")
put("divider", *divider(-1), fig="43")
rn = lambda s: [loft([[(x, y + h * sin(t), s * (ZH + 40 + o) + w * cos(t)) for t in np.arange(12) * pi / 6] for x, y, h, w, o in ((-760, 212, 5, 4, 0), (-600, 250, 34, 26, 0), (-400, 300, 66, 42, 4), (-215, 330, 84, 46, 8))], RED), bar((-230, 300, s * (ZH + 44)), (-120, 290, s * (ZH + 44)), 50, 26, FRAME), hose([(-190, 340, s * (ZH + 60)), (-100, 400, s * (ZH + 40))], 9, STEEL, 9, 8, 8), sweep([(-560, 290, s * (ZH + 44)), (-300, 520, s * (ZH + 90)), (60, 640, s * (ZH + 80))], 8, STEEL, 8)]
put("divider", *rn(1), *rn(-1), fig="44")

# 옆 덮개 (빨강)
LC = [(400, 640), (482, 850), (958, 892), (958, 236), (720, 196), (430, 250)]
put("headcover", side(LC, ZH + 118, ZH + 126, RED), loft([[(x, y, z) for x, y in LC] for z in (ZH + 12, ZH + 118)], REDD, False), block(560, 640, 800, 826, ZH + 126, ZH + 134, BLACK, 3), *[nut(x, y, ZH + 126) for x, y in ((470, 300), (930, 270), (930, 860))], fig="48")
RC = [(958, 892), (478, 872), (60, 566), (150, 268), (560, 176), (800, 176), (958, 460)]
put("headcover", side(RC, -ZH - 168, -ZH - 160, RED), loft([[(x, y, z) for x, y in RC] for z in (-ZH - 160, -ZH - 12)], REDD, False), *[bar((*a, -ZH - 168), (*b, -ZH - 168), 14, 14, REDD, (0, 0, 1)) for a, b in (((958, 620), (300, 600)), ((300, 600), (130, 400)))], *[disc(26, -ZH - 176, -ZH - 168, REDD, (x, y, 0), (0, 0, 1), 18) for x, y in ((360, 330), (900, 540))], block(560, 660, 800, 822, -ZH - 176, -ZH - 168, BLACK, 3), side([(958, 380), (1086, 380), (1086, 834), (958, 890)], -ZH - 160, -ZH - 153, BLACK), sheet([(1086, 380, -ZH - 156), (1086, 380, -ZH - 8), (1086, 834, -ZH - 8), (1086, 834, -ZH - 156)], BLACK, 5), fig="49")

# 예취날 구동 (오른쪽 덮개 속): 구동축 끝 풀리 → 벨트 → 흔들이 케이스 → 암 → 날
KB = -ZH - 140
KX, KY = 390.0, 430.0                                  # 드라이브케이스 풀리
Q18, Q19 = (1010.0, 470.0), (1010.0, 700.0)            # P.F. 구동축 · 릴 구동축
put("knifedrive", pulley(*Q18, 62, KB - 15, KB + 15, IRON), belt([(KX, KY, 80), (*Q18, 60)], KB, 18, 11), pulley(870, 562, 38, KB - 13, KB + 13, STEEL), side(pill(Q18, (870, 562), 30, 18), KB + 20, KB + 30, FRAME), sweep([(870, 562, KB + 26), (870, 562, KB - 16)], 10, STEEL, 10), sweep([(940, 530, KB + 40), (940, 262, KB + 40)], 7, STEEL, 8), hose([(940, 520, KB + 40), (940, 430, KB + 40)], 14, STEEL, 11, 9, 8), block(922, 958, 250, 276, KB + 30, KB + 60, FRAME, 4), fig="40")
put("knifedrive", block(312, 462, 356, 496, -ZH - 92, -ZH - 12, CASE, 24), disc(56, -ZH - 104, -ZH - 90, CASE, (KX, KY, 0), (0, 0, 1), 22), pulley(KX, KY, 82, KB - 16, KB + 16, IRON), sweep([(KX, KY, -ZH - 90), (KX, KY, KB - 20)], 14, STEEL, 12), disc(44, 462, 480, CASE, (0, 424, -ZH - 52), (1, 0, 0), 20), *[hexbolt((482, 424 + 32 * sin(t), -ZH - 52 + 32 * cos(t)), (1, 0, 0), 7, 8) for t in np.arange(4) * pi / 2 + pi / 4], disc(34, 286, 314, CASE, (0, 424, -ZH - 52), (1, 0, 0), 20), sweep([(236, 424, -ZH - 52), (470, 424, -ZH - 52)], 15, STEEL, 12), hexbolt((KX - 30, 498, -ZH - 52), (0, 1, 0), 11, 14), fig="38")
put("knifedrive", disc(30, 248, 284, IRON, (0, 424, -ZH - 52), (1, 0, 0), 20), bar((266, 420, -ZH - 52), (266, 292, -ZH - 92), 26, 34, IRON, (0, 0, 1)), *[disc(24, 252, 280, IRON, (0, 280, z), (1, 0, 0), 18) for z in (-ZH - 96, -ZH - 40)], *[bar((x, 280, -ZH - 100), (x, 280, -ZH - 36), 7, 30, STEEL) for x in (246, 286)], *[sweep([(238, 280, z), (294, 280, z)], 8, STEEL, 10) for z in (-ZH - 96, -ZH - 40)], sweep([(266, 280, -ZH - 40), (266, 272, -ZH + 26)], 9, STEEL, 10), hexbolt((266, 274, -ZH + 26), (0, 0, 1), 15, 12), fig="39")
put("headpipe", *[tube([(1230, 760 + 26 * i, 900 + 8 * i), (1080, 820 + 26 * i, 940), (990, 780 + 24 * i, 900 - 40 * i), (984, 640, 860 - 40 * i)], 11, WIRE, 60, 8) for i in range(4)], sheet([(1000, 830, 700), (1000, 830, 980), (1000, 600, 980), (1000, 600, 700)], BLACK, 6), *[disc(17, 0, 34, BRASS, (1002, 640, 860 - 40 * i), (1, 0, 0), 12) for i in range(4)], tube([(984, 900, 840), (980, 930, 0), (980, 930, -1100), (990, 900, -1260)], 11, WIRE, 60, 8), tube([(984, 912, 860), (984, 960, 1200), (1010, 940, 1330)], 11, WIRE, 40, 8), fig="72")

# 플랫폼 뒤를 가로지르는 구동축들
PZR = -ZH - 60
DZ = -ZH - 118                                         # 릴 구동이 든 오른쪽 상자 가운데
put("headshaft", sweep([(*Q18, -176), (*Q18, KB - 24)], 19, STEEL, 14), z2(*Q18, 22, -250, -190, STEEL, 18), *bearing(*Q18, -392, 1), *bearing(*Q18, -ZH - 8, -1), sprocket(42, 10, GREY, (*Q18, -760), 24, (0, 0, 1), 26), sheet([(1072, 446, -470), (1072, 446, -ZH + 40), (1000, 400, -ZH + 40), (1000, 400, -470)], BLACK, 5), hexbolt((*Q18, KB - 24), (0, 0, -1), 16, 14), fig="18")
put("headshaft", sweep([(*Q19, -232), (*Q19, DZ + 12)], 15, STEEL, 12), sweep([(*Q19, -448), (*Q19, -ZH + 34)], 26, BLACK, 14), *bearing(*Q19, -392, 1, 46), *bearing(*Q19, -ZH - 8, -1, 46), side(pill(Q19, (944, 650), 40, 26), -ZH - 22, -ZH - 14, FRAME), fig="19")
put("headshaft", *[g for a, b in (((1116, 560, -20), (*Q18, -160)),) for g in (sweep([a, b], 14, STEEL, 10), *[block(*[v for c in p for v in (c - 20, c + 20)], IRON, 7) for p in (a, b)], *[sweep([np.add(p, (0, -30, 0)), np.add(p, (0, 30, 0))], 9, STEEL, 10) for p in (a, b)], sweep([np.add(a, np.subtract(b, a) * 0.2), np.add(a, np.subtract(b, a) * 0.8)], 22, BLACK, 12))], fig="20")

# 플랫폼 오거
AR = 150.0
put("paug", drum(AR, -ZH + 40, ZH - 40, PLATE, (AX, AY, 0), n=30, axis=(0, 0, 1)), *[ringed(AR + 2, 5, IRON, (AX, AY, z), (0, 0, 1), 30, 6) for z in (-1200, -500, 60, 820, 1200)],
    lefty((AX, AY, -ZH + 40), (AX, AY, FZ[0] - 30), 262, 400, PLATE, 40, 22, 4), screw((AX, AY, FZ[1] + 30), (AX, AY, ZH - 40), 262, 400, PLATE, 40, 22, 4), fig="52")
hole = [(z, t) for i, z in enumerate(np.linspace(FZ[0] + 40, FZ[1] - 40, 6)) for t in (i * 1.05, i * 1.05 + pi)]
put("paug", *[g for z, t in hole[::3] for g in (disc(58, AR - 6, AR + 5, STEEL, (AX, AY, z), (cos(t + .6), sin(t + .6), 0), 20), *[hexbolt((AX + (AR + 5) * cos(t + .6) - 40 * sin(t + .6) * k, AY + (AR + 5) * sin(t + .6) + 40 * cos(t + .6) * k, z), (cos(t + .6), sin(t + .6), 0), 7, 6) for k in (-1, 1)])], fig="53")
fz = lambda z, t: ((AX + 40 * cos(2.6) + 60 * cos(t), AY + 40 * sin(2.6) + 60 * sin(t), z), (AX + 268 * cos(t), AY + 268 * sin(t), z))
put("finger", *[g for z, t in hole for g in (sweep([*fz(z, t)], 8, STEEL, 8), disc(17, AR - 2, AR + 14, CASE, (AX, AY, z), (cos(t), sin(t), 0), 12))], fig="54")
put("finger", sweep([(AX + 40 * cos(2.6), AY + 40 * sin(2.6), FZ[0] - 10), (AX + 40 * cos(2.6), AY + 40 * sin(2.6), FZ[1] + 10)], 17, STEEL, 12), *[drum(44, z - 13, z + 13, CASE, (AX + 40 * cos(2.6), AY + 40 * sin(2.6), 0), (0, 0, 1), 18, 4) for z in np.linspace(FZ[0] + 40, FZ[1] - 40, 6)], *[side(pill((AX, AY), (AX + 40 * cos(2.6), AY + 40 * sin(2.6)), 34, 26), z - 8, z + 8, IRON) for z in (FZ[0] - 16, FZ[1] + 16)], sweep([(AX, AY, FZ[1] + 16), (AX, AY, ZH + 40)], 20, STEEL, 12), fig="55")
put("finger", side([(AX - 90, AY - 40), (AX + 60, AY - 80), (AX + 100, AY + 60), (AX - 40, AY + 110)], ZH + 12, ZH + 20, FRAME), *bearing(AX, AY, ZH + 18, 1, 46), side(pill((AX, AY), (AX - 130, AY + 150), 24, 14), ZH + 58, ZH + 68, STEEL), nut(AX - 130, AY + 150, ZH + 68), *bearing(AX, AY, -ZH - 8, -1, 46), fig="56")
put("finger", *[sheet([(905, 330, a), (905, 330, b), (840, 690, b), (840, 690, a)], BODY, 5) for a, b in ((FZ[0] - 210, FZ[0] - 16), (FZ[1] + 16, FZ[1] + 210))], fig="57")
put("augdrive", vloop(convex([(AX + 118 * cos(t), AY + 118 * sin(t)) for t in np.arange(26) * pi / 13] + [(1010 + 50 * cos(t), 470 + 50 * sin(t)) for t in np.arange(14) * pi / 7]), PZR, 26, 9, 14, CHAIN), sprocket(46, 12, GREY, (820, 610, PZR), 13, (0, 0, 1), 18), bar((820, 610, PZR + 20), (900, 720, PZR + 20), 34, 10, FRAME), hose([(900, 720, PZR + 20), (930, 820, PZR + 20)], 9, STEEL, 9, 8, 8), sprocket(118, 13, GREY, (AX, AY, PZR), 32, (0, 0, 1), 40), sprocket(48, 13, GREY, (*Q18, PZR), 15, (0, 0, 1), 28), fig="50")
put("augdrive", z2(AX, AY, 74, PZR - 46, PZR - 14, IRON, 24, 4), z2(AX, AY, 66, PZR - 60, PZR - 46, CASE, 22, 4), hose([(AX, AY, PZR - 62), (AX, AY, PZR - 100)], 34, STEEL, 13, 12, 5), z2(AX, AY, 18, PZR - 112, -ZH + 60, STEEL, 12), nut(AX, AY, PZR - 100, -1, 24, STEEL), fig="51")

# ══ 릴 ═══════════════════════════════════════════════════════════════
CX, CY, RR = 350.0, 1050.0, 450.0                      # 릴 축과 바(러그바)까지의 반지름
RA = [math.radians(20 + 60 * i) for i in range(6)]
bat = [(CX + RR * cos(t), CY + RR * sin(t)) for t in RA]
RE = 1190.0                                            # 양 끝 거미 자리
put("reel", sweep([(CX, CY, -ZH - 70), (CX, CY, ZH + 70)], 24, IRON, 14), *[z2(CX, CY, 60, z - 5, z + 5, IRON, 22) for z in (-400, 0, 400)], fig="21")
hexa = lambda r, k=0.0: [(CX + r * cos(t + k), CY + r * sin(t + k)) for t in RA]
put("reel", *[g for z in (-RE, RE) for g in (side(hexa(196, pi / 6), z - 5, z + 5, BLACK), z2(CX, CY, 62, z - 26, z + 26, CASE, 22, 5), *[hexbolt((x, y, z + 5), (0, 0, 1), 9, 8) for x, y in hexa(120)], *[hexbolt((x, y, z - 5), (0, 0, -1), 9, 8) for x, y in hexa(120)])], fig="22")
sp = []
for z in (-RE, RE):
    for t in RA:
        c_, s_ = cos(t), sin(t)
        q = lambda r, w: (CX + r * c_ - w * s_, CY + r * s_ + w * c_)
        sp += [side([q(90, -46), q(RR - 30, -26), q(RR + 16, -20), q(RR + 16, 20), q(RR - 30, 26), q(90, 46)], z + 6, z + 12, BLACK), *[z2(*q(r, 0), 12, z + 12, z + 13, HOLE, 10) for r in (220, 280, 340)], sweep([(*q(RR, 0), z - 20), (*q(RR, 0), z + 34)], 24, CASE, 14)]
    for a, b in zip(bat, bat[1:] + bat[:1]):
        sp += [sweep([(*a, z + 14), (*b, z + 14)], 5, STEEL, 6)]
put("reel", *sp, fig="23")
wire = lambda x, y, z: sweep([(x + 8, y + 20, z), (x + 26, y - 4, z), (x - 8, y - 62, z), (x + 12, y - 122, z), (x - 16, y - 196, z)], 3.6, STEEL, 5, False)
put("reel", *[g for x, y in bat for g in (sweep([(x, y, -RE - 34), (x, y, RE + 34)], 17, BLACK, 12), *[h for z in np.linspace(-1130, 1130, 19) for h in (wire(x, y, z), z2(x, y, 23, z - 9, z + 9, STEEL, 10))])], fig="24")
put("reel", *[g for x, y in bat for g in (bar((x + 6, y + 26, -1150), (x + 6, y + 26, 1150), 6, 34, BLACK), *[hexbolt((x + 9, y + 28, z), (1, 0, 0), 7, 6, STEEL) for z in np.linspace(-1080, 1080, 9)])], fig="25")
off = (44.0, -52.0)                                    # 타인을 늘 아래로 세우는 치우친 바퀴
sl = [ringed(146, 7, BLACK, (CX + off[0], CY + off[1], RE + 52), (0, 0, 1), 36, 8), z2(CX + off[0], CY + off[1], 40, RE + 40, RE + 64, CASE, 18, 4), *[bar((CX + off[0] + 40 * cos(t), CY + off[1] + 40 * sin(t), RE + 52), (CX + off[0] + 146 * cos(t), CY + off[1] + 146 * sin(t), RE + 52), 8, 20, BLACK) for t in RA]]
sl += [g for x, y in bat for g in (bar((x + off[0], y + off[1], RE + 50), (CX + off[0] + (x - CX) * 0.33, CY + off[1] + (y - CY) * 0.33, RE + 50), 8, 30, BLACK), side(pill((x, y), (x + off[0], y + off[1]), 18, 14), RE + 36, RE + 44, IRON))]
sl += [block(CX - 60, CX + 60, CY - 46, CY + 46, min(a, b), max(a, b), CASE, 10) for a, b in ((ZH + 36, ZH + 100), (-ZH - 36, -ZH - 90))]
put("reel", *sl, fig="26")

PV = (1010.0, 970.0)                                   # 릴 암이 매달린 자리
AZL, AZR = ZH + 68, -ZH - 62
up = np.subtract((CX, CY), PV) / np.linalg.norm(np.subtract((CX, CY), PV))
nv = np.array((-up[1], up[0]))
if nv[1] < 0:
    nv = -nv
am = lambda u, n: tuple(np.asarray(PV) + up * u + nv * n)
arm_ = [am(-60, 20), am(-40, 70), am(120, 92), am(330, 62), am(960, 46), am(960, -46), am(420, -50), am(200, -96), am(30, -70), am(-60, -40)]
put("reelarm", side(arm_, AZL - 30, AZL + 30, RED), side([am(560, 60), am(780, 60), am(780, -60), am(560, -60)], AZL - 38, AZL + 38, REDD), *[side(pill(PV, (1000, 890), 44, 60), AZL + s * 40 - 6, AZL + s * 40 + 6, BLACK) for s in (-1, 1)], z2(*PV, 22, AZL - 60, AZL + 60, STEEL, 16), z2(CX, CY, 14, AZL + 38, AZL + 48, WHITE, 14), *[z2(*PV, 22, AZR - 50, AZR + 50, STEEL, 16)],
    side([am(-60, 40), am(960, 40), am(960, -40), am(-60, -50)], AZR - 20, AZR + 20, FRAME), *[side(pill(PV, (1000, 890), 44, 60), AZR + s * 34 - 5, AZR + s * 34 + 5, BLACK) for s in (-1, 1)], sweep([(1010, 960, ZH), (1010, 960, -ZH)], 24, FRAME, 14), fig="27")
put("reelarm", cylinder((880, 690, AZL), am(300, -60) + (AZL,), 30, RED), cylinder((880, 690, AZR), am(300, -50) + (AZR,), 30, RED), *[block(850, 910, 640, 700, z - 34, z + 34, FRAME, 6) for z in (AZL, AZR)], *[cylinder(am(420, 0) + (z,), am(700, 0) + (z,), 20, FRAME) for z in (AZL + 52, AZR + 38)], sweep([am(500, -30) + (AZL + 46,), am(500, -30) + (AZR,)], 11, STEEL, 10), fig="33")
put("reeldrive", sprocket(36, 11, GREY, (*Q19, DZ + 26), 11, (0, 0, 1), 22), sprocket(86, 11, GREY, (*PV, DZ + 26), 30, (0, 0, 1), 34), wheels(PV, 86, Q19, 36, DZ + 26), sprocket(44, 11, GREY, (*PV, DZ), 14, (0, 0, 1), 26), z2(*PV, 16, DZ - 30, AZR + 40, STEEL, 12), disc(30, DZ - 26, DZ - 12, CASE, (*PV, 0), (0, 0, 1), 18), fig="28")
P1_, P2_ = am(330, 66), am(420, 70)                    # 릴 체인 텐션
far = [(CX + 92 * cos(t), CY + 92 * sin(t)) for t in np.arange(22) * pi / 11] + [(PV[0] + 46 * cos(t), PV[1] + 46 * sin(t)) for t in np.arange(14) * pi / 7]
put("reeldrive", sprocket(90, 11, GREY, (CX, CY, DZ), 30, (0, 0, 1), 34), *[ringed(104, 5, GREY, (CX, CY, DZ + s * 12), (0, 0, 1), 34, 6) for s in (-1, 1)], vloop(convex(far), DZ, 24, 8, 12, CHAIN), *[sprocket(30, 10, GREY, (*q, DZ), 11, (0, 0, 1), 14) for q in (am(340, 98), am(450, 48))], side(pill(am(330, 104), am(460, 44), 18, 18), DZ - 18, DZ - 10, FRAME), sweep([am(470, 20) + (DZ + 24,), am(840, 10) + (DZ + 24,)], 7, STEEL, 8), hose([am(480, 20) + (DZ + 24,), am(580, 17) + (DZ + 24,)], 13, STEEL, 10, 8, 10), block(*[v for c, h in zip(am(465, 24) + (DZ + 12,), (14, 14, 16)) for v in (c - h, c + h)], FRAME, 3), fig="29")
VZ = -300.0                                            # 릴 변속 풀리: 예취대 뒤, 피더 바로 오른쪽
cone = lambda at, z, s, r: loft([[(at[0] + q * cos(t), at[1] + q * sin(t), z + s * d) for t in np.arange(22) * pi / 11] for q, d in ((r, 26), (r, 20), (r * 0.42, 3), (r * 0.42, 0))], IRON)
put("reelshift", *[g for q in (Q18, Q19) for g in (cone(q, VZ, 1, 88), cone(q, VZ, -1, 88), z2(*q, 28, VZ - 42, VZ + 42, CASE, 16))], belt([(*Q18, 56), (*Q19, 70)], VZ, 24, 12), hose([(*Q19, VZ + 34), (*Q19, VZ + 84)], 36, STEEL, 13, 12, 5), disc(44, VZ + 84, VZ + 90, STEEL, (*Q19, 0), (0, 0, 1), 20), ringed(50, 9, STEEL, (*Q18, VZ + 40), (0, 0, 1), 26, 8), fig="30")
put("reelshift", *[bar((1010 + s * a, y0, VZ + 60), (1010 + s * b, y1, VZ + 60), 8, 26, FRAME, (0, 0, 1)) for s in (-1, 1) for a, b, y0, y1 in ((22, 62, 356, 428), (62, 62, 428, 512), (62, 22, 512, 604))], *[sweep([(976, y, VZ + 60), (1044, y, VZ + 60)], 8, STEEL, 10) for y in (360, 596)], bar((1010, 352, VZ + 60), (950, 250, VZ + 60), 30, 16, FRAME, (0, 0, 1)), fig="31")
put("reelshift", block(994, 1026, 578, 612, VZ + 46, VZ + 74, IRON, 4), sweep([(1010, 588, VZ + 100), (1010, 588, -470)], 8, STEEL, 10), hose([(1010, 588, VZ + 96), (1010, 588, VZ + 36)], 10, STEEL, 7, 8, 8), side([(960, 540), (1064, 540), (1064, 640), (960, 640)], -456, -448, FRAME), block(976, 1050, 552, 626, -520, -456, CASE, 10), disc(40, -536, -520, CASE, (1014, 588, 0), (0, 0, 1), 22), cylinder((1048, 600, -488), (1096, 740, -488), 27, BLACK), fig="32")
BOX = [(1160, 836), (1130, 1010), (1010, 1190), (300, 1322), (168, 1196), (226, 962), (640, 930), (900, 850)]
put("reelcover", side(BOX, DZ - 136, DZ - 128, RED), loft([[(x, y, z) for x, y in BOX] for z in (DZ - 128, DZ + 60)], REDD, False), *[bar((*a, DZ - 136), (*b, DZ - 136), 12, 12, REDD, (0, 0, 1)) for a, b in (((1090, 1000), (330, 1200)),)], *[nut(x, y, DZ - 136, -1) for x, y in ((1090, 880), (980, 1130), (330, 1270), (270, 1000))], fig="47")
put("reelcover", *[side([(1000, 372), (1120, 372), (1120, 748), (1078, 824), (1000, 824)], z - 3, z + 3, BLACK) for z in (-392, -196)], sheet([(1120, 372, -392), (1120, 372, -196), (1120, 748, -196), (1120, 748, -392)], BLACK, 5), sheet([(1120, 748, -392), (1120, 748, -196), (1078, 824, -196), (1078, 824, -392)], BLACK, 5), sheet([(1078, 824, -392), (1078, 824, -196), (1000, 824, -196), (1000, 824, -392)], BLACK, 5), block(1118, 1126, 640, 720, -340, -250, FRAME, 2), loft([[(1070 + 78 * cos(t), 520 + 78 * sin(t), z) for t in np.arange(13) * pi / 12 - 0.4] for z in (-190, 6)], BLACK, False), fig="45")
put("reelcover", side([(1120, 850), (1130, 930), (1070, 1040), (960, 1050), (950, 930), (1010, 850)], DZ + 70, DZ + 78, FRAME), loft([[(x, y, z) for x, y in [(1120, 850), (1130, 930), (1070, 1040), (960, 1050), (950, 930), (1010, 850)]] for z in (DZ + 52, DZ + 70)], FRAME, False), fig="46")

# ══ 피더하우스 ═════════════════════════════════════════════════════════
F0, F1 = (1125.0, 512.0), (1930.0, 1196.0)             # 앞 드럼 · 뒤 구동축
fd = np.subtract(F1, F0) / np.linalg.norm(np.subtract(F1, F0))
fn = np.array((-fd[1], fd[0]))
fl = float(np.linalg.norm(np.subtract(F1, F0)))
at = lambda u, n: tuple(np.asarray(F0) + fd * u + fn * n)
FH = [(980, 268), (980, 742), at(60, 214), at(fl - 40, 214), (2046, 1420), (2046, 1090), at(fl + 40, -206), at(150, -206), (1130, 290)]
put("feedhouse", *[side(FH, z - 4, z + 4, BLACK) for z in FZ], *[bar(at(u, n) + (z,), at(u + 330, n) + (z,), 14, 30, FRAME) for z in (FZ[0] - 12, FZ[1] + 12) for u, n in ((120, -90), (560, -90), (300, 90))], cylinder((1330, 420, FZ[1] + 40), (1700, 860, FZ[1] + 40), 16, BLACK), block(1290, 1360, 390, 440, FZ[1], FZ[1] + 60, FRAME, 5), *[bar((984, y, FZ[0] - 40), (984, y, FZ[1] + 40), 30, 50, FRAME) for y in (262, 748)], bar(at(620, 226) + (300,), at(620, 226) + (580,), 170, 10, PLATE, tuple(fn) + (0,)), fig="68")
put("feedhouse", sheet([at(-120, -205) + (FZ[0],), at(-120, -205) + (FZ[1],), at(fl + 40, -205) + (FZ[1],), at(fl + 40, -205) + (FZ[0],)], PLATE, 5), sheet([at(60, 213) + (FZ[0],), at(60, 213) + (FZ[1],), at(fl - 40, 213) + (FZ[1],), at(fl - 40, 213) + (FZ[0],)], BLACK, 5), sheet([(980, 742, FZ[0]), (980, 742, FZ[1]), at(60, 213) + (FZ[1],), at(60, 213) + (FZ[0],)], BLACK, 5), *[sheet([at(u, 217) + (z0,), at(u, 217) + (z0 + 260,), at(u + 300, 217) + (z0 + 260,), at(u + 300, 217) + (z0,)], BODY, 7) for u in (140, 560) for z0 in (140, 470)], fig="66")
ch = around([at(-6, 0), at(fl, 0)], 118)
seg = 2 * fl + 2 * pi * 118
sl_ = []
for i in range(16):
    d = seg * i / 16
    if d < fl:
        c0, n0 = at(d, 134), tuple(fn)
    elif d < fl + pi * 118:
        a_ = (d - fl) / 118
        v = fn * cos(a_) + fd * sin(a_); c0, n0 = tuple(np.asarray(F1) + v * 134), tuple(v)
    elif d < 2 * fl + pi * 118:
        c0, n0 = at(2 * fl + pi * 118 - d, -134), tuple(-fn)
    else:
        a_ = (d - 2 * fl - pi * 118) / 118
        v = -fn * cos(a_) - fd * sin(a_); c0, n0 = tuple(np.asarray(F0) + v * 134), tuple(v)
    along = np.array((-n0[1], n0[0], 0.0))
    sl_ += [bar((*c0, FZ[0] + 34), (*c0, FZ[1] - 34), 46, 7, DARK, (*n0, 0)), *[bar(np.array((*c0, FZ[0] + 34)) + along * k + np.array((*n0, 0)) * 13, np.array((*c0, FZ[1] - 34)) + along * k + np.array((*n0, 0)) * 13, 7, 30, DARK, (*n0, 0)) for k in (-20, 20)]]
put("feedchain", *[vloop(ch, z, 40, 16, 22, CHAIN) for z in (200, 680)], *sl_, *[sprocket(112, 16, GREY, (*F1, z), 27, (0, 0, 1), 34) for z in (200, 680)], fig="65")
put("feedchain", drum(108, FZ[0] + 40, FZ[1] - 40, PLATE, (*F0, 0), (0, 0, 1), 30), *[ringed(108, 7, IRON, (*F0, z), (0, 0, 1), 30, 6) for z in (160, 184, 696, 720)], sweep([(*F0, FZ[0] - 40), (*F0, FZ[1] + 40)], 17, STEEL, 12), *[side(pill(F0, at(150, 0), 40, 26), z - 5, z + 5, FRAME) for z in (FZ[0] + 16, FZ[1] - 16)], fig="64")
put("feedchain", *[g for z in (FZ[0] - 26, FZ[1] + 26) for g in (hose([at(60, 0) + (z,), at(230, 0) + (z,)], 17, STEEL, 13, 10, 8), sweep([at(-10, 0) + (z,), at(300, 0) + (z,)], 8, STEEL, 8), hexbolt(at(236, 0) + (z,), (*fd, 0), 15, 14), block(*[v for c, h in zip(at(262, 0) + (z,), (16, 16, 18)) for v in (c - h, c + h)], FRAME, 3))], fig="67")
FR = FZ[0] - 60                                        # 피더 구동은 오른쪽, 리버스 기어는 왼쪽
J0, J1, J2 = at(28, 40), at(270, 52), at(fl - 250, 24)     # 예취대로 나가는 축 · 앞 · 뒤 중간 스프로켓
put("feeddrive", sweep([(*F1, FR - 124), (*F1, FZ[1] + 168)], 20, STEEL, 14), *bearing(*F1, FZ[1] + 6, 1, 50), *bearing(*F1, FZ[0] - 6, -1, 50), *[side([at(fl - 90, -60), at(fl + 70, -60), at(fl + 70, 60), at(fl - 90, 60)], z - 4, z + 4, FRAME) for z in (FZ[0] - 12, FZ[1] + 12)], drum(92, FZ[0] + 60, FZ[1] - 60, PLATE, (*F1, 0), (0, 0, 1), 26), fig="58")
put("feeddrive", pulley(*F1, 128, FR - 112, FR - 56, IRON, 3), hexbolt((*F1, FR - 118), (0, 0, -1), 20, 16), sprocket(80, 12, GREY, (*F1, FR), 24, (0, 0, 1), 26), wheels(F1, 80, J2, 44, FR), *[g for q in (J1, J2) for g in (sprocket(44, 11, GREY, (*q, FR), 14, (0, 0, 1), 22), sprocket(50, 11, GREY, (*q, FR - 26), 16, (0, 0, 1), 22), sweep([(*q, FZ[0]), (*q, FR - 40)], 14, STEEL, 12))], wheels(J1, 50, J2, 50, FR - 26), sprocket(50, 11, GREY, (*J0, FR), 15, (0, 0, 1), 22), wheels(J0, 50, J1, 44, FR), sweep([(*J0, FZ[0] + 40), (*J0, -8)], 15, STEEL, 12), *[g for z in (FZ[0] - 16, FR - 18) for g in (z2(*J0, 34, z - 9, z + 9, CASE, 18), bar((*at(28, 74), z), (*at(28, 150), z), 18, 40, FRAME, (*fd, 0)))], fig="59")
put("feeddrive", sprocket(30, 11, GREY, (*at(560, -22), FR - 26), 11, (0, 0, 1), 14), side(pill(at(560, -22), at(760, -70), 20, 26), FR - 12, FR - 4, FRAME), sweep([(*at(760, -70), FZ[0]), (*at(760, -70), FR - 14)], 13, STEEL, 12), sweep([at(560, -22) + (FR - 46,), at(500, 150) + (FR - 46,)], 7, STEEL, 8), hose([at(532, 58) + (FR - 46,), at(502, 144) + (FR - 46,)], 14, STEEL, 11, 9, 8), block(*[v for c, h in zip(at(500, 152) + (FR - 30,), (18, 14, 26)) for v in (c - h, c + h)], FRAME, 3), bar(at(620, 222) + (FZ[0] + 120,), at(620, 222) + (FZ[1] - 120,), 50, 14, FRAME, (*fn, 0)), fig="60")
G8 = (F1[0] + 58, F1[1] - 104)                         # 리버스 기어 (막혔을 때 거꾸로 돌리는 장치)
put("feeddrive", sprocket(84, 16, GREY, (*F1, FZ[1] + 92), 36, (0, 0, 1), 34), sprocket(66, 16, GREY, (*F1, FZ[1] + 116), 28, (0, 0, 1), 30), sprocket(58, 16, GREY, (*G8, FZ[1] + 116), 24, (0, 0, 1), 24), sprocket(36, 16, GREY, (*G8, FZ[1] + 92), 15, (0, 0, 1), 22), sweep([(*G8, FZ[1] + 60), (*G8, FZ[1] + 152)], 14, STEEL, 12), side(pill(F1, G8, 58, 46), FZ[1] + 134, FZ[1] + 146, CASE), hexbolt((*F1, FZ[1] + 160), (0, 0, 1), 20, 16), side(pill((F1[0] - 8, F1[1] + 40), (F1[0] - 96, F1[1] + 96), 20, 16), FZ[1] + 146, FZ[1] + 154, FRAME), hose([(F1[0] - 100, F1[1] + 80, FZ[1] + 150), (F1[0] - 100, F1[1] - 40, FZ[1] + 150)], 11, STEEL, 9, 8, 12), sweep([(F1[0] - 96, F1[1] + 96, FZ[1] + 158), (1700, 1330, FZ[1] + 130), (1560, 1240, FZ[1] + 60), (1500, 1120, FZ[1] + 30)], 6, WIRE, 8), fig="71")
cc = [at(-46, 116), at(90, 132), at(fl + 60, 132), at(fl + 136, 40), at(fl + 100, -130), at(fl - 60, -130), at(380, -104), at(60, -40), at(-46, -20)]
put("feedcover", side(cc, FR - 130, FR - 124, BLACK), loft([[(x, y, z) for x, y in cc] for z in (FR - 124, FZ[0] - 6)], BLACK, False), *[nut(x, y, FR - 130, -1) for x, y in (at(150, 100), at(fl, 100), at(fl + 40, -90))], block(*[v for c, h in zip(at(fl - 60, 136) + (FR - 60,), (40, 12, 8)) for v in (c - h, c + h)], BLACK, 3), bar(at(90, -128) + (FZ[1] + 22,), at(fl - 130, -150) + (FZ[1] + 22,), 34, 74, BLACK), fig="63")
put("rolling", ringed(150, 22, CASE, (1954, 1190, 440), (*fd, 0), 40, 10), ringed(150, 13, STEEL, (1980, 1212, 440), (*fd, 0), 40, 8), fig="61")
put("rolling", *[g for z, y in ((FZ[0] - 70, 300), (FZ[1] + 70, 300), (FZ[0] - 70, 700), (FZ[1] + 70, 700)) for g in (drum(30, 984, 1030, IRON, (0, y, z), (1, 0, 0), 18, 4), block(1026, 1040, y - 46, y + 46, z - 40, z + 40, FRAME, 4))], fig="62")
put("rolling", *[bar((1012, y, FZ[0] - 110), (1012, y, FZ[1] + 110), 40, 60, FRAME) for y in (256, 770)], *[bar((1012, 256, z), (1012, 770, z), 40, 60, FRAME) for z in (FZ[0] - 100, FZ[1] + 100)], cylinder((1040, 300, -260), (1040, 420, FZ[0] - 100), 26, FRAME), block(1020, 1060, 800, 850, 500, 560, BLACK, 5), side(pill((1040, 780), (1040, 826), 20, 14), 460, 468, STEEL), fig="69")
put("rolling", *[g for z in (FZ[0] - 34, FZ[1] + 34) for g in (block(1950, 2050, 1110, 1290, z - 20, z + 20, CASE, 20),)], sheet([(2052, 1066, FZ[0]), (2052, 1066, FZ[1]), (2046, 1100, FZ[1]), (2046, 1100, FZ[0])], RUBBER, 6), block(1960, 2010, 1290, 1330, FZ[1] + 30, FZ[1] + 70, BLACK, 5), fig="70")

# ══ 탈곡통 ═════════════════════════════════════════════════════════════
ZL, ZR = 930.0, 36.0                                   # 탈곡부 왼쪽 · 오른쪽 벽
TY, TZ, TX0, TX1 = 1620.0, 480.0, 2086.0, 4386.0       # 탈곡통 축 (앞뒤로 누움)
CO = 212.0                                             # 통의 굵기
spiral = lambda x0, x1, r0, r1, t0, turns, n, t=5, color=PLATE: (lambda s: join(s, Raw(s.p + (t, 0, 0), -s.n, s.c, s.t[:, ::-1])))(surf(np.stack([np.stack([np.linspace(x0, x1, n), TY + r * np.sin(t0 + np.linspace(0, turns * 2 * pi, n)), TZ + r * np.cos(t0 + np.linspace(0, turns * 2 * pi, n))], 1) if np.isscalar(r) else np.stack([np.linspace(x0, x1, n), TY + r * np.sin(t0 + np.linspace(0, turns * 2 * pi, n)), TZ + r * np.cos(t0 + np.linspace(0, turns * 2 * pi, n))], 1) for r in (r0, r1)], 1), lambda i, j: color))
prof = [(0, TX0), (196, TX0), (196, TX0 + 10), (120, TX0 + 14), (CO, 2470), (CO, TX1), (0, TX1)]
put("drum", spin(prof, PLATE, (0, TY, TZ), (1, 0, 0), 34), ax(24, TX0 - 120, TX1 + 150, STEEL, TY, TZ, 14), *[ax(CO + 3, x, x + 12, IRON, TY, TZ, 34) for x in (2480, 3400, 4366)], *[bar((x, TY + (CO + 2) * cos(t), TZ + (CO + 2) * sin(t)), (x + 150, TY + (CO + 2) * cos(t), TZ + (CO + 2) * sin(t)), 90, 4, IRON, (0, cos(t), sin(t))) for x, t in ((2700, 0.5), (3600, 0.5))], fig="102")
wm = np.linspace(0, 1, 34)
imp = [spiral(TX0 + 16, 2500, 118 + 94 * wm, 196 + 122 * np.minimum(1, wm * 2.2), t0, 0.62, 34, 8) for t0 in (0.3, 0.3 + pi)]
tu, t0_, PITCH = 12.4, 1.2, 150.0
fl_ = spiral(2500, 2500 + PITCH * tu, CO - 4, 292, t0_, tu, int(tu * 24), 6)
tooth = []
for k in range(int(tu * 7)):
    a_ = t0_ + 2 * pi * k / 7
    x = 2500 + PITCH * k / 7
    e = np.array((0, sin(a_), cos(a_)))
    tooth += [bar((x + 3, *(np.array((TY, TZ)) + e[1:] * 262)), (x + 3, *(np.array((TY, TZ)) + e[1:] * 314)), 26, 15, IRON, (1, 0, 0))]
put("drum", *imp, fl_, *tooth, fig="103")
put("drum", *[g for x, s in ((TX0 - 40, -1), (TX1 + 60, 1)) for g in (ax(66, x - 16, x + 16, CASE, TY, TZ, 24, 5), front([(TZ + 100 * cos(t), TY + 100 * sin(t)) for t in np.arange(4) * pi / 2 + pi / 4], x - 6, x + 6, CASE), *[hexbolt((x + s * 6, TY + 74 * sin(t), TZ + 74 * cos(t)), (s, 0, 0), 9, 8) for t in np.arange(4) * pi / 2 + pi / 4])], block(TX1 + 40, TX1 + 80, TY - 130, TY - 90, TZ - 20, TZ + 20, BLACK, 4), fig="104")
CR = 350.0                                             # 그물망(콘케이브)
ca = np.radians(np.linspace(186, 354, 19))
con = [sweep([(2500, TY + CR * sin(a), TZ + CR * cos(a)), (4340, TY + CR * sin(a), TZ + CR * cos(a))], 6, MESHC, 5) for a in ca]
con += [join(*[bar((x, TY + CR * sin(a), TZ + CR * cos(a)), (x, TY + CR * sin(b), TZ + CR * cos(b)), 7, 13, MESHC, (0, sin(a), cos(a))) for a, b in zip(ca[::2], ca[2::2])]) for x in np.linspace(2510, 4330, 40)]
con += [join(*[bar((x, TY + (CR + 8) * sin(a), TZ + (CR + 8) * cos(a)), (x, TY + (CR + 8) * sin(b), TZ + (CR + 8) * cos(b)), 34, 10, IRON, (0, sin(a), cos(a))) for a, b in zip(ca[::2], ca[2::2])]) for x in (2496, 2960, 3420, 3880, 4344)] + [bar((2496, TY - 34, TZ + s * (CR + 4)), (4344, TY - 34, TZ + s * (CR + 4)), 30, 40, IRON) for s in (-1, 1)]
put("concave", *con, fig="105")

CV0, CV1, CVY = 2210.0, 4960.0, 1724.0                 # 흰 덮개 앞 · 뒤, 아래 선
cvs = lambda x, k=0.0: [(x, CVY, ZL + 58), (x, 2036 - k, ZL + 58), (x, 2300 - k, 770), (x, 2390 - k, 640), (x, 2390 - k, 60), (x, 2300 - k, ZR - 6)]
cvi = lambda x, k=0.0: [(x, y - (6 if i in (2, 3, 4) else 0), z - (6 if i < 3 else 0)) for i, (x, y, z) in enumerate(cvs(x, k))]
skin_ = lambda rows, color, t=6: [sheet([a, b, d, c], color, t) for r0, r1 in zip(rows, rows[1:]) for a, b, c, d in zip(r0, r0[1:], r1, r1[1:])]
put("drumcover", *skin_([cvs(CV0), cvs(4400, 6), cvs(CV1, 40)], WHITE), sheet(cvs(CV1, 40)[:3] + [cvs(CV1, 40)[5]], WHITE, 6), sheet([cvs(CV1, 40)[2], cvs(CV1, 40)[3], cvs(CV1, 40)[4], cvs(CV1, 40)[5]], WHITE, 6), bar((CV0, CVY + 4, ZL + 52), (CV1, CVY + 4, ZL + 52), 16, 20, RUBBER), *[nut(x, 1800, ZL + 60, 1, 8, STEEL) for x in np.linspace(2400, 4800, 9)], fig="83")
put("drumcover", *[bar((x, CVY + 50, ZL + 30), (x, CVY - 30, ZL + 30), 40, 14, FRAME) for x in (2300, 3300, 4300)], sweep([(CV0 + 40, 2296, ZR), (CV1 - 40, 2260, ZR)], 15, FRAME, 10), *[block(x - 26, x + 26, 2230, 2310, ZR - 18, ZR + 18, FRAME, 6) for x in (2400, 3500, 4700)], cylinder((2560, 1760, ZL - 20), (2820, 2260, 760), 13, BLACK), cylinder((4500, 1760, ZL - 20), (4240, 2250, 760), 13, BLACK), *[side(pill((x, 1690), (x, 1760), 18, 12), ZL + 62, ZL + 70, FRAME) for x in (2300, 4300)], fig="84")
vane = []
for x in np.linspace(2540, 4260, 10):                  # 덮개 안쪽에서 짚을 뒤로 보내는 송진밸브
    pts = [(x + (t - 90) * -1.1, TY + 344 * sin(math.radians(t)), TZ + 344 * cos(math.radians(t))) for t in np.linspace(24, 156, 9)]
    out_ = [(p[0], TY + (p[1] - TY) * 1.18, TZ + (p[2] - TZ) * 1.18) for p in pts]
    vane += [sheet([a, b, d, c], IRON, 5) for a, b, c, d in zip(pts, pts[1:], out_, out_[1:])]
put("drumcover", *vane, bar((2500, TY + 420, TZ), (4330, TY + 420, TZ), 26, 12, FRAME), *[sweep([(x, TY + 420, TZ), (x, TY + 352, TZ)], 9, STEEL, 8) for x in np.linspace(2540, 4260, 10)], sweep([(2500, TY + 420, TZ), (2420, TY + 460, 700), (2400, 1880, ZL + 40)], 9, STEEL, 8), fig="85")

BX, BY, BZ = 4560.0, 1500.0, -120.0                    # 탈곡통을 돌리는 베벨케이스
put("drumdrive", block(BX - 130, BX + 130, BY - 120, BY + 120, BZ - 110, BZ + 90, CASE, 36), ax(80, BX - 190, BX - 130, CASE, BY, BZ, 24, 6), ax(80, BX + 130, BX + 180, CASE, BY, BZ, 24, 6), z2(BX, BY, 84, BZ - 160, BZ - 110, CASE, 24, 6), *[hexbolt((BX + 180, BY + 62 * sin(t), BZ + 62 * cos(t)), (1, 0, 0), 8, 7) for t in np.arange(6) * pi / 3], *[bar((BX + s * 90, BY - 120, BZ), (BX + s * 90, 900, BZ), 60, 60, FRAME) for s in (-1, 1)], fig="91")
bev = lambda at_, axis_, r, h: spin([(0, 0), (r, 0), (r * 0.62, h), (0, h)], GREY, at_, axis_, 22)
put("drumdrive", ax(24, BX - 230, BX + 250, STEEL, BY, BZ, 14), z2(BX, BY, 24, BZ - 250, BZ - 20, STEEL, 14), bev((BX + 70, BY, BZ), (-1, 0, 0), 62, 40), bev((BX, BY, BZ - 70), (0, 0, 1), 62, 40), bev((BX - 70, BY, BZ), (1, 0, 0), 62, 40), fig="92")
RXP = 4700.0                                           # 탈곡통 뒤 벨트가 도는 면
xpul = lambda x0, x1, r, y, z, g=1, color=IRON: pulley(0, 0, r, x0, x1, color, g, axis=(1, 0, 0), at=(0, y, z))
xbelt = lambda wheels, x, w=18: [Raw(r.p[:, ::-1] + (x, 0, 0), r.n[:, ::-1], r.c, r.t[:, ::-1]) for r in [belt([(z, y, r) for z, y, r in wheels], 0, w, 11)]]
put("drumdrive", xpul(RXP, RXP + 72, 98, BY, BZ, 4), pulley(BX, BY, 150, BZ - 270, BZ - 210, IRON, 2), *[bar((BX + 160 * cos(t), BY + 160 * sin(t), BZ - 240), (BX + 190 * cos(t), BY + 190 * sin(t), BZ - 240), 12, 50, STEEL, (0, 0, 1)) for t in (0.6, 2.2, 4.0)], fig="93")
put("drumdrive", xpul(RXP + 6, RXP + 66, 50, 1720, 120, 1, STEEL), Raw((q_ := side(pill((120, 1720), (190, 1520), 30, 26), RXP - 22, RXP - 10, FRAME)).p[:, ::-1], q_.n[:, ::-1], q_.c, q_.t[:, ::-1]), hose([(RXP - 16, 1520, 190), (RXP - 16, 1390, 330)], 16, STEEL, 13, 10, 9), sweep([(RXP - 16, 1390, 330), (RXP - 16, 1320, 400)], 8, STEEL, 8), fig="94")
put("drumdrive", xpul(RXP, RXP + 72, 148, TY, TZ, 4), *[ax(60, RXP - 30, RXP + 90, STEEL, TY, TZ, 18, 5)], *xbelt([(TZ, TY, 146), (BZ, BY, 96)], RXP + 36, 66), *[bar((RXP + 6, TY, TZ), (RXP + 6, TY + 120 * sin(t), TZ + 120 * cos(t)), 30, 12, IRON, (1, 0, 0)) for t in np.arange(4) * pi / 2], fig="95")

# ══ 본체 틀과 벽 ═════════════════════════════════════════════════════════
BL = [(2050, 566), (2050, 1396), (4420, 1396), (4420, 566)]
HOLES = [(2830, 890, 190), (2520, 1300, 90), (3250, 930, 92), (3520, 760, 70), (4180, 720, 80), (2480, 770, 84)]
put("lowerbody", side(BL, ZL - 4, ZL + 4, BODY), *[z2(x, y, r, ZL + 4, ZL + 6, HOLE, 26) for x, y, r in HOLES], bar((2050, 1392, ZL + 12), (4420, 1392, ZL + 12), 30, 26, FRAME), bar((2050, 590, ZL + 8), (4420, 590, ZL + 8), 40, 18, FRAME), *[bar((x, 1000, ZL + 8), (x, 1390, ZL + 8), 26, 12, FRAME) for x in (2280, 3680, 4300)], fig="73")
put("lowerbody", side(BL, ZR - 4, ZR + 4, BODY), *[z2(x, y, r, ZR - 6, ZR - 4, HOLE, 26) for x, y, r in HOLES[:1] + HOLES[2:]], *[bar((x, 600, ZR - 8), (x, 1390, ZR - 8), 26, 12, FRAME) for x in (2280, 3200, 3900)], fig="74")
put("lowerbody", sheet([(2050, 566, ZR), (2050, 566, ZL), (2050, 1070, ZL), (2050, 1070, ZR)], BODY, 6), *[sheet([(2050, 1070, a), (2050, 1070, b), (2050, 1396, b), (2050, 1396, a)], BODY, 6) for a, b in ((ZR, FZ[0] - 6), (FZ[1] + 6, ZL))], bar((2042, 820, ZR), (2042, 820, ZL), 40, 16, FRAME), fig="75")
put("lowerbody", side([(4420, 566), (4420, 1396), (5060, 1396), (5060, 760), (4900, 640)], ZL - 4, ZL + 4, BODY), side([(4420, 640), (4420, 1396), (5060, 1396), (5060, 760), (4900, 660)], ZR - 4, ZR + 4, BODY), bar((4420, 1392, ZL + 10), (5060, 1392, ZL + 10), 30, 20, FRAME), block(4900, 4980, 1200, 1280, ZL + 4, ZL + 50, BLACK, 5), fig="76")
gut = lambda x, y, r: [(x - r * 2.6, y + r * 1.5), *arc(x, y, r, 200, 340, 8), (x + r * 2.6, y + r * 1.5)]
put("lowerbody", shell([(3100, 900), *gut(3520, 760, 92)], ZR + 6, ZL - 6, PLATE, 5), shell(gut(4180, 720, 86), ZR + 6, ZL - 6, PLATE, 5), shell([(4400, 850), (4900, 1010)], ZR + 6, ZL - 6, PLATE, 5), *[block(x - 60, x + 60, y - 110, y - 100, 200, 760, GREY, 3) for x, y in ((3520, 760), (4180, 720))], *[bar((x, y - 114, 300), (x, y - 114, 380), 16, 12, RED) for x, y in ((3520, 760), (4180, 720))], fig="77")
put("lowerbody", *[bar((2060, 1420, z), (5040, 1420, z), 50, 50, FRAME) for z in (ZL - 24, ZR + 24)], *[bar((x, 1420, ZR), (x, 1420, ZL), 40, 50, FRAME) for x in (2080, 4400, 5030)], *[bar((x, 560, z), (x, 1400, z), 50, 40, FRAME) for x in (2080, 4410) for z in (ZL - 24, ZR + 24)], fig="78")
put("upperbody", side([(2060, 1400), (2060, 1712), (4960, 1712), (4960, 1400)], ZL - 4, ZL + 4, BODY), bar((2060, 1712, ZL + 22), (4960, 1712, ZL + 22), 60, 18, BODY), *[side([(x - 14, 1430), (x + 14, 1430), (x + 6, 1560), (x - 6, 1560)], ZL + 4, ZL + 34, FRAME) for x in (3060, 4100)], *[side(pill((x, 1650), (x, 1700), 16, 12), ZL + 30, ZL + 44, FRAME) for x in (2300, 4300)], fig="79")
put("upperbody", loft([[(x, TY + dy, TZ + dz) for dy, dz in q] for x, q in ((2056, [(-520, -330), (-520, 330), (-200, 340), (-200, -340)]), (2250, [(-370, -250), (-370, 250), (-130, 330), (-130, -330)]))], PLATE, False), *[sheet([(2070, TY - 330, TZ + s * 100), (2260, TY - 352, TZ + s * 60), (2260, TY - 300, TZ + s * 60), (2070, TY - 220, TZ + s * 100)], IRON, 6) for s in (-1, 1)], *[sheet([(2048, y0, a), (2048, y0, b), (2048, y1, b), (2048, y1, a)], BODY, 6) for a, b, y0, y1 in ((ZR, ZL, 1424, CVY + 74), (ZR, FZ[0], 1396, 1424), (FZ[1], ZL, 1396, 1424))], fig="80")
part_ = lambda x: [sheet([(x, TY + 352 * sin(a), TZ + 352 * cos(a)), (x, TY + 352 * sin(b), TZ + 352 * cos(b)), (x, max(1404, TY + 460 * sin(b)), TZ + 440 * cos(b)), (x, max(1404, TY + 460 * sin(a)), TZ + 440 * cos(a))], BODY, 6) for a, b in zip(np.radians(np.linspace(180, 214, 4)), np.radians(np.linspace(180, 214, 4))[1:])]
part2 = lambda x: [sheet([(x, TY + 352 * sin(a), TZ + 352 * cos(a)), (x, TY + 352 * sin(b), TZ + 352 * cos(b)), (x, max(1404, TY + 460 * sin(b)), TZ + 440 * cos(b)), (x, max(1404, TY + 460 * sin(a)), TZ + 440 * cos(a))], BODY, 6) for a, b in zip(np.radians(np.linspace(326, 360, 4)), np.radians(np.linspace(326, 360, 4))[1:])]
put("upperbody", *[g for x in (2490, 3420, 4350) for g in (*part_(x), *part2(x))], side([(2060, 1400), (2060, 1712), (4960, 1712), (4960, 1400)], ZR - 4, ZR + 4, BODY), *[bar((2500, 1560, z), (4340, 1560, z), 20, 40, FRAME) for z in (ZR + 14, ZL - 14)], fig="81")
put("upperbody", bar((4940, 1700, ZR), (4940, 1700, ZL), 60, 50, FRAME), *[bar((4940, 1400, z), (4940, 1700, z), 50, 50, FRAME) for z in (ZR + 26, ZL - 26)], sheet([(4400, 1712, 640), (4400, 1712, ZL), (4940, 1712, ZL), (4940, 1712, 640)], BODY, 5), block(4840, 4880, 1720, 1760, 800, 850, BLACK, 4), fig="82")

# ══ 선별 · 풍구 ═══════════════════════════════════════════════════════════
SL, SR = 884.0, 82.0                                   # 요동선별 틀의 좌우
frame_ = [(2420, 1090), (2420, 1210), (3100, 1200), (4640, 1160), (4680, 1060), (4500, 1010), (3140, 1030)]
put("sieve", side(frame_, SL - 8, SL, STEEL), side(frame_, SR, SR + 8, STEEL), sheet([(2430, 1110, SR + 6), (2430, 1110, SL - 6), (3120, 1076, SL - 6), (3120, 1076, SR + 6)], STEEL), *[bar((x, 1104 - (x - 2430) * 0.05, SR + 12), (x, 1104 - (x - 2430) * 0.05, SL - 12), 14, 20, GREY) for x in range(2460, 3110, 58)], *[bar((2430, 1214, z), (4640, 1166, z), 10, 30, RUBBER) for z in (SR + 2, SL - 2)], fig="109")
put("sieve", *[sheet([(x, 1010, SR + 12), (x, 1010, SL - 12), (x + 210, 980, SL - 12), (x + 210, 980, SR + 12)], STEEL, 4) for x in (3150, 3400)], sheet([(3640, 1000, SR + 12), (3640, 1000, SL - 12), (4480, 1060, SL - 12), (4480, 1060, SR + 12)], STEEL, 4), bar((4660, 1080, SR), (4660, 1080, SL), 20, 90, STEEL), *[bar((x, 1030, SR + 6), (x, 1030, SL - 6), 26, 30, IRON) for x in (3140, 4300)], fig="110")
put("sieve", *[sheet([(x, 1120, SR + 14), (x, 1120, SL - 14), (x + 60, 1172, SL - 14), (x + 60, 1172, SR + 14)], (0.66, 0.64, 0.56), 4) for x in range(3150, 3940, 80)], *[side([(x, 1130), (x + 150, 1140), (x + 140, 1168), (x, 1150)], z, z + 5, STEEL) for x in (4000, 4180, 4360) for z in range(120, 860, 62)], *[sweep([(x + 14, 1122, SR + 8), (x + 14, 1122, SL - 8)], 5, STEEL, 6) for x in range(3150, 3940, 80)], bar((3150, 1104, SR + 20), (3940, 1104, SR + 20), 8, 20, STEEL), fig="111")
put("sieve", bar((3960, 1180, SR + 20), (3960, 1180, SL - 20), 10, 60, RUBBER), *[sheet([(3960, 1150, z), (3960, 1150, z + 90), (4060, 1090, z + 90), (4060, 1090, z)], RUBBER, 4) for z in range(100, 820, 120)], side(pill((3900, 1110), (3980, 1180), 16, 12), SL + 2, SL + 10, STEEL), fig="112")
put("swing", z2(4560, 880, 20, ZR - 60, ZL + 70, STEEL, 14), *bearing(4560, 880, ZL + 4, 1, 48), *bearing(4560, 880, ZR - 4, -1, 48), *[g for z in (SR - 16, SL + 16) for g in (z2(4572, 880, 46, z - 12, z + 12, IRON, 22, 3), side(pill((4572, 880), (4600, 1050), 54, 34), z - 8, z + 8, CASE))], fig="106")
put("swing", *[g for z in (SR - 20, SL + 20) for g in (side(pill((2520, 1330), (2500, 1120), 40, 34), z - 9, z + 9, IRON), *[z2(x, y, 24, z - 18, z + 18, RUBBER, 16, 4) for x, y in ((2520, 1330), (2500, 1120))])], z2(2520, 1330, 13, ZL - 10, ZL + 40, STEEL, 12), fig="107")
put("swing", *[g for z in (SR - 20, SL + 20) for g in (side(pill((4330, 1330), (4360, 1110), 38, 32), z - 8, z + 8, IRON), *[z2(x, y, 22, z - 16, z + 16, RUBBER, 16, 4) for x, y in ((4330, 1330), (4360, 1110))])], fig="108")
put("chaff", side(pill((3860, 1250), (3900, 1330), 16, 22), ZL + 24, ZL + 32, STEEL), tube([(3860, 1250, ZL + 34), (3700, 1210, ZL + 34), (3500, 1200, ZL + 20), (3200, 1140, SL + 6)], 6, WIRE, 60, 8), block(3830, 3890, 1210, 1240, ZL + 4, ZL + 36, FRAME, 4), disc(16, 0, 60, BLACK, (3900, 1330, ZL + 28), (0, 0, 1), 12, 4), fig="113")
put("chaff", block(3930, 4050, 1200, 1290, ZL + 6, ZL + 46, BLACK, 8), side(pill((3990, 1245), (3920, 1170), 22, 14), ZL + 46, ZL + 54, STEEL), sweep([(3920, 1170, ZL + 52), (3560, 1150, ZL + 52)], 6, STEEL, 8), side(pill((3560, 1150), (3540, 1080), 16, 12), ZL + 44, ZL + 52, IRON), block(3990, 4040, 1300, 1330, ZL + 10, ZL + 40, GREY, 4), fig="114")
paddle = lambda x, y, r0, r1, a, b, k, color=IRON, t0=0.3: [bar((x + (r0 + r1) / 2 * cos(t), y + (r0 + r1) / 2 * sin(t), a), (x + (r0 + r1) / 2 * cos(t), y + (r0 + r1) / 2 * sin(t), b), 5, r1 - r0, color, (cos(t), sin(t), 0)) for t in t0 + np.arange(k) * 2 * pi / k]
house = lambda x, y, r, a, b, z0, z1, n=14: shell(arc(x, y, r, a, b, n), z0, z1, BODY, 5)
put("fan", house(2830, 890, 232, 150, 400, SR, SL), shell([arc(2830, 890, 232, 150, 400, 2)[1], (3130, 1090)], SR, SL, BODY, 5), shell([arc(2830, 890, 232, 150, 400, 2)[0], (2760, 1140)], SR, SL, BODY, 5), *[ringed(192, 7, FRAME, (2830, 890, z), (0, 0, 1), 34, 6) for z in (SR, SL)], fig="115")
put("fan", *paddle(2830, 890, 96, 200, SR + 24, SL - 24, 5), *[bar((2830, 890, z), (2830 + 190 * cos(t), 890 + 190 * sin(t), z), 34, 8, FRAME, (0, 0, 1)) for t in 0.3 + np.arange(5) * 2 * pi / 5 for z in (230, 480, 740)], z2(2830, 890, 17, ZR - 50, ZL + 90, STEEL, 14), *bearing(2830, 890, ZL + 6, 1, 44), fig="116")
put("fan2", house(3250, 930, 112, 120, 380, SR, SL, 10), *[side(gon((3250, 930), 116, 16), z - 3, z + 3, BODY) for z in (SR + 2, SL - 2)], fig="117")
put("fan2", *paddle(3250, 930, 36, 92, SR + 20, SL - 20, 4), z2(3250, 930, 13, ZR - 40, ZL + 80, STEEL, 12), *[z2(3250, 930, 88, z, z + 4, IRON, 22) for z in (110, 480, 850)], fig="118")
put("fan2", *paddle(2480, 770, 30, 78, SR + 20, SL - 20, 4), house(2480, 770, 96, 130, 400, SR, SL, 10), z2(2480, 770, 13, ZR - 40, ZL + 80, STEEL, 12), *bearing(2480, 770, ZL + 6, 1, 38), fig="119")

# ══ 1번 · 2번 컨베이어와 승강기 ═══════════════════════════════════════════════
B1, B2 = (3520.0, 760.0), (4180.0, 720.0)
put("conv1", screw((*B1, 890), (*B1, ZR + 10), 80, 140, STEEL, 24, 14), z2(*B1, 16, -90, ZL + 76, STEEL, 12), *bearing(*B1, ZL + 6, 1, 46), fig="120")
E0, E1 = -86.0, 26.0                                   # 양곡 승강기(버킷)의 두께: 탈곡부와 탱크 사이
put("bucket", *[sheet([(x, 700, E0), (x, 700, E1), (x, 2250, E1), (x, 2250, E0)], BODY, 5) for x in (3390, 3650)], *[sheet([(3390, y0, z), (3650, y0, z), (3650, y1, z), (3390, y1, z)], BODY, 5) for y0, y1, z in ((700, 2250, E0), (900, 2250, E1))], sheet([(3520, 860, E0 + 6), (3520, 860, E1 - 6), (3520, 2080, E1 - 6), (3520, 2080, E0 + 6)], PLATE, 4), shell(arc(3520, 760, 130, 180, 360, 9), E0, E1, CASE, 6), loft([[(3390, 2250, E0), (3650, 2250, E0), (3650, 2250, E1), (3390, 2250, E1)], [(3390, 2330, E0 - 60), (3650, 2330, E0 - 60), (3650, 2330, E1), (3390, 2330, E1)], [(3420, 2352, E0 - 60), (3620, 2352, E0 - 60), (3620, 2352, E1 - 10), (3420, 2352, E1 - 10)]], WHITE), fig="121")
bk = around([(3520, 800), (3520, 2200)], 60)
put("bucket", vloop(bk, -30, 40, 12, 18, CHAIN), sprocket(56, 12, GREY, (3520, 800, -30), 12, (0, 0, 1), 20), sprocket(56, 12, GREY, (3520, 2200, -30), 12, (0, 0, 1), 20), *[block(min(x, x + s * 52), max(x, x + s * 52), y - 4, y + 4, -72, 12, RUBBER) for s, x in ((-1, 3456), (1, 3584)) for y in np.linspace(860, 2140, 9)], z2(3520, 2200, 14, -120, 60, STEEL, 12), *[nut(3520 + dx, 2300, E1 + 2, 1, 10, STEEL) for dx in (-60, 60)], fig="122")
put("level", block(3580, 3700, 2230, 2300, -360, -120, CASE, 14), sweep([(3520, 2200, -100), (3520, 2200, -140)], 13, STEEL, 10), belt([(3520, 2200, 30), (3640, 2170, 30)], -126, 14, 9), pulley(3520, 2200, 32, -134, -116, IRON), pulley(3640, 2170, 32, -134, -116, IRON), z2(3640, 2170, 11, -330, -110, STEEL, 10), fig="123")
put("level", disc(170, 2112, 2122, STEEL, (3560, 0, -420), n=28), *[bar((3560, 2134, -420), (3560 + 160 * cos(t), 2134, -420 + 160 * sin(t)), 8, 26, IRON) for t in np.arange(4) * pi / 2], disc(15, 2112, 2280, STEEL, (3560, 0, -420), n=12), bev((3560, 2210, -420), (0, 1, 0), 34, 26), block(3500, 3620, 2196, 2290, -480, -356, CASE, 16), fig="124")
put("conv2", screw((*B2, ZR + 20), (*B2, 890), 74, 130, STEEL, 22, 14), z2(*B2, 15, -30, ZL + 90, STEEL, 12), fig="125")
# 2번 환원 오거: 뒤 아래에서 앞 위로 비스듬히 올라가는 빨간 관
LO, HI = np.array((4214.0, 700.0, 1090.0)), np.array((2130.0, 2010.0, 1090.0))
dr = (HI - LO) / np.linalg.norm(HI - LO)
upn = np.array((-dr[1], dr[0], 0.0)) * (1 if dr[0] > 0 else -1)
put("conv2", side([(4110, 610), (4300, 600), (4330, 700), (4290, 820), (4190, 850), (4090, 780)], ZL + 60, ZL + 236, RED), z2(4214, 700, 84, ZL + 236, ZL + 250, REDD, 26, 5), *[hexbolt((4214 + 70 * cos(t), 700 + 70 * sin(t), ZL + 250), (0, 0, 1), 8, 7, STEEL) for t in np.arange(6) * pi / 3], z2(4180, 720, 60, ZL + 4, ZL + 60, RED, 22), drum(86, 40, 130, RED, LO, dr, 24, 6), bev(LO + dr * 60, dr, 40, 30), fig="126")
Ln = float(np.linalg.norm(HI - LO))
half = lambda a, b, r, t0, t1, color: [sheet([LO + dr * a + r * (upn * cos(p) + np.array((0, 0, 1)) * sin(p)), LO + dr * a + r * (upn * cos(q) + np.array((0, 0, 1)) * sin(q)), LO + dr * b + r * (upn * cos(q) + np.array((0, 0, 1)) * sin(q)), LO + dr * b + r * (upn * cos(p) + np.array((0, 0, 1)) * sin(p))], color, 5) for p, q in zip(np.linspace(t0, t1, 9), np.linspace(t0, t1, 9)[1:])]
put("pipe2", *half(120, Ln - 110, 82, pi - 0.35, 2 * pi + 0.35, RED), screw(LO + dr * 100, HI - dr * 90, 66, 118, STEEL, 18, 14), *[flange(LO + dr * k, dr, 190, 10, RED, (0, 0, 1)) for k in (128, Ln - 118)], fig="127")
put("pipe2", *half(124, Ln - 114, 88, 0.15, pi - 0.15, RED), *[g for k in (420, Ln - 420) for g in (bar(LO + dr * k + upn * 96 + (0, 0, 20), LO + dr * (k + 90) + upn * 96 + (0, 0, 20), 30, 12, SILVER), bar(LO + dr * k + upn * -96 + (0, 0, 20), LO + dr * (k + 90) + upn * -96 + (0, 0, 20), 30, 12, SILVER))], fig="127", lid=True)
put("top2", side([(2036, 1960), (2060, 1890), (2140, 1880), (2220, 1950), (2200, 2090), (2110, 2130), (2040, 2070)], ZL + 90, ZL + 236, RED), z2(2130, 2010, 78, ZL + 236, ZL + 250, REDD, 26, 5), *[hexbolt((2130 + 64 * cos(t), 2010 + 64 * sin(t), ZL + 250), (0, 0, 1), 8, 7, STEEL) for t in np.arange(6) * pi / 3], drum(86, -130, -40, RED, HI, dr, 24, 6), z2(2130, 2010, 74, ZL + 20, ZL + 90, RED, 24), fig="128")
put("top2", z2(2130, 2010, 14, 560, ZL + 240, STEEL, 12), bev((2130, 2010, 1070), (0, 0, 1), 44, 30), bev(HI - dr * 60, -dr, 40, 28), lefty((2130, 2010, 600), (2130, 2010, ZL + 40), 58, 110, STEEL, 16, 12), fig="129")
put("top2", *[sheet([(2130 + 78 * cos(a), 2010 + 78 * sin(a), 600), (2130 + 78 * cos(b), 2010 + 78 * sin(b), 600), (2130 + 78 * cos(b), 2010 + 78 * sin(b), ZL + 20), (2130 + 78 * cos(a), 2010 + 78 * sin(a), ZL + 20)], WHITE, 4) for a, b in zip(np.linspace(0, 2 * pi, 15), np.linspace(0, 2 * pi, 15)[1:]) if not 3.9 < (a + b) / 2 < 5.6], sheet([(2060, 1960, 600), (2200, 1960, 600), (2280, 1840, 600), (2140, 1840, 600)], WHITE, 5), block(2040, 2220, 1930, 2090, 590, 598, WHITE), fig="130")

# ══ 왼쪽 벽의 벨트들 (덮개를 벗긴 사진의 자리대로) ═════════════════════════════════
MA = (2200.0, 1028.0)                                  # 힘을 받는 굵은 풀리 자리
W = ZL + 14
wp = lambda x, y, r, k, color=IRON, g=1, w=20: pulley(x, y, r, W + 20 * k, W + 20 * k + w * g, color, g)
bt = lambda ws, k, w=14: belt([(x, y, r) for x, y, r in ws], W + 20 * k + 10, w, 10)
put("belts", wp(*MA, 122, 2, IRON, 2), wp(4010, 1320, 86, 2, IRON), wp(3050, 1325, 58, 2, STEEL), wp(3620, 1360, 50, 2, STEEL), bt([(*MA, 118), (3050, 1325, 56), (4010, 1320, 84)], 2), z2(4010, 1320, 14, W - 20, W + 70, STEEL, 12), *[side(pill((x, y), (x + 70, y - 80), 22, 16), W + 18, W + 26, FRAME) for x, y in ((3050, 1325), (3620, 1360))], z2(*MA, 20, W - 60, W + 80, STEEL, 14), *bearing(*MA, ZL + 6, 1, 60), fig="96")
put("belts", wp(2830, 890, 62, 3.4, WHITE), wp(2490, 1070, 40, 3.4, STEEL), bt([(*MA, 90), (2830, 890, 58)], 3.4), side(pill((2490, 1070), (2420, 1170), 20, 16), W + 56, W + 64, FRAME), hose([(2420, 1170, W + 60), (2340, 1260, W + 60)], 10, STEEL, 10, 8, 9), fig="97")
put("belts", wp(3250, 930, 80, 1, IRON), wp(3040, 860, 34, 1, STEEL), bt([(2830, 890, 46), (3250, 930, 78)], 1), side(pill((3040, 860), (3080, 760), 18, 14), W + 10, W + 18, FRAME), hose([(3080, 760, W + 14), (3240, 700, W + 14)], 10, STEEL, 10, 8, 9), fig="98")
put("belts", wp(2480, 770, 46, 1, IRON), wp(2330, 850, 34, 1, STEEL), bt([(*MA, 70), (2480, 770, 44)], 1), side(pill((2330, 850), (2260, 790), 18, 14), W + 10, W + 18, FRAME), hose([(2260, 790, W + 14), (2200, 690, W + 14)], 9, STEEL, 9, 8, 8), fig="99")
spoke = lambda x, y, r, k: [ringed(r, 12, IRON, (x, y, W + 20 * k + 10), (0, 0, 1), 40, 8), z2(x, y, 42, W + 20 * k - 4, W + 20 * k + 24, CASE, 20, 4), *[bar((x + 36 * cos(t), y + 36 * sin(t), W + 20 * k + 10), (x + (r - 6) * cos(t), y + (r - 6) * sin(t), W + 20 * k + 10), 14, 34, IRON, (0, 0, 1)) for t in 0.3 + np.arange(5) * 2 * pi / 5]]
put("belts", *spoke(*B1, 160, 2), bt([(3250, 930, 56), (*B1, 160)], 2), wp(3250, 930, 58, 2, IRON), fig="100")
put("belts", wp(*B1, 92, 3.4, IRON), wp(*B2, 92, 3.4, IRON), wp(3850, 840, 42, 3.4, STEEL), bt([(*B1, 88), (*B2, 88)], 3.4), side(pill((3850, 840), (3900, 940), 20, 16), W + 56, W + 64, FRAME), hose([(3900, 940, W + 60), (4010, 1020, W + 60)], 10, STEEL, 10, 8, 9), fig="101")

# ══ 겉 커버 ═══════════════════════════════════════════════════════════════
PL = 1026.0                                            # 왼쪽 빨간 덮개의 바깥 면
off_ = 118.0                                           # 비스듬한 환원 관이 지나가는 골
LOW = [(2050, 556), (2050, 1716), (LO[0] + (1716 + off_ / abs(dr[0]) - LO[1]) * dr[0] / dr[1], 1716), (LO[0] + (640 + off_ / abs(dr[0]) - LO[1]) * dr[0] / dr[1], 640), (4080, 556)]
UPP = [(LO[0] + (1716 - off_ / abs(dr[0]) - LO[1]) * dr[0] / dr[1], 1716), (5060, 1716), (5060, 700), (4960, 600), (LO[0] + (600 - off_ / abs(dr[0]) - LO[1]) * dr[0] / dr[1], 600)]
edge = lambda poly, z0, z1, color: loft([[(x, y, z) for x, y in poly] for z in (z0, z1)], color, False)
latch = lambda x, y: [block(x - 26, x + 26, y - 36, y + 36, PL + 8, PL + 14, REDD, 3), block(x - 14, x + 14, y - 26, y + 6, PL + 14, PL + 20, BLACK, 3)]
put("sidecover", side(LOW, PL, PL + 8, RED), edge(LOW, ZL + 80, PL, REDD), *latch(2380, 1560), *latch(2980, 960), side(UPP, PL, PL + 8, RED), edge(UPP, ZL + 80, PL, REDD), *latch(3250, 1560), *latch(4300, 1180), bar((2060, 700, PL + 6), (3950, 700, PL + 6), 14, 10, REDD, (0, 0, 1)), *[block(2040, 2060, y - 40, y + 40, PL - 30, PL + 14, BLACK, 4) for y in (760, 1560)], fig="88")
put("sidecover", side([(1500, 640), (1500, 1040), (2036, 1300), (2036, 640)], 1002, 1010, BLACK), block(1930, 2020, 1890, 1960, 1130, 1200, AMBER, 12), bar((1980, 1880, 1165), (1980, 1880, 1000), 14, 26, BLACK), block(1920, 1932, 1880, 1970, 1120, 1210, BLACK, 5), sweep([(1980, 1880, 1000), (2040, 1700, 1000)], 12, BLACK, 10), sheet([(4990, 760, PL + 9), (5050, 760, PL + 9), (5050, 800, PL + 9), (4990, 800, PL + 9)], AMBER, 3), fig="89")
put("sidecover", *[sheet([(3380, y0, E0 - 8), (3660, y0, E0 - 8), (3660, y1, E0 - 8), (3380, y1, E0 - 8)], WHITE, 5) for y0, y1 in ((1000, 1990),)], *[bar((3390, y, E0 - 12), (3650, y, E0 - 12), 16, 10, FRAME) for y in (1040, 1500, 1960)], fig="90")
fc = lambda x, k: [(x, CVY - 60 + k, ZL + 58), (x, 2036 - k, ZL + 58), (x, 2300 - k * 1.6, 770), (x, 2390 - k * 1.8, 640), (x, 2390 - k * 1.8, 60), (x, 2300 - k * 1.6, ZR - 6)]
put("sidecover", *skin_([fc(2050, 130), fc(CV0 - 6, 0)], WHITE), sheet([fc(2050, 130)[i] for i in (0, 1, 2, 5)], WHITE, 6), sheet([fc(2050, 130)[i] for i in (2, 3, 4, 5)], WHITE, 6), sheet([(2050, CVY + 70, ZL + 58), (2050, CVY + 70, ZR), (2050, 2092, ZR), (2050, 2092, 770)], WHITE, 6), fig="86")
put("sidecover", sheet([(5066, 1330, ZR), (5066, 1330, ZL + 30), (5030, 1712, ZL + 30), (5030, 1712, ZR)], RED, 6), sheet([(5030, 1712, ZR), (5030, 1712, ZL + 40), (4966, 2010, ZL + 40), (4966, 2010, ZR)], WHITE, 6), block(5060, 5130, 1420, 1560, 640, 880, BLACK, 10), *[bar((5078, y, 200), (5078, y, 380), 14, 20, REDD) for y in (1440, 1600)], bar((5040, 1720, ZR), (5040, 1720, ZL + 30), 16, 26, FRAME), fig="87")
lad = [bar((1960, 640, z), (2010, 1880, z), 30, 26, BLACK) for z in (800, 990)] + [bar((1968 + (y - 700) * 0.04, y, 800), (1968 + (y - 700) * 0.04, y, 990), 26, 60, BLACK) for y in (700, 950, 1200, 1450)]
put("ladder", *lad)

# ══ 곡물탱크 ═══════════════════════════════════════════════════════════════
K0, K1, KO, KI = 2885.0, 4240.0, -1060.0, -100.0       # 탱크 앞 · 뒤 · 바깥 · 안쪽
AZ, AYL = -430.0, 800.0                                # 탱크 밑 오거
tk = lambda x: [(x, 1150, KO), (x, 2270, KO), (x, 2330, KO + 70), (x, 2330, KI), (x, 1240, KI), (x, 900, AZ + 90), (x, 900, AZ - 90)]
put("tank", *skin_([[*tk(K0), tk(K0)[0]], [*tk(K1), tk(K1)[0]]], WHITE), *[sheet([tk(x)[i] for i in q], WHITE, 6) for x in (K0, K1) for q in ((0, 1, 2), (0, 2, 3, 4), (0, 4, 5, 6))], *[bar((x, 1500, KO + 8), (x, 1500, KI - 6), 24, 30, STEEL) for x in (3200, 3560, 3920)], *[disc(24, KI - 4, KI + 26, IRON, (x, 1300, 0), (0, 0, 1), 14) for x in (3000, 4120)], fig="236")
put("tank", *[bar((x, 900, AZ - 100), (x, 1500, KO + 20), 30, 40, FRAME) for x in (3080, 3560, 4040)], *[bar((x, 900, AZ + 100), (x, 1300, KI - 10), 30, 40, FRAME) for x in (3080, 3560, 4040)], *[block(3000, 3050, y, y + 60, KI - 40, KI - 6, BLACK, 5) for y in (1500, 1850, 2150)], fig="237")
put("tank", sheet([(K0 + 30, 2338, KO + 90), (K0 + 30, 2338, KI - 20), (3380, 2338, KI - 20), (3380, 2338, KO + 90)], WHITE, 8), sheet([(3680, 2338, KO + 90), (3680, 2338, KI - 20), (K1 - 30, 2338, KI - 20), (K1 - 30, 2338, KO + 90)], WHITE, 8), block(2900, 3300, 2342, 2500, -560, -120, WHITE, 16), *[bar((x, 2346, KO + 90), (x, 2346, KI - 20), 16, 10, RUBBER) for x in (3392, 3668)], fig="238")
put("tank", block(3300, 3560, 1500, 1760, KO - 10, KO - 2, GLASS, 4), *[bar((*a, KO - 8), (*b, KO - 8), 14, 18, BLACK, (0, 0, 1)) for a, b in zip([(3300, 1500), (3560, 1500), (3560, 1760), (3300, 1760)], [(3560, 1500), (3560, 1760), (3300, 1760), (3300, 1500)])], block(3980, 4100, 1380, 1500, KO - 10, KO, SILVER, 6), *[sheet([(x, 896, AZ - 80), (x, 896, AZ + 80), (x + 200, 896, AZ + 80), (x + 200, 896, AZ - 80)], STEEL, 4) for x in (3000, 3400, 3800)], sheet([(K0 - 8, 1700, -760), (K0 - 8, 1700, -440), (K0 - 8, 2060, -440), (K0 - 8, 2060, -760)], GLASS, 5), fig="239")
put("tanklock", *[g for y in (1230, 1980) for g in (sweep([(K0 - 40, y, KO + 60), (K0 - 40, y + 90, KO + 60)], 10, STEEL, 10), block(K0 - 60, K0 - 8, y - 20, y + 20, KO + 40, KO + 80, FRAME, 5))], sweep([(K0 - 40, 1230, KO + 60), (K0 - 40, 2070, KO + 60)], 9, STEEL, 8), side(pill((K0 - 40, 1580), (K0 - 160, 1620), 20, 14), KO + 52, KO + 64, RED), hose([(K0 - 40, 1700, KO + 60), (K0 - 40, 1800, KO + 60)], 15, STEEL, 11, 8, 8), fig="240")
VX, VZ = 4335.0, -250.0                                # 종오거 (탱크도 이 둘레로 열린다)
put("tanklock", block(4240, 4300, 1240, 1320, VZ - 40, VZ + 40, CASE, 10), block(4240, 4300, 2120, 2200, VZ - 40, VZ + 40, CASE, 10), *[ringed(96, 14, CASE, (VX, y, VZ), (0, 1, 0), 28, 8) for y in (1280, 2160)], *[bar((4180, y, VZ), (4250, y, VZ), 70, 50, FRAME) for y in (1280, 2160)], fig="241")
G1 = [(K0, 560), (K0, 1146), (K1, 1146), (K1, 560)]
put("tankcover", side(G1, KO - 12, KO - 4, RED), edge(G1, KO - 4, KO + 70, REDD), bar((K0 + 10, 690, KO - 14), (K1 - 10, 690, KO - 14), 14, 10, REDD, (0, 0, 1)), bar((3240, 1090, KO - 26), (3400, 1090, KO - 26), 14, 26, BLACK), *[bar((x, 1090, KO - 26), (x, 1090, KO - 8), 14, 14, BLACK) for x in (3240, 3400)], fig="244")

# ══ 배출 오거 ══════════════════════════════════════════════════════════════
put("lowauger", *[bar((x, 862, AZ - 120), (x, 862, AZ + 120), 40, 20, IRON) for x in (2980, 3560, 4140)], *[bar((2960, 872, AZ + s * 116), (4180, 872, AZ + s * 116), 20, 34, FRAME) for s in (-1, 1)], sheet([(2980, 890, AZ - 60), (4160, 890, AZ - 60), (4160, 912, AZ), (2980, 912, AZ)], STEEL, 4), sheet([(2980, 890, AZ + 60), (4160, 890, AZ + 60), (4160, 912, AZ), (2980, 912, AZ)], STEEL, 4), fig="226")
low_ = arc(0, 0, 84, 170, 370, 10)
put("lowauger", *[sheet([(2900, AYL + b, AZ + a), (4230, AYL + b, AZ + a), (4230, AYL + d, AZ + c), (2900, AYL + d, AZ + c)], WHITE, 5) for (a, b), (c, d) in zip(low_, low_[1:])], *[block(x, x + 200, AYL - 100, AYL - 90, AZ - 50, AZ + 50, GREY, 4) for x in (3060, 3460, 3860)], *[bar((x + 60, AYL - 104, AZ), (x + 140, AYL - 104, AZ), 16, 10, RED) for x in (3060, 3460, 3860)], screw((2920, AYL, AZ), (4230, AYL, AZ), 68, 130, STEEL, 20, 14), fig="227")
put("lowauger", block(4232, 4420, AYL - 90, AYL + 90, AZ - 80, VZ + 80, CASE, 26), ax(60, 4420, 4440, CASE, AYL, AZ, 20, 5), *[sprocket(r, 12, GREY, (4330, AYL, z), k, (1, 0, 0), 18) for r, k, z in ((58, 15, AZ + 4), (44, 10, VZ))], flange((VX, AYL + 96, VZ), (0, 1, 0), 200, 14, CASE, (1, 0, 0)), *[hexbolt((4420, AYL + dy, AZ + dz), (1, 0, 0), 9, 8) for dy, dz in ((66, -50), (-66, -50), (66, 220), (-66, 220))], fig="228")
put("vauger", sweep([(VX, AYL + 100, VZ), (VX, 2440, VZ)], 80, WHITE, 26), screw((VX, AYL + 90, VZ), (VX, 2500, VZ), 66, 130, STEEL, 19, 14), *[flange((VX, y, VZ), (0, 1, 0), 196, 12, WHITE, (1, 0, 0)) for y in (AYL + 112, 2434)], ringed(96, 10, CASE, (VX, 2330, VZ), (0, 1, 0), 30, 8), fig="229")
JP, PE = np.array((VX, 2610.0, VZ)), np.array((1660.0, 2712.0, 370.0))   # 오거가 꺾이는 곳 · 앞 끝
pd = (PE - JP) / np.linalg.norm(PE - JP)
pl = float(np.linalg.norm(PE - JP))
sd = np.cross(pd, (0, 1, 0)); sd /= np.linalg.norm(sd)
un = np.cross(sd, pd)
put("elbow", block(VX - 105, VX + 105, 2500, 2710, VZ - 100, VZ + 100, WHITE, 40), drum(92, 60, 190, WHITE, JP, pd, 26, 6), drum(96, 2446, 2502, WHITE, (VX, 0, VZ), (0, 1, 0), 26), block(VX + 90, VX + 150, 2520, 2690, VZ - 80, VZ + 80, WHITE, 14), *[hexbolt((VX + 150, 2610 + 60 * sin(t), VZ + 60 * cos(t)), (1, 0, 0), 9, 8, STEEL) for t in np.arange(6) * pi / 3], fig="230")
put("elbow", sprocket(44, 10, GREY, (VX, 2520, VZ), 11, (0, 1, 0), 18), sprocket(44, 10, GREY, (VX + 60, 2520, VZ + 40), 11, (0, 1, 0), 18), sweep([(VX, 2440, VZ), (VX, 2560, VZ)], 16, STEEL, 12), sweep([JP - pd * 40, JP + pd * 120], 16, STEEL, 12), bev(JP + pd * 30, pd, 44, 30), bev((VX, 2566, VZ), (0, 1, 0), 44, 30), fig="231")
half_ = JP + pd * pl * 0.5
put("hauger", sweep([JP + pd * 180, half_], 82, WHITE, 26), *[flange(JP + pd * k, pd, 206, 12, WHITE, (0, 1, 0)) for k in (196, pl * 0.5 - 6)], screw(JP + pd * 150, half_, 64, 130, STEEL, 18, 12), fig="233")
put("hauger", sweep([half_, PE], 78, WHITE, 26), screw(half_, PE - pd * 10, 62, 130, STEEL, 18, 12), *[g for s in (-1, 1) for g in (disc(40, 0, 44, BLACK, PE + pd * -60 + sd * s * 70 + un * -110, -un * 0.3 + pd, 18, 6), disc(34, 44, 47, LAMP, PE + pd * -60 + sd * s * 70 + un * -110, -un * 0.3 + pd, 18))], bar(PE - pd * 60 + un * -84 - sd * 90, PE - pd * 60 + un * -84 + sd * 90, 30, 14, FRAME), ringed(84, 6, SILVER, half_ + pd * 30, pd, 26, 6), fig="232")
put("hauger", *[g for k in (0.24, 0.66) for g in (loft([[JP + pd * (pl * k + d) + un * cos(t) * 86 + sd * sin(t) * 86 for t in np.linspace(-0.7, 0.7, 7)] + [JP + pd * (pl * k + d) + un * cos(t) * 92 + sd * sin(t) * 92 for t in np.linspace(0.7, -0.7, 7)] for d in (0, 300)], SILVER), *[bar(JP + pd * (pl * k + d) + un * 70 + sd * 72, JP + pd * (pl * k + d + 60) + un * 70 + sd * 72, 26, 14, FRAME) for d in (40, 200)])], *[bar(JP + pd * pl * k + sd * 84, JP + pd * (pl * k + 90) + sd * 84, 5, 34, RED) for k in (0.4, 0.86)], tube([JP + un * 110 + pd * 40, JP + un * 96 + pd * 400, half_ + un * 96, PE + un * 92 - pd * 80], 9, WIRE, 60, 8), fig="234")
hd_ = lambda y, k, d=0.0: [(PE[0] - 40 + dx * k - d, y, PE[2] + dz * k) for dx, dz in ((-96, -92), (96, -92), (96, 92), (-96, 92))]
put("hauger", loft([hd_(2820, 0.55), hd_(2800, 0.9), hd_(2640, 1.0), hd_(2500, 0.95, 10)], WHITE), loft([hd_(2500, 0.86, 10), hd_(2380, 0.98, 26)], RUBBER, False), *[bar(np.array(a), np.array(b), 12, 26, FRAME) for a, b in zip(hd_(2506, 1.0, 10), hd_(2506, 1.0, 10)[1:] + hd_(2506, 1.0, 10)[:1])], fig="235")
put("augerturn", block(4400, 4520, 2280, 2400, VZ - 60, VZ + 60, BLACK, 12), disc(40, 2400, 2470, GREY, (4460, 0, VZ), n=18, c=6), sprocket(38, 20, GREY, (4452, 2340, VZ), 11, (0, 1, 0), 16), sprocket(112, 18, CASE, (VX, 2340, VZ), 48, (0, 1, 0), 0), bar((4300, 2296, VZ), (4520, 2296, VZ), 130, 14, FRAME), fig="242")
RSx = 2960.0
rk = (JP[0] - RSx) / (JP[0] - PE[0])
RS = JP + (PE - JP) * rk
put("augerturn", bar((RSx, 2336, RS[2] - 40), (RSx, RS[1] - 130, RS[2]), 90, 60, WHITE), front([(RS[2] - 150, RS[1] - 40), (RS[2] - 110, RS[1] - 130), (RS[2] + 110, RS[1] - 130), (RS[2] + 150, RS[1] - 40), (RS[2] + 130, RS[1] - 34), (RS[2] + 90, RS[1] - 100), (RS[2] - 90, RS[1] - 100), (RS[2] - 130, RS[1] - 34)], RSx - 50, RSx + 50, WHITE), front([(RS[2] - 88, RS[1] - 100), (RS[2] + 88, RS[1] - 100), (RS[2] + 70, RS[1] - 86), (RS[2] - 70, RS[1] - 86)], RSx - 46, RSx + 46, RUBBER), block(RSx + 54, RSx + 90, RS[1] - 150, RS[1] - 100, RS[2] - 20, RS[2] + 20, BLACK, 4), fig="243")
put("augerclutch", xpul(2790, 2830, 112, AYL, AZ, 2), ax(17, 2780, 2920, STEEL, AYL, AZ, 12), front(pill((AZ, AYL), (AZ + 150, AYL + 130), 90, 60), 2840, 2850, FRAME), sprocket(50, 11, GREY, (2866, AYL, AZ), 11, (1, 0, 0), 18), sprocket(50, 11, GREY, (2866, AYL + 130, AZ + 150), 13, (1, 0, 0), 18), front(pill((AZ, AYL), (AZ + 150, AYL + 130), 78, 74), 2876, 2884, CASE), fig="224")
put("augerclutch", xpul(2790, 2830, 40, AYL + 170, AZ - 110, 1, STEEL), Raw((q2 := side(pill((AZ - 110, AYL + 170), (AZ - 200, AYL + 60), 24, 18), 2776, 2786, FRAME)).p[:, ::-1], q2.n[:, ::-1], q2.c, q2.t[:, ::-1]), hose([(2780, AYL + 60, AZ - 200), (2780, AYL - 110, AZ - 260)], 13, STEEL, 11, 8, 10), xpul(2790, 2830, 76, 1080, -560, 2), *xbelt([(AZ, AYL, 110), (-560, 1080, 74)], 2810, 32), fig="225")

# ══ 스프레더 · 초퍼 ═════════════════════════════════════════════════════════════
Q0, Q1 = 5090.0, 5600.0
SX_, SY_ = 5330.0, 1010.0                              # 날이 달린 주축
SB = [(Q0, 780), (Q0, 1330), (5260, 1380), (5560, 1180), (Q1, 900), (5520, 780)]
put("spreader", *[side(SB, z - 4, z + 4, BLACK) for z in (ZR + 14, ZL - 4)], *[bar((x, y, ZR + 14), (x, y, ZL - 4), 40, 40, FRAME) for x, y in ((Q0 + 20, 1320), (Q0 + 20, 800), (5530, 1170))], *bearing(SX_, SY_, ZL, 1, 56), *bearing(SX_, SY_, ZR + 10, -1, 56), fig="S1")
rot_ = [drum(62, ZR + 30, ZL - 20, IRON, (SX_, SY_, 0), (0, 0, 1), 24), z2(SX_, SY_, 20, ZR - 50, ZL + 90, STEEL, 14), *[z2(SX_, SY_, 92, z, z + 8, IRON, 24) for z in (ZR + 30, ZL - 28)]]
for r_ in range(4):
    for k in range(4):
        t = r_ * pi / 2 + k * 0.16
        z = 130 + k * 200 + r_ * 50
        e = np.array((cos(t), sin(t), 0))
        rot_ += [bar(np.array((SX_, SY_, z)) + e * 58, np.array((SX_, SY_, z)) + e * 96, 46, 40, IRON, (0, 0, 1)), side([(SX_ + q * cos(t) - w * sin(t), SY_ + q * sin(t) + w * cos(t)) for q, w in ((76, -28), (212, -20), (222, 6), (196, 24), (76, 28))], z + 14, z + 20, BLADE), side([(SX_ + q * cos(t) - w * sin(t), SY_ + q * sin(t) + w * cos(t)) for q, w in ((76, -28), (212, -20), (222, 6), (196, 24), (76, 28))], z - 20, z - 14, BLADE)]
put("spreader", *rot_, fig="S4")
put("spreader", sheet([(5180, 770, ZR + 24), (5180, 770, ZL - 14), (5470, 770, ZL - 14), (5470, 770, ZR + 24)], IRON, 8), *[side([(5200, 776), (5440, 776), (5420, 850), (5320, 880), (5230, 850)], z, z + 4, BLADE) for z in np.linspace(120, 880, 12)], sweep([(5200, 752, ZR + 10), (5200, 752, ZL + 30)], 14, STEEL, 10), side(pill((5200, 752), (5130, 860), 26, 18), ZL + 22, ZL + 32, FRAME), hose([(5130, 860, ZL + 28), (5110, 1000, ZL + 28)], 14, STEEL, 12, 8, 9), fig="S10")
put("spreader", sheet([(5560, 1184, ZR + 20), (5560, 1184, ZL - 10), (5760, 900, ZL - 10), (5760, 900, ZR + 20)], RED, 7), *[side([(5570, 1150), (5750, 890), (5690, 800), (5540, 960)], z, z + 5, BLACK) for z in np.linspace(150, 830, 5)], tube([(5700, 1000, 380), (5740, 1040, 380), (5740, 1040, 560), (5700, 1000, 560)], 10, BLACK, 20, 8), fig="S5")
put("spreader", side([(Q0 - 20, 780), (Q0 - 20, 1330), (5260, 1384), (5570, 1180), (Q1 + 10, 900), (5520, 770)], ZL + 104, ZL + 110, RED), edge([(Q0 - 20, 780), (Q0 - 20, 1330), (5260, 1384), (5570, 1180), (Q1 + 10, 900), (5520, 770)], ZL + 10, ZL + 104, REDD), side([(Q0, 780), (Q0, 1330), (5260, 1384), (5560, 1180), (5520, 780)], ZR - 60, ZR - 54, RED), fig="S6")
put("spreader", sheet([(Q0, 1336, ZR + 16), (Q0, 1336, ZL - 6), (5262, 1386, ZL - 6), (5262, 1386, ZR + 16)], BLACK, 6), sheet([(5262, 1386, ZR + 16), (5262, 1386, ZL - 6), (5560, 1186, ZL - 6), (5560, 1186, ZR + 16)], BLACK, 6), sheet([(5000, 1396, ZR + 20), (5000, 1396, ZL - 14), (Q0, 1340, ZL - 14), (Q0, 1340, ZR + 20)], BODY, 6), fig="S7")
put("spreaddrive", *across((ZL + ZR) / 2, pulley(5130, 1240, 66, ZL + 36, ZL + 66, IRON, 1), z2(5130, 1240, 17, ZL - 10, ZL + 76, STEEL, 12), *bearing(5130, 1240, ZL + 4, 1, 44), hose([(5160, 1140, ZL + 30), (5240, 860, ZL + 30)], 17, STEEL, 13, 9, 12), side(pill((5230, 1170), (5160, 1140), 22, 18), ZL + 26, ZL + 34, FRAME)), fig="S2")
put("spreaddrive", *across((ZL + ZR) / 2, pulley(SX_, SY_, 92, ZL + 36, ZL + 86, IRON, 2), belt([(5130, 1240, 64), (SX_, SY_, 90)], ZL + 51, 24, 12), belt([(4560, 880, 80), (5130, 1240, 50)], ZL + 78, 20, 12), pulley(4560, 880, 82, ZL + 68, ZL + 90, IRON), pulley(5230, 1170, 38, ZL + 38, ZL + 64, STEEL), *[bar((x, y, ZL + 30), (x + 60, y + 40, ZL + 30), 8, 60, STEEL, (0, 0, 1)) for x, y in ((4660, 1010), (5010, 1230), (5400, 1070))]), fig="S3")
put("spreaddrive", *across((ZL + ZR) / 2, block(5290, 5370, 1090, 1130, ZR - 40, ZR - 10, BLACK, 4), z2(SX_, SY_, 40, ZR - 56, ZR - 48, IRON, 12), tube([(5330, 1130, ZR - 26), (5200, 1300, ZR - 26), (5000, 1320, ZR - 26)], 7, WIRE, 40, 8)), fig="S8")
put("spreaddrive", *[bar((5060, y, z), (Q0 + 10, y, z), 60, 40, FRAME) for y in (900, 1290) for z in (ZR + 30, ZL - 20)], bar((5070, 880, ZR + 30), (5070, 1310, ZR + 30), 40, 50, FRAME), bar((5070, 880, ZL - 20), (5070, 1310, ZL - 20), 40, 50, FRAME), side(pill((5080, 1290), (5160, 1350), 22, 14), ZL + 6, ZL + 14, RED), hose([(5090, 1300, ZR + 4), (5090, 1200, ZR + 4)], 13, STEEL, 10, 8, 8), fig="S9")

# ══ 크롤러 · 차대 (등록된 도면이 없는 곳) ═══════════════════════════════════════════
TC, TW = 690.0, 520.0                                  # 크롤러 가운데 · 너비
FS, RI = (1990.0, 340.0, 196.0), (4330.0, 296.0, 178.0)
RXs = [2230, 2470, 2710, 2930, 3220, 3450, 3730, 3960]
RY = 146.0
path_ = convex([(FS[0] + (FS[2] + 26) * cos(t), FS[1] + (FS[2] + 26) * sin(t)) for t in np.arange(40) * pi / 20] + [(RI[0] + (RI[2] + 26) * cos(t), RI[1] + (RI[2] + 26) * sin(t)) for t in np.arange(40) * pi / 20] + [(2190, 32), (4020, 32)])
P_ = smooth([(x, y) for x, y in path_], 108)
trk = []
for a, b in zip(P_, np.vstack([P_[1:], P_[:1]])):
    m = (a + b) / 2
    d = (b - a) / np.linalg.norm(b - a)
    n = np.array((d[1], -d[0]))
    trk += [bar((*a, TC), (*b, TC), TW, 24, RUBBER, (*n, 0)), bar((*(m + n * 34), TC - TW / 2 + 6), (*(m + n * 34), TC + TW / 2 - 6), 34, 46, RUBBER, (*n, 0)), bar((*(m - n * 26), TC - 26), (*(m - n * 26), TC + 26), 30, 34, RUBBER, (*n, 0))]
put("crawler", both(*trk))
whl = [sprocket(FS[2], 60, IRON, (FS[0], FS[1], TC), 11, (0, 0, 1), 74), roller(RI[0], RI[1], RI[2], TC - 110, TC + 110, IRON, 28), *[roller(x, RY, 100, TC - 108, TC + 108) for x in RXs], *[roller(x, 446, 56, TC - 70, TC + 70, IRON, 18) for x in (2700, 3480)]]
whl += [side([((RXs[a] - 40), RY + 18), (RXs[a] - 30, RY - 26), (RXs[b] + 30, RY - 26), (RXs[b] + 40, RY + 18), ((RXs[a] + RXs[b]) / 2 + 50, RY + 104), ((RXs[a] + RXs[b]) / 2 - 50, RY + 104)], TC - 30, TC + 30, FRAME) for a, b in ((0, 1), (2, 3), (4, 5), (6, 7))]
put("wheels", both(*whl))
put("trackframe", both(bar((2200, 330, TC), (4120, 330, TC), 110, 130, FRAME), side([(2060, 372), (2110, 290), (2240, 260), (2340, 270), (2340, 396), (2180, 430)], TC - 40, TC + 40, FRAME), *[bar((x, 400, 300), (x, 400, TC - 40), 90, 90, FRAME) for x in (2350, 3150, 3950)], *[block(x - 60, x + 60, 440, 560, 270, 370, FRAME, 10) for x in (2350, 3950)]))
put("chassis", *[bar((2060, 530, z), (5040, 530, z), 80, 70, FRAME) for z in (-990, -330, 330, 930)], *[bar((x, 530, -1030), (x, 530, 960), 80, 70, FRAME) for x in (2080, 2880, 3560, 4400, 5030)], bar((1440, 640, -980), (1440, 640, -100), 70, 70, FRAME), *[bar((1440, 640, z), (2080, 540, z), 70, 70, FRAME) for z in (-960, -330)], cylinder((1840, 420, 440), (1330, 420, 440), 48, BLACK), block(1800, 2060, 420, 560, 380, 500, FRAME, 10))

# ══ YH6115에서 옮겨 오는 것: 엔진 · 캐빈 · 미션 ═══════════════════════════════════════
WANT = r"^(engine_|engparts_|exhaust_E21|airclean_|radiator_11|roof_|cabframe_|cabglass_|cabdoor_|cabtrim_|mirror_|steering_|sidecol_|frontcol_|levers_25[123]|brake_|seat_|floor_|mission_2|hst_)"


def borrow():
    cache = os.path.join(os.environ.get("MODEL_CACHE", ""), "combine-parts.pkl") if os.environ.get("MODEL_CACHE") else None
    if cache and os.path.exists(cache):
        return pickle.load(open(cache, "rb"))
    import re
    keep_argv, sys.argv = sys.argv, sys.argv[:2]
    import combine
    sys.argv = keep_argv
    got = {}
    for name, m, tf in combine.nodes:
        if re.match(WANT, name) and tf is None:
            got[name] = combine.mesh[m]
    if cache:
        pickle.dump(got, open(cache, "wb"))
    return got


old = borrow()
take = lambda *names, d=(0, 0, 0): [old[k].move(*d) for n in names for k in old if k == n or (n.endswith("*") and k.startswith(n[:-1]))]
CD, ED = (1300, 8, -30), (3560, 0, 36)                 # 캐빈 · 엔진을 옮기는 만큼
for i in (*range(1, 5), 7, 9):
    put("engine", *take(f"engine_E{i}", d=ED), fig=f"E{i}")
for i in (5, 6, 8, *range(10, 21)):
    put("engparts", *take(f"engparts_E{i}", d=ED), fig=f"E{i}")
put("mounts", *take("engine_1", "engine_3", d=ED), pulley(1150 + ED[0], 930, 96, -190, -110, IRON, 4, 40, 34), z2(1150 + ED[0], 930, 30, -230, -100, STEEL, 16))
put("engparts", *take("exhaust_E21", d=(3240, 470, 60)), fig="E21")
put("airclean", *take("airclean_7", d=(3560, 260, 240)), disc(74, 2230, 2350, BLACK, (5080, 0, -330), n=26, c=10), disc(108, 2350, 2470, BLACK, (5080, 0, -330), n=30, c=22), disc(120, 2320, 2356, BLACK, (5080, 0, -330), n=30, c=8), sweep([(5080, 2060, -330), (5080, 2240, -330)], 52, BLACK, 20), fig="9")
put("radiator", *take("radiator_11", d=ED), fig="12")
EC = [(4252, 560), (4252, 2010), (4560, 2030), (5180, 1960), (5190, 640), (5120, 560)]
SCR = (4790.0, 1340.0)
put("enginecover", disc_hole(EC, KO - 8, SCR, 330, RED), edge(EC, KO - 8, KO + 66, REDD), z2(*SCR, 326, KO + 6, KO + 12, MESHC, 40), ringed(330, 9, REDD, (*SCR, KO - 8), (0, 0, 1), 44, 6), bar((SCR[0], 760, KO - 26), (SCR[0], 1330, KO - 26), 70, 26, REDD, (0, 0, 1)), z2(*SCR, 46, KO - 40, KO - 12, REDD, 20, 6))
gd_ = [sheet([(4420, 2300, -560), (4420, 2300, -20), (5160, 2300, -20), (5160, 2300, -560)], BLACK, 5), sheet([(4420, 2030, -20), (4420, 2300, -20), (5160, 2300, -20), (5160, 2030, -20)], BLACK, 5), sheet([(5160, 2030, -560), (5160, 2030, -20), (5160, 2300, -20), (5160, 2300, -560)], BLACK, 5)]
gd_ += [disc(22, 2302, 2304, HOLE, (x, 0, z), n=10) for x in range(4480, 5120, 66) for z in range(-510, -40, 62) if (x - 5080) ** 2 + (z + 330) ** 2 > 14000] + [disc(20, -18, -16, HOLE, (x, y, 0), (0, 0, 1), 10) for x in range(4480, 5120, 66) for y in (2080, 2146, 2212, 2264)]
put("enginetop", *gd_)

put("cabroof", *take("roof_*", d=CD), fig="198")
put("cabframe", *take("cabframe_*", "cabtrim_305", "cabtrim_306", "cabtrim_307", "cabtrim_330", "cabtrim_332", d=CD), bar((1846, 1096, -1080), (1846, 1096, -20), 40, 60, BLACK), *[bar((1846, 1096, z), (1782, 1662, z), 40, 40, BLACK) for z in (-1070, -30)], *[bar((x, 700, -1040), (x, 1080, -1040), 60, 60, BLACK) for x in (1500, 2300)])
put("cabglass", *take("cabglass_*", d=CD), sheet([(1782, 1664, -1062), (1782, 1664, -38), (1844, 1112, -38), (1844, 1112, -1062)], GLASS, 5))
put("cabdoor", *take("cabdoor_*", d=CD), fig="203")
put("audio", block(2380, 2500, 2440, 2510, -760, -560, BLACK, 6), block(2374, 2380, 2456, 2494, -740, -580, GLASS, 2), *[disc(62, -10, 0, BLACK, (2380, 2470, z), (1, 0, 0), 22) for z in (-920, -240)], *[disc(48, -14, -10, IRON, (2380, 2470, z), (1, 0, 0), 20) for z in (-920, -240)], sweep([(2560, 2700, -120), (2700, 3080, -120)], 6, BLACK, 8), fig="208")
put("mirror", *take("mirror_296", d=(1330, 0, -24)))
put("steering", *take("steering_240", d=CD), fig="152")
put("steering", *take("steering_241", d=CD), fig="153")
put("steering", *take("steering_242", d=CD), fig="155")
put("sidecol", *take("sidecol_245", d=CD), fig="158")
put("sidecol", *take("sidecol_246", d=CD), fig="159")
put("sidecol", *take("frontcol_249", d=CD), fig="160")
put("levers", *take("brake_250", d=CD), fig="161")
put("levers", *take("levers_251", d=CD), fig="162")
put("levers", *take("levers_252", d=CD), fig="163")
put("rods", sweep([(2080, 1180, -300), (2060, 1000, -260), (2010, 860, -120)], 9, STEEL, 8), *[block(x - 22, x + 22, y - 22, y + 22, z - 14, z + 14, IRON, 5) for x, y, z in ((2080, 1180, -300), (2010, 860, -120))], sweep([(1900, 1100, -500), (1960, 960, -200), (1990, 900, -60)], 8, STEEL, 8), side(pill((1900, 1100), (1960, 1160), 26, 18), -512, -500, FRAME), fig="164")
put("rods", block(2120, 2220, 900, 990, -330, -240, BLACK, 10), drum(30, 2220, 2320, GREY, (0, 945, -285), (1, 0, 0), 18, 5), side(pill((2130, 945), (2070, 860), 24, 16), -232, -222, STEEL), sweep([(2070, 860, -227), (2020, 800, -110)], 8, STEEL, 8), block(2150, 2200, 996, 1030, -310, -260, BLACK, 4), fig="165")
put("rods", sweep([(1760, 1070, -160), (1740, 1330, -150)], 10, STEEL, 8), disc(24, 1330, 1380, BLACK, (1740, 0, -150), n=16, c=6), side(pill((1760, 1070), (1860, 1040), 24, 16), -172, -162, IRON), sweep([(1860, 1040, -167), (1980, 900, -100)], 7, STEEL, 8), fig="166")
put("rods", belt([(4710, 930, 96), (4420, 1100, 110)], -150, 60, 14), pulley(4420, 1100, 112, -184, -116, IRON, 3), pulley(4600, 1080, 46, -182, -118, STEEL), side(pill((4600, 1080), (4680, 1190), 28, 20), -200, -190, FRAME), *[bar((4330 + dx, 1010 + dy, -150), (4390 + dx, 960 + dy, -150), 10, 70, STEEL, (0, 0, 1)) for dx, dy in ((0, 0), (260, -30))], fig="167")
put("rods", block(4640, 4740, 1230, 1310, -230, -150, BLACK, 10), drum(28, -290, -230, GREY, (4690, 1270, 0), (0, 0, 1), 18, 5), side(pill((4690, 1270), (4640, 1200), 26, 18), -150, -140, STEEL), hose([(4640, 1200, -145), (4680, 1190, -195)], 11, STEEL, 9, 8, 6), fig="168")
put("seat", *take("seat_*", d=CD))
put("cabfloor", *take("floor_265", "floor_266", "floor_267", "floor_268", "floor_273", "floor_274", d=CD), side([(2090, 580), (2090, 1060), (2880, 1060), (2880, 580)], -1006, -998, BLACK), *[g for y in (640, 830, 1010) for g in (block(2110, 2420, y, y + 16, -1130 + (y - 640) * 0.1, -1004, RED, 3), bar((2110, y + 8, -1130 + (y - 640) * 0.1), (2420, y + 8, -1130 + (y - 640) * 0.1), 30, 10, REDD))], *[bar((x, 620, -1100), (x, 1050, -1062), 12, 40, REDD) for x in (2104, 2426)], tube([(2060, 1100, -1120), (2060, 1500, -1130), (2050, 1900, -1100)], 14, BLACK, 60, 10))
put("mission", *take("mission_2*", "hst_*", d=(990, -30, 0)))

if __name__ == "__main__":
    export(sys.argv[1], mesh, nodes)
