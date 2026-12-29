"""전체 3D에서 서로 맞닿은 조각을 찾아 src/lib/planterNear.ts(이앙기) · vpNear.ts(VP60 계열) · combineNear.ts · combine7Near.ts(콤바인 예취부 6조 · 7조) · combineWholeNear.ts(콤바인 전체) · yh1150Near.ts · yh700mNear.ts(보통형 콤바인) · srf6000Near.ts(반전집초기) · wlz6100Near.ts(윙해로우)를 만든다 (「붙어 있는 부품의 도면」).

실행:  v/bin/python scripts/models/near.py <yr8d.py가 만든 줄이기 전 파일.glb> planter
        v/bin/python scripts/models/near.py <yr8d.py new가 만든 줄이기 전 파일.glb> spray
        v/bin/python scripts/models/near.py <yr8d.py 6 vp가 만든 줄이기 전 파일.glb> vp
        v/bin/python scripts/models/near.py <yh6115.py가 만든 줄이기 전 파일.glb> combine
        v/bin/python scripts/models/near.py <yh6115.py 7이 만든 줄이기 전 파일.glb> combine7
        v/bin/python scripts/models/near.py <combine.py가 만든 줄이기 전 파일.glb> combineWhole
        v/bin/python scripts/models/near.py <combine.py 6140이 만든 줄이기 전 파일.glb> combineEngine
        v/bin/python scripts/models/near.py <yh1150.py가 만든 줄이기 전 파일.glb> yh1150
        v/bin/python scripts/models/near.py <yh700m.py가 만든 줄이기 전 파일.glb> yh700m
        v/bin/python scripts/models/near.py <srf6000.py가 만든 줄이기 전 파일.glb> srf6000
        v/bin/python scripts/models/near.py <wlz6100.py가 만든 줄이기 전 파일.glb> wlz6100
        v/bin/python scripts/models/near.py <yt490.py가 만든 줄이기 전 파일.glb> yt490
        v/bin/python scripts/models/near.py <ym359.py가 만든 줄이기 전 파일.glb> ym359
조각마다 겉면의 점을 고르게 뽑아, 다른 묶음의 조각과 LIMIT 안에 있는 점이 많은 차례로 적는다. 넓은 판이나 틀은 거의 모든 것에 닿으므로,
닿은 넓이를 두 조각 가운데 작은 쪽의 겉넓이로 나눈 값을 같이 본다.
"""
import json
import re
import struct
import sys

import numpy as np
from scipy.spatial import cKDTree

LIMIT, STEP, MOST = 16.0, 14.0, 9
b = open(sys.argv[1], "rb").read()
n = struct.unpack("<I", b[12:16])[0]
j, bin_ = json.loads(b[20:20 + n]), b[20 + n + 8:]
TYPE = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}


def read(i):
    a = j["accessors"][i]
    v = j["bufferViews"][a["bufferView"]]
    k = {"SCALAR": 1, "VEC3": 3}[a["type"]]
    return np.frombuffer(bin_, TYPE[a["componentType"]], a["count"] * k, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, k)


rng, cloud = np.random.default_rng(1), {}
for x in j["nodes"]:
    if "mesh" not in x:
        continue
    name = x["name"].rsplit("-", 1)[0] if x["name"].rsplit("-", 1)[-1].isdigit() else x["name"]
    name = name.removesuffix("_lid")      # 덮개는 속과 같은 도면
    if sys.argv[2] in ("yh1150", "yt490", "spray") and "_" not in name:   # 등록된 도면이 없는 것 (크롤러, 캐빈 유리, 한일 로더 …)
        continue
    m = np.array(x.get("matrix", np.eye(4).T.ravel())).reshape(4, 4).T
    for p in j["meshes"][x["mesh"]]["primitives"]:
        v = read(p["attributes"]["POSITION"]) * 1000.0
        v = v @ m[:3, :3].T + m[:3, 3] * 1000
        t = v[read(p["indices"]).reshape(-1, 3)]
        area = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1) / 2
        want = min(6000, max(60, int(area.sum() / STEP ** 2)))
        pick = t[rng.choice(len(t), want, p=area / area.sum())]
        r = rng.random((want, 2))
        r[r.sum(1) > 1] = 1 - r[r.sum(1) > 1]
        cloud.setdefault(name, []).append(pick[:, 0] + r[:, :1] * (pick[:, 1] - pick[:, 0]) + r[:, 1:] * (pick[:, 2] - pick[:, 0]))
cloud = {k: np.vstack(v) for k, v in cloud.items()}
trees = {k: cKDTree(v) for k, v in cloud.items()}
box = {k: (v.min(0) - LIMIT, v.max(0) + LIMIT) for k, v in cloud.items()}
near = {}
for a in cloud:
    got = []
    for c in cloud:
        if a.split("_")[0] == c.split("_")[0] or (box[a][0] > box[c][1]).any() or (box[c][0] > box[a][1]).any():
            continue
        small, big = (a, c) if len(cloud[a]) < len(cloud[c]) else (c, a)
        d, _ = trees[big].query(cloud[small], distance_upper_bound=LIMIT)
        hit = int(np.isfinite(d).sum())
        if hit >= 3:
            got.append((hit * (hit / len(cloud[small])) ** 0.5, c))
    near[a] = [c for _, c in sorted(got, reverse=True)[:MOST]]
if sys.argv[2] == "combineEngine":          # YH6140의 엔진만 (나머지는 YH6115와 같다)
    near = {k: v for k, v in near.items() if k.split("_")[0] in ("engine", "engparts", "exhaust")}
if sys.argv[2] == "spray":                  # 신모델에만 있는 살포기와 엔진, 엔진에 붙은 것만 (나머지는 이앙기 표와 같다)
    near = {k: v for k, v in near.items() if k.startswith(("sp", "eng", "radiator", "aircleaner", "muffler", "belt"))}
lines = ",\n".join(f'  {k}: "{" ".join(v)}"' for k, v in sorted(near.items()) if v)
what, says = sys.argv[2], {"spray": "YR08 · YR06의 묘매트살포기(TS08)와 엔진 조각에 맞닿아 있는 조각들: 묶음_그림 번호 (살포기 책은 P, 엔진 책은 E)", "yh1150": "보통형 콤바인 YH1150 전체 3D에서 맞닿아 있는 조각들: 묶음_그림 번호 (엔진 책은 E, 스프레더 책은 S)", "ym359": "트랙터 YM359A 전체 3D에서 맞닿아 있는 조각들: 묶음_그림 번호 (엔진 도면은 E)", "yt490": "트랙터 YT490 계열 전체 3D에서 맞닿아 있는 조각들: 묶음_그림 번호 (바탕 책의 번호, r은 AR 책, m은 YT488 책, 엔진 책은 E)", "srf6000": "반전집초기 SRF6000 3D에서 맞닿아 있는 조각들: 묶음_그림 번호", "wlz6100": "윙해로우 WLZ6100NX 3D에서 맞닿아 있는 조각들: 묶음_그림 번호", "yh700m": "범용 콤바인 YH700M 전체 3D에서 맞닿아 있는 조각들: 묶음_그림 번호 (엔진 책은 E)", "planter": "이앙기 전체 3D에서 맞닿아 있는 조각들: 묶음_그림 번호(YR8D 책)", "vp": "VP60 계열 이앙기 전체 3D에서 맞닿아 있는 조각들: 묶음_조각 이름", "vp8": "VP80DX 이앙기 전체 3D에서 맞닿아 있는 조각들: 묶음_조각 이름", "combine": "콤바인 예취부 3D에서 맞닿아 있는 묶음들: 묶음", "combine7": "콤바인 7조 예취부 3D에서 맞닿아 있는 묶음들: 묶음", "combine5": "콤바인 5조 예취부 3D에서 맞닿아 있는 묶음들: 묶음", "combine4": "콤바인 4조 예취부 3D에서 맞닿아 있는 묶음들: 묶음", "combine573": "콤바인 AW573(5조) 예취부 3D에서 맞닿아 있는 묶음들: 묶음", "combine465": "콤바인 AW465 · AW473(4조) 예취부 3D에서 맞닿아 있는 묶음들: 묶음", "combineOld": "콤바인 AW573 · AW465 · AW473 전체 3D에서 맞닿아 있는 조각들: 묶음_그림 번호(YH6115 책, v는 AW573 책, wK는 커터 책)", "combineSmall": "5조 · 4조 콤바인(YH5101 · YH570 · YH470) 전체 3D에서 맞닿아 있는 조각들: 묶음_그림 번호(YH6115 책, c는 YH5101 책)", "combineEngine": "콤바인 YH6140 전체 3D의 엔진에서 맞닿아 있는 조각들: 묶음_그림 번호(YH6115 책, bT는 트랙터 YT6135 · YT6145 엔진 책)", "combineWhole": "콤바인 전체 3D에서 맞닿아 있는 조각들: 묶음_그림 번호(YH6115 책)"}[sys.argv[2]]
open(f"src/lib/{what}Near.ts", "w").write(f"/** {says} → 많이 닿은 차례. scripts/models/near.py가 만든다 (손으로 고치지 않는다) */\nexport const {re.sub("(?=[A-Z])", "_", what).upper()}_NEAR: Record<string, string> = {{\n" + lines + ",\n};\n")
print(len(near), "조각,", sum(map(len, near.values())), "짝, 이웃 없음:", [k for k, v in near.items() if not v])
