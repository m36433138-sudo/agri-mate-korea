import { useEffect, useRef, useState } from "react";
import {
  Box3,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  PMREMGenerator,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { detailShapes, type Detail } from "./detailShapes";
import { viewer } from "./viewerStyles";

export default function DetailViewer({ kind }: { kind: Detail }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controls = useRef<OrbitControls | null>(null);
  const draw = useRef<(amount: number, selected: string) => void>();
  const [amount, setAmount] = useState(100);
  const [selected, select] = useState("");
  const [labels, setLabels] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = canvas.current!;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas: el, antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    const scene = new Scene(),
      root = detailShapes(kind);
    const room = new RoomEnvironment();
    const light = new DirectionalLight(0xfff9f0, 1.05);
    light.position.set(-4, 7, 6);
    scene.add(root, new HemisphereLight(0xffffff, 0x9eaec7, 0.75), light);
    const pmrem = new PMREMGenerator(renderer);
    const lighting = pmrem.fromScene(room, 0.04);
    scene.environment = lighting.texture;
    pmrem.dispose();
    room.dispose();
    scene.environmentIntensity = 0.36;
    const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 6000);
    const orbit = new OrbitControls(camera, el);
    controls.current = orbit;
    orbit.enablePan = false;
    orbit.minZoom = 0.5;
    orbit.maxZoom = 10;
    setLabels(root.children.map((g) => g.name));
    function spread(k: number) {
      for (const g of root.children) g.position.fromArray(g.userData.travel).multiplyScalar(k / 100);
    }
    spread(100);
    const bounds = new Box3().setFromObject(root);
    const center = bounds.getCenter(new Vector3());
    camera.position.copy(center).add(new Vector3(kind === "divider" ? -0.44 : 0.4, 0.42, 1).normalize().multiplyScalar(2100));
    orbit.target.copy(center);
    orbit.update();
    orbit.saveState();
    camera.updateMatrixWorld();
    // 처음 각도에서 분해했을 때도 끝부분이 잘리지 않게 여백을 둔다.
    const size = bounds.applyMatrix4(camera.matrixWorldInverse).getSize(new Vector3());
    const render = () => renderer.render(scene, camera);
    const observer = new ResizeObserver(() => {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(w, h, false);
      const scale = Math.max(size.x / w, size.y / h) * 0.55;
      camera.left = -w * scale;
      camera.right = w * scale;
      camera.top = h * scale;
      camera.bottom = -h * scale;
      camera.updateProjectionMatrix();
      render();
    });
    observer.observe(el);
    orbit.addEventListener("change", render);
    const ray = new Raycaster(),
      start = new Vector2();
    const down = (e: PointerEvent) => start.set(e.clientX, e.clientY);
    function up(e: PointerEvent) {
      if (start.distanceTo(new Vector2(e.clientX, e.clientY)) > 5) return;
      const b = el.getBoundingClientRect();
      ray.setFromCamera(new Vector2((2 * (e.clientX - b.left)) / b.width - 1, 1 - (2 * (e.clientY - b.top)) / b.height), camera);
      const g = ray.intersectObjects(root.children.filter((g) => g.visible))[0]?.object.parent;
      select((prev) => (!g || prev === g.name ? "" : g.name));
    }
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    let focused = "";
    draw.current = (k, key) => {
      spread(k);
      for (const g of root.children) g.visible = !key || key === g.name;
      if (key !== focused) {
        focused = key;
        const group = root.children.find((g) => g.name === key);
        if (!group) orbit.reset();
        else {
          const box = new Box3().setFromObject(group);
          const target = box.getCenter(new Vector3());
          camera.position.add(target.clone().sub(orbit.target));
          orbit.target.copy(target);
          camera.zoom = Math.min(8, (Math.min(camera.right, camera.top) * 1.7) / box.getSize(new Vector3()).length());
          camera.updateProjectionMatrix();
          orbit.update();
        }
      }
      render();
    };
    return () => {
      observer.disconnect();
      orbit.removeEventListener("change", render);
      orbit.dispose();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      root.traverse((m) => {
        if (m instanceof Mesh) {
          m.geometry.dispose();
          m.material.dispose();
        }
      });
      lighting.dispose();
      renderer.dispose();
      renderer.forceContextLoss();   // 창을 여닫을 때마다 그리는 자리가 쌓이지 않게 바로 놓아준다
      controls.current = null;
      draw.current = undefined;
    };
  }, [kind]);
  useEffect(() => draw.current?.(amount, selected), [amount, selected]);
  if (failed) return <p role="alert">이 기기에서 상세 모형을 열 수 없어요. 원본 도면을 확인해 주세요.</p>;
  return (
    <>
      <div className={viewer.surface}>
        <canvas
          ref={canvas}
          className="relative block h-[clamp(220px,43svh,460px)] w-full touch-none"
          aria-label="드래그로 회전, 두 손가락이나 휠로 확대, 부품을 눌러 단독 보기"
        />
        <Button
          size="icon"
          variant="outline"
          className="absolute right-2 top-2"
          aria-label="처음 모습으로"
          onClick={() => {
            select("");
            setAmount(100);
            controls.current?.reset();
          }}
        >
          <RotateCcw className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex items-center gap-3 text-sm font-semibold">
        <button
          className="h-9"
          onClick={() => {
            select("");
            setAmount(0);
          }}
        >
          조립
        </button>
        <input
          className="min-w-0 flex-1 cursor-pointer accent-primary"
          type="range"
          aria-label="분해 정도"
          value={amount}
          onChange={(e) => {
            select("");
            setAmount(+e.target.value);
          }}
        />
        <button
          className="h-9"
          onClick={() => {
            select("");
            setAmount(100);
          }}
        >
          분해
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {["", ...labels].map((key) => (
          <Button
            size="sm"
            key={key}
            aria-pressed={key === selected}
            variant={key === selected ? "default" : "outline"}
            onClick={() => select(key === selected ? "" : key)}
          >
            {key || "전체"}
          </Button>
        ))}
      </div>
    </>
  );
}
