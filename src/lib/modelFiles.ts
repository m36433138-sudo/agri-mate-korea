/**
 * 3D 모형 파일. 이름에 내용의 지문이 붙는 묶음 파일로 내보내 기기에 오래 저장되게 한다 (public에 두면 열 때마다 새로 받는다).
 * 서버가 .glb를 줄여 보내지 않아 gzip으로 줄여 두고 여기서 푼다. three를 부르지 않으므로 어디서나 불러도 된다.
 */
import combine465 from "@/assets/models/combine465.glb.gz?url";
import combine470 from "@/assets/models/combine470.glb.gz?url";
import combine573 from "@/assets/models/combine573.glb.gz?url";
import combine5101 from "@/assets/models/combine5101.glb.gz?url";
import combine570 from "@/assets/models/combine570.glb.gz?url";
import combine6115 from "@/assets/models/combine6115.glb.gz?url";
import combine6140 from "@/assets/models/combine6140.glb.gz?url";
import axle from "@/assets/models/front-axle.glb.gz?url";
import planting from "@/assets/models/planting.glb.gz?url";
import planting6 from "@/assets/models/planting6.glb.gz?url";
import shafts from "@/assets/models/shafts.glb.gz?url";
import shafts6 from "@/assets/models/shafts6.glb.gz?url";
import vp60 from "@/assets/models/vp60.glb.gz?url";
import vp80 from "@/assets/models/vp80.glb.gz?url";
import yr60 from "@/assets/models/yr60.glb.gz?url";
import yh1150 from "@/assets/models/yh1150.glb.gz?url";
import yh700m from "@/assets/models/yh700m.glb.gz?url";
import srf6000 from "@/assets/models/srf6000.glb.gz?url";
import wlz6100 from "@/assets/models/wlz6100.glb.gz?url";
import yt490 from "@/assets/models/yt490.glb.gz?url";
import ym359 from "@/assets/models/ym359.glb.gz?url";
import jd6m from "@/assets/models/jd6m.glb.gz?url";
import yh470 from "@/assets/models/yh470.glb.gz?url";
import aw465 from "@/assets/models/aw465.glb.gz?url";
import aw573 from "@/assets/models/aw573.glb.gz?url";
import aw6114 from "@/assets/models/aw6114.glb.gz?url";
import aw7114 from "@/assets/models/aw7114.glb.gz?url";
import combineaw from "@/assets/models/combineaw.glb.gz?url";
import yh5101 from "@/assets/models/yh5101.glb.gz?url";
import yh6115 from "@/assets/models/yh6115.glb.gz?url";
import yh6140 from "@/assets/models/yh6140.glb.gz?url";
import yh7115 from "@/assets/models/yh7115.glb.gz?url";
import yr06 from "@/assets/models/yr06.glb.gz?url";
import yr08 from "@/assets/models/yr08.glb.gz?url";
import yr6d from "@/assets/models/yr6d.glb.gz?url";
import yr8d from "@/assets/models/yr8d.glb.gz?url";
import combine465Picture from "@/assets/models/combine465.webp";
import combine470Picture from "@/assets/models/combine470.webp";
import combine573Picture from "@/assets/models/combine573.webp";
import combine5101Picture from "@/assets/models/combine5101.webp";
import combine570Picture from "@/assets/models/combine570.webp";
import combine6115Picture from "@/assets/models/combine6115.webp";
import combine6140Picture from "@/assets/models/combine6140.webp";
import axlePicture from "@/assets/models/front-axle.webp";
import plantingPicture from "@/assets/models/planting.webp";
import planting6Picture from "@/assets/models/planting6.webp";
import shaftsPicture from "@/assets/models/shafts.webp";
import shafts6Picture from "@/assets/models/shafts6.webp";
import vp60Picture from "@/assets/models/vp60.webp";
import vp80Picture from "@/assets/models/vp80.webp";
import yr60Picture from "@/assets/models/yr60.webp";
import yh1150Picture from "@/assets/models/yh1150.webp";
import yh700mPicture from "@/assets/models/yh700m.webp";
import srf6000Picture from "@/assets/models/srf6000.webp";
import wlz6100Picture from "@/assets/models/wlz6100.webp";
import yt490Picture from "@/assets/models/yt490.webp";
import ym359Picture from "@/assets/models/ym359.webp";
import jd6mPicture from "@/assets/models/jd6m.webp";
import yh470Picture from "@/assets/models/yh470.webp";
import aw465Picture from "@/assets/models/aw465.webp";
import aw573Picture from "@/assets/models/aw573.webp";
import aw6114Picture from "@/assets/models/aw6114.webp";
import aw7114Picture from "@/assets/models/aw7114.webp";
import combineawPicture from "@/assets/models/combineaw.webp";
import yh5101Picture from "@/assets/models/yh5101.webp";
import yh6115Picture from "@/assets/models/yh6115.webp";
import yh6140Picture from "@/assets/models/yh6140.webp";
import yh7115Picture from "@/assets/models/yh7115.webp";
import yr06Picture from "@/assets/models/yr06.webp";
import yr08Picture from "@/assets/models/yr08.webp";
import yr6dPicture from "@/assets/models/yr6d.webp";
import yr8dPicture from "@/assets/models/yr8d.webp";

export const MODEL_FILES = { yr8d, yr08, yr6d, yr06, vp60, yr60, vp80, combine6115, combine6140, combine5101, combine570, combine470, yh6115, yh6140, yh7115, yh5101, yh470, aw6114, aw7114, combineaw, aw573, aw465, combine573, combine465, yh1150, yh700m, srf6000, wlz6100, axle, planting, planting6, shafts, shafts6, yt490, ym359, jd6m };
/** 모형을 받는 동안 그 자리에 보일 그림: 처음 화면을 그대로 찍은 것이라 모형이 뜨면 자연스럽게 바뀐다 (모형을 고치면 다시 찍는다) */
export const MODEL_PICTURES: Record<string, string> = { [yr8d]: yr8dPicture, [yr08]: yr08Picture, [yr6d]: yr6dPicture, [yr06]: yr06Picture, [vp60]: vp60Picture, [yr60]: yr60Picture, [vp80]: vp80Picture, [combine6115]: combine6115Picture, [combine6140]: combine6140Picture, [combine5101]: combine5101Picture, [combine570]: combine570Picture, [combine470]: combine470Picture, [yh5101]: yh5101Picture, [yh470]: yh470Picture, [aw6114]: aw6114Picture, [aw7114]: aw7114Picture, [combineaw]: combineawPicture, [aw573]: aw573Picture, [aw465]: aw465Picture, [combine573]: combine573Picture, [combine465]: combine465Picture, [yh6115]: yh6115Picture, [yh6140]: yh6140Picture, [yh1150]: yh1150Picture, [yh700m]: yh700mPicture, [srf6000]: srf6000Picture, [wlz6100]: wlz6100Picture, [yt490]: yt490Picture, [ym359]: ym359Picture, [jd6m]: jd6mPicture, [yh7115]: yh7115Picture, [axle]: axlePicture, [planting]: plantingPicture, [planting6]: planting6Picture, [shafts]: shaftsPicture, [shafts6]: shafts6Picture };
const AT: Record<string, string> = {
  "/diagrams/yr8d3d": yr8d, "/diagrams/axle3d": axle, "/diagrams/planting3d": planting, "/diagrams/shafts3d": shafts,
  "/diagrams/yr6d3d": yr6d, "/diagrams/yr6d-axle3d": axle, "/diagrams/yr6d-planting3d": planting6, "/diagrams/yr6d-shafts3d": shafts6,
  "/diagrams/vp60-3d": vp60, "/diagrams/vp60-3d?m=YR60D": yr60, "/diagrams/vp80-3d": vp80, "/diagrams/yh6115-3d": combine6115, "/diagrams/yh6115-head3d": yh6115, "/diagrams/yh1150-3d": yh1150, "/diagrams/yh700m-3d": yh700m, "/diagrams/srf6000-3d": srf6000, "/diagrams/wlz6100-3d": wlz6100, "/diagrams/yt490-3d": yt490, "/diagrams/ym359-3d": ym359, "/diagrams/jd6m-3d": jd6m,
  // 고른 모델의 모형 파일이 따로 있는 것
  "/diagrams/yr8d3d?m=YR08": yr08, "/diagrams/yr6d3d?m=YR06": yr06, "/diagrams/yh6115-3d?m=YH6140 / YH7140": combine6140, "/diagrams/yh6115-head3d?m=YH6140 / YH7140": yh6140,
  "/diagrams/yh6115-head3d?m=YH7115": yh7115, "/diagrams/yh6115-head3d?m=YH7140": yh7115, "/diagrams/yh6115-head3d?m=YH5101": yh5101, "/diagrams/yh6115-head3d?m=YH570": yh5101, "/diagrams/yh6115-head3d?m=YH470": yh470,
  "/diagrams/yh6115-3d?m=AW573": combine573, "/diagrams/yh6115-3d?m=AW465": combine465, "/diagrams/yh6115-3d?m=AW473": combine465, "/diagrams/yh6115-head3d?m=AW573": aw573, "/diagrams/yh6115-head3d?m=AW465": aw465, "/diagrams/yh6115-head3d?m=AW473": aw465,
  "/diagrams/yh6115-3d?m=AW6114": combineaw, "/diagrams/yh6115-head3d?m=AW6114": aw6114, "/diagrams/yh6115-head3d?m=AW7114": aw7114,
  "/diagrams/yh6115-3d?m=YH5101": combine5101, "/diagrams/yh6115-3d?m=YH570": combine570, "/diagrams/yh6115-3d?m=YH470": combine470,
};

/** 기계 한 대(또는 예취부)를 보는 화면의 주소인가: 자세한 모형(axle3d, yr6d-axle3d …)과 그리는 코드가 다르다 */
export const isMachineAt = (href: string) => /\/(yr\d+d|[a-z\d]+-(head)?)3d$/.test(href.split("?")[0]);

async function gunzip(b: ArrayBuffer): Promise<ArrayBuffer> {
  if (typeof DecompressionStream === "function") {
    const d = new DecompressionStream("gzip"), w = d.writable.getWriter();
    w.write(new Uint8Array(b)).then(() => w.close()).catch(() => undefined); // 잘못은 읽는 쪽에서 드러난다
    return new Response(d.readable).arrayBuffer();
  }
  const { gunzipSync } = await import("three/examples/jsm/libs/fflate.module.js");
  return gunzipSync(new Uint8Array(b)).slice().buffer as ArrayBuffer;
}
/** 줄여 둔 파일이면 푼다. 서버가 이미 풀어 보냈으면 그대로 쓴다 */
export const unpackModel = async (b: ArrayBuffer) => {
  const [a, c] = new Uint8Array(b, 0, 2);
  return a === 0x1f && c === 0x8b ? gunzip(b) : b;
};

const getting = new Map<string, Promise<ArrayBuffer>>();
/** 모형 파일을 받는다. 미리 받아 두는 중이면 그것을 쓰고, 실패하면 다음에 다시 받는다 */
export function fetchModel(file: string): Promise<ArrayBuffer> {
  let p = getting.get(file);
  if (!p) {
    p = fetch(file).then((r) => { if (!r.ok) throw new Error(`모형을 받지 못했어요 (${r.status})`); return r.arrayBuffer(); }).then(unpackModel);
    getting.set(file, p);
    p.catch(() => getting.delete(file));
  }
  return p;
}
const used = new Set<string>();
/** 다 읽은 모형의 원본은 버린다 (읽은 것은 Stage가 갖고 있다) */
export function dropModel(file: string) {
  getting.delete(file);
  used.add(file);
}

/** 이 주소(?m=모델까지)의 화면이 쓸 모형 파일 */
export const modelFileAt = (href: string): string | undefined => {
  const [path, query] = href.split("?");
  return AT[`${path}?m=${new URLSearchParams(query).get("m")}`] ?? AT[path];
};
/** 이 주소의 화면이 쓸 모형을 미리 받는다: 화면 코드를 받는 동안 같이 받게 */
export function warmModelAt(href: string) {
  const file = modelFileAt(href);
  if (!file || used.has(file)) return;
  const picture = new Image(); // 그림부터: 작아서 금방 받고, 모형을 받는 동안 보인다
  picture.fetchPriority = "high";
  picture.src = MODEL_PICTURES[file];
  fetchModel(file).catch(() => undefined);
}
