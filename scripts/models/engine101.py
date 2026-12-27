"""4TN101FDT 엔진 (콤바인 YH6140 · YH7140, 트랙터 YT6135 · YT6145). combine.py가 불러 쓴다.

무엇을 보고 그렸나
- 정비대에 올린 YH6140 엔진의 네 면 사진: 온통 검은 칠, 흰 플라스틱 팬 날개 7장, 은색 발전기와 텐셔너, 녹슨 터빈과 배기매니폴드, 주황색 마개.
- 부품책은 트랙터 YT6135 · YT6145 엔진 책(4TN101FDT)의 Fig.1~36. 콤바인 엔진 책은 등록되어 있지 않다. 그림 하나에 조각 하나이고 이름은 T와 그림 번호다.

좌표: 크랭크축이 z와 나란하고 팬이 -z, 플라이휠이 +z, 위가 +y. 흡기 · 연료펌프 · 오일필터가 +x, 배기 · 터빈이 -x (팬 쪽에서 볼 때 발전기가 왼쪽 위).
"""
import math

import numpy as np

from kit import *  # noqa: F403

PAINT, LID = (0.165, 0.175, 0.20), (0.125, 0.13, 0.145)
RUST, CAPC = (0.42, 0.33, 0.27), (0.90, 0.33, 0.09)


def z2(x, y, r, a, b, color, n=18, c=0.0):
    return drum(r, a, b, color, (x, y, 0), n=n, c=c)


def cap(at, axis, r=22):
    """주황색 플라스틱 마개."""
    return join(disc(r, 0, 12, CAPC, at, axis, 18, 3), disc(r * 0.34, 12, 20, CAPC, at, axis, 8))


def engine(X, Y, A, B, fan):
    """그림 번호 → 조각들. X, Y는 크랭크축, A는 기어케이스 앞면, B는 플라이휠 쪽 끝, fan은 팬 가운데의 z."""
    F, R = A + 40, B - 30                               # 블럭의 앞뒤
    cz = [F + 62 + (R - F - 124) / 3 * i for i in range(4)]
    out = {}

    # 1 실린더블럭: 옆에 세로 갈비와 막음 마개, 앞은 기어케이스 자리
    blk = [block(X - 126, X + 126, Y - 56, Y + 210, F, R, PAINT, 10), block(X - 146, X + 146, Y - 112, Y - 44, F, R, PAINT, 10), block(X - 138, X + 138, Y + 176, Y + 210, F, R, PAINT, 5)]
    blk += [block(X + s * 126 - 11, X + s * 126 + 11, Y - 80, Y + 186, z - 8, z + 8, PAINT, 4) for s in (-1, 1) for z in np.linspace(F + 14, R - 14, 6)]
    blk += [disc(24, 122, 134, STEEL, (X, Y + 60, z), (s, 0, 0), 16, 3) for s in (-1, 1) for z in cz]
    blk += [side(gon((X, Y + 40), 192, 16), A - 16, F, PAINT), side([(X - 176, Y - 104), (X + 176, Y - 104), (X + 192, Y + 40), (X + 128, Y + 214), (X - 128, Y + 214), (X - 192, Y + 40)], A - 26, A - 14, PAINT)]
    blk += [nut(X + 178 * math.cos(t), Y + 40 + 178 * math.sin(t), A - 26, -1, 8, IRON) for t in np.arange(14) * math.pi / 7]
    blk += [cap((X + 150, Y - 30, A - 26), (0, 0, -1), 24)]
    out["1"] = blk
    # 2 플라이휠: 링기어가 둘린 녹슨 원판과 가운데 볼트
    fw = [sprocket(196, 22, RUST, (X, Y, B + 26), 72, (0, 0, 1)), spin([(0, B + 12), (186, B + 12), (186, B + 40), (150, B + 46), (120, B + 40), (92, B + 40), (84, B + 50), (0, B + 50)], RUST, (X, Y, 0), n=44)]
    out["2"] = fw + [nut(X + 48 * math.cos(t), Y + 48 * math.sin(t), B + 50, 1, 10, IRON) for t in np.arange(8) * math.pi / 4] + [nut(X + 168 * math.cos(t), Y + 168 * math.sin(t), B + 44, 1, 7, IRON) for t in np.arange(6) * math.pi / 3]
    # 3 오일섬프: 앞이 깊은 기름받이와 드레인
    pan = [[(X - 146 * k, y, a), (X + 146 * k, y, a), (X + 146 * k, y, b), (X - 146 * k, y, b)] for y, k, a, b in ((Y - 112, 1, F, R), (Y - 126, 1, F, R), (Y - 132, 0.92, F + 12, R - 12), (Y - 200, 0.86, F + 22, R - 40), (Y - 286, 0.76, F + 40, R - 170))]
    out["3"] = [loft(pan, LID), drum(15, F + 28, F + 44, STEEL, (X, Y - 240, 0), n=6), sweep([(X + 130, Y - 60, F + 150), (X + 176, Y + 40, F + 150), (X + 172, Y + 170, F + 160)], 5, YELLOW, 6), ringed(15, 5, YELLOW, (X + 172, Y + 186, F + 160), (0, 0, 1), 14, 6)]
    # 4 플라이휠하우징: 어깨가 진 넓은 판, 위 양쪽 귀에 주황 마개
    hw = [(X - 232, Y - 150), (X - 200, Y - 206), (X + 200, Y - 206), (X + 232, Y - 150), (X + 236, Y + 120), (X + 190, Y + 236), (X - 190, Y + 236), (X - 236, Y + 120)]
    out["4"] = [side(hw, R, R + 26, PAINT), ringed(214, 13, PAINT, (X, Y, B + 6), (0, 0, 1), 44, 8), spin([(200, R + 20), (216, R + 20), (216, B + 34), (200, B + 34), (200, R + 20)], PAINT, (X, Y, 0), n=44),
                *[cap((X + s * 196, Y + 168, R + 26), (0, 0, 1)) for s in (-1, 1)], *[bar((X + s * 214, Y - 130, R - 20), (X + s * 214, Y + 60, R - 20), 26, 54, PAINT, (1, 0, 0)) for s in (-1, 1)], *[nut(X + s * 222, y, R + 26, 1, 10, IRON) for s in (-1, 1) for y in (Y - 120, Y - 30, Y + 70)]]
    # 5 구동장치: 앞 기어케이스 속의 기어들
    out["5"] = [sprocket(r, 24, IRON, (x, y, A + 8), n, (0, 0, 1), r * 0.36) for x, y, r, n in ((X, Y, 58, 24), (X - 60, Y + 104, 62, 26), (X + 64, Y + 116, 84, 34), (X + 128, Y + 20, 50, 20), (X - 104, Y - 8, 46, 18))]
    # 6 캠축
    out["6"] = [z2(X + 64, Y + 116, 21, A + 20, R - 8, STEEL, 14), *[z2(X + 64 + 8 * math.cos(i * 1.7), Y + 116 + 8 * math.sin(i * 1.7), 27, z - 11, z + 11, GREY, 16) for i, z in enumerate(np.linspace(F + 40, R - 40, 8))]]
    # 7 연결로드 · 8 피스톤 · 9 크랭크축
    sgn = [1, -1, -1, 1]
    out["7"] = [g for s, z in zip(sgn, cz) for g in (side(pill((X, Y + s * 44), (X, Y + 152 + s * 44), 40, 24), z - 13, z + 13, GREY), z2(X, Y + 152 + s * 44, 15, z - 26, z + 26, STEEL, 12))]
    out["8"] = [g for s, z in zip(sgn, cz) for g in (disc(51, Y + 124 + s * 44, Y + 198 + s * 44, SILVER, (X, 0, z), n=26, c=4), *[ringed(51, 2.4, IRON, (X, Y + 180 + s * 44 - 9 * k, z), (0, 1, 0), 26, 5) for k in range(3)])]
    out["9"] = [z2(X, Y, 36, A - 20, B + 12, STEEL, 20), *[g for s, z in zip(sgn, cz) for g in (z2(X, Y + s * 44, 29, z - 24, z + 24, STEEL, 16), *[side(pill((X, Y + s * 44), (X, Y - s * 44), 48, 62), z + k, z + k + 13, IRON) for k in (-38, 25)])]]
    # 10 밸런서: 크랭크축 밑의 두 축
    out["10"] = [block(X - 84, X + 84, Y - 176, Y - 126, cz[1] - 40, cz[2] + 40, CASE, 8), *[z2(X + s * 42, Y - 152, 26, cz[1] - 66, cz[2] + 66, STEEL, 16, 4) for s in (-1, 1)], *[sprocket(38, 16, IRON, (X + s * 42, Y - 152, cz[1] - 76), 16, (0, 0, 1), 14) for s in (-1, 1)]]
    # 11 실린더헤드: 앞뒤에 드는 고리
    hooks = [side([(x - 22, Y + 300), (x + 22, Y + 300), (x + 26, Y + 430), (x + 14, Y + 446), (x - 14, Y + 446), (x - 26, Y + 430)], z - 5, z + 5, FRAME) for x, z in ((X - 116, F - 8), (X + 60, R + 34))]
    out["11"] = [block(X - 122, X + 122, Y + 210, Y + 304, F, R, PAINT, 6), *[disc(9, 122, 130, IRON, (X, Y + 256, z), (s, 0, 0), 6) for s in (-1, 1) for z in np.linspace(F + 30, R - 30, 7)], *hooks, *[disc(15, z - 6, z + 6, LID, (x, Y + 424, 0), (0, 0, 1), 14) for x, z in ((X - 116, F - 8), (X + 60, R + 34))]]
    # 12 로커암: 헤드커버 속 축과 팔
    out["12"] = [z2(X - 34, Y + 330, 12, F + 24, R - 24, STEEL, 12), *[bar((X - 74, Y + 326, z + k), (X + 14, Y + 326, z + k), 22, 15, GREY) for z in cz for k in (-22, 22)], *[disc(8, Y + 296, Y + 326, SILVER, (X - 74 + d, 0, z + k), n=8) for z in cz for k in (-22, 22) for d in (0, 88)]]
    # 13 헤드커버: 넓적한 검은 덮개, 앞쪽에 주황 주입구, 뒤쪽 브리더
    lid = lambda y, g: [(X - 116 + g, y, F + 4 + g), (X + 116 - g, y, F + 4 + g), (X + 116 - g, y, R - 4 - g), (X - 116 + g, y, R - 4 - g)]
    out["13"] = [loft([lid(Y + 304, 0), lid(Y + 370, 4), lid(Y + 378, 12)], LID), loft([lid(Y + 378, 20), lid(Y + 392, 22), lid(Y + 396, 28)], LID), *[nut_y(X + s * 100, Y + 378, z) for s in (-1, 1) for z in np.linspace(F + 24, R - 24, 6)],
                 disc(30, Y + 392, Y + 408, CAPC, (X - 44, 0, F + 70), n=22, c=4), bar((X - 70, Y + 412, F + 70), (X - 18, Y + 412, F + 70), 10, 12, CAPC), block(X + 6, X + 86, Y + 396, Y + 414, R - 190, R - 60, LID, 6), hose([(X + 84, Y + 404, R - 120), (X + 150, Y + 380, R - 100), (X + 172, Y + 250, R - 80)], 13, RUBBER, 14, 10, 16)]
    # 14 흡입스로틀: 흡기 덕트 앞의 은색 뭉치 (인터쿨러 호스가 물린다)
    sx, sz = X + 214, F + 126
    out["14"] = [z2(sx, Y + 312, 46, sz - 38, sz + 34, SILVER, 24, 5), z2(sx, Y + 312, 38, sz - 78, sz - 38, LID, 22), ringed(40, 4, STEEL, (sx, Y + 312, sz - 64), (0, 0, 1), 24, 6), block(sx + 36, sx + 96, Y + 280, Y + 350, sz - 34, sz + 30, LID, 8), block(sx + 60, sx + 90, Y + 256, Y + 282, sz - 16, sz + 14, BLACK, 4)]
    # 15 배기매니폴드
    out["15"] = [tube([(X - 176, Y + 238, F + 40), (X - 180, Y + 238, R - 40)], 32, RUST, 0, 18), *[bar((X - 122, Y + 246, z), (X - 172, Y + 240, z), 54, 44, RUST) for z in cz], *[block(X - 134, X - 124, Y + 212, Y + 280, z - 42, z + 42, RUST, 5) for z in cz], *[hexbolt((X - 134, Y + y, z + k), (-1, 0, 0), 8, 9, IRON) for z in cz for y, k in ((222, 32), (270, -32))], disc(38, 0, 34, RUST, (X - 178, Y + 262, F + 132), (0, 1, 0), 20)]
    # 19 터빈: 앞이 압축기(검은), 뒤가 배기(녹슨 쇠). 압축기 관은 위로 꺾인다
    tx, ty, tz = X - 206, Y + 356, F + 116
    out["19"] = [spin([(26, tz - 74), (58, tz - 74), (74, tz - 62), (88, tz - 38), (90, tz - 18), (76, tz + 2), (40, tz + 12)], IRON, (tx, ty, 0), n=30, soft=True), spin([(38, tz + 10), (40, tz + 34), (72, tz + 40), (86, tz + 60), (82, tz + 88), (60, tz + 100), (52, tz + 104)], RUST, (tx, ty, 0), n=30, soft=True),
                 spin([(0, tz - 126), (38, tz - 126), (42, tz - 118), (36, tz - 104), (34, tz - 74)], IRON, (tx, ty, 0), n=26), tube([(tx - 58, ty - 20, tz - 34), (tx - 66, ty + 90, tz - 38), (tx - 40, ty + 128, tz - 70)], 27, LID, 44, 18), ringed(29, 4, STEEL, (tx - 48, ty + 118, tz - 58), (0.4, 0.62, -0.6), 22, 6),
                 bar((tx + 8, ty - 60, tz + 66), (X - 178, Y + 294, tz + 40), 56, 50, RUST), ringed(44, 5, STEEL, (tx, ty, tz + 24), (0, 0, 1), 26, 6), disc(20, 0, 46, GREY, (tx - 82, ty - 46, tz - 96), (0, 0, 1), 16, 4), sweep([(tx - 82, ty - 46, tz - 50), (tx - 84, ty - 40, tz + 52)], 4, STEEL, 6),
                 tube([(tx + 20, ty - 38, tz + 22), (X - 150, Y + 190, tz + 24), (X - 134, Y + 70, tz + 40)], 11, STEEL, 40, 10), tube([(tx - 6, ty + 36, tz + 22), (tx - 10, ty + 62, tz + 40), (X - 138, Y + 300, tz + 150), (X - 134, Y + 110, tz + 170)], 6, BRASS, 30, 8)]
    # 16 배기파이프: 터빈 뒤에 띠로 물린 관과 네모 플랜지
    out["16"] = [spin([(48, tz + 100), (56, tz + 104), (58, tz + 116), (46, tz + 122), (42, tz + 176), (44, tz + 196)], RUST, (tx, ty, 0), n=26, soft=True), ringed(56, 7, STEEL, (tx, ty, tz + 110), (0, 0, 1), 28, 6), flange((tx, ty, tz + 200), (0, 0, 1), 118, 13, RUST, bolts=False)]
    # 18 EGR: 매니폴드 뒤 끝에서 엔진 뒤를 돌아 흡기 쪽으로 가는 관, 흡기 덕트와 밸브
    ez = R - 60
    out["18"] = [tube([(X - 178, Y + 230, ez), (X - 196, Y + 150, ez + 10), (X - 190, Y + 236, R + 60), (X - 60, Y + 320, R + 76), (X + 90, Y + 320, R + 74), (X + 178, Y + 296, R + 34)], 24, PAINT, 56, 16), *[flange(p, a, 74, 10, PAINT, (0, 0, 1)) for p, a in (((X - 178, Y + 204, ez), (0, 1, 0)), ((X + 182, Y + 294, R + 26), (0.8, -0.2, -0.6)))],
                 loft([[(X + 122, Y + 222, z), (X + 176, Y + 222, z), (X + 186, Y + 286, z), (X + 122, Y + 300, z)] for z in (F + 40, R - 60)], PAINT), tube([(X + 176, Y + 272, F + 210), (sx, Y + 312, F + 190), (sx, Y + 312, sz + 30)], 36, PAINT, 40, 18), z2(X + 202, Y + 296, 30, F + 214, F + 300, SILVER, 18, 4), block(X + 176, X + 236, Y + 326, Y + 366, F + 226, F + 292, LID, 6), *[hexbolt((X + 184, Y + 288, z), (0.3, 1, 0), 8, 9, IRON) for z in np.linspace(F + 60, R - 90, 5)]]
    # 17 EGR 쿨러: 흡기 위에 누운 네모 관
    out["17"] = [bar((X + 206, Y + 262, F + 310), (X + 206, Y + 262, R + 18), 60, 62, GREY), *[bar((X + 206, Y + 262, z), (X + 206, Y + 262, z + 10), 82, 80, PAINT) for z in (F + 304, R + 14)], *[disc(11, 0, 44, STEEL, (X + 236, Y + 272, z), (1, 0, 0), 12) for z in (F + 334, R - 14)], *[nut(X + 206 + dx, Y + 262 + dy, R + 24, 1, 7, IRON) for dx in (-32, 32) for dy in (-30, 30)]]
    # 21 오일펌프 (앞 기어케이스 밑) · 22 오일쿨러와 필터
    out["21"] = [spin([(0, A - 44), (58, A - 44), (64, A - 38), (64, A - 24), (0, A - 24)], CASE, (X - 104, Y - 8, 0), n=26), *[nut(X - 104 + 54 * math.cos(t), Y - 8 + 54 * math.sin(t), A - 44, -1, 6, IRON) for t in np.arange(5) * math.pi * 2 / 5]]
    ox, oz = X + 188, F + 92
    out["22"] = [block(X + 126, X + 164, Y + 20, Y + 150, oz - 66, oz + 76, PAINT, 8), *[block(X + 164, X + 206, Y + 48 + k * 13, Y + 56 + k * 13, oz - 54, oz + 60, CASE, 3) for k in range(7)], block(X + 130, X + 236, Y - 26, Y + 26, oz - 44, oz + 44, PAINT, 10), disc(43, Y - 196, Y - 40, BLACK, (ox + 6, 0, oz), n=30, c=12), disc(45, Y - 42, Y - 28, CASE, (ox + 6, 0, oz), n=30), *[hexbolt((X + 206, Y + y, oz + k), (1, 0, 0), 8, 8, IRON) for y in (40, 146) for k in (-58, 64)]]
    # 23 냉각수: 앞의 물펌프, 온도조절기와 굵은 주입구
    out["23"] = [spin([(0, A - 74), (30, A - 74), (34, A - 52), (80, A - 44), (86, A - 28), (0, A - 28)], CASE, (X + 66, Y + 116, 0), n=28), pulley(X + 66, Y + 116, 54, A - 108, A - 78, LID, 4), block(X - 40, X + 60, Y + 244, Y + 316, A - 30, F, PAINT, 10), tube([(X + 18, Y + 300, A - 10), (X + 22, Y + 352, A - 30), (X + 60, Y + 376, A - 92)], 31, PAINT, 34, 18), ringed(33, 4, STEEL, (X + 56, Y + 372, A - 80), (0.35, 0.25, -0.9), 22, 6),
                 hose([(X + 236, Y + 268, F + 334), (X + 256, Y + 200, F + 280), (X + 210, Y + 176, F + 170), (X + 120, Y + 262, A + 6)], 11, RUBBER, 12, 8, 26), hose([(X + 236, Y + 268, R - 14), (X + 262, Y + 190, R - 60), (X + 180, Y + 120, R - 90)], 11, RUBBER, 12, 8, 18)]
    # 24 팬벨트: 흰 날개 7장, 크랭크 풀리, 텐셔너, 아이들러, 벨트
    fx, fy, fz = X - 50, Y + 165, fan                     # 앞에서 찍은 사진의 크랭크 풀리 · 발전기 · 팬으로 잰 자리
    ax, ay = X + 196, Y + 262                             # 발전기
    nx, ny = X + 176, Y + 74                              # 텐셔너
    wing = lambda t: loft([[(fx + r * math.cos(t + a) - u * math.sin(t + a), fy + r * math.sin(t + a) + u * math.cos(t + a), fz + z + th) for u, z, th in ((-w, -h, 0), (w, h, 0), (w, h, 5), (-w, -h, 5))] for r, w, h, a in ((84, 30, 20, 0), (150, 44, 22, 0.03), (220, 56, 21, 0.07), (268, 60, 19, 0.10), (276, 50, 16, 0.11))], TINE)
    out["24"] = [*[wing(t) for t in np.arange(7) * math.pi * 2 / 7 + 0.2], spin([(0, fz - 16), (82, fz - 16), (96, fz - 8), (96, fz + 14), (0, fz + 14)], TINE, (fx, fy, 0), n=32), spin([(0, fz - 26), (12, fz - 26), (18, fz - 22), (74, fz - 22), (74, fz - 15), (0, fz - 15)], RUST, (fx, fy, 0), n=30), *[nut(fx + 32 * math.cos(t), fy + 32 * math.sin(t), fz - 22, -1, 10, STEEL) for t in np.arange(4) * math.pi / 2 + 0.6],
                 z2(fx, fy, 30, fz + 14, A - 78, STEEL, 18), pulley(fx, fy, 66, A - 108, A - 78, LID, 4), z2(fx, fy, 44, A - 78, A - 26, PAINT, 20, 4), side(pill((fx, fy), (X, Y + 60), 70, 40), A - 44, A - 26, PAINT), pulley(X, Y, 96, A - 112, A - 72, LID, 4), spin([(0, A - 126), (34, A - 126), (40, A - 112), (0, A - 112)], IRON, (X, Y, 0), n=20),
                 pulley(nx, ny, 40, A - 108, A - 78, STEEL, 1), spin([(0, A - 78), (50, A - 78), (56, A - 68), (56, A - 26), (0, A - 26)], SILVER, (nx + 14, ny - 62, 0), n=26), side(pill((nx, ny), (nx + 14, ny - 62), 26, 34), A - 78, A - 62, SILVER), pulley(X + 96, Y - 52, 32, A - 108, A - 78, STEEL, 1),
                 belt([(X, Y, 96), (X + 96, Y - 52, 32), (nx, ny, 40), (ax, ay, 36), (fx, fy, 66), (X + 66, Y + 116, 54)], A - 93, 28, 7)]
    # 25 연료공급펌프: 블럭 옆 기어 뒤
    px, py = X + 150, Y + 96
    out["25"] = [z2(px, py, 44, F + 176, F + 214, CASE, 22, 5), block(px - 34, px + 40, py - 40, py + 44, F + 214, F + 290, CASE, 9), *[z2(px + 10, py + s * 30, 17, F + 290, F + 316, STEEL, 14, 3) for s in (-1, 1)], block(px + 30, px + 66, py - 6, py + 28, F + 226, F + 262, LID, 5), *[disc(9, py + 44, py + 62, STEEL, (px + k, 0, F + 246), n=10) for k in (-12, 22)]]
    # 26 커먼레일 · 27 인젝터 · 28 고압파이프
    rx, ry = X + 146, Y + 326
    out["26"] = [tube([(rx, ry, F + 60), (rx, ry, R - 70)], 17, STEEL, 0, 14), *[disc(9, 0, 24, SILVER, (rx, ry, z), (-0.7, 0.7, 0), 8) for z in cz], z2(rx, ry, 14, F + 26, F + 60, LID, 14), z2(rx, ry, 12, R - 70, R - 40, GREY, 12), *[bar((rx, ry, z), (X + 122, Y + 292, z), 20, 14, FRAME, (0, 0, 1)) for z in (cz[0] + 50, cz[3] - 50)]]
    out["27"] = [g for z in cz for g in (disc(13, Y + 300, Y + 408, STEEL, (X + 44, 0, z), n=14, c=3), disc(16, Y + 408, Y + 436, LID, (X + 44, 0, z), n=14, c=4), bar((X + 44, Y + 398, z), (X + 74, Y + 398, z), 22, 12, IRON))]
    out["28"] = [*[sweep([(rx - 14, ry + 14, z), (rx - 26, ry + 60, z), (X + 84, ry + 78, z), (X + 58, Y + 396, z)], 4.5, SILVER, 8) for z in cz], sweep([(px + 10, py + 62, F + 246), (px + 14, py + 150, F + 236), (rx + 30, ry - 20, F + 170), (rx + 14, ry, F + 150)], 5, SILVER, 8)]
    # 29 시동모터: 흡기 쪽 뒤 아래, 하우징에 물린다
    mx, my = X + 176, Y - 44
    out["29"] = [z2(mx, my, 48, R - 214, R - 60, BLACK, 26, 8), z2(mx, my, 38, R - 60, R + 2, IRON, 22, 4), z2(mx + 14, my + 72, 27, R - 190, R - 74, BLACK, 18, 5), side(pill((mx, my), (mx + 14, my + 72), 50, 32), R - 74, R - 60, IRON), *[disc(7, 0, 26, STEEL, (mx + 14 + k, my + 72, R - 190), (0, 0, -1), 8) for k in (-12, 12)], *[nut(mx + s * 56, my, R - 4, -1, 10, IRON) for s in (-1, 1)]]
    # 30 발전기: 구멍 난 은색 통
    slots = [block(ax + 60 * math.cos(t) - 8, ax + 60 * math.cos(t) + 8, ay + 60 * math.sin(t) - 8, ay + 60 * math.sin(t) + 8, A - 74, A - 68, BLACK, 3) for t in np.arange(12) * math.pi / 6]
    out["30"] = [spin([(0, A - 72), (46, A - 72), (72, A - 60), (78, A - 48), (78, A - 24), (74, A - 20)], SILVER, (ax, ay, 0), n=34, soft=True), z2(ax, ay, 74, A - 20, A + 6, GREY, 34), spin([(74, A + 6), (78, A + 10), (78, A + 34), (66, A + 48), (0, A + 50)], SILVER, (ax, ay, 0), n=34, soft=True), *slots, pulley(ax, ay, 36, A - 108, A - 78, STEEL, 4),
                 *[bar(p, q, 26, 22, w) for p, q, w in (((ax - 74, ay + 24, A - 10), (X + 100, Y + 250, A - 10), PAINT), ((ax - 10, ay - 76, A - 10), (X + 150, Y + 130, A - 10), PAINT))], *[disc(13, A - 40, A + 14, SILVER, (ax + dx, ay + dy, 0), (0, 0, 1), 14) for dx, dy in ((-78, 26), (-8, -84))], block(ax - 20, ax + 26, ay + 10, ay + 44, A + 48, A + 62, LID, 5)]
    # 31 예열플러그
    out["31"] = [g for z in cz for g in (disc(6, 0, 30, STEEL, (X + 122, Y + 286, z - 34), (0.8, 0.6, 0), 8), disc(9, 30, 40, BLACK, (X + 122, Y + 286, z - 34), (0.8, 0.6, 0), 10))]
    # 32 하네스: 흡기 쪽을 가로지르는 굵은 묶음과 위로 가는 가지
    loom = [(X + 170, Y + 196, F + 20), (X + 236, Y + 150, F + 190), (X + 240, Y + 160, R - 90), (X + 150, Y + 210, R + 44), (X - 40, Y + 270, R + 62)]
    out["32"] = [sweep(curve(loom, 40), 15, WIRE, 10), sweep(curve([(X + 236, Y + 152, F + 170), (X + 190, Y + 230, F + 230), (X + 100, Y + 420, F + 220)], 24), 9, WIRE, 8), sweep([(X + 100, Y + 418, F + 80), (X + 100, Y + 418, R - 60)], 9, WIRE, 8), *[sweep([(X + 100, Y + 418, z), (X + 50, Y + 432, z)], 5, WIRE, 6) for z in cz],
                 sweep(curve([(X - 60, Y + 270, R + 60), (X - 190, Y + 120, R + 40), (X - 190, Y - 30, R - 40), (X - 170, Y - 60, F + 190)], 30), 11, WIRE, 8), block(X + 224, X + 262, Y + 128, Y + 168, F + 250, F + 300, LID, 5)]
    # 36 부대품: 연료필터 두 개와 요소수 공급모듈 (엔진 옆 틀에 달린다)
    qx, qy = X + 330, Y - 20
    out["36"] = [bar((qx - 60, qy + 150, F + 200), (qx + 150, qy + 150, F + 200), 14, 90, FRAME), *[g for k, h in ((0, 128), (100, 96)) for g in (disc(42, qy + 116 - h, qy + 116, BLACK, (qx + k, 0, F + 200), n=24, c=9), disc(45, qy + 116, qy + 146, CASE, (qx + k, 0, F + 200), n=24, c=4))],
                 block(qx - 40, qx + 90, qy - 90, qy + 40, F + 300, F + 380, LID, 12), disc(30, 0, 34, BLACK, (qx + 25, qy - 30, F + 300), (0, 0, -1), 20, 5), *[disc(9, qy + 40, qy + 64, SILVER, (qx + k, 0, F + 340), n=10) for k in (-14, 25, 64)]]
    # 33 센서들
    out["33"] = [g for p, a in (((X + 146, Y - 74, F + 250), (1, 0, 0)), ((X - 146, Y - 74, F + 230), (-1, 0, 0)), ((X + 40, Y + 180, A - 26), (0, 0, -1)), ((X + 186, Y + 290, F + 110), (0.8, 0.6, 0)), ((X - 180, Y + 60, R + 26), (0, 0, 1)), ((X + 60, Y + 300, A - 14), (0.6, 0.3, -0.7))) for g in (disc(11, 0, 22, STEEL, p, a, 6), disc(9, 22, 48, LID, p, a, 12, 2))]
    return out


def nut_y(x, y, z, r=7):
    return hexbolt((x, y, z), (0, 1, 0), r, 7, IRON)


def ecu(x, y, z, w=150, d=170, fins=7):
    """컨트롤러 한 개: 갈비가 있는 은색 통과 검은 커넥터 둘 (x쪽 끝)."""
    return [block(x, x + w, y, y + 30, z, z + d, SILVER, 6), *[block(x + 10, x + w - 10, y + 30, y + 37, q, q + 6, SILVER) for q in np.linspace(z + 14, z + d - 20, fins)], *[block(x + w, x + w + 24, y + 3, y + 27, a, a + d * 0.4, BLACK, 4) for a in (z + d * 0.06, z + d * 0.54)], *[disc(8, y - 4, y + 34, STEEL, (x + a, 0, z + b), n=10) for a in (8, w - 8) for b in (-6, d + 6)]]


def atd(x, y, z, L, axis="x"):
    """20 배기정화(ATD): 위가 DPF, 아래가 요소수 SCR인 굵은 통 둘과 그 사이의 관, 센서 상자들. 길이 방향은 x, (x, y, z)는 왼쪽 끝의 가운데."""
    can = lambda cy, cz_, r, a, b: spin([(26, a - 40), (r * 0.7, a - 26), (r, a), (r, a + 34), (r + 6, a + 36), (r + 6, a + 48), (r, a + 50), (r, b - 50), (r + 6, b - 48), (r + 6, b - 36), (r, b - 34), (r, b), (r * 0.7, b + 26), (26, b + 40)], SILVER, (0, cy, cz_), (1, 0, 0), 36)
    up, low = y + 78, y - 74
    return [can(up, z, 106, x + 40, x + L - 40), can(low, z + 30, 86, x + 70, x + L - 10), tube([(x + L - 10, up, z), (x + L + 60, up, z), (x + L + 60, low + 60, z + 26), (x + L + 16, low, z + 30)], 42, SILVER, 60, 18), *[ringed(r + 3, 5, STEEL, (q, cy, cz_), (1, 0, 0), 32, 6) for q, cy, cz_, r in ((x + L * 0.36, up, z, 106), (x + L * 0.64, up, z, 106), (x + L * 0.5, low, z + 30, 86))],
            *[bar((q, y - 190, z + 10), (q, y - 150, z + 10), 210, 12, FRAME, (1, 0, 0)) for q in (x + 90, x + L - 60)], *[block(q, q + 66, up + 100, up + 138, z - 30, z + 34, BLACK, 5) for q in (x + 120, x + L * 0.62)], *[tube([(q, up + 104, z + 8), (q, up + 128, z + 60), (x + L * 0.5, up + 40, z + 118)], 5, STEEL, 20, 6) for q in (x + 60, x + L - 70)],
            block(x + 60, x + 150, y - 20, y + 60, z + 104, z + 132, BLACK, 6), disc(17, 0, 60, STEEL, (x + L + 60, y, z + 26), (0.6, 0, 0.8), 14, 3), z2(x + 30, low - 6, 24, z + 40, z + 96, BLACK, 16, 4)]
