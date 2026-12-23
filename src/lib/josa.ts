/** 받침에 맞춰 조사를 붙인다: 「YT5113이」 「트랙터가」. 숫자·영문은 읽는 소리로 (3 = 삼, L = 엘) */
const DIGIT_BATCHIM = [true, true, false, true, false, false, true, true, true, false]; // 영 일 이 삼 사 오 육 칠 팔 구
const LETTER_BATCHIM = /[LMNRlmnr]/;

export function hasBatchim(word: string): boolean {
  const c = word.replace(/[\s)\]」』"'.,-]+$/g, "").slice(-1);
  if (/[가-힣]/.test(c)) return (c.charCodeAt(0) - 0xac00) % 28 !== 0;
  if (/\d/.test(c)) return DIGIT_BATCHIM[Number(c)];
  return LETTER_BATCHIM.test(c);
}

/** josa("트랙터", "이", "가") → 「트랙터가」 */
export const josa = (word: string, withBatchim: string, without: string) => `${word}${hasBatchim(word) ? withBatchim : without}`;
