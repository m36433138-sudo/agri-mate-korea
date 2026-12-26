"""콤바인 예취부 전체 3D 모형을 만든다 (6조 YH6115 · YH6140, 7조 YH7115 · YH7140, 5조 YH5101 · YH570, 4조 YH470, 앞선 계열 6조 AW6114 · 7조 AW7114 · 5조 AW573 · 4조 AW465 · AW473, src/assets/models/yh6115.glb.gz · yh6140 · yh7115 · yh5101 · yh470 · aw6114 · aw7114 · aw573 · aw465).

실행:  v/bin/python scripts/models/yh6115.py <나올 파일.glb> [6140 | 7 | 5101 | 470 | 6114 | 7114 | 573 | 465]   (v는 front_axle.py 머리말의 가상환경. 뒤에 6140을 붙이면 YH6140, 7은 7조, 5101은 5조, 470은 4조)
줄이기: yr8d.py 머리말과 같다.

근거
- 부품책 0CNP6-M05021(YH6115 · YH7115 본체)의 그림 Fig.14~126 · 207 · 208. 여러 부품이 같이 나오는 그림(48~58, 61, 65, 69, 78~84, 113)에서 자리를 재고,
  6조 예취 프레임(Fig.57) · T자(Fig.19의 4번) · 일자(Fig.19의 3번)는 실물 사진을 보고 비율로 맞췄다. 겉모습과 색은 새 기계 사진.
  실물을 잰 값이 아니므로 치수를 찾는 데 쓰면 안 된다.
- YH6140은 분해한 실물 사진을 YH6115와 나란히 놓고 견줬다. 배치는 같고, T자(2번축케이스B)의 목이 넓고 각지며 뒤 구멍 테두리가 각지고,
  끌어모음 구동케이스(YH6115 Fig.87)가 따로 없다. 스타휠은 두 기종 다 흰 플라스틱, 돌기 벨트와 덮개는 검정.
- 앞에서 본 순서: 분초판 7개(큰 것 1·3·5·7, 작은 것 2·4·6) → 픽업케이스 6개(양 끝 하나씩, 가운데 둘씩 두 벌) → 그 사이 골 3개.
- 7조(YH7115 · YH7140, 두 기종의 T자가 같은 부품이라 모형도 하나)는 부품책의 7조 그림(29 · 33 · 43 · 52 · 58 · 66 · 70 · 74~77 · 79 · 81 · 83 · 85 · 86 · 90~94 · 99~114)과 두 기종의 실물 사진(떼어 낸 T자 6장, 앞모습, 픽업을 떼어 낸 속, 예취 프레임)으로 그렸다.
  6조와 같은 비율로 놓고 재면 T자 목을 기준으로 왼쪽으로 190, 오른쪽으로 65 넓다. 분초판 8개(큰 것 1·3·5·6·8) → 픽업케이스 7개(좌우 짝 둘, 혼자 하나, 짝 하나),
  좌우 케이스 · 투입케이스 · 일자는 6조와 같은 부품이라 모양은 그대로 두고 자리만 옮긴다(aside). 끌어모음 구동은 체인케이스 대신 곧은 기둥이다.
- 5조(YH5101 책 0CNP6-M07371 Fig.15~83 · 164 · 165, YH570은 부품이 거의 같아 모형도 하나)와 4조(YH470, 책 0CNP6-M03672의 수량 칸 A · C)는 사진이 없어 부품책 그림만 보고 그렸다. 두 책의 부품번호가 6조 · 7조 책과 66~74% 같다.
  5조는 횡축(Fig.33)의 케이스 차례가 7조의 오른쪽 다섯 줄과 같고, 4조는 6조에서 한 벌이 빠졌다. T자는 양 끝 테두리의 귀가 셋이고 5조만 위 구멍이 하나 더 있으며, 일자는 각진 관에 팔이 둘 달렸다.
  4조에는 끌어모음 구동과 가운데 하부 · 상부반송이 없다.
- AW573(5조) · AW465(4조, AW473도 거의 같다)는 책 0CNP5-M34400의 Fig.16~107을 보고 5조 · 4조 모형을 바탕으로 그렸다. 픽업은 뒤에서 보아 5조 L · RC · LC · CR · R, 4조 LL · R · L · RR 차례이고,
  스타휠과 돌기 벨트, 그 받침이 한 도면이며, 구동케이스는 5조가 T자 · 좌 · 우로, 4조가 가로로 긴 하단케이스 하나(Fig.21)로 나뉜다. 도면에 같이 나오는 것은 한 이름으로 묶었다(ALIAS).
- 분초판은 6조 · 7조 사진의 잎 모양 껍데기 그대로다. 픽업 덮개의 회색 걸쇠판은 몇 장에만 있다(LATCHED).
- 구동: 뒤쪽 투입케이스(18)에서 일자·T자(19)를 지나 앞으로 내려와, T자 앞에서 왼쪽(20)·오른쪽(24)으로 갈라진다.

좌표: x 뒤, y 위, z 왼쪽. 원점은 프레임 가로대 바로 아래 땅.
이름: 묶음 이름 그대로이고, 같은 묶음에 여러 개면 뒤에 -2, -3을 붙인다 (src/lib/combine3d.ts의 묶음과 같아야 한다).
"""
import math
import sys

import cadquery as cq
import numpy as np

from kit import SILVER as SILVERED, loft
from kit import CASE, CHAIN, GREY, PLATE, IRON, DARK, STEEL, BLADE, TINE, RUBBER, GOLD, LAMP, AMBER, RED, REDD, WHITE, BLACK, FRAME, around, disc, flange, gon, hexbolt, loop, pill, sheet, slab, sprocket
from soup import *  # noqa: F403

OPT = set(sys.argv[2:])
OLD = bool(OPT & {"573", "465"})                       # AW573 · AW465 (책 0CNP5-M34400): 자리는 5조 · 4조와 같고 구동케이스와 스타휠의 나뉨, 덮개가 다르다
AW = OLD or bool(OPT & {"6114", "7114"})               # AW6114 · AW7114 (책 0CNP5-M77403): 배치는 YH6115 · YH7115와 같고 덮개와 옆 커버, 등, 7조의 오른쪽 상부반송이 다르다
NEW, SEVEN = "6140" in OPT, bool(OPT & {"7", "7114"})
R5, R4 = bool(OPT & {"5", "5101", "570", "573"}), bool(OPT & {"4", "470", "465"})      # 5조(YH5101 · YH570), 4조(YH470)
SLIM = R5 or R4
LATCH = (0.68, 0.70, 0.71)
PICK = WHITE if AW else RED                            # 픽업케이스 덮개

# 7조가 6조보다 넓은 만큼 (왼쪽, 오른쪽). T자(Fig.29)를 6조 것(Fig.19)과 같은 비율로 놓고 쟀다: 목을 기준으로 왼쪽 팔이 훨씬 길다
WL, WR = (190.0, 65.0) if SEVEN else (-145.0, -224.0) if R5 else (-192.0, -430.0) if R4 else (0.0, 0.0)
if SEVEN:                                              # 분초간 8개: 큰 것 1·3·5·6·8, 작은 것 2·4·7. 큰 것 5와 6 사이가 혼자 있는 한 줄
    TUBES, BIG, SMALL = [1165.0, 853.0, 541.0, 229.0, -83.0, -417.0, -729.0, -1041.0], (0, 2, 4, 5, 7), (1, 3, 6)
    CASES = {"pickl": [1060], "pickr": [-936], "pickc": [641, 441, 17, -183, -517]}
    GAPS, ONE = [853.0, 229.0, -729.0], -250.0         # 두 줄씩 들어오는 골 셋, 한 줄 자리의 스타휠
elif R5:                                               # 5조: 7조의 오른쪽 다섯 줄과 같은 차례(횡축 Fig.33의 케이스 34 · 35 · 34 · 34 · 35). 큰 것 1·3·4·6, 작은 것 2·5
    TUBES, BIG, SMALL = [831.0, 519.0, 207.0, -127.0, -439.0, -751.0], (0, 2, 3, 5), (1, 4)
    CASES = {"pickl": [725], "pickr": [-646], "pickc": [307, 107, -227]}
    GAPS, ONE = [519.0, -439.0], 40.0
elif R4:                                               # 4조: 6조에서 한 벌이 빠진 모양. 횡축 관 셋이 모두 5조의 긴 관(1E9570-13021)이라 줄 사이가 조금 넓다
    TUBES, BIG, SMALL = [783.0, 451.0, 119.0, -213.0, -545.0], (0, 2, 4), (1, 3)
    CASES = {"pickl": [678], "pickr": [-440], "pickc": [219, 19]}
    GAPS = [451.0, -213.0]
else:
    PITCH = 325.0
    TUBES, BIG, SMALL = [PITCH * (3 - i) for i in range(7)], (0, 2, 4, 6), (1, 3, 5)   # 분초간 1~7 (왼쪽부터)
    CASES = {"pickl": [870], "pickr": [-870], "pickc": [425, 225, -225, -425]}
    GAPS = [650.0, 0.0, -650.0]                        # 벼가 들어오는 골
if OLD:                                                # 뒤에서 보아 5조 L · RC · LC · CR · R, 4조 LL · R · L · RR (Fig.30~33): 왼쪽 케이스 도면이 둘, 오른쪽 케이스 도면이 둘을 그린다
    CASES = {"pickl": [678, 19], "pickr": [219, -440]} if R4 else {"pickl": [725, 107], "pickr": [307, -646], "pickc": [-227]}
# 책에서 한 도면에 같이 나오는 것 (빈 이름은 그 기계에 없는 것)
ALIAS = {"rdivider": "divider", "pickcase": "pickshaft", "auxdrive": "input", "vertdrive": "tcase", "lowguide": "lowl", "vertguide": "vert", "framer": "starr", "framel": "starl", "framecl": "starcl", "framecr": "starcr",
         **({"rcase": "lcase", "crankr": "crankl", "guidec": "", "holdguide": ""} if R4 else {})} if OLD else {}
LEAN, FOOT = 60.0, (-560.0, 200.0)                     # 픽업케이스가 누운 각도와 아래 끝
SLOPE, BORE = 28.0, (140.0, 210.0)                     # 일자·T자가 올라가는 각도와 앞쪽 가로축 가운데
TOP = 1200.0                                           # 픽업케이스를 따라 잰 인기횡축 자리

mesh, nodes, made = {}, [], {}


def put(unit, *raws):
    unit = ALIAS.get(unit, unit)
    if not unit:
        return
    r = join(*raws)
    made[unit] = made.get(unit, 0) + 1
    name = unit if made[unit] == 1 else f"{unit}-{made[unit]}"
    mesh[name] = r
    nodes.append((name, name, None))


wide = lambda s: WL if s > 0 else WR                    # s쪽(+면 왼쪽)이 6조보다 밖으로 나간 만큼


def aside(s, *rs):
    """6조 자리에 그린 것을 7조에서는 s쪽 밖으로 옮긴다 (좌우 케이스처럼 모양이 같은 것)."""
    return [join(*rs).move(0, 0, wide(s) * (1 if s > 0 else -1))] if SEVEN or SLIM else list(rs)


def lean(*rs):
    """x = 픽업케이스를 따라 위로, y = 앞으로, z = 왼쪽인 것을 제자리로."""
    return join(*rs).turn((0, 0, 1), LEAN).move(*FOOT)


def deck(*rs):
    """x = 일자를 따라 뒤로, y = 거기에 수직으로 위, z = 왼쪽인 것을 제자리로."""
    return join(*rs).turn((0, 0, 1), SLOPE).move(*BORE)


def L(s, n, z=0.0):
    a = math.radians(LEAN)
    return np.array([FOOT[0] + s * math.cos(a) - n * math.sin(a), FOOT[1] + s * math.sin(a) + n * math.cos(a), z])


def Q(u, n, z=0.0):
    a = math.radians(SLOPE)
    return np.array([BORE[0] + u * math.cos(a) - n * math.sin(a), BORE[1] + u * math.sin(a) + n * math.cos(a), z])


def wheel_star(r, tip, t, color, teeth=12):
    """스타휠: 날이 한쪽으로 살짝 굽은 고무 바퀴 (가운데는 뚫려 허브가 보인다)."""
    pts = []
    for i in range(teeth):
        a = 2 * math.pi * i / teeth
        s = 2 * math.pi / teeth
        for k, q in ((-0.36, r), (-0.16, r + (tip - r) * 0.55), (0.02, tip), (0.16, tip - 4), (0.22, r + (tip - r) * 0.5), (0.36, r)):
            pts.append((q * math.cos(a + s * k), q * math.sin(a + s * k)))
    return slab(pts, 0, t, color)


# ══ 예취 프레임 (Fig.57): 가로대, 분초간 7개, 픽업 받침, 옆판 ══════════════════
YB, YF = 172.0, 88.0
fr = [bar((0, YB, 992 + WL), (0, YB, -992 - WR), 62, 62, FRAME), bar((-44, YB - 30, 960 + WL), (-44, YB - 30, -960 - WR), 46, 8, FRAME), bar((34, YB + 10, 960 + WL), (34, YB + 10, -960 - WR), 8, 60, FRAME)]
for i, z in enumerate(TUBES):
    end = -700 if i in BIG else -735
    fr += [tube([(8, YB, z), (-70, YB, z), (-262, YF, z), (end, YF, z)], 21, FRAME, 60, 14), disc(27, -16, 16, FRAME, (-22, YB, z), (1, 0, 0), 14)]
    fr.append(slab([(-300, YF - 4), (-210, YF + 20), (-150, YF - 28)], z - 4, z + 4, FRAME, "z"))
    if i in BIG:                                      # 픽업케이스를 받치는 T자 받침
        x = -545
        side = ({0: (-150, 20), 5: (-150, 20), 7: (-20, 150)} if SEVEN else {0: (-150, 20), 3: (-150, 20), 5: (-20, 150)} if R5 else {0: (-150, 20), 4: (-20, 150)} if R4 else {0: (-150, 20), 6: (-20, 150)}).get(i, (-165, 165))
        fr += [disc(17, YF, YF + 100, FRAME, (x, 0, z), n=12), bar((x, YF + 112, z + side[0]), (x, YF + 112, z + side[1]), 52, 40, FRAME)]
        fr += [bar((x, YF + 40, z), (x, YF + 98, z + s * 90), 10, 26, FRAME, (1, 0, 0)) for s in (-1, 1) if side[0] < s * 60 < side[1]]
        fr += [hexbolt((x - 6, YF + 132, z + k), (0, 1, 0), 9, 8) for k in (side[0] + 26, side[1] - 26)]
    else:                                             # 작은 분초판 받침과 벼를 세우는 막대
        fr += [bar((-640, YF, z), (-640, YF + 70, z), 26, 8, FRAME, (0, 0, 1)), sweep([(-560, YF + 14, z), (-500, YF + 210, z)], 6, FRAME, 8)]
    if i in ((2, 4, 5) if SEVEN else (2, 3) if R5 else (2,) if R4 else (2, 4)):                                   # 끌어모음프레임이 붙는 판
        fr.append(slab([(-250, YF + 6), (-250, YF + 120), (-205, YF + 165), (-160, YF + 120), (-140, YF + 40)], z - 5, z + 5, FRAME, "z"))
for s in (1, -1):
    z = s * (985 + wide(s))
    fr += [slab([(-110, YB - 56), (-130, YB + 40), (60, YB + 62), (150, YB + 40), (170, YB - 20), (90, YB - 70)], z - 5, z + 5, FRAME, "z"), bar((-690, YF - 24, s * (952 + wide(s))), (-120, YF + 6, s * (952 + wide(s))), 60, 8, FRAME)]
    fr += [hexbolt((x, y, z + s * 5), (0, 0, s), 10, 9) for x, y in ((-60, YB + 26), (60, YB + 34), (120, YB))]
put("frame", *fr)

# ══ 분초판 (Fig.65 · 67) ═════════════════════════════════════════════
def nose(z, tip, back, high, w, r=0.9):
    """앞 끝은 뾰족하고 뒤로 갈수록 솟으며 넓어지는 잎 모양의 얇은 껍데기 (실물 사진 6조 · 7조). 뒤 끝은 모서리가 둥글게 잘려 있다."""
    # (앞뒤 0~1, 등 높이 0~1, 반폭 0~1, 가장자리가 처진 깊이, 두께)
    rows = [(0, 0, .05, 3, 8), (.10, .03, .12, 7, 12), (.24, .10, .22, 13, 11), (.38, .19, .37, 20, 9), (.52, .315, .57, 27, 8), (.65, .455, .79, 32, 8), (.76, .60, .94, 34, 8), (.85, .73, 1, 32, 8), (.92, .84, .97, 28, 8), (.97, .93, .88, 24, 8), (1, .985, .74, 18, 8), (1.004, .99, .68, 16, 1)]
    u, g = [-1, -.86, -.62, -.32, 0, .32, .62, .86, 1], []
    for x, hi, h, drop, t in rows:
        px, py = tip[0] + (back - tip[0]) * x, tip[1] + (high - tip[1]) * hi
        up = [(px, py - drop * abs(k) ** 2.4, z - w * h * k * r / .9) for k in u]
        g.append(up + [(q[0] + t * .5, q[1] - t, q[2] * 1.0) for q in up[::-1]] + [up[0]])
    return surf(np.array(g), lambda i, j: WHITE)


def fin(z, tip, back, high, far):
    """잎 아래의 세로 판(볼트 구멍)과 분초간에 꽂히는 흰 관."""
    at = lambda x, k: (tip[0] + (back - tip[0]) * x, tip[1] + (high - tip[1]) * k)
    return [slab([at(.05, .0), at(.24, .075), at(.38, .165), at(.52, .285), (at(.50, 0)[0], YF + 26), (at(.44, 0)[0], YF - 24), (at(.30, 0)[0], YF - 40)], z - 5, z + 5, WHITE, "z"), tube([(at(.47, 0)[0], YF - 2, z), (far, YF, z)], 24, WHITE, 60, 14)]


big = lambda z: join(nose(z, (-1120, 48), -596, 400, 78), *fin(z, (-1120, 48), -596, 400, -690))
small = lambda z: join(nose(z, (-1035, 44), -650, 235, 40), *fin(z, (-1035, 44), -650, 235, -735)[:1])
slot = lambda z: bar((-752, 247, z), (-694, 300, z), 24, 9, BLACK)      # 큰 분초판 뒤쪽의 긴 구멍
wire = lambda z: [sweep(curve([(-690, 150, z), (-600, 330, z + s * 20), (-430, 470, z + s * 46), (-250, 520, z + s * 60)], 14), 5, STEEL, 7) for s in (1, -1)]
# 7조: 한 줄 자리 오른쪽 분초간에 세모 판과 벼를 미는 막대 (Fig.66의 10 · 12)
LONE = TUBES[5] if SEVEN else TUBES[3]                   # 한 줄 자리의 오른쪽 분초간
one = [slab([(-690, YF + 26), (-600, YF + 200), (-545, YF + 60)], LONE + 34, LONE + 40, FRAME, "z"), sweep(curve([(-600, YF + 120, LONE + 40), (-470, YF + 170, LONE + 96), (-300, YF + 150, LONE + 74)], 12), 5, STEEL, 7)] if SEVEN or R5 else []
put("divider", *[big(TUBES[i]) for i in BIG[:-1]], *[slot(TUBES[i]) for i in BIG[:-1]], *[small(TUBES[i]) for i in SMALL], *[w for i in SMALL for w in wire(TUBES[i])],
    *[bar((-690, YF, TUBES[i]), (-640, YF, TUBES[i]), 34, 60, FRAME) for i in BIG[:-1]], *one)
put("rdivider", big(TUBES[-1]), slot(TUBES[-1]), bar((-700, YF, TUBES[-1]), (-560, YF + 6, TUBES[-1]), 56, 60, FRAME), slab([(-560, YF + 40), (-520, YF + 120), (-430, YF + 92), (-250, YF + 60), (-250, YF + 20)], -1010 - WR, -1002 - WR, FRAME, "z"))

# ══ 픽업케이스 (Fig.48~53) ═══════════════════════════════════════════
def cover(z, inner):
    """아래가 둥근 빨간 덮개(위쪽에 회색 걸쇠판)와 뒤의 검은 틀. inner는 골이 있는 쪽."""
    out, w, g = [], 97.0, []
    for s, h in [(-62, 0.30), (-52, 0.62), (-30, 0.86), (10, 1.0)] + [(x, 1.0) for x in (300, 700, 1010)] + [(1130, 1.0)]:
        row = []
        for t, n in ((-1, 0), (-1, 26), (-0.93, 38), (-0.72, 43), (0, 46), (0.72, 43), (0.93, 38), (1, 26), (1, 0)):
            row.append((s, n * (1 if h == 1 else 0.6 + 0.4 * h), t * w * h))
        g.append(row)
    g = np.array(g)
    out.append(lean(surf(g, lambda i, j: PICK).move(0, 0, z)))
    out.append(lean(*([block(900, 966, 44, 50, z - 62, z + 62, LATCH), block(916, 950, 50, 54, z - 40, z + 40, GREY), block(926, 940, 54, 57, z - 16, z + 16, DARK)] if z in LATCHED and not AW else [block(880, 990, 43, 47.5, z - 66, z + 66, LATCH if AW else REDD)]), disc(26, 45, 52, LATCH if AW else REDD, (40, 0, z), (0, 1, 0), 16)))
    out.append(lean(block(-30, 1120, -8, 6, z - 82, z + 82, BLACK), block(0, 1130, -52, -8, z - inner * 80 - 6, z - inner * 80 + 6, FRAME), block(1000, 1140, -80, -8, z - 60, z + 60, FRAME)))
    out.append(lean(disc(52, -46, -8, DARK, (900, 0, z), (0, 1, 0), 18), disc(46, -46, -8, DARK, (30, 0, z), (0, 1, 0), 18), slab(gon((30, z), 74, 14), -50, -44, FRAME)))
    return out


LATCHED = (1060, 641, 17, -517) if SEVEN else (725, 307, -227) if R5 else (678, 219) if R4 else (870, 425, -225)       # 회색 걸쇠판이 있는 덮개 (실물 사진: 앞에서 보아 7조는 2·4·6·7, 6조는 3·5·6번째)
INNER = {1060: -1, 641: 1, 441: -1, 17: 1, -183: -1, -517: -1, -936: 1} if SEVEN else {725: -1, 307: 1, 107: -1, -227: -1, -646: 1} if R5 else {678: -1, 219: 1, 19: -1, -440: 1} if R4 else {870: -1, 425: 1, 225: -1, -225: 1, -425: -1, -870: 1}
for key, zs in CASES.items():
    for z in zs:
        # 한 줄 자리의 오른쪽 벽: 다음 케이스 왼쪽에 붙는 빨간 판과 고무 (Fig.52의 7 · 13)
        wall = [lean(block(150, 860, -46, 20, z + 99, z + 105, PICK), slab(pill((190, z + 128), (846, z + 128), 25, 25, 8), 18, 25, PICK), block(170, 840, -30, 14, z + 105, z + 111, RUBBER))] if z == (-227 if R5 else -517) else []
        put(key, *cover(z, INNER[z]), *wall)
ch = []
for z, s in INNER.items():
    run = [(30, z - 44), (900, z - 40), (900, z + 40), (30, z + 44)]
    ch.append(lean(loop([(x, y) for x, y in run], -28, 34, 9, 14, CHAIN)))
    ch.append(lean(sprocket(50, 9, GREY, (900, -28, z), 13)))
    for k in range(6):
        x = 120 + k * 150 + (75 if s > 0 else 0)
        a = np.array([x, -24, z + s * 46], float)
        ch.append(lean(sweep([a, a + (16, 4, s * 95), a + (44, 8, s * 172)], [13, 11, 4], TINE, 7), block(x - 16, x + 16, -34, -14, z + s * 38 - 8, z + s * 38 + 8, BLACK)))
put("pickchain", *ch)

# 인기횡구동: 위에서 가로지르는 관 (Fig.40)과 여섯 케이스 (Fig.41 · 42)
axis = L(TOP, -92)
at = lambda z: (axis[0], axis[1], z)
xs = sorted(INNER, reverse=True)
sh = []
for a, b in zip(xs, xs[1:]):
    sh += [disc(38, b + 52, a - 52, CASE, at(0), (0, 0, 1), 20), *[disc(46, k - 4, k + 4, CASE, at(0), (0, 0, 1), 20) for k in np.linspace(b + 80, a - 80, max(2, int((a - b) / 90)))], *[disc(54, k - 6, k + 6, CASE, at(0), (0, 0, 1), 20) for k in (b + 58, a - 58)]]
sh += [disc(58, 930 + WL, 1010 + WL, CASE, at(0), (0, 0, 1), 20, 6), disc(44, 1010 + WL, 1024 + WL, CASE, at(0), (0, 0, 1), 16), disc(20, -960 - WR, -925 - WR, STEEL, at(0), (0, 0, 1), 12)]
put("pickshaft", *sh)
hg = []
for z in xs:
    hg += [disc(57, z - 50, z + 50, CASE, at(0), (0, 0, 1), 22, 5), lean(disc(36, 905, 1170, CASE, (0, -92, z), (1, 0, 0), 18), *[disc(42, k - 4, k + 4, CASE, (0, -92, z), (1, 0, 0), 18) for k in (960, 1010, 1060, 1110)], disc(34, -112, -52, CASE, (900, 0, z), (0, 1, 0), 18, 4))]
    hg.append(disc(48, 0, 12, BLACK, (axis[0] + 30, axis[1] + 40, z), (0.4, 1, 0), 16))
put("pickcase", *hg)

# ══ 덮개 (Fig.14 · 54 · 55 · 56 · 15) ════════════════════════════════
top = [L(1124, 50), L(1262, 50), L(1290, 34), L(1300, -40), (axis[0] + 72, axis[1] + 78, 0)]
strip_ = []
for a, b in zip(top, top[1:]):
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = b - a; n = np.array([-d[1], d[0], 0]); n /= np.linalg.norm(n)
    quad = np.array([a + (0, 0, 1010 + WL), a - (0, 0, 1010 + WR), b - (0, 0, 1010 + WR), b + (0, 0, 1010 + WL)])
    for s, c in ((1, RED), (-1, REDD)):
        t = [(0, 1, 2), (0, 2, 3)]
        t = [x if np.cross(quad[x[1]] - quad[x[0]], quad[x[2]] - quad[x[0]]) @ (n * s) > 0 else x[::-1] for x in t]
        strip_.append(Raw(quad + n * s * 1.5, np.tile(n * s, (4, 1)), c, t))
for s in (1, -1):
    strip_.append(slab([(p[0], p[1]) for p in top] + [(axis[0] + 60, axis[1] - 40), (axis[0] - 40, axis[1] - 60)], s * (1010 + wide(s)) - 3, s * (1010 + wide(s)) + 3, RED, "z"))
strip_.append(bar(L(1192, 53, 190), L(1192, 53, -190), 6, 54, WHITE, L(1, 0) - L(0, 0)))
hood = []
for i, z in enumerate(np.linspace(900 + WL, -760 - WR, 12)):
    e = abs((i - 5.5) / 5.5) ** 4
    hood.append([(axis[0] + 66 + x * (1.16 if OLD else 1), axis[1] + (y * 1.5 + 14 if OLD and y > 0 else y) - 70 * e, z) for x, y in ((0, 74), (70, 104), (190, 118), (330, 96), (440, 40), (500, -40))])
h = np.array(hood)
put("topcover", *strip_, surf(h, lambda i, j: BLACK), surf(h[::-1] - (0, 5, 0), lambda i, j: DARK), bar((axis[0] + 90, axis[1] + 38, 820 + WL), (axis[0] + 90, axis[1] + 38, -700 - WR), 34, 6, FRAME), bar((axis[0] + 460, axis[1] - 40, 520), (axis[0] + 460, axis[1] - 40, -120), 60, 6, FRAME), *[bar((axis[0] + 90, axis[1] + 36, z), (axis[0] + 460, axis[1] - 40, z), 22, 5, FRAME) for z in (500, -110)])

sc, lp, bx = [], [], []
for s in (1, -1):
    o = wide(s)
    z = s * (1000 + o)
    tri = [tuple(L(1130, 0)[:2]), (axis[0] + 40, axis[1] + 20), (axis[0] + 40, 410), tuple(L(250, 0)[:2]), tuple(L(250, 40)[:2]), tuple(L(1130, 40)[:2])]
    sc += [slab(tri, min(z, z - s * 34), max(z, z - s * 34), RED, "z")]
    for (x, y), r in (((-85, 760), 70), ((-140, 590), 82)):
        sc.append(disc(r + 8, 0, 8, BLACK, (x, y, z), (0, 0, s), 24))
        lp += [spin([(r, 8), (r * 0.98, 40), (r * 0.8, 78), (r * 0.55, 96), (0, 102)], BLACK, (x, y, z), (0, 0, s), 22, True), disc(r * 0.62, 0, 16, LAMP if r > 75 else AMBER, (x - r * 0.62, y + 6, z + s * 44), (-1, 0, s * 0.35), 18, 4)]
    box = [(-470, 150), (-520, 250), (-430, 470), (-150, 500), (40, 330), (20, 170), (-120, 110)]
    bx += [slab(box, *sorted((s * (1040 + o), s * (1120 + o))), RED, "z"), slab([(x * 0.94 - 14, 300 + (y - 300) * 0.90) for x, y in box], *sorted((s * (1120 + o), s * (1134 + o))), RED, "z"), block(-300, -190, 230, 290, *sorted((s * (1130 + o), s * (1139 + o))), AMBER)]
    bx.append(tube([(-420, 440, s * (1000 + o)), (-420, 470, s * (1030 + o)), (-160, 480, s * (1030 + o)), (-160, 440, s * (1000 + o))], 8, FRAME, 20, 8))
# 왼쪽 옆으로 벼를 밀어내는 막대
bx += aside(1, tube([(-660, YF + 40, 1010), (-640, YF + 60, 1080), (-460, 180, 1165), (300, 200, 1190), (960, 240, 1190)], 13, FRAME, 90, 10))
if AW:                                                 # 옆 커버(Fig.51)는 픽업케이스 옆을 통째로 덮는 세모 판이고, 헤드램프는 보조패널(Fig.66)에 달려 앞 위 모서리에 온다. 아래 옆 커버와 둥근 옆 등은 없다
    sc = []
    for s in (1, -1):
        o = wide(s)
        zz = lambda k: s * (1000 + o + k)
        # (픽업케이스를 따라 잰 자리, 앞 끝 높이, 뒤 끝 x · y, 불룩한 정도)
        rows = [(1120, 46, axis[0] + 66, axis[1] + 6, 6), (980, 48, axis[0] + 40, axis[1] - 150, 24), (780, 50, axis[0] - 20, 880, 40), (560, 52, axis[0] - 60, 700, 52), (330, 54, -60, 470, 74), (150, 50, 10, 300, 78), (40, 34, 40, 170, 60), (-10, 20, -60, 120, 30)]
        g = []
        for u0, n0, xb, yb, k in rows:
            f = L(u0, n0)
            g.append([(f[0], f[1], zz(-24)), (f[0] + 6, f[1], zz(k * 0.5)), *[(f[0] + (xb - f[0]) * t, f[1] + (yb - f[1]) * t, zz(k * q)) for t, q in ((0.16, 1.0), (0.5, 1.06), (0.86, 1.0))], (xb, yb, zz(k * 0.6)), (xb + 6, yb, zz(-20))])
        g = np.array(g)
        g = g if s > 0 else g[:, ::-1]
        sc += [surf(g, lambda i, j: RED), surf(g[:, ::-1] - (0, 0, s * 5), lambda i, j: REDD)]
        for (u0, n0, k), c in (((700, -90, 50), AMBER), ((330, -130, 82), AMBER)):            # 작은 옆 등 둘
            q = L(u0, n0)
            sc += [bar((q[0] - 58, q[1], zz(k - 6)), (q[0] + 58, q[1], zz(k - 6)), 30, 92, BLACK, (0, 0, 1)), bar((q[0] - 46, q[1], zz(k + 10)), (q[0] + 46, q[1], zz(k + 10)), 12, 66, c, (0, 0, 1))]
        for a, b in (((-240, 330), (-240, 640)), ((-60, 330), (-60, 640)), ((-240, 640), (-60, 640)), ((-240, 330), (-60, 330))):   # 커버를 잡는 네모 틀 (7 · 8번)
            sc.append(bar((*a, zz(-60)), (*b, zz(-60)), 14, 14, FRAME, (0, 0, 1)))
        lens = [L(1096, 52), L(1080, -26), L(960, -58), L(800, -30), L(772, 54)]
        mid_ = np.mean(lens, axis=0)
        lp += [loft([[(*(mid_ + (np.asarray(p_) - mid_) * f)[:2], zz(k)) for p_ in lens] for f, k in ((1.0, -10), (1.0, 34), (0.95, 44))], BLACK), loft([[(*(mid_ + (np.asarray(p_) - mid_) * f)[:2], zz(k)) for p_ in lens] for f, k in ((0.88, 36), (0.86, 50), (0.72, 55))], LAMP),
               *[disc(r_, 40, 58, SILVERED, (*L(u0, 4)[:2], zz(0)), (0, 0, s), 18) for u0, r_ in ((1010, 32), (900, 40))]]
    HEADLAMP = lp[-8:]
    if OLD:                                            # 헤드램프는 방진커버 밑 앞판(Fig.43의 6번)에 달린다: 5조 둘, 4조 하나
        HEADLAMP = [q for z in ((-110, 110) if R5 else (0,)) for q in (bar((axis[0] + 74, axis[1] + 112, z - 96), (axis[0] + 74, axis[1] + 112, z + 96), 40, 84, BLACK, (1, 0, 0)), bar((axis[0] + 50, axis[1] + 112, z - 84), (axis[0] + 50, axis[1] + 112, z + 84), 14, 68, LAMP, (1, 0, 0)))]
    put("sidecover", *sc)
    put("sideguide", *bx[-1:], *aside(1, bar((60, 215, 1010), (110, 210, 1180), 30, 26, FRAME), slab([(20, 180), (30, 420), (90, 470), (150, 420), (140, 180)], 1004, 1012, FRAME, "z")),
        *aside(-1, tube([(-640, YF + 40, -1010), (-560, YF + 90, -1090), (-60, 200, -1120), (420, 230, -1120)], 13, FRAME, 90, 10)))
else:
    put("sidecover", *sc)
    put("lamps", *lp)
    put("sidebox", *bx)
if not AW:
    put("sideguide", *aside(1, bar((60, 215, 1010), (110, 210, 1180), 30, 26, FRAME), slab([(20, 180), (30, 420), (90, 470), (150, 420), (140, 180)], 1004, 1012, FRAME, "z"), disc(18, -6, 30, DARK, (80, 214, 1012), (0, 0, 1), 14)))

# ══ 예취날 (Fig.61 · 62)과 날 구동 (Fig.59 · 60) ════════════════════════════
def knife(z0, z1, n=15):
    out = [block(-30, 44, 96, 104, z0, z1, STEEL), block(-20, 6, 116, 124, z0 + 14, z1 - 14, DARK)]
    p = (z1 - z0) / n
    for i in range(n):
        z = z0 + p * (i + 0.5)
        out += [slab([(-24, z - p * 0.47), (-24, z + p * 0.47), (-118, z + p * 0.10), (-118, z - p * 0.10)], 104, 108, BLADE),
                slab([(-14, z - p * 0.5 + p * 0.5), (-14, z + p * 0.97), (-104, z + p * 0.52)], 110, 114, STEEL)]
    for k in np.linspace(z0 + 90, z1 - 90, 4):
        out += [block(-30, 30, 124, 132, k - 48, k + 48, FRAME), *[hexbolt((12, 132, k + d), (0, 1, 0), 9, 9) for d in (-26, 26)]]
    return out


MID, TEETH = (62.0, 17) if SEVEN else (40.0, 12) if R5 else (119.0, 10) if R4 else (0.0, 15)                             # 좌우 날이 만나는 자리 (7조 날은 6조보다 길다)
put("knifel", *knife(MID + 4, 975 + WL, TEETH))
put("knifel" if SLIM else "knifer", *knife(-975 - WR, MID - 4, TEETH))   # 5조 · 4조 책은 날이 한 도면이다
for unit, s in (("crankl", 1), ("crankr", -1)):
    z = s * 880
    put(unit, *aside(s, disc(34, 300, 352, IRON, (30, 0, s * 740), n=20, c=3), slab(pill((30, s * 740), (-20, s * 610), 38, 24), 306, 330, IRON), slab(pill((30, s * 740), (140, s * 700), 38, 24), 312, 336, IRON), disc(24, 200, 330, STEEL, (-20, 0, s * 610), n=14),
        disc(62, 296, 340, IRON, (118, 0, z), n=24, c=4), bar((118, 350, z), (140, 350, s * 700), 26, 22, IRON), disc(30, 338, 364, IRON, (118, 0, z), n=16), disc(30, 338, 364, IRON, (140, 0, s * 700), n=16),
        slab([(12, s * 662), (12, s * 800), (80, s * 742)], 372, 380, FRAME), *[hexbolt((x, 380, s * q), (0, 1, 0), 9, 9) for x, q in ((24, 676), (24, 786), (64, 742))]))

# ══ 구동케이스 (Fig.18~27, 38, 39) ═══════════════════════════════════════
def turret(at_, axis_, r, h, color, bolts=8, R=None):
    """케이스 구멍 자리의 둥근 플랜지와 볼트."""
    a = np.asarray(axis_, float) / np.linalg.norm(axis_)
    at_ = np.asarray(at_, float)
    u = np.cross(a, (0, 0, 1)); u = u / np.linalg.norm(u) if np.linalg.norm(u) > 1e-6 else np.array((1.0, 0, 0)); v = np.cross(a, u)
    R = R or r + 14
    out = [disc(r, 0, h, color, at_, a, 26), disc(R, h - 12, h, color, at_, a, 26)]
    for i in range(bolts):
        t = 2 * math.pi * (i + 0.5) / bolts
        out.append(hexbolt(at_ + a * h + (u * math.cos(t) + v * math.sin(t)) * (R - 9), a, 7, 7))
    return join(out)


ZT, UI = 180.0, 880.0                                  # 목 · 일자의 가운데(왼쪽으로 치우침), 투입케이스까지
# 일자·T자의 비율은 도면(Fig.19)과 실물 사진 14장으로 쟀다: 위쪽 큰 구멍 테를 1로 보면 두 구멍 사이 2.9, 뒤 구멍에서 이음면 0.7, 일자 2.7, 목 굵기 0.45.
UO = 68.0 if R5 else 124.0                                             # 7조 T자의 앞 구멍 (뒤 구멍에서 240 앞)
ZB, UL, UJ, UE = ZT + 24, 364.0, 456.0, UI - 88          # 앞 통의 가운데(목보다 왼쪽), 뒤 구멍, T자와 일자의 이음면, 일자 끝
cyl = lambda r, at, axis, h: cq.Workplane(obj=cq.Solid.makeCylinder(r, h, cq.Vector(*at), cq.Vector(*axis)))
box = lambda x0, x1, y0, y1, z0, z1: cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0))


def eared(at, axis, side, core, holes, r, t, square=0.0):
    """가운데 둥근 살에서 볼트 귀가 뻗은 플랜지. holes는 (side 쪽, 위쪽) 자리, at은 이음면이고 살은 axis 쪽으로 t만큼. square면 귀 사이를 그 반폭까지 채운다."""
    pl = cq.Plane(origin=at, xDir=side, normal=axis)
    out = cq.Workplane(pl).circle(core).extrude(t)
    if square:
        out = out.union(cq.Workplane(pl).rect(square * 2, square * 2).extrude(t))
    for h in holes:
        q = pill((0, 0), h, core, r, 2)
        out = out.union(cq.Workplane(pl).polyline(q).close().extrude(t)).union(cq.Workplane(pl).center(*h).circle(r).extrude(t))
    return out


def round_u(points, z):
    """(앞뒤, 반지름) 점을 부드럽게 이은 관."""
    w = cq.Workplane("XY").moveTo(points[0][0], 0).lineTo(*points[0]).spline(points[1:], tangents=[(1, 0), (1, 0)], includeCurrent=True).lineTo(points[-1][0], 0).close()
    return w.revolve(360, (0, 0, 0), (1, 0, 0)).translate((0, 0, z))


def hull(points):
    """볼록 껍질 (위에서 본 반시계 방향)."""
    ps = sorted(set((round(a, 3), round(b, 3)) for a, b in points))
    def half(row):
        out = []
        for q in row:
            while len(out) > 1 and (out[-1][0] - out[-2][0]) * (q[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (q[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(q)
        return out[:-1]
    return half(ps) + half(ps[::-1])


def plate(at, corners, r, y, t):
    """모서리마다 볼트가 있는 두꺼운 판. corners는 (각도, 가운데에서 거리)."""
    ps = [(at[0] + R * math.cos(math.radians(a)) + r * math.cos(k * math.pi / 8), at[2] + R * math.sin(math.radians(a)) + r * math.sin(k * math.pi / 8)) for a, R in corners for k in range(16)]
    return cq.Workplane("XZ").polyline([(a, b) for a, b in hull(ps)]).close().extrude(-t).translate((0, y, 0))


def ring_bolts(at, R, k, start=0.0):
    return [(at[0] + R * math.cos(start + 2 * math.pi * i / k), at[1], at[2] + R * math.sin(start + 2 * math.pi * i / k)) for i in range(k)]


FIVE = [(-47, 46), (0, 53), (47, 46), (-47, -46), (47, -46)]          # 이음면 볼트 다섯: 위에 셋, 아래에 둘
FOUR = [(-47, 46), (47, 46), (-47, -46), (47, -46)]


# T자 위쪽 두 구멍의 테두리 모서리 (각도, 거리). 앞은 다섯 모, 뒤는 이음면 쪽이 좁아지는 여섯 모 (YH6140은 더 각지다)
FRONT = [(18, 66), (90, 66), (162, 66), (234, 64), (306, 64)]
REAR = [(20, 68), (-20, 68), (62, 66), (-62, 66), (118, 71), (-118, 71), (158, 68), (-158, 68)] if NEW else [(a, 63) for a in range(0, 360, 45)]
if SEVEN:                                              # 7조 T자 (실물 사진 6장. BOLT는 거리와 각도): 앞은 오른쪽이 뾰족하고 뒤·왼쪽이 반듯한 판, 뒤는 볼트 아홉에 왼쪽 앞이 비스듬히 깎인 판
    BOLT1 = [(57.6, 34), (56.2, 145), (62.5, -88.5), (63, -72.4)]
    BOLT2 = [(65, a) for a in (-46, -17, 14, 44, 61, 89, 178, -134, -112)]
    FRONT = [(a, R) for R, a in BOLT1] + [(24, 59), (-19, 61), (-154, 50)]
    REAR = [(a, R) for R, a in BOLT2]


TR, TL = (135.0, 313.0) if R5 else (142.0, 260.0)        # 5조 · 4조 T자 가로통의 오른쪽 · 왼쪽 끝 (6조는 86 · 316)


def case_t():
    """T자 (YH6115 Fig.19의 4번, YH6140 Fig.20의 2번): 앞은 가로로 뚫린 통과 왼쪽으로 치우친 위 구멍, 매끈한 목, 뒤에 큰 구멍과 귀가 다섯인 플랜지."""
    o1, o2 = (-6, 0, ZB + 38), (UL, 0, ZT)
    a, b = ZB - 110, ZB + 110
    w = cyl(50, (0, 0, ZB - 108), (0, 0, 1), 216).union(box(-44, 50, -42, 44, ZT - 46, ZB + 60).edges("|Y").fillet(14))
    w = w.union(eared((0, 0, b), (0, 0, -1), (1, 0, 0), 50, FOUR, 16, 15, 55)).union(eared((0, 0, a), (0, 0, 1), (1, 0, 0), 50, FOUR, 16, 15, 55))
    for x in (-32, 30):                                   # 오른쪽 끝 위의 볼트 기둥 둘
        w = w.union(cyl(12, (x, 20, a + 26), (0, 1, 0), 40))
    w = w.union(round_u([(30, 48), (92, 37), (150, 33.5), (UL - 130, 33.5), (UL - 40, 44)], ZT))
    if NEW:                                               # YH6140은 목이 넓고 옆이 납작하다
        w = w.union(box(20, UL - 30, -34, 34, ZT - 41, ZT + 41).edges("|X").fillet(13))
    w = w.union(cyl(60, (o1[0], -36, o1[2]), (0, 1, 0), 92)).union(plate(o1, FRONT, 13, 46, 12))
    w = w.union(cyl(62, (o2[0], -44, o2[2]), (0, 1, 0), 88).faces("<Y").edges().fillet(24)).union(plate(o2, REAR, 13, 40, 12))
    b1 = [(o1[0] + R * math.cos(math.radians(a)), 0, o1[2] + R * math.sin(math.radians(a))) for a, R in FRONT]
    b2 = ring_bolts((o2[0], 0, o2[2]), 65, 10 if NEW else 8, 0.2)
    for ps, y in ((b1, 46), (b2, 40)):
        for q in ps:
            w = w.union(cyl(9.5, (q[0], y, q[2]), (0, 1, 0), 12))
    # 뒤 구멍에서 이음면까지, 아래의 납작한 자리와 핀 구멍 턱, 왼쪽 아래의 볼트 둘 자리
    w = w.union(cyl(46, (UL, 0, ZT), (1, 0, 0), UJ - UL - 2)).union(eared((UJ, 0, ZT), (-1, 0, 0), (0, 0, 1), 50, FIVE, 15, 14))
    w = w.union(box(UL + 26, UL + 70, -53, -30, ZT - 25, ZT + 25).edges("|Y").fillet(9))
    w = w.union(box(UL - 6, UL + 16, -50, -30, ZT - 25, ZT + 25)).union(cyl(11, (UL + 5, -50, ZT - 25), (0, 0, 1), 50))
    w = w.union(box(UL + 34, UJ - 4, -62, -24, ZT + 30, ZT + 46).edges("|Z").fillet(6))
    # 뚫린 곳
    w = w.cut(cyl(51, (o1[0], -24, o1[2]), (0, 1, 0), 90)).cut(cyl(56, (o2[0], -26, o2[2]), (0, 1, 0), 90)).cut(cyl(35, (0, 0, a - 10), (0, 0, 1), b - a + 20)).cut(cyl(26, (0, 0, ZT), (1, 0, 0), UJ - 10)).cut(cyl(36, (UL + 40, 0, ZT), (1, 0, 0), 80))
    for ps in (b1, b2):
        for q in ps:
            w = w.cut(cyl(4.5, (q[0], 34, q[2]), (0, 1, 0), 40))
    for x in (-32, 30):
        w = w.cut(cyl(5, (x, 42, a + 26), (0, 1, 0), 30))
    w = w.cut(cyl(5.5, (UL + 5, -52, ZT - 40), (0, 0, 1), 80))
    for x in (UL + 48, UL + 72):
        w = w.cut(cyl(4.5, (x, -48, ZT + 36), (0, 0, 1), 20))
    return w


def case_t7():
    """7조 T자 (YH7115 Fig.29의 4번, YH7140 Fig.30의 2번이 같은 부품): 네모진 긴 가로통, 오른쪽에 치우친 네모 목, 목 위에 구멍 둘, 뒤는 네모 몸통. 실물 사진으로 쟀고 목 길이만 예취부 전체 비율에 맞춰 줄였다."""
    a, b = ZB - 110 - WR, ZB + 110 + WL
    flat = lambda ps, y0, y1: cq.Workplane("XZ").polyline([(x, z) for x, z in ps]).close().extrude(-(y1 - y0)).translate((0, y0, 0))
    w = box(-44, 44, -44, 44, a + 4, b - 4).edges("|Z").fillet(19)
    # 가로통에서 목으로 벌어지는 자리와 앞 구멍 몸통, 앞에 마개가 박히는 둥근 턱
    side = [(30, 78), (44, 64), (54, 54), (70, 47), (92, 44), (UO + 20, 42)]
    w = w.union(flat([(x, ZT - z) for x, z in side] + [(x, ZT + z) for x, z in side[::-1]], -38, 38).faces(">Y or <Y").edges().fillet(9)).union(cyl(54, (UO, -40, ZT), (0, 1, 0), 88))
    w = w.union(cyl(41, (-62, -7, ZT), (1, 0, 0), 60)).union(cq.Workplane("XY").polyline([(-44, 40), (-60, 22), (-60, 0), (-20, 0), (-20, 40)]).close().extrude(33, both=True).translate((0, 0, ZT)))
    # 양 끝: 모서리가 둥근 네모판. 뒤쪽 네 모서리에 볼트 머리가 들어갈 홈이 파여 있다
    for z, d in ((a, 1), (b, -1)):
        z0, z1 = sorted((z, z + d * 15))
        w = w.union(box(-61, 61, -61, 61, z0, z1).edges("|Z").fillet(15))
        z2, z3 = sorted((z + d * 14, z + d * 36))
        sk = box(-55, 55, -55, 55, z2, z3).edges("|Z").fillet(12)
        for x, y in FOUR:
            sk = sk.cut(cyl(17, (x * 1.06, y * 1.06, z2 - 2), (0, 0, 1), 40))
        w = w.union(sk)
    for x in (-38, 20):                                   # 오른쪽 끝 위의 볼트 기둥 둘
        w = w.union(cyl(11.5, (x, 20, a + 18), (0, 1, 0), 43))
    # 목: 뒤로 갈수록 조금 넓어지고 등 한쪽이 한 단 솟아 있다
    neck = [(UO + 10, 35), (UL - 150, 35), (UL - 110, 37), (UL - 76, 43)]
    w = w.union(flat([(x, ZT - z) for x, z in neck] + [(x, ZT + z) for x, z in neck[::-1]], -36, 27).faces(">Y or <Y").edges().fillet(9)).union(box(UO + 30, UL - 60, 0, 34, ZT - 15, ZT + 30).edges("|X and >Y").fillet(7))
    # 뒤 네모 몸통, 이음면, 아래의 납작한 자리와 핀 구멍 턱, 왼쪽 아래의 볼트 둘 자리
    w = w.union(box(UL - 78, UL + 40, -42, 40, ZT - 58, ZT + 58).edges("|Y").fillet(6).faces("<Y").edges().fillet(12)).union(box(UL + 20, UJ - 6, -46, 36, ZT - 53, ZT + 53).edges("|X").fillet(9))
    w = w.union(eared((UJ, 0, ZT), (-1, 0, 0), (0, 0, 1), 50, FIVE, 15, 16, 52))
    w = w.union(box(UL + 26, UL + 70, -56, -30, ZT - 25, ZT + 25).edges("|Y").fillet(9)).union(cyl(11, (UL + 5, -52, ZT - 25), (0, 0, 1), 50)).union(box(UL + 34, UJ - 4, -62, -24, ZT + 30, ZT + 46).edges("|Z").fillet(6))
    # 구멍 테두리
    w = w.union(plate((UO, 0, ZT), FRONT, 11, 46, 11)).union(plate((UL, 0, ZT), REAR, 11, 40, 11))
    # 뚫린 곳: 위 구멍 둘, 가로통, 목 속, 볼트 자리
    w = w.cut(cyl(49, (UO, -28, ZT), (0, 1, 0), 90)).cut(cyl(53.5, (UL, -30, ZT), (0, 1, 0), 90)).cut(cyl(36, (0, 0, a - 10), (0, 0, 1), b - a + 20)).cut(cyl(26, (0, 0, ZT), (1, 0, 0), UJ - 10)).cut(cyl(38, (UL + 40, 0, ZT), (1, 0, 0), 80)).cut(cyl(34, (-70, -7, ZT), (1, 0, 0), 12))
    for at, ps, y in ((UO, BOLT1, 57), (UL, BOLT2, 51)):
        for R, q in ps:
            w = w.cut(cyl(4.6, (at + R * math.cos(math.radians(q)), y - 14, ZT + R * math.sin(math.radians(q))), (0, 1, 0), 30))
    for z in (a - 2, b - 17):
        for x, y in FOUR:
            w = w.cut(cyl(7, (x, y, z), (0, 0, 1), 19))
    for x, y in FIVE:                                     # 이음면 볼트 구멍
        w = w.cut(cyl(6, (UJ - 20, y, ZT + x), (1, 0, 0), 26))
    for x in (-38, 20):
        w = w.cut(cyl(4.8, (x, 46, a + 18), (0, 1, 0), 30))
    w = w.cut(cyl(5.5, (UL + 5, -52, ZT - 40), (0, 0, 1), 80))
    for x in (UL + 48, UL + 72):
        w = w.cut(cyl(4.5, (x, -48, ZT + 36), (0, 0, 1), 20))
    return w


def case_t5():
    """5조 T자 (YH5101 Fig.19의 3번): 왼쪽으로 긴 둥근 가로통과 귀가 셋인 양 끝 플랜지, 목이 시작되는 자리의 위 구멍, 뒤에 큰 구멍과 네모 플랜지. 도면의 비율로 쟀다."""
    a, b, tri, sq = TR, TL, FOUR if OLD else [(-50, 34), (50, 34), (0, -60)], 48 if OLD else 0.0
    w = cyl(47, (0, 0, a + 4), (0, 0, 1), b - a - 8).union(eared((0, 0, b), (0, 0, -1), (1, 0, 0), 50, tri, 15, 15, sq)).union(eared((0, 0, a), (0, 0, 1), (1, 0, 0), 50, tri, 15, 15, sq))
    w = w.union(round_u([(10, 47), (60, 44), (UO + 90, 36), (UL - 130, 35), (UL - 40, 44)], ZT))
    w = w.union(cyl(56, (UO, -38, ZT), (0, 1, 0), 86).faces("<Y").edges().fillet(16)).union(plate((UO, 0, ZT), FRONT, 12, 46, 12))
    w = w.union(box(UO + 60, UL - 50, -8, 41, ZT - 5, ZT + 5))                                      # 목 등에 선 살
    w = w.union(cyl(62, (UL, -44, ZT), (0, 1, 0), 88).faces("<Y").edges().fillet(24)).union(plate((UL, 0, ZT), REAR, 13, 40, 12))
    w = w.union(cyl(49, (UL, 0, ZT), (1, 0, 0), UJ - UL)).union(eared((UJ, 0, ZT), (-1, 0, 0), (0, 0, 1), 52, FOUR, 15, 14, 52))
    for x in (UL - 104, UL - 70):                         # 목 옆 아래의 볼트 턱 둘
        w = w.union(cyl(10, (x, -26, ZT + 24), (0, 0, 1), 26))
    w = w.cut(cyl(47, (UO, -26, ZT), (0, 1, 0), 90)).cut(cyl(53, (UL, -30, ZT), (0, 1, 0), 90)).cut(cyl(36, (0, 0, a - 10), (0, 0, 1), b - a + 20)).cut(cyl(26, (0, 0, ZT), (1, 0, 0), UJ - 10)).cut(cyl(36, (UL + 40, 0, ZT), (1, 0, 0), 80))
    for at, corners, y in (((UO, ZT), FRONT, 46), ((UL, ZT), REAR, 40)):
        for q, R in corners[:5] if y == 46 else corners:
            w = w.cut(cyl(4.6, (at[0] + R * math.cos(math.radians(q)), y - 2, at[1] + R * math.sin(math.radians(q))), (0, 1, 0), 20))
    return w


def case_t4():
    """4조 T자 (YH470 Fig.24의 3번): 위 구멍이 없고, 짧은 가로통이 목에서 각지게 벌어진다. 뒤는 5조와 같다."""
    a, b, trap = TR, TL, [(-46, 40), (40, 52), (46, -44), (-46, -44)]
    flat = lambda ps, y0, y1: cq.Workplane("XZ").polyline(ps).close().extrude(-(y1 - y0)).translate((0, y0, 0))
    w = cyl(46, (0, 0, a + 4), (0, 0, 1), b - a - 8).union(eared((0, 0, b), (0, 0, -1), (1, 0, 0), 50, trap, 15, 15, 46)).union(eared((0, 0, a), (0, 0, 1), (1, 0, 0), 50, trap, 15, 15, 46))
    w = w.union(flat([(-40, a + 6), (54, a + 6), (128, ZT - 40), (128, ZT + 40), (60, b - 6), (-40, b - 6)], -42, 44).faces(">Y or <Y").edges().fillet(10))
    w = w.union(round_u([(60, 44), (130, 39), (UL - 140, 36), (UL - 110, 36), (UL - 40, 44)], ZT)).union(box(140, UL - 50, -8, 42, ZT - 5, ZT + 5))
    w = w.union(cyl(62, (UL, -44, ZT), (0, 1, 0), 88).faces("<Y").edges().fillet(24)).union(plate((UL, 0, ZT), REAR, 13, 40, 12))
    w = w.union(cyl(49, (UL, 0, ZT), (1, 0, 0), UJ - UL)).union(eared((UJ, 0, ZT), (-1, 0, 0), (0, 0, 1), 52, FOUR, 15, 14, 52))
    for x in (UL - 104, UL - 70):
        w = w.union(cyl(10, (x, -26, ZT + 24), (0, 0, 1), 26))
    w = w.cut(cyl(53, (UL, -30, ZT), (0, 1, 0), 90)).cut(cyl(36, (0, 0, a - 10), (0, 0, 1), b - a + 20)).cut(cyl(26, (0, 0, ZT), (1, 0, 0), UJ - 10)).cut(cyl(36, (UL + 40, 0, ZT), (1, 0, 0), 80))
    for q, R in REAR:
        w = w.cut(cyl(4.6, (UL + R * math.cos(math.radians(q)), 38, ZT + R * math.sin(math.radians(q))), (0, 1, 0), 20))
    return w


XJ = 104.0                                             # AW465: 가로로 긴 하단케이스(Fig.21)와 목(Fig.18의 2번)이 만나는 자리


def case_n4():
    """AW465의 목 (Fig.18의 2번): 앞은 하단케이스에 붙는 네모 플랜지, 뒤로 갈수록 벌어져 큰 위 구멍과 네모 플랜지."""
    flat = lambda ps, y0, y1: cq.Workplane("XZ").polyline(ps).close().extrude(-(y1 - y0)).translate((0, y0, 0))
    w = eared((XJ, 0, ZT), (1, 0, 0), (0, 0, 1), 50, FOUR, 15, 15, 50).union(cyl(46, (XJ + 4, 0, ZT), (1, 0, 0), 60))
    w = w.union(flat([(XJ + 10, ZT - 40), (UL - 60, ZT - 58), (UL + 20, ZT - 62), (UL + 20, ZT + 62), (UL - 60, ZT + 58), (XJ + 10, ZT + 40)], -42, 38).faces(">Y or <Y").edges().fillet(10))
    w = w.union(cyl(62, (UL, -44, ZT), (0, 1, 0), 88).faces("<Y").edges().fillet(24)).union(plate((UL, 0, ZT), REAR, 13, 40, 12)).union(cyl(49, (UL, 0, ZT), (1, 0, 0), UJ - UL)).union(eared((UJ, 0, ZT), (-1, 0, 0), (0, 0, 1), 52, FOUR, 15, 14, 52))
    w = w.cut(cyl(53, (UL, -30, ZT), (0, 1, 0), 90)).cut(cyl(28, (XJ - 6, 0, ZT), (1, 0, 0), UJ - XJ)).cut(cyl(36, (UL + 40, 0, ZT), (1, 0, 0), 80))
    for q, R in REAR:
        w = w.cut(cyl(4.6, (UL + R * math.cos(math.radians(q)), 38, ZT + R * math.sin(math.radians(q))), (0, 1, 0), 20))
    return w


def case_i5():
    """4조 · 5조 일자 (2번축케이스A 1E6B90-11200): 여섯 모 관, 양 끝은 귀가 넷인 네모 플랜지, 위에 옆으로 뻗은 두 팔."""
    w = cq.Workplane("YZ").polygon(6, 80).extrude(UE - UJ - 8).translate((UJ + 4, 0, ZT))
    w = w.union(cyl(43, (UJ + 6, 0, ZT), (1, 0, 0), 40)).union(cyl(43, (UE - 46, 0, ZT), (1, 0, 0), 40))
    w = w.union(eared((UJ, 0, ZT), (1, 0, 0), (0, 0, 1), 50, FOUR, 15, 14, 50)).union(eared((UE, 0, ZT), (-1, 0, 0), (0, 0, 1), 50, FOUR, 15, 14, 50)).union(cyl(36, (UE - 2, 0, ZT), (1, 0, 0), 7))
    for x, z0, z1 in ((UJ + 118, ZT - 70, ZT + 8), (UJ + 96, ZT - 8, ZT + 66)):     # 엇갈려 뻗은 두 팔
        w = w.union(box(x - 13, x + 13, 28, 42, z0, z1)).union(cyl(14, (x, 26, z0 if z0 < ZT - 20 else z1), (0, 1, 0), 24))
    w = w.union(box(UJ + 168, UJ + 192, 28, 46, ZT - 26, ZT + 6)).union(box(UE - 128, UE - 40, -6, 6, ZT + 34, ZT + 50))
    if OLD and R4:                                        # 위에 두 줄로 선 볼트 기둥 여섯 (Fig.18의 4번)
        for x in (UJ + 60, UJ + 120, UJ + 180):
            w = w.union(cyl(12, (x, 20, ZT - 30), (0, 1, 0), 44)).union(cyl(12, (x + 22, 20, ZT + 30), (0, 1, 0), 44))
    return w.cut(cyl(29, (UJ - 5, 0, ZT), (1, 0, 0), UE - UJ + 20))


def case_i():
    """일자 (Fig.19의 3번): 곧은 관, 양 끝에 귀가 다섯인 플랜지. 왼쪽 옆구리의 볼트 자리 둘은 T자 쪽, 세운 살은 투입 쪽."""
    w = round_u([(UJ + 2, 45), (UJ + 34, 38), (UJ + 80, 35), (UE - 90, 35), (UE - 34, 39), (UE - 2, 47)], ZT)
    w = w.union(eared((UJ, 0, ZT), (1, 0, 0), (0, 0, 1), 48, FIVE, 15, 14)).union(eared((UE, 0, ZT), (-1, 0, 0), (0, 0, 1), 48, FIVE, 15, 14, 50)).union(cyl(36, (UE - 2, 0, ZT), (1, 0, 0), 7))
    for x in (UJ + 54, UJ + 117):
        w = w.union(cyl(11, (x, 0, ZT + 20), (0, 0.12, 1), 30))
    for x in (UJ + 96, UE - 64):                          # 위의 작은 귀
        w = w.union(box(x - 9, x + 9, 24, 40, ZT - 12, ZT + 4)).union(cyl(8, (x, 24, ZT - 12), (0, 1, 0), 16))
    w = w.union(cq.Workplane("XZ").polyline([(UE - 72, -(ZT + 30)), (UE - 10, -(ZT + 30)), (UE - 10, -(ZT + 58))]).close().extrude(3.5, both=True).mirror("XY"))
    w = w.cut(cyl(29, (UJ - 5, 0, ZT), (1, 0, 0), UE - UJ + 20))
    for x in (UJ + 54, UJ + 117):
        w = w.cut(cyl(5, (x, 3.6, ZT + 36), (0, 0.12, 1), 30))
    return w


joint = [hexbolt((x + s * 14, y, ZT + z), (s, 0, 0), 9, 9) for x, s in ((UJ, 1), (UE, -1)) for z, y in (FOUR if SLIM else FIVE)]
RG = [(UL - 60, -58), (UL + 95, -58), (UL + 95, -98), (UL + 50, -168), (UL - 20, -168), (UL - 70, -108)]
put("icase", deck(solid(case_i5() if SLIM else case_i(), DARK, 0.6, 0.35), *joint))
cap = [deck(disc(34, 0, 6, RUBBER, (-64, -7, ZT), (1, 0, 0), 30, 1.5))] if SEVEN else []      # 7조 T자 앞의 둥근 고무 마개
put("tcase", deck(solid(case_t7() if SEVEN else case_t5() if R5 else case_n4() if OLD else case_t4() if R4 else case_t(), IRON, 0.6, 0.35)), *cap, deck(slab(RG, ZT - 62, ZT - 54, FRAME, "z"), slab(RG, ZT + 54, ZT + 62, FRAME, "z"), block(UL - 40, UL + 85, -78, -66, ZT - 62, ZT + 62, FRAME), disc(16, ZT - 86, ZT + 86, STEEL, (UL + 15, -138, 0), (0, 0, 1), 14), disc(14, ZT - 86, ZT + 70, STEEL, (UL - 25, -90, 0), (0, 0, 1), 14)))

XI = Q(UI, 0)
I = lambda dx, dy, z: (XI[0] + dx, XI[1] + dy, z)
inp = [disc(62, 330, 520, IRON, I(0, 0, 0), (0, 0, 1), 28, 4), disc(70, 322, 336, IRON, I(0, 0, 0), (0, 0, 1), 28), disc(76, 60, 330, IRON, I(0, 0, 0), (0, 0, 1), 28, 8), disc(58, -250, 60, IRON, I(0, 0, 0), (0, 0, 1), 26, 4), disc(66, -330, -250, IRON, I(0, 0, 0), (0, 0, 1), 26, 4),
       deck(turret((UI - 88, 0, ZT), (1, 0, 0), 66, 40, IRON, 0)), turret(np.array(I(0, 0, 262)) + Q(0, 40) - Q(0, 0), Q(0, 1) - Q(0, 0), 60, 50, IRON), block(XI[0] - 60, XI[0] + 40, XI[1] - 118, XI[1] - 56, 100, 190, IRON)]
for z in (-20, -170):                                   # 가운데 프레임이 얹히는 자리
    inp += [block(XI[0] - 78, XI[0] + 78, XI[1] + 40, XI[1] + 66, z - 26, z + 26, IRON), *[disc(17, 20, 78, IRON, I(d, 0, z), (0, 1, 0), 12) for d in (-62, 62)]]
inp += [disc(17, 520, 660, STEEL, I(0, 0, 0), (0, 0, 1), 14)]
ZP = 610.0
inp += [spin([(150, -34), (162, -34), (150, -20), (150, -14), (162, 0), (150, 14), (150, 20), (162, 34), (150, 34)], DARK, I(0, 0, ZP), (0, 0, 1), 40), spin([(140, 34), (140, -34)], DARK, I(0, 0, ZP), (0, 0, 1), 40), ringed(145, 7, DARK, I(0, 0, ZP + 34), (0, 0, 1), 36, 6), ringed(145, 7, DARK, I(0, 0, ZP - 34), (0, 0, 1), 36, 6), disc(32, -36, 42, DARK, I(0, 0, ZP), (0, 0, 1), 18)]
inp += [bar(I(28 * math.cos(t), 28 * math.sin(t), ZP), I(144 * math.cos(t), 144 * math.sin(t), ZP), 34, 20, DARK, (0, 0, 1)) for t in (math.pi / 2, math.pi * 7 / 6, math.pi * 11 / 6)]
put("input", *inp)

if OLD and R4:                                          # 가운데: 좌우 관을 잇고 뒤로 목이 붙는 토막
    put("lcase", deck(solid(cyl(47, (0, 0, TR - 4), (0, 0, 1), TL - TR + 8).union(cyl(50, (0, 0, ZT), (1, 0, 0), XJ)).union(eared((XJ, 0, ZT), (-1, 0, 0), (0, 0, 1), 50, FOUR, 15, 15, 50)).union(cyl(54, (0, -30, ZT), (0, 1, 0), 78)).union(eared((0, 0, TL), (0, 0, -1), (1, 0, 0), 50, FOUR, 15, 14, 48)).union(eared((0, 0, TR), (0, 0, 1), (1, 0, 0), 50, FOUR, 15, 14, 48)), IRON, 0.6, 0.35)),
        deck(*[hexbolt((XJ + 15, y, ZT + z), (1, 0, 0), 9, 9) for z, y in FOUR]))
LT, RT = (TL + 2 - WL, TR - 2 + WR) if SLIM else (ZB + 112, ZB - 118)      # 좌우 케이스가 T자와 만나는 자리 (aside로 옮기기 전)
for unit, s in (("lcase", 1), ("rcase", -1)):
    w = [disc(60, 820, 940, IRON, (0, 0, 0), (0, 0, s), 26, 8), turret((0, 0, s * 880), (0, 1, 0), 56, 74, IRON, 0), disc(56, -78, -40, IRON, (0, 0, s * 880), (0, 1, 0), 22, 5), disc(50, 940, 956, IRON, (0, 0, 0), (0, 0, s), 20), disc(16, 70, 104, STEEL, (0, 0, s * 880), n=12)]
    if s > 0:                                           # 왼쪽: 기둥이 서는 구멍까지 한 덩어리
        w += [disc(52, LT, 830, IRON, (0, 0, 0), (0, 0, 1), 24), flange((0, 0, LT + 6), (0, 0, 1), 124, 15, IRON), turret((14, 10, 745), (0.0, 1, 0), 58, 66, IRON, 6), *[slab([(-60, -40), (0, 58), (56, -40)], k - 4, k + 4, IRON, "z") for k in ((560, 630) if SLIM else (450, 530, 610))]]
    else:                                               # 오른쪽: 긴 관과 케이스가 나뉜다
        w += [flange((0, 0, RT), (0, 0, -1), 124, 15, IRON), sweep([(0, 0, RT - 4), (0, 0, RT - 92), (0, 0, -560)], [58, 44, 44], IRON, 22), disc(64, 556, 584, IRON, (0, 0, 0), (0, 0, s), 6), disc(50, 584, 830, IRON, (0, 0, 0), (0, 0, s), 22), *[slab([(-56, -36), (0, 56), (52, -36)], k - 4, k + 4, IRON, "z") for k in (-690, -790)]]
    # 앞으로 뻗은 T자 받침과 기둥 셋 (프레임에 볼트로 붙는다)
    w += [slab([(10, s * 690), (-60, s * 640), (-172, s * 600), (-172, s * 780), (-60, s * 770), (10, s * 790)], 44, 72, IRON)]
    w += [spin([(26, 66), (17, 128), (0, 128)], IRON, (x, 0, s * z), (0, 1, 0), 16) for x, z in ((-150, 622), (-150, 758), (-70, 742))]
    put(unit, *aside(s, join(*w).move(BORE[0], BORE[1], 0)))

# 위로 가는 기둥 (Fig.25): 왼쪽 케이스 → 인기변속 케이스 → 인기횡축
XC, ZC = BORE[0] + 14, 745.0
col = [flange((XC, BORE[1] + 84, ZC), (0, 1, 0), 128, 14, CASE, (1, 0, 0)), disc(42, BORE[1] + 90, 640, CASE, (XC, 0, ZC), n=20), *[disc(48, k - 5, k + 5, CASE, (XC, 0, ZC), n=20) for k in (400, 500, 600)], *[bar((XC, k, ZC - 40), (XC, k, ZC + 60), 26, 20, CASE) for k in (430, 560)], disc(58, 636, 654, CASE, (XC, 0, ZC), n=6),
       disc(26, 650, 900, GREY, (XC, 0, ZC), n=16), block(XC + 26, XC + 34, 690, 850, ZC - 62, ZC + 62, FRAME), disc(56, 648, 658, FRAME, (XC, 0, ZC), n=8)]
g0, g1 = np.array([XC, 900, ZC]), np.array([axis[0], axis[1] - 40, 962])
col += [slab(gon((XC, ZC + 24), 104, 8, 0.39), 896, 962, CASE), slab(gon((XC, ZC + 24), 112, 8, 0.39), 916, 926, CASE), sweep([(XC, 960, ZC + 70), (axis[0], 1060, 955), (axis[0], axis[1] - 40, 962)], [46, 40, 44], CASE, 18), flange((axis[0], axis[1] - 58, 962), (0, 1, 0), 108, 14, CASE, (1, 0, 0))]
put("column", *aside(1, *col))

# 투입케이스에서 위로 (Fig.21): 오른쪽 상반송과 보조반송
UA, ZA = UI - 0.0, 262.0
put("auxdrive", deck(spin([(74, 92), (60, 130), (40, 170), (34, 260), (0, 260)], CASE, (UA, 0, ZA), (0, 1, 0), 22), slab([(UA - 70, ZA - 90), (UA + 40, ZA - 60), (UA + 60, ZA + 60), (UA - 60, ZA + 70)], 250, 262, FRAME), disc(15, 200, 372, STEEL, (UA, 0, ZA), n=12), sprocket(62, 16, IRON, (UA, 214, ZA), 8, hub=24)))
# T자 뒤 구멍에서 위로 (Fig.22): 오른쪽 하부반송 스프로켓
base = [solid(plate((UL, 0, ZT), REAR, 11, 52, 11), IRON), *[hexbolt((UL + R * math.cos(math.radians(q)), 63, ZT + R * math.sin(math.radians(q))), (0, 1, 0), 8, 8) for R, q in BOLT2]] if SEVEN else []
put("tcase" if OLD else "lowdrive", deck(*base, spin([((60, 53) if SEVEN else (76, 52)), (60 if SEVEN else 76, 64), (56 if SEVEN else 64, 92), (54, 150), (40, 170), (38, 236), (0, 236)], IRON, (UL, 0, ZT), (0, 1, 0), 24), disc(15, 236, 268, STEEL, (UL, 0, ZT), n=12), sprocket(58, 20, IRON, (UL, 250, ZT), 8, hub=26), disc(56, 40, 78, IRON, (UL, 116, ZT), (0, 0.25, 1), 22)))
# 그 옆으로 (Fig.27): 종반송 스프로켓
v0, v1 = Q(UL, 126, ZT + 70), Q(UL + 30, 210, ZT + 170)
put("vertdrive", sweep([v0, v1], [48, 46], CASE, 20), disc(50, -20, 34, CASE, v1, (0.1, 1, 0), 20, 6), disc(14, 30, 92, STEEL, v1, (0, 1, 0), 12), sprocket(64, 14, IRON, (v1[0], v1[1] + 76, v1[2]), 9, hub=22))
# T자 앞 구멍에서 위로 (Fig.23): 작은 체인케이스를 지나 끌어모음 쪽으로
ZS = 48.0
if SEVEN:                                               # 7조는 체인케이스 없이 곧은 기둥 하나 (Fig.33): 아래 하부반송, 위로 가운데 상부반송까지 돌린다
    put("rakedrive", deck(solid(plate((UO, 0, ZT), FRONT, 11, 58, 11), IRON), spin([(58, 69), (52, 84), (34, 98), (31, 104), (31, 172), (40, 176), (42, 204), (0, 204)], IRON, (UO, 0, ZT), (0, 1, 0), 26), slab(pill((UO, ZT), (UO + 62, ZT + 30), 40, 17), 182, 194, IRON), slab(pill((UO, ZT), (UO - 52, ZT + 40), 40, 17), 182, 194, IRON), disc(15, 204, 268, STEEL, (UO, 0, ZT), n=12),
        sprocket(56, 18, IRON, (UO, 228, ZT), 8, hub=24), *[hexbolt((UO + R * math.cos(math.radians(q)), 69, ZT + R * math.sin(math.radians(q))), (0, 1, 0), 8, 8) for R, q in BOLT1]))
elif OLD and R5:                                        # AW573: 기둥(Fig.19의 11번)은 T자 도면에, 그 위의 받침판과 축(Fig.71 · 72)은 따로
    put("tcase", deck(solid(plate((UO, 0, ZT), FRONT, 12, 58, 11), IRON), spin([(60, 69), (56, 82), (35, 98), (31, 104), (31, 170), (42, 174), (42, 196), (0, 196)], IRON, (UO, 0, ZT), (0, 1, 0), 26), *[hexbolt((UO + R * math.cos(math.radians(q)), 69, ZT + R * math.sin(math.radians(q))), (0, 1, 0), 8, 8) for q, R in FRONT]))
    put("lowdrive", deck(slab([(UO - 78, ZT - 60), (UO + 60, ZT - 84), (UO + 96, ZT + 10), (UO + 40, ZT + 78), (UO - 66, ZT + 70)], 200, 208, FRAME), disc(36, 208, 250, FRAME, (UO, 0, ZT), n=22), sprocket(58, 20, IRON, (UO, 216, ZT), 8, hub=26), disc(28, 262, 372, FRAME, (UO, 0, ZT), n=20), slab(gon((UO, ZT), 44, 3), 372, 382, FRAME), disc(15, 250, 430, STEEL, (UO, 0, ZT), n=12), sprocket(46, 8, IRON, (UO, 404, ZT), 13, hub=20)))
elif R5:                                                # 5조도 곧은 기둥 (YH5101 Fig.21): 아래 스프로켓이 가운데 하부반송, 위 축이 가운데 상부반송
    put("rakedrive", deck(solid(plate((UO, 0, ZT), FRONT, 12, 58, 11), IRON), spin([(60, 69), (56, 82), (35, 98), (31, 104), (31, 176), (39, 180), (40, 206), (0, 206)], IRON, (UO, 0, ZT), (0, 1, 0), 26), slab(pill((UO, ZT), (UO + 50, ZT - 34), 38, 15), 184, 195, IRON), disc(15, 204, 268, STEEL, (UO, 0, ZT), n=12),
        sprocket(56, 18, IRON, (UO, 228, ZT), 8, hub=24), *[hexbolt((UO + R * math.cos(math.radians(q)), 69, ZT + R * math.sin(math.radians(q))), (0, 1, 0), 8, 8) for q, R in FRONT]))
elif R4:                                                # 4조는 가운데 반송이 없어서 이 구동도 없다
    pass
else:
    put("rakedrive", deck(disc(68, 58, 84, CASE, (-6, 0, ZB + 38), n=26), slab(pill((-6, ZB + 38), (-8, ZS), 78, 56, 12), 84, 132, CASE), slab(pill((-6, ZB + 38), (-8, ZS), 86, 64, 12), 102, 112, CASE), disc(36, 132, 176, CASE, (-8, 0, ZS), n=18), disc(15, 176, 236, STEEL, (-8, 0, ZS), n=12), disc(34, 132, 146, CASE, (-6, 0, ZB + 38), n=16)))
# 기둥 옆으로 (Fig.26): 왼쪽 하부·상반송
UD, ZD = 250.0, 610.0
b0, b1 = np.array([XC, 520, ZC - 40]), Q(UD, 300, ZD)
nrm = Q(0, 1) - Q(0, 0)
put("leftlow", *aside(1, sweep([b0, b1], [40, 40], CASE, 18), disc(44, -62, 62, CASE, b1, nrm, 20, 6), disc(14, -110, 150, STEEL, b1, nrm, 12), sprocket(54, 18, IRON, Q(UD, 206, ZD), 8, nrm, hub=22)))

# ══ 스타휠 · 끌어모음 (Fig.71~87) ═══════════════════════════════════════
US, HS = -290.0, 176.0
R0, R1 = 100.0, 165.0


def star(z, out_, turn=None):
    """스타휠 하나: 아래부터 별, 접시, 체인 스프로켓, 벨트 풀리, 돌기 벨트, 삼각 덮개. out_은 벨트가 벌어지는 쪽."""
    far = (US - 236, z + out_ * 46)
    belt = pill((US, z), far, 88, 46, 9)
    out = [wheel_star(R0, R1, 20, TINE).turn((0, 1, 0), turn if turn is not None else 15 if out_ > 0 else 0).move(US, HS, z), disc(78, HS + 18, HS + 34, FRAME, (US, 0, z), n=24), disc(92, HS + 66, HS + 92, FRAME, (US, 0, z), n=26, c=4), disc(46, HS + 66, HS + 92, FRAME, (far[0], 0, far[1]), n=18, c=4),
           loop(belt, HS + 79, 40, 9, 20, RUBBER, 62, 2, RUBBER), slab(pill((US, z), far, 84, 44, 10), HS + 104, HS + 112, BLACK), disc(16, HS + 112, HS + 126, STEEL, (US, 0, z), n=6), disc(12, HS + 112, HS + 122, STEEL, (far[0], 0, far[1]), n=6)]
    return deck(*out)


d = 140.0
put("starl", star(GAPS[0] + d, 1))
if R5:                                                  # 가운데 왼쪽 도면(Fig.56)에 둘째와 셋째(혼자 도는 것), 가운데 오른쪽(Fig.57)에 넷째
    put("starcl", star(GAPS[0] - d, -1), star(ONE, 1, 0))
    put("starcr", star(GAPS[1] + d, 1))
elif R4:                                                # 가운데 둘이 한 도면(Fig.86)
    put("starcl", star(GAPS[0] - d, -1), star(GAPS[1] + d, 1))
else:
    put("starcl", star(GAPS[0] - d, -1), star(GAPS[1] + d, 1))
    put("starcr", star(GAPS[1] - d, -1), *([star(ONE, 1, 0)] if SEVEN else []), star(GAPS[2] + d, 1))
put("starr", star(GAPS[-1] - d, -1))
hub = lambda z: [deck(disc(58, HS + 34, HS + 64, FRAME, (US, 0, z), n=22), disc(80, HS + 34, HS + 42, FRAME, (US, 0, z), n=24))]
D = lambda u, n, z: tuple(Q(u, n, z))
if not NEW and not SEVEN and not SLIM and not AW:                                 # YH6140 책과 7조에는 이 케이스가 없다
    put("rakecase", deck(slab(pill((US, 140), (-8, ZS), 92, 60, 12), HS + 34, HS + 66, CASE), slab(pill((US, 140), (-8, ZS), 100, 68, 12), HS + 46, HS + 54, CASE), disc(40, HS + 60, HS + 90, CASE, (-8, 0, ZS), n=18)))
RZ = -960.0 - WR
put("framer", *hub(GAPS[-1] - d), tube([D(US, HS + 46, -790 - WR), D(US + 120, HS + 60, -700 - WR), D(300, HS + 60, 60)], 17, FRAME, 80, 12), slab([(0, 0), (150, 0), (170, 90), (60, 130), (-20, 70)], 0, 8, FRAME).move(0, 0, 0).turn((0, 0, 1), SLOPE).move(*(Q(230, HS + 40, 60))),
    tube([(axis[0] + 6, axis[1] - 30, RZ), (axis[0] + 6, 720, RZ), (axis[0] - 20, 560, RZ), (20, 250, -984 - WR)], 19, FRAME, 60, 12), slab([(axis[0] - 50, axis[1] - 70), (axis[0] - 50, axis[1] + 60), (axis[0] + 60, axis[1] + 60), (axis[0] + 60, axis[1] - 70)], RZ - 12, RZ - 4, FRAME, "z"), tube([(axis[0] - 4, 620, RZ), (-60, 470, RZ + 40), D(US, HS + 50, -800 - WR)], 14, FRAME, 50, 10))
put("framel", *hub(GAPS[0] + d), tube([(-190, YF + 80, 960 + WL), D(US + 10, HS + 46, 850 + WL), D(US + 160, HS + 56, 760 + WL), D(200, HS + 60, 560 + WL / 2), D(330, HS + 66, 440 if not SLIM else 400)], 17, FRAME, 70, 12), slab([(-60, -70), (100, -60), (130, 40), (40, 90), (-70, 50)], 0, 8, FRAME).turn((0, 0, 1), SLOPE).move(*Q(330, HS + 40, 400)), bar(D(40, 60, 690 + WL), D(300, HS + 40, 450), 28, 12, FRAME))
RAIL = (axis[0] + 66, axis[1] - 14)
if SEVEN or SLIM:
    T3, T5, T6 = (TUBES[2], TUBES[4], TUBES[5]) if SEVEN else (TUBES[2], TUBES[2], TUBES[3])
    seat = lambda z, zt: bar((-196, YF + 112, zt), D(US + 60, HS + 44, z + (24 if zt > z else -24)), 34, 34, FRAME)     # 분초간에서 스타휠 자리로
    foot = lambda z: slab([(-70, -90), (90, -80), (110, 70), (-60, 90)], 0, 8, FRAME).turn((0, 0, 1), SLOPE).move(*Q(US + 120, HS + 44, z))
    def post(z, zr, bend):
        """위 가로대에서 내려와 받침에 서는 굽은 관 (Fig.83의 1, Fig.86의 1)."""
        return [tube([(RAIL[0] + 16, RAIL[1] - 26, zr), (RAIL[0] + 110, RAIL[1] - 66, zr + bend), (RAIL[0] + 66, 850, z), D(US + 120, HS + 50, z)], 22, FRAME, 80, 14), bar((RAIL[0] + 12, RAIL[1] - 14, zr - 34), (RAIL[0] + 12, RAIL[1] - 14, zr + 34), 8, 66, FRAME), *[bar((RAIL[0] + 40, y, z - 30), (RAIL[0] + 40, y, z + 2), 30, 7, FRAME) for y in (720, 790)]]
    if SEVEN:
        put("framecl", *hub(GAPS[0] - d), *hub(GAPS[1] + d), seat(GAPS[0] - d, T3), seat(GAPS[1] + d, T3), foot(T3), *post(T3, T3 + 60, -20))
    if not R4:
        mid, zm = ("framecr", GAPS[1] - d) if SEVEN else ("framecl", GAPS[0] - d)
        # 가운데 (Fig.85): 기둥(Fig.33)에 얹히는 판, 축이 지나는 통, 좌우 스타휠 자리로 가는 팔, 위 가로대에 매다는 관
        rim = [(UO + 86 * math.cos(q), ZT + 86 * math.sin(q)) for q in np.linspace(-1.9, 1.9, 9)]
        put(mid, *hub(zm), *hub(ONE), deck(slab(rim + [(UO - 120, ZT + 40), (UO - 150, ZT - 70), (UO - 40, ZT - 110)], 206, 213, FRAME), disc(46, 262, 372, FRAME, (UO, 0, ZT), n=20), slab(rim + [(UO - 70, ZT + 60), (UO - 90, ZT - 60)], 256, 263, FRAME), slab([(UO - 62, ZT - 50), (UO + 66, ZT - 50), (UO + 66, ZT + 50), (UO - 62, ZT + 50)], 372, 380, FRAME)),
            seat(zm, T5), seat(ONE, T5), tube([D(US + 70, HS + 44, zm), D(US + 230, HS + 46, zm + 30), D(UO - 60, 212, ZT)], 16, FRAME, 60, 12), tube([D(US + 70, HS + 44, ONE), D(US + 240, HS + 46, ONE + 60), D(UO - 90, 212, ZT - 60)], 16, FRAME, 60, 12), deck(slab([(-60, -250), (110, -230), (120, -60), (30, -40), (-70, -120)], HS + 62, HS + 68, FRAME)),
            tube([(RAIL[0] + 16, RAIL[1] - 26, 100), (RAIL[0] + 80, RAIL[1] - 70, 92), D(UO + 20, 540, 14), D(UO - 24, 392, 8), D(UO, 330, ZT - 40)], 22, FRAME, 70, 14), bar((RAIL[0] + 12, RAIL[1] - 14, 60), (RAIL[0] + 12, RAIL[1] - 14, 140), 8, 66, FRAME))
        put("framecr", *hub(GAPS[-1] + d), seat(GAPS[-1] + d, T6), foot(T6), *post(T6 + 10, T6 - 60, 20))
    else:                                               # 4조 (YH470 Fig.93): 가운데 분초간 받침에서 위 가로대까지 비스듬히 올라가는 관 하나와 두 스타휠의 팔
        zl, zr = GAPS[0] - d, GAPS[1] + d
        put("framecl", *hub(zl), *hub(zr), seat(zl, T3), seat(zr, T3), foot(T3), tube([D(US + 60, HS + 40, T3), (RAIL[0] + 40, RAIL[1] - 60, T3)], 22, FRAME, 60, 14), bar((RAIL[0] + 12, RAIL[1] - 22, T3 - 40), (RAIL[0] + 60, RAIL[1] - 70, T3 - 40), 60, 8, FRAME), bar((RAIL[0] + 12, RAIL[1] - 14, T3 - 60), (RAIL[0] + 12, RAIL[1] - 14, T3 + 60), 8, 66, FRAME),
            tube([D(US + 90, HS + 44, T3 + 60), D(US + 240, HS + 40, T3 + 50), D(US + 240, HS + 40, T3 - 50), D(US + 90, HS + 44, T3 - 60)], 10, FRAME, 60, 10), deck(slab([(US + 90, T3 - 70), (US + 190, T3 - 90), (US + 200, T3 - 20), (US + 100, T3 - 10)], HS + 50, HS + 56, FRAME)))
else:
    put("framecl", *hub(GAPS[0] - d), tube([(-200, YF + 120, 325), D(US + 60, HS + 50, 400), D(US, HS + 50, 510)], 16, FRAME, 50, 12), bar((-196, YF + 110, 325), D(US + 90, HS + 40, 210), 34, 34, FRAME), tube([(RAIL[0] + 20, RAIL[1] - 26, 330), (RAIL[0] + 120, RAIL[1] - 60, 320), D(330, 400, 330), D(330, HS + 60, 330)], 22, FRAME, 80, 14), slab([(-40, -100), (120, -90), (170, 20), (90, 90), (-50, 60)], 0, 8, FRAME).turn((0, 0, 1), SLOPE).move(*Q(230, HS + 28, 310)))
    put("framecr", *hub(GAPS[1] - d), *hub(GAPS[2] + d), bar((-196, YF + 116, -325), D(US + 60, HS + 46, -200), 34, 34, FRAME), bar((-196, YF + 116, -325), D(US + 60, HS + 46, -450), 34, 34, FRAME), tube([(RAIL[0] + 20, RAIL[1] - 26, -470), (RAIL[0] + 110, RAIL[1] - 80, -430), (RAIL[0] + 60, 820, -330), D(US + 120, HS + 60, -325)], 21, FRAME, 80, 14), slab([(-60, -80), (80, -70), (90, 70), (-60, 80)], 0, 8, FRAME).turn((0, 0, 1), SLOPE).move(*Q(US + 110, HS + 46, -325)))

# ══ 하부반송 (Fig.88~94) ════════════════════════════════════════════════
HL = HS + 50


def low(path, r=36, k=48):
    return deck(loop(around(path, r), HL, k, 12, 24, CHAIN, 30, 1, CHAIN, 1))


roll = lambda u, z, r=34: deck(disc(r, HL - 14, HL + 14, STEEL, (u, 0, z), n=18, c=4))
rod_ = lambda pts, r=9, c=STEEL: sweep(curve([Q(*p) for p in pts], 20), r, c, 8)
if SEVEN:                                               # 7조는 체인 넷: 왼쪽 72, 오른쪽 91, 가운데 둘(38 · 30)
    put("lowr", low([(US, GAPS[2] - d), (60, -390), (UL - 40, ZT - 10)]), roll(60, -390), roll(200, -160), roll(330, 30), roll(UL + 60, ZT - 70), rod_([(-150, HL + 6, -620), (40, HL + 6, -470), (300, HL + 6, -80)], 10), deck(slab([(90, -390), (110, -400), (330, -10), (310, 10)], HL + 24, HL + 28, PLATE)))
    put("lowl", low([(US, GAPS[0] + d), (100, 740), (UL - 70, 410)]), roll(UL - 60, 410), roll(300, 462), roll(120, 700), rod_([(-190, HL + 6, 830), (100, HL + 6, 600), (330, HL + 6, 340)], 10), deck(slab([(-60, 890), (-50, 910), (260, 560), (250, 540)], HL + 24, HL + 28, PLATE)))
    put("lowc", low([(US, GAPS[1] - d), (-60, 130), (UO, ZT)], 34), roll(0, 110), roll(-60, 170), rod_([(-190, HL + 6, 230), (0, HL + 6, 250), (240, HL + 6, 270)], 10))
    put("lowc", low([(US, ONE), (-90, -230), (60, -170)], 34), roll(60, -170), roll(-40, -150), rod_([(-190, HL + 6, -340), (20, HL + 6, -300), (150, HL + 6, -150)], 10))
elif SLIM:                                              # 5조는 체인 셋, 4조는 좌우 둘. 왼쪽 것은 왼쪽 반송 구동(leftlow)의 스프로켓을 돈다
    zr, zl = (-235, 452) if R5 else (-95, 405)
    put("lowr", low([(US, GAPS[-1] - d), (60, zr), (UL - 40, ZT - 10)]), roll(60, zr), roll(200, zr * 0.36), roll(330, 60), roll(UL + 60, ZT - 70), rod_([(-150, HL + 6, zr - 180), (40, HL + 6, zr - 60), (300, HL + 6, -40)], 10), deck(slab([(90, zr), (110, zr - 10), (330, 20), (310, 40)], HL + 24, HL + 28, PLATE)))
    put("lowl", low([(US, GAPS[0] + d), (120, zl), (UL - 70, 330)]), roll(UL - 60, 330), roll(300, 372), rod_([(-190, HL + 6, GAPS[0] + 20), (100, HL + 6, zl - 100), (330, HL + 6, 290)], 10), deck(slab([(-60, zl + 100), (-50, zl + 120), (260, 440), (250, 420)], HL + 24, HL + 28, PLATE)))
    if R5:
        put("lowc", low([(US, ONE), (-100, 120), (UO, ZT)], 34), roll(-30, 96), roll(-90, 176), rod_([(-190, HL + 6, 150), (0, HL + 6, 230), (200, HL + 6, 262)], 10))
else:
    put("lowr", low([(US, -790), (60, -330), (UL - 40, ZT - 10)]), roll(60, -330), roll(200, -120), roll(330, 40), roll(UL + 60, ZT - 70), rod_([(-150, HL + 6, -860 + 300), (40, HL + 6, -440 + 40), (300, HL + 6, -70)], 10), deck(slab([(90, -330), (110, -340), (330, 0), (310, 20)], HL + 24, HL + 28, PLATE)))
    put("lowl", low([(US, 790), (120, 590), (UL - 70, 400)]), roll(UL - 60, 400), roll(300, 452), rod_([(-190, HL + 6, 640), (100, HL + 6, 480), (330, HL + 6, 330)], 10), deck(slab([(-60, 720), (-50, 740), (260, 540), (250, 520)], HL + 24, HL + 28, PLATE)))
    put("lowc", low([(US, 140), (60, 200), (250, 260)]), roll(260, 262), roll(160, 300), roll(120, 170), rod_([(-190, HL + 6, 20), (60, HL + 6, 90), (300, HL + 6, 150)], 10))
put("lowguide", *aside(1, slab(pill((0, 0), (150, -70), 56, 26, 9), 0, 8, FRAME).turn((0, 0, 1), SLOPE).move(*Q(UD, HL - 46, ZD)), roll(UD + 150, ZD - 70, 40), deck(disc(48, HL + 26, HL + 36, FRAME, (UD, 0, ZD), n=20))))

# ══ 상부반송 (Fig.95~117): 이가 달린 체인이 납작한 케이스를 돈다 ═══════════════════
def upper(path, side, r=62, tall=46, every=132, long=150):
    """path = (u, n, z) 점들. 케이스는 길을 따라 놓은 납작한 상자, 이는 side 쪽(+면 왼쪽)으로."""
    p = [Q(*q) for q in path]
    out = []
    up = Q(0, 1) - Q(0, 0)
    for a, b in zip(p, p[1:]):
        out += [bar(a + up * tall / 2, b + up * tall / 2, 2 * r, 5, PLATE, up), bar(a - up * tall / 2, b - up * tall / 2, 2 * r, 5, PLATE, up)]
        dd = (b - a) / np.linalg.norm(b - a)
        s = np.cross(dd, up)
        back = -side if s[2] > 0 else side
        out.append(bar(a + s * back * (r - 3), b + s * back * (r - 3), 5, tall, PLATE, up))
        for q in (r - 16, -(r - 16)):
            out.append(bar(a + s * q, b + s * q, 9, 14, CHAIN, up))
    for q in p:
        out += [disc(r, -tall / 2, tall / 2, PLATE, q, up, 22)]
    for q in (p[0], p[-1]):
        out += [disc(r * 0.42, tall / 2, tall / 2 + 12, STEEL, q, up, 14)]
    seg = np.concatenate([[0], np.cumsum([np.linalg.norm(b - a) for a, b in zip(p, p[1:])])])
    P = np.array(p)
    for t in np.arange(40, seg[-1] - 20, every):
        m = np.array([np.interp(t, seg, P[:, i]) for i in range(3)])
        k = min(np.searchsorted(seg, t, "right"), len(p) - 1)
        dd = (p[k] - p[k - 1]) / np.linalg.norm(p[k] - p[k - 1])
        s = np.cross(dd, up)
        s = s * (side if s[2] > 0 else -side)
        out.append(sweep([m + s * (r - 14), m + s * (r + long * 0.55) + dd * 8, m + s * (r + long) + dd * 30], [13, 10, 3.5], TINE, 7))
    return out


UPR, UPL, UPC = [(-150, 520, -800 - WR), (230, 440, -350), (UA, 376, ZA)], [(-150, 520, 800 + WL), (560, 430, 455)], [(-150, 452, 168), (UO, 430, ZT)] if SEVEN else [(-90, 470, 60), (330, 430, 200)]
if SLIM:
    UPR, UPL, UPC = [(-150, 520, -800 - WR), (230, 440, -205 if R5 else -70), (UA, 376, ZA)], [(-150, 520, 800 + WL), (560, 430, 330 if R5 else 300)], [(-150, 452, 132), (UO, 430, ZT)] if R5 else [(-90, 470, T3), (330, 430, 180)]
if AW and SEVEN:                                       # AW7114는 오른쪽 상부반송이 앞(전-우, Fig.92)과 뒤(후-우, Fig.94) 둘로 나뉘고, 앞의 것은 하부반송 구동에서 올라온 축(Fig.32)이 돌린다
    pm = (np.asarray(UPR[1], float) - UPR[0]) / np.linalg.norm(np.asarray(UPR[1], float) - UPR[0])
    put("upr", *upper([UPR[0], tuple(np.asarray(UPR[1]) - pm * 30)], 1), *upper([(UPR[1][0] - 60, UPR[1][1] - 74, UPR[1][2] + 150), (UPR[1][0] + 190, UPR[1][1] - 60, UPR[1][2] + 190), UPR[2]], 1))
    e0, e1 = Q(UL, 210, ZT - 30), Q(UPR[1][0] + 30, 300, UPR[1][2] + 30)
    put("lowdrive", sweep([e0, e1], [40, 38], CASE, 18), disc(46, -16, 40, CASE, e1, Q(0, 1) - Q(0, 0), 20, 6), disc(15, 40, 150, STEEL, e1, Q(0, 1) - Q(0, 0), 12), disc(34, 34, 90, CASE, e1, Q(0, 1) - Q(0, 0), 18))
else:
    put("upr", *upper(UPR, 1))
put("upl", *upper(UPL, -1))
if SEVEN or R5:
    ZQ = UPC[0][2]
    # 가운데 왼쪽: 앞은 둥글고 뒤가 넓은 케이스와 이가 달린 체인 (Fig.108 · 110), T자 앞 구멍의 기둥에서 올라온 축이 돌린다. 자리와 꼴은 실물 사진대로
    def lid(r):
        k = 86 - r
        return [(-150 + r * math.cos(q), ZQ + r * math.sin(q)) for q in np.linspace(math.pi / 2, math.pi * 1.5, 11)] + [(UO - 64, 54 + k), (UO + 46, 40 + k), (UO + 82 - k, 78), (UO + 82 - k, 236), (UO + 46, 276 - k), (UO - 104, 272 - k)]
    put("upc", *upper(UPC, -1, 70), deck(disc(17, 268, 452, STEEL, (UO, 0, ZT), n=14), slab(lid(86), 428, 456, PLATE), slab(lid(70), 456, 464, PLATE), disc(12, 464, 472, STEEL, (UO, 0, ZT), n=8), disc(12, 464, 472, STEEL, (-150, 0, ZQ), n=8)))
if SEVEN:
    # 가운데 오른쪽: 스타휠 축에서 작은 체인으로 도는 손가락 넷짜리 바퀴 (Fig.106 · 109)
    ZF, UF, NF = ONE + 58, US + 150, 372.0
    house = [(UF + 116 * math.cos(q), ZF + 116 * math.sin(q)) for q in np.linspace(-1.75, 1.75, 11)] + [(UF - 40, ZF + 134), (UF - 92, ZF + 128), (UF - 92, ZF - 70), (UF - 40, ZF - 112)]
    fingers = [sweep([D(UF + r0 * math.cos(q), NF + 34, ZF + r0 * math.sin(q)) for r0, q in ((48, a), (110, a - 0.12), (196, a - 0.34))], [17, 14, 6], TINE, 8) for a in (0.5, 0.5 + math.pi / 2, 0.5 + math.pi, 0.5 + math.pi * 1.5)]
    put("upc", deck(disc(20, HS + 126, NF - 60, STEEL, (US, 0, ONE), n=14), slab(pill((US, ONE), (UF, ZF), 58, 74, 11), NF - 62, NF - 22, PLATE), slab(pill((US, ONE), (UF, ZF), 66, 82, 11), NF - 46, NF - 38, PLATE), disc(40, NF - 22, NF - 6, PLATE, (US, 0, ONE), n=18), slab(house, NF - 20, NF - 12, PLATE), slab(house, NF + 78, NF + 84, PLATE), disc(34, NF - 12, NF + 78, GREY, (UF, 0, ZF), n=18), ringed(60, 8, GREY, (UF, NF + 34, ZF), (0, 1, 0), 26, 8), disc(28, NF + 84, NF + 98, STEEL, (UF, 0, ZF), n=16), *[disc(9, NF - 12, NF + 78, STEEL, (UF + 84 * math.cos(q), 0, ZF + 84 * math.sin(q)), n=8) for q in (-1.3, 0.2, 1.3)]), *fingers)
elif not SLIM:
    put("upc", *upper(UPC, -1, 74), deck(disc(34, HS + 90, 440, CASE, (-8, 0, ZS), n=18), disc(52, HS + 90, HS + 104, CASE, (-8, 0, ZS), n=18)))


ur = [Q(*q) for q in UPR]
ul = [Q(*q) for q in UPL]
k = np.array((0, 34, 0))
ZG = -300 if R5 else -150 if R4 else -520
ZL = 520 if R5 else 480 if R4 else 640
put("guider", sheet([ur[0] + k + (0, 0, -40), ur[1] + k + (0, 0, -60), (330, 1010, ZG), (axis[0] - 10, 1040, -880 - WR)], PLATE), sheet([ur[1] + k + (0, 0, -60), ur[2] + k + (10, 0, -90), (700, 1090, 40), (330, 1010, ZG)], PLATE))
put("guidel", sheet([ul[0] + k + (0, 0, 40), ul[1] + k + (0, 0, 60), (480, 1010, ZL), (axis[0], 1000, 860 + WL)], PLATE), sheet([ul[1] + k + (0, 0, 60), ul[1] + k + (190, 40, 40), (680, 1000, 560 if not SLIM else 440), (480, 1010, ZL)], PLATE))
uc = [Q(*q) for q in UPC]
gr = [tube([(-520, 330, z + dz), (-330, 600, z + dz * 0.6), uc[1] + (-60, 90, 0)], 8, STEEL, 90, 8) for z, dz in (((TUBES[1], -30), (TUBES[2], 30), (TUBES[4], -30), (TUBES[5], 40)) if SEVEN else ((TUBES[1], -30), (TUBES[2], 30), (TUBES[3], 40)) if R5 else ((TUBES[2], -30), (TUBES[2], 40)) if R4 else ((325, 30), (-325, -30), (-325, 40)))]
put("guidec", *gr, tube([(RAIL[0] + 40, RAIL[1] - 60, -200), (RAIL[0] + 240, 1020, -140), (RAIL[0] + 260, 900, 120), uc[1] + (0, 60, 20)], 8, STEEL, 60, 8))
put("holdguide", tube([ul[1] + (20, 50, -40), ul[1] + (170, 40, -30), (900, 900, 560), (1080, 800, 640)], 9, STEEL, 60, 8), tube([ul[1] + (30, -10, -50), ul[1] + (150, -60, -20), (850, 700, 520), (1040, 620, 640)], 9, STEEL, 60, 8), tube([Q(330, HS + 130, 430), Q(380, HS + 170, 470), (560, 600, 470), (580, 470, 470)], 9, STEEL, 50, 8))

# ══ 종반송 · 보조반송 (Fig.119~126) ═══════════════════════════════════════
vs = np.array([v1[0], v1[1] + 76, v1[2]])
ve = vs + (560, 30, 90)
dv = (ve - vs) / np.linalg.norm(ve - vs)
pv = [(q[0], q[1]) for q in around([(vs[0], vs[2]), (ve[0], ve[2])], 46)]
tilt = math.degrees(math.atan2(ve[1] - vs[1], ve[0] - vs[0]))
put("vert", loop(pv, 0, 44, 11, 22, CHAIN, 28, 1, CHAIN).move(-vs[0], 0, 0).turn((0, 0, 1), tilt).move(vs[0], vs[1], 0), bar(vs + dv * 60 + (0, 22, 0), ve - dv * 30 + (0, 22, 0), 64, 6, PLATE), disc(42, -14, 14, STEEL, ve, (0, 1, 0), 20, 4), bar(vs + dv * 80 + (0, 0, 0), ve - dv * 60, 26, 18, FRAME),
    tube([vs + (120, -20, -40), vs + (180, -180, -20), vs + (380, -250, 0), vs + (500, -140, 30), vs + (440, -10, 40)], 18, FRAME, 90, 12), slab([(-60, -30), (40, -60), (40, 20), (-60, 40)], -4, 4, FRAME, "z").move(*(v0 + (0, -10, 30))))
gx = vs + (0, 0, 118)
put("vertguide", tube([gx + (-30, 6, -10), gx + (60, 6, 0), gx + (560, 30, 90), gx + (720, 44, 130)], 11, STEEL, 80, 10), slab([(120, -40), (430, 10), (430, 90), (120, 40)], 0, 14, FRAME).move(*(gx + (0, 20, 44))), *[bar(gx + (x, 20, 20 + x * 0.16), gx + (x, 24, 92 + x * 0.16), 14, 14, STEEL) for x in (190, 360)], *[hose([gx + (x, 24, 34 + x * 0.16), gx + (x, 24, 84 + x * 0.16)], 13, GOLD, 9, 10, 4) for x in (190, 360)])
a0, a1 = Q(UA, 214, ZA), Q(UA - 300, 300, ZA - 170)
da = (a1 - a0) / np.linalg.norm(a1 - a0)
up = Q(0, 1) - Q(0, 0)
aux = [bar(a0 + up * 22, a1 + up * 22, 120, 6, PLATE, up), bar(a0 - up * 22, a1 - up * 22, 100, 6, PLATE, up), disc(56, -14, 14, IRON, a1, up, 20, 4), disc(60, 22, 30, PLATE, a1, up, 22)]
sd = np.cross(da, up)
n = int(np.linalg.norm(a1 - a0) / 44)
for s in (1, -1):
    for i in range(n):
        q0, q1 = a0 + da * (i * 44 + 3) + sd * s * 50, a0 + da * (i * 44 + 40) + sd * s * 50
        aux += [bar(q0, q1, 11, 22, CHAIN, up), bar((q0 + q1) / 2, (q0 + q1) / 2 + sd * s * 30, 16, 16, CHAIN, up)]
aux.append(sheet([a0 + up * 30 + sd * 60, a0 + up * 230 + sd * 70, a1 + up * 190 + sd * 70, a1 + up * 30 + sd * 60], PLATE))
put("aux", *aux)
ZC += WL
ZX = 560 if not SLIM else ZC - 60
put("auxframe", bar((XC + 40, 780, ZC - 60), (XC + 40, 780, ZC + 60), 8, 90, FRAME), tube([(XC + 40, 770, ZC), (XC + 170, 740, ZC - 10), (530, 790, ZX), (810, 815, 400)], 23, FRAME, 90, 14), bar((810, 815, 460), (810, 815, 250), 60, 60, FRAME), bar((810, 805, 400), (970, 785, 400), 44, 44, FRAME), slab([(780, 655), (860, 655), (840, 795), (780, 795)], 392, 402, FRAME, "z"),
    tube([(810, 845, 300), (838, 970, 290), (790, 1085, 200), (660, 1120, 60), (600, 1120, -40)], 19, FRAME, 90, 12), slab([(700, 1000), (800, 960), (810, 1050), (720, 1090)], 196, 206, FRAME, "z"), slab([(-50, -40), (50, -40), (40, 50), (-40, 50)], 0, 6, FRAME).move(920, 865, 330), *[sweep([(x + 40, 861, 330), (x + 70, 715, 322)], [8, 3], BLACK, 7) for x in (860, 900)])
if not AW: put("link", tube([(970, 795, 400), (1040, 805, 420), (1120, 770, 480), (1420, 740, 560)], 11, STEEL, 80, 10), slab([(900, 370), (1000, 380), (1000, 450), (900, 440)], 759, 767, FRAME), hose([(940, 775, 410), (940, 875, 410)], 13, GOLD, 9, 10, 5), tube([(910, 767, 400), (860, 767, 440), (860, 705, 440)], 7, STEEL, 20, 8))

# ══ 가운데 프레임 (Fig.69)과 인기변속 (Fig.46) ═══════════════════════════════
ZM = -95.0
put("topframe", *(HEADLAMP if AW else []), bar((RAIL[0], RAIL[1], 800 + WL), (RAIL[0], RAIL[1], -800 - WR), 14, 74, FRAME), bar((RAIL[0] + 22, RAIL[1] + 34, 800 + WL), (RAIL[0] + 22, RAIL[1] + 34, -800 - WR), 44, 8, FRAME), *[bar((RAIL[0] - 6, RAIL[1], z), (RAIL[0] - 34, RAIL[1], z), 60, 60, FRAME) for z in ((840, 541, 220, -83, -350, -720) if SEVEN else (519, 207, -60, -439) if R5 else (451, 119, -213) if R4 else (650, 325, 0, -325, -650))],
    tube([(RAIL[0] + 10, RAIL[1], ZM), (520, RAIL[1] + 26, ZM), (XI[0] - 30, 960, ZM), (XI[0], XI[1] + 90, ZM)], 38, FRAME, 150, 18), *[bar((RAIL[0] + 12, RAIL[1], ZM + s * 240), (RAIL[0] + 230, RAIL[1] + 6, ZM + s * 30), 44, 30, FRAME) for s in (1, -1)],
    block(XI[0] - 86, XI[0] + 86, XI[1] + 78, XI[1] + 92, ZM - 110, ZM + 110, FRAME), *[slab([(XI[0] - 80, XI[1] + 90), (XI[0] + 80, XI[1] + 90), (XI[0] + 34, XI[1] + 230), (XI[0] - 34, XI[1] + 230)], ZM + s * 40 - 4, ZM + s * 40 + 4, FRAME, "z") for s in (1, -1)])
put("pickspeed", tube([(axis[0] + 40, axis[1] + 40, 1000 + WL), (axis[0] + 40, axis[1] + 190, 1000 + WL), (axis[0] + 40, axis[1] + 240, 960 + WL)], 13, FRAME, 40, 10), disc(17, 0, 60, RUBBER, (axis[0] + 40, axis[1] + 180, 1000 + WL), n=12), slab([(axis[0] + 10, axis[1] - 90), (axis[0] + 90, axis[1] - 90), (axis[0] + 90, axis[1] + 70), (axis[0] + 10, axis[1] + 70)], 1016 + WL, 1024 + WL, FRAME, "z"),
    tube([(axis[0] + 60, axis[1] - 60, 1010 + WL), (axis[0] + 230, 1080, 930 + WL), (640, 930, 520), (740, 830, 440)], 15, FRAME, 90, 10), sweep([(axis[0] + 90, axis[1] + 6, 960 + WL), (axis[0] + 130, axis[1] + 34, 260)], 7, STEEL, 8), slab([(axis[0] + 90, 200), (axis[0] + 160, 300), (axis[0] + 210, 210)], axis[1] + 30, axis[1] + 36, FRAME), sweep([(axis[0] + 200, axis[1] + 40, 215), (620, 1160, 90)], 7, STEEL, 8), tube([(620, 1130, 80), (640, 1230, 80), (610, 1370, 80)], 8, FRAME, 40, 8), disc(16, 0, 84, RUBBER, (612, 1350, 80), (-0.2, 1, 0), 12, 4))
if SLIM and not OLD:                                   # 보조분초간: 인기변속 옆의 레버로 왼쪽 긴 봉을 접고 편다
    LX, LY, LZ_ = axis[0] + 90, axis[1] + 20, 1040 + WL
    put("sideguide", tube([(LX, LY, LZ_), (LX, LY + 130, LZ_), (LX + 20, LY + 190, LZ_ - 40)], 11, FRAME, 40, 10), disc(15, 0, 50, RUBBER, (LX + 20, LY + 180, LZ_ - 40), n=12), slab([(LX - 24, LY - 60), (LX + 24, LY - 60), (LX + 24, LY + 30), (LX - 24, LY + 30)], LZ_ - 14, LZ_ - 8, FRAME, "z"), sweep([(LX, LY - 50, LZ_), (110, 260, LZ_)], 9, STEEL, 8))

# ══ 예취 구동 벨트 (Fig.207 · 208) ═════════════════════════════════════════
c0, c1 = np.array(I(0, 0, ZP)), np.array([XI[0] + 350, XI[1] - 275, ZP])
bl = []
for dz in (-17, 17):
    p = np.array(pill(c0[:2], c1[:2], 156, 108, 16))
    q = [np.array([x, y, ZP + dz]) for x, y in p]
    bl += [bar(a, b, 15, 11, RUBBER, (0, 0, 1)) for a, b in zip(q, q[1:] + q[:1])]
bl += [spin([(100, -34), (112, -34), (100, -18), (100, -14), (112, 0), (100, 14), (100, 18), (112, 34), (100, 34)], DARK, c1, (0, 0, 1), 32), disc(98, -12, 12, DARK, c1, (0, 0, 1), 30), disc(30, -34, 40, DARK, c1, (0, 0, 1), 16)]
m = (c0 + c1) / 2 + (-90, -120, 0)
bl += [disc(46, -32, 32, STEEL, m, (0, 0, 1), 22, 5), bar(m + (0, 0, -44), m + (150, -110, -44), 34, 14, FRAME), hose([m + (-10, -40, -44), m + (-40, -240, -44)], 14, GOLD, 9, 10, 6)]
put("belt", *bl)

if __name__ == "__main__":
    export(sys.argv[1], mesh, nodes)
