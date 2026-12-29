/** 겉면의 결: 거친 정도(rough 0=거울 1=고무), 쇠 느낌(metal), 주물처럼 우둘투둘한 정도(grain), 색기를 빼는 정도(dull). 모두 0~1 */
export type Finish = { rough: number; metal: number; grain: number; dull: number };

const RUBBER: Finish = { rough: 0.92, metal: 0, grain: 0.55, dull: 0 };
const COAT: Finish = { rough: 0.42, metal: 0, grain: 0.12, dull: 0.3 };      // 검게 칠한 틀과 브래킷
const DARK: Finish = { rough: 0.56, metal: 0, grain: 0.2, dull: 0.2 };      // 검은 플라스틱, 의자
const PAINT: Finish = { rough: 0.28, metal: 0, grain: 0, dull: 0 };        // 칠한 겉판
const PLASTIC: Finish = { rough: 0.4, metal: 0, grain: 0.05, dull: 0 };  // 묘탑재대, 비료통, 플로트
const CAST: Finish = { rough: 0.44, metal: 0.85, grain: 1, dull: 0.25 };     // 알루미늄 케이스
const IRON: Finish = { rough: 0.5, metal: 0.6, grain: 0.85, dull: 0.4 };   // 주철
const STEEL: Finish = { rough: 0.2, metal: 1, grain: 0.05, dull: 0 };   // 깎은 축, 도금
const GLASS: Finish = { rough: 0.06, metal: 0.1, grain: 0, dull: 0 };
/** 회청색으로 비치는 플라스틱 통(살포기 호퍼): 유리처럼 맑게 그리면 통이 안 보인다. look.ts는 rough < 0.1에 dull이 든 것을 이것으로 안다 */
const SMOKE: Finish = { rough: 0.08, metal: 0, grain: 0, dull: 0.4 };

/** 고무로 된 것: 바퀴의 검은 부분, 크롤러, 벨트, 호스 */
const SOFT = /^((ch-)?[fr]wheel|crawler|belt|sidebelts|drivebelt|63|fhoses|harness|tyre|curtain|hose)$/;
const CLEAR = /^(cabglass|cabdoor|mirror|cb-glass|sphopper|pshopper)$/;
/** 유리나 투명한 통이 든 조각: 투명하게 그려 캐빈 속 좌석과 핸들, 살포기 호퍼 속이 보인다 (거울은 비치기만 한다) */
export const isPane = (mesh: string) => /^(cabglass|cabdoor|cb-glass|sphopper|pshopper)([_-]|$)/.test(mesh);

/** 모형의 색(0~1, 화면에 보이는 값)과 조각 이름으로 재질을 가린다. 모형 파일에는 색만 있고, 색은 scripts/models가 재질마다 정해 둔 것을 쓴다 */
export function finishOf(r: number, g: number, b: number, mesh: string): Finish {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), vivid = hi ? (hi - lo) / hi : 0;
  const unit = mesh.split("_")[0].replace(/-\d+$/, "");
  if (CLEAR.test(unit) && hi < 0.96 && b >= r && (vivid > 0.25 || hi > 0.4)) return /hopper$/.test(unit) ? SMOKE : GLASS;   // 문틀의 검은 칠은 유리가 아니다
  if (hi < 0.26) return SOFT.test(unit) || hi < 0.1 ? RUBBER : hi < 0.235 ? COAT : DARK;
  if (vivid > 0.62) return PAINT;
  const warm = r >= g && g >= b;
  if (warm && vivid > 0.4 && hi > 0.7 && hi < 0.795 && /^[fr]wheel$/.test(unit)) return PAINT;   // 트랙터의 누런 휠
  if (hi >= 0.795) return vivid > 0.4 && warm && hi < 0.815 ? STEEL : vivid > 0.3 ? PAINT : hi >= 0.87 ? PAINT : PLASTIC;
  if (hi < 0.42) return DARK;
  if (vivid > 0.2) return warm ? STEEL : hi < 0.55 ? IRON : PAINT;
  if (hi < 0.6) return IRON;
  return hi < 0.75 ? CAST : STEEL;
}
