"""이앙기 구동축(하부 축과 시일) 3D 모형을 만든다 (src/assets/models/shafts.glb.gz, 6조용은 shafts6.glb.gz).

실행:  v/bin/python scripts/models/shafts.py <나올 파일.glb> [6]   (v는 front_axle.py 머리말의 가상환경, 줄이는 방법도 같다. 6을 주면 가운데가 짧은 YR6D)

왼쪽과 오른쪽이 서로 다른 축이다
- 왼쪽: 미션 뒤 왼쪽 아래(Fig.32) → 후방구동축(Fig.54) → 뒤차축 케이스(Fig.55). 뒷바퀴로 가는 축.
- 오른쪽: 미션 뒤 오른쪽(Fig.35) → 앞 식부구동축(Fig.67) → P.T.O. 케이스(Fig.64). 식부부로 가는 축.

치수의 근거 (mm)
- 부품 이름에 규격이 적힌 것은 그 값: 오일시일 TC30·62·10 / TC25·52·10 / TC20·37·7, 베어링 6206·6205·6004, 스냅링 20·22·25·52·62, 핀 6X35·6.5X30, 기어 이 수.
- 축·조인트·케이스는 규격이 없어 도면의 비율과 실물 사진을 보고 맞췄다. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 축이 놓인 자리는 오일시일(62·52)을 자로 삼아 Fig.21·24·32·35·53의 등각 투영과 옆에서 찍은 사진에서 쟀고, 둘이 맞았다.
  연결관은 지름 64쯤, 왼쪽 축은 연결관 바로 왼쪽의 거의 같은 높이, 오른쪽 축은 연결관보다 55쯤 위에서 나와 뒤로 갈수록 올라간다.

좌표는 이앙기 전체 모형(yr8d.py)과 같다: x 뒤, y 위, z 왼쪽. 양쪽을 제자리에 한 번씩만 만들고 뒤집지 않는다.
"""
import math
import sys

import cadquery as cq
import numpy as np

import shapes as S
from shapes import *  # noqa: F403

JOINT = (0.36, 0.39, 0.44)
CAP = (0.70, 0.72, 0.75)
LIP = (0.24, 0.25, 0.28)


def seal(od, bore, w, x, y, z, out):
    """오일시일 TC: x에서 시작해 w만큼, 바깥(먼지) 쪽이 out(+1 뒤 / -1 앞)을 본다. 안쪽 입술과 스프링까지."""
    R, r = od / 2, bore / 2
    body = [(R - 0.8, 0), (R, 0.8), (R, w), (R - 2.6, w), (R - 2.6, 2.4), (r + 5.4, 2.4), (r + 3.4, w - 1.2), (r + 1.4, w - 0.6), (r + 0.1, w - 3), (r + 1.2, w - 5.2), (r + 1.6, 2.2), (r + 0.1, 0.9), (r + 1.6, 0)]
    face = [(R - 3.4, -0.35), (R - 2.8, 0.2), (r + 6.2, 0.2), (r + 5.6, -0.35)]
    spring = lathe([(r + 3.2, w - 3.2), (r + 4.6, w - 3.2), (r + 4.6, w - 1.8), (r + 3.2, w - 1.8)])
    out_x = lambda w0: (w0.rotate((0, 0, 0), (0, 0, 1), -90) if out < 0 else w0.rotate((0, 0, 0), (0, 0, 1), 90)).translate((x if out < 0 else x + w, y, z))
    return [(out_x(lathe(body)), RUBBER), (out_x(lathe(face)), LIP), (out_x(spring), CAP)]


def pin(d, length, x, y, z, axis, head=1.7):
    """머리가 +쪽에 있고 -쪽으로 들어가는 핀. (x, y, z)는 머리 밑면."""
    w = union(rod(d / 2, -length, 0.1, ch=0.7), rod(d * head / 2, 0, d * 0.42, ch=0.5))
    if axis == "z":
        w = w.rotate((0, 0, 0), (1, 0, 0), 90)
    return w.translate((x, y, z))


def loop(points, r, closed=False):
    """가는 철사 (분할핀, 스냅핀)."""
    path = cq.Workplane("XY").polyline(points)
    return cq.Workplane("YZ", origin=(points[0][0], points[0][1], 0)).circle(r).sweep(path, transition="round")


# ══ 왼쪽: 뒷바퀴로 가는 축 ════════════════════════════════════════
TUBE = 600.0                 # 미션과 뒤차축을 잇는 관(Fig.21)의 높이, z는 0
YL, ZL = TUBE - 9, 73.0
L = (0, YL, ZL)
at = lambda x: (x, YL, ZL)

# ── Fig.32 후방출력 ────────────────────────────────────────────────
put("32-3", (clip(25, 2.8, 5, "x", at(255)), STEEL))
put("32-1", (bevel(19, 26.6, 25, 14, [(18.5, -10, 0)], 12.2, 6, True, "x", at(274)), GEAR))
put("32-5", *bearing(62, 30, 16, "x", at(292)))
put("32-2", (union(rod(11, 252, 258, "x", L, 1), spline(12.5, 1.5, 18, 257, 285, "x", L), rod(15, 284, 301, "x", L), rod(18.5, 300, 322, "x", L, 1.2), rod(15, 321, 354, "x", L, 0.8),
                   lathe([(0, 353), (14.4, 353), (11, 359), (0, 359)], "x", L), spline(11, 1.3, 16, 358, 397, "x", L), rod(9.4, 396, 399, "x", L, 1)).cut(cyl(3.1, (386, YL + 13, ZL - 0), (0, -1, 0), 26)), STEEL))
put("32-5b", *bearing(62, 30, 16, "x", at(330)))
put("32-4", (snap(62.5, 4.2, 9, "x", at(339)), STEEL))
put("32-6", *seal(62, 30, 10, 342, YL, ZL, 1))

# ── Fig.54 후방구동축 ──────────────────────────────────────────────
def sleeve(x0):
    w = lathe([(11.2, x0), (14.6, x0), (16, x0 + 1.4), (16, x0 + 54.6), (14.6, x0 + 56), (11.2, x0 + 56)], "x", L)
    w = w.union(cyl(5, (x0 + 38, YL, ZL + 14), (0, 0, 1), 3.4))
    return w.cut(cyl(3.2, (x0 + 14, YL + 20, ZL), (0, -1, 0), 40)).cut(cyl(2.6, (x0 + 38, YL, ZL + 10), (0, 0, 1), 10))


def nipple(x):
    return lathe([(0, 16), (2.6, 16), (2.6, 18.4), (4, 18.4), (4, 21), (2.4, 21.6), (2.1, 24), (3, 25.4), (2.4, 27.4), (1.2, 28), (0, 28)], "z", (x, YL, ZL))


def cotter(x, y, z):
    """분할핀: 고리와 벌어진 두 다리 (x-z 평면이 아니라 옆으로 꽂힌다)."""
    ring_ = cq.Workplane("XY").circle(2.6).circle(1.2).extrude(1.6).translate((0, 0, -0.8))
    legs = union(*[cyl(0.75, (-2, s * 0.7, 0), (-1, s * 0.09, 0), 13) for s in (-1, 1)])
    return union(ring_, legs).rotate((0, 0, 0), (0, 1, 0), 90).translate((x, y, z))


JF, JB = 372.0, 936.0      # 앞·뒤 조인트의 앞 끝
for key, x0 in (("", JF), ("b", JB)):
    put("54-2" + key, (sleeve(x0), (0.44, 0.47, 0.52)))
    put("54-4" + key, (pin(6, 35, x0 + 14, YL + 16.2, ZL, "y"), ZINC))
    put("54-3" + key, (cotter(x0 + 14, YL - 17.6, ZL + 1), STEEL))
    put("54-5" + key, (nipple(x0 + 38), ZINC))
put("54-1", (union(spline(11, 1.3, 16, 402, 436, "x", L), rod(9.6, 400, 403, "x", L), lathe([(0, 435), (10.4, 435), (10.4, 442), (13, 446), (14, 447), (14, 897), (13, 898), (10.4, 902), (10.4, 924), (0, 924)], "x", L), spline(11, 1.3, 16, 922, 960, "x", L), rod(9.6, 959, 962, "x", L)), STEEL))

# ── Fig.55 후차축입력축 ────────────────────────────────────────────
put("55-8", *seal(62, 30, 10, 1006, YL, ZL, -1))
put("55-6", (snap(62.5, 4.2, 9, "x", at(1016.6)), STEEL))
put("55-7", *bearing(62, 30, 16, "x", at(1027)))
put("55-1", (union(rod(9.4, 964, 967, "x", L, 1), spline(11, 1.3, 16, 966, 998, "x", L), lathe([(0, 997), (11, 997), (14.4, 1003), (15, 1004), (15, 1036), (0, 1036)], "x", L), rod(19, 1035, 1052, "x", L, 1.2), rod(15, 1051, 1071, "x", L),
                   spline(11, 1.3, 16, 1070, 1110, "x", L), rod(9.4, 1109, 1113, "x", L, 1)), STEEL))
put("55-4", *bearing(72, 30, 19, "x", at(1061.5)))
put("55-2", (union(spur(27, 2.45, 1072, 1080, 11, "x", L), ring(18, 11, 1072, 1086, "x", L, 0.8)).cut(ring(27, 21, 1078.4, 1082, "x", L)), GEAR))
put("55-3", (bevel(14, 21, 21, 13, [(15.5, -8.5, 0)], 11, 5, False, "x", at(1095)), GEAR))
put("55-5", (clip(22, 2.6, 5, "x", at(1109)), STEEL))

# ══ 오른쪽: 식부부로 가는 축 ═══════════════════════════════════════
YR, ZR = TUBE + 55, -134.0
R = (0, YR, ZR)
ar = lambda x: (x, YR, ZR)

# ── Fig.35 P.T.O. 출력 ─────────────────────────────────────────────
put("35-3", (clip(20, 2.6, 5, "x", ar(177)), STEEL))
put("35-1", (bevel(20, 23, 23, 12, [(15.5, -9, 0)], 9.8, 5, True, "x", ar(191.4)), GEAR))
put("35-5", *bearing(52, 25, 15, "x", ar(208)))
put("35-2", (union(rod(8.6, 174, 178, "x", R, 1), spline(10, 1.2, 16, 177, 201, "x", R), rod(12.5, 200, 217, "x", R), spline(19.5, 2.6, 22, 217, 236, "x", R), rod(16.5, 235, 264, "x", R, 1), rod(12.5, 263, 299, "x", R, 1.4),
                   rod(10, 298, 348, "x", R, 1.4)).cut(cyl(3.4, (333, YR, ZR + 13), (0, 0, -1), 26)), STEEL))
put("35-5b", *bearing(52, 25, 15, "x", ar(271.6)))
put("35-4", (snap(52.5, 3.8, 8, "x", ar(279.8)), STEEL))
put("35-6", *seal(52, 25, 10, 282, YR, ZR, 1))

# ── Fig.67 식부구동축 (앞) ─────────────────────────────────────────
YC, ZC = TUBE + 122, -150.0       # P.T.O. 케이스로 들어가는 축
P1, P2 = V(392, YR, ZR), V(836, YC, ZC)      # 두 십자 조인트의 가운데

d = (P2 - P1)
SPAN = d.Length
yaw, pitch = math.degrees(math.atan2(-d.z, d.x)), math.degrees(math.atan2(d.y, math.hypot(d.x, d.z)))
lean = lambda w: w.rotate((0, 0, 0), (0, 0, 1), pitch).rotate((0, 0, 0), (0, 1, 0), yaw)      # +x를 두 조인트를 잇는 방향으로
front = yoke(76, 10.1, 15.5).cut(box(-68, -50, -20, 20, 12.4, 20)).cut(box(-68, -50, -20, 20, -20, -12.4)).cut(cyl(3.4, (-59, 0, 20), (0, 0, -1), 40))
put("67-2", (front.translate(P1.toTuple()), JOINT), (caps().translate(P1.toTuple()), CAP), (cross().translate(P1.toTuple()), STEEL),
    (lean(quarter(back(yoke(56, 0, 17)))).translate(P1.toTuple()), JOINT), (lean(quarter(caps())).translate(P1.toTuple()), CAP))
put("67-2b", (lean(ring(15, 11, 54, SPAN - 54, "x")).translate(P1.toTuple()), (0.50, 0.53, 0.58)))
put("67-2c", (lean(quarter(yoke(56, 0, 17))).translate(P2.toTuple()), JOINT), (lean(quarter(caps())).translate(P2.toTuple()), CAP), (cross().translate(P2.toTuple()), STEEL),
    (back(yoke(76, 10.1, 16.5)).translate(P2.toTuple()), JOINT), (caps().translate(P2.toTuple()), CAP))
put("67-1", (pin(6.5, 30, 333, YR, ZR + 12.4, "z"), ZINC))
# 스냅핀: 곧은 다리 하나와 물결 다리 하나
snap_pin = union(cyl(0.8, (0, -9, 0), (0, 1, 0), 24), loop([(1.6, -8), (1.6, 0), (4.6, 4), (1.8, 8.5), (4.2, 13), (2.8, 17), (0, 17.4), (0, 14)], 0.8))
put("67-3", (snap_pin.translate((333, YR - 4, ZR - 15.4)), STEEL))

# ── Fig.64 P.T.O. 케이스의 들어오는 쪽 ─────────────────────────────
C = (0, YC, ZC)
ac = lambda x: (x, YC, ZC)
put("64-28", *seal(37, 20, 7, 921, YC, ZC, -1))
put("64-25", *bearing(42, 20, 12, "x", ac(936)))
gear = union(spur(14, 2.9, 943, 957, 0, "x", C), spline(14.5, 2.2, 14, 956, 968, "x", C)).cut(cyl(8.5, (942, YC, ZC), (1, 0, 0), 30))
put("64-15", (union(rod(8.4, 870, 874, "x", C, 1), spline(10, 1.2, 16, 873, 910, "x", C), rod(10, 909, 944, "x", C), gear), GEAR))
outline = [(72, 30), (72, -24), (46, -56), (-28, -64), (-76, -52), (-88, -20), (-84, 32), (-58, 58), (24, 62), (58, 50)]      # 앞에서 본 (y, z), 들어오는 축에서 잰 자리
face = lambda grow, x0, x1: soft(cq.Workplane("YZ").polyline([(YC - 4 + (y + 4) * grow, ZC - 2 + (z + 2) * grow) for y, z in outline]).close().extrude(x1 - x0).translate((x0, 0, 0)), "|X", 14)
case = union(soft(face(0.9, 938, 1014), "<X", 9), face(1.06, 1010, 1022), cyl(28, (918, YC, ZC), (1, 0, 0), 30), cyl(22, (926, YC - 58, ZC - 16), (1, 0, 0), 30), *[cyl(12, (924, YC + 46, ZC + z), (1, 0, 0), 30) for z in (24, -28)])
BOLTS = [(74, 2), (38, -60), (-36, -66), (-92, 0), (-64, 60), (12, 66)]
for y, z in BOLTS:
    case = case.union(cyl(9.5, (1006, YC + y, ZC + z), (1, 0, 0), 16)).cut(cyl(4.4, (1000, YC + y, ZC + z), (1, 0, 0), 30))
case = case.cut(face(0.8, 948, 1030)).cut(cyl(10.6, (910, YC, ZC), (1, 0, 0), 60)).cut(cyl(18.5, (910, YC, ZC), (1, 0, 0), 19)).cut(cyl(21, (930, YC, ZC), (1, 0, 0), 30))
put("64-3", (case, CAST))
pto_back = lambda: soft(face(0.94, 1022, 1066), ">X", 9)      # 케이스의 뒤 반쪽

# ══ 자리를 알려 주는 케이스 (단순한 모양) ═══════════════════════════
side = lambda pts, z0, z1, f: soft(cq.Workplane("XY").polyline(pts).close().extrude(z1 - z0).translate((0, 0, z0)), "|Z", f)


def flange(x):
    """연결관 양 끝의 판. 왼쪽은 축이 지나가도록 오목하게 파여 있다."""
    w = soft(box(x, x + 13, TUBE - 47, TUBE + 47, -56, 56), "|X", 12).cut(cyl(39, (x - 5, YL, ZL), (1, 0, 0), 30))
    for y in (-33, 33):
        for z in (-42, 40):
            w = w.cut(cyl(5.5, (x - 5, TUBE + y, z), (1, 0, 0), 30))
    return w


joint = union(cyl(32, (346, TUBE, 0), (1, 0, 0), 652), flange(346), flange(985))
mission = union(soft(side([(-150, 590), (-150, 740), (-118, 754), (292, 754), (330, 726), (330, 540), (290, 504), (20, 498), (-100, 524)], -75, 150, 20), "|X", 6),
                side([(-150, 590), (-150, 740), (-118, 754), (170, 754), (206, 726), (206, 560), (170, 512), (20, 498), (-100, 524)], -150, -75, 20),
                soft(box(320, 346, 550, 648, -64, 58), "|X", 14), cyl(38, (290, YL, ZL), (1, 0, 0), 62), cyl(34, (180, YR, ZR), (1, 0, 0), 112), cyl(58, (55, 636, -196), (0, 0, 1), 392))
mission = mission.cut(cyl(31, (240, YL, ZL), (1, 0, 0), 113)).cut(cyl(26, (160, YR, ZR), (1, 0, 0), 137))
hull = [(1026, 640), (1052, 700), (1120, 722), (1190, 700), (1310, 520), (1318, 460), (1290, 392), (1222, 362), (1150, 372), (1092, 440), (1040, 520)]
rear = union(soft(box(998, 1100, 540, 664, -62, 60), "|X", 18), cyl(74, (1118, 610, -110), (0, 0, 1), 220), cyl(42, (1118, 610, -226), (0, 0, 1), 452), cyl(38, (998, YL, ZL), (1, 0, 0), 90), side(hull, 205, 300, 26), side(hull, -300, -205, 26), cyl(24, (1200, 475, -390), (0, 0, 1), 780))
rear = rear.cut(cyl(31, (990, YL, ZL), (1, 0, 0), 46))
put("body", (mission, BODY), (joint, BODY), (rear, BODY), (pto_back(), BODY))

if __name__ == "__main__":
    export(sys.argv[1], big=("body", "64-3"), rough=("54-3", "54-3b", "67-3"), move=(lambda x: x + np.interp(x, *S.SHORT)) if S.N == 6 else None)
