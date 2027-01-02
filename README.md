# dlrjs — PoE2 화폐 시세 정적 웹앱 (PWA)

PoE2 화폐 교환소(Conquerors of Wraeclast) 시간별 시세를 정적 JSON으로 보관하고, 브라우저에서
PC·모바일 반응형 차트와 우상향 랭킹으로 보여 주는 사이트입니다. GitHub Pages에서 그대로 동작합니다.

- 페이지: `index.html` · `app.js` · `ranking.js` · `waystone.js` · `style.css` · `manifest.json` · `sw.js`
- 데이터: `data/meta.json` · `data/items.json` · `data/ranking/{1,3,7,0}.json` · `data/series/{sid}.json` · `data/holdings.json`
- 수집: `scripts/sync_prices.py` (Python 3 표준 라이브러리만) · `scripts/dict.json` (728종 사전)
- 자동 갱신: `.github/workflows/update.yml` (매시간 `17 * * * *`, `workflow_dispatch`)

## 캐시·새로고침

- GitHub Pages는 `cache-control: max-age=600`으로 응답하므로, 페이지는 데이터 요청을 항상 `fetch(url, {cache:'no-store'})`로 보내고
  주소에 버전표를 붙입니다: `series/*.json`·`ranking/*.json`·`holdings.json`은 `?v=<meta.updatedAtTs>`, `meta.json`·`items.json`은 `?t=<요청시각>`.
- `sw.js`는 앱 셸(`dlrjs-shell-v12`)과 `/data/` 모두 네트워크 우선이고, 오프라인일 때만 캐시로 떨어집니다. `/data/`는 `no-store`로 받고 쿼리 없는 경로 이름으로 저장하며,
  셸은 HTTP 캐시를 재검증(`no-cache`)해 새 배포를 다음 접속에 바로 반영합니다(내비게이션 요청은 그대로 요청). 새 셸 버전이 활성화되면 이전 셸·데이터 캐시는 지워집니다.
- 헤더의 `↻` 버튼은 메모리 캐시(`rankCache`·`seriesCache`)를 비우고 `meta.json`·`holdings.json`·현재 랭킹/보유 화면·열린 차트를 다시 불러옵니다.
- 헤더의 `⚡` 버튼(즉시 수집)은 아래 `⚡ 즉시 수집` 절을 참고하세요.
- `data/holdings.json`은 사람이 직접 관리하는 파일입니다. `scripts/sync_prices.py`는 이 파일을 쓰거나 지우지 않습니다(시리즈 폴더만 정리).

## 데이터

- 원천: GGG 공식 시간별 화폐 교환 다이제스트 `https://web.poecdn.com/api/currency-exchange/poe2/{unix_hour}`
- 순차 요청(요청 간 0.35초), 429는 `Retry-After`/지수 백오프, 404는 빈 시간대로 기록
- 보관: 최근 336시간(14일) 롤링. `data/series/{sid}.json` 한 파일이 한 품목의 시계열이며,
  `meta.json`의 `hours` 목록으로 이미 받은 시간대를 건너뛰는 증분 수집을 합니다.
- **빈 커밋 방지**: 새 시간대를 하나도 못 받았고(`stats["ok"] == 0`) 롤링 윈도우로 빠진 행·시간대 항목도 없으면 `write_series()`/`rebuild()`를 건너뛰고 조기 종료합니다(`--rebuild` 제외). `rebuild()`가 매번 `meta.json`의 `updatedAt`을 현재 시각으로 바꾸기 때문에, 이 가드가 없으면 데이터가 그대로여도 트리거마다 빈 커밋+Pages 재배포가 생깁니다. 그래서 트리거 간격을 5~15분으로 좁혀도 실제 커밋은 새 시간대가 올라오거나 윈도우를 벗어난 시계열이 있을 때만 생깁니다.
- 랭킹 계산은 `price_chart.py`의 `compute_ranking`과 같은 식을 수집 스크립트에서 미리 계산해 두고,
  브라우저(`ranking.js`)는 필터·정렬·개수 제한만 적용합니다.
- 랭킹 테이블의 `CH→DIV 괴리(%)` = `(현재 DIV × 1D→CH 환율 − 현재 CH) ÷ 현재 CH × 100`, `1만G당` = `개당 차익(CH) ÷ 골드 수수료 × 10,000`이며 셀 아래 작은 글씨는 개당 차익(CH)입니다(기존 `점수` 컬럼 대체, 기본 정렬 = 괴리 높은 순). `⚡ 스캘핑 필터`는 CH 평균가 ≥ 0.3카 · 시간당 거래량 환산 CH ≥ 500 · DIV ≥ 40만 남깁니다 — `data/ranking/*.json`에는 직전 1시간 거래량 컬럼이 없어 `volChPerDay`·`volDPerDay`(기간 일평균)를 24로 나눈 시간당 환산값을 씁니다.
- 랭킹 테이블의 `현재 DIV`·`현재 CH`·`현재 EX`·`수수료(골드)`·`CH→DIV 괴리`·`1만G당`은 머리글을 다시 누르면 오름차순(▲)/내림차순(▼)이 토글되고, 값이 없는 항목(null·NaN·—)은 어느 방향에서도 맨 아래에 표시됩니다. `현재 EX`는 별도 엑잘 시세 필드를 새로 만들지 않고 기존 데이터로 환산합니다: 같은 랭킹 파일의 엑잘티드 오브(`CurrencyAddModToRare`) 행 마지막 `lastDiv`(1 EX의 DIV 시세)로 `현재 DIV ÷ lastDiv`, DIV 시세가 없는 품목은 `lastCh`(1 EX의 CH 시세)로 `현재 CH ÷ lastCh`을 씁니다.

## 직접 실행

```bash
python3 scripts/sync_prices.py            # 새 시간대만 증분 수집 + 파생 JSON 재생성
python3 scripts/sync_prices.py --rebuild  # 네트워크 없이 파생 JSON만 재생성
python3 -m http.server 8000               # 로컬에서 페이지 확인 → http://localhost:8000/
```

## ⚡ 즉시 수집 (Apps Script 웹앱 트리거)

헤더 `↻` 옆의 `⚡` 버튼은 Apps Script 웹앱을 불러 GitHub Actions `update.yml`의 `workflow_dispatch`를 즉시 깨웁니다.

- **보안**: 웹앱 URL과 비밀키(`TRIGGER_KEY`)는 공개 저장소·코드·커밋·JSON 어디에도 넣지 않습니다. 브라우저 `localStorage`(`dlrjs.collect.url`, `dlrjs.collect.key`)에만 기기별 1회 저장되고, 설정 모달의 “이 기기에만 저장, 공개 저장소에 안 올라감” 안내대로 서버로 전송되지 않습니다.
- **설정**: 미설정 상태에서 `⚡`를 누르면 설정 모달이 열립니다(웹앱 URL·비밀키 `type="password"` 입력, 저장·삭제·⚙ 재설정). 헤더 `⚙`로도 언제든 다시 열 수 있습니다. URL은 `https://script.google.com/...` 형식만 허용합니다.
- **동작**: 설정 후 `⚡`를 누르면 호출 전 `meta.json`의 `updatedAtTs`를 기준값으로 읽고, 웹앱을 호출한 뒤 30초부터 최대 2분까지 5초 간격으로 `meta.json?t=…`의 `updatedAtTs`가 바뀌는지 폴링합니다. 바뀌면 자동으로 `refreshAll()`(↻ 새로고침과 동일)하고, 2분 안에 안 바뀌면 “이미 최신 데이터예요”를 표시합니다.
  - 진행 배너: `⚡ 수집 요청 보냄… 약 45초 뒤 자동 새로고침` → 성공/쿨타임/오류/최신 안내.
  - 연타 방지: 클라이언트 60초 잠금(`dlrjs.collect.last`) + Apps Script `CacheService` 3분(180초) 쿨타임.
- **CORS**: Apps Script `ContentService`는 `script.googleusercontent.com`으로 302 리다이렉트하며 브라우저 CORS 응답 헤더를 보장하지 않습니다. 그래서 ① 일반 `fetch`(`redirect:'follow'`)로 JSON 응답(`ok`/`cooldown`/`unauthorized`)을 먼저 읽어 보고, ② CORS로 읽지 못하면 `mode:'no-cors'`(opaque)로 한 번 더 보냅니다. opaque 응답은 본문을 읽을 수 없어 **실제 반영 여부는 `meta.json` 폴링으로만 확인**합니다(한계).

### Apps Script 코드 (`Code.gs`)

기존 `triggerDlrjs()`(시간 기반 트리거)는 그대로 두고, 아래 상수와 `doGet(e)`만 추가합니다. `GH_TOKEN`은 이미 Script Properties에 저장해 둔 Fine-grained PAT(`Actions: Read and write`)를 그대로 씁니다.

```javascript
// 공개 저장소에 커밋 금지! 본인만 아는 값으로 바꾸세요 (예: 32자리 랜덤 문자열).
const TRIGGER_KEY = 'PUT_YOUR_TRIGGER_KEY_HERE';

/** ⚡ 즉시 수집 웹앱 엔드포인트 (GET ?key=...) */
function doGet(e) {
  const params = (e && e.parameter) || {};
  const json = (obj) => ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);

  if (!TRIGGER_KEY || TRIGGER_KEY === 'PUT_YOUR_TRIGGER_KEY_HERE' || params.key !== TRIGGER_KEY) {
    return json({ ok: false, error: 'unauthorized' });
  }

  const cache = CacheService.getScriptCache();
  const lockKey = 'dlrjs_trigger_cooldown';
  if (cache.get(lockKey)) {
    return json({ ok: false, error: 'cooldown', retryAfterSec: 180 });
  }
  cache.put(lockKey, '1', 180); // 3분 쿨타임

  try {
    const token = PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
    if (!token) throw new Error('GH_TOKEN missing');
    const url = 'https://api.github.com/repos/ce5jsk-lab/dlrjs/actions/workflows/update.yml/dispatches';
    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true,
      payload: JSON.stringify({ ref: 'main' })
    });
    const code = res.getResponseCode();
    if (code !== 204) {
      cache.remove(lockKey); // 실패했으면 쿨타임 해제
      return json({ ok: false, error: 'dispatch_failed', status: code });
    }
    return json({ ok: true, queued: true, cooldownSec: 180, requestedAt: new Date().toISOString() });
  } catch (err) {
    cache.remove(lockKey);
    return json({ ok: false, error: 'exception', message: String(err) });
  }
}
```

### 배포 4줄 절차

1. Apps Script 프로젝트에 위 코드를 붙여넣고 `TRIGGER_KEY`를 본인만의 값으로 바꾼 뒤 저장합니다.
2. **배포 → 새 배포 → 유형 선택(웹 앱)**.
3. 설명 입력 · **실행 사용자: 나** · **액세스: 모든 사용자** → 배포.
4. 나온 웹 앱 URL(`…/exec`)을 복사해 사이트 헤더 **⚙**(또는 ⚡ 미설정 클릭) 설정 모달에 **URL + TRIGGER_KEY**를 넣고 저장합니다.

주의: 액세스를 “모든 사용자”로 하지 않으면 Google 로그인 HTML 페이지가 돌아와 ②의 JSON 판별에서 HTML 오류로 안내됩니다. 비밀키는 URL 쿼리(`?key=…`)로 전달되므로 Google·브라우저 기록에 남을 수 있습니다(공개 저장소엔 남지 않음).

## 테스트

```bash
python3 -m unittest discover -s tests -p 'test_*.py' -v   # sync_prices.py 빈 커밋 방지 + 정적 자산 검사 (stdlib)
node --test tests/*.test.js                               # ⚡ 즉시 수집 UI + 🗺️ 경로석 정규식/판별기 + 🧭 지도 특성 추천 단위 테스트 (Node 20+, 내장 test runner)
sh tests/run_tests.sh                                     # 둘 다 실행 (node 없으면 JS만 건너뜀)
```

## 화면

- 카테고리 탭: `전체` + 거래소 공식 15개 카테고리(누르면 해당 카테고리 전량 표시)
- 검색 자동완성, `품목 선택` 드롭다운, 즐겨찾기(localStorage)
- DIV/CH 듀얼 축 차트, 기간(24시간·3일·7일·14일·보관 전체·직접 지정), 환율 오버레이·저가/고가 점선·24시간 이동평균
- 우상향 랭킹: 기간·최소 거래량·동반 상승·눌림목·⚡ 스캘핑 필터·72h 눌림 기준(DIV/CH)·12개 정렬(현재 EX·현재 DIV·현재 CH·수수료(골드)·CH→DIV 괴리·1만G당 효율은 오름·내림 토글)
- 모바일(≤768px): 가로 스크롤 카테고리 탭, 카드형 랭킹(탭하면 차트로 이동), 터치 시 하단 고정 수치 바
- PWA: 홈 화면에 추가 (manifest + service worker)
- ⚡ 즉시 수집: 설정 모달(localStorage 전용) → Apps Script 웹앱 호출 → `meta.json` 폴링 → 자동 새로고침

## 🗺️ 경로석 (waystone.js)

상위 탭 **🗺️ 경로석**에서 세 가지를 씁니다. 순수 로직은 `waystone.js`(브라우저 `window.Waystone` + Node `module.exports`)에 분리되어 `tests/waystone.test.js`·`tests/map_guide.test.js`로 단위 테스트합니다.

1. **🧭 지도 특성 → 추천 세팅** — 인게임 아틀라스 지도 노드 설명을 그대로 붙여넣으면(빠른 예시 5개) 규칙 기반 파서(`analyzeMapGuide`)가 특성을 **복수 동시에** 감지해 **태그 배지 · 추천 경로석(등급·모드 수·우선/피할 옵션) · 추천 서판 3장(정석+대체) · 주의·핵심 팁**을 보여 줍니다.
   - 감지: 정화됨(`정화된 몬스터 무리` 20~30무리) · `유폐된 광분` · 아이템 희귀도 · 골드 · 경험치 증감 · 금고 · 성채 · 타락 · 고유 지도 `분열된 호수`(`조각난 거울 포함` → 태그 `분열된 호수`·`조각난 거울`, 아틀라스 `바스러진 질문`) · `희귀 몬스터가 복제됨`(태그 `희귀 복제`) · `희귀 몬스터 N% 증가`(태그 `희귀 몬스터 +N%`, 100% 이상은 `특급 희귀도 맵`) · 의식 · 균열 · 탐험 · 환영 · 아즈메리 혼백 · 성소. 미인식 문구·일반 지도는 오류 없이 기본 권장(`T15 · 0카 일반맵은 직접 돌기, 4카+ 경로석은 판매 또는 성채/정화용 보관`).
   - **poe2db.tw/kr 1.0 사전 매칭(`data/map_mods.json`)**: `poe2db.tw/kr`의 `Waystones`(EndGame Maps 고유 지도 · Map Legends) / `Conquerors_of_Wraeclast`(지도 콘텐츠) / `Cleansed`(Cleansed 속성 부여) / `Hideout`에서 직접 수집한 178개 항목(지도 전설 94 · 지도 콘텐츠 46 · 고유 지도 26 · 정화됨 11 · 은신처 1)을 정식 이름·카테고리·효과·태그로 대조합니다. `비전 떼`·`활력 넘치는 군대`·`심화 교육`·`전투들`·`추가적인 기법`·`불멸의 조각`·`분열된 호수`·`때묻지 않은 낙원` 등을 이름 또는 효과 문구로 매칭해 `📖 poe2db 1.0 사전 매칭` 블록에 보여 줍니다(사전 로드 실패 시에도 패턴 분석만으로 동작).
   - **범용 효과 패턴**: 사전 이름 없이 효과만으로도 감지 — `모든 몬스터가 마법 이상으로 등장`(태그 `전원 마법+`, 아틀라스 `영겁의 오염` 시너지) · `몬스터 레벨 +N` · `몬스터가 주는 경험치 N% 증가`/`경험치 획득 N% 증가`(태그 `경험치 +N%`, 레벨업 꿀맵) · `희귀 몬스터가 무작위 속성 N개 추가 보유`(태그 `희귀 속성 +N`) · `모든 희귀 몬스터가 복제됨`/`희귀 몬스터 N마리가 복제됨`(태그 `희귀 복제`) · `무한히 부활할 수 있음`(태그 `무한 부활`, 고위험 8모드 가능) · `몬스터가 장비 대신 다른 아이템을 떨어뜨림`(태그 `장비 외 드롭`) · `은신처가 등장`(태그 `은신처`, 전멸 시 개인 은신처 해금) · `정화의 오벨리스크` · `커져가는 탐욕` · `무작위 경로석 속성 +N`.
   - PoE2 1.0 정식 표기만 사용: `땅 치유하기`, `정화된 자의 선물` → `소환의 원`(성소 / 아즈메리 혼백 중 택1), `심연 서판`(희귀 몬스터 수 25~35%↑ · 몬스터 희귀도 15~20%↑), `연구자`·`화려한`·`보석 상인`·`지도제작자` 금고(`연금술 → 엑잘`), `경로석 출현 확률 135%+`(성채), `적의 보물`·`공생하는 금고들` 등.
2. **창고 검색 정규식 생성기** — 등급(15+16·15·16·전체) + 가치 프리셋(1카+~100카+) 또는 커스텀 옵션 빌더(5대 보상 체크박스 + 최소 %, AND/OR) + `위험 옵션 제외`(`!용어` 부정 검색) → PoE2 창고 검색창에 붙여넣을 정규식과 길이(200자 초과 경고) 표시, `📋 복사`.
   - `5카+`(15등급)는 POE2WAY 실측 5카 원문과 문자 단위 동일, `1·3·4카+`는 실측 기반 초안, `10카+` 이상은 외삽 추정입니다.
   - **실측 조건표(고유 72개)**: POE2WAY 1~5카 실측 테이블의 중복 제거 조건 전체를 `MEASURED_RULES`에 등록. 접기/펼치기 표에서 `전체 / 하한 10카+ / 보통 40카+ / 2옵션 / 3옵션+` 필터와 규칙별 원클릭 정규식 복사.
3. **내 경로석 가치 판별기** — 인게임 `Ctrl+C` / `Ctrl+Alt+C` 복사본을 붙여넣으면(여러 장 연속 가능) 이름·등급·몬스터/아이템 레벨·부활·타락, 5대 보상 수치, 위험(🔴)/주의(🟡) 옵션을 파싱하고 실측 조건표에 대조해 **`하한(90% 이상): X카부터 · 보통(중간가): Y카`** 배지와 매칭 규칙 상위 5개·근거·아쉬운 점을 보여 줍니다. 어디에도 해당하지 않으면 `1카 미만 (자사용)`.
   - 거래소 실시간 최저가 API가 아니라 실측 표 기반 **추정치**이며, 위험 옵션 제외 토글·창고 글자 수 제한은 실제 인게임에서 확인이 필요합니다.

## 보유 종목 (`data/holdings.json`)

공개 저장소에 그대로 올려 두고 누구나 읽을 수 있는 형식입니다. 항목 하나는 다음과 같습니다.

```json
{
  "id": "jerry-3r-vorana", "owner": "제리", "round": "3R",
  "sid": "SupportGemVoranasSiege", "marketId": "Metadata/Items/Gem/SupportGemVoranasSiege", "name": "보라나의 공성",
  "qty": 1, "buyCurrency": "DIV", "buyUnit": 32, "buyNote": "1개 ← 32D (12-31 14:44 등록)",
  "targetCurrency": "DIV", "targetUnit": 36, "targetNote": "36D 매도 대기 (+4D 목표)",
  "status": "holding", "openedAt": "2026-12-31T14:44:00+09:00"
}
```

- `sid`는 `data/series/<sid>.json` 파일 이름(마지막 경로 조각)과 같아야 합니다. `marketId`는 품목의 전체 경로입니다.
- `buyUnit`/`targetUnit`은 한 개당 가격이며 `buyCurrency`/`targetCurrency`(`DIV` 또는 `CH`) 기준입니다. 실체결가를 모르면 `null`로 두고 `buyNote`에 근거를 적습니다(화면에 "미확인"으로 표시).
- `status`가 `sold`가 아닌 항목만 집계·표시합니다. `sold`로 바꾼 항목은 보유 탭에서 빠지며, `sellCurrency`·`sellUnit`·`sellNote`·`closedAt`에 익절 체결 내용을 기록해 둘 수 있습니다(현재 화면에는 표시되지 않음).
- 화면: 카테고리 탭 맨 앞 `💼 보유 (N)` 탭 → 반응형 카드(매수·현재가·평가손익·목표·달성률) → 카드를 누르면 차트가 열리고
  차트 위 보유 정보 바와 함께 **매수(금색 점선)·목표(청록 점선) 가로 안내선**을 그 축(DIV 또는 CH)에 맞춰 표시합니다.
  값이 화면 밖으로 너무 멀면 축을 늘리지 않고 위/아래 가장자리 표찰(`↑ 목표 36D`)로만 알립니다.
- 평가손익은 시간당 평균 시세 기준 추정치입니다. 실시간 호가창 체결가와 왕복 골드 수수료는 별도이며, 교차 통화 환산은 `meta.rateCh`(1D→CH)를 씁니다.

### 🏆 역대 전적 (`records[]`)

`data/holdings.json` 최상위 `records` 배열은 끝난 판(`sold`·완판·실착 전환 등)의 실측 전적을 기록합니다. `items[]`와 별개이며 보유 목록에는 영향이 없습니다.

```json
{
  "id": "rec-1r-jerry-astrid", "round": "1R", "owner": "제리", "name": "아스트리드의 창의성", "date": "12-31",
  "buy": "267CH", "sell": "19D", "pnl": "+44.4CH", "pct": "+16.6%", "gold": "30,200G",
  "result": "완료", "trophy": null, "tone": "up", "note": "1D→CH 당시 환율 기준"
}
```

- `tone`: `up`이면 흑자(초록), `convert`면 실착 전환(회색·노랑)로 표시합니다. `pnl`·`pct`가 없으면 `— (매매 제외)`로 보입니다.
- `trophy`: 우승·완판 표식(`🏆 3관왕`, `🏆 승`, `🏆 완판`). `result`와 같으면 한 번만 표시합니다.
- 화면: `💼 보유` 탭의 보유 카드 바로 아래 `🏆 역대 전적` 섹션 — 상단 한 줄 요약(`완료 N건` + 제리·톰·승권별 건수·🏆 수)과 작은 카드 목록(라운드·주인·품목명·매수→매도·손익/수익률·결과·골드·메모).
- 모든 손익·환산은 해당 시점의 `1D→CH` 환율 기준이며, `recordsNote`에 공통 안내를 적습니다.

※ 비공식 팬 도구입니다. Grinding Gear Games와 제휴·승인 관계가 없습니다.
