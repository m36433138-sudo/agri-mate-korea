"""이앙기 구동축(하부 축과 시일) 3D 모형을 만든다 (src/assets/models/shafts.glb.gz, 6조용은 shafts6.glb.gz).

실행:  v/bin/python scripts/models/shafts.py <나올 파일.glb> [6]   (v는 front_axle.py 머리말의 가상환경, 줄이는 방법도 같다. 6을 주면 가운데가 짧은 YR6D)

왼쪽과 오른쪽이 서로 다른 축이다
- 왼쪽: 미션 뒤 왼쪽 아래(Fig.32) → 후방구동축(Fig.54) → 뒤차축 케이스(Fig.55). 뒷바퀴로 가는 축.
- 오른쪽: 미션 뒤 오른쪽(Fig.35) → 앞 식부구동축(Fig.67) → P.T.O. 케이스(Fig.64). 식부부로 가는 축.

치수의 근거 (mm)
- 부품 이름에 규격이 적힌 것은 그 값: 오일시일 TC30·62·10 / TC25·52·10 / TC20·37·7, 베어링 6206·6205·6004, 스냅링 20·22·25·52·62, 핀 6X35·6.5X30, 기어 이 수.
- 축·조인트·케이스는 규격이 없어 도면의 비율과 실물 사진을 보고 맞췄다. 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- 축의 단은 도면마다 그 안의 베어링·시일 자리를 자로 삼아 쟀다. 시일 자리 지름(30·25·20)과 그 길이(베어링 + 스냅링 + 시일)가 규격과 맞는다.
- 축이 놓인 자리는 Fig.21·24·35·53·67의 등각 투영과 시일 사진(카메라 자리를 되짚어서)에서 쟀다.
  연결관은 지름 76쯤이고 양 끝 판 사이가 664, 왼쪽 축은 연결관과 같은 높이로 바로 왼쪽(84), 오른쪽 축은 연결관보다 69 위·139 오른쪽에서
  판보다 59 앞에 나와 뒤로 갈수록 88 올라간다.

좌표는 이앙기 전체 모형(yr8d.py)과 같다: x 뒤, y 위, z 왼쪽. 양쪽을 제자리에 한 번씩만 만들고 뒤집지 않는다.
"""
import math
import sys

import cadquery as cq
import numpy as np

import cases as CS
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
TUBE, REAR, YL, ZL = CS.TUBE, CS.REAR, CS.YL, CS.ZL
L = (0, YL, ZL)
at = lambda x: (x, YL, ZL)

# ── Fig.32 후방출력 ────────────────────────────────────────────────
put("32-3", (clip(25, 2.8, 5, "x", at(245)), STEEL))
put("32-1", (bevel(19, 26.6, 25, 14, [(18.5, -8, 0)], 12.2, 6, True, "x", at(262)), GEAR))
put("32-5", *bearing(62, 30, 16, "x", at(278)))
put("32-2", (union(rod(11, 242, 248, "x", L, 1), spline(12.5, 1.5, 18, 247, 271, "x", L), rod(15, 270, 287, "x", L), rod(17.3, 286, 316.6, "x", L, 1.2), rod(15, 316, 348.5, "x", L, 0.8),
                   lathe([(0, 348), (14.2, 348), (12.6, 351), (11.9, 358), (10.3, 373), (0, 373)], "x", L), spline(11.8, 1.5, 16, 360, 406, "x", L), rod(10.2, 405, 408, "x", L, 1)), STEEL))
put("32-5b", *bearing(62, 30, 16, "x", at(324.6)))
put("32-4", (snap(62.5, 4.2, 9, "x", at(333)), STEEL))
put("32-6", *seal(62, 30, 10, 335.4, YL, ZL, 1))

# ── Fig.54 후방구동축 ──────────────────────────────────────────────
MID = 28.0      # 조인트는 길이 56: 핀과 니플이 둘 다 가운데에 90도로 있고, 핀은 두 축 끝 사이로 지나간다


def sleeve(x0):
    w = lathe([(11.4, x0), (16, x0), (17.5, x0 + 1.5), (17.5, x0 + 54.5), (16, x0 + 56), (11.4, x0 + 56)], "x", L)
    w = w.cut(spline(12, 1.5, 16, x0 - 1, x0 + 57, "x", L))
    return w.cut(cyl(3.2, (x0 + MID, YL + 20, ZL), (0, -1, 0), 40)).cut(cyl(2.6, (x0 + MID, YL, ZL + 10), (0, 0, 1), 10))


def nipple(x):
    return lathe([(0, 15), (2.6, 15), (2.6, 17.6), (4.2, 17.6), (4.2, 20.4), (2.6, 21), (2.3, 24), (3.2, 25.4), (2.6, 27.4), (1.2, 28), (0, 28)], "z", (x, YL, ZL))


def cotter(x, y, z):
    """분할핀: 고리와 벌어진 두 다리 (x-z 평면이 아니라 옆으로 꽂힌다)."""
    ring_ = cq.Workplane("XY").circle(2.6).circle(1.2).extrude(1.6).translate((0, 0, -0.8))
    legs = union(*[cyl(0.75, (-2, s * 0.7, 0), (-1, s * 0.09, 0), 13) for s in (-1, 1)])
    return union(ring_, legs).rotate((0, 0, 0), (0, 1, 0), 90).translate((x, y, z))


JF, JB = 383.5, 922.5      # 앞·뒤 조인트의 앞 끝
for key, x0 in (("", JF), ("b", JB)):
    put("54-2" + key, (sleeve(x0), (0.44, 0.47, 0.52)))
    put("54-4" + key, (pin(6, 35, x0 + MID, YL + 16.8, ZL, "y"), ZINC))
    put("54-3" + key, (cotter(x0 + MID, YL - 17.9, ZL + 1), STEEL))
    put("54-5" + key, (nipple(x0 + MID), ZINC))
put("54-1", (union(rod(9.6, 415, 418, "x", L), spline(11, 1.6, 16, 417, 443, "x", L), rod(9.3, 442, 469, "x", L), rod(11.7, 468, 888, "x", L, 1), rod(9.3, 887, 920, "x", L), spline(11, 1.6, 16, 919, 944, "x", L), rod(9.6, 943, 947, "x", L)), STEEL))

# ── Fig.55 후차축입력축 ────────────────────────────────────────────
put("55-8", *seal(62, 30, 10, REAR + 0.6, YL, ZL, -1))
put("55-6", (snap(62.5, 4.2, 9, "x", at(REAR + 11.2)), STEEL))
put("55-7", *bearing(62, 30, 16, "x", at(REAR + 21.4)))
put("55-1", (union(rod(10.2, 954, 957, "x", L, 1), spline(11.8, 1.5, 16, 956, 988, "x", L), lathe([(0, 974), (10.4, 974), (11.9, 988), (11.9, 1000), (12.6, 1002), (14.2, 1004), (0, 1004)], "x", L), rod(15, 1003.4, 1040, "x", L, 0.8), rod(17.7, 1039.4, 1063.6, "x", L, 1.2), rod(15, 1063, 1083, "x", L),
                   spline(11, 1.3, 16, 1082, 1114, "x", L), rod(9.4, 1113, 1117, "x", L, 1)), STEEL))
put("55-4", *bearing(72, 30, 19, "x", at(1073)))
put("55-2", (union(spur(27, 2.45, 1083, 1090, 11, "x", L), ring(18, 11, 1083, 1091.5, "x", L, 0.8)).cut(ring(27, 21, 1088.6, 1092, "x", L)), GEAR))
put("55-3", (bevel(14, 21, 21, 13, [(15.5, -7.6, 0)], 11, 5, False, "x", at(1099.4)), GEAR))
put("55-5", (clip(22, 2.6, 5, "x", at(1113)), STEEL))

# ══ 오른쪽: 식부부로 가는 축 ═══════════════════════════════════════
YR, ZR = CS.YR, CS.ZR
R = (0, YR, ZR)
ar = lambda x: (x, YR, ZR)

# ── Fig.35 P.T.O. 출력 ─────────────────────────────────────────────
put("35-3", (clip(20, 2.6, 5, "x", ar(204.6)), STEEL))
put("35-1", (bevel(20, 23, 23, 12, [(15.5, -6, 0)], 9.8, 5, True, "x", ar(216)), GEAR))
put("35-5", *bearing(52, 25, 15, "x", ar(230)))
put("35-2", (union(rod(8.6, 202, 206, "x", R, 1), spline(10, 1.2, 16, 205, 223, "x", R), rod(12.5, 222.4, 238.6, "x", R), spline(18, 2.4, 22, 238, 258.6, "x", R), rod(12.5, 258, 288.6, "x", R, 0.8),
                   rod(10.4, 288, 300, "x", R, 1), lathe([(0, 299.6), (9, 299.6), (8.2, 301.4), (8.2, 343.4), (7.2, 344.4), (0, 344.4)], "x", R)).cut(cyl(3.4, (330, YR, ZR + 13), (0, 0, -1), 26)), STEEL))
put("35-5b", *bearing(52, 25, 15, "x", ar(266.4)))
put("35-4", (snap(52.5, 3.8, 8, "x", ar(274.4)), STEEL))
put("35-6", *seal(52, 25, 10, 276.6, YR, ZR, 1))

# ── Fig.67 식부구동축 (앞) ─────────────────────────────────────────
YC, ZC, XC = CS.YC, CS.ZC, CS.XC  # P.T.O. 케이스로 들어가는 축과 그 시일의 바깥 면
P1, P2 = V(388.5, YR, ZR), V(857.5, YC, ZC)      # 두 십자 조인트의 가운데

d = (P2 - P1)
SPAN = d.Length
yaw, pitch = math.degrees(math.atan2(-d.z, d.x)), math.degrees(math.atan2(d.y, math.hypot(d.x, d.z)))
lean = lambda w: w.rotate((0, 0, 0), (0, 0, 1), pitch).rotate((0, 0, 0), (0, 1, 0), yaw)      # +x를 두 조인트를 잇는 방향으로
# 앞 자루는 두 단(끝이 가늘다)이고 핀은 가는 쪽에, 뒤 자루는 핀 없이 케이스의 축에 물린다
front = union(yoke(65, 0, 13.8), rod(15.8, -55.4, -40, "x", ch=1)).cut(cyl(8.4, (-66, 0, 0), (1, 0, 0), 41)).cut(cyl(3.4, (-58.5, 0, 20), (0, 0, -1), 40))
rear_yoke = yoke(51, 8.8, 16.4)
put("67-2", (front.translate(P1.toTuple()), JOINT), (caps().translate(P1.toTuple()), CAP), (cross().translate(P1.toTuple()), STEEL),
    (lean(quarter(back(yoke(56, 0, 16)))).translate(P1.toTuple()), JOINT), (lean(quarter(caps())).translate(P1.toTuple()), CAP))
put("67-2b", (lean(ring(13.2, 9.6, 54, SPAN - 54, "x")).translate(P1.toTuple()), (0.50, 0.53, 0.58)))
put("67-2c", (lean(quarter(yoke(56, 0, 16))).translate(P2.toTuple()), JOINT), (lean(quarter(caps())).translate(P2.toTuple()), CAP), (cross().translate(P2.toTuple()), STEEL),
    (back(rear_yoke).translate(P2.toTuple()), JOINT), (caps().translate(P2.toTuple()), CAP))
put("67-1", (pin(6.5, 30, 330, YR, ZR + 13.8, "z"), ZINC))
# 스냅핀: 곧은 다리 하나와 물결 다리 하나
snap_pin = union(cyl(0.8, (0, -9, 0), (0, 1, 0), 24), loop([(1.6, -8), (1.6, 0), (4.6, 4), (1.8, 8.5), (4.2, 13), (2.8, 17), (0, 17.4), (0, 14)], 0.8))
put("67-3", (snap_pin.translate((330, YR - 4, ZR - 15)), STEEL))

# ── Fig.64 P.T.O. 케이스의 들어오는 쪽 ─────────────────────────────
C = (0, YC, ZC)
ac = lambda x: (x, YC, ZC)
put("64-28", *seal(37, 20, 7, XC, YC, ZC, -1))
put("64-25", *bearing(42, 20, 12, "x", ac(XC + 14.5)))
gear = union(spur(14, 2.9, XC + 21.5, XC + 35.5, 0, "x", C), spline(14.5, 2.2, 14, XC + 34.5, XC + 46.5, "x", C)).cut(cyl(8.5, (XC + 20.5, YC, ZC), (1, 0, 0), 30))
put("64-15", (union(rod(7.2, 877, 880, "x", C, 0.8), spline(8.6, 1.1, 16, 879, 913, "x", C), rod(8.2, 912, 915, "x", C), rod(10, 914, XC + 22, "x", C, 0.8), gear), GEAR))
face = CS.pto_face
K = XC - 921                      # 케이스 윤곽의 앞뒤 자리
case = union(soft(face(0.9, 938 + K, 1014 + K), "<X", 9), face(1.06, 1010 + K, 1022 + K), cyl(28, (918 + K, YC, ZC), (1, 0, 0), 30), cyl(22, (926 + K, YC - 58, ZC - 16), (1, 0, 0), 30), *[cyl(12, (924 + K, YC + 46, ZC + z), (1, 0, 0), 30) for z in (24, -28)])
for y, z in CS.PTO_BOLTS:
    case = case.union(cyl(9.5, (1006 + K, YC + y, ZC + z), (1, 0, 0), 16)).cut(cyl(4.4, (1000 + K, YC + y, ZC + z), (1, 0, 0), 30))
case = case.cut(face(0.8, 948 + K, 1030 + K)).cut(cyl(10.6, (910 + K, YC, ZC), (1, 0, 0), 60)).cut(cyl(18.5, (910 + K, YC, ZC), (1, 0, 0), 19)).cut(cyl(21, (928 + K, YC, ZC), (1, 0, 0), 30))
put("64-3", (case, CAST))

# ══ 자리를 알려 주는 케이스 (cases.py: 사진과 도면으로 맞춘 겉모양) ══
put("body", *CS.mission(), *CS.hst(), *CS.pump(), *CS.valve(), *CS.steer(), *CS.tube(), *CS.liftcyl(), *CS.rear(), *CS.pto_back(), *CS.axle_stub(215), *CS.axle_stub(-163))

if __name__ == "__main__":
    export(sys.argv[1], big=("body", "64-3"), rough=("54-3", "54-3b", "67-3"), move=(lambda x: x + np.interp(x, *S.SHORT)) if S.N == 6 else None)
