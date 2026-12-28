// 존디어 모형(jd6m)의 삼각형 줄이기. 조각마다 제 크기의 0.4%까지만 어긋나게 줄인다: 낱개로 크게 보여도 티가 안 나고 파일이 3.3MB → 2.7MB가 된다.
// 얇은 겉판(보닛·캐빈·바퀴)과 겉에 보이는 등·통·링크, 모아 보기는 그렇게 줄이면 옆망이 찢어져서 0.08%만 줄인다.
//
// 실행: 저장소 밖 빈 폴더에 이 파일을 복사하고 npm i @gltf-transform/core @gltf-transform/functions meshoptimizer 한 다음
//       npx @gltf-transform/cli weld a.glb b.glb
//       node simplify.mjs b.glb c.glb 0.004 '^(ch|cb|ov|el-lamp|el-gps|ea-exh|ea-air_muf|ea-air_gu|ea-fuel_[tc]a|fi-hitch|fi-pto_gu|ri-)'
//       npx @gltf-transform/cli meshopt c.glb jd6m.glb --quantize-position 13 --quantize-normal 9 && gzip -9n jd6m.glb
import { NodeIO } from "@gltf-transform/core";
import { prune, simplifyPrimitive } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";

const [, , from, to, error, keep] = process.argv;
const thin = keep ? new RegExp(keep) : null;
await MeshoptSimplifier.ready;
const io = new NodeIO();
const doc = await io.read(from);
let vertices = 0;
let triangles = 0;
for (const mesh of doc.getRoot().listMeshes()) {
  for (const p of mesh.listPrimitives()) {
    simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: 0, error: thin?.test(mesh.getName()) ? 0.0008 : Number(error), lockBorder: false });
    vertices += p.getAttribute("POSITION").getCount();
    triangles += p.getIndices().getCount() / 3;
  }
}
await doc.transform(prune());
await io.write(to, doc);
console.log(`점 ${vertices} 삼각형 ${triangles}`);
