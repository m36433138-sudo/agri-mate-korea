import type { OperationStatus } from "@/types/operations";

export const teams = ["기사팀", "사무팀", "관리자"] as const;
export type Team = (typeof teams)[number];
export const branches = ["장흥", "강진"] as const;
export type Branch = (typeof branches)[number];

// 모든 레코드는 시연 전용이며 제품 사진은 기종을 구분하기 위한 대표 이미지예요.
export const machines = [
  {
    customer: "고객가",
    maker: "얀마",
    model: "YT5113AR",
    type: "트랙터",
    serial: "DEMO-740692",
    image: "/products/yt5115s.jpg",
    area: "장흥읍",
    branch: "장흥",
    balance: 240000,
  },
  {
    customer: "고객나",
    maker: "얀마",
    model: "YH1150",
    type: "콤바인",
    serial: "DEMO-102002",
    image: "/products/yh1150.jpg",
    area: "관산읍",
    branch: "장흥",
    balance: 0,
  },
  {
    customer: "고객다",
    maker: "얀마",
    model: "YR08F",
    type: "이앙기",
    serial: "DEMO-102003",
    image: "/products/yr08f.jpg",
    area: "안양면",
    branch: "장흥",
    balance: 180000,
  },
  {
    customer: "고객라",
    maker: "존디어",
    model: "6155M",
    type: "트랙터",
    serial: "DEMO-102004",
    image: "",
    area: "용산면",
    branch: "장흥",
    balance: 90000,
  },
  {
    customer: "고객마",
    maker: "얀마",
    model: "YT490AR",
    type: "트랙터",
    serial: "DEMO-102005",
    image: "/products/yt470a.jpg",
    area: "대덕읍",
    branch: "장흥",
    balance: 0,
  },
  {
    customer: "고객바",
    maker: "얀마",
    model: "YT5101AR",
    type: "트랙터",
    serial: "DEMO-102006",
    image: "/products/yt5125sd.jpg",
    area: "장흥읍",
    branch: "장흥",
    balance: 120000,
  },
  {
    customer: "고객사",
    maker: "얀마",
    model: "YT5113AR",
    type: "트랙터",
    serial: "DEMO-740690",
    image: "/products/yt5115s.jpg",
    area: "강진읍",
    branch: "강진",
    balance: 360000,
  },
  {
    customer: "고객아",
    maker: "존디어",
    model: "6155M",
    type: "트랙터",
    serial: "DEMO-102008",
    image: "",
    area: "군동면",
    branch: "강진",
    balance: 0,
  },
] as const;
export type Machine = (typeof machines)[number];

export interface Job {
  id: number;
  machine: Machine;
  issue: string;
  status: OperationStatus;
  worker: string;
  days: number;
  waiting?: boolean;
  visit?: string;
  notes?: string;
  parts?: string[];
}
export const sampleJobs: Job[] = [
  {
    id: 1,
    machine: machines[0],
    issue: "냉각수 누수 및 과열 점검",
    status: "수리중",
    worker: "직원A",
    days: 2,
    waiting: true,
  },
  {
    id: 2,
    machine: machines[1],
    issue: "예취부 작동 불량",
    status: "수리대기",
    worker: "직원A",
    days: 1,
    visit: "09:30",
  },
  {
    id: 3,
    machine: machines[2],
    issue: "이앙 깊이 조절 점검",
    status: "수리중",
    worker: "직원A",
    days: 3,
    visit: "13:00",
  },
  { id: 4, machine: machines[3], issue: "엔진오일 및 필터 교체", status: "수리완료", worker: "직원A", days: 1 },
  {
    id: 5,
    machine: machines[4],
    issue: "변속 시 소음 발생",
    status: "수리대기",
    worker: "직원A",
    days: 1,
    visit: "15:30",
  },
  { id: 6, machine: machines[5], issue: "라디에이터 호스 교체", status: "수리중", worker: "직원A", days: 4 },
  { id: 7, machine: machines[5], issue: "로터리 수리 접수", status: "입고대기", worker: "직원B", days: 1 },
  { id: 8, machine: machines[2], issue: "정기 점검", status: "출고대기", worker: "직원B", days: 2 },
  { id: 9, machine: machines[3], issue: "유압 장치 교체 견적 확인", status: "보류", worker: "직원B", days: 5 },
  {
    id: 10,
    machine: machines[6],
    issue: "냉각 팬 소음",
    status: "수리중",
    worker: "직원A",
    days: 1,
    visit: "11:00",
  },
  { id: 11, machine: machines[7], issue: "오일 필터 교체", status: "출고대기", worker: "직원B", days: 2 },
];

export interface Part {
  code: string;
  label: string;
  no: string;
  stock: [number, number];
  qty: number;
}
const radiator: Part[] = [
  { no: "1", code: "1A8060-00600", label: "라디에이터 조합", stock: [1, 0], qty: 1 },
  { no: "2", code: "1A8060-00620", label: "가스켓", stock: [12, 4], qty: 2 },
  { no: "3", code: "129107-44590", label: "라디에이터 캡", stock: [4, 3], qty: 1 },
  { no: "10", code: "1A8061-99050", label: "슈라우드 M조합 · 구형", stock: [0, 2], qty: 1 },
  { no: "10-1", code: "1A8061-99051", label: "슈라우드 M조합 · 신형", stock: [3, 1], qty: 1 },
  { no: "16", code: "119255-44660", label: "엔진 마운트 고무", stock: [2, 5], qty: 2 },
];
const filter: Part[] = [
  { no: "1", code: "JD-AL12345", label: "오일 필터", stock: [5, 2], qty: 1 },
  { no: "2", code: "JD-AL12346", label: "필터 패킹", stock: [4, 6], qty: 1 },
];
export const books = [
  {
    maker: "얀마",
    models: ["YT490AR", "YT5101AR", "YT5113AR"],
    group: "냉각 장치",
    title: "라디에이터",
    parts: radiator,
  },
  { maker: "존디어", models: ["6155M"], group: "윤활 장치", title: "오일 필터", parts: filter },
];
export const bookFor = (model: string) => books.find((book) => book.models.includes(model));
export const errors = [
  {
    code: "DEMO-E01",
    label: "냉각수 온도 경고",
    detail: "기사팀의 점검 기록과 관련 도면을 함께 보는 예시예요.",
    model: "YT5113AR",
  },
  {
    code: "DEMO-E02",
    label: "필터 점검 알림",
    detail: "오일 필터 관련 기록을 확인하는 예시예요.",
    model: "6155M",
  },
];
export const matches = (text: string, query: string) => {
  const normalize = (value: string) => value.toUpperCase().replace(/[\s-]/g, "");
  return normalize(text).includes(normalize(query));
};
export const won = (n: number) => n.toLocaleString("ko-KR") + "원";
export const visitsOf = (jobs: Job[]) =>
  jobs.filter((j) => j.visit).sort((a, b) => a.visit.localeCompare(b.visit));

export const isUpcoming = (job: Job) => !!job.visit && !["수리완료", "출고대기", "보류"].includes(job.status);
