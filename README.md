# dlrjs — PoE2 화폐 시세 정적 웹앱 (PWA)

PoE2 화폐 교환소(Conquerors of Wraeclast) 시간별 시세를 정적 JSON으로 보관하고, 브라우저에서
PC·모바일 반응형 차트와 우상향 랭킹으로 보여 주는 사이트입니다. GitHub Pages에서 그대로 동작합니다.

- 페이지: `index.html` · `app.js` · `ranking.js` · `style.css` · `manifest.json` · `sw.js`
- 데이터: `data/meta.json` · `data/items.json` · `data/ranking/{1,3,7,0}.json` · `data/series/{sid}.json` · `data/holdings.json`
- 수집: `scripts/sync_prices.py` (Python 3 표준 라이브러리만) · `scripts/dict.json` (728종 사전)
- 자동 갱신: `.github/workflows/update.yml` (매시간 `17 * * * *`, `workflow_dispatch`)

## 캐시·새로고침

- GitHub Pages는 `cache-control: max-age=600`으로 응답하므로, 페이지는 데이터 요청을 항상 `fetch(url, {cache:'no-store'})`로 보내고
  주소에 버전표를 붙입니다: `series/*.json`·`ranking/*.json`·`holdings.json`은 `?v=<meta.updatedAtTs>`, `meta.json`·`items.json`은 `?t=<요청시각>`.
- `sw.js`는 앱 셸(`dlrjs-shell-v2`)과 `/data/` 모두 네트워크 우선이고, 오프라인일 때만 캐시로 떨어집니다. `/data/`는 `no-store`로 받고 쿼리 없는 경로 이름으로 저장하며,
  셸은 HTTP 캐시를 재검증(`no-cache`)해 새 배포를 다음 접속에 바로 반영합니다(내비게이션 요청은 그대로 요청). 새 셸 버전이 활성화되면 이전 v1 캐시는 지워집니다.
- 헤더의 `↻` 버튼은 메모리 캐시(`rankCache`·`seriesCache`)를 비우고 `meta.json`·`holdings.json`·현재 랭킹/보유 화면·열린 차트를 다시 불러옵니다.
- `data/holdings.json`은 사람이 직접 관리하는 파일입니다. `scripts/sync_prices.py`는 이 파일을 쓰거나 지우지 않습니다(시리즈 폴더만 정리).

## 데이터

- 원천: GGG 공식 시간별 화폐 교환 다이제스트 `https://web.poecdn.com/api/currency-exchange/poe2/{unix_hour}`
- 순차 요청(요청 간 0.35초), 429는 `Retry-After`/지수 백오프, 404는 빈 시간대로 기록
- 보관: 최근 336시간(14일) 롤링. `data/series/{sid}.json` 한 파일이 한 품목의 시계열이며,
  `meta.json`의 `hours` 목록으로 이미 받은 시간대를 건너뛰는 증분 수집을 합니다.
- 랭킹 계산은 `price_chart.py`의 `compute_ranking`과 같은 식을 수집 스크립트에서 미리 계산해 두고,
  브라우저(`ranking.js`)는 필터·정렬·개수 제한만 적용합니다.

## 직접 실행

```bash
python3 scripts/sync_prices.py            # 새 시간대만 증분 수집 + 파생 JSON 재생성
python3 scripts/sync_prices.py --rebuild  # 네트워크 없이 파생 JSON만 재생성
python3 -m http.server 8000               # 로컬에서 페이지 확인 → http://localhost:8000/
```

## 화면

- 카테고리 탭: `전체` + 거래소 공식 15개 카테고리(누르면 해당 카테고리 전량 표시)
- 검색 자동완성, `품목 선택` 드롭다운, 즐겨찾기(localStorage)
- DIV/CH 듀얼 축 차트, 기간(24시간·3일·7일·14일·보관 전체·직접 지정), 환율 오버레이·저가/고가 점선·24시간 이동평균
- 우상향 랭킹: 기간·최소 거래량·동반 상승·눌림목·72h 눌림 기준(DIV/CH)·7개 정렬
- 모바일(≤768px): 가로 스크롤 카테고리 탭, 카드형 랭킹(탭하면 차트로 이동), 터치 시 하단 고정 수치 바
- PWA: 홈 화면에 추가 (manifest + service worker)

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
- `status`가 `sold`가 아닌 항목만 집계·표시합니다.
- 화면: 카테고리 탭 맨 앞 `💼 보유 (N)` 탭 → 반응형 카드(매수·현재가·평가손익·목표·달성률) → 카드를 누르면 차트가 열리고
  차트 위 보유 정보 바와 함께 **매수(금색 점선)·목표(청록 점선) 가로 안내선**을 그 축(DIV 또는 CH)에 맞춰 표시합니다.
  값이 화면 밖으로 너무 멀면 축을 늘리지 않고 위/아래 가장자리 표찰(`↑ 목표 36D`)로만 알립니다.
- 평가손익은 시간당 평균 시세 기준 추정치입니다. 실시간 호가창 체결가와 왕복 골드 수수료는 별도이며, 교차 통화 환산은 `meta.rateCh`(1D→CH)를 씁니다.

※ 비공식 팬 도구입니다. Grinding Gear Games와 제휴·승인 관계가 없습니다.
