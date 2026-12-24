"""이앙기 식부부 3D 모형을 만든다 (src/assets/models/planting.glb.gz, 6조용은 planting6.glb.gz).

실행:  python -m venv v && v/bin/pip install cadquery pygltflib && v/bin/python scripts/models/planting.py <나올 파일.glb> [6]   (6을 주면 세 조짜리 YR6D: 로터·식부암은 같은 부품이고 틀·탑재대·플로트만 좁다)
줄이기: npx @gltf-transform/cli meshopt <나온 파일> planting.glb  →  gzip -9n -c planting.glb > src/assets/models/planting.glb.gz

치수의 근거 (mm)
- 부품 이름에 규격이 적힌 것은 그 값: 베어링 6000·6002·6003·6004·6005·62/22·6905, 오일시일 17X35X7·25X47X8·12X22X7·18X32X7,
  O링, 스냅링 10·15·17·35·42·47·50, 부시, 라이너, 스프링 12X31·15X72, 볼트, 기어 이 수.
- 나머지(케이스, 로터리케이스, 식부암, 축의 길이)는 YR8D 부품책(0CNP6-M04321) Fig.102·111의 등각 투영에서
  베어링 크기를 자로 삼아 쟀다. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 색과 주물의 둥근 모양은 새 이앙기(YR06/YR08) 카탈로그 사진을 보고 맞췄다: 로터와 식부암은 밝은 알루미늄, 베벨케이스는 검은 칠,
  고무캡은 주황, 묘탑재대는 흰 판에 빨간 칸막이와 검은 벨트.

좌표: 식부 한 조. x 뒤, y 위, z 왼쪽. 원점은 식부축(나가는 축)의 한가운데. 로터는 왼쪽(Fig.111)만 만들고,
오른쪽(Fig.112)은 화면에서 z를 뒤집어 그린다. 'w-'로 시작하는 것은 전체 보기에서만 쓰는 단순한 모양이고 z는 기계 한가운데 기준이다.
"""
import math
import sys

import cadquery as cq

import shapes as S
from shapes import *  # noqa: F403

ALU = (0.70, 0.735, 0.725)
BLACK = (0.20, 0.215, 0.245)
DARK = (0.27, 0.29, 0.33)
CLAW = (0.74, 0.76, 0.78)
FLOAT = (0.20, 0.42, 0.62)
WHITE = (0.80, 0.81, 0.82)
RED = (0.66, 0.07, 0.10)
BELT = (0.16, 0.17, 0.18)
ORANGE = (0.93, 0.50, 0.06)
O = (0, 0, 0)


def poly(points, z0, z1, r=0.0):
    """(x, y) 윤곽을 z0..z1 두께로."""
    w = cq.Workplane("XY").polyline(points).close().extrude(z1 - z0).translate((0, 0, z0))
    return soft(w, "|Z", r) if r else w


def lx(profile, at=O):
    """x를 축으로 깎은 모양: (반지름, x)."""
    return lathe(profile, "x", at)


# ══ Fig.102 식부베벨케이스 ═════════════════════════════════════════
CX = -272.0      # 횡축 중심 (케이스 앞에서 73)
FX = -345.0      # 프레임에 붙는 면
W = 40.0         # 뒤쪽 양옆 면

# 10 케이스
flange = soft(box(FX, FX + 11, -36, 36, -46, 46), "|X", 9)
front = lx([(0, FX), (36, FX), (36, FX + 30), (35, -235), (31, -218), (30, -150), (27, -140), (27, -62), (33, -50), (33, 40), (0, 40)])
side = lathe([(0, -W), (33, -W), (33, W), (0, W)], "z", O)
bossL, bossR = cyl(23.5, (CX, 0, 0), (0, 0, 1), 44), lathe([(0, 0), (34, 0), (34, -26), (30, -45), (0, -45)], "z", (CX, 0, 0))
ribs = [box(FX + 6, -60, 24, 32, -3.5, 3.5), box(FX + 6, -60, -32, -24, -3.5, 3.5), box(FX + 6, -60, -3.5, 3.5, -34, 34)]
saddle = soft(box(-7, 7, -36, 36, -34, 34), "|X", 7).rotate(O, (0, 0, 1), 14).translate((-168, 6, 0))
tower = soft(box(-72, 12, 10, 55, -27, 27), "|Y", 7)
EAR = [(math.cos(a) * 37, math.sin(a) * 37) for a in (math.radians(100), math.radians(222), math.radians(338))]
ears = [cyl(8.5, (x, y, -W), (0, 0, 1), 2 * W).cut(cyl(20, (x, y, -W + 13), (0, 0, 1), 2 * W - 26)) for x, y in EAR]
endlug = [cyl(8, (30, s * 37, 0), (1, 0, 0), 11) for s in (-1, 1)]
case = union(flange, front, side, bossL, bossR, *ribs, saddle, tower, *ears, *endlug)
case = case.cut(lx([(0, FX - 1), (31, FX - 1), (31, -240), (25, -240), (25, -216), (25, -160), (23, -150), (23, -58), (21, -52), (21, -20), (26, -20), (26, 41), (0, 41)]))
case = case.cut(lathe([(0, -46), (23.5, -46), (23.5, -24), (17.5, -24), (17.5, 45), (0, 45)], "z", (CX, 0, 0)))
case = case.cut(lathe([(0, -W - 1), (25.3, -W - 1), (25.3, W + 1), (0, W + 1)], "z", O)).cut(box(-65, 5, 20, 56, -20, 20))
case = case.cut(cyl(5, (-46, 40, -30), (0, 0, 1), 24)).cut(cyl(11, (-46, 40, -28), (0, 0, 1), 4))
for x, y in EAR:
    case = case.cut(cyl(3.5, (x, y, -W - 1), (0, 0, 1), 2 * W + 2))
for y in (-27, 27):
    for z in (-37, 0, 37):
        case = case.cut(cyl(4.5, (FX - 1, y, z), (1, 0, 0), 13))
TOPB = [(-66, 21), (-66, -21), (-28, 21), (-28, -21), (6, 21), (6, -21)]
for x, z in TOPB:
    case = case.cut(cyl(2.6, (x, 56, z), (0, -1, 0), 14))
put("102-10", (case, BLACK))

# 12 덮개, 14·15 볼트, 11 노크칼라, 9 부시, 24 핀
lid = soft(box(-72, 12, 55, 60, -27, 27), "|Y", 7)
lid = union(lid, *[cyl(6, (x, 55, z), (0, 1, 0), 9) for x, z in TOPB], soft(box(-64, 0, 59, 66, -13, 13), None, 4), box(-40, -32, 60, 78, -9, 9), cyl(9, (-40, 78, 0), (1, 0, 0), 8), cyl(12, (-4, 59, -6), (0, 1, 0), 10))
lid = lid.cut(cyl(4.5, (-41, 79, 0), (1, 0, 0), 10))
for x, z in TOPB:
    lid = lid.cut(cyl(3.3, (x, 54, z), (0, 1, 0), 12))
put("102-12", (lid, BLACK))
put("102-14", *[(bolt(6, 25, 10, 13, at=(x, 64, z)), ZINC) for x, z in TOPB[:4]])
put("102-15", *[(bolt(6, 35, 10, 13, at=(x, 64, z)), ZINC) for x, z in TOPB[4:]])
put("102-11", *[(ring(4.5, 3, 47, 59, "y", (x, 0, z)), STEEL) for x, z in ((-66, -21), (6, 21))])
PINX, PINZ = -2.0, -22.0
put("102-9", (union(ring(7.5, 5, 26, 45, "y", (PINX, 0, PINZ)), ring(10.5, 5, 45, 47, "y", (PINX, 0, PINZ))), BUSH))
put("102-24", (rod(5, 20, 60, "y", (PINX, 0, PINZ), 1).cut(cyl(2.1, (PINX - 8, 53, PINZ), (1, 0, 0), 16)), STEEL))
put("102-13", (bolt(6, 16, 10, 13, (0, 0, -1), (-112, 10, 34)), ZINC))

# 27·28 클러치 레버, 25 비틀림 스프링, 26·29·30 핀, 31 시일
LV = (-46, 40)
arm_a = union(ring(9, 5, -8, 16, "z", (*LV, 0)), poly([(-50, 32), (-42, 32), (-8, 47), (-8, 56), (-14, 58), (-46, 49)], -16, -12, 2), ring(9, 5, -16, -8, "z", (*LV, 0)))
arm_a = union(arm_a, box(-12, -8.5, 46, 58, -28, -12)).cut(cyl(2.1, (-14, 53, PINZ), (1, 0, 0), 8))
put("102-27", (arm_a, STEEL))
lever = union(rod(5, -34, 15, "z", (*LV, 0), 0.8), cyl(14, (*LV, -34), (0, 0, -1), 4))
bent = [(-52, 38), (-40, 38), (-36, 8), (-30, -18), (-30, -46), (-42, -46), (-42, -20), (-49, 6)]
lever = union(lever, poly(bent, -38, -34, 3), cyl(6.2, (-36, -46, -38), (0, 0, 1), 4)).cut(cyl(3.2, (-36, -46, -40), (0, 0, 1), 8)).cut(cyl(3.2, (-36, -28, -40), (0, 0, 1), 8))
put("102-28", (lever, ZINC))
tor = coil(25, 2.2, 13, 4, 0).rotate(O, (1, 0, 0), 90).translate((*LV, 1.5))
put("102-25", (union(tor, cyl(1.1, (LV[0], LV[1] - 11.4, 13.2), (1, -0.1, 0), 30), cyl(1.1, (LV[0] - 11.4, LV[1], 2.6), (0.1, -1, 0), 24)), SPRING))
put("102-26", (union(cyl(2, (-17, 53, PINZ), (1, 0, 0), 21), cyl(3.4, (-17, 53, PINZ), (-1, 0, 0), 1.6)), STEEL))
put("102-29", (ring(4.5, 2.2, 3.2, 4, "x", (0, 53, PINZ)), ZINC))
put("102-30", (union(cyl(0.8, (4.9, 47, PINZ), (0, 1, 0), 11), oring(3.4, 1.3, "x", (4.9, 59, PINZ))), ZINC))
put("102-31", *[(ring(11, 9, -28, -21, "z", (*LV, 0), 0.4), STEEL), (lathe([(5.1, -26), (9.2, -28), (9.2, -21), (6.2, -21), (5.1, -23)], "z", (*LV, 0)), RUBBER)])

# 들어오는 축: 16 플러그, 17 횡베벨, 33 베벨기어, 32 베어링, 34 토크리미트, 35 베벨기어 …
RA, RB = 20.0, 25.0   # 16T / 20T (모듈 2.5)
put("102-16", (lx([(27.5, FX), (30.8, FX), (30.8, FX + 11), (0, FX + 11), (0, FX + 9), (27.5, FX + 9)]), STEEL))
cross = bevel(16, RA, RB, 12, [(15, -15, 0)], 0.1, 5, False, "z", (CX, 0, -RB))
cross = union(cross, rod(12.4, -58, -30, "z", (CX, 0, 0), 0.6), rod(11, -36, 14, "z", (CX, 0, 0)), rod(10, 14, 32, "z", (CX, 0, 0)), rod(8.5, 32, 62, "z", (CX, 0, 0)),
              spline(8.7, 1.2, 14, 58, 78, "z", (CX, 0, 0)), spline(8.7, 1.2, 14, -78, -58, "z", (CX, 0, 0)))
put("102-17", (cross, GEAR))
put("102-21", *bearing(47, 25, 12, "z", (CX, 0, -31)))
put("102-19", (snap(47.5, 3.6, 8, "z", (CX, 0, -39.4)), STEEL))
put("102-23", (ring(23.5, 21, -48, -40, "z", (CX, 0, 0), 0.4), STEEL), (lathe([(12.6, -46), (21.2, -48), (21.2, -40), (15, -40), (12.6, -43)], "z", (CX, 0, 0)), RUBBER))
put("102-20", *bearing(35, 17, 10, "z", (CX, 0, 27)))
put("102-18", (snap(35.5, 3, 7, "z", (CX, 0, 32.6)), STEEL))
put("102-22", (ring(17.5, 15.4, 35, 42, "z", (CX, 0, 0), 0.4), STEEL), (lathe([(8.6, 40), (15.6, 42), (15.6, 35), (10.6, 35), (8.6, 37.5)], "z", (CX, 0, 0)), RUBBER))
put("102-33", (bevel(20, RB, RA, 12, [(16, -14, 0)], 11.2, 5, True, "x", (CX + RA, 0, 0)), GEAR))
put("102-37", (snap(50.5, 3.8, 8, "x", (-237.4, 0, 0)), STEEL))
put("102-32", *bearing(50, 22, 14, "x", (-228, 0, 0)))
limiter = union(spline(11.2, 1.4, 18, -262, -220, "x"), rod(15, -221, -213, "x"), ring(21, 0.1, -213, -208, "x"), rod(13, -208, -158, "x"))
for i in range(6):
    limiter = limiter.union(ring(21.5, 12, -206.5 + i * 7.6, -201 + i * 7.6, "x", ch=2))
limiter = union(limiter, cq.Workplane("YZ").circle(21.5).extrude(12).intersect(cq.Workplane("YZ").rect(34, 50).extrude(12)).translate((-161, 0, 0)), rod(9.6, -150, -80, "x"), ring(13.5, 9.8, -86, -50, "x", ch=0.8))
put("102-34", (limiter, STEEL))
R35, R39 = 15.4, 22.0  # 14T / 20T (모듈 2.2)
put("102-38", *bearing(42, 20, 12, "x", (-43, 0, 0)))
put("102-36", (snap(42.5, 3.4, 7, "x", (-36.6, 0, 0)), STEEL))
g35 = union(bevel(14, R35, R39, 11, [(11.5, -13, 0)], 0.1, 5, False, "x", (-R39, 0, 0)), rod(10, -52, -33, "x"), spline(9.7, 1.2, 16, -70, -52, "x"))
put("102-35", (g35, GEAR))
put("102-8", (lx([(23, 40), (26, 40), (26, 33.5), (0, 33.5), (0, 35.5), (23, 35.5)]), STEEL))

# 나가는 축: 41 식부축, 39 베벨기어(발톱), 42 클러치 캠, 43 스프링, 부시·O링·커버
out = union(rod(7.5, -100, 100, "z", ch=1), spline(8.6, 1.1, 16, -30, 24, "z"))
for s in (-1, 1):
    out = out.cut(box(4.6, 9, -9, 9, s * 90 - 7, s * 90 + 7)).cut(ring(9, 6.7, s * 37.5 - 0.7, s * 37.5 + 0.7, "z"))
put("102-41", (out, STEEL))
pawl = bevel(20, R39, R35, 11, [(16.5, -7.5, 0)], 8.8, 5, True, "z", (0, 0, R35))
dogs = [poly([(9, -4.5), (15, -4.5), (15, 4.5), (9, 4.5)], -1, 5).rotate(O, (0, 0, 1), a) for a in (0, 180)]
put("102-39", (union(pawl, ring(15, 8.8, 4.5, 9, "z"), *dogs), GEAR))
cam = lathe([(8.8, -3), (15, -3), (15, -16), (23, -17.5), (23, -20.5), (18, -21.5), (18, -24.5), (23, -25.5), (23, -28.5), (11.8, -28.5), (11.8, -14), (8.8, -14)], "z")
put("102-42", (union(cam, *[poly([(9, -4), (15, -4), (15, 4), (9, 4)], -3, 1.4).rotate(O, (0, 0, 1), a) for a in (90, 270)]), STEEL))
put("102-43", (coil(23, 2.4, 21, 4.5, 0).rotate(O, (1, 0, 0), 90).translate((0, 0, -35.8)), SPRING))
put("102-5", *bearing(32, 15, 9, "z", (0, 0, 31)))
# 라이너 4장과 스냅링 2개는 분해하면 자리가 달라서 하나씩 (b, c, d = 같은 부품의 다른 자리)
for k, z in (("", 24), ("c", 39), ("b", -37.2), ("d", -40)):
    put("102-40" + k, (ring(12, 7.6, z, z + 1, "z"), ZINC))
for k, z in (("", 36.9), ("b", -38.9)):
    put("102-44" + k, (clip(15, 2.4, 4, "z", (0, 0, z)), STEEL))
for i, s in enumerate((1, -1)):
    k = "" if s > 0 else "b"
    put("102-2" + k, (union(ring(9.5, 7.6, s * 41, s * 53, "z") if s > 0 else ring(9.5, 7.6, -53, -41, "z"), ring(12.5, 7.6, min(s * 41, s * 42.5), max(s * 41, s * 42.5), "z")), BUSH))
    put("102-4" + k, (oring(17.2, 2.4, "z", (0, 0, s * 54.6)), RUBBER))
    put("102-6" + k, (oring(52.5, 3.1, "z", (0, 0, s * 37.6)), RUBBER))
    c3 = lathe([(9.6, s * 38), (16.2, s * 38), (16.2, s * 27), (25, s * 27), (25, s * 40), (31, s * 40), (31, s * 46), (20, s * 47), (16, s * 49), (16, s * 56), (9.6, s * 56)], "z")
    for x, y in EAR:
        c3 = c3.union(cyl(8.5, (x, y, s * 40), (0, 0, s), 6))
    for a in (0, 180):
        c3 = c3.union(poly([(10, -5), (15.6, -5), (15.6, 5), (10, 5)], min(s * 55, s * 60), max(s * 55, s * 60)).rotate(O, (0, 0, 1), a))
    for x, y in EAR:
        c3 = c3.cut(cyl(4.3, (x, y, s * 39), (0, 0, s), 9))
    put("102-3" + k, (c3, BLACK))
    put("102-7" + k, *[(bolt(8, 20, 12, 17, (0, 0, -s), (x, y, s * 46)), ZINC) for x, y in EAR])

# ══ Fig.111 로터리케이스 (왼쪽) ═════════════════════════════════════
Z = 79.0           # 두 반쪽이 만나는 면
P, Q = 80.0, 40.0  # 유성기어·중간기어 자리
HALF = [(-30, 110), (-25, 117), (22.7, 120), (42, 107), (52, 92), (70, 71), (70, 60), (40, 38), (38.5, 15)]
LINE = HALF + [(-x, -y) for x, y in HALF]
BOLTS = [(s * x, s * y) for s in (1, -1) for x, y in ((-24.5, 107), (30, 102), (62, 66), (31, 22), (-32, 53))]


def half(z0, z1, up):
    """로터리케이스 반쪽: 겉면이 z1 쪽(up=1) 또는 z0 쪽(up=-1)."""
    outer = soft(poly(LINE, z0, z1, 4), ">Z" if up > 0 else "<Z", 4)
    room = cq.Workplane("XY").polyline(LINE).close().offset2D(-4.5).extrude(z1 - z0 - 3.5).translate((0, 0, z0 if up > 0 else z0 + 3.5))
    w = outer.cut(room)
    for x, y in BOLTS:
        w = w.union(cyl(6.4, (x, y, z0), (0, 0, 1), z1 - z0))
    return w


oc = half(Z, Z + 17, 1)
for s in (1, -1):
    oc = union(oc, cyl(21.5, (0, s * P, Z + 6), (0, 0, 1), 24), cyl(24, (0, s * P, Z + 14), (0, 0, 1), 6), cyl(16.5, (0, s * Q, Z + 2), (0, 0, 1), 18))
    oc = oc.cut(cyl(17.5, (0, s * P, Z - 1), (0, 0, 1), 24.2)).cut(cyl(16.2, (0, s * P, Z + 23), (0, 0, 1), 9)).cut(cyl(13, (0, s * Q, Z - 1), (0, 0, 1), 18))
block = soft(box(-27, 27, -21, 21, Z + 3, Z + 24), "|Z", 4)
bosses = [cyl(9.5, (s * 26, 10.5, Z + 13), (s, 0, 0), 13) for s in (-1, 1)]
oc = union(oc, block, *bosses).cut(cyl(7.6, (0, 0, Z - 1), (0, 0, 1), 30)).cut(cyl(5.1, (-45, 10.5, Z + 13), (1, 0, 0), 90))
for x, y in BOLTS:
    oc = oc.cut(cyl(2.7, (x, y, Z - 1), (0, 0, 1), 14))
put("111-5", (oc, ALU))

ic = half(Z - 17, Z, -1)
for s in (1, -1):
    ic = union(ic, cyl(21.5, (0, s * P, Z - 24), (0, 0, 1), 20), cyl(16.5, (0, s * Q, Z - 19), (0, 0, 1), 17))
    ic = ic.cut(cyl(17.5, (0, s * P, Z - 15.2), (0, 0, 1), 17)).cut(cyl(13, (0, s * Q, Z - 16.4), (0, 0, 1), 18)).cut(cyl(14.5, (0, s * P, Z - 21.5), (0, 0, 1), 8))
ic = union(ic, cyl(26, (0, 0, Z - 23), (0, 0, 1), 20)).cut(cyl(22.2, (0, 0, Z - 24), (0, 0, 1), 8)).cut(cyl(21, (0, 0, Z - 17), (0, 0, 1), 18))
for x, y in BOLTS:
    ic = ic.cut(cyl(3.3, (x, y, Z - 18), (0, 0, 1), 20))
put("111-4", (ic, ALU))
put("111-30", *[(bolt(6, 20, 10, 13, (0, 0, 1), (x, y, Z - 17)), ZINC) for x, y in BOLTS])

# 가운데(선기어) · 중간기어 · 유성기어
put("111-19", (ring(22, 20, Z - 23, Z - 16, "z", ch=0.4), STEEL), (lathe([(14.3, Z - 21), (20.2, Z - 23), (20.2, Z - 16), (16.4, Z - 16), (14.3, Z - 18.6)], "z"), RUBBER))
put("111-3", *bearing(42, 25, 9, "z", (0, 0, Z - 11)))
sun = union(spur(25, 1.6, Z - 5, Z + 9, 0), rod(12.4, Z - 24, Z - 4, "z"), rod(15, Z - 6.4, Z - 4.4, "z")).cut(cyl(7.8, (0, 0, Z - 30), (0, 0, 1), 60))
for a in (90, 270):
    sun = sun.cut(poly([(5, -5.6), (14, -5.6), (14, 5.6), (5, 5.6)], Z - 25, Z - 19).rotate(O, (0, 0, 1), a - 90))
sun = sun.cut(cyl(9.8, (0, 0, Z + 7), (0, 0, 1), 4))
put("111-6", (sun, GEAR))
put("111-28", (oring(17.2, 2.4, "z", (0, 0, Z + 8.4)), RUBBER))
mid = spur(25, 1.6, Z - 5, Z + 5, 5, at=(0, Q, 0), start=0.25)
for a in (90, 210, 330):
    mid = mid.cut(cyl(4.6, (10.8 * math.cos(math.radians(a)), Q + 10.8 * math.sin(math.radians(a)), Z - 6), (0, 0, 1), 12))
put("111-7", (mid, GEAR))
put("111-9", (rod(5, Z - 16, Z + 16, "z", (0, Q, 0), 0.8).cut(ring(6, 4.4, Z + 6, Z + 7.4, "z", (0, Q, 0))).cut(ring(6, 4.4, Z - 7.4, Z - 6, "z", (0, Q, 0))), STEEL))
put("111-23", (clip(10, 1.9, 3.4, "z", (0, Q, Z + 6.1)), STEEL))
put("111-23b", (clip(10, 1.9, 3.4, "z", (0, Q, Z - 7.3)), STEEL))
put("111-25", *bearing(26, 10, 8, "z", (0, Q, Z + 12.4)))
put("111-25b", *bearing(26, 10, 8, "z", (0, Q, Z - 12.4)))
put("111-8", (spur(25, 1.6, Z - 5, Z + 4, 0, at=(0, P, 0)).cut(spline(8.9, 1.2, 14, Z - 6, Z + 5, "z", (0, P, 0))), GEAR))
snail = poly([(16.5 * math.cos(math.radians(a)), 16.5 * math.sin(math.radians(a))) for a in range(-250, 20, 15)] + [(15.5, 0), (4, -10)], Z + 4.4, Z + 11).translate((0, P, 0))
put("111-10", (snail.cut(spline(8.9, 1.2, 14, Z + 4, Z + 12, "z", (0, P, 0))), STEEL))
put("111-24", (clip(17, 2.4, 4, "z", (0, P, Z + 11.4)), STEEL))
put("111-24b", (clip(17, 2.4, 4, "z", (0, P, Z - 6.4)), STEEL))
put("111-26", *bearing(35, 17, 10, "z", (0, P, Z + 18)))
put("111-26b", *bearing(35, 17, 10, "z", (0, P, Z - 11.6)))
cross_head = union(*[soft(box(-5, 5, -13.8, 13.8, Z - 21, Z - 15.4), "|Z", 2).rotate(O, (0, 0, 1), a) for a in (0, 90)], cyl(9, (0, 0, Z - 21), (0, 0, 1), 5.6)).translate((0, P, 0))
shaft = union(cross_head, rod(5, Z - 17, Z + 56, "z", (0, P, 0), 0.8)).cut(box(-2, 2, P + 3.4, P + 6, Z + 45, Z + 51.5)).cut(ring(6, 4.4, Z + 53, Z + 54.4, "z", (0, P, 0)))
put("111-18", (shaft, STEEL))
put("111-21", (box(-1.9, 1.9, P + 3.4, P + 7, Z + 45.2, Z + 51.2), STEEL))

# 11 아암, 12 핀, 13 스프링시트, 14 칼러, 16 스프링
PV = (47, 47)
wire11 = [(42, 43), (47, 40), (53, 44), (52, 51), (32, 66), (27, 74), (25, 88), (22, 104), (18, 103), (17.5, 86), (20, 70), (26, 60)]
put("111-11", (poly(wire11, Z + 6, Z + 9, 1).cut(cyl(3.1, (*PV, Z), (0, 0, 1), 12)), STEEL))
put("111-12", (rod(3, Z - 12, Z + 14, "z", (*PV, 0), 0.6), STEEL))
put("111-14", (ring(7, 3.1, Z, Z + 5.8, "z", (*PV, 0), 0.4), STEEL))
put("111-13", (union(ring(6, 2.2, 26.5, 28.5, "x"), ring(3.6, 2.2, 28.5, 31, "x")).translate((0, 82, Z + 7.5)), STEEL))
put("111-16", (coil(12, 1.8, 28, 9, 0).rotate(O, (0, 0, 1), -90).translate((28.6, 82, Z + 7.5)), SPRING))

# 56 테이퍼핀, 57 너트
tp = union(cyl(5, (-42, 10.5, Z + 13), (1, 0, 0), 60), cyl(4, (18, 10.5, Z + 13), (1, 0, 0), 24)).cut(poly([(-10, 0), (14, 0), (14, 5.6), (-10, 8.6)], Z, Z + 26))
put("111-56", (tp, STEEL))
nut = cq.Workplane("YZ").polygon(6, 15).extrude(8).union(cq.Workplane("YZ").circle(9.6).extrude(3)).cut(cyl(3.6, (-1, 0, 0), (1, 0, 0), 12)).translate((39.4, 10.5, Z + 13))
put("111-57", (nut, ZINC))

# 암축: 15, 17, 20, 22, 23, 25, 27, 29, 55
FACE = Z + 37
A = (0, P, 0)
hub = lathe([(5.4, Z + 13), (8.6, Z + 13), (8.6, Z + 21), (9, Z + 22), (9, Z + 31), (30.5, Z + 31), (30.5, FACE), (16, FACE), (16, Z + 43), (13, Z + 43), (13, Z + 34), (5.4, Z + 34)], "z", A)
hub = union(hub, spline(8.5, 1.1, 14, Z - 6, Z + 13.5, "z", A).cut(cyl(5.4, (0, P, Z - 8), (0, 0, 1), 26)))
SCREW = [(-21, -11), (17, -17)]
PIN_A = (22, 20)
for x, y in SCREW + [(-10, 22)]:
    hub = hub.cut(cyl(3.6, (x, P + y, Z + 30), (0, 0, 1), 9))
hub = hub.cut(box(24, 32, P - 4, P + 4, Z + 30, Z + 38))
put("111-15", (hub, STEEL))
put("111-17", (ring(16, 13.6, Z + 23.5, Z + 30.5, "z", A, 0.4), STEEL), (lathe([(9.1, Z + 26), (13.8, Z + 23.5), (13.8, Z + 30.4), (18.5, Z + 30.4), (18.5, Z + 28.8), (13.8, Z + 28.6), (11, Z + 30), (9.1, Z + 28)], "z", A), RUBBER))
put("111-27", (oring(10.6, 1.9, "z", (0, P, Z + 31.5)), RUBBER))
put("111-29", (oring(30, 2, "z", (0, P, Z + 40.5)), RUBBER))
put("111-25s", *bearing(26, 10, 8, "z", (0, P, Z + 38.4)))
put("111-22", (ring(7.5, 5.1, Z + 43, Z + 44, "z", A), ZINC))
push = [(12 * math.cos(math.radians(a)), 12 * math.sin(math.radians(a))) for a in range(100, 335, 15)]
push = [(17 * math.cos(math.radians(a)), 17 * math.sin(math.radians(a))) for a in range(-20, 100, 15)] + push
put("111-20", (poly(push, Z + 44.4, Z + 52, 1).translate(A).cut(cyl(5.1, (0, P, Z + 40), (0, 0, 1), 20)).cut(box(-2, 2, P + 3, P + 7, Z + 44, Z + 53)), STEEL))
put("111-23s", (clip(10, 1.9, 3.4, "z", (0, P, Z + 53.1)), STEEL))
shim = cq.Workplane("XY").circle(30.5).circle(16.3).extrude(0.8).translate((0, P, FACE + 0.1))
for x, y in SCREW + [(-10, 22), PIN_A]:
    shim = shim.cut(cyl(4.4, (x, P + y, FACE - 2), (0, 0, 1), 5))
put("111-55", (shim, ZINC))

# ══ 식부암 (31) ════════════════════════════════════════════════════
# 밀대 축: 위 판에서 (-40, 32)를 지나 아래로 갈수록 앞으로 19° 기운다. 이 축을 따라 h(아래로), 옆으로 k(축 쪽이 +)
RZ = Z + 67
SLOPE = 19.0


def on_rod(w):
    """밀대 축이 -y인 자리에서 만든 것을 제자리로."""
    return w.rotate(O, (0, 0, 1), -SLOPE).translate((-40, P + 32, RZ))


TOP = P + 32
EDGE = [(-62, 88), (-55, 91), (-24, 86), (-6, 72), (25, 57), (29, 50), (25, 44), (0, 42), (-34, 38), (-42, 42), (-63, 78)]   # (x, z) 뚜껑 둘레
EDGE = [(x, z + Z - 1) for x, z in EDGE]
SCREWS = [(-58, 84.5), (-21, 79), (22, 50.5), (-36, 43.5)]
SCREWS = [(x, z + Z - 1) for x, z in SCREWS]
top_plate = plate(EDGE, TOP - 5, TOP, 3)


def inside(d, y0, y1):
    """뚜껑 둘레를 d만큼 줄여 y0..y1 높이로."""
    return cq.Workplane("XZ").polyline(EDGE).close().offset2D(-d).extrude(y0 - y1).translate((0, y0, 0))


inner = inside(5.0, TOP - 26, TOP + 6)
body = soft(soft(inside(1.4, P - 4, TOP - 2), "|Y", 5), "<Y", 6)
boss = cyl(30.5, (0, P, FACE + 0.9), (0, 0, 1), 26)
tube = on_rod(lathe([(0, 2), (14.5, 2), (14.5, -74), (13.2, -76), (13.2, -90), (0, -90)]))
seat = on_rod(soft(box(-17.5, -6, -64, -14, -9, 9), "|X", 2))
lugs = [cyl(8, (x, P + y, FACE + 0.9), (0, 0, 1), 30) for x, y in SCREW]
pinb = [cyl(8, (PIN_A[0], P + PIN_A[1], FACE + 0.9), (0, 0, 1), 24), cyl(8, (26, P - 4, FACE + 0.9), (0, 0, 1), 26)]
ac = union(top_plate, body, boss, tube, seat, *lugs, *pinb)
ac = ac.cut(inner).cut(cyl(17.6, (0, P, FACE - 1), (0, 0, 1), 21)).cut(on_rod(lathe([(0, 6), (10.4, 6), (10.4, -22), (6.1, -22), (6.1, -74), (10.2, -76), (10.2, -91), (0, -91)])))
for x, y in SCREW:
    ac = ac.cut(cyl(4.3, (x, P + y, FACE), (0, 0, 1), 40))
for x, y in (PIN_A, (26, -4)):
    ac = ac.cut(cyl(4.6, (x, P + y, FACE), (0, 0, 1), 22))
for x, z in SCREWS:
    ac = ac.union(cyl(5, (x, TOP - 14, z), (0, 1, 0), 14)).cut(cyl(2.2, (x, TOP - 12, z), (0, 1, 0), 13))
put("111-33", (ac, ALU))

def rim(d, y0, y1):
    return cq.Workplane("XZ").polyline(EDGE).close().offset2D(d).extrude(y0 - y1).translate((0, y0, 0))


put("111-43", (rim(0.7, TOP + 0.05, TOP + 1.2).cut(inside(4.4, TOP - 1, TOP + 2)), RUBBER))
# 덮개: 둘레 판 위로 앞쪽은 높고 고무캡 쪽은 낮게 부푼 주물 + 스프링이 드는 기둥 + 고무캡 자리
cov = plate(EDGE, TOP + 1.3, TOP + 5.5, 3)
bulge = cq.Workplane("XZ").polyline(EDGE).close().offset2D(-5.5).extrude(-22, taper=24).translate((0, TOP + 4, 0))
front_hi = soft(bulge.intersect(box(-70, -9, TOP + 3, TOP + 40, Z + 20, Z + 110)), ">Y", 5)
rear_lo = soft(cq.Workplane("XZ").polyline(EDGE).close().offset2D(-6).extrude(-9, taper=20).translate((0, TOP + 4, 0)), ">Y", 3)
dome = on_rod(soft(lathe([(0, -2), (12.4, -2), (12.4, 27), (0, 27)]), ">Y", 3.5))
capb = cyl(9.4, (17, TOP + 2, Z + 50), (0, 1, 0), 13)
cov = union(cov, front_hi, rear_lo, dome, capb).cut(on_rod(lathe([(0, -4), (9.2, -4), (9.2, 23), (0, 23)]))).cut(cyl(6, (17, TOP - 1, Z + 50), (0, 1, 0), 18))
cov = cov.cut(cq.Workplane("XZ").polyline(EDGE).close().offset2D(-9).extrude(-13, taper=26).translate((0, TOP + 1, 0)).intersect(box(-70, -12, TOP, TOP + 30, Z + 20, Z + 110)))
cov = cov.intersect(cq.Workplane("XZ").rect(300, 300).extrude(-80).translate((0, TOP + 1.3, Z + 60)))
for x, z in SCREWS:
    cov = cov.union(cyl(5.2, (x, TOP + 1.3, z), (0, 1, 0), 4.2)).cut(cyl(7, (x, TOP + 5.5, z), (0, 1, 0), 30)).cut(cyl(2.8, (x, TOP, z), (0, 1, 0), 8))
put("111-42", (cov, ALU))
put("111-44", (lathe([(0, 0), (5.8, 0), (5.8, 5), (9.4, 5), (9.4, 10), (7.8, 12.4), (0, 12.4)], "y", (17, TOP + 10, Z + 50)), ORANGE))
put("111-46", *[(bolt(5, 16, 8, 10.5, at=(x, TOP + 5.5, z)), ZINC) for x, z in SCREWS])

put("111-41", (on_rod(coil(15, 2.2, 37, 9, -17)), SPRING))
put("111-49", (on_rod(union(ring(6, 4.1, -52, -23, "y"), ring(8.6, 4.1, -23, -21, "y"))), BUSH))
rodp = union(rod(4, -158, -4, "y", ch=0.6), soft(box(-17, 3, -166, -156, -6.5, 6.5), "|Y", 2)).cut(box(-14.5, -9.5, -168, -154, -4.2, 4.2)).cut(cyl(1.6, (0, -8, -6), (0, 0, 1), 12))
put("111-37", (on_rod(rodp), STEEL))
put("111-50", (on_rod(lathe([(4.1, -78), (10, -78), (10, -88), (13.4, -89), (13.4, -93), (10.6, -98), (7, -101), (4.1, -101), (4.1, -98), (6.4, -96), (6.4, -82), (4.1, -82)])), RUBBER))

# 34 식부조: 좁은 홈 모양, 아래는 두 갈래
claw = union(box(-22.4, -20.6, -122, -10, -7, 7), box(-28, -20.6, -118, -16, -7, -5.4), box(-28, -20.6, -118, -16, 5.4, 7))
claw = claw.cut(box(-24, -20, -52, -40, -3.2, 3.2)).cut(box(-24, -20, -30, -20, -3.2, 3.2))
tines = [cq.Workplane("XY").polyline([(-22.4, -121), (-28, -117), (-26.6, -148), (-22.2, -168), (-20.8, -160), (-20.6, -121)]).close().extrude(1.8).translate((0, 0, z)) for z in (-7, 5.2)]
claw = union(claw, *tines)
put("111-34", (on_rod(claw), CLAW))
STUD = (-25, -46)
put("111-45", *[(on_rod(cyl(3, (-28, h, 0), (1, 0, 0), 20)), STEEL) for h in STUD])
put("111-51", *[(on_rod(ring(5.6, 3.2, 22.6, 24.2, "x").rotate(O, (0, 0, 1), 180).translate((0, h, 0))), ZINC) for h in STUD])
put("111-54", *[(on_rod(cq.Workplane("YZ").polygon(6, 11.4).circle(3).extrude(-5).translate((-24.4, h, 0))), ZINC) for h in STUD])

# 47 푸시레버와 부시·쿠션·링크·클립
LZ = Z + 49
lev = poly([(-46, P + 20), (-34, P + 20), (-24, P + 24), (-8, P + 15), (4, P + 15), (12, P + 22), (22, P + 27), (22, P + 13), (10, P + 12), (4, P + 11), (-8, P + 10.6), (-22, P + 17), (-34, P + 13), (-46, P + 13)], Z + 45, Z + 53, 0)
fork = box(-47, -36, P + 13, P + 21, Z + 50, Z + 63)
lev = union(lev, cyl(9.4, (*(PIN_A[0], P + PIN_A[1]), Z + 41), (0, 0, 1), 14), cyl(5.6, (-4, P + 20, Z + 44), (0, 0, 1), 10), soft(fork, "|Y", 1.5)).cut(cyl(6.05, (PIN_A[0], P + PIN_A[1], Z + 40), (0, 0, 1), 20)).cut(cyl(1.7, (-41.5, P + 17, Z + 48), (0, 0, 1), 20))
put("111-47", (lev, STEEL))
put("111-48", (union(ring(6, 4.1, Z + 42.6, Z + 54.6, "z"), ring(8, 4.1, Z + 40.8, Z + 42.4, "z")).translate((PIN_A[0], P + PIN_A[1], 0)), BUSH))
put("111-39", (cyl(7, (-26, P - 4, Z + 54), (0, 1, 0), 13).cut(cyl(2, (-26, P - 5, Z + 54), (0, 1, 0), 15)), RUBBER))
# 링크(36): 밀대 위쪽 구멍과 레버 끝을 잇는 두 장
p0, p1 = (-42.6, P + 24.4), (-41.5, P + 17)
link = [cq.Workplane("XY").slot2D(14, 7).extrude(1.6).rotate(O, (0, 0, 1), 82).translate(((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, z)) for z in (RZ - 6.8, RZ + 5.4)]
pins36 = [cyl(1.5, (x, y, RZ - 8.4), (0, 0, 1), 17) for x, y in (p0, p1)]
put("111-36", *[(w, STEEL) for w in link + pins36])
clipw = cq.Workplane("XY").slot2D(13, 6.6).extrude(0.9).cut(cq.Workplane("XY").slot2D(9, 3).extrude(0.9)).cut(cq.Workplane("XY").rect(6, 1.8).extrude(0.9).translate((6, 0, 0)))
put("111-38", (clipw.rotate(O, (0, 0, 1), 82).translate(((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, RZ + 7.4)), ZINC))

# 32 아암조절핀, 35 조절핀, 52 O링, 53 볼트, 40 와셔
adj = union(rod(3, Z + 30.8, FACE + 2, "z", (1.2, 0, 0)), rod(4.5, FACE + 2, FACE + 21, "z", ch=0.6), rod(3.6, FACE + 21, FACE + 26, "z", ch=0.6))
adj = adj.cut(ring(5, 3.7, FACE + 14, FACE + 16, "z")).cut(box(-6, 6, -0.7, 0.7, FACE + 24, FACE + 27))
put("111-32", (adj.translate((26, P - 4, 0)), STEEL))
adj2 = union(rod(4, Z + 40.6, FACE + 20, "z", (0.8, 0, 0)), rod(4.5, FACE + 0.8, FACE + 4.5, "z"), rod(4.5, FACE + 19, FACE + 27, "z", ch=0.6)).cut(ring(5, 3.7, FACE + 21, FACE + 23, "z")).cut(box(-6, 6, -0.7, 0.7, FACE + 25.4, FACE + 28))
put("111-35", (adj2.translate((PIN_A[0], P + PIN_A[1], 0)), STEEL))
put("111-52", (oring(8, 1.9, "z", (26, P - 4, FACE + 15)), RUBBER), (oring(8, 1.9, "z", (PIN_A[0], P + PIN_A[1], FACE + 22)), RUBBER))
put("111-53", *[(bolt(8, 35, 13, 0, (0, 0, -1), (x, P + y, FACE + 33)), ZINC) for x, y in SCREW])
put("111-40", *[(cq.Workplane("XY").circle(6.6).circle(4.2).extrude(2).cut(cq.Workplane("XY").rect(8, 1.6).extrude(2).translate((6, 0, 0))).translate((x, P + y, FACE + 30.9)), ZINC) for x, y in SCREW])

# ══ 전체 보기에서만 쓰는 단순한 모양 ════════════════════════════════
NARROW = (8 - S.N) * 150      # 6조는 한쪽이 300 좁다
ROWS = [-900 + NARROW + 600 * i for i in range(S.N // 2)]
bar = box(FX - 46, FX, -33, 33, NARROW - 1165, 1165 - NARROW).cut(box(FX - 42, FX - 4, 2, 29, -1170, 1170)).cut(box(FX - 42, FX - 4, -29, -2, -1170, 1170))
put("w-frame", (bar, DARK))
cc = soft(cq.Workplane("XY").polyline([(FX, -30), (FX, 120), (-270, 150), (-215, 130), (-215, 40), (-235, -48), (-300, -48)]).close().extrude(110).translate((0, 0, -55)), None, 10)
cc = union(cc, cyl(30, (CX, 0, -72), (0, 0, 1), 144), cyl(22, (-300, 100, -90), (0, 0, 1), 180), cyl(20, (-320, 120, 0), (-1, 0.12, 0), 90))
put("w-center", (cc, BLACK))
shafts = [cyl(8.5, (CX, 0, a), (0, 0, 1), b - a) for a, b in ((r + 78, r + 522) for r in ROWS[:-1])]
joints = [cyl(14, (CX, 0, z - 22 + s * 82), (0, 0, 1), 44) for z in ROWS for s in (-1, 1) if abs(z + s * 82) < 970 - NARROW]
put("w-shafts", *[(w, STEEL) for w in shafts + joints])

# 묘탑재대: 옆에서 본 휜 판에 홈과 칸막이
LOW, PITCH = (-128.0, 62.0), 290.0
HALF, LANE = S.N / 2 * PITCH, [i * PITCH - S.N / 2 * PITCH for i in range(S.N + 1)]      # 칸막이 자리
path = [LOW] + [(LOW[0] - 60 * i * math.cos(math.radians(58 - 1.4 * i)), LOW[1] + 60 * i * math.sin(math.radians(58 - 1.4 * i))) for i in range(1, 14)]
back = [(x - 6, y - 5) for x, y in reversed(path)]
sheet = cq.Workplane("XY").polyline(path + back).close().extrude(2 * HALF).translate((0, 0, -HALF))
rib = [(x + 26, y + 17) for x, y in path] + [(x, y) for x, y in reversed(path)]
walls = [cq.Workplane("XY").polyline(rib).close().extrude(12).translate((0, 0, z - 6)) for z in LANE]
rail = soft(box(LOW[0] - 6, LOW[0] + 12, LOW[1] - 22, LOW[1] + 2, -HALF - 20, HALF + 20), "|Z", 4)
belts = [(x + 2.4, y + 1.6) for x, y in path[1:5]] + [(x, y) for x, y in reversed(path[1:5])]
belts = [cq.Workplane("XY").polyline(belts).close().extrude(112).translate((0, 0, z + 18 + 142 * j)) for z in LANE[:-1] for j in range(2)]
top = [(x + 9, y + 6) for x, y in path[-3:]] + [(x, y) for x, y in reversed(path[-3:])]
top = [cq.Workplane("XY").polyline(top).close().extrude(PITCH - 34).translate((0, 0, z + 17)) for z in LANE[:-1]]
rack = lambda ws: cq.Workplane(obj=cq.Compound.makeCompound([w.val() for w in ws]))
put("w-table", (sheet, WHITE), (rack(walls), RED), (rack(top), RED), (rack(belts), BELT), (rail, WHITE))


def pontoon(z, w0, length=560):
    """플로트: 앞이 넓고 뒤가 좁은 판."""
    pts = [(-470, -w0 * 0.72), (-430, -w0), (-250, -w0), (-190, -w0 * 0.5), (length - 470, -w0 * 0.42), (length - 455, 0)]
    pts = pts + [(x, -y) for x, y in reversed(pts[:-1])]
    a = cq.Workplane("XZ").polyline(pts).close().extrude(-24).translate((0, -228, 0))
    b = soft(cq.Workplane("XZ").polyline([(x * 0.94 - 8, y * 0.7) for x, y in pts]).close().extrude(-30).translate((0, -206, 0)), ">Y", 8)
    return union(a, b).translate((0, 0, z))


put("w-floats", *[(pontoon(z, w0), FLOAT if S.N == 8 else (0.88, 0.89, 0.88)) for z, w0 in ((0, 250), (-600, 210), (600, 210), (-1010, 130), (1010, 130)) if abs(z) < 1100 - NARROW])


if __name__ == "__main__":
    export(sys.argv[1], big=("w-frame", "w-center", "w-shafts", "w-table", "w-floats"), rough=tuple(k for k in parts if k.split("-")[1].rstrip("bcds") in (
        "7", "11", "14", "15", "16", "23", "24", "25", "27", "28", "29", "30", "36", "40", "41", "43", "44", "45", "46", "51", "52", "53", "54") and k not in ("102-27", "102-28", "111-7", "111-15", "111-11")))
