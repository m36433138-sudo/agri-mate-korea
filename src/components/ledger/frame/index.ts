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
 *    0166: useVoucher({ id } | { key } | { manual }) 전표 한 장, useManualBulk() 여러 장 옮기기·베끼기·지우기·올리기·승인, usePartners(p)·fetchPartners(p)·usePartnerSync()·usePartnerSave() 거래처 코드,
 *    usePartnerCard({ name | code }) 거래처 정보, usePartnerOpenings(company)·usePartnerOpeningSave(), useTrades(p) 매입매출장, useFundDaily(on)·useFundOutlook(from, to)·useFundPlans(p)·useFundPlanSave()·useFundPlanDelete() 자금.
 *    모양은 src/lib/ledgerBooks.ts. 시험에서는 callRpc(@/lib/callRpc)를 가짜로 바꾼다.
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
 *
 * 8) 화면 한 장의 배치: BookShell — 제목 띠의 기능 단추 · 조회 영역 · 본문 표 · 아래 분개 칸 · 오른쪽 가이드 칸 · 아래 액션바
 *    const sel = useRowSelect(rows, rowKey);  const [at, setAt] = useState<string | null>(null);
 *    <BookShell
 *      actions={[{ key: "new", label: "새 전표", icon: Plus, tone: "primary", onClick: add, hint: "Ctrl+I" }]}     // 제목 띠 오른쪽 단추 (2~4개)
 *      more={[{ key: "dup", label: "중복전표 찾기", onClick: findDup }]}                                          // 「기능모음」 아래로 펼침
 *      bar={<BookBar pick={pick} onExcel={excel} onPrint={print} detail={<PartnerPick … />} detailOn={!!partner} />} // 엑셀·인쇄는 제목 띠로 올라간다
 *      notes={<OpeningNote … />}
 *      split={<SplitLines id={at} onClose={() => setAt(null)} />}                                                  // 고른 줄의 분개 (손 전표는 그 자리에서 고치고 지운다)
 *      guide={<GuidePanel field={field} partner={partnerName} chart={chart} date={d} onDate={setD} memo={{ value: memo, onChange: setMemo }} />}
 *      select={{ count: sel.count, onClear: sel.clear, actions: [{ key: "del", label: "삭제", tone: "danger", onClick: del }] }}>
 *      <BookTable … select={sel.select} onCursor={(r) => setAt(r?.id ?? null)} />
 *    </BookShell>
 *    제목(화면 이름)·전체메뉴·열어 둔 화면 줄은 BooksPage 가 그린다. 화면은 PageHeader 나 제목을 따로 그리지 않는다.
 *    GuidePanel: field = 지금 칸 { name, help, codes: [{ code: "1", label: "출금" }], keys }, partner = 이름이나 코드(숫자) → 거래처 정보(gl_partner_card),
 *    date/onDate/marks = 작은 달력, author, memo, children = <GuideSection title="어음">…</GuideSection>. 가이드 칸은 1280px 부터 옆에, 좁으면 「안내」 단추로 연다.
 *    처음에는 표의 열이 다 보일 때만 펴 둔다(guideFits). BookTable 이 아닌 표를 스스로 그리면 옆으로 구르는 칸에 data-book-fit 을 붙인다.
 *    휴대폰: 가이드와 분개 칸은 밑에서 올라오는 창, 액션바는 아래 탭 줄 위에 붙는다.
 *
 * 9) 코드도움: AccountPick·PartnerPick 칸에서 F2 나 두 번 누르기 → CodeHelp 창 (번호·이름 찾기, ↑↓ Enter). 조회 조건의 구간은
 *    <CodeRangeBox kind="account" chart={chart} value={range} onChange={setRange} />    // 「102~110」 을 치거나 F2 로 창에서 Shift 로 구간
 *    accountsInRange(chart, range) → 계정 목록, inCodeRange(code, range), parseCodeRange("102~110")
 *
 * 10) 금액 칸: <MoneyBox label="차변" value={n} onChange={setN} onEnter={next} dense /> (쉼표 저절로, 「+」 = 000)
 *     줄 넣기·지우기 키는 BOOK_KEYS.insRow(Ctrl+Insert)·delRow(Ctrl+Delete) 를 쓴다.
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
export {
  FUND_KEY, fetchPartners, useAccountSave, useBalances, useBook, useFundDaily, useFundOutlook, useFundPlanDelete, useFundPlanSave, useFundPlans, useManualBulk, useManualDecide, useManualDelete, useManualList, useManualSave, useOpening, useOpeningSave,
  usePartnerCard, usePartnerOpeningSave, usePartnerOpenings, usePartnerSave, usePartnerSync, usePartners, useTrades, useVoucher,
  type BalancesArgs, type BookQuery, type ManualQuery, type ManualSave, type PartnerQuery, type TradeQuery,
} from "./bookData";
export { GL_KEY, useFreshGl, useGlSave, useGlStatus, type GlStatus } from "@/components/books/booksData";
export { ActionBar, BookShell, ShellButtons, ShellSlotsProvider, Soon, useShellSlots, type ActionBarProps, type BookShellProps, type ShellAction, type ShellSlots } from "./BookShell";
export { useRowSelect, type RowSelect } from "./BookTable";
export { GuidePanel, GuideSection, MiniCalendar, type GuideCode, type GuideField, type GuidePanelProps } from "./GuidePanel";
export { SplitLines, splitSums, splitToLines, type SplitLinesProps } from "./SplitLines";
export { originOf, type SplitVoucher } from "./guideData";
export { CodeHelp, type CodeHelpProps, type CodeItem } from "./CodeHelp";
export { CodeRangeBox, accountsInRange, type CodeRangeBoxProps } from "./CodeRangeBox";
export { codeRangeText, inCodeRange, parseCodeRange, type CodeRange } from "./codeRange";
export { MoneyBox, plusZeros, type MoneyBoxProps } from "./MoneyBox";
export { BookMenuButton, OpenTabs, useMyMenu, useOpenTabs } from "./BookMenu";
