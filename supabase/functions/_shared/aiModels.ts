/**
 * AI 기능마다 어떤 AI를 쓰는지 (한 곳에서만 정한다).
 * 서버(_shared/claude.ts)와 화면(AI 사용량)이 같이 쓰므로 다른 것을 가져오지 않는 순수 파일로 둔다.
 *
 * 나누는 기준: 읽은 숫자가 그대로 매입·매출·장부가 되거나, 여러 자료를 스스로 찾아 엮어야 하면(물어보기) 「꼼꼼」,
 * 틀려도 바로 티가 나거나 재고·도면과 대조해 걸러지면 「기본」. 「최고」는 검산이 안 맞은 서류를 한 번 더 읽을 때와
 * 눈썰미가 중요한 「사진으로 부품 찾기」에만 쓰고, 비싸서 한 사람 하루 횟수(personDaily)를 따로 건다.
 */
export type AiLevel = "basic" | "careful" | "best";

/** USD / 100만 토큰 */
type Rate = { input: number; output: number; cacheRead: number };

export const AI_LEVELS: Record<AiLevel, { model: string; label: string; rate: Rate; /** 프롬프트가 이보다 길면 이 요금 */ long?: { over: number; rate: Rate } }> = {
  basic: {
    model: "claude-haiku-5-5", label: "기본",
    rate: { input: 0.1, output: 0.5, cacheRead: 0.01 },
    long: { over: 100_000, rate: { input: 0.5, output: 2.5, cacheRead: 0.05 } },
  },
  careful: { model: "claude-sonnet-5-6", label: "꼼꼼", rate: { input: 2, output: 10, cacheRead: 0.1 } },
  best: { model: "claude-opus-5-5", label: "최고", rate: { input: 4, output: 20, cacheRead: 0.2 } },
};
/** 캐시 쓰기는 입력 요금의 1.25배(5분 보관), 2배(1시간 보관) */
const CACHE_WRITE = 1.25, CACHE_WRITE_1H = 2;

export type AiFeature = {
  label: string;
  level: AiLevel;
  /** 검산이 안 맞을 때 한 번 더 읽는 AI */
  recheck?: AiLevel;
  /** 왜 이 AI인지 (AI 사용량 화면에 보인다) */
  why: string;
  /** 한 사람 하루 횟수를 따로 거는 기능 (횟수는 ai_settings.feature_daily, AI 사용량 화면에서 바꾼다) */
  personDaily?: boolean;
  /** 지금 화면에서 부르지 않는 기능 */
  unused?: boolean;
};

export const AI_FEATURES: Record<string, AiFeature> = {
  "read-receipt": { label: "영수증·명세서 읽기", level: "careful", recheck: "best", why: "매입·지출 금액이 돼요. 수량×단가와 합계를 검산하고, 안 맞으면 최고 AI로 한 번 더 읽어요" },
  "read-yanmar-settlement": { label: "얀마 정산서 읽기", level: "careful", why: "기계 매입가와 갚을 돈이 돼요. 줄마다 계산이 맞는지 화면에서 검산해요" },
  "parse-billing-pdf": { label: "청구서 PDF 읽기", level: "careful", why: "수리이력 금액(매출)이 돼요. 청구서 합계와 검산해요" },
  "read-machine-plate": { label: "기계 명판 읽기", level: "careful", why: "제조번호가 한 글자만 틀려도 다른 기계가 돼요" },
  chat: { label: "물어보기", level: "careful", why: "전산 자료를 스스로 여러 번 찾아 엮어 답해요. 필요한 것만 찾아 읽어서, 자료를 통째로 읽던 예전보다 질문 하나 값이 싸요" },
  "chat-best": { label: "물어보기 (더 꼼꼼히)", level: "best", personDaily: true, why: "직원이 「더 꼼꼼히 다시」를 눌렀을 때만 써요. 값이 두 배쯤이라 필요하면 하루 횟수를 정하세요" },
  "help-chat": { label: "도우미 (예전)", level: "basic", why: "물어보기로 합쳤어요. 새로고침하지 않은 화면에서만 불러요" },
  "find-part-by-photo": { label: "사진으로 부품 찾기", level: "best", personDaily: true, why: "사진 속 부품을 도면 그림과 견줘야 해서 눈썰미가 중요해요. 비싸서 하루 횟수를 정해 뒀어요" },
  "read-part-label": { label: "부품 라벨 읽기", level: "basic", why: "읽은 번호를 재고·도면과 대조해 걸러요" },
  "ingest-document": { label: "지식베이스 문서 읽기", level: "basic", why: "쪽 수가 많고, 찾기용 정리라 기본 AI로 충분해요" },
  "accounting-chat": { label: "회계 AI", level: "basic", why: "", unused: true },
  "recognize-parts": { label: "사진 부품 인식(정비)", level: "basic", why: "", unused: true },
};

/** 표에 없는 기능은 싼 AI로 */
export const levelOf = (feature: string): AiLevel => AI_FEATURES[feature]?.level ?? "basic";
export const modelOf = (level: AiLevel): string => AI_LEVELS[level].model;

/** 사람이 읽는 AI 이름: 「claude-이름-5-6」 → 「이름 5.6」. 두 AI를 같이 쓴 기록(+)은 둘 다 */
export function modelName(model: string | null | undefined): string {
  return (model ?? "").split("+").filter(Boolean).map((m) => {
    const x = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?/.exec(m);
    return x ? `${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}${x[3] ? `.${x[3]}` : ""}` : m;
  }).join(" + ");
}

export type Usage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  /** 캐시 쓰기 가운데 1시간 보관 몫 */
  cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null;
};

/** 한 번 부른 요금(USD). 모르는 모델은 가장 비싼 요금으로 (한도를 덜 세지 않게) */
export function usageCostUsd(model: string, u: Usage): number {
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const hour = Math.min(u.cache_creation?.ephemeral_1h_input_tokens ?? 0, write);
  const lv = Object.values(AI_LEVELS).find((l) => l.model === model) ?? AI_LEVELS.best;
  const r = lv.long && u.input_tokens + read + write > lv.long.over ? lv.long.rate : lv.rate;
  return (u.input_tokens * r.input + (write - hour) * r.input * CACHE_WRITE + hour * r.input * CACHE_WRITE_1H + read * r.cacheRead + u.output_tokens * r.output) / 1_000_000;
}
