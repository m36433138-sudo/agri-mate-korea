"""3TNV76 엔진 (신모델 이앙기 YR08 · YR06). yr8d.py가 new일 때만 불러 쓴다.

무엇을 보고 그렸나: 엔진 부품책(0CNP7-M04690)의 Fig.1~14. 그림 하나에 조각 하나이고 이름은 E와 그림 번호다.
크기와 자리는 YR8D 엔진 사진으로 맞춘 겉모양(yr8d.py)을 따랐다. 실물을 잰 값이 아니다.

좌표: 크랭크축이 z와 나란하고 냉각팬이 -z, 플라이휠이 +z, 위가 +y. 분사펌프 · 오일필터 · 흡기가 +x(뒤), 배기 · 시동모터 · 발전기가 -x(앞).
"""
import math

import numpy as np

from kit import *  # noqa: F403
from sprayer import polyz, rbox

BODY, PAN, LID = (0.33, 0.355, 0.39), (0.25, 0.27, 0.30), (0.30, 0.325, 0.36)
CAST, MANI, RUST = (0.70, 0.71, 0.70), (0.47, 0.41, 0.37), (0.42, 0.35, 0.29)
PUMP, STEELY, ORNG = (0.60, 0.615, 0.62), (0.68, 0.70, 0.73), (0.93, 0.48, 0.10)
COPPER = (0.72, 0.45, 0.24)


def engine(X, Y, fan):
    """(묶음, 그림 번호, 조각들). X, Y는 크랭크축, fan은 냉각팬 가운데 (x, y)."""
    F, R, top = -92.0, 172.0, Y + 196                       # 블럭의 앞뒤, 윗면
    cz = [-46.0, 40.0, 126.0]                              # 실린더 셋
    FX, FY = fan
    cam, idle, inj = (X + 62, Y + 82), (X - 6, Y + 84), (X + 148, Y + 74)   # 캠축, 아이들기어, 분사펌프 축
    out = []

    def add(unit, fig, *raws):
        out.append((unit, fig, raws))

    def zdrum(x, y, r, a, b, color, n=20, c=0.0):
        return drum(r, a, b, color, (x, y, 0), n=n, c=c)

    # ── 1 실린더블럭: 아래가 벌어진 몸통, 옆구리의 갈비와 막음 마개, 윗면의 실린더 구멍 테 ──
    blk = [block(X - 106, X + 106, Y - 10, top, F, R, BODY, 9), block(X - 122, X + 122, Y - 58, Y + 12, F, R, BODY, 9), block(X - 112, X + 112, top - 16, top, F, R, BODY, 4)]
    blk += [block(X + s * 106 - 9, X + s * 106 + 9, Y - 30, top - 14, z - 6, z + 6, BODY, 3) for s in (-1, 1) for z in (F + 12, -3, 83, R - 12)]
    blk += [disc(19, 104, 111, STEELY, (X, Y + 128, z), (s, 0, 0), 20, 2) for s in (-1, 1) for z in cz]
    blk += [block(X + s * 113 - 9, X + s * 113 + 9, Y - 50, Y - 32, z - 14, z + 14, BODY, 3) for s in (-1, 1) for z in (-60, -10, 40, 90, 140)]
    blk += [ringed(40, 3.2, STEELY, (X - 6, top, z), (0, 1, 0), 32, 6) for z in cz]
    add("engblock", "E1", *blk)

    # ── 2 기어케이스와 앞덮개: 어깨가 셋인 판, 오일펌프 자리, 검은 급유 손잡이 ──
    case = [(X - 118, Y - 58), (X + 116, Y - 58), (X + 122, Y - 8), (X + 196, Y + 26), (X + 204, Y + 92), (X + 168, Y + 134), (X + 112, Y + 132), (X + 66, Y + 170), (X - 58, Y + 172), (X - 110, Y + 150), (X - 150, Y + 164), (X - 164, Y + 146), (X - 122, Y + 92), (X - 108, Y + 30)]
    gc = [side(case, F - 26, F, CAST), side([(X + (x - X) * 0.965, Y + 40 + (y - Y - 40) * 0.965) for x, y in case], F - 48, F - 27, CAST)]
    gc += [zdrum(X, Y, 62, F - 56, F - 46, CAST, 32, 3), zdrum(*inj, 50, F - 55, F - 46, CAST, 30, 3), zdrum(X, Y, 24, F - 60, F - 54, PAN, 24)]
    gc += [polyz([(X - 60, Y + 74), (X + 40, Y + 74), (X + 60, Y + 104), (X + 34, Y + 150), (X - 46, Y + 150), (X - 74, Y + 110)], F - 53, F - 47, CAST, 6)]
    gc += [nut(x, y, F - 48, -1, 6, GOLD) for x, y in [(X + (x - X) * 0.90, Y + 40 + (y - Y - 40) * 0.90) for x, y in case]]
    gc += [disc(23, 0, 16, LID, (X + 196, Y + 98, F - 24), (1, 0.25, 0), 22, 3), disc(27, 16, 24, LID, (X + 196, Y + 98, F - 24), (1, 0.25, 0), 22, 3), bar((X + 219, Y + 86, F - 24), (X + 219, Y + 122, F - 24), 13, 12, LID, (1, 0, 0))]
    add("engblock", "E2", *gc)

    # ── 3 뒤판(마운팅 플랜지)과 오일팬: 위 앞 귀에 시동모터 구멍, 뒤 오일시일 케이스, 두 층 기름받이 ──
    sx, sy = X - 138, Y + 42                                # 시동모터 축
    plate = [(X - 208, Y - 60), (X - 208, Y + 78), (X - 128, Y + 186), (X + 118, Y + 186), (X + 146, Y + 130), (X + 146, Y - 50), (X + 90, Y - 84), (X - 90, Y - 84)]
    pl = [polyz(plate, R + 2, R + 10, CAST, 12), ringed(41, 3, CAST, (sx, sy, R + 11), (0, 0, 1), 30, 6), zdrum(X, Y, 70, R - 8, R + 20, CAST, 32, 3), ringed(48, 5, RUBBER, (X, Y, R + 20), (0, 0, 1), 32, 6)]
    pl += [nut(X + 118 * math.cos(t), Y + 40 + 106 * math.sin(t), R + 10, 1, 7, GOLD) for t in np.radians((20, 55, 125, 160, 200, 235, 305, 340))]
    pan = [[(X - a, y, z0), (X + a, y, z0), (X + a, y, z1), (X - a, y, z1)] for y, a, z0, z1 in ((Y - 72, 108, F + 8, R - 8), (Y - 116, 100, F + 16, 96), (Y - 128, 92, F + 24, 84))]
    pl += [block(X - 124, X + 124, Y - 74, Y - 58, F, R, BODY, 5), loft(pan, PAN), drum(13, Y - 136, Y - 126, GOLD, (X - 58, 0, -20), (0, 1, 0), 6)]
    pl += [disc(6, -4, 4, GOLD, (X + s * 116, Y - 76, z), (0, 1, 0), 6) for s in (-1, 1) for z in (F + 20, -20, 40, 100, R - 18)]
    add("engblock", "E3", *pl)

    # ── 4 실린더헤드와 본네트(로커 덮개): 흡기관이 한 몸이고 위에 숨구멍 뚜껑과 주황 급유 마개 ──
    head = [block(X - 108, X + 108, top + 3, top + 62, F + 2, R - 4, BODY, 6), *[block(X - 116, X - 104, top + 14, top + 52, z - 24, z + 24, BODY, 4) for z in cz]]
    head += [disc(7, top + 62, top + 74, STEELY, (X + s * 92, 0, z), (0, 1, 0), 6) for s in (-1, 1) for z in (F + 18, -3, 83, R - 20)]
    y0 = top + 62
    head += [rbox(X - 76, X + 66, y0, y0 + 48, F + 14, R - 14, 18, LID), rbox(X - 58, X + 44, y0 + 44, y0 + 56, F + 28, 92, 12, LID), block(X - 48, X + 34, y0 + 55, y0 + 59, F + 38, 82, PAN, 2)]
    head += [disc(26, 0, 64, LID, (X + 62, y0 + 6, -50), (1, 0, 0), 24, 3), ringed(26, 3, LID, (X + 122, y0 + 6, -50), (1, 0, 0), 24, 6)]
    head += [disc(23, y0 + 46, y0 + 62, LID, (X - 14, 0, 124), (0, 1, 0), 24, 2), disc(27, y0 + 60, y0 + 74, ORNG, (X - 14, 0, 124), (0, 1, 0), 12, 5)]
    head += [disc(5, y0 + 46, y0 + 60, GOLD, (x, 0, z), (0, 1, 0), 6) for x, z in ((X - 66, F + 40), (X + 56, 20), (X - 66, 132))]
    head += [disc(5, 0, 34, STEELY, (X + 96, top + 40, z + 24), (1, 0.7, 0), 8, 1) for z in cz] + [tube([(X + 118, top + 62, cz[0] + 24), (X + 118, top + 62, cz[2] + 24)], 2.6, COPPER, 0, 6)]     # 예열플러그와 이음판
    head += [polyz([(X - 30 + 8 * k, top + 20), (X - 4 + 8 * k, top + 20), (X - 8 + 8 * k, top + 96), (X - 26 + 8 * k, top + 96)], z, z + 6, STEELY, 4) for k, z in ((0, F - 5), (0, R - 4))]           # 들고리
    add("enghead", "E4", *head)
    # ── 5 배기메니폴드 ──
    mx, my = X - 160, top + 32
    ex = [tube([(mx, my, cz[0] - 18), (mx, my, cz[2] + 14)], 24, MANI, 0, 16)]
    ex += [bar((X - 114, my, z), (mx, my, z), 40, 36, MANI, (0, 1, 0)) for z in cz] + [block(X - 124, X - 116, my - 28, my + 28, z - 27, z + 27, MANI, 4) for z in cz]
    ex += [tube([(mx, my, 20), (mx - 12, my - 14, 20), (X - 196, 802, 20)], 25, MANI, 20, 14), rbox(X - 206, X - 194, 764, 840, -18, 58, 8, MANI, "|X")]
    ex += [disc(7, 0, 9, GOLD, (X - 206, y, z), (-1, 0, 0), 6) for y in (773, 831) for z in (-9, 49)]
    add("enghead", "E5", *ex)

    # ── 6 캠축과 타이밍기어: 캠기어, 아이들기어, 분사펌프기어, 밀대와 태핏 ──
    g0, g1 = F - 24, F - 6

    def gear(c, r, n, color=STEELY):
        return [sprocket(r, g1 - g0, color, (*c, (g0 + g1) / 2), n, (0, 0, 1), r * 0.3), *[disc(r * 0.14, g0 - 1, g0 + 2, PAN, (c[0] + r * 0.58 * math.cos(t), c[1] + r * 0.58 * math.sin(t), 0), (0, 0, 1), 12) for t in np.arange(4) * math.pi / 2]]
    cams = gear(cam, 46, 36) + gear(idle, 42, 32, (0.62, 0.64, 0.67)) + gear(inj, 46, 36) + [zdrum(*cam, 15, F - 4, R - 10, STEELY, 16)]
    for i, z in enumerate(np.linspace(F + 26, R - 26, 6)):
        t = i * 2.1
        cams += [side(pill(cam, (cam[0] + 12 * math.cos(t), cam[1] + 12 * math.sin(t)), 19, 12), z - 8, z + 8, STEELY)]
        cams += [disc(12, cam[1] + 26, cam[1] + 58, (0.62, 0.64, 0.67), (cam[0] + 12, 0, z), (0, 1, 0), 16, 1.5), disc(4, cam[1] + 58, top + 74, STEELY, (cam[0] + 12, 0, z), (0, 1, 0), 8)]
    add("engcrank", "E6", *cams)
    # ── 7 크랭크축, 커넥팅로드와 피스톤, 플라이휠과 링기어, 크랭크풀리 ──
    crank = [zdrum(X, Y, 26, F - 46, R + 14, STEELY, 24), sprocket(26, 18, STEELY, (X, Y, (g0 + g1) / 2), 18, (0, 0, 1)), pulley(X, Y, 62, F - 78, F - 58, PAN, 1), disc(20, F - 86, F - 76, STEELY, (X, Y, 0), (0, 0, 1), 6)]
    for k, z in enumerate(cz):
        t = math.radians(90 + 120 * k); px, py = X + 34 * math.cos(t), Y + 34 * math.sin(t); ox, oy = 2 * X - px, 2 * Y - py
        piston = Y + 34 * math.sin(t) + 104
        crank += [zdrum(px, py, 21, z - 13, z + 13, STEELY, 20), *[side(pill((px, py), (ox, oy), 30, 44), z + a, z + a + 13, (0.50, 0.52, 0.55)) for a in (-27, 14)]]
        crank += [side(pill((px, py), (X, piston), 30, 15), z - 9, z + 9, (0.62, 0.64, 0.67)), zdrum(X, piston, 11, z - 30, z + 30, STEELY, 14)]
        crank += [disc(37.5, piston - 24, piston + 30, (0.74, 0.745, 0.74), (X, 0, z), (0, 1, 0), 32, 3), *[ringed(37.6, 1.6, PAN, (X, piston + 22 - 8 * j, z), (0, 1, 0), 32, 5) for j in range(3)]]
    fw = [drum(110, 188, 250, PAN, (X, Y, 0), n=40, c=6), sprocket(127, 22, RUST, (X, Y, 211), 78, (0, 0, 1)), zdrum(X, Y, 40, 249, 256, STEELY, 28, 2)] + [nut(X + 27 * math.cos(t), Y + 27 * math.sin(t), 256, 1, 7, GOLD) for t in np.arange(6) * math.pi / 3]
    add("engcrank", "E7", *crank, *fw)

    # ── 8 윤활: 옆에 달린 오일필터, 빨아올리는 관, 바깥 오일관, 유량계 ──
    oy = Y + 8
    oil = [disc(17, 104, 132, BODY, (X, oy, 118), (1, 0, 0), 20, 2), disc(36, 132, 206, LID, (X, oy, 118), (1, 0, 0), 32, 7), *[disc(36.8, 184, 190, LID, (X, oy, 118), (1, 0, 0), 14)], ringed(36, 2.2, RUBBER, (X + 134, oy, 118), (1, 0, 0), 30, 6)]
    oil += [tube([(X + 60, Y - 40, F + 14), (X + 60, Y - 96, F + 20), (X + 10, Y - 100, F + 90), (X, Y - 102, 60)], 9, STEELY, 24, 10), disc(26, Y - 116, Y - 104, STEELY, (X, 0, 62), (0, 1, 0), 24, 3)]
    oil += [tube([(X + 116, Y + 64, 74), (X + 138, Y + 44, 74), (X + 138, Y - 20, 60), (X + 122, Y - 26, 34)], 4.5, STEELY, 14, 8), *[disc(9, -7, 7, GOLD, (X + a, Y + b, z), (1, 0, 0), 10, 2) for a, b, z in ((114, 64, 74), (122, -26, 34))]]
    oil += [tube([(X + 112, Y - 34, 92), (X + 128, Y + 20, 92), (X + 122, Y + 96, 92)], 6, STEELY, 20, 8), ringed(13, 3.4, ORNG, (X + 121, Y + 114, 92), (0, 0, 1), 18, 6), disc(8, 104, 124, GOLD, (X, Y - 26, 150), (1, 0, 0), 6, 1), disc(6, 124, 134, LID, (X, Y - 26, 150), (1, 0, 0), 12)]
    add("englube", "E8", *oil)

    # ── 9 냉각: 워터펌프, 온도조절기 뚜껑, 팬 풀리와 벨트 (팬은 yr8d.py가 붙인다) ──
    wz = F - 48
    wp = [polyz([(FX - 62, FY - 34), (FX + 48, FY - 40), (FX + 62, FY + 14), (FX + 20, FY + 58), (FX - 78, FY + 62), (FX - 86, FY + 10)], wz - 2, F - 26 - 1, CAST, 14), zdrum(FX, FY, 34, wz - 12, wz, CAST, 26, 4), zdrum(FX, FY, 13, wz - 34, wz - 10, STEELY, 16)]
    tx = X - 40
    wp += [rbox(tx - 34, tx + 34, FY + 40, top + 60, wz - 6, F - 28, 9, CAST), rbox(tx - 36, tx + 36, top + 60, top + 68, wz - 8, F - 26, 7, CAST), tube([(tx, top + 66, wz + 8), (tx - 6, top + 76, wz - 6), (X - 56, 918, -166)], 15, CAST, 14, 14)]
    wp += [tube([(FX + 34, FY - 20, wz + 10), (FX + 74, FY - 62, wz + 4), (X + 130, 704, -140)], 16, CAST, 20, 14), disc(7, 0, 26, GOLD, (tx + 34, FY + 52, wz + 8), (1, 0.3, 0), 8, 1)]
    wp += [pulley(FX, FY, 52, wz - 30, wz - 10, PAN, 1)]
    ax, ay = X - 166, Y + 212                              # 발전기 축
    wp += [belt([(X, Y, 58), (FX, FY, 48), (ax, ay, 30)], wz - 20, 11, 8, RUBBER)]
    add("engcool", "E9", *wp)

    # ── 10 연료분사펌프: 네모난 몸통, 옆 점검창, 위의 토출밸브 셋 ──
    pz0, pz1 = F + 2, 34.0
    x0, x1, yb, yt = X + 118, X + 184, Y + 22, Y + 142
    pu = [rbox(x0, x1, yb, yt, pz0 + 6, pz1, 8, PUMP), zdrum(*inj, 46, pz0 - 2, pz0 + 10, PUMP, 26, 2), block(x1 - 1, x1 + 5, yb + 38, yt - 16, pz0 + 22, pz1 - 14, PAN, 3), *[disc(4, 0, 9, GOLD, (x1 + 1, y, z), (1, 0, 0), 6) for y in (yb + 44, yt - 22) for z in (pz0 + 28, pz1 - 20)]]
    pu += [disc(14, x1 - x0 - 8, x1 - x0 + 14, PUMP, (x0, yb + 20, -30), (1, 0, 0), 16, 2), block(x0 + 6, x1 - 6, yb - 8, yb, pz0 + 16, pz1 - 10, PUMP, 2)]
    dz = [-62.0, -32.0, -2.0]
    pu += [j for z in dz for j in (disc(12, yt - 2, yt + 14, STEELY, (X + 152, 0, z), (0, 1, 0), 6), disc(8, yt + 14, yt + 26, STEELY, (X + 152, 0, z), (0, 1, 0), 12))]
    add("engfuel", "E10", *pu)
    # ── 11 가버너: 펌프 뒤에 붙은 주물 통, 정지 솔레노이드, 레버 받침 ──
    gv = [rbox(x0 + 2, x1 + 2, yb - 4, yt - 4, pz1, pz1 + 44, 14, CAST), rbox(x0 + 12, x1 - 6, yt - 8, yt + 14, pz1 + 4, pz1 + 36, 6, CAST), disc(19, 0, 46, LID, (X + 184, yb + 78, pz1 + 22), (1, 0, 0), 22, 3), disc(24, -4, 3, STEELY, (X + 186, yb + 78, pz1 + 22), (1, 0, 0), 20)]
    gv += [tube([(X + 228, yb + 82, pz1 + 22), (X + 240, yb + 92, pz1 + 20), (X + 236, yb + 122, pz1 + 12)], 3, RUBBER, 8, 6), block(X + 228, X + 246, yb + 120, yb + 140, pz1 + 2, pz1 + 22, LID, 3)]
    gv += [polyz([(x0 + 14, yb + 20), (x1 + 20, yb + 20), (x1 + 26, yb + 58), (x1 + 6, yb + 48), (x0 + 14, yb + 48)], pz1 + 45, pz1 + 49, GOLD, 4), bar((X + 170, yb + 34, pz1 + 54), (X + 196, yb + 70, pz1 + 54), 12, 5, STEELY, (0, 0, 1)), disc(8, pz1 + 44, pz1 + 60, STEELY, (X + 170, yb + 34, 0), (0, 0, 1), 12), disc(9, yt + 12, yt + 24, GOLD, (X + 150, 0, pz1 + 20), (0, 1, 0), 6)]
    add("engfuel", "E11", *gv)
    # ── 12 연료분사밸브(인젝터)와 고압관, 리턴호스 ──
    iv = []
    for z, d in zip(cz, dz):
        ix, iy = X + 86, top + 58
        iv += [disc(12, 0, 30, STEELY, (ix, iy, z - 12), (0.18, 1, 0), 6), disc(8.5, 28, 54, STEELY, (ix, iy, z - 12), (0.18, 1, 0), 14, 2), disc(11, 34, 44, GOLD, (ix, iy, z - 12), (0.18, 1, 0), 6)]
        iv += [tube([(X + 152, yt + 24, d), (X + 158, yt + 80, d), (X + 146, iy + 60, (d + z) / 2), (X + 112, iy + 88, z - 12), (ix + 10, iy + 52, z - 12)], 4.2, STEELY, 26, 8), disc(9, yt + 22, yt + 36, GOLD, (X + 152, 0, d), (0, 1, 0), 6)]
    iv += [rbox(X + 136, X + 164, yt + 62, yt + 74, dz[0] - 8, dz[2] + 12, 3, STEELY), tube([(X + 92, top + 88, cz[0] - 12), (X + 78, top + 96, 0), (X + 92, top + 88, cz[1] - 12), (X + 78, top + 96, 86), (X + 92, top + 88, cz[2] - 12), (X + 122, top + 82, 140), (X + 160, Y + 170, 96), (X + 158, yt + 24, pz1 + 20)], 4, RUBBER, 16, 8)]
    add("engfuel", "E12", *iv)

    # ── 13 시동모터: 굵은 모터 위에 솔레노이드, 피니언이 링기어를 문다 ──
    st = [zdrum(sx, sy, 34, 44, 132, CAST, 28, 5), zdrum(sx, sy, 27, 34, 46, LID, 24, 3), zdrum(sx, sy, 31, 131, R + 2, CAST, 26, 3), polyz([(sx - 44, sy - 30), (sx + 24, sy - 34), (sx + 34, sy + 4), (sx + 14, sy + 32), (sx - 40, sy + 36)], R - 8, R + 2, CAST, 10)]
    st += [zdrum(sx - 34, sy + 38, 19, 62, 150, LID, 22, 3), zdrum(sx - 34, sy + 38, 6, 48, 62, COPPER, 8), zdrum(sx - 18, sy + 50, 4, 52, 62, COPPER, 8), sprocket(15, 22, STEELY, (sx, sy, 206), 10, (0, 0, 1)), zdrum(sx, sy, 8, R, 218, STEELY, 12)]
    st += [zdrum(sx + 34 * 0.7 * a, sy + 34 * 0.7 * b, 4, 38, 46, GOLD, 6) for a, b in ((1, 1), (-1, -1))]
    add("engelec", "E13", *st)
    # ── 14 발전기와 조정 받침 ──
    al = [zdrum(ax, ay, 47, wz + 2, F + 40, CAST, 32, 9), *[zdrum(ax, ay, 48.5, z, z + 8, LID, 32) for z in (wz + 34,)], zdrum(ax, ay, 40, F + 38, F + 48, LID, 26, 4), pulley(ax, ay, 34, wz - 30, wz - 10, PAN, 1), zdrum(ax, ay, 11, wz - 36, wz - 28, STEELY, 6)]
    al += [bar((ax + 36 * math.cos(t), ay + 36 * math.sin(t), wz + 1), (ax + 20 * math.cos(t), ay + 20 * math.sin(t), wz + 1), 7, 3, PAN, (0, 0, 1)) for t in np.arange(12) * math.pi / 6]
    al += [bar((ax + 14, ay - 42, wz + 20), (X - 146, Y + 152, wz + 20), 22, 14, CAST, (0, 0, 1)), zdrum(X - 148, Y + 152, 9, wz + 4, F + 4, GOLD, 6), tube([(ax + 30, ay + 44, wz + 6), (X - 96, Y + 258, wz + 6), (tx - 30, top + 44, wz + 2)], 6, LID, 40, 6)]
    add("engelec", "E14", *al)
    return out
