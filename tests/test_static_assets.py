"""tests/test_static_assets.py — 정적 자산 회귀·보안 검사 (stdlib unittest만 사용).

- ⚡ 즉시 수집 UI 요소(버튼·모달·비밀번호 입력·안내 문구)와 기존 ↻ 버튼이 index.html에 있는지
- 🗺️ 경로석 탭(지도 특성 추천 + 정규식 생성기 + 가치 판별기) 요소와 waystone.js 연동이 있는지
- sw.js 캐시 버전이 v12으로 올라갔는지(이전 v11·v10·v9·v8·v7·v6·v5·v4·v3·v2 삭제)
- poe2db.tw/kr 1.0 지도 속성 사전(data/map_mods.json) 구조와 앱 연동(map_mods.json fetch·mgDict·사전 매칭 렌더)
- 시세·랭킹 테이블의 현재 DIV·현재 CH·현재 EX·수수료(골드) 정렬 헤더와 현재 EX 컬럼
- 랭킹 테이블의 점수 컬럼이 CH→DIV 괴리(%)·1만G당 효율로 교체되고 ⚡ 스캘핑 필터가 붙었는지
- 공개 저장소에 비밀키·토큰·Apps Script 배포 ID가 섞여 있지 않은지
- 기존 기능(data/holdings.json, update.yml, ranking.js/app.js 로드)을 건드리지 않았는지
실행: python3 -m unittest discover -s tests -p 'test_*.py' -v
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class StaticAssetsTest(unittest.TestCase):
    def test_header_has_refresh_collect_and_settings(self):
        html = read("index.html")
        # 기존 ↻ 새로고침 버튼 그대로
        self.assertRegex(html, r'<button id="syncRefresh"[^>]*>↻</button>')
        # ⚡ 즉시 수집 버튼이 ↻ 바로 옆에 있다
        i_ref = html.index('id="syncRefresh"')
        i_col = html.index('id="syncCollect"')
        self.assertGreater(i_col, i_ref)
        self.assertLess(i_col - i_ref, 400, "⚡ 버튼은 ↻ 버튼 옆에 있어야 한다")
        self.assertRegex(html[i_col:i_col + 300], r">⚡</button>")
        # 헤더 ⚙ + 진행 배너
        self.assertIn('id="collectCfg"', html)
        self.assertIn('id="collectBanner"', html)

    def test_settings_modal_contents(self):
        html = read("index.html")
        for needle in [
            'id="collectModal"', 'id="collectModalTitle"',
            'id="collectUrl"', 'id="collectKey"', 'type="password"',
            'id="collectSave"', 'id="collectDelete"', 'id="collectReset"', 'id="collectClose"',
            "⚙ 재설정", "이 기기에만 저장, 공개 저장소에 안 올라감",
        ]:
            self.assertIn(needle, html, "설정 모달에 %s 가 있어야 한다" % needle)
        # URL 입력은 비밀번호가 아니라 URL 타입, 키는 반드시 password 타입
        self.assertRegex(html, r'<input id="collectUrl"[^>]*type="url"')
        self.assertRegex(html, r'<input id="collectKey"[^>]*type="password"')

    def test_collect_texts_and_security_principles(self):
        js = read("app.js")
        # 요구된 문구들
        self.assertIn("수집 요청 보냄… 약 45초 뒤 자동 새로고침", js)
        self.assertIn("이미 최신 데이터예요", js)
        # localStorage 전용 (기기별 1회 설정) — URL/키 저장 키
        self.assertIn("dlrjs.collect.url", js)
        self.assertIn("dlrjs.collect.key", js)
        self.assertIn("localStorage", js)
        # 60초 클라이언트 잠금 · 30초부터 · 최대 2분 폴링 상수
        self.assertRegex(js, r"COLLECT_LOCK_MS\s*=\s*60000\b")
        self.assertRegex(js, r"COLLECT_POLL_START_MS\s*=\s*30000\b")
        self.assertRegex(js, r"COLLECT_POLL_MAX_MS\s*=\s*120000\b")
        # CORS 폴백: 일반 fetch → no-cors → meta.json 폴링
        self.assertIn("no-cors", js)
        self.assertIn("updatedAtTs", js)
        # Apps Script 외 호스트로 키가 나가지 않게 URL 검증
        self.assertIn("script.google.com", js)
        self.assertIn("isValidCollectUrl", js)
        # 코드에 실제 웹앱 배포 URL(…/macros/s/<배포ID>)을 하드코딩하지 않는다 (안내 문구의 …/exec 예시는 허용)
        self.assertIsNone(re.search(r"script\.google\.com/macros/s/[A-Za-z0-9_-]{8,}", js))

    def test_sw_cache_version_bumped_to_v12(self):
        sw = read("sw.js")
        self.assertIn("dlrjs-shell-v12", sw)
        self.assertIn("dlrjs-data-v12", sw)
        for old in ("v11", "v10", "v9", "v8", "v7", "v6", "v5", "v4", "v3", "v2"):
            self.assertNotIn("dlrjs-shell-" + old, sw)
            self.assertNotIn("dlrjs-data-" + old, sw)
        # 🗺️ 경로석 모듈도 앱 셸 캐시 목록에 포함
        self.assertIn("'./waystone.js'", sw)
        # 🧭 지도 속성 사전도 정적 자산으로 캐시 목록에 포함
        self.assertIn("'./data/map_mods.json'", sw)

    def test_rank_table_sortable_columns_incl_ex_and_fee(self):
        """현재 DIV·현재 CH·현재 EX·수수료(골드) 헤더가 정렬 가능(data-sort)하고, EX 컬럼이 추가됐는지."""
        html = read("index.html")
        for key in ["lastDiv", "lastCh", "lastEx", "fee"]:
            self.assertRegex(html, r'<th[^>]*class="num"[^>]*data-sort="%s"' % key,
                             "%s 헤더에 data-sort가 있어야 한다" % key)
        # 헤더 순서: 현재 DIV → 현재 CH → 현재 EX
        i_div = html.index('data-sort="lastDiv"')
        i_ch = html.index('data-sort="lastCh"')
        i_ex = html.index('data-sort="lastEx"')
        self.assertLess(i_div, i_ch)
        self.assertLess(i_ch, i_ex)
        self.assertIn("현재 EX", html)
        # 기존 정렬 헤더 유지 + 점수 헤더는 CH→DIV 괴리·1만G당으로 교체
        for key in ["div_chg", "ch_chg", "r2", "mdd", "pb72", "vol", "gapPct", "goldEff"]:
            self.assertIn('data-sort="%s"' % key, html)
        self.assertNotIn('data-sort="score"', html)
        self.assertIn("CH→DIV 괴리", html)
        self.assertIn("1만G당", html)
        # 모바일 정렬 드롭다운에도 새 기준 + 방향 토글 버튼 (점수 옵션은 제거)
        for key in ["lastEx", "lastDiv", "lastCh", "fee", "gapPct", "goldEff"]:
            self.assertIn('<option value="%s">' % key, html)
        self.assertNotIn('<option value="score">', html)
        self.assertIn('id="sortDir"', html)
        # ⚡ 스캘핑 필터 체크박스 (기본 해제 = 전체 표시)
        self.assertRegex(html, r'<input type="checkbox" id="rkScalp">')
        self.assertIn("스캘핑 필터", html)
        self.assertNotIn('id="rkScalp" checked', html)
        # 화살표(▲/▼) 방향 표시: 활성 헤더의 data-dir로 전환
        css = read("style.css")
        self.assertIn('#rankTable th.active::after', css)
        self.assertIn('#rankTable th.active[data-dir="asc"]::after', css)
        # ranking.js: 양방향 정렬 대상과 EX 환산 기준 + CH→DIV 괴리/1만G당 순수 함수
        js = read("ranking.js")
        for needle in ["TOGGLE_SORTS", "'lastEx'", "'lastDiv'", "'lastCh'", "'fee'",
                       "CurrencyAddModToRare", "exPrice", "'gapPct'", "'goldEff'",
                       "function chDivGap", "function goldEff", "function scalpPass"]:
            self.assertIn(needle, js, "ranking.js 에 %s 가 있어야 한다" % needle)
        # app.js: 방향 상태를 applyRanking에 넘기고, EX 셀을 렌더링 + 괴리/1만G/스캘핑 필터
        app = read("app.js")
        for needle in ["dir: rk.dir", "fmtEx", "it.lastEx", "syncSortDirBtn", "dataset.dir",
                       "it.gapPct", "it.goldEff", "rkScalp", "scalp: rk.scalp", "rateCh: META"]:
            self.assertIn(needle, app, "app.js 에 %s 가 있어야 한다" % needle)
        self.assertNotIn('colspan="12"', app)
        self.assertIn('colspan="14"', app)
        # 기본 정렬은 CH→DIV 괴리 (점수 정렬은 화면에서 사라짐)
        self.assertIn("sort: 'gapPct'", app)

    def test_ranking_default_limit_unlimited(self):
        """'전체' 랭킹 탭은 표시 개수 제한 없음(limit 0 = 무제한, 조건 충족 전량) — rk.limit·RankCore.defaultsAll·applyRanking 폴백."""
        app = read("app.js")
        self.assertRegex(app, r"var rk = \{[^}]*limit: 0,", "app.js rk.limit 기본값이 0(무제한)이어야 한다")
        self.assertNotIn("limit: 100", app, "app.js 에 100개 제한이 남아 있으면 안 된다")
        js = read("ranking.js")
        self.assertRegex(js, r"function defaultsAll\(\) \{\s*return \{[^}]*limit: 0,",
                         "ranking.js defaultsAll limit 기본값이 0(무제한)이어야 한다")
        self.assertNotRegex(js, r"function defaultsAll\(\) \{\s*return \{[^}]*limit: 100,",
                           "ranking.js defaultsAll 에 100개 제한이 남아 있으면 안 된다")
        self.assertIn("if (!isFinite(limit)) limit = 0;", js,
                      "ranking.js applyRanking limit 폴백(미지정)은 0(무제한)이어야 한다")
        self.assertIn("out.items = limit > 0 ? rows.slice(0, limit) : rows;", js,
                      "ranking.js 는 limit > 0 일 때만 자르고 0이면 전량 표시해야 한다")
        # 검색 자동완성의 30개 제한은 랭킹 목록과 무관하므로 그대로 둔다
        self.assertIn("}).slice(0, 30);", app)

    def test_waystone_tab_assets(self):
        html = read("index.html")
        # 상위 탭: 시세·랭킹 / 🗺️ 경로석
        self.assertIn('id="topTabs"', html)
        self.assertIn('id="tabMarket"', html)
        self.assertRegex(html, r'<button id="tabWaystone"[^>]*>🗺️ 경로석</button>')
        self.assertIn('id="waystonePanel"', html)
        # 기능 1: 프리셋·등급·길이 표시·복사·실측 조건표
        for needle in ['id="wsGrade"', 'data-grade="15+16"', 'id="wsPresets"',
                       'data-preset="1카+"', 'data-preset="5카+"', 'data-preset="100카+"',
                       'id="wsRegexOut"', 'id="wsCopy"', 'id="wsRegexMeta"',
                       'id="wsExcludeDanger"', '실제 인게임 창고 필터 테스트 권장',
                       'id="wsCustomGrid"', 'id="wsMode"', 'data-mode="and"', 'data-mode="any"',
                       'id="wsRulesBox"', 'id="wsRulesList"', 'id="wsRuleFilter"',
                       'data-rfilter="p10_10"', 'data-rfilter="p50_40"', 'data-rfilter="conds2"', 'data-rfilter="conds3"']:
            self.assertIn(needle, html, "경로석 탭에 %s 가 있어야 한다" % needle)
        # 기능 2: 판별기
        for needle in ['id="wsPaste"', 'id="wsAnalyze"', 'id="wsResults"', 'id="wsClear"', 'class="wsExBtn"']:
            self.assertIn(needle, html, "경로석 판별기에 %s 가 있어야 한다" % needle)
        # 읽기 전용 출력(textarea readonly) + 복사 안내
        self.assertRegex(html, r'<textarea id="wsRegexOut"[^>]*readonly')
        self.assertIn('📋 복사', html)
        # 스크립트 로드 순서: ranking.js → waystone.js → app.js
        i_rank = html.index('<script src="ranking.js"></script>')
        i_ws = html.index('<script src="waystone.js"></script>')
        i_app = html.index('<script src="app.js"></script>')
        self.assertLess(i_rank, i_ws)
        self.assertLess(i_ws, i_app)
        # waystone.js: 브라우저 전역 + Node module.exports 겸용, 실측 조건표·정규식 헬퍼 포함
        ws = read("waystone.js")
        for needle in ['window.Waystone', 'module.exports', 'MEASURED_RULES', 'minPercentRegex',
                       'POE2WAY_5KA_ORIGINAL', 'buildPresetRegex', 'buildCustomRegex', 'buildRuleRegex',
                       'parseWaystone', 'gradeWaystone', 'analyzeText', 'EXAMPLES', '실측 기준']:
            self.assertIn(needle, ws, "waystone.js 에 %s 가 있어야 한다" % needle)
        # 외부 라이브러리/네트워크 호출 없는 순수 로직
        self.assertNotRegex(ws, r'\bfetch\s*\(')
        self.assertNotIn('http://', ws)
        self.assertNotIn('https://', ws)
        # app.js 연동(최소 침습): window.Waystone 사용 + 기존 기능 유지
        js = read("app.js")
        for needle in ['bindWaystone', 'window.Waystone', 'wsRegexOut', 'wsPaste', 'wsRulesList',
                       'wsCopyText', 'wsShow', 'navigator.clipboard', 'execCommand']:
            self.assertIn(needle, js, "app.js 에 %s 연동이 있어야 한다" % needle)
        css = read("style.css")
        for needle in ['.topTabs', '.wsCard', '.wsBadge', '.wsOut', '.wsRule', '.wsToast']:
            self.assertIn(needle, css, "style.css 에 %s 스타일이 있어야 한다" % needle)

    def test_map_guide_section_assets(self):
        """🧭 지도 특성 → 추천 세팅 섹션: 입력창·예시 칩·버튼·결과 영역과 waystone.js/app.js 연동."""
        html = read("index.html")
        # 섹션은 🗺️ 경로석 탭 안에 있어야 한다
        i_panel = html.index('id="waystonePanel"')
        i_card = html.index('id="mapGuideCard"')
        self.assertLess(i_panel, i_card)
        for needle in ['id="mapGuideCard"', '<section id="mapGuideCard"', 'id="mapGuideInput"',
                       'id="mapGuideAnalyze"', 'id="mapGuideClear"', 'id="mapGuideOut"',
                       'class="mgExBtn"', 'data-mg-example="0"', 'data-mg-example="1"',
                       'data-mg-example="2"', 'data-mg-example="3"', 'data-mg-example="4"',
                       '🧭 지도 특성 → 추천 세팅']:
            self.assertIn(needle, html, "지도 특성 추천 섹션에 %s 가 있어야 한다" % needle)
        # 예시 입력 칩은 5개 (실제 사용자 예시 2개 + 분열된 호수 포함)
        self.assertGreaterEqual(html.count('data-mg-example='), 5)
        self.assertLessEqual(html.count('data-mg-example='), 5)
        # 기존 경로석 탭 요소는 그대로
        for needle in ['id="wsRegexOut"', 'id="wsPaste"', 'id="wsAnalyze"', 'id="wsRulesList"',
                       'id="wsCopy"', 'id="wsPresetNote"']:
            self.assertIn(needle, html, "기존 경로석 요소 %s 가 유지돼야 한다" % needle)

        # waystone.js: 순수 파서 · 예시 · 정식 표기 · 미사용 노드 이름 부재
        ws = read("waystone.js")
        for needle in ['MAP_GUIDE_EXAMPLES', 'analyzeMapGuide', '땅 치유하기', '정화된 자의 선물',
                       '소환의 원', '심연 서판', '연구자', '화려한', '보석 상인', '지도제작자',
                       '연금술 → 엑잘', '경로석 출현 확률 135%+', '부활 0', '금고', '성채', '타락',
                       '분열된 호수', '조각난 거울', '희귀 복제', '바스러진 질문']:
            self.assertIn(needle, ws, "waystone.js 에 %s 가 있어야 한다" % needle)
        for banned in ['머나먼 거리에서', '추가 정화된 무리']:
            self.assertNotIn(banned, ws, "구버전 미사용 노드 이름 %s 는 넣지 않는다" % banned)

        # app.js: 지도 특성 렌더·이벤트 연동
        js = read("app.js")
        for needle in ['mgRender', 'mgCardHtml', 'mgRich', 'analyzeMapGuide', 'MAP_GUIDE_EXAMPLES',
                       'mapGuideInput', 'mapGuideAnalyze', 'mapGuideClear', 'mapGuideOut',
                       '.mgExBtn', 'data-mg-example']:
            self.assertIn(needle, js, "app.js 에 %s 연동이 있어야 한다" % needle)
        for banned in ['머나먼 거리에서', '추가 정화된 무리']:
            self.assertNotIn(banned, js)
            self.assertNotIn(banned, html)

        # style.css: 다크 테마 팔레트 재사용한 결과 카드 스타일
        css = read("style.css")
        for needle in ['.mapGuideCard', '.mgInput', '.mgExBtn', '.mgRes', '.mgVerdict', '.mgTag',
                       '.mgBlock', '.mgChip', '.mgTab', '.mgTips', '.mgEm']:
            self.assertIn(needle, css, "style.css 에 %s 스타일이 있어야 한다" % needle)

    def test_map_mod_dictionary_assets(self):
        """poe2db.tw/kr 1.0 지도 속성 사전(data/map_mods.json) 구조와 waystone.js·app.js·style.css 연동."""
        import json
        d = json.loads(read("data/map_mods.json"))
        self.assertIn("updatedAt", d)
        self.assertIn("source", d)
        self.assertIn("poe2db.tw", d["source"])
        entries = d["entries"]
        self.assertGreaterEqual(len(entries), 150)
        names = set()
        for e in entries:
            self.assertIsInstance(e.get("name"), str)
            self.assertIsInstance(e.get("category"), str)
            self.assertIsInstance(e.get("effect"), str)
            self.assertTrue(e["name"].strip() and e["effect"].strip())
            self.assertIsInstance(e.get("tags"), list)
            names.add(e["name"])
        # 1.0 신규 지도 콘텐츠·지도 전설·고유 지도·정화됨·은신처의 실제 항목
        for nm in ["비전 떼", "활력 넘치는 군대", "힘이 되는 전투", "심화 교육", "전문적인 군대", "전우들",
                   "추가적인 기법", "불멸의 조각", "분열된 호수", "때묻지 않은 낙원", "정화의 오벨리스크",
                   "커져가는 탐욕", "유폐된 광분", "은신처"]:
            self.assertIn(nm, names, "map_mods.json 에 %s 가 있어야 한다" % nm)
        cats = {e["category"] for e in entries}
        for c in ["지도 전설", "지도 콘텐츠", "고유 지도", "정화됨", "은신처"]:
            self.assertIn(c, cats)
        raw = read("data/map_mods.json")
        for banned in ["머나먼 거리에서", "추가 정화된 무리", "DNT"]:
            self.assertNotIn(banned, raw, "map_mods.json 에 %s 는 넣지 않는다" % banned)

        # waystone.js: 선택 인자 dict + dictMatches + 범용 패턴 태그
        ws = read("waystone.js")
        for needle in ["function analyzeMapGuide(text, dict)", "dictMatches", "mgNorm",
                       "전원 마법+", "무한 부활", "장비 외 드롭", "희귀 속성 +", "몬스터 레벨 +",
                       "은신처", "영겁의 오염", "경험치 ", "레벨업 꿀맵"]:
            self.assertIn(needle, ws, "waystone.js 에 %s 가 있어야 한다" % needle)
        # app.js: map_mods.json 1회 비동기 fetch → mgDict → analyzeMapGuide(text, mgDict)
        js = read("app.js")
        for needle in ["mgLoadDict", "mgEnsureDict", "mgDict", "map_mods.json", "analyzeMapGuide(text, mgDict)",
                       "dictMatches", "mgDictBlock", "사전 매칭"]:
            self.assertIn(needle, js, "app.js 에 %s 연동이 있어야 한다" % needle)
        # style.css: 사전 매칭 결과 카드
        css = read("style.css")
        for needle in [".mgTag.dict", ".mgDictBlock", ".mgDictCat", ".mgDictName", ".mgDictEffect"]:
            self.assertIn(needle, css, "style.css 에 %s 스타일이 있어야 한다" % needle)

    def test_existing_features_untouched_in_html(self):
        html = read("index.html")
        for needle in ['id="syncRefresh"', 'id="refreshBtn"', 'id="rankTable"', 'id="holdingsWrap"',
                       '<script src="ranking.js"></script>', '<script src="app.js"></script>']:
            self.assertIn(needle, html)
        css = read("style.css")
        for needle in [".collectBanner", ".modalBackdrop", ".modalField", ".miniCollect"]:
            self.assertIn(needle, css)
        # 모바일 반응형 규칙 유지
        self.assertIn("@media (max-width:768px)", css)

    def test_no_secrets_or_tokens_in_repo(self):
        """공개 저장소에 들어가면 안 되는 값(토큰·실제 배포 ID·실제 TRIGGER_KEY)이 없는지."""
        skip_dirs = {".git", "data", "icons", "node_modules"}
        patterns = {
            "github_pat": re.compile(r"github_pat_[A-Za-z0-9_]{20,}"),
            "ghp_token": re.compile(r"\bghp_[A-Za-z0-9]{20,}"),
            "gho_token": re.compile(r"\bgho_[A-Za-z0-9]{20,}"),
            "apps_script_deployment_id": re.compile(r"AKfycb[A-Za-z0-9_-]{10,}"),
            "google_api_key": re.compile(r"\bAIza[0-9A-Za-z_-]{20,}"),
        }
        files = []
        for p in ROOT.rglob("*"):
            if not p.is_file():
                continue
            if any(part in skip_dirs for part in p.relative_to(ROOT).parts):
                continue
            if p.suffix.lower() in {".png", ".jpg", ".jpeg", ".svg", ".ico", ".webp"}:
                continue
            files.append(p)
        self.assertGreater(len(files), 5)
        for p in files:
            text = p.read_text(encoding="utf-8", errors="ignore")
            for name, rx in patterns.items():
                self.assertIsNone(rx.search(text), "%s: %s 패턴이 %s에 있다" % (name, name, p.relative_to(ROOT)))
        # Apps Script 코드의 키는 플레이스홀더만 허용
        for rel in ("README.md", "app.js", "index.html"):
            text = read(rel)
            for m in re.finditer(r"TRIGGER_KEY\s*=\s*['\"]([^'\"]+)['\"]", text):
                self.assertEqual(m.group(1), "PUT_YOUR_TRIGGER_KEY_HERE", "%s의 TRIGGER_KEY는 플레이스홀더여야 한다" % rel)

    def test_sync_user_agent_has_no_secret(self):
        py = read("scripts/sync_prices.py")
        m = re.search(r'USER_AGENT\s*=\s*"([^"]+)"', py)
        self.assertIsNotNone(m)
        self.assertEqual(m.group(1), "poe2-price-chart-sync/1.0")
        self.assertNotIn("pickle", m.group(1).lower())

    def test_update_workflow_still_dispatches(self):
        yml = read(".github/workflows/update.yml")
        self.assertIn("workflow_dispatch", yml)
        self.assertIn("scripts/sync_prices.py", yml)


if __name__ == "__main__":
    unittest.main()
