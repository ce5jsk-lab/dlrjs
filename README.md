# dlrjs — PoE2 화폐 시세 정적 웹앱 (PWA)

PoE2 화폐 교환소(Conquerors of Wraeclast) 시간별 시세를 정적 JSON으로 보관하고, 브라우저에서
PC·모바일 반응형 차트와 우상향 랭킹으로 보여 주는 사이트입니다. GitHub Pages에서 그대로 동작합니다.

- 페이지: `index.html` · `app.js` · `ranking.js` · `style.css` · `manifest.json` · `sw.js`
- 데이터: `data/meta.json` · `data/items.json` · `data/ranking/{1,3,7,0}.json` · `data/series/{sid}.json`
- 수집: `scripts/sync_prices.py` (Python 3 표준 라이브러리만) · `scripts/dict.json` (728종 사전)
- 자동 갱신: `.github/workflows/update.yml` (매시간 `17 * * * *`, `workflow_dispatch`)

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

※ 비공식 팬 도구입니다. Grinding Gear Games와 제휴·승인 관계가 없습니다.
