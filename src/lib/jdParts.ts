import type { Diagram } from "@/hooks/useDiagrams";
import { groupOfKey, jdBookNo, jdGroupOf, sectionOfKey, sheetPage, type JdBoard, type JdGroup, type JdSection } from "./jdSections";

/**
 * 존디어 묶음(디퍼렌셜 …) 안의 부품: 디퍼 케이스, 링기어, 디퍼록 …
 * 한 묶음에도 도면이 많게는 수백 장이라, 제목에 있는 말로 부품을 가려 부품마다 3D 조각(jd6m.py의 「묶음_부품」)과 도면을 짝짓는다.
 * 책 21권의 제목 25,000여 개를 대 보고 정했다 (영어책과 독일어책): 99%가 제목만으로 나뉘고, 나머지는 「그 밖」에 모인다.
 */
export type JdPart = { key: string; name: string };
type Rule = JdPart & { re: RegExp };

/** 묶음마다: 부품 | 이름 | 제목에 있는 말. 앞의 것부터 맞춰 보므로 좁은 말이 먼저 온다 */
const RULES = String.raw`
  = e-block
  pulley | 크랭크풀리 · 댐퍼 | pulley|riemenscheibe|damp
  piston | 피스톤 · 커넥팅로드 | piston|connecting rod|pleuel|kolben
  balancer | 밸런서축 | balancer|ausgleich
  cam | 캠축 | camshaft
  crank | 크랭크축 · 베어링 | crankshaft|kurbelwelle|bearing|thrust
  block | 실린더블럭 | cylinder block|zylinderblock
  = e-head
  cover | 헤드커버 | cover|haube
  rocker | 로커암 · 푸시로드 | actuating|rocker|betätigung|push rod
  valve | 밸브 · 스프링 | valve seat
  head | 실린더헤드 | cylinder head|zylinderkopf|head bolts
  = e-gear
  cover | 타이밍기어 커버 | timing gear cover|steuergetriebedeckel|auxiliary drive
  plate | 앞판 · 아이들기어 | front plate|frontplatte|idler? gear|idler shaft
  house | 플라이휠 하우징 | flywheel housing|schwungradgeh|intermediate housing|flywheel and housing
  wheel | 플라이휠 · 뒤 오일시일 | flywheel|schwungrad|rear oil seal
  mount | 엔진 받침 | front bracket|motorhalter|motorbefest
  lift | 엔진 걸이 | lift strap|hebeband
  = e-oil
  pan | 오일팬 | oil pan|ölwanne
  stick | 오일게이지 | dipstick|me(ß|ss)stab
  pump | 오일펌프 | oil pump|ölpumpe
  cooler | 오일쿨러 | oil cooler|ölkühler
  filter | 오일필터 | oil filter|ölfilter|control valve
  fill | 오일 주입구 | filler|einfüll
  vent | 블로바이 환기 | ventilat|breather|belüft|entlüft
  = e-water
  thermo | 써모스탯 | thermostat
  pulley | 물펌프 풀리 | pulley
  inlet | 물펌프 입구 | inlet|intake
  belt | 텐셔너 · 팬 구동 | tensioner|fan\b|ventilator
  heater | 냉각수 히터 | heater|vorwärm
  pump | 물펌프 | water pum|wasserpumpe
  = e-fuel
  pump | 분사펌프 | injection pump|einspritzpumpe|transfer pump
  inj | 분사노즐 · 커먼레일 | nozzle|injector|injection system|einspritzsystem
  line | 연료관 | low pressure|^fuel lines|leitung
  filter | 연료필터 · 물분리기 | filter|separator|sediment|cover
  = e-air
  turbo | 터보 | turbo
  exh | 배기 매니폴드 | exhaust manifold|auspuffkrümmer
  egr | EGR | recirculation|rückführung
  dpf | 매연 후처리 | particulate|aftertreatment|nachbehandlung|dosing|def-
  intake | 흡기 | intake|inlet|intercooler|luft
  = e-elec
  starter | 시동모터 | starting motor|starter|anlasser
  aid | 예열 · 시동보조 | starting aid|starthilfe|glow|air heater
  harness | 엔진 배선 | harness|kabelbaum
  alt | 발전기 · 콤프레서 받침 | alternator|conditioning|klima
  sensor | 센서 · 스위치 | sensor|switch|sender|plug
  = e-kit
  bolt | 볼트 세트 | bolt|hardware|schrauben|befestigung
  gasket | 가스켓 · 오링 세트 | gasket|dicht|o[- ]ring
  bearing | 베어링 세트 | bearing|lager
  piston | 피스톤 · 라이너 세트 | piston|kolben
  pump | 펌프 · 노즐 · 시동모터 세트 | pump|nozzle|starter|düsen|anlasser
  engine | 교환 엔진 · 숏블럭 | replacement engine|short ?block|short block|ersatzmotor|kurzmotor
  all | 오버홀 키트 | overhaul|überholung
  paint | 도료 | paint
  = ea-cool
  belt | 벨트 · 텐셔너 | belt|tensioner|spanner|idler
  vent | 엔진 환기 | engine vent|motorentlüft
  cac | 인터쿨러 | charge air|ladeluft|intercooler
  oil | 오일쿨러 · 연료쿨러 | oil cooler|combi cooler|kombikühler|fuel cooler
  rad | 라디에이터 · 물호스 | radiator|coolant|kühler|surge tank|kühlmittel
  fan | 팬 · 팬 구동 | \bfan\b|lüfter|viscous|hydraulic motor|hydraulikmotor|oil pump|hydraulikpumpe|relief valve
  oilline | 오일관 | oil line|ölleitung
  screen | 방충망 · 덮개 | screen|guard|sieb|schutz
  duct | 흡기 호스 · 바람길 | air duct|luftkanal|air intake|air cleaner|lufteinlass|luftfilter
  ac | 히터 · 에어컨 관 | heating|heizung|condenser
  mount | 엔진 · 콤프레서 받침 | support|bracket|suspension|träger|halterung
  = ea-air
  cleaner | 에어클리너 | air cleaner|precleaner
  hose | 흡기 호스 · 관 | intake|air duct|^hose|air cooler
  muffler | 머플러 · 배기관 | exhaust|muffler|abgas
  after | 매연 후처리 | aftertreatment
  guard | 배기 덮개 | guard|finger
  heater | 연료 히터 | heater
  = ea-exh
  def | 요소수 탱크 · 펌프 | def[ -]|diesel exhaust fluid|tank
  scr | SCR · DPF | scr|oxidation|aftertreatment|nachbehandlung
  pipe | 배기관 · 열가리개 | pipe|exhaust|abgas|hoses|lines
  = ea-fuel
  cap | 주유구 마개 | cap\b|cover\b|deckel|insert
  guard | 밑판 | bottom guard|bodenschutz|shield
  pump | 연료펌프 · 필터 | pump|filter|nozzle
  heater | 연료 히터 | heater|heating|vorwärmer|relais
  cooler | 연료쿨러 | cooler
  line | 연료관 · 호스 | ^fuel (lines|hoses)|lines|hoses|leitung|schläuche
  mount | 탱크 받침 | bracket|halterung|support|mounting parts|befestigung
  tank | 연료탱크 | fuel tank|kraftstofftank
  = ea-cold
  fuel | 연료 히터 | fuel|kraftstoff
  water | 냉각수 히터 | coolant|heating - hose|engine heater
  harness | 히터 배선 | harness|kabelbaum
  aid | 예열 · 시동보조 | cold start|starting aid|kaltstart|air intake heater|heating element|heater
  = ea-ac
  screen | 방충망 | screen|sieb
  comp | 콤프레서 | compressor|kompressor
  cond | 콘덴서 | condenser|combi|kombi
  line | 에어컨 관 · 드라이어 | lines|leitungen|connecting|mounting
  sensor | 센서 | sensor
  = ea-throttle
  foot | 액셀 페달 | foot|accelerator
  hand | 핸드 액셀 | hand|mechanical
  = el-batt
  belt | 벨트 | belt|riemen
  alt | 발전기 | alternator|drehstrom
  starter | 시동모터 | start(er|ing motor)|starting aid|starthilfe|anlasser
  fuse | 퓨즈 · 릴레이 | fuse|sicherung|relais
  batt | 배터리 | battery|batterie
  horn | 경음기 | horn
  sensor | 센서 · 컨트롤러 | sensor|control unit|steuereinheit
  cable | 배선 | cable|harness|kabel
  mount | 받침 | bracket|halterung|mounting|befestigung
  = el-lamp
  wide | 차폭 경고등 | wide|extremity|überbreit|überstand
  beacon | 경광등 · 경고등 | beacon|revolv|rundum|warning li|warning lamp
  socket | 전원 · 트레일러 소켓 | socket|outlet|steckdose|converter
  turn | 방향지시등 · 차폭등 | turn|position li|blink|direction
  work | 작업등 | work ?light|work ?lamp|arbeitsschein|flood
  tail | 후미등 · 번호등 | tail|rear li|rücklicht|licence
  head | 전조등 | head ?light|scheinwerfer|driving light|side-light
  alarm | 후진 경보 · 경음기 | alarm|beep|horn
  step | 발판등 | foot step|courtesy|trittstufe
  decal | 상표 | trademark|decal|aufkleber
  switch | 스위치 | button|switch|schalter
  wire | 배선 · 마개 | harness|kabelbaum|plug|connector
  = el-gps
  recv | 수신기 | starfire|receiver|empfänger
  screen | 화면 · 모니터 | monitor|display|screen|anzeige|tablet|cell phone|handy
  link | JDLink 통신 | jdlink|module?\b
  wire | 배선 | harness|kabelbaum
  cup | 컵 · 휴대폰 받침 | holder|halter|storage|ablage
  = ra-axle
  boot | 차축 덮개 | boot|balg
  final | 최종 감속기어 | final drive|^gear|zahnrad|endantrieb
  oil | 윤활관 · 주입구 | oil line|lubrication|filler
  mount | 하우징 볼트 · 받침 | ^mounting parts|anbauteile
  axle | 뒤차축 | axle|hinterachse
  = ra-diff
  oil | 오일관 | oil lines?|oil return|return oil|suction|ölleitung|forced lub|rücklauf
  sensor | 속도 센서 | sensor|sending
  baffle | 오일 막이판 | deflector|abweis
  lock | 디퍼록 | differential lock|solenoid
  house | 디퍼 케이스 | housing|gehäuse|plug|breather
  gear | 디퍼 기어 · 링기어 | differential|differenzial
  = ra-brake
  disk | 브레이크 디스크 | dis[ck]|bremss?s?cheibe|service brake
  pedal | 브레이크 페달 | pedal
  bleed | 공기빼기 · 파일럿 관 | bleed|entlüftung|pilot
  valve | 브레이크 밸브 | ^brake valve|^brake,|control valve|valve stack|steuerventil|attenuator|^brake assembly
  line | 브레이크 관 | line|fitting|leitung|connector
  = ra-hand
  disk | 브레이크 디스크 | disk
  lever | 핸드브레이크 | handbrake|hand brake
  line | 관 이음 | fitting|connector
  = dt-gear
  pump | 미션 오일펌프 | oil pump|ölpumpe
  filter | 오일필터 · 흡입관 | filter|suction|strainer|saug
  pinion | 피니언축 · 링기어 | differential drive|diff\. drive|pinion shaft|ring gear
  ujoint | 유니버셜 구동축 | universal|gelenkwelle
  clutch | 클러치 | clutch(?! pedal| housing)|kupplung|damper
  pedal | 클러치 페달 | clutch pedal
  pbrake | 유성 브레이크 | planetary brake|reverse brake
  park | 주차 잠금 | park
  valve | 밸브 · 솔레노이드 | valve|control block|solenoid|magnet|accum|electrical|manifold
  shift | 변속 포크 · 커버 | shift|schalt|detent
  shaft | 축 · 기어 | shaft|welle|gears
  house | 케이스 | mounting parts, (range|gear)|housing|case|gehäuse|cover|plate|support|autopowr|wall|^transmission$
  ctrl | 조작 케이블 | control
  oil | 오일관 | line|sprayer|pipe
  = dt-pq
  pump | 미션 오일펌프 | oil pump|ölpumpe
  filter | 오일필터 · 흡입관 | filter|suction|saug
  pinion | 피니언축 · 링기어 | differential drive|ring gear
  ujoint | 유니버셜 구동축 | universal|kardan|gelenk
  direct | 직결 클러치 | direct drive|überbrückung
  pbrake | 유성 브레이크 | planetary brake|planetenbremse|reverse brake|rückwärts
  clutch | 주행 클러치 | traction clutch|fahrkupplung
  planet | 유성기어 | sun gear|planet|sonnen
  park | 주차 잠금 | park|bowden|push pull
  front | 앞 커버 · 밸브 | front cover|front valve|valve|ventil|getriebedeckel|accumul|control block|solenoid|druckspeicher
  shift | 변속 포크 · 커버 | shift|schalt
  creeper | 크리퍼 | creeper|kriechgang
  input | 입력축 | input|eingang|antriebswelle
  output | 출력축 | output|main shaft|hauptwelle|drive shaft|bearing|sleeve|ausgang
  house | 케이스 | housing|gehäuse|transmission$|getriebe$|support|cover
  sensor | 센서 | sensor|sending|switch
  oil | 오일관 | oil|öl|hose
  guard | 덮개 | protection|schutz|shield
  = dt-ivt
  pump | 미션 오일펌프 | oil pump|ölpumpe|air pump
  filter | 오일필터 · 흡입관 | filter|suction|saug
  clutch | 클러치 밸브 | clutch control|kupplung
  hydro | 무단변속 유닛 | hydrostat
  park | 주차 잠금 · 와이어 | park|push pull|zug
  ctrl | 컨트롤러 · 센서 | controller|sending|steuereinheit|sensor
  shaft | 축 | shaft|welle
  oil | 오일관 | oil lines|line|leitung
  whole | 미션 전체 | transmission|getriebe|autopowr|module
  guard | 덮개 | protection
  = dt-range
  park | 주차 잠금 | park
  pinion | 피니언축 · 링기어 | differential drive|diff\. ?drive|ring gear
  shift | 변속 포크 · 커버 | shift|anti perch|schalt
  house | 레인지 케이스 | housing|mounting parts|gehäuse|filler|control block
  shaft | 축 | shaft|welle
  sensor | 속도 센서 | sending|sensor
  = dt-mfwd
  clutch | 4WD 클러치 | clutch(?! housing)|kupplung(?!sgeh)
  valve | 솔레노이드 밸브 | valve|ventil|solenoid
  house | 케이스 · 출력축 | mounting parts|assembly|housing|gehäuse|ratio|^mfwd$|drive train
  cover | 커버 · 센서 | cover|abdeckung|sensor
  brake | 후진 브레이크 | brake
  oil | 오일 돌아오는 관 | return|line
  = dt-opt
  pump | 오일펌프 · 필터 | oil pump|ölpumpe|filter|suction|saug
  ujoint | 유니버셜 구동축 | universal|kardan|gelenk
  creeper | 크리퍼 | creeper|kriech
  clutch | 클러치 | clutch|kupplung|reverse brake|bremse
  valve | 밸브 | valve|ventil|accum|druckspeicher|magnet
  shift | 변속 장치 | shift|anti perch|schalt
  sensor | 센서 | sensor
  shaft | 축 · 기어 | shaft|welle|bearing|sleeve|planet
  lock | 디퍼록 오일관 | differential lock
  oil | 속도 조절 · 오일 돌아오는 관 | speed control|oil return
  house | 케이스 | housing|gehäuse|cover|support|träger|transmission
  = dt-oil
  lock | 디퍼록 · 4WD 오일관 | differential lock|mfwd
  suction | 흡입관 | suction
  gauge | 오일 확인창 · 주입구 | sight|filler|locking|latch|breather|cap
  valve | 제어 블럭 | control block|park
  line | 오일관 | line|hose|mounting parts
  = dt-wire
  adapter | 어댑터 배선 | adapter
  harness | 미션 배선 | harness|kabelbaum
  plug | 커넥터 · 받침 | connector|stecker|mounting|befestigung
  = fa-axle
  guard | 덮개 · 조향센서 | guard|schutz|sensor|wrap
  planet | 최종 감속(유성기어) | planet|final reduction
  diff | 앞 디퍼렌셜 | differential(?! lock)|differenzial(?!sperren)
  flange | 피니언 · 구동플랜지 | drive flange|bevel|ring gear|antriebsflansch|kegelrad
  knuckle | 너클 · 킹핀 | knuckle|knee|swivel|spindle|achsschenkel|hub\b
  joint | 유니버셜 조인트축 | jointed|universal|drive ?shaft|gelenkwelle
  tie | 타이로드 | tie rod|spurstange
  cyl | 조향 실린더 | steering cyl|lenkzylinder
  brake | 브레이크 관 | brake|brems|oil line|ölleitung
  stop | 스토퍼 · 범퍼 | bumper|stop|anschlag|stoßstange
  susp | 서스펜션 | suspension|federung
  case | 앞차축 케이스 | axle|achse|bridge|front wheel drive|achsbrück
  = fa-shaft
  guard | 감김 방지 덮개 | guard|schutz|shield
  susp | 뒤 받침 | suspension|aufhängung
  lever | 4WD 레버 | lever
  shaft | 앞 구동축 | shaft|welle|housing|gear
  = fa-steer
  wheel | 핸들 | steering wheel(?! and)|lenkrad
  column | 핸들 칼럼 | column|lenksäule
  cyl | 조향 실린더 | cylinder|zylinder|tie rod
  unit | 조향 밸브 | control unit|steering valve|hydrostatic steering(?! oil)|control valve|lenksteuer|elektrohyd|manifold|verteiler
  brake | 브레이크 관 | brake|brems
  harness | 배선 | harness|kabelbaum
  mount | 받침 | mounting|befestigung
  line | 조향 오일관 | line|fitting|hose|leitung|verschraub|accumul
  = fa-tls
  cyl | 실린더 · 쇼바 | cylinder|zylinder|damper|shock
  acc | 축압기 | accumul|druckspeicher
  valve | 제어 밸브 | valve|ventil
  line | 오일관 | line|leitung|fitting
  sensor | 높이 센서 | sensor
  arm | 서스펜션 암 | suspension|aufhängung|federung
  mount | 받침 | mounting|befestigung
  = hy-pump
  filter | 유압필터 | filter
  charge | 차지펌프 | charge pump|ladepumpe
  drive | 펌프 구동부 | drive assembly|antriebsbau|drive
  tank | 유압탱크 | reserv|ölbehälter
  cooler | 오일쿨러 관 | cooler|cooling
  acc | 축압기 | accumul|druckspeicher
  pump | 유압펌프 | hydraulic pump|hydraulikpumpe|^pump|seal
  line | 유압관 | line|hose|fitting|leitung|return|plug|rücklauf|verschraub
  mount | 받침 | bracket|mounting|halterung|befestigung
  = hy-scv
  drain | 드레인 통 · 호스 | drain|oil cup|ablass|reservoir|oil return|rücklauf|oil collection|ablauf
  lever | SCV 레버 | lever|joystick|push pull
  rock | 리프트 제어 밸브 | rockshaft|hitch control|hubwellen
  pb | 파워비욘드 | power beyond|pb coupler
  motor | 스테퍼모터 | stepper
  end | 끝판 · 스페이서 | end cover|spacer|endabdeckung|distanz
  inlet | 입구 밸브 | inlet|einlass|priority|anpassung
  dust | 먼지 덮개 | dust|staub
  coupler | 커플러 | coupler|kupplung|breakaway
  valve | SCV 밸브 | scv|control valve|valve|ventil
  line | 유압관 · 이음 | line|fitting|hose|leitung|verschraub|plug|stopfen
  mount | 받침 · 커버 | cover|bracket|mounting|halterung|befestigung|support
  = hy-mid
  coupler | 커플러 | coupl|kupplung
  drain | 드레인 | drain|ablass
  wire | 배선 | harness|kabelbaum
  valve | 가운데 SCV 밸브 | scv|control valve|valve kit|single parts|(mechanical|^e-)\s*icv|^e-icv|electronically
  line | 유압관 · 호스 | hose|line|fitting|schlauch|leitung|plug|verschl
  mount | 받침 | bracket|mounting|halterung|befestigung|attachment|zubehör
  = ri-lift
  cyl | 리프트 실린더 | cylinder|zylinder
  lever | 리프트 레버 | lever|push pull|console
  link | 되먹임 링크 | linkage|rear hitch control$
  sensor | 위치 · 견인력 센서 | sensor
  valve | 리프트 밸브 | valve
  line | 오일관 | line|leitung
  draft | 견인력 감지축 | load control|draft
  shaft | 리프트축 · 리프트암 | rockshaft|lift arm|hubwelle|support
  pin | 핀 · 마개 | pin|plug|bolzen|verschl
  = ri-link
  top | 톱링크 | center link(?! (bracket|hook|holder))|oberlenker(?!halt)
  hook | 톱링크 고리 · 받침 | center link|oberlenkerhalt
  lift | 리프트링크 | lift link|hubspindel
  stab | 스테빌라이저 | stabiliz|stabilis|sway chain
  sway | 스웨이블럭 · 닳음판 | sway|wearing|stop|anschlag|verschleiß|base plate
  ball | 볼 · 안내구 | ball|kugel
  lower | 하부링크 | draft link|unterlenker|telescopic
  cable | 풀림 줄 | cable|entriegelung
  pin | 핀 | pin|bolzen|federstift|ring\b
  valve | 밸브 · 오일관 | valve|ventil|line|leitung
  quick | 퀵커플러 | quick coupler|schnellkupplung|hitch kit
  sensor | 견인력 센서 | sensor|load control
  strap | 고무끈 · 버팀대 | strap|brace|strebe|spring|feder
  = ri-pto
  guard | P.T.O. 덮개 | guard|shield|schutz|shaft cover
  valve | P.T.O. 밸브 | valve|ventil
  clutch | P.T.O. 클러치 | clutch|kupplung
  shift | P.T.O. 변속 | shift|lever|schalt
  gauge | 오일 확인창 · 주입구 | sight|filler|schauglas|einfüll|locking|latch|verriegel|breather
  out | P.T.O. 축 | output shaft|pto shaft|output drive|ausgangswelle
  gear | 카운터축 · 기어 | counter ?shaft|drive shaft|gear train|vorgelege|^shaft|zapfwelle|540/540e pto|rpm pto|welle
  sign | 경고판 | label|aufkleber
  house | P.T.O. 케이스 | mounting parts|housing|gehäuse|support|lagerbock|bearing|plug|cover
  sensor | 센서 · 컨트롤러 | sensor|sending|controller|steuereinheit
  oil | 윤활관 | oil line
  = ri-bar
  hitch | 견인고리 · 볼 | wagon hitch|ball|heavy duty hitch
  store | 드로바 보관대 | storage|ablage
  support | 드로바 받침 | support|halterung
  sign | 경고판 · 데칼 | warning|decal|label|aufkleber
  bar | 드로바 | draw ?bar|zugpendel|hammer
  auto | 견인고리 | trailer hitch|pick-up|hitch
  = ri-hitch
  pickup | 픽업 히치 | pick[- ]?up
  valve | 밸브 · 유압호스 | valve|hose|line|ventil|schl[aä]uch|leitung|elektrohyd
  control | 조작 스위치 · 배선 | control|remote|harness|kabelbaum
  guard | 덮개 | guard|schutz
  pin | 견인 핀 | pin\b|pins|bolzen
  wagon | 왜건 히치 | wagon|ball|wagenanh|kugel
  auto | 견인고리 | trailer hitch|anhänger|anhängevor
  lift | 리프트링크 | lift link|hubspindel|lift arm
  frame | 히치 틀 · 받침 | bracket|adapter|halterung|mounting|befestigung
  = ri-tbr
  lever | 핸드브레이크 레버 | lever
  bleed | 공기빼기 · 파일럿 관 | bleed|pilot|entlüft
  comp | 에어 콤프레서 | compressor|kompressor
  acc | 에어탱크 · 축압기 | accumulator|reservoir|tank|druckspeicher|behälter
  coupler | 커플러 · 소켓 | coupler|kupplung|socket|steckdose
  inlet | 입구 밸브 | inlet|priority
  valve | 트레일러 브레이크 밸브 | air trailer brake$|valve|ventil|hydr\.? trailer|hydraulic trailer brake$|^druckluft
  disk | 브레이크 디스크 | disk|rear axle brake
  wire | 배선 | harness|kabelbaum
  line | 관 · 호스 | line|fitting|hose|leitung|verschraub
  label | 경고 표시 | label|lable|aufkleber
  mount | 받침 | bracket|mounting|halterung|attaching|befestigung|spacer
  = fi-hitch
  top | 앞 톱링크 | center link|oberlenker
  acc | 축압기 | accumul
  valve | 밸브 | valve|ventil|remote|fernbed
  line | 오일관 · 커플러 | line|coupl|leitung|kupplung
  guard | 본네트 보호대 | hood guard
  wire | 배선 | harness|kabelbaum
  mower | 모워 체인 걸이 | mower
  arm | 앞 3점링크 | front (3|hitch)|front-dreipunkt|category|lift cylinder|frame|trailer hitch
  mount | 받침 | mounting|holder|bracket|halter|befestigung
  = fi-pto
  guard | 덮개 | shield|guard|schutz
  cooler | 오일쿨러 | cooler|kühler
  clutch | 클러치 · 브레이크 | clutch|brake
  pulley | 크랭크풀리 | pulley
  valve | 밸브 · 오일펌프 | valve|oil pump|filter
  elec | 컨트롤러 · 배선 | electronic|harness|fuse|elektron|kabelbaum|sending
  shaft | 구동축 | shaft|antriebswelle|zapfwelle
  sign | 경고판 | label
  house | 앞 P.T.O. 케이스 | front pto|housing|gehäuse|cover output|^front pto$|power-takeoff|auxiliary|kit|pto drive
  parts | 구동 부품 | drive parts|antriebsteile
  = fi-load
  guard | 본네트 보호대 | guard|schutz
  coupler | 커플러 | coupler|kupplung
  wire | 배선 | harness|kabelbaum
  line | 유압관 · 호스 | line|hose|leitung|plug|stopfen
  mount | 받침 | mounting|attachment|befestigung|zubehör|rahmen
  = ch-hood
  lift | 본네트 실린더 · 잠금 | lift cylinder|locking|hubzylinder|verriegel|push ?button|drucktaste|gas spring
  guard | 본네트 보호대 | hood guard|vandal|grille guard
  support | 본네트 받침 틀 | support|main frame|stütze|rahmen|battery
  side | 옆 커버 | side (cover|panel|shield)|seitliche|engine side
  badge | 상표 | trademark|decal|aufkleber
  wire | 배선 · 퓨즈 | harness|kabelbaum|fuse
  hood | 본네트 · 그릴 | hood|grille|haube|screen
  cover | 덮개 · 받침 | cover|abdeckung|mounting|attachment
  = ch-ffen
  stop | 휀더 스토퍼 | fender stop
  base | 휀더 받침 | ^base|spacer|^basis|grundteil|distanz|hub extension
  fender | 앞휀더 | front fender|vordere kotflügel
  plate | 판 · 마개 | plate|panel|plug|platte|stopfen
  wide | 휀더 넓히기 | extension|verbreiter|verlänger
  kit | 다는 부품 | attachment|zubehör|nachrüst|befestigung
  = ch-frame
  pick | 들어 다는 웨이트 | pick ?up|pickup
  weight | 앞웨이트 | weight|gewicht
  radar | 레이더 센서 | radar
  cover | 프레임 덮개 | cover|abdeckung|schutz
  frame | 프레임 | frame|rahmen|front support|side frame
  mount | 받침 · 고정구 | attachment|zubehör|bracket|fasten|mounting|befestigung|retainer|nachrüst|part
  = ch-fwheel
  hub | 허브 연장 | hub|naben
  disc | 철판 휠 | steel|stahl|cast
  mount | 볼트 · 고정구 | mounting|befestigung
  wheel | 앞바퀴 | wheel|räder
  = ch-rwheel
  dual | 복륜 | dual|zwilling
  hub | 허브 · 허브 연장 | hub|nabe|275 mm
  cast | 주물 휠 | cast|guss
  disc | 철판 휠 | steel|stahl|multi|veggie
  mount | 볼트 · 고정구 | mounting|befestigung|attachment|valve|reinforce|nachrüst|weight|gewicht
  wheel | 뒷바퀴 | wheel|räder|hinterrad
  = ch-ww
  valve | 바람 넣는 밸브 | valve|ventil
  cast | 주물 휠 | cast rear wheel(?! w)|gusshinterr[aä]d(?!g)|stahlscheiben|hinterräder
  weight | 뒷바퀴 웨이트 | weight|gewicht
  mount | 웨이트 볼트 · 고정구 | mounting|attachment|befestigung|zubehör|nachrüst|flanged
  = ch-tool
  chock | 고임목 | chock|unterleg
  smv | 저속차 표지판 | slow moving|smv|warn
  refl | 반사판 | reflect|reflekt|rückstrahl
  box | 공구함 | tool|werkzeug|tray|storage|fach
  plug | 마개 · 받침 | plug|stopfen|bracket|halter|holder|mounting|cover|hook|lock|befestigung|attachment
  = cb-frame
  susp | 캡 서스펜션 | suspension|accumulator|control valve|oil line|bleed|isolator|control block
  mat | 바닥 매트 · 바닥판 | floor|fußmatte|platform|teppich
  wide | 휀더 넓히기 | extension|verbreiter
  splash | 흙받이 | splash|mudguard|spritz
  uphol | 안쪽 마감 | uphol|polster|trim|molding|zierleiste|console|konsole|cowl
  fender | 뒤휀더 | fender|kotflügel
  support | 조작부 받침 | control support|support
  cover | 덮개 · 마개 | cover|panel|plug|grommet|guard|schutz|stopfen|sealing|verkleid|kanal|channel
  label | 경고 표시 | label
  rops | 안전프레임 | roll-gard|rops
  frame | 캡 프레임 | cab|kabine|reinforce
  = cb-glass
  wiper | 와이퍼 · 워셔 | wiper|wischer|reservoir|behälter|check valve|rückschlag|pump
  lock | 문 손잡이 · 자물쇠 | handle|lock|griff|schloss|latch|contact switch
  door | 문 | door|tür
  front | 앞유리 | windshield|front window|window front|windschutz|frontscheibe
  window | 옆 · 뒤 유리 | window|fenster|glass|scheibe
  roof | 지붕 | roof|headliner|dach
  step | 발판 · 손잡이 | step|trittstufe|stufe|handrail|light|leuchte
  wall | 앞 칸막이 · 카울 | firewall|bulkhead|cowl|control support|bedienungselement|cover|verkleidung|abdeckung
  = cb-roof
  light | 지붕 위 등 | light|leuchte|scheinwerfer
  wire | 배선 · 스위치 | harness|kabelbaum|button|taste
  inner | 안쪽 천장 | headliner|inner|innen|uphol|insul|isolier
  hatch | 지붕 창 | sunroof|hatch
  outer | 바깥 지붕 | roof|dach|canopy|cover|sealant
  = cb-trim
  mat | 바닥 매트 | mat|fußmatte|teppich|floor
  head | 천장 | headliner|dachverkleid
  post | 기둥 마감 | post|säule
  fender | 휀더 안쪽 마감 | fender
  console | 콘솔 · 수납칸 | console|konsole|storage|ablage|compartment|cooling
  elec | 스위치 · 소켓 · 배선 | switch|schalter|socket|steckdose|harness|kabelbaum
  panel | 안쪽 판 · 방음재 | panel|cover|uphol|polster|verkleid|acoust|sound|trim
  = cb-seat
  belt | 안전벨트 | belt|gurt
  air | 에어 스프링 · 콤프레서 | compressor|kompressor|air spring|luftfeder
  susp | 의자 서스펜션 | suspension|damper|dämpfer|boot|balg|compensator|swivel
  arm | 팔걸이 | arm ?rest|armlehne|command arm
  lumbar | 허리 받침 · 책 넣는 칸 | lumbar|literature|bandscheiben|handbuch|storage|ablage
  rail | 레일 · 착석 스위치 | rail|presence|schiene|anwesenheit
  tilt | 기울기 조절 | tilt|neigung
  wire | 배선 · 열선 스위치 | harness|kabelbaum|switch|schalter
  cushion | 방석 · 등받이 | cushion|headrest|polster|kopfstütze|backrest|cover
  guest | 보조석 | instructional|passenger|beifahrer
  label | 표시 | label|decal|aufkleber|indicator|anzeiger
  seat | 의자 | seat|sitz
  base | 의자 받침 | housing|gehäuse|support|träger|holder|halter|shield|mounting|adapter
  = cb-ac
  comp | 콤프레서 | compressor
  cond | 콘덴서 · 드라이어 | condenser|receiver|dryer
  filter | 실내 공기필터 | filter|precleaner|vorreiniger|air cleaner
  sensor | 센서 | sensor
  line | 에어컨 · 히터 관 | lines|leitungen|hoses|drain
  unit | 히터 · 에어컨 유닛 | heat|unit|heizung|air conditioning$|air conditioning system
  ctrl | 온도 조절기 | control|switch|steuer|cable
  louver | 바람 나오는 곳 | louver|distribution|verteilung|luftdüse|air vent
  flow | 바람길 · 송풍기 | circulation|zirkulation|umwälz|intake|einlass|fan|blower
  cup | 컵 · 병 받침 | beverage|bottle|holder|cooler
  = cb-mirror
  mirror | 거울 | mirror|spiegel|telescopic
  radio | 라디오 · 스피커 | radio|speaker|antenn|lautsprecher|stereo
  sun | 햇빛 가리개 | sun|blind|curtain|sonnen
  wiper | 와이퍼 | wiper|wischer|pump
  cup | 컵 받침 · 음료칸 | beverage|bottle|getränke|cooler|lunch
  store | 수납칸 | storage|ablage|field office|manual|hook|console|konsole|holder
  switch | 스위치 · 시동키 | switch|schalter|key|relay|relais|cigar|zigarette|socket|steckdose|harness|kabelbaum|potentiometer|zündschl
  mount | 다는 부품 | attachment|mounting|zubehör|cover|befestigung|decal|abdeckung|nachrüst|symbol|verschluss
  = cb-wash
  valve | 역류방지 밸브 | check valve
  tank | 워셔 통 · 펌프 | reservoir|washer|pump
  wiper | 와이퍼 | wiper|windshield
  mount | 다는 부품 | mounting|attachment|plug
  = cb-decal
  conn | 커넥터 · 소켓 | connector|connection|socket|stecker|steckverb|steckdose|trennstelle|anschluss
  chart | 필터 · 전구 · 퓨즈 표 | overview|übersicht|fuse|relay|relais|sicherung|electronic|elektron
  warn | 경고 표시 | warning|caution|warnung|achtung
  decal | 데칼 · 라벨 | decal|label|aufkleber|controls|kit|ground speed|auxiliary
  = cb-rops
  canopy | 캐노피 | canopy
  rops | 안전프레임 | rops|roll gard|attachment
  = os-pedal
  clutch | 클러치 페달 | clutch|kupplung
  valve | 브레이크 밸브 | valve|ventil
  line | 브레이크 관 | line|leitung
  throttle | 액셀 페달 | throttle|accelerator
  button | 스위치 | button|switch|schalter|drucktaste|differential lock
  pedal | 브레이크 페달 | pedal|bremse
  = os-cons
  clutch | 클러치 페달 부품 | clutch
  accel | 액셀 페달 | accelerator|gaspedal
  key | 시동키 · 이모빌라이저 | starter key|immobil|zündschl|wegfahr
  power | 시거잭 · 전원 | cigar|power outlet|convenience|relay|fuse
  dash | 계기판 | instrument|gauge|performance monitor
  switch | 스위치 | switch|button|horn|schalter|taste|module|symbol
  console | 콘솔 · 수납칸 | console|konsole|storage|cooler
  cowl | 대시 · 카울 | cowl|dash|cover|plug|intake air
  cable | 와이어 받침 | cable|retainer|bracket|holder|attachment
  lever | 레버 | lever|control|bedien
  = os-shift
  alarm | 후진 경보기 | alarm
  pto | P.T.O. 변속 | pto
  unit | 변속 컨트롤러 | control unit|controller|steuereinheit|control module|steuermodul|module|multi-?func|multifunk
  switch | 스위치 · 배선 | switch|button|taste|harness|kabelbaum
  cable | 와이어 | cable|bowden
  lever | 변속 레버 | shift|schalt|lever|grip|speed control|reverser
  console | 콘솔 · 덮개 · 받침 | console|cover|panel|housing|gehäuse|plug|support|träger|mounting|pin|verschl|grommet|holder|parts|attachment
  = os-hyd
  multi | 다기능 레버 | mult?i?[- ]?func|multifunk|joystick
  remote | 바깥 스위치 (리모컨) | remote|fernbed
  rock | 리프트 조작부 | rockshaft|hubwell|sequence|hitch
  hand | 핸드브레이크 레버 | handbrake|handbrems
  cable | 와이어 | cable|seilzug|bowden
  switch | 스위치 · 배선 | switch|button|schalter|taste|harness|kabelbaum|module|steuermodul
  cover | 덮개 · 마개 · 표시 | cover|plug|panel|abdeckung|verschluss|decal|label|aufkleber|verkleid|guard
  creep | 크리퍼 · 변속 레버 | creeper|shifting
  lever | SCV 레버 · 조작부 | control|lever|grip|bedien|steuer|griff
  mount | 다는 부품 | attachment|mounting|zubehör|nachrüst|befestigung|attaching|part|adapter
  = el-ecu
  fuse | 퓨즈 상자 · 릴레이 | fuse|relay|diode|resistor|relais|sicherung
  conn | 커넥터 · 단자 | connect|terminal|terninal|socket|plug|clip|lock/|retainer
  link | JDLink · 원격 진단 | jdlink
  unit | 컨트롤러 | control|steuer
  wire | 배선 | harness|kabelbaum|switch
  hood | 본네트 둘레 | hood|side cover
  mount | 받침 · 덮개 | mounting|cover|bracket
  = el-wire
  alarm | 후진 경보기 · 경음기 | alarm|horn
  fuse | 퓨즈 · 전원 상자 | fuse|load center|power link|relay|sicherung|cut-off
  socket | 소켓 · 전원 | socket|steckdose|outlet|jumper
  recv | 수신기 · 화면 | starfire|display|commandcenter|command center|gauge|instrument
  radar | 레이더 · 센서 | radar|sensor|potentiometer
  engine | 엔진 배선 | engine
  trans | 미션 배선 | transmission|getriebe
  cab | 캡 · 지붕 배선 | (cab|roof|console|platform|dome)\b.*harness|harness.*\((roof|front console)
  wire | 배선 | harness|kabelbaum|cable
  remote | 바깥 스위치 (리모컨) | remote|fernbed
  switch | 스위치 · 컨트롤러 | switch|button|schalter|modul|control unit|steuereinheit|multi function|controller
  mount | 받침 · 덮개 · 마개 | mounting|cover|plug|bracket|channel|attachment|holder|console|connector|hardware|zubehör|befestigung|nachrüst|uphol|verschluss
  = ov
  list | 필터 모아 보기 | filter|serial
`;
let table: Map<string, Rule[]> | null = null;
/** 표는 존디어 도면을 볼 때 처음 푼다 (정규식 500여 개라 화면을 열 때마다 만들지 않는다) */
function rulesOf(group: string): readonly Rule[] {
  if (!table) {
    table = new Map();
    let own: Rule[] = [];
    for (const line of RULES.trim().split("\n")) {
      const text = line.trim();
      if (text.startsWith("= ")) { table.set(text.slice(2), own = []); continue; }
      const [key, name, re] = text.split(" | ");
      own.push({ key, name, re: new RegExp(re, "i") });
    }
  }
  return table.get(group) ?? [];
}
/** 제목으로 가리지 못한 도면이 모이는 곳 (3D 조각은 없다) */
export const JD_REST: JdPart = { key: "rest", name: "그 밖" };
export const jdParts = (group: string): readonly JdPart[] => rulesOf(group);
export const jdPartOf = (group: string | null | undefined, part: string | null | undefined): JdPart | null =>
  (group && part && (part === JD_REST.key ? JD_REST : rulesOf(group).find((p) => p.key === part))) || null;

/** 쪽마다 글자가 없는 책(5200~5500, 스캔본)은 제목이 파일 이름뿐이라 쪽으로 적어 둔다: 이 쪽부터 이 부품 (-는 그 밖) */
const SCANNED: Record<string, string> = {
  PC2332: [
    "39 cover 40 rocker 41 head 44 valve 46 sensor 48 block 60 cam 64 sensor 65 crank 68 piston 72 balancer 74 wheel 75 house 76 pulley 79 - 80 wheel 81 pump 82 belt 86 pump 94 thermo 96 pump 98 thermo 99 pump 102 thermo 105 cover",
    "106 fill 107 sensor 108 plate 113 vent 114 filter 116 cooler 122 stick 124 pump 126 pan 129 - 130 engine 132 gasket 135 all 136 - 138 rad 144 - 145 - 148 line 152 pump 163 - 164 pump 165 line 166 pump 167 line 168 pump 169 line",
    "170 pump 173 hose 175 aid 176 muffler 178 after 182 cleaner 188 muffler 192 foot 193 - 197 batt 198 starter 202 alt 205 - 206 head 207 fuse 212 dash 214 beacon 218 work 222 alarm 223 wire 224 batt 226 cab 228 switch 230 cab",
    "232 switch 234 tail 235 beacon 236 unit 237 comp 238 radio 240 wiper 243 tank 244 - 245 - 249 house 250 clutch 256 pedal 258 shaft 259 - 260 house 262 shift 266 shaft 268 pinion 270 shaft 279 - 280 park 282 ctrl 286 house",
    "288 clutch 290 shaft 292 clutch 294 pedal 296 clutch 298 pump 300 valve 302 shift 303 oil 304 house 306 shift 310 shaft 312 pinion 314 shaft 319 - 320 park 322 house 324 clutch 330 ctrl 332 house 334 shift 338 shaft 340 pinion",
    "342 shaft 348 house 350 gear 352 out 354 shift 356 lever 358 - 359 lever 360 creeper 366 house 368 gear 370 out 371 suction 372 shift 374 gear 379 lock 382 final 384 axle 386 house 390 valve 391 shaft 392 case 394 diff 396 flange",
    "397 joint 398 knuckle 400 - 401 - 403 unit 406 column 410 - 411 cyl 414 pedal 416 disk 417 - 418 lever 422 - 423 - 428 pump 436 filter 438 line 440 line 441 - 442 line 446 - 447 shaft 450 link 452 lever 454 valve 458 valve",
    "460 lever 464 line 466 valve 467 lever 468 line 469 coupler 471 top 472 lower 474 lift 476 quick 477 bar 480 support 482 - 483 - 485 wheel 486 wheel 488 cast 489 case 491 - 492 frame 494 side 498 cowl 504 mat 506 fender 510 cowl",
    "514 weight 518 plug 520 decal 524 - 525 - 529 belt 530 susp 532 belt 534 susp 536 belt 540 rops 542 canopy 550 box 552 frame 554 mat 558 mat 559 - 560 door 564 window 566 lock 567 inner 568 outer 569 flow 570 unit 572 line",
    "573 comp 576 cond 578 line 580 cup 581 mirror 582 box 583 decal 584 -",
  ].join(" "),
};
const pages = new Map<string, Map<number, string>>();
function scanned(no: string) {
  let own = pages.get(no);
  if (!own) {
    pages.set(no, own = new Map());
    const w = SCANNED[no]?.split(" ") ?? [];
    for (let i = 0; i < w.length; i += 2) for (let p = Number(w[i]); p < Number(w[i + 2] ?? Number(w[i]) + 1); p++) own.set(p, w[i + 1]);
  }
  return own;
}

/** 제목에서 자리를 말하는 앞부분: 쪽, 그림 번호, 뒤의 기종, 「W/ …」 「없는 것」 같은 사양을 뗀다. 사양에 다른 부품 이름이 들어 있어 앞부분부터 본다 */
const bare = (title: string) => title.replace(/^p\.\S+\s*/, "").replace(/\s*\([^()]*\)\s*$/, "").replace(/[™®]/g, "");
const core = (title: string) => title.split(/[,\s(]+(?:w\/o?|with|without|mit|ohne|for|für)(?=[\s\d])/i)[0];

type Sheet = Pick<Diagram, "title" | "image_path" | "model_name" | "catalog_edition">;
/** 이 도면이 그 묶음의 어느 부품인가. 모르면 「그 밖」 */
export function jdSheetPart(d: Sheet, group: string): JdPart {
  const own = rulesOf(group), no = jdBookNo(d);
  if (SCANNED[no]) return own.find((p) => p.key === scanned(no).get(sheetPage(d.image_path))) ?? JD_REST;
  const all = bare(d.title), at = (text: string) => own.find((p) => p.re.test(text));
  return at(core(all)) ?? at(all) ?? JD_REST;
}
/** 묶음의 도면을 부품끼리 모은다: 표에 적은 차례대로, 「그 밖」은 맨 뒤 */
export function jdPartSheets<T extends Sheet>(group: string, sheets: readonly T[]): { part: JdPart; sheets: T[] }[] {
  const by = new Map<string, T[]>();
  for (const d of sheets) { const { key } = jdSheetPart(d, group), own = by.get(key); if (own) own.push(d); else by.set(key, [d]); }
  return [...jdParts(group), JD_REST].flatMap((part) => (by.has(part.key) ? [{ part, sheets: by.get(part.key)! }] : []));
}
/** 글자 없는 책의 도면에 붙일 이름 (「크랭크축 · 베어링 65쪽」). 다른 책은 null: 제목이 있다 */
export function jdSheetName(d: Sheet): string | null {
  if (!SCANNED[jdBookNo(d)]) return null;
  const group = jdGroupOf(d), page = sheetPage(d.image_path);
  if (!group || !page) return null;
  const part = jdSheetPart(d, group.key);
  return `${part === JD_REST ? groupOfKey(group.key)!.name : part.name} ${page}쪽`;
}

export type JdPlace<T extends Sheet = Diagram> = {
  section: JdSection | null; group: JdGroup | null; part: JdPart | null;
  /** 이 부위의 묶음들 (부위를 고르기 전에는 없다) */
  groups: { group: JdGroup; sheets: T[] }[];
  /** 이 묶음의 부품들 (묶음을 고르기 전에는 없다) */
  parts: { part: JdPart; sheets: T[] }[];
  /** 묶음까지 골랐을 때만: 볼 도면 */
  sheets: T[] | null;
};
/** 주소에 남긴 자리(sec=ra, ra-diff, ra-diff_gear)를 이 책에서 찾는다. 묶음이 하나뿐인 부위는 바로 도면으로, 이 책에 없는 자리는 한 단계 위로 */
export function jdPlace<T extends Sheet>(board: JdBoard<T>, sec: string | null | undefined): JdPlace<T> {
  const own = board.sections.find((s) => s.section.key === sectionOfKey(sec)?.key);
  if (!own) return { section: null, group: null, part: null, groups: [], parts: [], sheets: null };
  const [group, part] = (sec ?? "").split("_");
  const at = own.groups.find((g) => g.group.key === group) ?? (own.groups.length === 1 ? own.groups[0] : null);
  const parts = at ? jdPartSheets(at.group.key, at.sheets) : [], one = parts.length > 1 ? parts.find((p) => p.part.key === part) : undefined;
  return { section: own.section, group: at?.group ?? null, part: one?.part ?? null, groups: own.groups, parts, sheets: one?.sheets ?? at?.sheets ?? null };
}
/** 도면의 자리를 글로: 「뒤차축 · 브레이크 › 디퍼렌셜 › 링기어」 */
export function jdPlaceText(d: Sheet): string | undefined {
  const g = jdGroupOf(d);
  if (!g) return undefined;
  const part = jdSheetPart(d, g.key);
  return [sectionOfKey(g.key)!.name, g.name, ...(part === JD_REST ? [] : [part.name])].join(" › ");
}
/** 도면의 자리를 주소로: ra-diff_gear (부품을 모르면 묶음까지) */
export function jdSecOf(d: Sheet): string | null {
  const g = jdGroupOf(d);
  if (!g) return null;
  const part = jdSheetPart(d, g.key);
  return part === JD_REST ? g.key : `${g.key}_${part.key}`;
}
