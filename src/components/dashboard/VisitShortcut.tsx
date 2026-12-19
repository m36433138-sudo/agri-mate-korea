import { ChevronRight, MapPin } from "lucide-react";
import { Link } from "react-router-dom";

/** 방문수리 목록으로 가는 그림 링크. 실제 직원 지도는 바로 아래에서만 표시해요. */
export function VisitShortcut() {
  return (
    <Link
      to="/onsite-repairs"
      className="group relative isolate flex min-h-32 flex-col justify-center overflow-hidden bg-primary/10 py-5 pl-5 pr-[45%] transition-colors hover:bg-primary/15 focus-visible:ring-inset"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 360 136"
        preserveAspectRatio="none"
        className="absolute inset-0 -z-10 h-full w-full"
      >
        <circle cx="298" cy="34" r="21" className="fill-amber-300/80" />
        <path
          d="M215 45q1-10 11-10a16 16 0 0 1 31 0q12 0 14 10zM301 49a9 9 0 0 1 10-7 13 13 0 0 1 25 1q8 0 10 6z"
          className="fill-white/80 dark:fill-white/15"
        />
        <path d="M78 136Q180 46 248 70T360 52V136" className="fill-primary/15" />
        <path d="M0 129Q122 97 200 94T360 65V136H0" className="fill-up/25" />
        <path d="M0 136Q203 79 360 94V136" className="fill-up/40" />
        <path d="M77 136Q172 107 360 105V136" className="fill-amber-200/80 dark:fill-amber-400/25" />
        <path
          d="M102 136Q210 110 360 118"
          fill="none"
          strokeDasharray="9 7"
          strokeWidth="2"
          className="stroke-white/90"
        />
      </svg>
      <svg aria-hidden="true" viewBox="0 0 176 116" className="absolute bottom-0 right-1 -z-10 w-[47%] max-w-48">
        <path d="M156 85V47m-12 38V58" className="stroke-emerald-900" strokeWidth="4" />
        <ellipse cx="156" cy="45" rx="10" ry="26" className="fill-emerald-700" />
        <ellipse cx="143" cy="59" rx="8" ry="16" className="fill-emerald-500" />
        <ellipse cx="84" cy="97" rx="72" ry="6" className="fill-slate-900/20" />
        <g transform="rotate(-4 80 72)">
          <rect x="15" y="31" width="83" height="55" rx="5" className="fill-white stroke-slate-300" />
          <path d="M15 69h83v16H15zM101 43h22q6 0 10 6l14 21v17h-46z" className="fill-primary" />
          <path d="M107 49h15q4 0 6 4l9 14h-30z" className="fill-slate-800" />
          <path d="M115 50h7l-7 16h-7z" className="fill-sky-200/40" />
          <rect x="106" y="71" width="9" height="3" rx="1" className="fill-slate-800" />
          <rect x="138" y="73" width="10" height="6" rx="2" className="fill-amber-200" />
          <rect x="13" y="83" width="137" height="6" rx="2" className="fill-slate-700" />
          <text x="56" y="57" textAnchor="middle" fontWeight="900" fontSize="15" className="fill-blue-700">
            CSGM
          </text>
          {[38, 124].map((x) => (
            <g key={x}>
              <circle cx={x} cy="88" r="12" className="fill-slate-800" />
              <circle cx={x} cy="88" r="6" className="fill-slate-300" />
            </g>
          ))}
        </g>
      </svg>
      <span className="flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
        <MapPin className="h-4 w-4" />
        출장 준비
      </span>
      <span className="mt-1 flex items-center text-xl font-bold tracking-tight">
        방문수리 접수
        <ChevronRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
      </span>
      <span className="mt-1 text-xs text-foreground/75">방문 일정과 순서 확인</span>
    </Link>
  );
}
