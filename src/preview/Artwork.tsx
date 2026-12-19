import { Tractor } from "lucide-react";
import type { Machine } from "./data";

export function Brand() {
  return (
    <span className="brand">
      <svg width="37" height="32" viewBox="0 0 37 32" fill="none" aria-hidden="true">
        <path d="M0 16L10 1H25L14 16l10 15H10Z" fill="#3485ff" />
        <path d="M16 16L26 1H37L27 16Z" fill="#83cbff" />
        <path d="M16 16H27L37 31H26Z" fill="#2364e9" />
      </svg>
      CSGM
    </span>
  );
}

export function MachinePhoto({ machine }: { machine: Machine }) {
  return (
    <span className="machine-photo">
      {machine.image ? (
        <img src={machine.image} alt={machine.type + " 대표 사진"} />
      ) : (
        <Tractor size={38} color="#268247" aria-label={machine.type} />
      )}
    </span>
  );
}

export function Landscape() {
  return (
    <div className="landscape" aria-hidden="true">
      <svg viewBox="0 0 560 180" preserveAspectRatio="none" width="100%" height="100%">
        <defs>
          <linearGradient id="hills" x2="0" y2="1">
            <stop stopColor="#bddaff" />
            <stop offset="1" stopColor="#e9f4ff" />
          </linearGradient>
          <g id="wind" fill="white" stroke="#abc8f1" strokeWidth=".5">
            <path d="M-1 0h2l1.8 65h-5.6zM0 0L-28 13-8 0zM0 0L4-32 6-9zM0 0L26 18 4 8z" />
            <circle r="3" />
          </g>
        </defs>
        <g fill="white" opacity=".76">
          <path d="M88 51q4-9 15-8c5-18 29-18 32-4q11-1 14 9l13 3Z" />
          <path d="M398 31q5-6 13-6c5-16 26-14 30 0q9-2 16 6Z" />
        </g>
        <path d="M0 116Q90 97 142 80T254 74Q304 88 368 77T488 61L560 46V180H0" fill="#d2e6ff" />
        <path d="M0 123Q86 116 147 96T284 85Q432 111 560 66V180H0" fill="url(#hills)" />
        <use href="#wind" transform="translate(191 54) scale(.9)" />
        <use href="#wind" transform="translate(143 75) scale(.65)" />
        <g fill="#76abea" opacity=".67">
          {Array.from({ length: 27 }, (_, i) => (
            <ellipse key={i} cx={100 + i * 20} cy={118 - i * 0.7} rx="11" ry={8 + (i % 4) * 4} />
          ))}
        </g>
        <path d="M0 125Q161 107 362 119T560 100V180H0" fill="#f2f9ff" />
        <path d="M0 145Q130 111 264 118Q447 125 560 105V180H0" fill="#cce4ff" />
        <g fill="none" stroke="#f5faff" strokeWidth="3" opacity=".8">
          {Array.from({ length: 14 }, (_, i) => (
            <path
              key={i}
              d={"M" + (250 + i * 12) + " 119Q" + (130 + i * 33) + " 130 " + (-200 + i * 80) + " 185"}
            />
          ))}
        </g>
      </svg>
      <img src="/products/yt5125sg.jpg" alt="" />
    </div>
  );
}

// 방문 순서를 나타내는 가상 약도. 실제 주소나 지도 서비스는 사용하지 않아요.
export function VisitMap({ stops, current }: { stops: string[]; current: number }) {
  const points = [
    [59, 93],
    [163, 52],
    [268, 80],
  ];
  return (
    <svg className="map" viewBox="0 0 320 132" role="img" aria-label="방문 순서 예시 약도">
      <rect width="320" height="132" fill="#e9eff6" />
      <path fill="#d5ecdc" d="M0 0H104L70 56 0 31ZM178 132l35-50 43 50zM262 0h58v38l-35 12z" />
      <path fill="none" stroke="#badbfa" strokeWidth="15" d="M0 131Q56 105 130 120T235 54Q255 22 298 0" />
      <path
        stroke="white"
        strokeWidth="5"
        fill="none"
        d="M0 33L320 115M0 96L190 0M84 0L18 132M172 0L135 132M217 132L320 28M0 61L320 19M97 0L86 132M162 0L301 132"
      />
      <path
        fill="none"
        stroke="#4b8ef9"
        strokeWidth="3"
        strokeDasharray="5 3"
        d={
          "M" +
          points
            .slice(0, stops.length)
            .map((p) => p.join(" "))
            .join(" L")
        }
      />
      {stops.map((stop, i) => (
        <g key={i} transform={"translate(" + points[i].join(" ") + ")"}>
          <circle stroke="white" strokeWidth="2" r="12" fill={current === i ? "#1461f5" : "#476083"} />
          <text fontSize="12" textAnchor="middle" fill="white" y="4">
            {i + 1}
          </text>
          <text fontSize="12" textAnchor="middle" fill="#243e5d" y="-18">
            {stop}
          </text>
        </g>
      ))}
    </svg>
  );
}
