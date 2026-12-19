import { useState } from "react";
import { Check, ChevronRight, Minus, PackagePlus, Plus, RotateCcw, Wrench } from "lucide-react";
import { changes, compareProduction, thresholdLabel } from "@/lib/yanmarCatalog";
import { books, bookFor, type Job, type Machine, type Part } from "./data";

function Assembly({ cooling }: { cooling: boolean }) {
  return (
    <svg
      viewBox="0 0 430 390"
      width="100%"
      aria-hidden="true"
      fill="#fff"
      stroke="#364963"
      strokeWidth="1.9"
      strokeLinejoin="round"
    >
      {cooling ? (
        <>
          <path
            d="M40 130L94 161 149 178M134 48L147 99M75 325L191 285M350 61L303 137M391 270L331 248M247 339L168 311"
            fill="none"
          />
          <g transform="matrix(.95 -.32 0 1 73 124)">
            <rect x="22" width="136" height="204" rx="5" fill="#e0e7f2" />
            <path d="M22 0L0 13V219L22 204M158 0L136 13V219L158 204" fill="#d3ddeb" />
            <rect y="13" width="136" height="206" rx="6" />
            <rect x="9" y="35" width="118" height="164" fill="#e6edf6" />
            {Array.from({ length: 28 }, (_, i) => (
              <path key={i} d={"M10 " + (36 + 6 * i) + "h116"} strokeWidth="1" />
            ))}
            {Array.from({ length: 9 }, (_, i) => (
              <path key={i} d={"M" + (16 + i * 13) + " 36v161"} strokeWidth="1" />
            ))}
            <path d="M15 24h107M16 208h106M28 222v8h12v-8M92 222v8h12v-8" />
            <path d="M66 9v-12h18V9zM62-16v-8h26v8z" fill="#dae4f4" />
            <ellipse cx="75" cy="-24" rx="13" ry="4" />
          </g>
          {[0, 58, 72].map((offset, i) => (
            <g key={offset} transform={"matrix(.95 -.32 0 1 " + (158 + offset) + " " + (146 + i * 15) + ")"}>
              <path
                fill={i === 1 ? "#d3dfed" : "white"}
                fillRule="evenodd"
                d="M0 0h146v200H0zM16 100a57 80 0 1 0 114 0 57 80 0 1 0-114 0"
              />
              <circle cx="9" cy="10" r="4" />
              <circle cx="136" cy="10" r="4" />
              <circle cx="136" cy="190" r="4" />
              <circle cx="9" cy="190" r="4" />
            </g>
          ))}
        </>
      ) : (
        <>
          <path fill="none" d="M95 183L172 215M349 62L245 88" />
          <ellipse cx="215" cy="86" rx="85" ry="30" />
          <ellipse cx="215" cy="86" rx="74" ry="23" />
          <path d="M130 161v145a85 35 0 0 0 170 0V161" fill="#ecf1f7" />
          {Array.from({ length: 20 }, (_, i) => (
            <path key={i} strokeWidth="1" d={"M130 " + (164 + i * 7) + "a85 35 0 0 0 170 0"} />
          ))}
          <ellipse cx="215" cy="161" rx="85" ry="35" />
          <ellipse cx="215" cy="161" rx="72" ry="28" />
          <ellipse cx="215" cy="161" rx="28" ry="13" fill="#d4dfef" />
        </>
      )}
    </svg>
  );
}
const positions = {
  "1": [10, 33],
  "2": [17, 83],
  "3": [31, 12],
  "10": [81, 16],
  "10-1": [90, 69],
  "16": [57, 87],
};
export type DiagramStart = { model: string; code?: string; machine?: Machine; job?: Job };

interface Props {
  start: DiagramStart;
  chooseModel: (model: string) => void;
  orders: string[];
  order: (code: string) => void;
  repair: (part: Part, job?: Job) => void;
}

export function Diagram({ start, chooseModel, orders, order, repair }: Props) {
  const model = start.model;
  const [code, setCode] = useState(start.code);
  const [scale, setScale] = useState(1);
  const book = bookFor(model);
  const cooling = book.maker === "얀마";
  const part = book.parts.find((p) => p.code === code) ?? book.parts[cooling ? 4 : 0];
  const machine = start.machine?.model === model ? start.machine : undefined;
  const threshold = model === "YT5113AR" ? "F740691" : "*2026.01";
  const comparison = machine && compareProduction(threshold, machine.serial, "");
  const pending = orders.includes(part.code);
  return (
    <>
      <div className="row bookhead">
        <div className="switch">
          {books.map((b) => (
            <button
              key={b.maker}
              aria-pressed={b === book}
              onClick={() => {
                if (b !== book) chooseModel(b.models[0]);
              }}
            >
              {b.maker}
            </button>
          ))}
        </div>
        <select aria-label="도면 모델" value={model} onChange={(e) => chooseModel(e.target.value)}>
          {book.models.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <span className="muted">
          {machine ? machine.customer + " · " + machine.serial : "트랙터"} {cooling && " · A 변경형 · R 자율주행"}
        </span>
      </div>
      <div className="diagram">
        <section className="panel partlist">
          <h2>{book.group}</h2>
          {book.parts.map((p) => (
            <button key={p.no} className="line" aria-pressed={p === part} onClick={() => setCode(p.code)}>
              <b>{p.no}</b>
              <span>
                {p.label}
                <small>{p.code}</small>
              </span>
            </button>
          ))}
        </section>
        <section className="panel plan">
          <div className="spread">
            <h2>{book.title}</h2>
            <div className="row">
              <button
                className="icon"
                aria-label="축소"
                disabled={scale <= 1}
                onClick={() => setScale(scale - 0.5)}
              >
                <Minus />
              </button>
              <button className="icon" aria-label="배율 초기화" onClick={() => setScale(1)}>
                <RotateCcw />
              </button>
              <button
                className="icon"
                aria-label="확대"
                disabled={scale >= 2.5}
                onClick={() => setScale(scale + 0.5)}
              >
                <Plus />
              </button>
            </div>
          </div>
          <div className="paper">
            <div className="drawing" style={{ width: scale * 100 + "%" }}>
              <Assembly cooling={cooling} />
              {book.parts.map((p) => {
                const [left, top] = cooling ? positions[p.no] : p.no === "1" ? [22, 47] : [81, 16];
                return (
                  <button
                    key={p.no}
                    aria-label={"도면 번호 " + p.no}
                    aria-pressed={p === part}
                    onClick={() => setCode(p.code)}
                    style={{ left: left + "%", top: top + "%" }}
                  >
                    {p.no}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="muted">구조와 번호는 시연용이에요. 번호를 눌러 부품을 확인해요.</p>
        </section>
        <section className="panel partinfo" aria-live="polite">
          <strong className="accent">NO. {part.no}</strong>
          <h2>{part.label}</h2>
          <p>{part.code}</p>
          <div className="spread">
            <b>{model}</b>
            <span>사용 수량 {part.qty}개</span>
          </div>
          <div className="stock">
            {part.stock.map((n, i) => (
              <div key={i}>
                {i ? "강진" : "장흥"} 재고<strong>{n}개</strong>
              </div>
            ))}
          </div>
          {part.no.startsWith("10") && (
            <div className="notice">
              <b>10 → 10-1 설계 변경</b>
              <p>
                신형은 {thresholdLabel(threshold)}예요. {comparison && "이 기계는 " + comparison + "이에요."}
              </p>
              <b>F · {changes.F}</b>
              <button className="text" onClick={() => setCode(book.parts.find((p) => p.no === "16").code)}>
                16번 부품 확인 <ChevronRight />
              </button>
            </div>
          )}
          <button className="primary" onClick={() => repair(part, machine && start.job)}>
            <Wrench />
            수리 입력에 담기
          </button>
          <button className="secondary" aria-pressed={pending} onClick={() => order(part.code)}>
            {pending ? <Check /> : <PackagePlus />}
            {pending ? "주문 목록에서 빼기" : "주문 목록에 담기"}
          </button>
        </section>
      </div>
      {cooling && (
        <details className="panel">
          <summary>공용 모델과 변경 기호</summary>
          <p>(A) YT490AR · (B) YT5101AR · (C) YT5113AR</p>
          {Object.entries(changes).map(([key, label]) => (
            <p key={key}>
              <b>{key}</b> · {label}
            </p>
          ))}
        </details>
      )}
    </>
  );
}
