/* waystone.js — PoE2 1.0 경로석(Waystone) 가치 판별 + 창고 검색 정규식 생성기 (순수 로직, DOM 비의존)
 *
 * 브라우저: window.Waystone  /  Node: require('./waystone.js')  (UMD-lite)
 * 내용
 *  1) MEASURED_RULES : POE2WAY 실측 가치 조건표 전문(중복 제거 고유 72개 · 하한 P10 "X카부터" / 보통 P50 "보통 Y카")
 *  2) PRESETS      : 창고 검색 정규식 프리셋 1카+~100카+ (5카+ = POE2WAY 실측 원문 그대로, 상위 구간은 외삽 추정)
 *  3) minPercentRegex(n) : "n% 이상" 수치를 오탐·누락 없이 매칭하는 정규식 조각
 *  4) parseWaystone / analyzeText / gradeWaystone : Ctrl+C · Ctrl+Alt+C 한글 복사본 파서와 판별기
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Waystone = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ================================================================ 상수
  var LEN_WARN = 200; // 창고 검색창 글자 수 제한 경고 기준(보수적)

  // 5대 보상 옵션 — 인게임 한글 표본 기준 약칭(100% 일치 확인).
  // prefix 는 "라벨: +" 앞부분까지 매칭하는 정규식 조각(예: "몬스터 효율: +16%" → "터 효.*\+")
  var STATS = [
    { key: 'efficiency',     label: '몬스터 효율',       short: '터 효', prefix: '터 효.*\\+' },
    { key: 'monsterRarity',  label: '몬스터 희귀도',     short: '터 희', prefix: '터 희.*\\+' },
    { key: 'itemRarity',     label: '아이템 희귀도',     short: '템 희', prefix: '템 희.*\\+' },
    { key: 'waystoneChance', label: '경로석 출현 확률', short: '현 확', prefix: '현 확.*\\+' },
    { key: 'packSize',       label: '무리 규모',         short: '규모:', prefix: '규모:.*\\+' }
  ];
  var STAT_BY_KEY = {};
  STATS.forEach(function (s) { STAT_BY_KEY[s.key] = s; });

  var GRADES = [
    { key: '15+16', label: '15+16등급', token: '1[56]등급' },
    { key: '15',    label: '15등급',    token: '15등급' },
    { key: '16',    label: '16등급',    token: '16등급' },
    { key: 'all',   label: '전체',       token: null }
  ];
  function gradeToken(gradeKey) {
    for (var i = 0; i < GRADES.length; i++) if (GRADES[i].key === gradeKey) return GRADES[i].token;
    return GRADES[0].token;
  }

  // MEASURED_RULES — POE2WAY 실측 가치 조건표 전문(1카 13 · 2카 10 · 3카 22 · 4카 19 · 5카 28 → 중복 조건 제거 후 고유 72개).
  // p10 = 하한(매물 상위 90% 이상, "~카부터") / p50 = 보통(중앙값). 하나만 맞아도 매칭이다.
  // 표시 순서: 보통가(p50) 내림차순 → 하한(p10) 내림차순 → 옵션 수 오름차순.
  var STAT_SHORT = {};
  STATS.forEach(function (s) { STAT_SHORT[s.key] = ({ efficiency: 'eff', monsterRarity: 'mr', itemRarity: 'ir', waystoneChance: 'ws', packSize: 'ps' })[s.key]; });
  var MEASURED_RULES_RAW = [
    { id: 1, p10: 10, p50: 60, conds: [['efficiency', 18], ['monsterRarity', 50]] },
    { id: 2, p10: 10, p50: 60, conds: [['efficiency', 20], ['monsterRarity', 50]] },
    { id: 3, p10: 15, p50: 50, conds: [['efficiency', 18], ['monsterRarity', 45], ['packSize', 20]] },
    { id: 4, p10: 14, p50: 50, conds: [['efficiency', 10], ['monsterRarity', 50], ['waystoneChance', 105]] },
    { id: 5, p10: 5, p50: 50, conds: [['efficiency', 15], ['monsterRarity', 50]] },
    { id: 6, p10: 5, p50: 50, conds: [['efficiency', 14], ['monsterRarity', 50]] },
    { id: 7, p10: 2, p50: 50, conds: [['efficiency', 28], ['monsterRarity', 45]] },
    { id: 8, p10: 15, p50: 45, conds: [['efficiency', 30], ['monsterRarity', 30]] },
    { id: 9, p10: 16, p50: 40, conds: [['monsterRarity', 60], ['waystoneChance', 115]] },
    { id: 10, p10: 13, p50: 40, conds: [['monsterRarity', 50], ['waystoneChance', 110]] },
    { id: 11, p10: 6, p50: 40, conds: [['efficiency', 10], ['monsterRarity', 45], ['itemRarity', 10], ['waystoneChance', 120]] },
    { id: 12, p10: 3, p50: 40, conds: [['efficiency', 10], ['monsterRarity', 65], ['itemRarity', 10]] },
    { id: 13, p10: 6, p50: 35, conds: [['monsterRarity', 50], ['waystoneChance', 105]] },
    { id: 14, p10: 5, p50: 35, conds: [['efficiency', 10], ['monsterRarity', 50], ['itemRarity', 20]] },
    { id: 15, p10: 9, p50: 30, conds: [['monsterRarity', 50], ['itemRarity', 20], ['waystoneChance', 105]] },
    { id: 16, p10: 6, p50: 30, conds: [['efficiency', 18], ['monsterRarity', 30], ['waystoneChance', 115]] },
    { id: 17, p10: 5, p50: 30, conds: [['efficiency', 18], ['monsterRarity', 30], ['waystoneChance', 110]] },
    { id: 18, p10: 12, p50: 25, conds: [['efficiency', 30], ['waystoneChance', 115]] },
    { id: 19, p10: 12, p50: 25, conds: [['monsterRarity', 50], ['waystoneChance', 105], ['packSize', 20]] },
    { id: 20, p10: 10, p50: 25, conds: [['monsterRarity', 50], ['itemRarity', 35]] },
    { id: 21, p10: 6, p50: 25, conds: [['monsterRarity', 50], ['packSize', 20]] },
    { id: 22, p10: 6, p50: 25, conds: [['efficiency', 20], ['monsterRarity', 25], ['waystoneChance', 120]] },
    { id: 23, p10: 5, p50: 25, conds: [['efficiency', 18], ['monsterRarity', 25], ['waystoneChance', 110]] },
    { id: 24, p10: 7, p50: 20, conds: [['efficiency', 30], ['itemRarity', 30]] },
    { id: 25, p10: 4, p50: 20, conds: [['efficiency', 20], ['monsterRarity', 20], ['waystoneChance', 120]] },
    { id: 26, p10: 3, p50: 20, conds: [['efficiency', 18], ['monsterRarity', 30], ['waystoneChance', 100]] },
    { id: 27, p10: 2, p50: 20, conds: [['monsterRarity', 50]] },
    { id: 28, p10: 8, p50: 19, conds: [['monsterRarity', 45], ['itemRarity', 45], ['waystoneChance', 110]] },
    { id: 29, p10: 5, p50: 19, conds: [['monsterRarity', 45], ['itemRarity', 10], ['waystoneChance', 120], ['packSize', 26]] },
    { id: 30, p10: 2, p50: 19, conds: [['efficiency', 28], ['monsterRarity', 20], ['waystoneChance', 105]] },
    { id: 31, p10: 2, p50: 19, conds: [['efficiency', 20], ['monsterRarity', 30], ['itemRarity', 10], ['waystoneChance', 95]] },
    { id: 32, p10: 5, p50: 18, conds: [['monsterRarity', 45], ['itemRarity', 45]] },
    { id: 33, p10: 5, p50: 18, conds: [['efficiency', 20], ['monsterRarity', 20], ['itemRarity', 45]] },
    { id: 34, p10: 3, p50: 18, conds: [['efficiency', 32]] },
    { id: 35, p10: 3, p50: 18, conds: [['monsterRarity', 45], ['itemRarity', 40]] },
    { id: 36, p10: 9, p50: 16, conds: [['efficiency', 30], ['packSize', 28]] },
    { id: 37, p10: 3, p50: 16, conds: [['efficiency', 30]] },
    { id: 38, p10: 2, p50: 16, conds: [['efficiency', 18], ['monsterRarity', 25], ['waystoneChance', 100]] },
    { id: 39, p10: 5, p50: 15, conds: [['efficiency', 20], ['monsterRarity', 25], ['itemRarity', 35]] },
    { id: 40, p10: 4, p50: 15, conds: [['efficiency', 18], ['monsterRarity', 25], ['itemRarity', 30]] },
    { id: 41, p10: 4, p50: 15, conds: [['efficiency', 20], ['monsterRarity', 30], ['itemRarity', 20], ['waystoneChance', 90]] },
    { id: 42, p10: 5, p50: 14, conds: [['efficiency', 18], ['monsterRarity', 20], ['waystoneChance', 130], ['packSize', 25]] },
    { id: 43, p10: 3, p50: 14, conds: [['efficiency', 18], ['itemRarity', 55]] },
    { id: 44, p10: 3, p50: 14, conds: [['efficiency', 18], ['monsterRarity', 30], ['itemRarity', 20]] },
    { id: 45, p10: 2, p50: 14, conds: [['efficiency', 18], ['waystoneChance', 110]] },
    { id: 46, p10: 4, p50: 13, conds: [['waystoneChance', 135]] },
    { id: 47, p10: 4, p50: 13, conds: [['efficiency', 20], ['itemRarity', 45], ['waystoneChance', 130]] },
    { id: 48, p10: 2, p50: 13, conds: [['efficiency', 15], ['monsterRarity', 40], ['itemRarity', 35]] },
    { id: 49, p10: 3, p50: 12, conds: [['efficiency', 20], ['itemRarity', 45], ['waystoneChance', 125]] },
    { id: 50, p10: 3, p50: 11, conds: [['efficiency', 18], ['itemRarity', 45], ['waystoneChance', 110]] },
    { id: 51, p10: 2, p50: 11, conds: [['efficiency', 20], ['monsterRarity', 10], ['itemRarity', 35], ['waystoneChance', 100]] },
    { id: 52, p10: 5, p50: 10, conds: [['itemRarity', 70]] },
    { id: 53, p10: 5, p50: 10, conds: [['efficiency', 18], ['monsterRarity', 30], ['packSize', 25]] },
    { id: 54, p10: 2, p50: 10, conds: [['waystoneChance', 130]] },
    { id: 55, p10: 7, p50: 9, conds: [['efficiency', 10], ['itemRarity', 60], ['packSize', 20]] },
    { id: 56, p10: 6, p50: 9, conds: [['packSize', 40]] },
    { id: 57, p10: 5, p50: 9, conds: [['itemRarity', 70], ['packSize', 20]] },
    { id: 58, p10: 5, p50: 9, conds: [['efficiency', 18], ['monsterRarity', 30], ['packSize', 20]] },
    { id: 59, p10: 1, p50: 9, conds: [['efficiency', 10], ['monsterRarity', 40], ['itemRarity', 40]] },
    { id: 60, p10: 3, p50: 8, conds: [['itemRarity', 60], ['waystoneChance', 125]] },
    { id: 61, p10: 3, p50: 8, conds: [['itemRarity', 60], ['waystoneChance', 135], ['packSize', 20]] },
    { id: 62, p10: 1, p50: 8, conds: [['efficiency', 18], ['itemRarity', 35]] },
    { id: 63, p10: 3, p50: 7, conds: [['packSize', 35]] },
    { id: 64, p10: 3, p50: 7, conds: [['waystoneChance', 110], ['packSize', 35]] },
    { id: 65, p10: 3, p50: 7, conds: [['waystoneChance', 110], ['packSize', 38]] },
    { id: 66, p10: 2, p50: 7, conds: [['monsterRarity', 20], ['itemRarity', 60]] },
    { id: 67, p10: 2, p50: 7, conds: [['efficiency', 10], ['monsterRarity', 30], ['itemRarity', 50], ['waystoneChance', 110]] },
    { id: 68, p10: 1, p50: 7, conds: [['waystoneChance', 115]] },
    { id: 69, p10: 2, p50: 6, conds: [['itemRarity', 60], ['waystoneChance', 110]] },
    { id: 70, p10: 3, p50: 5, conds: [['itemRarity', 60], ['packSize', 26]] },
    { id: 71, p10: 1, p50: 4, conds: [['waystoneChance', 110], ['packSize', 32]] },
    { id: 72, p10: 1, p50: 4, conds: [['monsterRarity', 25], ['itemRarity', 50]] }
  ];

  var MEASURED_RULES = MEASURED_RULES_RAW.map(function (r) {
    r.text = r.conds.map(function (c) { return STAT_BY_KEY[c[0]].label + ' ' + c[1] + '%+'; }).join(' & ');
    r.condCount = r.conds.length;
    r.from = r.p10; r.typical = r.p50; // 별칭(이전 13규칙 코드 호환)
    r.short = r.conds.map(function (c) { return STAT_SHORT[c[0]] + ' ' + c[1] + '+'; }).join(' & ');
    return r;
  });
  var VALUE_RULES = MEASURED_RULES; // 이전 이름 별칭
  function getRule(id) {
    for (var i = 0; i < MEASURED_RULES.length; i++) if (MEASURED_RULES[i].id === +id) return MEASURED_RULES[i];
    return null;
  }
  /** 실측 규칙 표 필터: all | p10_10(하한 10카+) | p50_40(보통 40카+) | conds2(2옵션) | conds3(3옵션+) */
  function filterRules(filter) {
    if (!filter || filter === 'all') return MEASURED_RULES.slice();
    if (filter === 'p10_10') return MEASURED_RULES.filter(function (r) { return r.p10 >= 10; });
    if (filter === 'p50_40') return MEASURED_RULES.filter(function (r) { return r.p50 >= 40; });
    if (filter === 'conds2') return MEASURED_RULES.filter(function (r) { return r.condCount === 2; });
    if (filter === 'conds3') return MEASURED_RULES.filter(function (r) { return r.condCount >= 3; });
    return MEASURED_RULES.slice();
  }

  // ---------------------------------------------------------------- 정규식 프리셋 1카+ ~ 100카+
  // 5카+ 는 POE2WAY 실측 5카 1번 정규식 원문과 100% 동일(아래 원문 상수 참고).
  // 1·3·4카+ 는 실측 5카 원문·실측 조건표(72개)에서 낮춘 초안(실측 기반), 10카+ 이상은 실측 곡선 외삽 추정.
  var PRESETS = [
    { key: '1카+', name: '1카', source: '실측 기반', measured: true,
      note: '실측 5카 원문·조건표(72개)에서 낮춘 초안',
      groups: [
        { key: 'a', conds: [['efficiency', 12], ['monsterRarity', 20], ['waystoneChance', 60], ['packSize', 15]] },
        { key: 'b', conds: [['efficiency', 8], ['waystoneChance', 45], ['monsterRarity', 12]] }
      ] },
    { key: '3카+', name: '3카', source: '실측 기반', measured: true,
      note: '실측 5카 원문·조건표(72개)에서 낮춘 초안',
      groups: [
        { key: 'a', conds: [['efficiency', 22], ['monsterRarity', 32], ['waystoneChance', 90], ['packSize', 24]] },
        { key: 'b', conds: [['efficiency', 13], ['waystoneChance', 70], ['monsterRarity', 20]] }
      ] },
    { key: '4카+', name: '4카', source: '실측 기반', measured: true,
      note: '실측 5카 원문·조건표(72개)에서 낮춘 초안',
      groups: [
        { key: 'a', conds: [['efficiency', 27], ['monsterRarity', 42], ['waystoneChance', 112], ['packSize', 32]] },
        { key: 'b', conds: [['efficiency', 16], ['waystoneChance', 90], ['monsterRarity', 26]] }
      ] },
    { key: '5카+', name: '5카', source: '실측', measured: true,
      note: 'POE2WAY 실측 5카 원문 그대로',
      groups: [
        { key: 'a', conds: [['efficiency', 32], ['monsterRarity', 50], ['waystoneChance', 135], ['packSize', 40]] },
        { key: 'b', conds: [['efficiency', 18], ['waystoneChance', 110], ['monsterRarity', 70]] }
      ] },
    { key: '10카+', name: '10카', source: '추정', measured: false,
      note: '실측 곡선 외삽',
      groups: [
        { key: 'a', conds: [['efficiency', 42], ['monsterRarity', 62], ['waystoneChance', 143], ['packSize', 46]] },
        { key: 'b', conds: [['efficiency', 26], ['waystoneChance', 122], ['monsterRarity', 80]] }
      ] },
    { key: '20~30카+', name: '20~30카', source: '추정', measured: false,
      note: '실측 곡선 외삽',
      groups: [
        { key: 'a', conds: [['efficiency', 55], ['monsterRarity', 78], ['waystoneChance', 150], ['packSize', 49]] },
        { key: 'b', conds: [['efficiency', 34], ['waystoneChance', 132], ['monsterRarity', 88]] }
      ] },
    { key: '50카+', name: '50카', source: '추정', measured: false,
      note: '실측 곡선 외삽',
      groups: [
        { key: 'a', conds: [['efficiency', 66], ['monsterRarity', 88], ['waystoneChance', 156], ['packSize', 51]] },
        { key: 'b', conds: [['efficiency', 44], ['waystoneChance', 142], ['monsterRarity', 94]] }
      ] },
    { key: '100카+', name: '100카', source: '추정', measured: false,
      note: '실측 곡선 외삽',
      groups: [
        { key: 'a', conds: [['efficiency', 76], ['monsterRarity', 96], ['waystoneChance', 162], ['packSize', 51]] },
        { key: 'b', conds: [['efficiency', 54], ['waystoneChance', 152], ['monsterRarity', 100]] }
      ] }
  ];
  function getPreset(key) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].key === key) return PRESETS[i];
    return null;
  }

  // POE2WAY 실측 5카 1번 원문 (테스트에서 생성 결과와 문자 단위 비교용)
  var POE2WAY_5KA_ORIGINAL =
    '"15등급" "터 효.*\\+(3[2-9]|[4-9]\\d|\\d{3,})%|터 희.*\\+([5-9]\\d|\\d{3,})%|현 확.*\\+(13[5-9]|1[4-9]\\d|[2-9]\\d\\d)%|규모:.*\\+([4-9]\\d|\\d{3,})%" ' +
    '"터 효.*\\+(1[8-9]|[2-9]\\d|\\d{3,})%|현 확.*\\+(1[1-9]\\d|[2-9]\\d\\d)%|터 희.*\\+([7-9]\\d|\\d{3,})%"';

  // ---------------------------------------------------------------- 위험·주의 옵션 키워드(인게임 한글 문구)
  var DANGER_RULES = [
    { level: 'danger', key: 'maxres',      label: '최대 원소 저항 감소',            rx: /최대 원소 저항/ },
    { level: 'danger', key: 'penetration', label: '원소 저항 관통',                rx: /관통/ },
    { level: 'danger', key: 'recovery',    label: '생명력·에너지 보호막 회복량 감소', rx: /생명력 및 에너지 보호막 회복량|생명력.*회복.*감소|에너지 보호막.*회복.*감소/ },
    { level: 'danger', key: 'crit',        label: '치명타 확률/피해 보너스 증가',     rx: /치명타 확률|치명타 피해 보너스/ },
    { level: 'danger', key: 'proj',        label: '추가 투사체',                   rx: /추가.*투사체/ },
    { level: 'danger', key: 'curse',       label: '저주(시간의 사슬·쇠약화·원소 약화)', rx: /주기적으로.*저주|시간의 사슬|쇠약화|원소 약화/ },
    { level: 'caution', key: 'ground',      label: '감전/점화/냉각 지대',          rx: /감전 지대|점화 지대|냉각 지대/ },
    { level: 'caution', key: 'flask',       label: '플라스크 충전량 감소',          rx: /플라스크 충전량/ },
    { level: 'caution', key: 'curseEffect', label: '저주 효과 감폭',               rx: /저주 효과.*감폭/ },
    { level: 'caution', key: 'monsterRes',  label: '몬스터 원소 저항 증가',         rx: /원소 저항 \+/ },
    { level: 'caution', key: 'cooldown',    label: '재사용 대기시간 회복',          rx: /재사용 대기시간 회복/ },
    { level: 'caution', key: 'ailment',     label: '중독/출혈 유발',               rx: /중독 유발|출혈 유발/ }
  ];

  // 위험 옵션 제외 토글: 창고 검색에서 `!용어` 는 "그 용어가 있는 아이템 제외".
  // 띄어쓰기를 `.*` 로 없애 인용부호 없이도 매칭되게 했다. ⚠️ 실제 인게임 창고 필터 테스트 권장.
  var EXCLUSION_TERMS = ['최대.*저항', '관통', '생명력.*회복량', '치명타', '추가.*투사체', '시간의.*사슬', '쇠약화', '원소.*약화'];
  var EXCLUSION_SUFFIX = EXCLUSION_TERMS.map(function (t) { return '!' + t; }).join(' ');

  // ================================================================ 정규식 숫자 범위 헬퍼
  function digitClass(lo, hi) {
    if (lo > hi) return '';
    if (lo === 0 && hi === 9) return '\\d';
    if (lo === hi) return String(lo);
    return '[' + lo + '-' + hi + ']';
  }
  function repeatDigits(k) {
    if (k <= 0) return '';
    if (k <= 3) return new Array(k + 1).join('\\d');
    return '\\d{' + k + '}';
  }

  /* minPercentRegex(n) — "값 >= n" 인 정수를 정확히 매칭하는 정규식 조각(괄호 포함).
   *   예) 32  → (3[2-9]|[4-9]\d|\d{3,})
   *       110 → (1[1-9]\d|[2-9]\d\d)
   *       135 → (13[5-9]|1[4-9]\d|[2-9]\d\d)
   * 규칙: 1~2자리 n 은 더 큰 자리수(100~, 1000~…) 전부를 \d{3,} 로 덮고,
   *       3자리 n 은 3자리(999)까지 덮는다(경로석 옵션 수치는 999% 미만 — POE2WAY 실측 표기와 동일).
   *       4자리 이상 n 은 일반 자리수 알고리즘 + \d{L+1,} 오버플로. */
  function minPercentRegex(n) {
    n = Math.floor(Number(n));
    if (!isFinite(n) || n < 1) n = 1;
    var s = String(n), L = s.length;
    var up = []; // i = 0 .. L-2 위치의 "그 자리만 더 큰" 대안
    for (var i = 0; i < L - 1; i++) {
      var d = +s.charAt(i);
      if (d < 9) up.push(s.slice(0, i) + digitClass(d + 1, 9) + repeatDigits(L - 1 - i));
    }
    var lastD = +s.charAt(L - 1);
    var lastAlt = s.slice(0, L - 1) + digitClass(lastD, 9);
    // 끝자리가 0 이면 직전 자리 대안과 합칠 수 있다: "1[2-9]\d" ∪ "11\d" = "1[1-9]\d"
    if (L >= 2 && lastD === 0) {
      var prevD = +s.charAt(L - 2);
      if (prevD < 9) {
        up.pop();
        lastAlt = s.slice(0, L - 2) + digitClass(prevD, 9) + repeatDigits(L - 1 - (L - 2));
      }
    }
    var alts = [lastAlt].concat(up.reverse());
    if (L === 1) alts.push('\\d{2,}');
    else if (L === 2) alts.push('\\d{3,}');
    else if (L >= 4) alts.push('\\d{' + (L + 1) + ',}');
    return '(' + alts.join('|') + ')';
  }

  function normalizeMin(v) {
    var n = Math.floor(Number(v));
    if (!isFinite(n) || n < 1) n = 1;
    if (n > 999) n = 999;
    return n;
  }

  /** statKey 의 "min% 이상" 조건 정규식 조각. 예: ('efficiency', 32) → "터 효.*\+(3[2-9]|[4-9]\d|\d{3,})%" */
  function conditionRegex(statKey, min) {
    var st = STAT_BY_KEY[statKey];
    if (!st) throw new Error('unknown stat: ' + statKey);
    return st.prefix + minPercentRegex(normalizeMin(min)) + '%';
  }

  function quote(term) { return '"' + term + '"'; }

  function groupTerm(conds) {
    return conds.map(function (c) { return conditionRegex(c[0], c[1]); }).join('|');
  }

  function withExclusion(out, opts) {
    if (opts && opts.excludeDanger) out += (out ? ' ' : '') + EXCLUSION_SUFFIX;
    return out;
  }

  /** 프리셋 정규식. opts.excludeDanger=true 면 위험 옵션 제외 `!용어` 들을 뒤에 붙인다. */
  function buildPresetRegex(presetKey, gradeKey, opts) {
    var p = getPreset(presetKey);
    if (!p) throw new Error('unknown preset: ' + presetKey);
    var parts = [];
    var tok = gradeToken(gradeKey);
    if (tok) parts.push(quote(tok));
    p.groups.forEach(function (g) { parts.push(quote(groupTerm(g.conds))); });
    return withExclusion(parts.join(' '), opts);
  }

  /** 실측 13규칙 중 하나(id)의 정규식 — 등급 + 각 조건(AND) + (선택) 위험 옵션 제외. */
  function buildRuleRegex(ruleId, gradeKey, opts) {
    var r = getRule(ruleId);
    if (!r) throw new Error('unknown rule: ' + ruleId);
    var parts = [];
    var tok = gradeToken(gradeKey);
    if (tok) parts.push(quote(tok));
    r.conds.forEach(function (c) { parts.push(quote(conditionRegex(c[0], c[1]))); });
    return withExclusion(parts.join(' '), opts);
  }

  /** 커스텀 옵션 빌더.
   * opts = { grade:'15+16'|'15'|'16'|'all', conds:[{stat,min}], mode:'and'|'any', excludeDanger:bool }
   *  - and(모두 만족): 조건마다 따로 인용한 AND 항
   *  - any(핵심 중 조합): 한 인용부호 안에서 | 로 OR
   * 켜진 조건이 없으면 빈 문자열. */
  function buildCustomRegex(opts) {
    opts = opts || {};
    var conds = (opts.conds || []).filter(function (c) { return c && STAT_BY_KEY[c.stat]; });
    if (!conds.length) return '';
    var parts = [];
    var tok = gradeToken(opts.grade);
    if (tok) parts.push(quote(tok));
    if (opts.mode === 'any') {
      parts.push(quote(conds.map(function (c) { return conditionRegex(c.stat, c.min); }).join('|')));
    } else {
      conds.forEach(function (c) { parts.push(quote(conditionRegex(c.stat, c.min))); });
    }
    return withExclusion(parts.join(' '), opts);
  }

  /** 프리셋 규칙이 주어진 수치(stats)를 만족하는지(테스트·검증용). groups 는 AND, 각 group 안 conds 는 OR. */
  function presetSatisfied(presetKey, stats) {
    var p = getPreset(presetKey);
    if (!p) return false;
    stats = stats || {};
    return p.groups.every(function (g) {
      return g.conds.some(function (c) { return typeof stats[c[0]] === 'number' && stats[c[0]] >= c[1]; });
    });
  }

  function regexInfo(pattern) {
    pattern = String(pattern || '');
    return { length: pattern.length, warn: pattern.length > LEN_WARN, limit: LEN_WARN };
  }

  // ================================================================ 파서
  function cleanLines(text) {
    return String(text == null ? '' : text)
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .split('\n')
      .map(function (l) { return l.trim(); });
  }

  /** 붙여넣은 텍스트를 `아이템 종류: 경로석` 블록 단위로 분리한다(여러 장 연속 붙여넣기 지원). */
  function splitWaystones(text) {
    var lines = cleanLines(text);
    var blocks = [], cur = null;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (/^아이템 종류:\s*경로석\s*$/.test(l)) {
        if (cur) blocks.push(cur.join('\n'));
        cur = [l];
      } else if (cur) {
        cur.push(l);
      }
    }
    if (cur) blocks.push(cur.join('\n'));
    if (!blocks.length) {
      var joined = lines.join('\n');
      if (joined.trim() && (/경로석\s*\(\d+\s*등급\)/.test(joined) || /^몬스터 레벨:/m.test(joined))) blocks.push(joined);
    }
    return blocks.filter(function (b) { return b.trim().length > 0; });
  }

  function parseWaystone(block) {
    var raw = String(block == null ? '' : block);
    var lines = cleanLines(raw).filter(function (l) { return l.length > 0; });
    if (!lines.length) return null;
    var item = {
      raw: raw, type: '', name: '', tier: null, grade: null, rarity: '',
      monsterLevel: null, itemLevel: null, revives: null, corrupted: false,
      stats: {}, options: [], risks: [], dangers: [], cautions: []
    };
    STATS.forEach(function (st) { item.stats[st.key] = null; });

    // ---------- 구분선(--------)으로 섹션 분리
    var sections = [[]];
    lines.forEach(function (l) {
      if (/^-{4,}$/.test(l)) sections.push([]);
      else sections[sections.length - 1].push(l);
    });
    var header = sections[0] || [];

    header.forEach(function (l) {
      var m;
      if ((m = /^아이템 종류:\s*(.+)$/.exec(l))) item.type = m[1].trim();
      else if ((m = /^아이템 희귀도:\s*([^+\-\d][^()]*)$/.exec(l))) item.rarity = m[1].trim();
      else if (/^타락/.test(l)) item.corrupted = true;
    });
    var tierIdx = -1;
    for (var i = 0; i < header.length; i++) {
      var tm = /^경로석\s*\((\d+)\s*등급\)$/.exec(header[i]);
      if (tm) { tierIdx = i; item.tier = +tm[1]; item.grade = tm[1] + '등급'; break; }
    }
    if (tierIdx > 0) item.name = header[tierIdx - 1];

    // ---------- 메타·요약 수치 스캔 (모든 줄 대상, 앵커 기반이라 옵션 줄과 충돌 없음)
    var labelKey = {};
    STATS.forEach(function (st) { labelKey[st.label] = st.key; });
    lines.forEach(function (l) {
      var m;
      if ((m = /^몬스터 레벨:\s*(\d+)/.exec(l))) { if (item.monsterLevel == null) item.monsterLevel = +m[1]; return; }
      if ((m = /^아이템 레벨:\s*(\d+)/.exec(l))) { item.itemLevel = +m[1]; return; }
      if ((m = /^부활 횟수:\s*(\d+)/.exec(l))) { item.revives = +m[1]; return; }
      if ((m = /^([^:]+):\s*([+-]?\d+(?:\.\d+)?)\s*%/.exec(l))) {
        var key = labelKey[m[1].trim()];
        if (key) item.stats[key] = parseFloat(m[2]);
        return;
      }
      if (/^타락/.test(l)) item.corrupted = true;
    });

    // ---------- 옵션(명시적 속성) 섹션: "지도 장치에서 사용하면…" 안내 바로 앞 섹션
    var helpIdx = -1;
    for (var s = 0; s < sections.length && helpIdx < 0; s++) {
      for (var k = 0; k < sections[s].length; k++) {
        if (/^지도 장치에서 사용하면/.test(sections[s][k])) { helpIdx = s; break; }
      }
    }
    var modLines = null;
    if (helpIdx > 0) modLines = sections[helpIdx - 1];
    else if (sections.length >= 4) modLines = sections[3];
    if (!modLines) {
      modLines = lines.filter(function (l) {
        if (/^(아이템 종류|아이템 희귀도|경로석\s*\(|몬스터 레벨|부활 횟수|아이템 레벨|지도 장치에서 사용하면|타락)/.test(l)) return false;
        if (/^[^:]+:\s*[+-]?\d+(?:\.\d+)?\s*%/.test(l)) return false;
        if (/^-{4,}$/.test(l)) return false;
        return true;
      });
    }

    var curOpt = null;
    modLines.forEach(function (l) {
      if (/^\{.*\}$/.test(l)) {
        var nm = /"([^"]+)"/.exec(l);
        curOpt = { kind: (/접두/.test(l) ? 'prefix' : /접미/.test(l) ? 'suffix' : ''), name: nm ? nm[1] : '', lines: [], text: '' };
        item.options.push(curOpt);
        return;
      }
      var text = l.replace(/\s+—\s+.*$/, '').trim(); // "— 변경이 불가능한 값" 같은 꼬리 주석 제거
      if (!text) return;
      if (curOpt) { curOpt.lines.push(text); return; }
      // Ctrl+C(메타 줄 없음): 한 줄을 한 옵션으로 기록
      item.options.push({ kind: '', name: '', lines: [text], text: text });
    });
    item.options.forEach(function (o) { o.text = o.lines.join(' / '); });

    // ---------- 위험/주의 옵션 감지 (옵션 줄 단위)
    item.options.forEach(function (o) {
      o.lines.forEach(function (text) {
        DANGER_RULES.forEach(function (dr) {
          if (dr.rx.test(text)) {
            var risk = { level: dr.level, key: dr.key, label: dr.label, text: text, option: o.name || '' };
            item.risks.push(risk);
            if (dr.level === 'danger') item.dangers.push(risk); else item.cautions.push(risk);
          }
        });
      });
    });
    return item;
  }

  // ================================================================ 실측 조건표 판별
  function evalRule(rule, stats) {
    var ev = [], missing = [], okAll = true;
    rule.conds.forEach(function (c) {
      var key = c[0], min = c[1];
      var v = stats[key];
      var has = (typeof v === 'number' && isFinite(v));
      var ok = has && v >= min;
      ev.push({ stat: key, label: STAT_BY_KEY[key].label, min: min, value: has ? v : null, ok: ok });
      if (!ok) { okAll = false; missing.push({ stat: key, label: STAT_BY_KEY[key].label, min: min, value: has ? v : null }); }
    });
    return { ok: okAll, evidence: ev, missing: missing };
  }

  function cmpRule(a, b) {
    return (b.p50 - a.p50) || (b.p10 - a.p10) || (a.condCount - b.condCount) || (a.ruleId - b.ruleId);
  }

  /**
   * 실측 조건표(MEASURED_RULES)로 경로석 가치를 판정한다.
   *  - matched: 만족한 모든 규칙(보통가 p50 내림차순 → 하한 p10 내림차순 → 옵션 수 오름차순 → 번호)
   *  - bestByP50 / maxP50: 매칭 규칙 중 최고 보통가(중앙값)
   *  - bestByP10 / maxP10: 매칭 규칙 중 최고 하한가(매물 상위 90% 이상 "~카부터")
   *  - verdict.badge: "하한(90% 이상): X카부터 · 보통(중간가): Y카" / 미해당이면 "1카 미만 (자사용)"
   *  - nearMisses: 조건이 딱 1개만 부족한 규칙(아쉬운 점)
   */
  function gradeWaystone(item) {
    var stats = (item && item.stats) || {};
    var matched = [], near = [];
    MEASURED_RULES.forEach(function (r) {
      var e = evalRule(r, stats);
      if (e.ok) matched.push({ ruleId: r.id, p10: r.p10, p50: r.p50, from: r.p10, typical: r.p50, condCount: r.condCount, text: r.text, short: r.short, conds: r.conds, evidence: e.evidence });
      else if (e.missing.length === 1) near.push({ ruleId: r.id, p10: r.p10, p50: r.p50, from: r.p10, typical: r.p50, condCount: r.condCount, text: r.text, short: r.short, missing: e.missing[0] });
    });
    matched.sort(cmpRule);
    near.sort(cmpRule);

    var bestByP50 = matched[0] || null;
    var byP10 = matched.slice().sort(function (a, b) {
      return (b.p10 - a.p10) || (b.p50 - a.p50) || (a.condCount - b.condCount) || (a.ruleId - b.ruleId);
    });
    var bestByP10 = byP10[0] || null;
    var maxP50 = bestByP50 ? bestByP50.p50 : null;
    var maxP10 = bestByP10 ? bestByP10.p10 : null;

    var zeroStats = STATS.filter(function (st) { return !(typeof stats[st.key] === 'number' && stats[st.key] > 0); })
      .map(function (st) { return st.label; });
    var gaps = [];
    if (zeroStats.length) gaps.push(zeroStats.join('·') + ' 0%');
    // 조건 1개만 부족한 규칙은 '부족한 조건' 기준으로 묶어 중복을 없앤 뒤 보통가 높은 순으로 3개만
    var seenGap = {}, gapN = 0;
    near.forEach(function (n) {
      if (gapN >= 3) return;
      var sig = n.missing.stat + ':' + n.missing.min;
      if (seenGap[sig]) return;
      seenGap[sig] = 1; gapN++;
      var cur = (n.missing.value == null) ? '없음' : (n.missing.value + '%');
      gaps.push('#' + n.ruleId + ' ' + n.missing.label + ' ' + n.missing.min + '%+ 미달 (현재 ' + cur + ')');
    });

    var tierNote = null;
    if (item && typeof item.tier === 'number' && item.tier < 15) tierNote = item.tier + '등급 — 15등급 미만이라 시세가 낮게 형성됩니다(참고용)';

    var verdict;
    if (bestByP50) {
      verdict = {
        source: 'measured', matched: true,
        ruleId: bestByP50.ruleId, bestP50RuleId: bestByP50.ruleId, bestP10RuleId: bestByP10.ruleId,
        p10: maxP10, p50: maxP50, floor: maxP10, typical: maxP50,
        badge: '하한(90% 이상): ' + maxP10 + '카부터 · 보통(중간가): ' + maxP50 + '카',
        tag: '실측 기준', matchedCount: matched.length
      };
    } else {
      verdict = {
        source: 'none', matched: false, ruleId: null, bestP50RuleId: null, bestP10RuleId: null,
        p10: null, p50: null, floor: null, typical: null, matchedCount: 0,
        badge: '1카 미만 (자사용)', tag: '실측 조건표 미해당'
      };
    }
    return {
      matched: matched, top: matched.slice(0, 5), best: bestByP50, bestByP50: bestByP50, bestByP10: bestByP10,
      maxP50: maxP50, maxP10: maxP10, verdict: verdict, nearMisses: near, zeroStats: zeroStats, gaps: gaps, tierNote: tierNote
    };
  }

  /** 텍스트(1장 이상) → [{ ...item, judge: gradeWaystone(item) }] */
  function analyzeText(text) {
    var blocks = splitWaystones(text);
    var out = [];
    blocks.forEach(function (b) {
      var item = parseWaystone(b);
      if (!item) return;
      item.judge = gradeWaystone(item);
      out.push(item);
    });
    return out;
  }

  // ================================================================ 실제 인게임 표본 3장 (Ctrl+Alt+C 전체 복사)
  function L() { return Array.prototype.slice.call(arguments).join('\n'); }
  var EXAMPLES = [
    {
      id: 'compass', name: '망가진 나침반',
      text: L(
        '아이템 종류: 경로석',
        '아이템 희귀도: 희귀',
        '망가진 나침반',
        '경로석 (15등급)',
        '--------',
        '몬스터 레벨: 79',
        '부활 횟수: 0 (augmented)',
        '무리 규모: +13% (augmented)',
        '몬스터 효율: +54% (augmented)',
        '경로석 출현 확률: +75% (augmented)',
        '--------',
        '아이템 레벨: 82',
        '--------',
        '{ 접두어 속성 부여 "충격적인" (등급: 1) }',
        '몬스터의 기절 축적 97(90-100)% 증가',
        '{ 접두어 속성 부여 "독성" (등급: 1) }',
        '몬스터가 명중 시 33(27-33)%의 확률로 중독 유발',
        '{ 접두어 속성 부여 "구멍을 뚫는" (등급: 1) }',
        '몬스터가 명중 시 18(15-20)%의 확률로 출혈 유발',
        '{ 접미어 속성 부여 "- 변함없는 자" (등급: 1) }',
        '몬스터의 상태 이상 한계치 71(70-79)% 증가',
        '몬스터의 기절 한계치 65(60-69)% 증가',
        '{ 접미어 속성 부여 "- 화염" (등급: 1) }',
        '지역에 점화 지대 존재',
        '{ 접미어 속성 부여 "- 회피" (등급: 1) }',
        '몬스터가 회피하는 몬스터',
        '--------',
        '지도 장치에서 사용하면 지도 안으로 이동할 수 있습니다. 경로석은 한 번만 사용할 수 있습니다.'
      )
    },
    {
      id: 'dream', name: '몽환의 궤적',
      text: L(
        '아이템 종류: 경로석',
        '아이템 희귀도: 희귀',
        '몽환의 궤적',
        '경로석 (15등급)',
        '--------',
        '몬스터 레벨: 79',
        '부활 횟수: 0 (augmented)',
        '아이템 희귀도: +27% (augmented)',
        '무리 규모: +15% (augmented)',
        '몬스터 효율: +26% (augmented)',
        '경로석 출현 확률: +85% (augmented)',
        '--------',
        '아이템 레벨: 80',
        '--------',
        '{ 접두어 속성 부여 "천둥 같은" (등급: 1) }',
        '몬스터가 피해의 19(15-19)%를 추가 번개 피해로 줌',
        '{ 접두어 속성 부여 "충격적인" (등급: 1) }',
        '몬스터의 기절 축적 94(90-100)% 증가',
        '{ 접두어 속성 부여 "구멍을 뚫는" (등급: 1) }',
        '몬스터가 명중 시 17(15-20)%의 확률로 출혈 유발',
        '{ 접미어 속성 부여 "- 감전" (등급: 1) }',
        '지역에 감전 지대 존재 — 변경이 불가능한 값',
        '{ 접미어 속성 부여 "- 분광기" (등급: 1) }',
        '몬스터의 원소 저항 +33(30-34)%',
        '{ 접미어 속성 부여 "- 침식" (등급: 1) }',
        '지역이 원소 약화 저주에 걸림 — 변경이 불가능한 값',
        '--------',
        '지도 장치에서 사용하면 지도 안으로 이동할 수 있습니다. 경로석은 한 번만 사용할 수 있습니다.'
      )
    },
    {
      id: 'progress', name: '신비한 진전',
      text: L(
        '아이템 종류: 경로석',
        '아이템 희귀도: 희귀',
        '신비한 진전',
        '경로석 (15등급)',
        '--------',
        '몬스터 레벨: 79',
        '부활 횟수: 0 (augmented)',
        '아이템 희귀도: +21% (augmented)',
        '무리 규모: +14% (augmented)',
        '몬스터 희귀도: +23% (augmented)',
        '몬스터 효율: +16% (augmented)',
        '경로석 출현 확률: +80% (augmented)',
        '--------',
        '아이템 레벨: 80',
        '--------',
        '{ 접두어 속성 부여 "강인한" (등급: 1) }',
        '몬스터의 생명력 23(20-25)% 증폭',
        '{ 접두어 속성 부여 "정확한" (등급: 1) }',
        '몬스터의 정확도 38(30-40)% 증가',
        '{ 접두어 속성 부여 "지옥불의" (등급: 1) }',
        '몬스터가 피해의 15(15-19)%를 추가 화염 피해로 줌',
        '{ 접미어 속성 부여 "- 압도" (등급: 1) }',
        '몬스터의 원소 상태 이상 적용 115(100-119)% 증가',
        '{ 접미어 속성 부여 "- 가뭄" (등급: 1) }',
        '플레이어의 플라스크 충전량 31(35-30)% 감소',
        '{ 접미어 속성 부여 "- 사술 결계" (등급: 1) }',
        '몬스터에게 적용되는 저주 효과 49(50-40)% 감폭',
        '--------',
        '지도 장치에서 사용하면 지도 안으로 이동할 수 있습니다. 경로석은 한 번만 사용할 수 있습니다.'
      )
    }
  ];

  return {
    LEN_WARN: LEN_WARN,
    STATS: STATS, STAT_BY_KEY: STAT_BY_KEY,
    GRADES: GRADES, gradeToken: gradeToken,
    PRESETS: PRESETS, getPreset: getPreset,
    POE2WAY_5KA_ORIGINAL: POE2WAY_5KA_ORIGINAL,
    VALUE_RULES: VALUE_RULES, MEASURED_RULES: MEASURED_RULES, getRule: getRule, filterRules: filterRules,
    DANGER_RULES: DANGER_RULES, EXCLUSION_TERMS: EXCLUSION_TERMS, EXCLUSION_SUFFIX: EXCLUSION_SUFFIX,
    EXAMPLES: EXAMPLES,
    minPercentRegex: minPercentRegex, conditionRegex: conditionRegex, normalizeMin: normalizeMin,
    buildPresetRegex: buildPresetRegex, buildRuleRegex: buildRuleRegex, buildCustomRegex: buildCustomRegex,
    presetSatisfied: presetSatisfied, regexInfo: regexInfo,
    splitWaystones: splitWaystones, parseWaystone: parseWaystone,
    gradeWaystone: gradeWaystone, analyzeText: analyzeText
  };
});
