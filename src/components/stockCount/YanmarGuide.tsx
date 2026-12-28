import type { ReactNode } from "react";

/* 얀마 화면을 보고 따라 할 수 있게 우리가 새로 그린 단순한 그림 (얀마 화면 사진·로고는 넣지 않는다) */
const RED = "#e11d2e", INK = "#334155", SOFT = "#cbd5e1", DARK = "#26324a";
const T = ({ x, y, children, size = 12, fill = INK, bold, end }: { x: number; y: number; children: ReactNode; size?: number; fill?: string; bold?: boolean; end?: boolean }) => <text x={x} y={y} fontSize={size} fill={fill} fontWeight={bold ? 700 : 400} textAnchor={end ? "end" : "start"}>{children}</text>;
const Dot = ({ x, y, n }: { x: number; y: number; n: string }) => <g><circle cx={x} cy={y} r={11} fill={RED} /><text x={x} y={y + 4.5} fontSize={13} fontWeight={700} fill="#fff" textAnchor="middle">{n}</text></g>;
const Ring = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => <rect x={x} y={y} width={w} height={h} rx={6} fill="none" stroke={RED} strokeWidth={2.5} />;
const Rows = ({ x, y, w, n, h = 18 }: { x: number; y: number; w: number; n: number; h?: number }) => <>{Array.from({ length: n }, (_, i) => <g key={i}><rect x={x} y={y + i * h} width={w} height={h} fill={i % 2 ? "#f8fafc" : "#fff"} /><rect x={x + 26} y={y + i * h + 6} width={w * 0.2} height={6} rx={3} fill={SOFT} /><rect x={x + 26 + w * 0.26} y={y + i * h + 6} width={w * 0.3} height={6} rx={3} fill={SOFT} /><rect x={x + 26 + w * 0.63} y={y + i * h + 6} width={w * 0.18} height={6} rx={3} fill={SOFT} /></g>)}</>;
const Pic = ({ label, h, children }: { label: string; h: number; children: ReactNode }) => <svg viewBox={`0 0 340 ${h}`} role="img" aria-label={label} className="mt-2 w-full max-w-md rounded-xl border bg-white">{children}</svg>;

function Menu() {
  return (
    <Pic h={150} label="왼쪽 어두운 메뉴에서 Parts Inventory 를 누르는 그림">
      <rect width={128} height={150} fill={DARK} />
      {["부품검색", "발주", "주문현황"].map((t, i) => <T key={t} x={16} y={26 + i * 24} fill="#cbd5e1">{t}</T>)}
      <rect x={6} y={82} width={116} height={26} rx={5} fill="#3b4a68" /><T x={16} y={99} fill="#fff" bold>Parts Inventory</T><T x={16} y={128} fill="#cbd5e1">Parts Sales</T>
      <Ring x={5} y={81} w={118} h={28} /><Dot x={142} y={95} n="1" />
      <rect x={164} y={18} width={96} height={9} rx={4} fill={SOFT} /><rect x={164} y={40} width={158} height={92} rx={6} fill="#f1f5f9" />
    </Pic>
  );
}
function Adjust() {
  return (
    <Pic h={150} label="Parts Inventory 화면 오른쪽의 재고 조정 단추 그림">
      <T x={14} y={24} size={14} bold>Parts Inventory</T>
      <rect x={14} y={36} width={90} height={20} rx={4} fill="#f1f5f9" /><rect x={112} y={36} width={90} height={20} rx={4} fill="#f1f5f9" />
      <rect x={122} y={66} width={104} height={24} rx={4} fill="#fff" stroke={SOFT} /><T x={131} y={82} size={11}>새로운 부품 등록</T>
      <rect x={234} y={66} width={92} height={24} rx={4} fill="#fff" stroke={INK} /><T x={243} y={82} bold>(+) 재고 조정</T>
      <Ring x={231} y={63} w={98} h={30} /><Dot x={318} y={50} n="2" />
      <rect x={14} y={98} width={312} height={16} fill={DARK} /><Rows x={14} y={114} w={312} n={2} />
    </Pic>
  );
}
function Upload() {
  return (
    <Pic h={138} label="열린 창에서 파일 선택을 누르고 Upload 를 누르는 그림">
      <rect x={10} y={8} width={320} height={122} rx={8} fill="#fff" stroke={SOFT} /><T x={24} y={31} size={14} bold>(+) 재고 조정</T><T x={312} y={30} size={14} end>×</T>
      <rect x={24} y={62} width={72} height={26} rx={4} fill="#f1f5f9" stroke={INK} /><T x={35} y={79}>파일 선택</T><T x={104} y={79} size={10.5}>얀마재고조정_….xlsx</T>
      <rect x={242} y={62} width={70} height={26} rx={4} fill={DARK} /><T x={256} y={79} fill="#fff" bold>Upload</T>
      <Ring x={21} y={59} w={78} h={32} /><Dot x={34} y={49} n="3" /><Ring x={239} y={59} w={76} h={32} /><Dot x={300} y={49} n="4" />
      <rect x={24} y={102} width={288} height={14} fill={DARK} />
    </Pic>
  );
}
function Next() {
  return (
    <Pic h={150} label="표에 뜬 줄을 확인하고 다음을 누르는 그림">
      <rect x={10} y={8} width={320} height={134} rx={8} fill="#fff" stroke={SOFT} />
      <rect x={24} y={20} width={292} height={16} fill={DARK} /><T x={30} y={32} size={10} fill="#fff">No.</T><T x={56} y={32} size={10} fill="#fff">부품번호</T><T x={128} y={32} size={10} fill="#fff">부품명</T>
      <Rows x={24} y={36} w={292} n={3} />
      <Ring x={22} y={34} w={296} h={56} /><Dot x={310} y={62} n="5" />
      <rect x={188} y={106} width={56} height={24} rx={4} fill="#fff" stroke={SOFT} /><T x={204} y={122}>추가</T>
      <rect x={256} y={106} width={60} height={24} rx={4} fill={DARK} /><T x={274} y={122} fill="#fff" bold>다음</T><Ring x={253} y={103} w={66} h={30} /><Dot x={241} y={100} n="6" />
    </Pic>
  );
}

const Step = ({ n, title, children, pic }: { n: number; title: ReactNode; children?: ReactNode; pic?: ReactNode }) => (
  <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">{n}</span>
    <div className="min-w-0 flex-1 pb-5"><p className="pt-0.5 text-[15px] font-semibold leading-snug">{title}</p>{children && <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{children}</p>}{pic}</div></li>
);

/** 얀마 전산에 올리는 순서 */
export function YanmarGuide() {
  return (
    <section className="rounded-2xl border bg-card p-4">
      <h3 className="text-base font-bold">얀마 전산에 올리는 방법</h3>
      <p className="mb-4 mt-0.5 text-sm text-muted-foreground">컴퓨터로 하는 게 편해요. 그림은 알아보기 쉽게 간단히 그린 거라 실제 화면과 조금 달라요.</p>
      <ol>
        <Step n={1} title={<>얀마 Parts Xpress에 들어가 왼쪽 메뉴 「Parts Inventory」를 눌러요</>} pic={<Menu />} />
        <Step n={2} title={<>오른쪽 위 「(+) 재고 조정」을 눌러요</>} pic={<Adjust />} />
        <Step n={3} title={<>열린 창에서 「파일 선택」으로 방금 받은 엑셀을 고르고 「Upload」를 눌러요</>} pic={<Upload />}>파일이 여러 개면 하나씩 올려요. 장흥 파일과 강진 파일을 섞지 마세요.</Step>
        <Step n={4} title={<>표에 뜬 줄 수와 부품번호, 수량을 확인하고 「다음」을 눌러요</>} pic={<Next />}>그다음은 얀마 화면 안내대로 끝까지 진행해요.</Step>
        <Step n={5} title={<>여기로 돌아와 「얀마에 올렸어요」를 눌러요</>}>어느 열까지 올렸는지 표시되고, 그 뒤에 수량이 바뀐 부품이 있으면 알려 줘요.</Step>
      </ol>
      <div className="rounded-xl bg-muted/50 p-3 text-sm leading-snug text-muted-foreground">
        <p className="font-semibold text-foreground">엑셀에서 알아 둘 것</p>
        <p className="mt-1">빨간 칸(창고 코드, 품번, 이름, 판매가, 공임, 수량, 위치)만 얀마에 들어가요. J열(Price Change)은 비워 뒀어요. 그래야 얀마가 가격을 올리거나 내릴 때 얀마 전산의 판매가도 저절로 바뀌어요.</p>
      </div>
    </section>
  );
}
