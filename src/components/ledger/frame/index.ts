/**
 * 회계 화면의 공통 틀 (src/components/ledger/frame). 장부·재무제표·전표 입력이 모두 같은 모양과 같은 키로 움직이게 한다.
 * 화면은 여기(@/components/ledger/frame)에서만 가져다 쓴다. 이름과 props 는 바꾸지 않는다(더하기만).
 *
 * 1) 조회 조건: useBookPick + BookBar
 *    const pick = useBookPick();                       // 사업자·지점·기간. 주소(?co=&br=&from=&to=)와 이 기기에 기억, 탭을 바꿔도 남는다
 *    const pick = useBookPick("year");                 // 처음 기간을 올해로 (손익계산서·재무상태표)
 *    <BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: "거래처·적요" }} onExcel={excel} onPrint={print}>
 *      <AccountPick chart={chart} value={acc} onChange={setAcc} className="md:w-56" />     // 이 화면만의 조건
 *    </BookBar>
 *    <BookBar pick={pick} period="day" />              // 기준일 하나 (pick.to; pick.from 은 그 해 1월 1일)
 *    <BookBar pick={pick} period="none" needCompany /> // 기초 잔액: 사업자를 꼭 고른다
 *    <BookBar pick={pick} branch={false} unknownCompany /> // 전표: 지점 칸 없이, 사업자에 「모르는 것」도
 *    /books 밖(세무·마감)에서도 쓴다: 그 쪽의 탭 바꾸기도 tabParams 로 조건을 남긴다. pick.link 는 /books 로 가는 주소라 거기서는 쓰지 않는다.
 *    pick.args → RPC 의 p 에 펼친다. pick.link("account", { acc: "108" }) → 조건을 지닌 채 다른 탭으로 가는 주소 (<Link to=…>).
 *    화면만의 값(acc, q …)은 화면이 useSearchParams 로 주소에 적는다. 탭을 바꾸면 조회 조건만 남고 그 값은 지워진다.
 *
 * 2) 자료: useBalances / useBook / useManualList / useOpening (+ useManualSave, useManualDecide, useManualDelete, useOpeningSave, useAccountSave)
 *    const fresh = useFreshGl();                                               // 전표를 지금 기록에 맞춘 뒤에 읽는다
 *    const bal = useBalances({ ...pick.args, by: "account" }, fresh.ready);
 *    const book = useBook({ ...pick.args, keys: chart.keysOf("108"), q, limit }, fresh.ready && !!chart);
 *    const save = useManualSave(); await save.mutateAsync({ p: { … } });      // 끝나면 ["gl"] 아래를 모두 다시 읽는다
 *    시험에서는 callRpc(@/lib/callRpc)를 가짜로 바꾼다.
 *
 * 3) 표: BookTable — 열 정의 하나로 화면 표, 휴대폰 카드, 인쇄, 엑셀
 *    const cols: BookCol<Row>[] = [
 *      { key: "d", head: "날짜", value: (r) => r.d, width: "6rem" },
 *      { key: "memo", head: "적요", value: (r) => r.memo, grow: true },
 *      { key: "dr", head: "차변", value: (r) => r.dr, num: true, foot: sum.dr },
 *      { key: "bal", head: "잔액", value: (r) => r.bal, num: true, cell: (r) => <Money v={r.bal} tone="minus" /> },
 *    ];
 *    <BookTable label="계정별 원장" cols={cols} rows={data?.rows} rowKey={(r) => r.id} loading={isLoading} fetching={isFetching}
 *      error={error} onRetry={refetch} empty="이 기간에는 줄이 없어요." onOpen={(r) => setOpen(r)} total={data?.n} onMore={() => setLimit((l) => l + 100)}
 *      kind={(r) => r.kind} indent={(r) => r.depth} />
 *    kind: "group"(묶음 머리) | "sub"(소계) | "total"(합계), indent: 0~3, col.group: 묶음 머리글, col.foot: 붙어 있는 합계줄.
 *    total·onMore 를 안 주면 받은 줄을 100줄씩 그린다. 줄을 누르거나 ↑↓ 뒤 Enter 로 onOpen (보통 줄만; 묶음·소계도 열려면 canOpen).
 *
 * 4) 내보내기: printBook / bookExcel (같은 cols·rows 를 넘긴다. 나눠 읽는 장부는 다 읽은 줄을 넘긴다)
 *    printBook({ title: "계정별 원장", company: pick.companyName, period: pick.periodText, sub: "108 외상매출금", cols, rows, notes: ["기초 잔액을 아직 넣지 않았어요."] });
 *    printBook({ … }, [printSection({ heading: "부채", cols, rows: debts })]);          // 표 여러 개
 *    await bookExcel(`계정별원장_${pick.from}_${pick.to}`, [bookSheet("원장", { cols, rows }, { title: "계정별 원장", company: pick.companyName, period: pick.periodText })]);
 *
 * 5) 고르기: useChart + AccountPick, PartnerPick
 *    const { chart, canWrite } = useChart();                                  // chart.accountOf(k), chart.keysOf(code), chart.list
 *    <AccountPick chart={chart} value={code} onChange={(code, account) => …} onEnter={next} dense />   // dense = 표 안의 칸
 *    <PartnerPick value={name} onChange={(name, hit) => …} onEnter={next} dense />                    // 목록에 없어도 친 글 그대로
 *
 * 6) 금액: <Money v={n} /> (음수는 −, 0 은 「-」, null 은 빈칸이거나 unknown="모름"), money(n) 글, parseMoney("1,000") 숫자
 *
 * 7) 단축키: BookBar 가 F2·/ 찾기, F4 엑셀, F9 인쇄, [ ] 앞뒤 기간을 건다. 화면만의 키는
 *    useBookKeys({ "Ctrl+S": save, "Ctrl+Enter": submit, F8: fill });  <KeyHint items={[BOOK_KEYS.save, BOOK_KEYS.fill]} />  또는 <BookBar keys={[…]}>
 *    글자 키는 글을 적는 중에는 듣지 않는다. 뜻이 같은 키는 BOOK_KEYS 의 것을 쓴다(F1·F3·F5·F6·F7·F11·F12 는 브라우저 것이라 쓰지 않는다).
 */
export { useBookPick, keptPick, type BookPick, type BookArgs } from "./useBookPick";
export { BRANCH_OPTIONS, MAX_DAYS, PERIOD_KINDS, PERIOD_LABEL, PICK_PARAMS, addDays, daysBetween, fixRange, isDate, lastYear, periodKind, periodRange, periodText, readPickParams, shiftPeriod, tabParams, writePickParams, type KeptPick, type PeriodKind, type PickState } from "./bookPick";
export { BookBar, type BookBarProps } from "./BookBar";
export { BookTable, type BookTableProps } from "./BookTable";
export { colWidth, hasFoot, headGroups, leadCol, type BookCol, type BookRows, type RowKind } from "./bookCols";
export { bookHtml, needsLandscape, printBook, printSection, type PrintBook, type PrintSection } from "./printBook";
export { bookExcel, bookSheet, type ExcelSheet } from "./bookExcel";
export { AccountPick, type AccountPickProps } from "./AccountPick";
export { PartnerPick, findPartners, type PartnerHit, type PartnerPickProps } from "./PartnerPick";
export { useChart, type AccountList } from "./useChart";
export { Money, money, parseMoney } from "./Money";
export { BOOK_KEYS, Kbd, KeyHint, keyName, useBookKeys, type KeyHintItem } from "./shortcuts";
export { useAccountSave, useBalances, useBook, useManualDecide, useManualDelete, useManualList, useManualSave, useOpening, useOpeningSave, type BalancesArgs, type BookQuery, type ManualQuery, type ManualSave } from "./bookData";
export { GL_KEY, useFreshGl, useGlSave, useGlStatus, type GlStatus } from "@/components/books/booksData";
