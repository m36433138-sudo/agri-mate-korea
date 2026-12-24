"""3D 모형 만들기에 같이 쓰는 것: 기본 모양(축·기어·베어링·볼트·스냅링…), 색, glb로 내보내기. 단위는 mm."""
import math
import sys

import cadquery as cq
import numpy as np
from pygltflib import (GLTF2, Accessor, Attributes, Buffer, BufferView, Material, Mesh, Node, PbrMetallicRoughness,
                       Primitive, Scene)

CAST = (0.36, 0.42, 0.49)
STEEL = (0.62, 0.65, 0.69)
GEAR = (0.66, 0.60, 0.50)
RUBBER = (0.13, 0.14, 0.16)
BUSH = (0.72, 0.52, 0.30)
ZINC = (0.80, 0.70, 0.42)
SPRING = (0.30, 0.48, 0.72)
HUB = (0.55, 0.50, 0.44)
TYRE = (0.17, 0.18, 0.19)
RIM = (0.82, 0.80, 0.70)
BODY = (0.45, 0.50, 0.56)


N = 6 if "6" in sys.argv[2:] else 8      # 이앙기 조수: 스크립트에 6을 주면 YR6D(6조). planting.py와 yr8d.py의 넓은 것들이 따라 바뀐다
# 6조는 축거가 155 짧다 (YR06 1,050 · YR08 1,205). 미션 뒤(x 440)에서 뒤차축 앞(780) 사이를 눌러 줄인다: 구동축과 전체 모형이 같은 자리에서
SHORT = ([440, 780], [0, -155])


def V(*p):
    return cq.Vector(*p)


def lathe(profile, axis="y", at=(0, 0, 0), arc=360.0):
    """(반지름, 축 방향 위치) 점들을 돌려 깎은 모양."""
    w = cq.Workplane("XY").polyline(profile).close().revolve(arc, (0, 0, 0), (0, 1, 0))
    if axis == "z":
        w = w.rotate((0, 0, 0), (1, 0, 0), 90)
    if axis == "x":
        w = w.rotate((0, 0, 0), (0, 0, 1), -90)
    return w.translate(at)


def ring(ro, ri, t0, t1, axis="y", at=(0, 0, 0), ch=0.0):
    c = min(ch, (ro - ri) / 3)
    if c <= 0:
        return lathe([(ri, t0), (ro, t0), (ro, t1), (ri, t1)], axis, at)
    return lathe([(ri, t0 + c), (ri + c, t0), (ro - c, t0), (ro, t0 + c), (ro, t1 - c), (ro - c, t1), (ri + c, t1), (ri, t1 - c)], axis, at)


def rod(r, t0, t1, axis="y", at=(0, 0, 0), ch=0.0):
    p = [(0, t0), (r - ch, t0), (r, t0 + ch), (r, t1 - ch), (r - ch, t1), (0, t1)] if ch else [(0, t0), (r, t0), (r, t1), (0, t1)]
    return lathe(p, axis, at)


def plate(points, y0, y1, r=0.0):
    """위에서 본 (x, z) 윤곽을 y0..y1 두께로."""
    w = cq.Workplane("XZ").polyline([(x, z) for x, z in points]).close().extrude(-(y1 - y0)).translate((0, y0, 0))
    return soft(w, "|Y", r) if r else w


def soft(w, sel, r):
    for k in (r, r * 0.6, r * 0.35):
        try:
            return w.edges(sel).fillet(k) if sel else w.edges().fillet(k)
        except Exception:
            continue
    print("  모따기 못 함", sel, r, file=sys.stderr)
    return w


def union(*ws):
    a = ws[0]
    for b in ws[1:]:
        a = a.union(b)
    return a


def bolt(d, length, head, flange, axis=(0, -1, 0), at=(0, 0, 0)):
    """머리 밑면이 at에 닿고 axis 쪽으로 나사가 나가는 육각 (플랜지) 볼트."""
    h = d * 0.75
    w = cq.Workplane("XY").polygon(6, head / math.cos(math.pi / 6)).extrude(h)
    w = w.intersect(cq.Workplane("XY").circle(head * 0.565).extrude(h).edges(">Z").chamfer(h * 0.18))
    if flange:
        w = w.union(cq.Workplane("XY").circle(flange / 2).extrude(d * 0.16))
    # 나사산은 골을 몇 줄만
    p, y = [(0, 0), (d / 2, 0), (d / 2, -length * 0.4)], -length * 0.4
    step = length / 9
    while y > -length + step:
        p += [(d / 2 - d * 0.07, y - step * 0.5), (d / 2, y - step)]
        y -= step
    p += [(d / 2 - d * 0.1, -length), (0, -length)]
    w = w.union(cq.Workplane("XZ").polyline(p).close().revolve(360, (0, 0, 0), (0, 1, 0)))
    return aim(w, axis).translate(at)


def aim(w, d):
    """+z를 보던 것을 나사 방향이 d가 되게 돌린다 (만들 때 나사는 -z)."""
    v = V(*d).normalized() * -1
    z = V(0, 0, 1)
    c = z.cross(v)
    if c.Length < 1e-6:
        return w if v.z > 0 else w.rotate((0, 0, 0), (1, 0, 0), 180)
    return w.rotate((0, 0, 0), c.toTuple(), math.degrees(z.getAngle(v)))


def bearing(od, bore, w, axis, at, double=False):
    t = (od - bore) / 2
    a, b = -w / 2, w / 2
    out = [(ring(od / 2, od / 2 - t * 0.27, a, b, axis, at, 0.8), STEEL), (ring(bore / 2 + t * 0.27, bore / 2, a, b, axis, at, 0.8), STEEL),
           (ring(od / 2 - t * 0.26, bore / 2 + t * 0.26, a + 0.9, b - 0.9, axis, at), RUBBER)]
    return out


def snap(od, wire, gap, axis, at, lug=True):
    """안쪽(구멍용) 스냅링: 벌어진 고리와 귀 두 개."""
    w = cq.Workplane("XY").circle(od / 2).circle(od / 2 - wire).extrude(1.8)
    w = w.cut(cq.Workplane("XY").rect(gap, od).extrude(1.8).translate((0, od / 2, 0)))
    if lug:
        for s in (-1, 1):
            c = (s * (gap / 2 + 2.6), od / 2 - wire - 2.2)
            w = w.union(cq.Workplane("XY").center(*c).circle(3.4).circle(1.2).extrude(1.8))
    return turn(w, axis).translate(at)


def clip(d, wire, gap, axis, at, side=1):
    """바깥쪽(축용) 스냅링: 귀가 밖으로 나온다."""
    r = d / 2 - 0.4
    w = cq.Workplane("XY").circle(r + wire).circle(r).extrude(1.2)
    w = w.cut(cq.Workplane("XY").rect(gap, 2 * (r + wire)).extrude(1.2).translate((0, side * (r + wire), 0)))
    for s in (-1, 1):
        w = w.union(cq.Workplane("XY").center(s * (gap / 2 + 1.5), side * (r + wire + 1)).circle(2).circle(0.8).extrude(1.2))
    return turn(w, axis).translate(at)


def oring(d, wire, axis, at):
    w = cq.Workplane("XZ").center(d / 2, 0).circle(wire / 2).revolve(360, (-d / 2, 0, 0), (-d / 2, 1, 0))
    return turn(w, axis).translate(at)


def spline(ro, depth, n, t0, t1, axis="y", at=(0, 0, 0)):
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        s = math.pi / n
        for k, r in ((-0.55, ro), (0.0, ro), (0.45, ro - depth), (0.95, ro - depth)):
            pts.append((r * math.cos(a + s * k), r * math.sin(a + s * k)))
    w = cq.Workplane("XY").polyline(pts).close().extrude(t1 - t0).translate((0, 0, t0))
    return turn(w, axis).translate(at)


def spur(n, m, t0, t1, bore, axis="z", at=(0, 0, 0), start=0.0):
    """평기어 (이 수 n, 모듈 m). start는 첫 이의 자리(이 하나 = 1)."""
    r, pts = n * m / 2, []
    for i in range(n):
        a = 2 * math.pi * (i + start) / n
        s = math.pi / n
        for k, q in ((-1.0, r - 1.2 * m), (-0.72, r - 1.2 * m), (-0.3, r + m), (0.3, r + m), (0.72, r - 1.2 * m)):
            pts.append((q * math.cos(a + s * k), q * math.sin(a + s * k)))
    w = cq.Workplane("XY").polyline(pts).close().extrude(t1 - t0).translate((0, 0, t0))
    if bore:
        w = w.cut(cyl(bore, (0, 0, t0 - 1), (0, 0, 1), t1 - t0 + 2))
    return turn(w, axis).translate(at)


def bevel(n, r, cone, face, hub, bore, body, flip, axis, at):
    """베벨기어. 피치원 반지름 r, 꼭짓점까지 cone. 이는 꼭짓점 쪽(+t)으로 갈수록 작아진다.
    t=0이 피치원 높이. hub=[(반지름, t0, t1)…]는 등 쪽. flip이면 꼭짓점이 -축 쪽."""
    m = 2 * r / n
    L = math.hypot(r, cone)
    k = (L - face) / L               # 작은 쪽 비율
    sinp, cosp = r / L, cone / L     # 피치 원뿔 반각
    def cone_pt(scale, h):           # 피치선에서 바깥으로 h만큼
        return (r * scale + h * cosp, cone * (1 - scale) + h * sinp)
    root0, root1 = cone_pt(1, -1.15 * m), cone_pt(k, -1.15 * m * k)
    back = (root0[0] - 0.15 * m, -body)
    blank = [(bore, -body), back, root0, root1, (bore, root1[1])]
    w = lathe([(x, t) for x, t in blank])
    for rr, a, b in hub:
        w = w.union(ring(rr, bore, a, b))
    teeth = []
    for s, h0 in ((1, m), (k, m * k)):
        q = []
        half = math.pi * r * s / n / 2 * 1.02
        for hh, wd in ((-1.25 * m * s, half * 1.55), (0, half), (h0, half * 0.52)):
            x, t = cone_pt(s, hh)
            q.append((x, t, wd))
        teeth.append(q)
    def wire(q):
        pts = [V(x, t, -wd) for x, t, wd in q] + [V(x, t, wd) for x, t, wd in reversed(q)]
        return cq.Wire.makePolygon(pts, close=True)
    tooth = cq.Solid.makeLoft([wire(teeth[0]), wire(teeth[1])], True)
    solids = [w.val()] + [tooth.rotate(V(0, 0, 0), V(0, 1, 0), 360 * i / n) for i in range(n)]
    c = cq.Workplane(obj=cq.Compound.makeCompound(solids))
    if flip:
        c = c.rotate((0, 0, 0), (1, 0, 0), 180)
    if axis == "z":
        c = c.rotate((0, 0, 0), (1, 0, 0), 90)
    if axis == "x":
        c = c.rotate((0, 0, 0), (0, 0, 1), -90)
    return c.translate(at)


def turn(w, axis):
    """z를 따라 만든 것을 y나 x를 따라 놓는다."""
    if axis == "y":
        return w.rotate((0, 0, 0), (1, 0, 0), -90)
    return w.rotate((0, 0, 0), (0, 1, 0), 90) if axis == "x" else w


def coil(od, wire, length, turns, y0, x=0.0):
    r = (od - wire) / 2
    pitch = (length - wire) / turns
    path = cq.Wire.makeHelix(pitch, pitch * turns, r)
    prof = cq.Workplane("XZ", origin=(r, 0, 0)).circle(wire / 2)
    w = prof.sweep(cq.Workplane(obj=path), isFrenet=True)
    return w.rotate((0, 0, 0), (1, 0, 0), -90).translate((x, y0 + wire / 2, 0))


def cyl(r, p, d, length):
    return cq.Workplane(obj=cq.Solid.makeCylinder(r, length, V(*p), V(*d)))


def box(x0, x1, y0, y1, z0, z1):
    return cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0))


def yoke(hub, bore, r):
    """십자조인트의 앞쪽 갈래 (조인트 가운데가 원점, 자루는 -x 쪽): 자루 → 어깨 → 위아래 두 팔."""
    arm = cq.Workplane("XZ").moveTo(-42, -13).threePointArc((-20, -15.4), (0, -17)).threePointArc((17, 0), (0, 17)).threePointArc((-20, 15.4), (-42, 13)).close().extrude(-10)      # y 0..10
    arm = soft(arm, None, 3)
    w = union(rod(r, -hub, -34, "x", ch=1.4), lathe([(0, -50), (r, -50), (19, -42), (22, -34), (20, -30), (0, -28)], "x"), arm.translate((0, 19, 0)), arm.mirror("XZ").translate((0, -19, 0)),
              soft(box(-43, -28, -28.5, 28.5, -13.5, 13.5), None, 6))
    for s in (-1, 1):
        w = w.cut(cyl(11.4, (0, s * 34, 0), (0, -s, 0), 18))
    if bore:
        w = w.cut(cyl(bore, (-hub - 1, 0, 0), (1, 0, 0), hub - 24))
    return w


def cross():
    """가운데 십자."""
    return union(soft(box(-11, 11, -11, 11, -11, 11), None, 3), *[cyl(7.4, (-22 * a, -22 * b, -22 * c), (a, b, c), 44) for a, b, c in ((0, 1, 0), (0, 0, 1))])


def caps():
    """갈래의 팔에 박힌 둥근 뚜껑 (위아래)."""
    return union(*[rod(11.4, 16, 28, "y", ch=0.8).cut(ring(9.6, 0.1, 26.8, 30)) if s > 0 else rod(11.4, -28, -16, "y", ch=0.8).cut(ring(9.6, 0.1, -30, -26.8)) for s in (1, -1)])


def quarter(w):
    """x축으로 90도."""
    return w.rotate((0, 0, 0), (1, 0, 0), 90)


def back(w):
    """앞뒤를 바꾼다 (뒤쪽 갈래)."""
    return w.rotate((0, 0, 0), (0, 1, 0), 180)


parts = {}


def put(key, *pieces):
    parts[key] = [(p[0], p[1]) for p in pieces]
    print(key, file=sys.stderr)


# ── 내보내기 ───────────────────────────────────────────────────────
def mesh_of(pieces, tol, ang):
    pos, nor, col, idx, base = [], [], [], [], 0
    for w, color in pieces:
        for shape in w.vals():
            for f in shape.Faces():
                vs, tri = f.tessellate(tol, ang)
                p = np.array([v.toTuple() for v in vs], dtype=np.float64)
                t = np.array(tri, dtype=np.int64)
                if not len(t):
                    continue
                n = np.zeros_like(p)
                c = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
                for k in range(3):
                    np.add.at(n, t[:, k], c)
                ln = np.linalg.norm(n, axis=1, keepdims=True)
                n = np.where(ln > 1e-12, n / np.maximum(ln, 1e-12), [0, 1, 0])
                pos.append(p); nor.append(n); idx.append(t + base)
                col.append(np.tile(np.array(color) ** 2.2, (len(p), 1)))
                base += len(p)
    return np.vstack(pos), np.vstack(nor), np.vstack(col), np.vstack(idx)


def export(path, big=(), rough=(), move=None):
    """big: 성글게 나눠도 되는 큰 부품, rough: 작고 둥근 것이 여러 개라 조금 성글게 할 부품, move: 앞뒤(x)를 옮기는 함수."""
    g = GLTF2(scene=0, scenes=[Scene(nodes=[])], materials=[Material(pbrMetallicRoughness=PbrMetallicRoughness(metallicFactor=0.45, roughnessFactor=0.5))])
    blob, total = b"", 0
    def view(a, target, comp, kind, mm=False):
        nonlocal blob
        raw = a.tobytes()
        raw += b"\0" * (-len(raw) % 4)
        g.bufferViews.append(BufferView(buffer=0, byteOffset=len(blob), byteLength=len(raw), target=target))
        blob += raw
        g.accessors.append(Accessor(bufferView=len(g.bufferViews) - 1, componentType=comp, count=a.size if kind == "SCALAR" else len(a), type=kind,
                                    min=a.min(0).tolist() if mm else None, max=a.max(0).tolist() if mm else None))
        return len(g.accessors) - 1
    for key, pieces in parts.items():
        wide, coarse = key in big, len(pieces) > 3 or key in rough
        p, n, c, t = mesh_of(pieces, 0.6 if wide else 0.2 if coarse else 0.14, 0.6 if coarse else 0.5 if wide else 0.3)
        if move:
            p[:, 0] = move(p[:, 0])
        total += len(t)
        print(f"{key:7s} {len(t):6d}  {np.round(p.min(0)).astype(int)} {np.round(p.max(0)).astype(int)}")
        at = Attributes(POSITION=view((p / 1000).astype(np.float32), 34962, 5126, "VEC3", True), NORMAL=view(n.astype(np.float32), 34962, 5126, "VEC3"),
                        COLOR_0=view(c.astype(np.float32), 34962, 5126, "VEC3"))
        g.meshes.append(Mesh(name=key, primitives=[Primitive(attributes=at, indices=view(t.astype(np.uint32).reshape(-1), 34963, 5125, "SCALAR"), material=0)]))
        g.nodes.append(Node(name=key, mesh=len(g.meshes) - 1))
        g.scenes[0].nodes.append(len(g.nodes) - 1)
    g.buffers.append(Buffer(byteLength=len(blob)))
    g.set_binary_blob(blob)
    g.save_binary(path)
    print("삼각형", total, "크기", round(len(blob) / 1e6, 2), "MB")
