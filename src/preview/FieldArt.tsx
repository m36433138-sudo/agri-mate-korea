/** 홈 시안의 출장 차량과 예시 약도. 실제 위치나 지도 타일은 사용하지 않아요. */
export function ServiceTruck() {
  return (
    <svg className="country" viewBox="0 0 520 235" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
      <defs>
        <linearGradient id="ridge" x2="0" y2="1">
          <stop stopColor="#91c7e5" />
          <stop offset="1" stopColor="#caead7" />
        </linearGradient>
        <linearGradient id="paint" x2=".15" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".65" stopColor="#f7fbff" />
          <stop offset="1" stopColor="#a6cde6" />
        </linearGradient>
        <linearGradient id="glass" x2="1" y2="1">
          <stop stopColor="#153e67" />
          <stop offset="1" stopColor="#457b99" />
        </linearGradient>
        <g id="tire">
          <circle r="17" fill="#122c49" />
          <circle r="12" fill="#425674" />
          <circle r="9" fill="#d6e8ef" />
          <circle r="5" fill="#849eb3" />
          <circle r="2.5" fill="#43597b" />
        </g>
        <g id="poplar">
          <path d="M0 0V-35" stroke="#695e4c" strokeWidth="2" />
          <ellipse cy="-28" rx="8" ry="23" fill="#2f9183" />
          <path d="M0-51V-5C10-5 13-40 0-51" fill="#1d716e" />
        </g>
        <g id="cloud" fill="#fff" opacity=".87">
          <path d="M0 0q4-9 20-10c4-14 19-18 28-16 4-20 43-25 54 5q14-4 23 10Q148-10 156 0Z" />
        </g>
      </defs>
      <circle cx="391" cy="53" r="36" fill="#fffcda" />
      <use href="#cloud" transform="translate(125 76) scale(.83)" />
      <use href="#cloud" transform="translate(330 78) scale(.6)" />
      <use href="#cloud" transform="translate(427 46) scale(.75)" />
      <path d="M0 155Q112 128 168 106T280 99L348 113Q373 80 402 83T466 72L520 54V180H0" fill="url(#ridge)" />
      <path d="M0 168Q135 123 222 127T381 125Q447 101 520 93V202H0" fill="#72b9ad" />
      <path d="M0 170Q150 120 306 141T520 126V235H0" fill="#9bce75" />
      <path d="M0 208Q217 151 520 137V235H0" fill="#d5e785" />
      <g className="barn" transform="translate(214 126)">
        <path d="M0 17V0H26V17Z" fill="#fff2cf" />
        <path d="M26 0L36-11 46 0V17H26Z" fill="#f4d39f" />
        <path d="M-4 1L5-12H37L26 1Z" fill="#39708a" />
        <path d="M25 1L36-12 48 1" fill="none" stroke="#254770" strokeWidth="2" />
        <path d="M32 17V4H40V17M5 5H13V12H5Z" fill="#6d8281" />
        <use href="#poplar" transform="translate(-7 19) scale(.8)" />
        <use href="#poplar" transform="translate(50 17) scale(.6)" />
      </g>
      <path
        d="M0 206Q155 169 212 166T520 145M80 235Q199 161 485 146M187 235Q251 168 493 147M520 159L442 235"
        fill="none"
        stroke="#b5d56c"
        strokeWidth="9"
      />
      <use href="#poplar" transform="translate(483 148) scale(1.75)" />
      <use href="#poplar" transform="translate(507 152) scale(1.13)" />
      <path
        d="M520 176Q382 163 274 177Q201 185 146 191C40 206 180 222 259 235H520V213C435 210 256 210 198 202Q149 195 301 182Q453 177 520 193Z"
        fill="#fff7d3"
      />
      <path
        d="M520 181Q368 158 172 194T452 230"
        fill="none"
        stroke="#c7bf91"
        strokeWidth="2"
        strokeDasharray="14 18"
      />
      <g transform="translate(262 94) rotate(-2)">
        <ellipse cx="114" cy="114" rx="110" ry="9" fill="#4a7054" opacity=".34" />
        <path d="M6 79H222V101H6Z" fill="#1b3450" />
        <rect x="6" y="5" width="130" height="85" rx="7" fill="url(#paint)" stroke="#8ab2ca" strokeWidth="2" />
        <path d="M6 62H136V86H6Z" fill="#2563e9" />
        <path d="M6 77L70 62H136V86H6Z" fill="#174dbf" />
        <path d="M12 13H127V53H12Z" fill="none" stroke="#e2eef4" strokeWidth="2" />
        <path d="M24 36L31 25H40L33 36L40 47H31ZM34 36L41 25H50L43 36L50 47H41Z" fill="#2865e5" />
        <text x="54" y="43" fontFamily="Arial" fontWeight="900" fontSize="20" fill="#173a61" letterSpacing="-.5">
          CSGM
        </text>
        <path
          d="M140 89V26Q140 17 150 17H178Q191 17 196 29L211 59L222 65Q227 67 227 79V92H140Z"
          fill="url(#paint)"
          stroke="#88a9be"
          strokeWidth="2"
        />
        <path d="M148 54V29Q148 25 152 25H174Q181 25 184 34L194 55Z" fill="url(#glass)" />
        <path d="M189 26L204 56H197L185 26Z" fill="#244461" />
        <path d="M148 57V84H191V58" fill="none" stroke="#c4daeb" strokeWidth="1.5" />
        <path d="M146 71L174 65L193 65V69L146 80Z" fill="#1762de" />
        <path d="M152 62H161M192 54L198 49" stroke="#344f6a" strokeWidth="3" strokeLinecap="round" />
        <rect x="194" y="42" width="8" height="14" rx="3" fill="#304961" />
        <rect x="207" y="86" width="23" height="10" rx="3" fill="#37526d" />
        <path d="M214 71H226V79H217Z" fill="#ffcb6d" />
        <path d="M6 78H13V88H6Z" fill="#fe745a" />
        <use href="#tire" x="43" y="98" />
        <use href="#tire" x="182" y="98" />
      </g>
    </svg>
  );
}

export function RouteMap({
  areas,
  selected,
  pick,
}: {
  areas: string[];
  selected: number;
  pick: (index: number) => void;
}) {
  const count = areas.length;
  const stops = [
    [118, 143],
    [262, 58],
    [422, 102],
  ];
  const route = ["M46 172L78 166 86 145 118 143", "L144 92 217 108 233 65 262 58", "L318 52 349 92 422 102"];
  return (
    <>
      <svg className="trip-map" viewBox="0 0 480 208" aria-label="방문 순서 예시 약도" role="img">
        <defs>
          <pattern id="fields" width="65" height="46" patternUnits="userSpaceOnUse" patternTransform="rotate(14)">
            <path d="M0 0H65V46H0Z" fill="#eff3ed" stroke="white" strokeWidth="3" />
            <path d="M24 0V46M0 31H65" stroke="#fff" strokeWidth="2" />
          </pattern>
          <path
            id="avenues"
            d="M-5 184L78 166 106 92 217 108 241 211M318 -9L318 52 349 92 490 113M144 92L118 143H86M178 -10L144 92M217 108L233 65 318 52M46 172L23 109 75 -10M23 109L106 92 122 5M339 215L349 92 385 -15M349 163L480 142M281 156L480 185"
          />
        </defs>
        <rect width="480" height="208" fill="url(#fields)" />
        <g fill="#cae6cd">
          <path d="M0 0H165Q130 33 118 44T73 52Q46 96 0 72Z" />
          <path d="M480 0H359Q354 28 385 35Q405 61 446 59L480 84Z" />
          <path d="M0 208V146Q13 177 61 176L121 208ZM120 208Q143 171 177 171T254 208Z" />
          <path d="M480 208H339L378 167 422 185 480 149Z" />
        </g>
        <path d="M173-15Q178 37 235 52T288 109T310 224" stroke="#addbea" strokeWidth="21" fill="none" />
        <use href="#avenues" fill="none" stroke="#dde4de" strokeWidth="11" />
        <use href="#avenues" fill="none" stroke="white" strokeWidth="8" />
        <path
          fill="none"
          stroke="#158777"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="5"
          d={route.slice(0, count).join("")}
        />
        {Array.from({ length: count }, (_, i) => (
          <g key={i} transform={"translate(" + stops[i].join(" ") + ")"}>
            {selected === i && <circle r="25" opacity=".18" fill="#0d897b" />}
            <circle r="16" fill={i === selected ? "#00776b" : "#224753"} stroke="#fff" strokeWidth="3" />
            <text fontSize="15" fontWeight="700" y="5" textAnchor="middle" fill="white">
              {i + 1}
            </text>
          </g>
        ))}
        <circle cx="46" cy="172" r="11" stroke="white" strokeWidth="4" fill="#1870ff" />
      </svg>
      {areas.map((area, i) => (
        <button
          key={i}
          className="pin"
          aria-label={i + 1 + "번 " + area + " 작업 보기"}
          style={{ left: (stops[i][0] * 100) / 480 + "%", top: (stops[i][1] * 100) / 208 + "%" }}
          onClick={() => pick(i)}
        />
      ))}
    </>
  );
}
