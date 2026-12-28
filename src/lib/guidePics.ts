import { GUIDE_PICS_A } from "@/lib/guidePicsA";
import { GUIDE_PICS_B } from "@/lib/guidePicsB";

/**
 * 업무 길잡이의 화면 사진: 일감 id → 사진과 번호마다 할 말.
 * 사진은 연습용 전산(꾸민 자료)에서 직접 눌러 보며 찍은 것이고, public/guide/work/ 에 webp(가로 750, 80KB 안쪽)로 있다.
 * 번호는 일감 안에서 1부터 이어지고, 사진 한 장에 넷까지다 (src/lib/guidePics.test.ts 가 지킨다).
 */
export type GuidePic = { file: string; title: string; marks: { n: number; say: string }[] };
export type GuidePics = Record<string, GuidePic[]>;

export const GUIDE_PICS: GuidePics = { ...GUIDE_PICS_A, ...GUIDE_PICS_B };

export const guidePicUrl = (file: string): string => `/guide/work/${file}`;
export const picsOf = (id: string | null | undefined): GuidePic[] => (id && GUIDE_PICS[id]) || [];
