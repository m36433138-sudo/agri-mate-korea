import { Link } from "react-router-dom";
import { ChevronRight, Tractor, Wallet, Wrench } from "lucide-react";
import { accountLabel, receivablesPath } from "@/lib/serviceLinks";
import { useCustomerFamily } from "./familyData";

interface Props {
  customer?: { id: string; name: string } | null;
  machines?: number;
  related?: number;
  repairs?: { repair_date: string }[];
  failed: boolean;
  showBalances: boolean;
  isMachine?: boolean;
}

export function ServiceOverview({ customer, machines, related, repairs, failed, showBalances, isMachine }: Props) {
  const { data, isLoading, isError } = useCustomerFamily(showBalances ? customer?.id : null);
  const account = (id: string, name: string) => {
    const balance = accountLabel(data?.outstanding[id]);
    return (
      <Link
        key={id}
        to={receivablesPath(id)}
        className="grid min-w-0 basis-full grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 border-t border-white/20 px-3 py-2.5 hover:bg-white/10 sm:block sm:flex-1 sm:border-t-0"
      >
        <span className="flex items-center gap-1.5 text-xs text-indigo-100">
          <Wallet className="h-4 w-4" />
          {balance.label}
          <ChevronRight className="ml-auto h-4 w-4" />
        </span>
        <strong className="row-span-2 block text-lg tabular-nums [overflow-wrap:anywhere] sm:mt-1">
          {isError ? "조회 실패" : isLoading ? "조회 중" : balance.amount}
        </strong>
        <span className="block min-w-0 text-xs text-indigo-100 [overflow-wrap:anywhere]">{name}</span>
      </Link>
    );
  };
  return (
    <nav
      aria-label="정비와 미수금 바로가기"
      className="mt-4 overflow-hidden rounded-2xl bg-gradient-to-br from-[#101e42] via-[#20377e] to-[#414fd0] p-1.5 text-white print:hidden"
    >
      <div className="flex flex-wrap divide-white/20 sm:divide-x">
        {!isMachine && (
          <Link to="#machines" className="block min-w-0 flex-1 rounded-xl px-3 py-2.5 hover:bg-white/10">
            <span className="flex items-center gap-1.5 text-xs text-indigo-100">
              <Tractor className="h-4 w-4" />
              보유 기계
              <ChevronRight className="ml-auto h-4 w-4" />
            </span>
            <strong className="mt-1 block text-lg tabular-nums">
              {machines === undefined ? (failed ? "조회 실패" : "조회 중") : machines + "대"}
            </strong>
            <span className="text-xs text-indigo-100">
              {related ? "관계 고객 " + related + "대" : "이전 내역 보기"}
            </span>
          </Link>
        )}
        <Link to="#repairs" className="block min-w-0 flex-1 rounded-xl px-3 py-2.5 hover:bg-white/10">
          <span className="flex items-center gap-1.5 text-xs text-indigo-100">
            <Wrench className="h-4 w-4" />
            수리 이력
            <ChevronRight className="ml-auto h-4 w-4" />
          </span>
          <strong className="mt-1 block text-lg tabular-nums">
            {failed ? "조회 실패" : repairs ? repairs.length + "건" : "조회 중"}
          </strong>
          {repairs?.[0] && (
            <span className="text-xs text-indigo-100">최근 {repairs[0].repair_date.replace(/-/g, ".")}</span>
          )}
        </Link>
        {showBalances &&
          customer &&
          account(customer.id, isMachine ? "현 소유자 · " + customer.name + " 장부" : "본인 거래 원장")}
      </div>
      {showBalances && data?.head && (
        <div className="sm:border-t sm:border-white/20">
          {account(data.head.id, "미수 함께 · " + data.head.name + " 대표 장부")}
        </div>
      )}
    </nav>
  );
}
