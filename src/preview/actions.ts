import {
  ChartNoAxesCombined,
  ClipboardList,
  FileText,
  Package,
  ScrollText,
  Siren,
  Truck,
  Users,
  Wallet,
  Wrench,
  BookOpen,
  Boxes,
  MapPinned,
  Camera,
  ShieldCheck,
} from "lucide-react";
import type { OperationStatus } from "@/types/operations";
import type { Job, Team } from "./data";

export const actions = {
  "수리 입력": Wrench,
  "부품 도면": BookOpen,
  방문수리: MapPinned,
  에러코드: Siren,
  "사진 검색": Camera,
  고객관리: Users,
  부품관리: Boxes,
  "거래 원장": ScrollText,
  작업현황판: ClipboardList,
  출고대기: Truck,
  실적현황: ChartNoAxesCombined,
  "부품 판매": Package,
  "입금 등록": Wallet,
  보험수리: ShieldCheck,
  "지출 등록": FileText,
};
export type Action = keyof typeof actions;
export const defaults: Record<Team, Action[]> = {
  기사팀: ["수리 입력", "부품 도면", "방문수리", "에러코드", "사진 검색", "고객관리"],
  사무팀: ["입금 등록", "부품 판매", "거래 원장", "지출 등록", "보험수리", "출고대기"],
  관리자: ["실적현황", "작업현황판", "거래 원장", "고객관리", "부품관리", "방문수리"],
};

export type Filter = OperationStatus | "전체" | "부품대기";
export type ViewJob = (job: Job) => void;
