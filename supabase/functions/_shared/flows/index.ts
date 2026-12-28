import type { Flow } from "./types.ts";
import { monthClose } from "./month_close.ts";
import { vatPrep } from "./vat_prep.ts";
import { payday } from "./payday.ts";
import { saleClose } from "./sale_close.ts";
import { hire, leaveJob } from "./hire.ts";

/** 새 업무는 파일 하나를 만들어 여기에 한 줄 더한다 (순서 = 화면에 보이는 순서) */
export const FLOWS: Flow[] = [
  monthClose,
  vatPrep,
  payday,
  saleClose,
  hire,
  leaveJob,
];
