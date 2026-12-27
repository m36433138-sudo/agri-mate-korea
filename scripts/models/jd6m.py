"""존디어 트랙터 전체 3D 모형을 만든다 (src/assets/models/jd6m.glb.gz). 6M(6140M)의 겉모습을 바탕으로 한 대만 그리고, 다른 존디어 책도 이 모형의 자리로 찾는다.

실행:  v/bin/python scripts/models/jd6m.py <나올 파일.glb> [pics]   (v는 front_axle.py 머리말의 가상환경)
       pics는 목록에 쓸 작은 그림(src/assets/models/parts/jd6m*.webp)을 찍을 때만 쓴다: 기계 여기저기 흩어진 것(라이트, 웨이트 …)을 한데 모아 놓는다.
줄이기: yr8d.py 머리말과 같다.

근거
- 존디어 부품책은 한 권에 도면이 1,400~1,900장이라 도면마다 조각을 두지 않는다. 책이 나뉜 묶음(src/lib/jdSections.ts) 하나가 모형의 한 덩어리다.
- 자리는 책의 묶음 차례와 농용 트랙터의 일반 배치로 잡았고, 속의 기어·밸브·운전석은 얀마 YT490 모형(yt490.py)의 것을 옮겨 색과 자리를 바꿔 쓴다.
- 실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다. 상표와 로고는 그리지 않는다.

좌표: x 뒤, y 위, z 왼쪽. x = 0은 앞차축, y = 0은 땅.
이름: 묶음 이름 그대로 (ra-axle, cb-glass …). 덮개로 떼어 낼 것은 뒤에 _lid.
"""
import re
import sys

import numpy as np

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


def add(name, *raws):
    made2[name] = made2.get(name, 0) + 1
    key = name if made2[name] == 1 else f"{name}-{made2[name]}"
    mesh2[key] = join(*raws)
    nodes2.append((key, key, None))


def twin(name, *raws):
    add(name, *raws)
    add(name, *[r.flip() for r in raws])


both_ = lambda *raws: [*raws, *[r.flip() for r in raws]]

# ── 바퀴: 노란 휠 ──
fw = [r.move(0, FY, 800) for r in (*tyre(588, 420, 352, 18, 48), *wheel(588, 346, 420, -10, 92, 10, YEL))]
rw = [r.move(RX, RY, 745) for r in (*tyre(812, 540, 482, 21, 56), *wheel(812, 474, 540, 10, 122, 10, YEL))]
twin("ch-fwheel", *fw)
twin("ch-rwheel", *rw)
ww = lambda R, z, x, y: [spin([(90, z), (R, z), (R + 8, z + 10), (R + 8, z + 34), (R - 14, z + 46), (110, z + 46), (90, z + 36), (90, z)], YEL, (x, y, 0), (0, 0, 1), 44), *bolts(circle((x, y, z + 46), R * 0.62, 6), (0, 0, 1), 14, 14, STEEL)]
twin("ch-ww", *ww(300, 790, RX, RY))
bx = [box(-792, -700, 640, 1010, z, z + 58, G if k % 9 in (0, 8) else GD, 10) for k, z in enumerate(np.arange(-300, 300, 66.7))]
add("ch-ww", *bx, box(-705, -560, 700, 760, -300, 300, BLK, 8), *[box(-770, -720, 1010, 1040, z + 12, z + 46, BLK, 6) for z in np.arange(-300, 300, 66.7)])

# ── 앞차축과 판스프링 대신 실린더로 받치는 TLS ──
add("fa-axle", *take("faxle_47", "king_32", "fcase_60", "fcase_49", "fcase_53", "fdiff_38", to=CASTS))
add("fa-shaft", *take("prop_42", "prop_55", to={COAT: BLK}))
add("fa-steer", *take("pst_65", "tierod_36", "pst_71", to={COAT: BLK}))
arm = [side([(120, 560), (120, 640), (640, 700), (960, 706), (990, 660), (960, 616), (600, 600)], 96, 134, GD), side([(120, 560), (120, 640), (640, 700), (960, 706), (990, 660), (960, 616), (600, 600)], -134, -96, GD), box(300, 420, 590, 660, -100, 100, GD, 8), box(700, 790, 630, 690, -100, 100, GD, 8), zd(46, -180, 180, IRON, 966, 660, 24, 5)]
arm += both_(cylinder((-40, 700, 300), (-40, 1010, 268), 46, BLK, 0.55, 0.6), zd(20, 250, 350, STEEL, -40, 700, 14), box(-90, 10, 672, 720, 236, 270, GD, 4))
arm += [spin([(0, 0), (40, 8), (58, 34), (62, 70), (62, 130), (56, 160), (30, 182), (0, 186)], BLK, (180 + k * 150, 900, -300), (0, 1, 0), 26) for k in (0, 1)] + [oil([(180 + k * 150, 890, -300), (150 + k * 60, 820, -280), (-20, 860, -200 + k * 330)], 9, BLK) for k in (0, 1)]
add("fa-tls", *arm)

# ── 뼈대 ──
fr = both_(side([(-560, 800), (-560, 1010), (-250, 1010), (-120, 930), (420, 900), (980, 900), (980, 780), (420, 770), (-60, 772), (-300, 760)], 196, 224, GD), *bolts([(x, y, 224) for x, y in ((-500, 870), (-500, 960), (-360, 880), (-360, 970), (520, 840), (620, 840), (860, 840), (940, 840))], (0, 0, 1), 12, 10))
fr += [box(-590, -556, 760, 1010, -230, 230, GD, 8), box(-540, -300, 950, 990, -200, 200, GD, 6), box(-60, 60, 780, 840, -200, 200, GD, 6), side([(-640, 720), (-640, 800), (-560, 830), (-560, 700)], -60, 60, GD), yd(20, 690, 850, STEEL, -612, 0, 16, 4)]
add("ch-frame", *fr)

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
add("ch-hood_lid", *hd)
add("ch-hood", *take("hoodframe_234", "hoodframe_235", "lock_270"), *both_(side([(905, 1010), (905, 1300), (700, 1270), (450, 1212), (300, 1150), (280, 940), (905, 900)], 356, 364, BLK)))
twin("ch-ffen", *[hull([[(560 * cos(a) * k + dx, FY + 640 * sin(a) * k, z) for z, k, dx in ((560, 0.985, 0), (600, 1.0, 0), (800, 1.012, 0), (985, 1.0, 0), (1005, 0.97, 0))] for a in np.linspace(0.42, 2.72, 16)], lambda i, j: BLK)], sweep(bent([(0, FY + 638, 800), (0, FY + 560, 560), (0, FY + 210, 560)], 60), 18, BLK, 10))

# ── 엔진: 초록 주물, 앞 냉각, 위 배기 후처리, 오른쪽 굴뚝 ──
E_ = {**CASTS, SILVER: (0.62, 0.65, 0.67)}
EN = {k: [tint(r, {**E_, (0.36, 0.38, 0.41): GD}) if k not in ("14", "15", "16", "19", "23", "24") else tint(r, {SILVER: (0.62, 0.65, 0.67)}) for r in v] for k, v in Y.en.items()}
eng = lambda *k: [r for i in k for r in EN[i]]
add("e-block", *eng("1", "7", "8", "9", "10"))
add("e-head", *eng("6", "11", "12", "13"))
add("e-gear", *eng("2", "4", "5"))
add("e-oil", *eng("3", "21", "22"))
add("e-water", *eng("23", "24"))
add("e-fuel", *eng("25", "26", "27", "28", "36"))
add("e-air", *eng("14", "15", "16", "17", "18", "19"))
add("e-elec", *eng("29", "30", "31", "32", "33"))
# 수리 키트: 헤드가스켓과 오일팬 가스켓, 라이너 오링
GK = (0.30, 0.32, 0.35)
gx = [ringed(60, 5, GK, (30 + 40 + 62 + 113 * i + 20, Y.CY + 209, 0), (0, 1, 0), 30, 8) for i in range(4)]
add("e-kit", *gx, *[box(72, 558, Y.CY + 207, Y.CY + 212, s * 124 - 8, s * 124 + 8, GK, 0) for s in (-1, 1)], *[box(x - 6, x + 6, Y.CY + 207, Y.CY + 212, -130, 130, GK, 0) for x in (76, 208, 320, 432, 554)],
    *[box(66, 566, Y.CY - 114, Y.CY - 110, s * 148 - 8, s * 148 + 8, GK, 0) for s in (-1, 1)], *[box(x - 8, x + 8, Y.CY - 114, Y.CY - 110, -150, 150, GK, 0) for x in (72, 560)])
add("ea-cool", *take("radiator_2", "radiator_19", "oilcooler_198"))
add("ea-ac", *take("condenser_325", "condenser_320"))
add("ea-air", *take("aircleaner_20"))
add("ea-cold", *take("starter_E17"), box(210, 330, 900, 980, -236, -170, SILVER, 8), wire([(330, 940, -200), (520, 900, -290), (820, 960, -330), (980, 900, -360)], 7, BLK), plug((980, 900, -360), (1, -0.2, -0.4), 24))
fl = [box(990, 1640, 420, 800, 260, 660, BLK, 30), box(1060, 1560, 800, 850, 300, 620, BLK, 18), yd(54, 850, 880, BLK, 1010 + 70, 600, 22, 6), yd(46, 880, 906, YEL, 1010 + 70, 600, 20, 5), *[skinz([(x, 414), (x, 840)], 250, 666, IRON, 26) for x in (1120, 1480)]]
add("ea-fuel", *fl, *take("fuel_14", "fuel_16", "fuelsys_E16"))
add("ea-throttle", *take("accel_6", "accel_5"))
add("ea-exh", *take("dpf_E7", "scr_E24", "scr_9", "stack_7"), *take("def_17", "def_18", d=(-20, 0, 6)))

# ── 전장 ──
add("el-batt", *take("battery_211", to={COAT: GD}), *take("battery_r203"))
add("el-ecu", *take("ecu_E19", "ecu_E20", "ecu_E21", "ecu_E22", "control_201", "control_202", "control_203", "assist_r187", "assist_r230"))
add("el-wire", *take("harness_205", "harness_207", "harness_208", "harness_209", "harness_210", "harness_212", "outlet_213", "outlet_342", "outlet_343"))
hl = [strip_on(-664, -430, (3.0, 3.1), (4.6, 4.0), LAMP, 7, 8, 4), strip_on(-664, -420, (2.94, 3.02), (3.0, 3.1), BLK, 8, 8, 1), strip_on(-664, -420, (4.6, 4.0), (4.68, 4.08), BLK, 8, 8, 1)]
lamps = [*hl, *[r for r in take("lamp_338")[:2]]]
wl = lambda x, y, z, s: [box(x - 26, x + 26, y - 46, y + 46, z - 62, z + 62, BLK, 12), box(*((x - 34, x - 26) if s < 0 else (x + 26, x + 34)), y - 36, y + 36, z - 52, z + 52, LAMP, 3)]
lamps += [*wl(1150, 2630, 470, -1), *wl(1140, 2630, 320, -1), *wl(2790, 2630, 480, 1), box(1010, 1052, 1500, 1690, 800, 870, AMBER, 14), box(1010, 1052, 1390, 1500, 800, 870, LAMP, 12), bar((1040, 1560, 800), (1050, 1540, 640), 34, 14, BLK), box(2990, 3012, 1420, 1500, 720, 860, RED, 6)]
twin("el-lamp", *lamps)
add("el-lamp", yd(44, 2800, 2900, AMBER, 2640, -470, 24, 14), yd(48, 2770, 2800, BLK, 2640, -470, 24, 4))
gp = [spin([(0, 0), (120, 0), (150, 12), (156, 40), (140, 84), (96, 116), (40, 130), (0, 132)], YEL, (1310, 2850, 0), (0, 1, 0), 38, True), box(1210, 1410, 2800, 2850, -90, 90, BLK, 10), *take("meter_231", "meter_332")]
add("el-gps", *gp)

# ── 미션 ──
add("dt-pq", *take("fhousing_74", "mcase_82", "mcase_84", to=CASTS))
add("dt-range", *take("mcase_81", "mcase_85", to=CASTS))
add("dt-gear", *take("damper_76", "damper_77", "damper_78", "input_79", "input_89", "input_90", "clutch_93", "clutch_95", "reduce_97", "reduce_98", "reduce_99", "reduce_108"))
add("dt-ivt", *take("ihmt_117", "ihmt_92", "ihmt_91"))
add("dt-opt", *take("reverser_m57", "reduce_m78", "reduce_m84"))
add("dt-mfwd", *take("fwd_111", "fwd_114", "fwd_115", "fwd_116"), box(1620, 2090, 430, 480, 0, 200, GD, 14), *bolts([(x, 430, z) for x in (1650, 1850, 2060) for z in (16, 184)], (0, -1, 0), 10, 8))
add("dt-oil", *take("mpipe_118", "mpipe_119", "mpipe_120", "mpipe_196", "mpipe_197", "filter_192", "filter_193"))
add("dt-wire", *take("valves_86", "valves_88", "sensor_227"), sweep(curve([(1330, 800, 300), (1500, 860, 320), (1760, 850, 300), (1960, 880, 260), (2200, 900, 240)], 40), 11, WIRE, 8), *[plug(p, (0, -1, 0), 16) for p in ((1470, 846, 318), (1620, 850, 312), (2090, 880, 246))])

# ── 뒤차축 ──
add("ra-axle", *take("rhousing_127", "final_135", "final_137", to=CASTS))
add("ra-diff", *take("rdiff_124", "rdiff_125", "rdiff_126", "rlock_131"))
add("ra-brake", *take("brake_164", "brake_165", "brake_166"), *take("pedal_167", "pedal_168"))
add("ra-hand", *take("parking_170", "parking_171", "parking_172"))

# ── 유압 ──
add("hy-pump", *take("hydpump_173", "filter_190", to={COAT: BLK, CASE: IRON}), box(1010, 1500, 880, 920, -250, -60, BLK, 14))
SV = 2700
sc = [g for i in range(5) for g in (box(SV, SV + 150, 1080, 1262, -150 + i * 62, -96 + i * 62, VC, 5), yd(13, 1262, 1290, STEEL, SV + 44, -123 + i * 62, 12, 3), xd(20, SV - 60, SV, BLK, 1220, -123 + i * 62, 16, 4))]
sc += [box(SV + 6, SV + 144, 1090, 1250, -166, -150, VC, 3), box(SV + 6, SV + 144, 1090, 1250, 160, 178, VC, 3), side([(2620, 1066), (2860, 1066), (2860, 1080), (2620, 1080)], -166, 178, BLK), *[bar((2640, 960, z), (SV + 10, 1072, z), 14, 40, BLK) for z in (-130, 140)]]
CC = [(0.16, 0.42, 0.72), (0.86, 0.2, 0.14), (0.95, 0.72, 0.08), (0.2, 0.55, 0.24), (0.55, 0.57, 0.6)]
sc += [g for i in range(5) for y in (1118, 1204) for g in (xd(18, SV + 150, SV + 180, STEEL, y, -123 + i * 62, 14, 3), xd(23, SV + 176, SV + 222, STEEL, y, -123 + i * 62, 18, 4), xd(27, SV + 216, SV + 236, CC[i], y, -123 + i * 62, 18, 4))]
add("hy-scv", *sc)
add("hy-mid", box(600, 800, 640, 760, -420, -330, VC, 6), *[yd(18, 760, 830, BLK, 630 + i * 46, -376, 16, 4) for i in range(4)], *[oil([(620 + i * 44, 650, -424), (560, 700 + i * 20, -470), (200, 900 + i * 16, -400), (-300, 900 + i * 18, -290), (-620, 880 + i * 26, -250)], 10, BLK, 40) for i in range(4)], bar((700, 640, -330), (700, 760, -200), 90, 14, BLK))

# ── 뒤작업기 ──
add("ri-lift", *take("liftcase_175", "liftcase_179", "liftcyl_177", "cvalve_180", "cvalve_344", to=CASTS))
add("ri-link", *take("toplink_283", "toplink_187", "lowlink_288", "lowlink_291", "liftlink_284", "liftlink_286", "stabil_290", "stabil_292", to={COAT: BLK, RED: YEL}))
add("ri-pto", *take("ptoout_103", "ptoclutch_80", "ptoclutch_100", "ptogear_102", "ptogear_107", to={COAT: BLK}))
add("ri-bar", *take("drawbar_295", "drawbar_297", to={COAT: GD}))
rl = both_(side([(2770, 380), (2770, 860), (2830, 860), (2830, 380)], 66, 92, BLK), *[zd(9, 90, 98, STEEL, 2800, y, 10) for y in range(420, 850, 50)])
add("ri-hitch", *rl, box(2790, 2960, 640, 760, -64, 64, BLK, 10), side([(2920, 590), (3020, 590), (3020, 620), (2950, 630), (2950, 790), (3020, 800), (3020, 830), (2920, 830)], -52, 52, BLK), yd(20, 570, 880, STEEL, 2990, 0, 16, 5), ringed(26, 6, STEEL, (2990, 906, 0), (0, 0, 1), 18, 6))
tb = [box(2560, 2680, 1140, 1240, 190, 300, VC, 6), *[yd(17, 1240, 1290, BLK, x, 246, 16, 4) for x in (2590, 2646)], *[xd(24, 2850 + k * 0, 2912, c, 1010, 250 + k * 70, 18, 4) for k, c in enumerate(((0.86, 0.16, 0.12), (0.95, 0.72, 0.08)))], box(2832, 2852, 960, 1060, 210, 360, BLK, 4), *[oil([(2680, 1180, 220 + k * 50), (2770, 1160, 260 + k * 40), (2830, 1010, 250 + k * 70)], 9, BLK, 26) for k in (0, 1)], drum(92, 0, 460, BLK, (1720, 470, -470), (1, 0, 0), 30, 24), *[ringed(94, 6, STEEL, (x, 470, -470), (1, 0, 0), 30, 6) for x in (1820, 2080)], oil([(2180, 500, -470), (2400, 760, -300), (2560, 1130, 180)], 9, BLK, 30)]
add("ri-tbr", *tb)

# ── 앞작업기 ──
fh = both_(side([(-650, 700), (-650, 860), (-700, 900), (-1180, 560), (-1290, 520), (-1300, 450), (-1220, 440), (-760, 660)], 290, 330, BLK), drum(44, -30, 30, STEEL, (-1262, 482, 310), (0, 0, 1), 20, 6), cylinder((-900, 640, 240), (-660, 1010, 200), 40, BLK, 0.55, 0.6), side([(-560, 700), (-560, 1040), (-700, 1040), (-760, 880), (-740, 690)], 168, 196, GD))
fh += [zd(38, -330, 330, GD, -690, 760, 24, 6), rod((-690, 1000, 0), (-1120, 900, 0), 18, STEEL, 12), sweep([(-760, 984, 0), (-1010, 926, 0)], 27, BLK, 16), box(-1150, -1060, 870, 940, -40, 40, BLK, 8)]
add("fi-hitch", *fh)
add("fi-pto", box(-880, -640, 560, 720, -130, 130, GD, 22), xd(70, -910, -880, GD, 640, 0, 28, 6), xd(26, -1010, -910, SILVER, 640, 0, 18, 4), *[bar((-1005, 640 + 26 * cos(t), 26 * sin(t)), (-920, 640 + 26 * cos(t), 26 * sin(t)), 9, 8, SILVER, (0, cos(t), sin(t))) for t in np.arange(6) * pi / 3], *bolts(circle((-882, 640, 0), 104, 8, "x"), (-1, 0, 0), 11, 9), xd(22, -640, -40, STEEL, 660, 0, 16, 3), skinz([(-1010, 760), (-890, 760), (-880, 740)], -110, 110, BLK, 6))
lb = both_(side([(330, 660), (330, 900), (470, 1010), (560, 1240), (600, 1560), (760, 1560), (770, 1400), (720, 1120), (830, 930), (830, 660)], 470, 500, GD), box(420, 560, 900, 1040, 226, 470, GD, 8), *bolts([(x, y, 500) for x, y in ((380, 720), (380, 860), (760, 720), (760, 880), (640, 1300), (700, 1480))], (0, 0, 1), 14, 11))
lb += [box(600, 760, 1180, 1330, -590, -500, BLK, 10), *[drum(22, 0, 56, CC[i], (632 + (i % 2) * 90, 1220 + (i // 2) * 72, -590), (0, 0, -1), 18, 5) for i in range(4)], bar((680, 1340, -545), (560, 1460, -545), 24, 14, BLK), *[oil([(630 + k * 40, 1180, -540), (660, 1000 - k * 20, -500), (700, 780, -420)], 10, BLK, 24) for k in range(3)]]
add("fi-load", *lb)

# ── 공구함 · 발판 ──
st = [g for y in (840, 610, 380) for g in tread(900, 1220, y, 690, 880)]
st = [tint(r, {CASE: BLK, SILVER: IRON}) for r in st]
add("ch-tool", box(1250, 1560, 880, 1010, 640, 830, BLK, 14), box(1240, 1570, 1010, 1026, 634, 836, BLK, 6), drum(12, 0, 30, STEEL, (1405, 960, 830), (0, 0, 1), 10, 3), side([(3010, 900), (3016, 900), (3016, 1010), (3010, 1010)], 460, 640, (0.90, 0.905, 0.90)))
add("cb-frame", *st, side([(880, 340), (880, 1000), (910, 1000), (910, 340)], 668, 690, BLK), side([(1206, 340), (1226, 340), (1256, 700), (1256, 960), (1230, 960), (1206, 640)], 640, 880, BLK), *take("cabframe_302", "cabframe_303", "cabframe_304", "cabframe_305", "seal_310", "seal_312", "seal_314", to={COAT: BLK}))

# ── 캐빈 겉 ──
add("cb-glass_lid", *take("cabdoor_306", "cabglass_307", "cabglass_308"))
add("cb-wash", *take("washer_319"), *[sweep([(1000, 1700, 60), (985, 1960, 200), (1010, 2150, 330)], 8, BLK, 8)])
twin("cb-mirror", *take("mirror_316")[:1], box(1014, 1056, 1840, 1980, 806, 984, BLK, 18), box(1056, 1062, 1856, 1966, 822, 968, LAMP, 2))
add("cb-mirror", *take("mirror_317", "audio_318"), box(1650, 1730, 1250, 1400, 330, 420, BLK, 10))
R0 = [(1010, 2650, 500), (1060, 2745, 585), (1300, 2806, 640), (1700, 2836, 652), (2200, 2836, 650), (2620, 2806, 636), (2800, 2760, 596), (2850, 2670, 530)]
rr = []
for x, y, w in R0:
    half = [(x, 2590, w * 0.985), (x, 2590 + (y - 2590) * 0.45, w), (x, 2590 + (y - 2590) * 0.80, w * 0.95), (x, y - 8, w * 0.80), (x, y, w * 0.45), (x, y + 4, 0)]
    rr.append(half + [(a, b, -c) for a, b, c in half[-2::-1]])
add("cb-roof_lid", hull(rr, lambda i, j: G), loft([rr[0], [tuple(np.array(p) + (16, 0, 0)) for p in rr[0]]], G), loft([[tuple(np.array(p) - (16, 0, 0)) for p in rr[-1]], rr[-1]], G), flat([(1000, -500), (1000, 500), (1060, 580), (1300, 634), (2620, 630), (2800, 590), (2856, 524), (2856, -524), (2800, -590), (2620, -630), (1300, -634), (1060, -580)], 2574, 2592, BLK))
add("cb-trim", *take("trim_240", "trim_241", "seal_313"))
add("cb-ac", *take("aircon_321", "aircon_322", "aircon_323", "duct_324"))
add("cb-seat", *take("seat_248", "seat_251", to={CLOTH: (0.24, 0.235, 0.225)}))
twin("cb-decal", strip_on(120, 420, (3.02, 3.02), (3.75, 3.75), YEL, 5, 8, 2), strip_on(560, 820, (3.02, 3.02), (3.5, 3.5), YEL, 5, 6, 2))
twin("cb-frame_lid", *take("rfender_242")[:1])
mesh2["cb-frame_lid"], mesh2["cb-frame_lid-2"] = (tint(mesh2[k], SHELL) for k in ("cb-frame_lid", "cb-frame_lid-2"))
add("cb-frame_lid", *take("rfender_243", to={COAT: BLK}))
add("cb-rops", *both_(sweep(bent([(2330, 1240, 470), (2330, 2520, 470), (2330, 2560, 0)], 90), 34, BLK, 14)))

# ── 운전 ──
add("os-cons", *take("dash_238", "dash_239", "meter_230", "switch_216"))
add("fa-steer", *take("steer_64", "steer_62", "steer_63", "pstvalve_67", "pstvalve_68"))
add("os-pedal", *take("pedal_169", "accel_6"), *[planar([(-32, 0), (32, 0), (30, 80), (-30, 80)], (1210, 1086, z), (0, 0, 1), (-0.5, 0.86, 0), 10, BLK) for z in (120, 200)])
add("os-shift", *take("shift_271", "shift_272", "shift_274", "ptolever_275", "ptolever_276", "ptolever_277"))
add("os-hyd", *take("armrest_250", "armrest_253", "scvlever_280", "scvlever_281", "switch_214", "switch_219"))

# ── 필터 일람: 책 맨 뒤의 필터만 모은 그림. 모형에서는 그 칸을 열었을 때만 땅 위에 늘어놓는다 ──
K = (0.86, 0.84, 0.78)
pleat = lambda x, z, r, h, c=K, top=(0.2, 0.55, 0.24): [spin([(r * 0.5, 0), (r, 0), (r, 14), (r * 0.94, 16)], top, (x, 0, z), (0, 1, 0), 30), yd(r * 0.93, 14, h - 14, c, x, z, 40), *[yd(5, 14, h - 14, (0.74, 0.70, 0.60), x + r * 0.93 * cos(t), z + r * 0.93 * sin(t), 5) for t in np.arange(26) * pi / 13], yd(r, h - 16, h, top, x, z, 30, 4)]
can = lambda x, z, r, h, c: [yd(r, 0, h, c, x, z, 32, 10), yd(r * 1.03, h - 40, h - 14, BLK, x, z, 32, 3), yd(r * 0.5, h, h + 16, STEEL, x, z, 20, 3)]
flat_ = lambda x, z, w, d, h: [box(x, x + w, 0, h, z, z + d, BLK, 6), *[box(x + 12 + i * (w - 24) / 12, x + 14 + (i + 0.6) * (w - 24) / 12, h, h + 5, z + 14, z + d - 14, K, 0) for i in range(12)]]
add("ov", *[r.move(700, -30, 0) for r in (*pleat(0, -640, 150, 420), *pleat(330, -640, 92, 380, (0.9, 0.9, 0.86), (0.86, 0.45, 0.1)), *can(620, -660, 78, 250, G), *can(840, -660, 66, 210, YEL), *can(60, -240, 82, 330, BLK), *can(280, -240, 60, 190, (0.86, 0.88, 0.9)), *flat_(430, -330, 330, 210, 60), *flat_(840, -330, 240, 170, 46), *pleat(140, 130, 60, 200, K, (0.16, 0.42, 0.72)), *pleat(330, 130, 60, 230, K, (0.86, 0.2, 0.14)), *can(520, 130, 50, 150, G))])
PG = (0.90, 0.905, 0.90)
leaf = lambda s: loft([[(1980 + s * x, 24 + y - t, z) for x, y, t in ((0, 26, 0), (60, 44, 0), (190, 34, 0), (250, 12, 0), (250, 12, 10), (190, 12, 22), (60, 12, 22), (0, 12, 14))] for z in ((-190, 160) if s > 0 else (160, -190))], PG)
add("ov-index", leaf(1), leaf(-1), box(1722, 2238, 0, 12, -200, 170, G, 4), *[box(1980 + s * (40 + (i % 2) * 14), 1980 + s * 210, 60 - abs(i - 3) * 0, 62, -150 + i * 44, -138 + i * 44, GREY, 0) for s in (-1, 1) for i in range(7)])


def pictures():
    """목록 그림용: 흩어진 묶음을 한데 모은 모양으로 바꾸고, 부위 그림 몇 개(s-…)를 따로 만든다."""
    own = {}
    for shape, name, _ in nodes2:
        own.setdefault(re.sub(r"(_lid)?(-\d+)?$", "", name), []).append(mesh2[shape])
    to = lambda r, x=0, y=0, z=0, k=1.0: Raw((r.p - [(r.p[:, i].max() + r.p[:, i].min()) / 2 for i in range(3)]) * k + (x, y, z), r.n, r.c, r.t)
    m = lambda *rs: join(*rs)
    lamp = m(*wl(0, 0, 0, -1))
    beacon = m(yd(44, 0, 100, AMBER, 0, 0, 24, 14), yd(50, -30, 0, BLK, 0, 0, 24, 4))
    turn_ = m(box(-21, 21, 55, 245, -35, 35, AMBER, 14), box(-21, 21, -55, 55, -35, 35, LAMP, 12), box(18, 60, -70, 260, -42, 42, BLK, 12))
    head = m(loft([[(x, y * k, z * k) for y, z in ((-60, -150), (40, -160), (95, -60), (80, 150), (-40, 165))] for x, k in ((0, 1.0), (60, 1.04))], BLK), loft([[(x, y * k, z * k) for y, z in ((-60, -150), (40, -160), (95, -60), (80, 150), (-40, 165))] for x, k in ((-14, 0.80), (0, 0.9))], LAMP), *[xd(34, -30, -12, SILVER, 0, z, 22, 6) for z in (-70, 40)])
    lamps_ = [to(head, 0, 0, 130), to(lamp, 0, 20, -170), to(beacon, 0, 190, -170), to(turn_, 0, 40, -330)]
    pick = lambda name, *i: [own[name][k] for k in i]
    scr = m(*take("meter_231", "meter_332"))
    mirror = own["cb-mirror"][0]
    wiper = m(rod((0, 0, 0), (0, 330, 60), 9, BLK), bar((-10, 130, -120), (-10, 560, 160), 16, 26, BLK), xd(34, 0, 60, BLK, 0, 0, 22, 6))
    paint_ = m(yd(80, 0, 170, G, 0, 0, 34, 4), yd(84, 160, 172, STEEL, 0, 0, 34, 3), yd(66, 172, 176, GREY, 0, 0, 30, 2), sweep([(0, 150, -84), (0, 260, -50), (0, 262, 50), (0, 150, 84)], 4, STEEL, 8))
    sheet_ = m(box(-6, 0, 0, 260, -190, 190, PG, 0), box(-9, -6, 170, 210, -160, 160, YEL, 0), box(-9, -6, 110, 140, -160, 60, G, 0), loft([[(x, 30 + y, z) for y, z in ((0, -150), (0, -60), (72, -105))] for x in (-9, -6)], AMBER), box(-9, -6, 40, 92, -30, 150, BLK, 0))
    alt = m(*eng("30"))
    bottle = m(box(-70, 70, -120, 90, -95, 95, PG, 26), yd(34, 90, 130, BLUE, 0, 0, 24, 5), yd(20, -90, -40, BLK, 60, -90, 16, 3), wire([(0, 60, 95), (0, 160, 150), (0, 200, 260)], 7, BLK))
    radio = m(box(0, 150, -40, 40, -120, 120, BLK, 6), box(-8, 0, -34, 34, -116, 116, COAT, 3), box(-11, -8, -12, 26, -50, 60, (0.16, 0.34, 0.42), 0), *[xd(15, -26, -8, STEEL, 0, z, 20, 4) for z in (-92, 92)])
    lever = lambda c, x, z: m(box(x - 60, x + 60, 0, 14, z - 34, z + 34, BLK, 6), rod((x, 10, z), (x + 26, 230, z), 9, STEEL, 12), drum(24, 0, 66, c, (x + 24, 222, z), (0.12, 1, 0), 20, 14))
    levers = [lever(c, 0, z) for c, z in ((BLK, 120), (YEL, 0), (RED, -120))]
    new = {
        "el-lamp": lamps_,
        "el-gps": [to(m(*gp[:2]), 0, 150, 210), to(scr, 0, 0, -110)],
        "el-ecu": [to(m(*take("ecu_E19")), 0, 0, 0, 1.0), to(m(*take("control_201")), 40, -40, -260, 1.3)],
        "ch-ww": [to(own["ch-ww"][0], 0, 0, 420, 0.62), to(own["ch-ww"][2], 0, 0, -160)],
        "ch-tool": [to(m(box(1250, 1560, 880, 1010, 640, 830, BLK, 14), box(1240, 1570, 1010, 1026, 634, 836, BLK, 6), drum(12, 0, 30, STEEL, (1405, 960, 830), (0, 0, 1), 10, 3)), 0, 0, 0), to(m(box(0, 6, 0, 130, -110, 110, PG, 0), box(-3, 0, 30, 100, -80, 80, GREY, 0)), 0, 180, 0)],
        "cb-wash": [to(bottle, 0, 0, 0), to(wiper, 0, 40, 330)],
        "cb-mirror": [to(mirror, 0, 0, 0), to(radio, 0, -10, -260)],
        "cb-decal": [to(paint_, 0, 0, 260), to(sheet_, 0, 10, -40)],
        "os-shift": levers,
        "ra-brake": [to(m(*take("brake_164")), 0, 0, 0), to(m(*take("pedal_167", "pedal_168")), -80, 330, 0, 0.8)],
        "ea-fuel": [to(m(*fl), 0, 0, 0), to(m(*take("fuelsys_E16")), -620, 60, 60, 1.6)],
        "ea-exh": own["ea-exh"],
        "e-gear": [to(m(*eng("2")), 0, 0, 60), to(m(*eng("4")), -170, 0, 60), to(m(*eng("5")), -420, 0, 60)],
        "s-el": [to(m(*take("battery_211", to={COAT: GD})), 0, 0, 0), to(alt, -60, 40, -420, 1.3), *[r.move(-20, 330, -150) for r in lamps_[:3]], to(m(*gp[:2]), 0, 340, 330)],
        "s-fi": [*own["fi-hitch"], *own["fi-pto"]],
        "s-hy": [to(m(*sc), 0, 0, 0), to(m(*take("hydpump_173", to={CASE: IRON})), -520, -60, 60, 1.2)],
        "s-cb": [r for k in ("cb-frame", "cb-glass", "cb-roof", "cb-mirror") for r in own[k]],
        "s-ov": own["ov"],
        "s-os": [to(m(*own["os-cons"], *take("steer_64", "steer_62")), 0, 0, 0), to(m(*levers), 250, -330, -470, 1.5), to(m(*take("armrest_250", "scvlever_280", "switch_214")), 300, 160, -470, 1.1)],
        "dt-gear": [to(m(*take("damper_76", "damper_77", "damper_78")), -330, 0, 60), to(m(*take("input_79", "input_89", "input_90", "clutch_93", "clutch_95", "reduce_97", "reduce_98", "reduce_99", "reduce_108")), 130, 0, -60)],
    }
    own.update(new)
    return {k: join(*v) for k, v in own.items()}, [(k, k, None) for k in own]


if __name__ == "__main__":
    export(sys.argv[1], *(pictures() if "pics" in sys.argv else (mesh2, nodes2)))
