"""이앙기 앞차축 3D 모형을 만든다 (src/assets/models/front-axle.glb.gz).

실행:  python -m venv v && v/bin/pip install cadquery pygltflib && v/bin/python scripts/models/front_axle.py <나올 파일.glb>
줄이기: npx @gltf-transform/cli meshopt <나온 파일> front-axle.glb  →  gzip -9n -c front-axle.glb > src/assets/models/front-axle.glb.gz

치수의 근거 (mm)
- 부품 이름에 규격이 적힌 것은 그 값: 베어링 6007·6204·6206·6207·5205·51102, 부시 50X25·55X25,
  오일시일 40X62X14, O링 65·80·135, 스냅링 45·52·62·72, 칼러 57X61X195, 볼트 M8·M10·M12, 전륜 650X95, 기어 이 수.
- 주물(너클아암·기어케이스·기어박스·베어링케이스)은 규격이 없어, 도면의 등각 투영에서 규격 부품의 크기를 자로 삼아 쟀다.
  실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.

좌표: 왼쪽 다리 기준. y 위, z 바깥(바퀴 쪽), x 뒤. 원점은 다리 기둥 중심선과 기어박스 윗면이 만나는 곳.
오른쪽 다리는 화면에서 z를 뒤집어 그린다.
"""
import math
import sys

import cadquery as cq

from shapes import *  # noqa: F403

# 높이 기준선
AXLE_Y = -205.0      # 바퀴 축 중심
TUBE_Y = 111.0       # 안쪽 관 중심 (위 베벨기어가 만나는 높이)
CASE_TOP = 172.0     # 기어케이스 윗면
R1, R2 = 22.75, 61.75  # 아래 베벨기어 14T / 38T 피치 반지름 (모듈 3.25)

# ── Fig.47 전차축케이스 ────────────────────────────────────────────
FLANGE_HOLES = [(-60.5, 24.5), (-46.5, 40.5), (25, 40), (48.6, 25.3)]   # (x, z) M12 네 곳
PIN = (-12, 45)
ARM_TOP = 13.0

# 2 기어케이스조합: 세운 관 + 안쪽으로 뻗은 관
case = lathe([(0, -48), (25, -48), (25, 30), (30, 30), (30, 74), (34, 82), (38, 92), (38, 140), (35, 150), (35, CASE_TOP), (0, CASE_TOP)])
top = cq.Workplane("XZ").rect(80, 80).extrude(-18).edges("|Y").fillet(9).translate((0, CASE_TOP - 18, 0))
tube = cyl(40, (0, TUBE_Y, 0), (0, 0, -1), 231)
inner = cq.Workplane("XY").rect(106, 106).extrude(14).edges("|Z").fillet(13).translate((0, TUBE_Y, -231))
saddle = cq.Workplane("XZ").slot2D(85, 30).extrude(-56).translate((0, TUBE_Y, -94))
lug = soft(box(30, 62, TUBE_Y - 22, TUBE_Y - 4, -10, 14), "|Y", 5)
case = union(case, top, tube, inner, saddle, lug)
case = soft(case, cq.selectors.BoxSelector((-45, TUBE_Y - 45, -60), (45, TUBE_Y + 45, -20)), 5)
case = case.cut(lathe([(0, -49), (18, -49), (18, 72), (31, 80), (31, CASE_TOP - 5), (33.6, CASE_TOP - 5), (33.6, CASE_TOP + 1), (0, CASE_TOP + 1)]))
case = case.cut(cyl(31, (0, TUBE_Y, 0), (0, 0, -1), 226)).cut(cyl(40.5, (0, TUBE_Y, -226), (0, 0, -1), 10))
for sx in (-1, 1):
    for sz in (-1, 1):
        case = case.cut(cyl(3.6, (30 * sx, CASE_TOP + 1, 30 * sz), (0, -1, 0), 17))
        case = case.cut(cyl(5.5, (40 * sx, TUBE_Y + 40 * sz, -232), (0, 0, 1), 20))
    case = case.cut(cyl(5, (26.5 * sx, TUBE_Y + 57, -94), (0, -1, 0), 22))
put("47-2", (case, CAST))

# 1 기어케이스커버: 스프링이 들어가는 연마한 기둥
cover = lathe([(0, CASE_TOP - 5), (33, CASE_TOP - 5), (33, CASE_TOP), (36, CASE_TOP), (36, CASE_TOP + 12), (30, CASE_TOP + 16), (27.5, CASE_TOP + 17), (27.5, 285), (25.5, 288), (0, 288)])
cover = cover.union(cq.Workplane("XZ").rect(80, 80).extrude(-9).edges("|Y").fillet(9).translate((0, CASE_TOP, 0)))
for s in (-1, 1):
    cover = cover.union(soft(box(s * 22 - 4, s * 22 + 4, CASE_TOP, CASE_TOP + 16, -38, -14), "|Z", 2))
cover = cover.cut(rod(22.5, CASE_TOP - 6, 276)).cut(cyl(5.2, (0, 289, 0), (0, -1, 0), 16))
for sx in (-1, 1):
    cover = cover.cut(cyl(3, (17 * sx, 289, 0), (0, -1, 0), 8))
    for sz in (-1, 1):
        cover = cover.cut(cyl(4.4, (30 * sx, CASE_TOP + 20, 30 * sz), (0, -1, 0), 22))
put("47-1", (cover, STEEL))
put("47-11", *[(rod(3, 280, 292, "y", (17 * s, 0, 0), 0.6), STEEL) for s in (-1, 1)])
put("47-23", *[(bolt(8, 25, 12, 17, at=(30 * a, CASE_TOP + 9, 30 * b)), ZINC) for a in (-1, 1) for b in (-1, 1)])
put("47-16", (oring(67, 3.1, "y", (0, CASE_TOP - 3, 0)), RUBBER))
put("47-17", (oring(82, 3.1, "z", (0, TUBE_Y, -229.5)), RUBBER))
put("47-12", (rod(4, -240, -224, "z", (-34, TUBE_Y + 46, 0), 0.6), STEEL))
put("47-21", *[(bolt(10, 35, 14, 0, (0, 0, -1), (40 * a, TUBE_Y + 40 * b, -217)), ZINC) for a in (-1, 1) for b in (-1, 1)])

# 5 너클아암: 레버가 달린 바닥판 + 기둥 + 위쪽 고리
outline = [(-150, 40), (-146, 57), (-123, 57.5), (-13, 58), (32, 52), (56, 36), (62, 24), (56, 14), (40, 15), (26, 28), (7, 30), (-28, 30), (-52, 17), (-68, 14), (-80, 22), (-86, 33), (-120, 34), (-140, 31)]
arm = union(plate(outline, 0, ARM_TOP, 6), cyl(13, (-137, 0, 45), (0, 1, 0), ARM_TOP))
# 기둥은 위에서 고리 쪽으로 굽는다: 옆에서 본 (z, y) 윤곽을 x로 밀어낸다
side = (cq.Workplane("ZY").moveTo(43, ARM_TOP - 1).lineTo(59, ARM_TOP - 1).lineTo(59, 200).threePointArc((52, 216), (36, 222)).lineTo(18, 222)
        .lineTo(18, 194).lineTo(34, 194).threePointArc((40.4, 191.4), (43, 185)).close().extrude(33).translate((6, 0, 0)))
col = soft(side, "|Y", 4)
for x0, z0 in ((-8, 55.5), (0, 55.5)):
    col = col.cut(soft(box(x0, x0 + 4.6, ARM_TOP + 5, 196, z0, 62), "|X", 2))
rib = soft(box(4, 12, ARM_TOP - 1, 192, 43, 51), "|Y", 2)
head = lathe([(26, 186), (36.5, 186), (36.5, 206), (33.5, 209), (33.5, 219), (37.7, 222), (37.7, 231), (26, 231)])
arm = union(arm, col, rib, head)
arm = arm.cut(rod(30, 185, 232)).cut(ring(33.3, 0.1, 224, 232)).cut(ring(33.3, 0.1, 185, 193))
for x, z in FLANGE_HOLES:
    arm = arm.cut(cyl(6.4, (x, ARM_TOP + 1, z), (0, -1, 0), 20))
arm = arm.cut(cyl(6, (-136, ARM_TOP + 1, 46), (0, -1, 0), 20)).cut(cyl(5, (PIN[0], 10, PIN[1]), (0, -1, 0), 12))
arm = arm.cut(box(-160, -121, ARM_TOP - 3, ARM_TOP + 1, 25, 65))
put("47-5", (arm, CAST))
put("47-20", (ring(30, 27.6, 196, 221, ch=0.6), BUSH))
put("47-6", (lathe([(27.8, 225), (33.2, 225), (33.2, 230), (30.5, 233), (28.4, 233)]), RUBBER))
put("47-6b", (lathe([(27.8, 192), (33.2, 192), (33.2, 187), (30.5, 184), (28.4, 184)]), RUBBER))
put("47-24", *[(bolt(12, 35, 17, 25, at=(x, ARM_TOP, z)), ZINC) for x, z in FLANGE_HOLES])
put("47-13", (rod(5, -9, 9, "y", (PIN[0], 0, PIN[1]), 0.8), STEEL))

# 9 프레임조인트, 10 볼트
joint = cq.Workplane("XZ").rect(94, 46).extrude(-11).edges("|Y").fillet(9).translate((0, 304, 0))
joint = joint.union(soft(cq.Workplane("XZ").rect(66, 34).extrude(-17).translate((0, 288, 0)), "|Y", 8))
joint = joint.cut(soft(cq.Workplane("XZ").rect(56, 27).extrude(-18).translate((0, 298, 0)), "|Y", 7))
for sx in (-1, 1):
    for sz in (-1, 1):
        joint = joint.cut(cyl(4.6, (37 * sx, 316, 14 * sz), (0, -1, 0), 14))
    joint = joint.cut(cyl(3, (17 * sx, 299, 0), (0, -1, 0), 12))
joint = joint.cut(cyl(6.4, (0, 299, 0), (0, -1, 0), 12))
put("47-9", (joint, CAST))
put("47-10", (bolt(12, 25, 17, 25, at=(0, 298, 0)), ZINC))

# 3 프론트기어박스: 윗판 + 기둥 + 아래로 벌어진 기어 방
FT = 22.0
top3 = plate([(-70, 11), (-73, 25), (-60, 41), (-44, 53), (-14, 57), (28, 53), (52, 38), (61, 24), (56, 14), (37, 4), (30, -23), (12, -36), (-14, -35), (-34, -17)], -FT, 0, 7)
boss = rod(38, -FT, 0)
neck = lathe([(0, -170), (34, -170), (34, -128), (30, -118), (31, -20), (0, -20)])
bowl = lathe([(0, -34), (40, -34), (60, -24), (72, -6), (73, 38), (0, 38)], "z", (0, AXLE_Y, 0))
rim = lathe([(0, 31), (76, 31), (76, 41), (0, 41)], "z", (0, AXLE_Y, 0))
EARS = [(57 * a, 51 * b) for a in (-1, 1) for b in (-1, 1)]
ears = [cyl(10.5, (x, AXLE_Y + y, 27), (0, 0, 1), 14) for x, y in EARS]
# 바깥 판: 앞쪽 모서리는 곧고 뒤쪽은 비스듬한 두꺼운 테
panel = soft(cq.Workplane("XY").polyline([(-50, -FT + 2), (12, -FT + 2), (60, -152), (-57, -152)]).close().extrude(9).translate((0, 0, 29)), "|Z", 3)
edge = cq.Workplane("XY").polyline([(3, -FT + 2), (13, -FT + 2), (61, -152), (50, -152)]).close().extrude(19).translate((0, 0, 24))
back = cq.Workplane("XY").polyline([(-50, -FT + 2), (-42, -FT + 2), (-49, -152), (-57, -152)]).close().extrude(22).translate((0, 0, 14))
box3 = union(top3, boss, neck, bowl, rim, *ears, panel, edge, back)
box3 = box3.cut(lathe([(0, 16), (47, 16), (62, 12), (67.5, 18), (67.5, 42), (0, 42)], "z", (0, AXLE_Y, 0)))
box3 = box3.cut(lathe([(0, -22), (23.5, -22), (23.5, 17), (0, 17)], "z", (0, AXLE_Y, 0)))
box3 = box3.cut(lathe([(0, 1), (31.5, 1), (31.5, -8), (27.6, -11), (27.6, -36), (26.2, -40), (26.2, -122), (28, -128), (28, -165), (0, -165)]))
for x, z in FLANGE_HOLES:
    box3 = box3.cut(cyl(5.1, (x, 1, z), (0, -1, 0), FT + 4))
box3 = box3.cut(cyl(5, (PIN[0], 1, PIN[1]), (0, -1, 0), 12))
for x, y in EARS:
    box3 = box3.cut(cyl(3.6, (x, AXLE_Y + y, 42), (0, 0, -1), 17))
put("47-3", (box3, CAST))
DRAIN = [((32, AXLE_Y - 40, -30), (0, 0, -1)), ((-32, AXLE_Y - 40, -30), (0, 0, -1)), ((0, -60, -31), (0, 0, -1))]
put("47-14", *[(bolt(8, 12, 12, 17, (-d[0], -d[1], -d[2]), (p[0], p[1], p[2] - 1.6)), ZINC) for p, d in DRAIN])
put("47-15", *[(oring(10.5, 1.9, "z", (p[0], p[1], p[2] - 0.6)), RUBBER) for p, d in DRAIN])
put("47-7", (lathe([(25.2, 0), (31.4, 0), (31.4, 5), (28.5, 9), (25.8, 9)]), RUBBER))
put("47-8", (ring(31, 26, -7.5, -1, ch=1.2), (0.55, 0.57, 0.60)))
put("47-19", (ring(27.6, 25, -36, -11, ch=0.6), BUSH))

# 18 O링, 4 프론트베어링케이스, 22 볼트
put("47-18", (oring(137, 3.6, "z", (0, AXLE_Y, 40)), RUBBER))
cover4 = lathe([(0, 41), (76, 41), (76, 48), (66, 50), (50, 58), (41, 70), (34, 72), (0, 72)], "z", (0, AXLE_Y, 0))
cover4 = cover4.union(lathe([(0, 36), (67, 36), (67, 41.5), (0, 41.5)], "z", (0, AXLE_Y, 0)))
for x, y in EARS:
    cover4 = cover4.union(cyl(10.5, (x, AXLE_Y + y, 41), (0, 0, 1), 10))
cover4 = cover4.cut(lathe([(0, 35), (60, 35), (44, 41), (36, 41), (36, 56), (31, 57), (31, 73), (0, 73)], "z", (0, AXLE_Y, 0)))
for x, y in EARS:
    cover4 = cover4.cut(cyl(4.4, (x, AXLE_Y + y, 40), (0, 0, 1), 20))
put("47-4", (cover4, CAST))
put("47-22", *[(bolt(8, 25, 12, 17, (0, 0, -1), (x, AXLE_Y + y, 51)), ZINC) for x, y in EARS])

# ── Fig.49 전방차동베벨 (안쪽 관) ───────────────────────────────────
RU1, RU2 = 22.5, 28.5   # 위 베벨기어 15T / 19T (모듈 3)
put("49-1", (bevel(15, RU1, RU2, 15, [(17, -14, 0)], 9, 6, False, "z", (0, TUBE_Y, -RU2)), GEAR))
put("49-4", *bearing(62, 30, 16, "z", (0, TUBE_Y, -RU2 - 15)))
put("49-2", (ring(30.6, 28.5, -RU2 - 23 - 172, -RU2 - 23, "z", (0, TUBE_Y, 0), 0.4), STEEL))
put("49-3", (snap(62.5, 4, 9, "z", (0, TUBE_Y, -RU2 - 23 - 175)), STEEL))
shaft = union(rod(9, -300, -RU2 + 6, "z", (0, TUBE_Y, 0), 1), spline(10.5, 1.4, 16, -RU2 - 20, -RU2 + 4, "z", (0, TUBE_Y, 0)))
shaft = shaft.union(spline(13, 1.6, 18, -345, -300, "z", (0, TUBE_Y, 0))).union(rod(10, -372, -345, "z", (0, TUBE_Y, 0), 1))
put("30-2", (shaft, STEEL))

# ── Fig.50 앞구동축·스프링 ─────────────────────────────────────────
put("50-2", (bevel(19, RU2, RU1, 15, [(17.5, -30, 0)], 12.2, 6, True, "y", (0, TUBE_Y + RU1, 0)), GEAR))
put("50-11", *bearing(62, 35, 14, "y", (0, TUBE_Y + RU1 + 15, 0)))
SHAFT_TOP = 183.0
drive = union(rod(11.4, -100, SHAFT_TOP - 100, "y", ch=0.5), spline(12, 1.5, 18, SHAFT_TOP - 104, SHAFT_TOP - 8), rod(7.5, SHAFT_TOP - 9, SHAFT_TOP, ch=1),
              rod(15, -100, -95, ch=0.8), rod(12.5, -124, -100), spline(12, 1.5, 18, -164, -124))
put("50-1", (drive, STEEL))
put("50-9", (snap(46.5, 3.6, 8, "y", (0, 169.5, 0)), STEEL))
put("50-13", (ring(14, 7.6, 173.5, 177, ch=0.5), STEEL), (ring(13, 9, 177, 179.4), RUBBER), (ring(14, 7.6, 179.4, 182.6, ch=0.5), STEEL))
put("50-12", (snap(30.5, 2.2, 5, "y", (0, 171.6, 0), False), STEEL))
hold = lathe([(0, 183), (15.2, 183), (15.2, 171), (18, 171), (18, 184), (21.8, 184), (21.8, 190), (0, 190)])
put("50-4", (hold, STEEL))
put("50-5", (coil(43.5, 5.4, 86, 8.5, 190), SPRING))
put("50-6", (coil(31.5, 3.6, 86, 10.5, 190), (0.36, 0.56, 0.44)))
put("50-7", (coil(23.5, 2.8, 86, 13.5, 190), (0.62, 0.42, 0.40)))
put("50-8", *bearing(52, 25, 20.6, "y", (0, -111.5, 0)))
put("50-10", (snap(52.5, 3.8, 8, "y", (0, -100.8, 0)), STEEL))
put("50-3", (bevel(14, R1, R2, 16, [(16, -18, 0)], 12.2, 6, True, "y", (0, AXLE_Y + R2, 0)), GEAR))

# ── Fig.51 앞차축 (바퀴 축) ────────────────────────────────────────
A = (0, AXLE_Y, 0)
big = bevel(38, R2, R1, 15, [(24, -18, 0), (20, 0, 22)], 17, 9, False, "z", (0, 0, 0))
put("51-2", (big.rotate((0, 0, 0), (0, 1, 0), 180).translate((0, AXLE_Y, R1)), GEAR))
put("51-6", *bearing(47, 20, 14, "z", (0, AXLE_Y, -13)))
put("51-7", *bearing(72, 35, 17, "z", (0, AXLE_Y, 49)))
put("51-5", (snap(72.5, 4.6, 10, "z", (0, AXLE_Y, 38.6)), STEEL))
put("51-4", (snap(36, 2.3, 5, "z", (0, AXLE_Y, 1.2), False), STEEL))
put("51-3", (lathe([(20.2, 58), (30.9, 58), (30.9, 71), (24, 71), (20.2, 68)], "z", A), RUBBER), (ring(31, 28.6, 57.5, 71.5, "z", A, 0.4), STEEL))
hub = lathe([(0, -20), (10, -20), (10, -5), (17.4, -5), (17.4, 57), (20, 58), (20, 74), (30, 78), (64, 78), (64, 90), (46, 90), (43, 87.5), (30, 87.5), (27, 90), (17, 92), (17, 104), (15, 106), (0, 106)], "z", A)
for i in range(6):
    a = math.pi / 3 * i + math.pi / 6
    hub = hub.cut(cyl(5.2, (50 * math.cos(a), AXLE_Y + 50 * math.sin(a), 77), (0, 0, 1), 14))
put("51-1", (union(hub, spline(18.2, 1.8, 20, -3, 36, "z", A)), HUB))

# ── Fig.63 전륜 ────────────────────────────────────────────────────
W0 = 90.0
disc = lathe([(17.5, W0), (62, W0), (62, W0 + 5), (68, W0 + 16), (96, W0 + 16), (96, W0 + 20), (64, W0 + 20), (57, W0 + 5), (17.5, W0 + 5)], "z", A)
for i in range(6):
    a = math.pi / 3 * i + math.pi / 6
    disc = disc.cut(cyl(6.4, (50 * math.cos(a), AXLE_Y + 50 * math.sin(a), W0 - 1), (0, 0, 1), 8))
spokes = []
for i in range(4):
    a = math.pi / 2 * i + math.pi / 4
    d = (math.cos(a), math.sin(a), -0.06)
    spokes.append(cyl(13, (80 * d[0], AXLE_Y + 80 * d[1], W0 + 18), d, 170))
wheel_in = union(disc, *spokes)
rim_o = lathe([(236, W0 - 30), (262, W0 - 30), (270, W0 - 14), (270, W0 + 40), (262, W0 + 56), (236, W0 + 56), (244, W0 + 40), (244, W0 - 14)], "z", A)
lugs = []
for i in range(22):
    q = cq.Workplane("XY").polyline([(258, -34), (300, -24), (325, -9), (325, 9), (300, 24), (258, 34)]).close().extrude(47.5)
    q = q.translate((0, 0, W0 - 34.5 + (47.5 if i % 2 else 0)))
    lugs.append(q.rotate((0, 0, 0), (0, 0, 1), 360 / 22 * i).translate(A).val())
put("63-1", (wheel_in, RIM), (rim_o, TYRE), (cq.Workplane(obj=cq.Compound.makeCompound(lugs)), TYRE))
put("63-2", *[(bolt(12, 25, 17, 0, (0, 0, -1), (50 * math.cos(math.pi / 3 * i + math.pi / 6), AXLE_Y + 50 * math.sin(math.pi / 3 * i + math.pi / 6), W0 + 5)), ZINC) for i in range(6)])

# ── 미션: 자리만 보여 주는 단순한 모양 (Fig.24) ─────────────────────
body = soft(box(-105, 165, TUBE_Y - 120, TUBE_Y + 120, -130, 130), None, 22)
for s in (-1, 1):
    body = body.union(cyl(62, (0, TUBE_Y, 0), (0, 0, s), 150))
    body = body.union(cyl(48, (104, TUBE_Y + 34, 0), (0, 0, s), 142))
put("body", (body, BODY))

if __name__ == "__main__":
    export(sys.argv[1], big=("63-1", "body"), rough=("47-15", "47-16", "47-17", "47-18", "50-5", "50-6", "50-7"))
