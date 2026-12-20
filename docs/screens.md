# CSGM 화면별 기능 안내 (디자인 개편용)

코덱스가 화면을 다시 그릴 때 참고하는 문서예요. 메뉴마다 네 가지를 적었어요.

- **하는 일**: 이 화면에서 무엇을 하는지
- **연동**: 다른 화면·데이터와 어떻게 이어지는지
- **유지할 동작**: 디자인이 바뀌어도 그대로 남아야 하는 것
- **주의**: 잘못 건드리면 돈·재고·기록이 틀어지는 곳

더 자세한 규칙은 `AGENTS.md`의 「Architecture rules」에 있어요. 화면 이름이나 파일 이름으로 검색해서 해당 줄을 꼭 읽으세요. AGENTS.md는 길어서 도구가 앞부분만 읽어 들일 수 있어요.

역할 분담: 디자인·화면 개편은 코덱스, 기능·연동·DB·배포는 클로드, PC·현장·장비 확인과 APK는 안티그래비티가 맡아요 (AGENTS.md 맨 위 「Who does what」).

---

## 1. 모든 화면에 공통으로 지킬 것

### 누가, 어디서 쓰나
- 직원은 주로 **390px 안팎의 휴대폰**과 **안드로이드 앱**(cs.gwangmun.com을 감싼 앱)으로 써요. 사무실은 PC도 써요.
- 옆으로 밀리는 화면(가로 스크롤)이 생기면 안 돼요. 표는 넓은 화면에서만 쓰고, 휴대폰은 카드로 보여 줘요.
- 기본 테마는 **다크**예요 (`App.tsx` ThemeProvider defaultTheme="dark"). 라이트에서도 똑같이 읽혀야 해요. 색은 `src/index.css`의 토큰(`--background`, `--card`, `--primary` …)과 Tailwind 변수로만 써요.
- 배지(상태·지점·기종)는 반투명 색(`bg-*-500/15`와 `dark:` 글자색)을 써서 두 테마에서 다 읽혀요. 타사기계는 `StatusBadge.tsx`의 `otherMachine`(진한 장미색)으로 따로 보여요.
- 안드로이드 앱은 시계 줄·홈 버튼 아래까지 그려요. 위·아래 여백은 `--sat`/`--sab`를 써요. 머리말(56px + `--sat`), 아래 탭(`BottomTabBar`), 휴대폰 토스트, 옆 창(sheet), `FormDialogTopBar`, 전체 화면 고르기 창이 이미 이걸 쓰고 있어요. 새 고정(fixed/sticky) 요소도 같이 써야 해요.

### 깔끔하게 (사장님 원칙)
기능을 이어 붙이다 보면 화면이 금방 너저분해져요. 아래를 먼저 지켜 주세요.
- 새 버튼·띠·요약 상자는 꼭 필요할 때만 더해요. 다른 카드에 이미 있는 숫자(미수 잔액, 수리 건수 등)를 위에 또 모으는 요약 띠는 만들지 않아요.
- 목록의 줄마다 버튼을 새로 붙이지 않아요. 다른 화면으로 이어야 하면 이미 있는 글자나 카드를 누르게 하거나 ⋯ 메뉴에 넣어요.
- 색은 토큰만 써요. 직접 쓴 색(`#15264e` 같은 hex, 진한 그라데이션)으로 눈에 띄는 상자를 만들지 않아요.
- 연동은 실제로 돌아가는 걸 확인한 것만 넣어요. 원장·미수금·재고처럼 운영 데이터 없이 확인하기 어려운 계산은 「기능 제안」으로 클로드에게 넘겨요.
- 체험용 시안은 main에 합치지 않아요. PR 브랜치나 HTML 파일 하나로 보여 줘요.

### 같이 쓰는 화면 부품
| 부품 | 위치 | 지킬 것 |
|---|---|---|
| `PageHeader`, `SearchField`, `Segmented`, `ShowMore` | `src/components/page/PageParts.tsx` | 목록 화면의 머리말·검색·구분 버튼·더 보기. 목록은 100개씩 늘려 보여 줘요 (도면 카드는 60개씩). |
| 행 동작 ⋯ 메뉴 | 각 목록 | 삭제·수정 같은 행 동작은 ⋯ 메뉴 안에 둬요. 마우스를 올려야 보이는 버튼(hover)은 휴대폰에서 못 누르니 쓰지 않아요. |
| `FormDialogTopBar`, `formDialogContentClass` | `src/components/forms/FormDialogTopBar.tsx` | 수리 입력·수정, 보험수리 창은 휴대폰에서 전체 화면이에요. 바깥을 눌러도 닫히지 않고, 위 막대에서만 닫기·저장해요. 저장을 못 하는 이유가 있으면 버튼이 흐려도 눌리고, 빠진 칸을 알려 줘요 (`blockedReasons`). ? 버튼은 도우미를 열어요. |
| `useUnsavedGuard` | `src/hooks/useUnsavedGuard.ts` | 고친 내용이 있으면 닫기 전에 물어봐요. 폼을 새로 그리면 「처음 상태」를 다시 찍는 시점이 바뀌지 않게 해 주세요. |
| `SelectedCustomerCard`, `CustomerPickerDialog`, `StaffPicker` | `src/components/…` | 고른 고객은 카드로 보이고, 검색은 「고객 변경」을 눌러야 열려요. 창이 열릴 때 키보드가 저절로 올라오지 않게 자동 포커스를 꺼 뒀어요. 담당자는 직원 이름 목록(`staff_directory`)에서 골라요. |
| 옆 창 닫기 X | `src/components/ui/sheet.tsx` | 40px 동그란 버튼으로 시계 줄 아래에 고정돼 있어요. 창이 스크롤돼도 그 자리에 있어요. |
| 토스트 | `App.tsx` | shadcn `Toaster`와 sonner 두 가지를 다 써요. 지운 뒤 10초 동안 「되살리기」가 붙는 토스트는 `src/components/trash/undoDelete.ts`예요. |
| 메뉴 | `src/components/nav/navItems.ts` | 메뉴는 여기 한 곳에만 정의해요. 권한이 없는 메뉴는 빠져요. 휴대폰 아래 탭은 홈 + 즐겨찾기 앞 4개예요 (`NavItem.short`가 짧은 이름). |

### 도우미(AI 안내)와 화면 글자
- 도우미(`src/components/help/HelpAssistant.tsx`)는 열린 화면에서 **제목, 「칸 이름: 값」, 흐린 버튼, 짧은 안내 문구**를 읽어서(`screenSnapshot`, `src/lib/helpContext.ts`) 왜 안 되는지 알려 줘요.
  - 칸에는 눈에 보이는 이름(label)이 있어야 해요. 아이콘만 있는 버튼에는 `aria-label`이 필요해요.
- 도우미의 설명서는 `supabase/functions/_shared/appGuide.ts`예요. 버튼 이름·메뉴 위치를 바꾸면 설명서도 바꿔야 해요.
  - 코덱스는 PR 설명에 **「바뀐 이름」**(전 → 후) 목록을 적어 주세요. 설명서 수정과 함수 배포는 클로드가 해요.
- 업데이트 소식, 사용법 카드, 화면 안 안내 문구도 같은 이름을 쓰니 함께 맞춰 주세요.

### 주소와 바로가기
다른 화면·알림·홈 카드가 아래 주소로 바로 들어와요. 디자인이 바뀌어도 주소와 쿼리는 그대로 동작해야 해요.

| 주소 | 하는 일 |
|---|---|
| `/repairs?new=1` | 수리 이력 추가 창을 바로 열기 |
| `/repairs?accounting=mj` · `yds` · `done` | 기표 안 된 수리만 보기 |
| `/machines?sell=1`, `/machines/:id?sell=1&price=` | 기계 판매 창 열기 |
| `/used-machines?view=profit`, `?machine=` | 손익·매출 보드, 특정 매물 열기 |
| `/onsite-repairs?need=1`, `?view=` | 수리 기록 없는 완료 방문, 보기 전환 |
| `/diagrams?d=<id>` (`check`, `p`) | 특정 도면 바로 열기 (뒤로 가기 하면 목록) |
| `/machines/:id#repair-<수리 id>` | 기계 상세에서 그 수리를 테두리로 표시하고 사용 부품을 펼치기 (홈 최근 수리, 수리이력, 고객 상세에서 들어와요) |
| `/parts?tab=`, `/purchases?tab=&vendor=&purchase=`, `/hr?tab=`, `/assets?tab=` | 탭 바로 열기 |
| `/attachments?item=`, `/messenger?room=`, `/chat?q=` | 작업기 상세, 대화방, AI에 질문 미리 채우기 |
| `/customers/:id`, `/machines/:id`, `/vendors/:id`, `/quotes/:id`, `/quotes/parts/:id` | 상세 화면 |

### 손대면 안 되는 것 (디자인 PR 범위 밖)
- `supabase/` (DB 함수·엣지 함수·마이그레이션), `drizzle/`, `src/integrations/`
- 저장·계산 로직: `src/lib/*.ts`의 규칙 함수, `supabase.from(...)`/`.rpc(...)` 호출, react-query의 query key
  - 여러 화면이 같은 키를 나눠 써요. 예: 에러코드 목록, `stock-costs`, `other-machines`
- 인쇄 양식: `src/lib/printPartSale.ts`(거래명세서 `statementHtml`), 보험·부품 견적서 인쇄, `printHtmlDocument`
  - 종이로 나가는 서류라 사장님이 따로 요청할 때만 바꿔요.
- 개인정보 가리기: `maskPersonal`(도우미로 보내기 전 전화·주민·계좌 가리기), 주민번호 20초 보기
  - 단가 조회 화면에는 매입가를 보이지 않아요.
  - 중고 마켓으로 나가는 항목(`marketMap.ts`)에 매입가·최저가·메모·제조번호·고객을 넣지 않아요.
- 권한 확인: 버튼을 숨기는 조건(`isAdmin`, `hasPermission`, `can…`)은 그대로 둬요. 진짜 막는 곳은 DB(RLS)라서, 화면에만 버튼을 새로 보여 주면 눌러도 오류가 나요.

### 디자인 PR을 올리기 전에
1. 390px 휴대폰 크기에서 다크·라이트 둘 다 캡처해서 PR에 붙여요. 사진에는 가짜 이름(고객가, 직원A)만 보여야 해요.
2. 가로 스크롤이 없는지, 키보드가 저절로 뜨지 않는지, 아래 탭·시계 줄에 가리는 게 없는지 확인해요.
3. AGENTS.md 「Working rules」의 검사(tsc, vitest, vite build, eslint)를 통과해요.
4. PR 설명에 「바뀐 이름」, 「기능 제안」(아래 4장), 직원에게 보일 변화가 있으면 「업데이트 소식」을 적어요.

---

## 2. 메뉴별 안내

### 홈

#### 대시보드 `/` — `src/pages/Index.tsx` (고객 계정은 `CustomerHome.tsx`)
- **하는 일**:
  - 「오늘의 업무」에서 수리 등록, 방문수리 접수, 지도로 보기와 업무 바로가기를 각 권한에 맞게 보여 줘요. 방문수리 그림은 목록 링크예요. 위치 공유 직원이 있으면 실제 지도와 직원 목록을 보여 줘요.
  - 최근 정비 내역은 제조번호도 보여 줘요. 휴대폰은 출장 위치 공유 카드 위에, PC는 방문수리 옆에 배치해요.
  - 「출장 위치 공유」 켜기·끄기 (`TripShareCard`)
  - 「사진으로 등록」(`QuickPhotoDialog`)
  - 바로가기: 작업현황판, 방문수리 접수, 실적 현황, 기계 판매
  - 숫자 카드, 월별 수리 매출, 기사별 수리, 최근 입고·정비
  - 천년경영·YDS 미기표 카드, 차량 정기검사 안내, 실시간 직원 위치, 메신저, 업데이트 소식, AI 카드
- **연동**:
  - 「켜기」에서 2시간·4시간·저녁 7시까지를 고르면 그 시각에 저절로 꺼져요(`useTripShare`, 보내는 일은 Layout에 한 번만 걸린 `useLiveLocationRunner`). 켠 기기에서 보내고, 다른 기기에서 끄면 그 기기도 멈춰요.
  - 미기표 카드는 `/repairs?accounting=mj|yds`로 가요.
  - AI 카드는 `/chat?q=`로 질문만 미리 채워요.
- **유지할 동작**:
  - 숫자는 실제 기록으로만 계산해요. 지난달 비교는 같은 날짜까지예요 (`src/lib/repairTrend.ts`).
  - 기계 판매 바로가기는 admin, add_machines, edit_machines에게만 보여요.
- **주의**: 위치는 공유를 켠 동안만 보내요. 끝나는 시각(share_until)을 없애면 공유가 안 꺼져요. 안드로이드 앱은 화면이 꺼져도 보내요 (네이티브 플러그인). 예전 출퇴근 기록(`attendance_records`)은 지우지 않고 보관해요.

#### 내 업무 `/workspace` — `src/components/workspace/WorkspacePage.tsx`
- **하는 일**:
  - 「내 담당」(`MyAssignedWork`): 작업현황판·방문수리·보험수리·견적·미수금 중 내 이름이 들어간 일
  - 수리 기록이 없는 내 방문수리(최근 60일)
  - 작업현황판 줄의 「부품 사진」, 「수리내역」
  - 일정 달력, 문서, 작업 기록
- **연동**: 담당자는 「김영일, 마성수」처럼 이름으로 저장돼요. 이름 하나하나 정확히 맞아야 내 일로 보여요 (`splitNames`/`isMine`).
- **유지할 동작**: 「부품 사진」은 카메라를 바로 그 줄의 수리내역으로 이어요.

#### 내 휴가 `/leave` — `src/pages/MyLeave.tsx`
- **하는 일**: 휴가 신청·취소, 남은 연차 보기
- **연동**: 인사관리 휴가 달력, `request_leave`/`cancel_leave` DB 함수
- **주의**: 날짜 수는 서버가 공휴일을 빼고 세요. 화면에서 따로 계산하지 않아요.

#### 사내 메신저 `/messenger` — `src/pages/Messenger.tsx`
- **하는 일**: 1:1 대화, 단체 대화방. 안 읽은 수는 메뉴 배지로 보여요.
- **연동**: 푸시 알림 (`send-push`, 대화방 사람에게)

### 수리 · 현장

#### 작업현황판 `/dashboard/operations` — `src/pages/OperationsDashboard.tsx`, `src/components/operations/`
- **하는 일**: 들어온 기계를 6단계 보드로 관리해요. 단계는 `src/lib/operationStatus.ts` `OP_STATUS_ORDER`에 있어요.
  - 작업 등록·편집 (`RowFormModal`)
  - 지점과 기사를 고르면 보험수리 건수와 단계별 건수가 바뀌어요. 보험수리를 누르면 해당 작업만 단계별로 보여요. 같은 단계나 「전체 단계」를 누르면 단계만 해제하고 「전체 초기화」로 모든 조건을 해제해요.
  - 기사의 수리내역 적기 (`RepairDraftModal`: 가져간 부품, 쓴 수량, 사진으로 부품 넣기)
  - 조달·필요사항 알림
  - 변경 기록, 되살리기
- **연동**:
  - 「수리이력으로 전환」은 `RepairInputModal`로 이어져요. 쓴 수량만 넘어가고, 고객·기계는 이름과 전화가 둘 다 맞을 때만 자동으로 골라요.
  - 「방문수리로 옮기기」 → 방문수리
  - 보험 연결·보험 견적에 부품 넣기 → 보험수리
  - 재고 기계 줄: 출고 준비 체크리스트, 보관 위치, 출고 손님, 「판매 처리하고 출고 완료」 → 기계 판매
  - 구글 시트는 백업으로만 써요.
- **유지할 동작**:
  - 상태 칩, 카드 태그(재고, 타사기계, 보험·일반, 출고 준비 n/m, 「X 님께 출고」, 전 주인)
  - 수리내역 버튼의 초록 체크(이미 수리이력으로 올라감)
  - 입력자는 서버가 적어요. 화면에 입력 칸이 없어요.
- **주의**:
  - 이미 수리이력으로 넘어간 수리내역은 다시 저장할 수 없어요.
  - 손님이 다르게 보이면 「맞아요, 이대로 저장할게요」를 체크해야 저장돼요 (`boardMismatch`).
  - 이 확인 단계는 없애지 마세요.

#### 방문수리 `/onsite-repairs` — `src/pages/OnsiteRepairs.tsx`, `src/components/onsite/`
- **하는 일**:
  - 할 일·오늘·보류·완료 목록과 지도
  - 오늘 갈 곳을 가까운 순서로 번호 매기기
  - 방문 카드(`VisitCard`)의 「완료」
  - 위쪽 「내 위치 공유」(`TripSharePill`): 홈 카드와 같은 출장 위치 공유 켜기·끄기
- **연동**:
  - 완료하면 `OnsiteRepairDialog`가 떠요. 「수리 이력 새로 넣기」(청구·재고 차감), 「잇기」(기존 수리), 「기록 없이 정리」 중 하나를 골라요.
  - 「수리 기록 없음 N건」(`?need=1`)
  - 「부품 사진」(`VisitPhotoParts`)
- **유지할 동작**:
  - 지도 핀은 끌어서 옮길 수 있어요.
  - PC 브라우저의 부정확한 위치는 지도에 표시하지 않아요 (`isRoughFarFix`).
  - 지도는 카카오 또는 OSM이에요 (`src/lib/baseMap.ts`).
- **주의**: 완료 뒤 수리 기록을 연결하는 단계를 건너뛰게 만들면 청구가 빠져요.

#### 50시간 A/S `/first-service` — `src/pages/FirstServicePage.tsx`
- **하는 일**: 새 얀마 트랙터·콤바인의 첫 점검 할 일·끝난 것을 관리해요. 60일이 넘은 것은 「늦음」으로 먼저 보여요.
- **연동**: 「출장 잡기」를 누르면 방문수리 건이 생겨요.
- **주의**: YCMS 등록 여부(얀마가 필터·오일값을 주는 조건)를 표시하는 칸은 꼭 남겨 주세요.

#### 수리이력 `/repairs` — `src/pages/RepairsList.tsx`, `RepairInputModal.tsx`, `RepairEditDialog.tsx`
- **하는 일**:
  - 수리 이력 목록과 추가·수정
  - 정비 입력·정비 이력 탭
  - 기표 배지: 천년경영·YDS와 기표한 사람 이름 (`PostingBadges`)
  - 「천년경영 원장」 가져오기
  - 거래명세서 인쇄
- **연동**:
  - 저장하면 고객 거래 원장에 자동으로 올라가요 (DB 트리거).
  - 부품은 그 지점 재고에서 빠져요.
  - 에러코드는 `ErrorCodePicker`로 기록해요.
  - 도면에서 부품을 고르면(`EstimateDiagramPicker`) 부품 줄로 들어가요.
  - 저장 뒤 고른 직원에게 알림이 가요.
  - 청구 고객 고르기(`BillCustomerPicker`): 관계 고객에게 청구할 수 있어요.
  - 넓은 화면은 기계 이름, 휴대폰은 ⋯ 「기계에서 이 수리 보기」로 기계 상세의 그 수리로 가요 (휴대폰 카드를 누르면 수정이 열려요).
  - 모델과 제조번호를 함께 표시해요. 휴대폰과 태블릿 카드에서 고객명은 고객 상세, 본문은 수정으로 이어져요. 「전체 초기화」는 검색어·담당 기사·기표 조건을 모두 해제해요.
- **유지할 동작**:
  - 결제는 **외상(미수)이 기본**이에요. 완납·일부 입금을 고르면 「완납이 맞아요?」 확인 창이 떠요 (`src/lib/repairBilling.ts`).
  - 휴대폰의 부품 줄은 두 줄이에요. 이름·번호와 삭제 버튼, 그 아래 지점·단가·수량·금액.
  - 저장을 못 하는 이유를 보여 줘요 (`repairSaveProblems`).
  - 「이 고객에게 기계 등록」 버튼이 있어요.
- **주의**:
  - 무상(서비스)·재고 수리·0원 수리는 금액 확인을 건너뛰어요.
  - 기계 목록에 관계 고객의 기계가 섞여 보여요 (주인 이름 표시).

#### 보험수리 `/insurance-repairs` — `src/pages/InsuranceRepairs.tsx`, `src/components/insurance/`
- **하는 일**:
  - 진행중·완료 목록
  - 보험 견적 편집기 (`InsuranceEstimateEditor`: 도면에서 고르기, 부품번호 검색, 재고·위치)
  - 사진, 견적서 인쇄 (사업자·도장, 부가세 나눠 적기, 도면 페이지)
- **연동**:
  - 작업현황판 줄과 연결돼요 (카드에 `BoardLinkChip`).
  - 부품 견적서도 같은 편집기를 써요.
- **유지할 동작**: 진행중 카드의 ⋯ → 삭제. 견적 줄은 한 번에 통째로 바꿔 저장해요 (`replace_insurance_estimate_items`).
- **주의**: 보험 부품은 재고를 빼지 않아요.

#### 에러코드 기록 `/error-codes` — `src/pages/ErrorCodeLog.tsx`, `src/components/errorCodes/`
- **하는 일**:
  - 매뉴얼(에러코드 목록) 검색
  - 현장 기록: 「수리 이력에서 가져오기」, 「바로 기록하기」
  - 해결 방법을 가장 크게 보여 줘요.
  - 사진, 댓글, 「도움 됐어요/안 됐어요」
- **연동**: 코드는 띄어쓰기·점·FMI가 달라도 같은 코드로 이어져요 (`src/lib/errorCodes.ts`).
- **주의**: 댓글과 투표는 직원에게만 보여요.

#### 수리 템플릿 `/repair-templates` — `src/pages/RepairTemplates.tsx`
- **하는 일**: 자주 하는 수리 묶음을 만들어요 (기종·모델·부위). 이름·부품번호·모델로 검색해요.
- **연동**: 수리 이력 추가 창에서 맞는 템플릿을 먼저 보여 주고, 「다른 기종」은 접어 둬요.

### 고객 · 기계

#### 고객관리 `/customers` → 고객 상세 `/customers/:id` — `CustomersList.tsx`, `CustomerDetail.tsx`, `src/components/customers/`
- **하는 일**:
  - 목록: 이름·연락처·주소 검색(연락처는 숫자만 쳐도 되고, 띄어 쓴 낱말은 모두 맞아야 해서 「이름 마을」로 동명이인을 좁혀요), 등급, 내 고객(★). 검색 결과 수는 선택한 전체 고객 또는 내 고객 범위에서 세고 100명씩 보여 줘요.
  - 관리: 「이름·가족 정리」, 천년경영 원장 가져오기(관리자)
  - 상세:
    - 고객 정보 (우편번호 주소 검색, 주민번호는 가려 보기)
    - 「보유 기계」를 누르면 보유/구매/이전 기계 목록으로 이동해요. 관계 고객 기계는 그 아래에서 따로 봐요.
    - 거래 원장 카드 (`CustomerLedgerCard`)
    - 가족·관계 카드, 입금 약속
    - 출고 기다리는 기계
    - 변경 기록
- **연동**:
  - 원장 카드에서 「거래 입력」, 「입금」, 「반납」, 명세서 인쇄를 해요.
  - 「미수 함께」(가족 묶음 청구) 띠와 이름표가 붙어요.
  - 「다른 고객과 합치기」(관리자)
- **유지할 동작**:
  - 원장은 연도 ◀▶와 월 칩으로 넘겨요.
  - 기본은 신천년 장부만 보여 주고, 「구천년 기록 보기」는 참고용이에요.
  - 빼기 줄(−)은 하늘색으로, 잔액이 음수면 「선수」로 보여요.
  - 「전체 수리 이력」의 수리 카드를 누르면 기계 상세의 그 수리로 가요. 같은 기종이 여러 대면 제조번호로 구분해요.
- **주의**:
  - 원장의 줄 순서, 잔액 계산, 「이월 조정」 표시 줄은 `src/lib/customerLedger.ts`가 정해요. 화면에서 다시 계산하지 마세요.
  - 합치기·분리는 되돌리기 어려워서 관리자만 해요.

#### 기계관리 `/machines` → 기계 상세 `/machines/:id` — `MachinesList.tsx`, `MachineDetail.tsx`, `src/components/machines/`
- **하는 일**:
  - 목록: 기종·상태(전체·재고중·판매완료·타사기계)를 휴대폰에서 두 줄로 표시. 모델·제조번호·키 번호·고객·제조사로 검색하고 결과 대수 확인, 「전체 초기화」로 조건과 검색어 해제. 수리 바로가기에서 해당 수리에 모델·제조번호 표시.
  - 기계 등록: 카탈로그 카드에서 모델 고르기 (`MachineModelField`)
  - 상세:
    - 사진, 키 번호, 보관 위치
    - 판매 처리 (`MachineSaleDialog`), 판매 취소(반납)
    - 원가·손익 카드, 작업기, 수리 내역, 변경 기록
- **유지할 동작**:
  - 타사기계는 「판매완료」 대신 타사기계 배지로 보여요 (`isOtherMachine`).
  - 얀마가 아닌 기계는 제조번호 없이도 등록돼요.
  - 「기계 판매」 버튼(`SellMachinePicker`)은 재고중 기계만 보여 줘요.
- **주의**:
  - 판매 처리 한 번에 구매자, 대물(보상 중고), 원장, 손익이 같이 저장돼요.
  - 단계를 나누거나 순서를 바꾸려면 클로드와 먼저 정해요.

#### 중고기계 `/used-machines` — `src/pages/UsedMachinesPage.tsx`, `src/components/used/`
- **하는 일**:
  - 매물 카드: 보관 위치 칩, 원가·예상 손익
  - 매물 편집 (`UsedListingDialog`):
    - 마켓 카드 미리보기, 사진 고르기·순서
    - 전 주인, 면세유 카드
    - 정비·원가 (부품·공임 넣기, 매입가·운송비)
  - 「중고 입고」
  - 「손익·매출」 보드 (`?view=profit`)
- **연동**:
  - 「마켓에 올리기」는 market.gwangmun.com으로 나가는 공개 목록이에요 (`market-feed`).
  - 판매 처리는 같은 창 안에서 `MachineSaleDialog`를 열어요.
- **주의**: 원가·손익은 내부용이에요. 마켓으로 나가는 항목은 `supabase/functions/_shared/marketMap.ts`가 정해요.

#### 작업기 관리 `/attachments` — `src/pages/AttachmentsCatalog.tsx`, `src/components/attachments/`
- **하는 일**:
  - 작업기 카탈로그와 실제 대수 (재고·판매·장착)
  - 「입고」, 「기계에 달기」(재고 작업기 → 트랙터·이앙기), 「재고로」(떼기)
- **주의**: 이앙기 약제살포기·묘매트살포기는 기계가 아니라 이앙기에 붙은 작업기예요. 조수(6조·8조)가 맞아야 해요.

### 부품

#### 부품관리 `/parts` — `src/pages/PartsList.tsx` (탭 11개, `?tab=`)
- **부품현황**: 두 창고(장흥·강진) 재고, 위치, 「빼놓음 N」 (`InventoryManagement.tsx`)
  - 작은 화면에서는 제목 옆 메뉴로 11가지 업무를 선택해요. 지점 전환 시 검색어를 유지해요. 「관련 품번」에서 두 지점의 위치·수량을 비교하고 「도면」에서 제조사·모델·판본과 품번을 골라요(도면 조회 권한).
- **단가 조회**: 엑셀 붙여넣기로 한 번에 조회 → 엑셀·인쇄 (`PartPriceLookup`)
- **부품 입고**: 매입 명세서의 입고 대기 → 수량·위치·사진 확인 (`PartReceiving`). 재고는 여기서 「입고」를 눌러야 늘어요.
- **빼놓은 부품**: 누구 몫인지, 사진 6장까지. 재고를 바꾸지 않아요.
- **창고 이동**: 장흥 ↔ 강진. 한 번에 저장돼요 (`transfer_parts`).
- **품번 변경**: 옛 번호 → 새 번호, -YNK·-GM 구분 (`PartCodesTab`, `PartFamily`)
- **부품조달, 지점 비교, 부족재고**
- **재고조정**: 사유가 기록돼요.
- **매출가 일괄수정**
- **주의**: 「시트 동기화」는 일부러 없앤 기능이에요. 시트에서 재고를 덮어쓰는 버튼을 다시 만들지 마세요 (AGENTS.md 시트 동기화 줄).

#### 부품 판매 `/part-sales` — `src/pages/PartSalesPage.tsx`, `src/components/partSales/`
- **하는 일**: 카운터 판매 (오늘·이번 달·지난 달·전체, 두 지점), 판매 상세, 거래명세서 인쇄, 「반납」
- **연동**: 저장하면 재고가 빠지고 고객 원장에 올라가요. 판매 하나가 한 번에 저장돼요 (`create_part_sale`).
- **주의**: 판매를 지우면 재고와 그 자리에서 받은 돈도 되돌아가요. 지우기 전 확인은 남겨 주세요.

#### 부품 도면 `/diagrams` — `src/pages/DiagramsPage.tsx`, `src/components/diagrams/`
- **하는 일**:
  - 「기계 사진」/「부품 도면」 전환
  - 제조사 칩 (얀마·존디어·삼원), 종류 탭 (이앙기·콤바인·트랙터·부속장치), 모델 버튼, 「도면집 찾기」(판본 고르기)
  - 미리보기 카드 (60장씩)
  - 도면 보기 (`DiagramViewer`):
    - 확대
    - ◀ 이전 · Fig 목록 · 다음 ▶ (`DiagramBookNav`)
    - 번호를 누르면 부품 상세 (재고 위치·가격·수리 이력)
    - 체크·주문 목록 (`PartOrderCartDialog`), 인쇄, 영역 편집
  - 그 밖: 사진으로 찾기, 부품 사진(라벨), 도면 등록·PDF 자동 등록, 휴지통, 저장 공간(관리자)
- **유지할 동작**:
  - `?d=`로 바로 연 도면도 「목록」/뒤로 가기를 누르면 목록으로 돌아와요.
  - ←/→ 키로 넘겨요.
  - 확대 배율은 기억돼요.
  - 휴대폰에서는 휴지통 버튼이 보기 화면 안에 있어요.
- **주의**:
  - 도면 그림과 번호 위치(hotspot) 좌표는 그림 크기에 맞춰져 있어요. 그림 비율을 바꾸거나 잘라 보이게 하면 번호가 어긋나요.
  - 수천 장이라 카드 목록은 지금처럼 조금씩 그려야 해요.

### 돈 · 경영

#### 미수금 관리 `/receivables` — `src/pages/ReceivablesPage.tsx`, `src/components/receivables/`
- **하는 일**:
  - 미수금, 입금 내역, 천년경영 비교 탭
  - 입금 약속 (이번 달 약속, 지난달까지 못 받은 약속)
  - 겹침 검토, 「입금 등록」(`PaymentSlipDialog`: 전미수 → 입금액 + 할인 → 현미수), 「거래 입력」
  - 입금 문자 (`src/components/deposits/`)
- **주의**:
  - 할인은 받은 돈으로 세지 않아요.
  - 입금·거래 입력의 「다른 거래예요」 같은 겹침 확인 체크는 없애지 마세요.

#### 견적서 관리 `/quotes` — `QuotesList.tsx`, `QuoteEditor.tsx`(기계), `PartsQuoteEditor.tsx`(부품), `QuoteProducts.tsx`(제품 카탈로그), `QuoteCompanies.tsx`(사업자)
- **하는 일**:
  - 기계 견적: 제품 카드에서 고르기 (`ProductGrid`/`ProductDetail`), 이미지로 공유
  - 부품 견적: 보험 견적 편집기를 같이 써요.
  - 제품 사진·단종 관리
- **주의**: 단가가 0이면 「가격 미정」으로 보여요. 단종 모델은 견적 고르기에서 빠져요.

#### 매입 관리 `/purchases` — `src/pages/PurchasesPage.tsx`, `src/components/purchases/`
- **하는 일**:
  - 매입, 미지급, 출금 내역, 거래처 원장, 단가 이력, 현황 탭
  - 매입 등록·반품
  - 얀마 명세서 PDF 읽기 (`YanmarStatementDialog`)
  - 사용법 카드 (`public/guide/purchases-*.jpg`)
- **연동**: 매입 하나가 부품 입고 대기, 재고 기계, 지출을 한 번에 만들어요 (`create_purchase`).

#### 지출 관리 `/expenses` — `src/pages/ExpensesPage.tsx`
- **하는 일**: 지출 목록, 카드 관리, 영수증·카드 명세서 읽기 → 확인 뒤 저장
- **주의**: AI가 읽은 내용은 직원이 확인을 눌러야 저장돼요. 확인 단계를 없애지 마세요.

#### 실적 현황 `/dashboard/stats` — `src/pages/RepairStats.tsx`, `src/lib/performanceStats.ts`
- **하는 일**: 기간·지점별 수리·방문수리·부품 판매·기계 판매 집계, 기사별·월별, 판매 취소, 엑셀
- **주의**: 숫자 계산은 lib에 있어요. 화면 개편 때 집계를 바꾸지 마세요. 테스트(`RepairStats.test.tsx`)가 화면 글자를 확인해요.

#### 인사관리 `/hr` (관리자) — `src/pages/HRPage.tsx`, `src/components/hr/`
- **하는 일**:
  - 직원, 휴가 달력, 근태 현황(지문 기록으로 지각·조퇴·도장 없음을 세요. `useMonthFingerprint`, `monthSummary`)
  - 지문 근태: 엑셀 올리기, 날짜 고치기, 연장 계산, 「시트와 다른 날」
- **주의**: 지문 엑셀은 저장소에 넣지 않아요. 계산 규칙은 `src/lib/fingerprintAttendance.ts`, `sheetTimes.ts`에 있어요.

#### 초과근무 현황 `/dashboard/overtime` — `src/pages/OvertimeDashboard.tsx`
- **하는 일**: 출퇴근 기록으로 오전·오후 초과 시간과 이번 달·올해 누적 보기, 지급 정리 (`OvertimePayoutPanel`)

#### 업체관리 `/vendors` → `/vendors/:id` — `VendorsList.tsx`, `VendorDetail.tsx`
- **하는 일**: 거래처, 미지급 잔액 (`vendor_balances`), 출금

#### 자산관리 `/assets` — `src/pages/AssetsPage.tsx`
- **하는 일**: 전자장비, 차량, 토지·부동산 탭
- **연동**: 차량 정기검사의 만료일·알림 받는 사람 → 홈 안내 띠 (`VehicleInspectionBanner`)

### 도구 · 설정

| 메뉴 | 파일 | 하는 일 · 주의 |
|---|---|---|
| AI 어시스턴트 `/chat` | `ChatBot.tsx` | 재고·수리 자료를 바탕으로 답해요. `?q=`로 질문이 미리 채워져요. 고객 계정은 「AI 정비 상담」으로 보여요. |
| 업데이트 소식 `/updates` | `AppUpdates.tsx` | `app_updates` 목록. 안 본 수는 메뉴 배지로 보여요. |
| 앱·알림 설정 `/app-settings` | `AppSettings.tsx` | 앱 설치(APK 링크), 알림 켜기, 「나에게 시험 알림 보내기」, 출장 위치 공유 켜기·끄기 |
| 휴지통 `/trash` | `TrashPage.tsx` | 지운 묶음 되살리기. 직원은 자기가 지운 것만 보여요. |
| 지식베이스 `/knowledge` | `KnowledgeBase.tsx` | AI가 참고하는 문서 |
| 위치 이력 `/location-history` (관리자) | `LocationHistory.tsx` | 직원 위치 기록 |
| 변경 기록 `/audit` (관리자) | `AuditLog.tsx` | 누가 무엇을 바꿨는지 |
| AI 사용량 `/ai-usage` (관리자) | `AiUsage.tsx` | 하루 한도·예산 |
| 사용자 관리 `/users` (관리자) | `UserManagement.tsx` | 계정·권한 (`PermissionsDialog`: 위험 권한 「주의」 배지와 확인), 「권한 한눈에」 |

### 공통 머리말 · 고객 계정 · 로그인
- **머리말** (`Layout.tsx`):
  - 전체 검색 (`GlobalSearch`: 늦게 온 결과가 새 결과를 덮지 않음)
  - 도우미 버튼, 테마 전환
- **고객 계정**:
  - 메뉴는 홈, 마이페이지, AI 정비 상담 3개예요 (`customerNavItems`).
  - 자기 고객 정보, 기계, 수리만 보여요.
- **로그인** (`Auth.tsx`):
  - 자동 로그인이 기본으로 켜져 있어요. 마지막 아이디가 미리 채워져요.
  - 검색엔진에 나오지 않게 막아 뒀어요.

---

## 3. 여러 화면이 같이 쓰는 창

한 곳을 바꾸면 아래 화면이 모두 바뀌어요. 바꾼 뒤 각 화면에서 열어 보세요.

| 창 | 쓰는 곳 |
|---|---|
| `RepairInputModal` | 수리이력 추가, 작업현황판 「수리이력으로 전환」, 방문수리 완료, 중고 매물 「부품·공임 넣기」, 사진으로 등록 |
| `RepairEditDialog` | 수리이력 수정, 방문수리 부품 사진(이미 수리가 있을 때), 중고 매물 정비 줄 |
| `MachineSaleDialog` | 기계 상세, 기계 판매 고르기, 중고 매물 창, 작업현황판 출고 |
| `DiagramViewer` / `EstimateDiagramPicker` | 부품 도면, 보험 견적, 부품 견적, 수리 입력·수정 |
| `CustomerLedgerCard` + `LedgerSlipDialog` / `PaymentSlipDialog` / `PartReturnDialog` | 고객 상세, 미수금 관리, 부품 판매 반납 |
| `StatementPrintDialog` (`statementHtml`) | 부품 판매, 수리, 거래 원장 명세서 |
| `EstimatePrintDialog` | 보험 견적, 부품 견적 |
| `CustomerPickerDialog`, `StaffPicker` | 견적, 수리, 작업현황판, 방문수리 등 |
| `ErrorCodePicker` | 수리 입력, 에러코드 기록 |
| `ProductGrid` / `ProductDetail` | 제품 카탈로그, 견적 제품 고르기, 기계 모델 고르기 (`MachineModelField`) |

---

## 4. 기능 제안 주고받기

디자인을 바꾸다가 기능이 부족하거나 필요 없어 보이는 곳을 찾으면, 화면만 고치지 말고 아래 양식으로 알려 주세요.

- 작은 것: 디자인 PR 설명 끝 「기능 제안」에 적기
- 큰 것: 깃허브 이슈 (라벨 `기능 제안`)

```
화면: 수리이력 > 수리 이력 추가
지금: 부품 지점을 줄마다 골라야 해요
제안: 고객 지점으로 미리 채우기
이유: 직원이 매번 같은 지점을 고르고 있어요
디자인 쪽 준비: 지점 칸을 접어 두는 시안을 같이 올렸어요 (PR #N)
```

- **클로드가 맡아요**: 저장·계산·권한·DB·연동이 바뀌는 일. 이런 일은 클로드가 기능 PR을 먼저 올리고, 코덱스는 그 위에 화면을 다듬어요.
- **코덱스가 바로 해도 돼요**: 같은 데이터를 다르게 보여 주기, 순서·묶음 바꾸기, 문구 다듬기. 단 「바뀐 이름」 목록을 적어 주세요.
- **사장님께 먼저 묻기**: 화면이나 기능을 없애는 일, 인쇄 양식을 바꾸는 일.
