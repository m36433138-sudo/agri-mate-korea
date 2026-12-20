import { ArrowUpRight, MapPin } from "lucide-react";
import { Link } from "react-router-dom";

/** 사진은 방문 목록의 표지예요. 실제 출장 위치는 아래 지도에만 표시해요. */
export function VisitShortcut() {
  return (
    <Link
      to="/onsite-repairs"
      className="group relative isolate flex min-h-40 flex-col items-start justify-center overflow-hidden bg-gradient-to-br from-[#eaf4ff] via-[#f1f8ff] to-[#badaff] py-5 pl-5 pr-[46%] focus-visible:ring-inset dark:from-[#102542] dark:via-[#19385c] dark:to-[#a9cdef]"
    >
      <div aria-hidden="true" className="absolute inset-y-0 right-0 -z-10 w-[65%] bg-gradient-to-b from-[#a7d4ff] via-[#f1f9ff] to-[#d7ecff] [mask-image:linear-gradient(90deg,transparent,black_48%)]">
        <svg viewBox="0 0 240 160" preserveAspectRatio="none" className="h-full w-full">
          <path fill="white" opacity=".75" d="M35 46q1-6 9-6a11 11 0 0 1 21 0q10-1 12 6zm158-19q3-6 10-5a9 9 0 0 1 17 0q6-1 9 5z" />
          <path fill="#c1dffa" d="M0 103Q45 72 88 85T170 81T240 69V113H0Z" />
          <path fill="#96c4ef" d="M0 112Q60 82 130 101T240 85V114H0Z" />
          <path fill="#d7ebfb" d="M0 109H240V160H0Z" />
          <path fill="white" d="M37 109l1-44h1l1 44zm1-44L36 44l3 8v13l17 10-10-3-8-7-17 10 6-7z" />
          <path stroke="white" strokeWidth="2" d="M0 119H240M0 128H240M0 147H240M100 109L-50 160M104 109L9 160M108 109L65 160M112 109L118 160M116 109L176 160M120 109L237 160M124 109L315 160" />
        </svg>
      </div>
      <span aria-hidden="true" className="absolute bottom-[11%] right-[6%] -z-10 h-4 w-[37%] rounded-[50%] bg-slate-900/30 blur-md" />
      <img
        src="/products/yt6135-yt6145.jpg"
        alt=""
        className="absolute right-[1%] -z-10 h-[92%] w-[48%] object-contain mix-blend-multiply motion-safe:transition-transform motion-safe:group-hover:scale-105"
      />
      <span className="flex items-center gap-1 text-xs font-bold text-blue-700 dark:text-blue-200">
        <MapPin className="h-4 w-4" /> 출장 준비
      </span>
      <span className="mt-1 text-[22px] font-extrabold tracking-tight sm:text-2xl">방문수리 접수</span>
      <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#153561] px-3 py-2 text-xs font-bold text-white group-hover:bg-blue-700 dark:bg-white dark:text-slate-900 dark:group-hover:bg-blue-100">
        방문 일정 보기 <ArrowUpRight className="h-4 w-4" />
      </span>
    </Link>
  );
}
