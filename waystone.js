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

  // ================================================================ 🧭 지도 특성 → 추천 세팅 (아틀라스 지도 노드 설명 → 경로석 · 서판 3장 · 주의점)
  // PoE2 1.0에서 확인한 정식 한국어 표기만 사용한다. (구버전 · 미사용 아틀라스 노드 이름은 넣지 않는다)
  //  - 아틀라스: `땅 치유하기`(정화된 몬스터 분열의 오브 드롭↑ + 정화된 몬스터 무리 +8),
  //    `정화된 자의 선물`(성소 / 소환의 원 / 아즈메리 혼백 선택), `적의 보물`, `공생하는 금고들`
  //  - 정화: `지역에 정화된 몬스터 무리 (20~30)개 추가 등장`, `분열의 오브`, `유폐된 광분`
  //  - 서판: `심연 서판`(희귀 몬스터 수 25~35%↑ · 몬스터 희귀도 15~20%↑ · `심연의 나락 도달 확률` 18~20%)
  //  - 고유 지도: `분열된 호수`(고유 지도, `조각난 거울 포함` · `희귀 몬스터가 복제됨` · `희귀 몬스터 (150~300)% 증가`),
  //    각 `조각난 거울`에서 `황혼`·`석양`·`음영`·`어둑한` 반지·목걸이 희귀 1개씩 → 아틀라스 `바스러진 질문`(희귀 몬스터 1% 확률로 `조각난 거울` 장신구 추가 드롭)
  var MAP_GUIDE_EXAMPLES = [
    {
      id: 'cleansed-rarity', name: '정화 22무리 · 희귀도 +95% · 경험치 -75%',
      text: ['지역에 정화된 몬스터 무리 22개 추가 등장',
        '지도 내 경험치 획득 75% 감소',
        '발견하는 아이템 희귀도 95% 증가',
        '금빛 영광의 틈새로 어둠이 스며 나옵니다.'].join('\n')
    },
    {
      id: 'cleansed-gold', name: '정화 29무리 · 골드 +142%',
      text: ['이 지역에서 발견하는 골드 142% 증가',
        '지역에 정화된 몬스터 무리 29개 추가 등장',
        '이 물은 그로부터 자양분을 얻는 영혼들을 삼켜 버립니다.'].join('\n')
    },
    {
      id: 'vault', name: '금고 3개',
      text: ['지도에 금고 3개 추가 등장'].join('\n')
    },
    {
      id: 'citadel', name: '성채',
      text: ['철의 성채', '지역 몬스터 레벨 +1'].join('\n')
    },
    {
      id: 'fractured-lake', name: '분열된 호수 · 조각난 거울 · 희귀 복제 · 희귀 +208%',
      text: ['조각난 거울 포함',
        '희귀 몬스터가 복제됨',
        '희귀 몬스터 208% 증가'].join('\n')
    }
  ];

  // 추가 콘텐츠 키워드 감지 (복수 동시 감지)
  var MG_MECH = [
    { key: 'ritual',     label: '의식',       rx: /의식/ },
    { key: 'breach',     label: '균열',       rx: /균열/ },
    { key: 'expedition', label: '탐험',       rx: /탐험/ },
    { key: 'deli',       label: '환영',       rx: /환영/ },
    { key: 'azmeri',     label: '아즈메리 혼백', rx: /아즈메리\s*혼백/ },
    { key: 'shrine',     label: '성소',       rx: /성소/ }
  ];
  var MG_MECH_TABLET = {
    ritual:     { name: '의식 서판 ×3', detail: '`신념의 자유` + 징조 확률↑·보류 비용↓ 일반 2장 (`인내하는 헌신`과 합치면 보류 비용 0)' },
    breach:     { name: '균열 서판 ×2 + 환영 서판 ×1', detail: '안정화 시 추가 희귀 몬스터 · 희귀 균열 몬스터 위주 (`위험의 순간` 노드)' },
    expedition: { name: '탐험 서판 ×3', detail: '지도에 탐험 등장 — 고가 유적만 선별 폭발, 이동 경로에 다른 콘텐츠로 보완' },
    deli:       { name: '환영 서판 ×1~2', detail: '`심연 서판 2장 + 환영 서판 1장` 조합 — 환영 200% 구간은 사망 주의' },
    azmeri:     { name: '아즈메리 혼백 서판', detail: '`지도에 아즈메리 혼백 1개 추가 등장` 옵션' },
    shrine:     { name: '성소 서판', detail: '`지도에 성소 1개 추가 등장` 옵션' }
  };
  var MG_MECH_TIP = {
    ritual:     '`의식` — 수익 대부분은 제단 리롤에서 나오는 `징조`·고유템 (바닥 드롭 생카는 기대값이 낮음); 좁은 원 안 사망 주의',
    breach:     '`균열` — 게이지 100% 뒤엔 잡몹 추가 이득이 없어 희귀 몹·보스만 챙기기',
    expedition: '`탐험` — 탐험 일지로 대탐험을 열고 고가 유적만 선별 폭발, 이동 경로에 다른 콘텐츠로 저점 수익 보완',
    deli:       '`환영` — 200% 구간은 사망 위험, 거울 안 몹 밀집·저항 확인',
    azmeri:     '`아즈메리 혼백` — 혼백의 손길에 닿은 몬스터 처치 시 혼백 강화 50%↑; `정화된 자의 선물`에서 `아즈메리 혼백` 선택 시 확률 100%↑·`성스러운 혼백` 확률 100%↑',
    shrine:     '`성소` — `정화된 자의 선물`에서 `성소` 선택 시 성소 확률 100%↑·버프 효과 50%↑·25% 확률 추가 효과 1개'
  };

  /** "증가/감소" 부호를 붙인 수치 문자열: 142 → '+142', -75 → '-75' */
  function mgSigned(n) { return (n > 0 ? '+' : '') + n; }

  /** 사전 대조용 정규화 — 소문자, 공백·문장부호 제거, 범위 표기는 앞 수치로 축약(loose=true면 모든 수치를 #으로) */
  function mgNorm(s, loose) {
    var x = String(s == null ? '' : s).toLowerCase();
    x = x.replace(/\(\s*(\d+)\s*[—–~-]\s*\d+\s*\)/g, '$1').replace(/(\d+)\s*[—–~-]\s*(\d+)/g, '$2');
    if (loose) x = x.replace(/\d+/g, '#');
    return x.replace(/[\s'".,·:;!?()\[\]{}_\-—–~\/]/g, '');
  }

  /**
   * analyzeMapGuide(text, dict?) — 인게임 아틀라스 지도 노드 설명을 규칙 기반으로 읽어 추천 세팅을 만든다.
   * dict(data/map_mods.json, 선택)를 넘기면 poe2db.tw/kr 1.0 지도 속성 사전과 대조해 정식 이름·카테고리·효과를 dictMatches로 돌려준다.
   * 반환: { empty, input, tags:[{key,label,tone}], categories:[key], facts:{...},
   *         verdict:{label,tone}, waystone:{tier,mods,priority[],avoid[],advice},
   *         tablets:{standard:[{name,detail}], alt:[{name,detail}]}, tips:[{tone,text}],
   *         dictMatches:[{name,category,effect,tags[],how}] }
   * tone: good | warn | bad | info | neutral | dict
   */
  function analyzeMapGuide(text, dict) {
    var raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    var src = raw.replace(/[ \t]+/g, ' ').trim();
    var res = {
      empty: !src, input: src,
      tags: [], categories: [],
      facts: {
        cleansed: false, cleansedPacks: null, immuredFury: false,
        itemRarity: null, gold: null, expPct: null,
        corrupted: false, vault: false, citadel: false,
        fracturedLake: false, fragmentedMirror: false, rareDuplicate: false, rarePct: null, rareDupCount: null,
        allMagic: false, monsterLevel: null, rareAffix: null, infiniteRevive: false, nonEquipDrop: false,
        hideout: false, obelisk: false, greed: false, waystoneModsAdded: null,
        ritual: false, breach: false, expedition: false, deli: false, azmeri: false, shrine: false
      },
      verdict: { label: '지도 특성을 붙여넣어 주세요', tone: 'neutral' },
      waystone: { tier: '', mods: '', priority: [], avoid: [], advice: '' },
      tablets: { standard: [], alt: [] },
      tips: [],
      dictMatches: []
    };
    if (res.empty) return res;

    var f = res.facts, tags = res.tags, cats = res.categories, tips = res.tips;
    function addTip(tone, t) { tips.push({ tone: tone, text: t }); }

    // ---------- 키워드 · 수치 파싱 (복수 동시 감지)
    f.cleansed = /정화된\s*몬스터\s*무리|정화됨|정화된\s*지역/.test(src);
    var mp = /정화된\s*몬스터\s*무리\s*(\d+)\s*개/.exec(src);
    if (f.cleansed && mp) f.cleansedPacks = parseInt(mp[1], 10);
    f.immuredFury = /유폐된\s*광분/.test(src);

    var m = /(?:발견하는\s*)?아이템의?\s*희귀도\s*\(?\s*(\d+)(?:\s*[—–~-]\s*\d+\s*)?\)?\s*%\s*(증가|감소)/.exec(src);
    if (m) f.itemRarity = (m[2] === '감소' ? -1 : 1) * parseInt(m[1], 10);
    m = /발견하는\s*골드\s*\(?\s*(\d+)(?:\s*[—–~-]\s*\d+\s*)?\)?\s*%\s*(증가|감소)/.exec(src);
    if (m) f.gold = (m[2] === '감소' ? -1 : 1) * parseInt(m[1], 10);
    m = /(?:몬스터가\s*주는\s*)?경험치(?:\s*획득(?:량)?)?\s*\(?\s*(\d+)(?:\s*[—–~-]\s*\d+\s*)?\)?\s*%\s*(감소|증가)/.exec(src);
    if (m) f.expPct = (m[2] === '감소' ? -1 : 1) * parseInt(m[1], 10);

    // 고유 지도 `분열된 호수` (`조각난 거울 포함` · `희귀 몬스터가 복제됨` · `희귀 몬스터 208% 증가`)
    f.fracturedLake = /조각난\s*거울|분열된\s*호수/.test(src);
    f.fragmentedMirror = f.fracturedLake;
    var rdm = /희귀\s*몬스터(?:가|를)?(?:\s*(\d+)\s*마리가)?\s*복제/.exec(src);
    f.rareDuplicate = !!rdm;
    if (rdm && rdm[1]) f.rareDupCount = parseInt(rdm[1], 10);
    m = /희귀\s*몬스터\s*\(?\s*(\d+)\s*(?:[—–~-]\s*\d+\s*)?\)?\s*%\s*증가/.exec(src);
    if (m) f.rarePct = parseInt(m[1], 10);

    // 1.0 지도 속성 범용 효과 패턴 (사전 이름 없이 효과만으로도 추천)
    f.allMagic = /모든\s*몬스터가\s*마법\s*이상으로\s*등장/.test(src);
    m = /몬스터\s*레벨\s*\+\s*(\d+)/.exec(src);
    if (m) f.monsterLevel = parseInt(m[1], 10);
    m = /희귀\s*몬스터가\s*(?:무작위\s*)?속성(?:\s*부여)?\s*(\d+)\s*개\s*추가\s*보유/.exec(src);
    if (m) f.rareAffix = parseInt(m[1], 10);
    f.infiniteRevive = /무한히\s*부활|무한으로?\s*부활|무제한(?:으로)?\s*부활/.test(src);
    f.nonEquipDrop = /장비\s*대신\s*다른\s*아이템|(?:장비|금화)가?\s*다른\s*아이템(?:으로|을)\s*교체/.test(src);
    f.hideout = /은신처/.test(src);
    f.obelisk = /정화의\s*오벨리스크/.test(src);
    f.greed = /커져가는\s*탐욕/.test(src);
    m = /무작위\s*경로석\s*속성\s*(\d+)\s*개\s*추가/.exec(src);
    if (m) f.waystoneModsAdded = parseInt(m[1], 10);

    f.corrupted = /타락/.test(src);
    f.vault = /금고/.test(src);
    f.citadel = /성채/.test(src);
    MG_MECH.forEach(function (x) { if (x.rx.test(src)) f[x.key] = true; });

    // ---------- poe2db.tw/kr 1.0 지도 속성 사전 대조 (dict = data/map_mods.json, 선택 인자)
    var dictHits = [];
    if (dict && typeof dict === 'object') {
      var dentries = Array.isArray(dict) ? dict : (Array.isArray(dict.entries) ? dict.entries : null);
      if (dentries && dentries.length) {
        function mgClauses(e) {
          return String(e && e.effect || '').split(/\s+\/\s+|\n|;/).map(function (c) { return c.trim(); })
            .filter(function (c) { return c.length >= 3; });
        }
        var srcLoose = mgNorm(src, true);
        var cfreq = {}, lfreq = {}, fi, ci, di;
        for (fi = 0; fi < dentries.length; fi++) {
          var fcl = mgClauses(dentries[fi]);
          for (ci = 0; ci < fcl.length; ci++) {
            var fce = mgNorm(fcl[ci], false), fcll = mgNorm(fcl[ci], true);
            if (fce.length >= 4) cfreq[fce] = (cfreq[fce] || 0) + 1;
            if (fcll.length >= 4) lfreq[fcll] = (lfreq[fcll] || 0) + 1;
          }
        }
        var lines = src.split('\n');
        var lineNorm = [];
        for (var lni = 0; lni < lines.length; lni++) {
          var leN = mgNorm(lines[lni], false);
          if (leN.length >= 4) lineNorm.push({ e: leN, l: mgNorm(lines[lni], true), raw: lines[lni] });
        }
        var seenDict = {};
        for (di = 0; di < dentries.length; di++) {
          var de = dentries[di];
          if (!de || !de.name) continue;
          var nameHit = false, nmNorm = mgNorm(de.name, true);
          if (nmNorm.length >= 2) {
            if (/\d/.test(de.name)) nameHit = mgNorm(src, false).indexOf(mgNorm(de.name, false)) >= 0;
            else nameHit = srcLoose.indexOf(nmNorm) >= 0;
          }
          var dcl = mgClauses(de), mcount = 0, total = 0, distinctive = false, li, lj;
          for (ci = 0; ci < dcl.length; ci++) {
            var ce = mgNorm(dcl[ci], false);
            if (ce.length < 4) continue;
            total++;
            var chit = false, cf = 0;
            for (li = 0; li < lineNorm.length && !chit; li++) {
              var le = lineNorm[li].e;
              if (ce === le || ce.indexOf(le) >= 0 || le.indexOf(ce) >= 0) { chit = true; cf = cfreq[ce] || 1; }
            }
            if (!chit && /\d+\s*[—–~-]\s*\d+/.test(dcl[ci])) {
              // 범위 수치(예: (20 — 30)개) 항목만 수치 무관 대조 허용 — 다만 입력 수치가 그 범위 안에 있어야 한다
              var cl = mgNorm(dcl[ci], true);
              if (cl.length >= 4) {
                var rnums = (dcl[ci].match(/\d+/g) || []).map(Number);
                var lo = Math.min.apply(null, rnums), hi = Math.max.apply(null, rnums);
                for (lj = 0; lj < lineNorm.length && !chit; lj++) {
                  var ll = lineNorm[lj].l;
                  if (!(cl === ll || cl.indexOf(ll) >= 0 || ll.indexOf(cl) >= 0)) continue;
                  var lnums = (lineNorm[lj].raw.match(/\d+/g) || []).map(Number);
                  var outRange = false;
                  for (var lk = 0; lk < lnums.length; lk++) { if (lnums[lk] < lo || lnums[lk] > hi) { outRange = true; break; } }
                  if (outRange) continue;
                  chit = true; cf = lfreq[cl] || 1;
                }
              }
            }
            if (chit) { mcount++; if (cf <= 2) distinctive = true; }
          }
          if (!nameHit && !(mcount > 0 && distinctive) && mcount < 2) continue;
          var dkey = de.name + '|' + (de.effect || '');
          if (seenDict[dkey]) continue;
          seenDict[dkey] = 1;
          dictHits.push({
            name: String(de.name), category: String(de.category || ''), effect: String(de.effect || ''),
            tags: Array.isArray(de.tags) ? de.tags.slice(0, 6) : [],
            how: nameHit ? 'name' : 'effect',
            score: (nameHit ? 100 : 0) + mcount * 10 + (total > 0 && mcount === total ? 5 : 0) - (total - mcount)
          });
        }
        dictHits.sort(function (a, b) { return b.score - a.score; });
        if (dictHits.length > 6) dictHits.length = 6;
        dictHits.forEach(function (h) { delete h.score; });
      }
    }
    res.dictMatches = dictHits;

    var matched = !!(f.cleansed || f.immuredFury || f.itemRarity != null || f.gold != null || f.expPct != null ||
      f.corrupted || f.vault || f.citadel || f.fracturedLake || f.rareDuplicate || f.rarePct != null ||
      f.allMagic || f.monsterLevel != null || f.rareAffix != null || f.infiniteRevive || f.nonEquipDrop ||
      f.hideout || f.obelisk || f.greed || f.waystoneModsAdded != null ||
      f.ritual || f.breach || f.expedition || f.deli || f.azmeri || f.shrine || dictHits.length > 0);

    // ---------- 태그 배지 (표시 순서 고정: 정화 → 유폐된 광분 → 골드 → 희귀도 → 경험치 → 금고 → 성채 → 타락 → 콘텐츠)
    if (matched) {
      if (f.cleansed) { cats.push('cleansed'); tags.push({ key: 'cleansed', label: '정화됨' + (f.cleansedPacks != null ? ' · ' + f.cleansedPacks + '무리' : ''), tone: 'good' }); }
      if (f.immuredFury) { cats.push('immuredFury'); tags.push({ key: 'immuredFury', label: '유폐된 광분', tone: 'warn' }); }
      if (f.gold != null) { cats.push('gold'); tags.push({ key: 'gold', label: '골드 ' + mgSigned(f.gold) + '%', tone: f.gold >= 0 ? 'warn' : 'bad' }); }
      if (f.itemRarity != null) { cats.push('itemRarity'); tags.push({ key: 'itemRarity', label: '희귀도 ' + mgSigned(f.itemRarity) + '%', tone: f.itemRarity >= 0 ? 'info' : 'bad' }); }
      if (f.expPct != null) { cats.push('exp'); tags.push({ key: 'exp', label: '경험치 ' + mgSigned(f.expPct) + '%', tone: f.expPct < 0 ? 'warn' : 'good' }); }
      if (f.vault) { cats.push('vault'); tags.push({ key: 'vault', label: '금고', tone: 'info' }); }
      if (f.citadel) { cats.push('citadel'); tags.push({ key: 'citadel', label: '성채', tone: 'warn' }); }
      if (f.corrupted) { cats.push('corrupted'); tags.push({ key: 'corrupted', label: '타락', tone: 'bad' }); }
      if (f.fracturedLake) { cats.push('fracturedLake'); tags.push({ key: 'fracturedLake', label: '분열된 호수', tone: 'good' }); }
      if (f.fragmentedMirror) { cats.push('fragmentedMirror'); tags.push({ key: 'fragmentedMirror', label: '조각난 거울', tone: 'good' }); }
      if (f.rareDuplicate) { cats.push('rareDuplicate'); tags.push({ key: 'rareDuplicate', label: f.rareDupCount ? '희귀 복제 ×' + f.rareDupCount : '희귀 복제', tone: 'good' }); }
      if (f.rarePct != null) { cats.push('rarePct'); tags.push({ key: 'rarePct', label: '희귀 몬스터 +' + f.rarePct + '%', tone: 'good' }); }
      if (f.allMagic) { cats.push('allMagic'); tags.push({ key: 'allMagic', label: '전원 마법+', tone: 'good' }); }
      if (f.monsterLevel != null) { cats.push('monsterLevel'); tags.push({ key: 'monsterLevel', label: '몬스터 레벨 +' + f.monsterLevel, tone: 'good' }); }
      if (f.rareAffix != null) { cats.push('rareAffix'); tags.push({ key: 'rareAffix', label: '희귀 속성 +' + f.rareAffix, tone: 'good' }); }
      if (f.infiniteRevive) { cats.push('infiniteRevive'); tags.push({ key: 'infiniteRevive', label: '무한 부활', tone: 'good' }); }
      if (f.nonEquipDrop) { cats.push('nonEquipDrop'); tags.push({ key: 'nonEquipDrop', label: '장비 외 드롭', tone: 'info' }); }
      if (f.hideout) { cats.push('hideout'); tags.push({ key: 'hideout', label: '은신처', tone: 'good' }); }
      if (f.obelisk) { cats.push('obelisk'); tags.push({ key: 'obelisk', label: '정화의 오벨리스크', tone: 'info' }); }
      if (f.greed) { cats.push('greed'); tags.push({ key: 'greed', label: '커져가는 탐욕', tone: 'warn' }); }
      if (f.waystoneModsAdded != null) { cats.push('waystoneModsAdded'); tags.push({ key: 'waystoneModsAdded', label: '경로석 속성 +' + f.waystoneModsAdded, tone: 'info' }); }
      dictHits.forEach(function (h) {
        var dl = (h.name === h.category || !h.category) ? h.name : h.name + ' · ' + h.category;
        var dup = tags.some(function (t) { return t.label === dl || t.label === h.name; });
        if (!dup) { cats.push('dict'); tags.push({ key: 'dict', label: dl, tone: 'dict' }); }
      });
      MG_MECH.forEach(function (x) {
        if (!f[x.key]) return;
        cats.push(x.key);
        tags.push({ key: x.key, label: x.label, tone: 'info' });
      });
    } else {
      tags.push({ key: 'none', label: '일반 지도', tone: 'neutral' });
    }

    // ---------- 추천 경로석
    var ws = res.waystone;
    var irPos = f.itemRarity != null && f.itemRarity > 0;
    if (f.fracturedLake) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['아이템 희귀도', '몬스터 희귀도', '몬스터 효율'];
      ws.avoid = ['부활 0', '치명타', '추가 카오스'];
      ws.advice = '`분열된 호수` 고유 지도 — 각 `조각난 거울`에서 `황혼`·`석양`·`음영`·`어둑한` 반지·목걸이 희귀 아이템 1개씩! 경로석에 `아이템 희귀도 · 몬스터 희귀도 · 몬스터 효율`을 몰아주고, 아틀라스 `바스러진 질문`으로 추가 드롭을 노려요.';
    } else if (f.rareDuplicate || f.rarePct != null) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['아이템 희귀도', '몬스터 희귀도', '몬스터 효율'];
      ws.avoid = ['부활 0', '치명타', '추가 카오스'];
      ws.advice = f.rareDuplicate
        ? '`희귀 몬스터가 복제됨` — 희귀 몹이 2배로 쏟아지는 초대박 옵션! `아이템 희귀도 · 몬스터 희귀도` 효율 폭증, 단 떼로 몰려와 사망 위험↑ (`부활 0`·`치명타`·`추가 카오스` 주의).'
        : '희귀 몬스터 +' + f.rarePct + '% — ' + (f.rarePct >= 100 ? '특급 희귀도 맵! ' : '') + '`아이템 희귀도 · 몬스터 희귀도 · 몬스터 효율` 집중.';
    } else if (f.vault) {
      ws.tier = 'T15 (싼 것)';
      ws.mods = '6모드 이상이면 서판 3슬롯';
      ws.priority = ['아이템 희귀도 (있으면 좋음)', '무리 규모', '몬스터 효율'];
      ws.avoid = ['비싼 4카+ 경로석', '경로석 출현 확률 135%+ (성채용)'];
      ws.advice = '싼 T15 경로석 하나 넣고, 맵 안에서 금고 상자에 직접 `연금술 → 엑잘` 크래프팅!';
    } else if (f.citadel) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['경로석 출현 확률 135%+', '몬스터 희귀도', '몬스터 효율'];
      ws.avoid = ['부활 0', '치명타 · 관통 · 회복량 감소'];
      ws.advice = '`경로석 출현 확률 135%+` 고가 경로석 투입 구간 — 위기 조각 추가 드롭을 노려요.';
    } else if (f.cleansed) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = irPos ? ['몬스터 희귀도', '몬스터 효율', '무리 규모'] : ['몬스터 희귀도', '몬스터 효율', '아이템 희귀도'];
      ws.avoid = ['부활 0', '치명타 · 관통 · 회복량 감소'];
      ws.advice = irPos
        ? '맵에 이미 아이템 희귀도 ' + mgSigned(f.itemRarity) + '% — 경로석 `아이템 희귀도`는 욕심 줄이고 `몬스터 희귀도 · 효율 · 무리 규모` 집중!'
        : '`부활 0` 타락 맵은 사망 시 지도 증발 주의 — 저항 풀캡 확인 후 진입.';
    } else if (irPos) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '무리 규모'];
      ws.avoid = ['부활 0'];
      ws.advice = '경로석 `아이템 희귀도` 욕심 줄이고 `몬스터 희귀도 · 효율 · 무리 규모` 집중!';
    } else if (f.itemRarity != null && f.itemRarity < 0) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['아이템 희귀도', '몬스터 희귀도', '몬스터 효율'];
      ws.avoid = ['부활 0'];
      ws.advice = '맵 아이템 희귀도 ' + mgSigned(f.itemRarity) + '% 감소 — 경로석 `아이템 희귀도`로 보완하거나 다른 맵에 쓰기.';
    } else if (f.gold != null && f.gold > 0) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['무리 규모', '몬스터 희귀도', '몬스터 효율'];
      ws.avoid = ['부활 0'];
      ws.advice = '골드 리필 겸용 맵 — 수수료·크래프팅으로 골드가 마르면 여기서 채우기.';
    } else if (f.expPct != null && f.expPct < 0) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '아이템 희귀도'];
      ws.avoid = ['부활 0'];
      ws.advice = '레벨업 포기 — 드롭/파밍 전용 (부캐·레벨 여유 시 권장).';
    } else if (f.corrupted) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '무리 규모'];
      ws.avoid = ['부활 0', '최대 저항 감소 · 관통 · 회복량 감소'];
      ws.advice = '타락 속성 주의 — 사망 시 지도 증발, 6모드+·저항 풀캡 확인 후 진입.';
    } else if (f.allMagic) {
      ws.tier = 'T15';
      ws.mods = '6모드+ (서판 3슬롯 개방)';
      ws.priority = ['무리 규모', '몬스터 효율', '아이템 희귀도'];
      ws.avoid = ['부활 0', '치명타 · 관통'];
      ws.advice = '`전원 마법+` 꿀맵 — 몬스터가 전부 마법 이상이라 경험치·드롭·마법 몬스터 희귀도가 함께 오릅니다. 경로석은 `무리 규모 · 몬스터 효율 · 아이템 희귀도` 6모드+로, 아틀라스 `영겁의 오염`(마법 몬스터 110% 증폭)과 시너지!';
    } else if (f.infiniteRevive) {
      ws.tier = 'T15';
      ws.mods = '8모드 (타락 포함 풀모드)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '아이템 희귀도'];
      ws.avoid = ['부활 횟수 감소'];
      ws.advice = '`무한 부활` — 죽어도 계속 부활하니 부담 없이 고티어·고위험 8모드 경로석을 투입해도 됩니다! 지도 완료 조건만 확인.';
    } else if (f.rareAffix != null) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['아이템 희귀도', '몬스터 희귀도', '몬스터 효율'];
      ws.avoid = ['부활 0', '치명타', '추가 카오스'];
      ws.advice = '`희귀 속성 +' + f.rareAffix + '` — 희귀 몬스터가 속성을 더 달고 나와 효율·희귀도↑, 단 난이도도 올라가 저항 풀캡·`부활 0` 주의.';
    } else if (f.hideout) {
      ws.tier = 'T15 (싼 것)';
      ws.mods = '6모드 이상이면 서판 3슬롯';
      ws.priority = ['아이템 희귀도 (있으면 좋음)', '몬스터 효율', '무리 규모'];
      ws.avoid = ['비싼 4카+ 경로석'];
      ws.advice = '`은신처` 맵 — 전멸시키면 개인 은신처가 해금됩니다. 싼 경로석으로 돌고, 이미 해금한 은신처면 가볍게.';
    } else if (f.nonEquipDrop) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 효율', '무리 규모', '아이템 희귀도'];
      ws.avoid = ['부활 0'];
      ws.advice = '`장비 외 드롭` — 장비 대신 화폐·특수 아이템이 떨어지는 맵! 화폐/특수 아이템 파밍 전용으로 쓰고 장비 파밍 맵과 분리하세요.';
    } else if (f.obelisk) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['아이템 희귀도', '몬스터 희귀도', '몬스터 효율'];
      ws.avoid = ['부활 0'];
      ws.advice = '`정화의 오벨리스크` — 정화된 지역의 추가 효과. 정화된 몬스터 무리·`분열의 오브` 파밍과 함께.';
    } else if (f.greed) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '아이템 희귀도'];
      ws.avoid = ['부활 0', '치명타', '추가 카오스'];
      ws.advice = '`커져가는 탐욕` — 플레이어 디벞이 붙는 맵, 위험 옵션과 겹치면 피하기.';
    } else if (f.monsterLevel != null) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '아이템 희귀도'];
      ws.avoid = ['부활 0'];
      ws.advice = '`몬스터 레벨 +' + f.monsterLevel + '` — 고티어 베이스·상위 드롭 파밍 구간. 레벨이 오를수록 상위 베이스 아이템이 나옵니다.';
    } else if (f.expPct != null && f.expPct > 0) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['아이템 희귀도', '몬스터 희귀도', '몬스터 효율'];
      ws.avoid = ['부활 0'];
      ws.advice = '`경험치 +' + f.expPct + '%` — 레벨업 꿀맵! `아이템 희귀도 · 몬스터 희귀도`를 같이 챙겨 경험치와 드롭을 동시에.';
    } else if (f.waystoneModsAdded != null) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '아이템 희귀도'];
      ws.avoid = ['부활 0'];
      ws.advice = '`무작위 경로석 속성 +' + f.waystoneModsAdded + '` — 경로석에 무작위 속성이 더 붙는 맵.';
    } else if (!matched) {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '무리 규모'];
      ws.avoid = ['부활 0'];
      ws.advice = 'T15 · 0카 일반맵은 직접 돌기, 4카+ 경로석은 판매 또는 성채/정화용 보관';
    } else {
      ws.tier = 'T15';
      ws.mods = '6모드 이상 (서판 3슬롯 개방)';
      ws.priority = ['몬스터 희귀도', '몬스터 효율', '무리 규모'];
      ws.avoid = ['부활 0'];
      ws.advice = 'T15 · 6모드 이상(서판 3슬롯 개방)에 몬스터 희귀도 · 효율 · 무리 규모 — 이미 찍힌 콘텐츠 서판 방향은 아래 추천 참고.';
    }

    // ---------- 추천 서판 3장 (정석 + 대체)
    var standard = [], alt = [];
    if (f.fracturedLake) {
      standard.push({ name: '희귀 몬스터 수 · 몬스터 희귀도 서판 ×3', detail: '`희귀 몬스터 수` 25~35%↑ · `몬스터 희귀도` 15~20%↑ (`심연 서판`) — `바스러진 질문`의 1% 추가 드롭은 희귀 몬스터 수가 핵심 (고유 지도에는 의식·균열 같은 추가 콘텐츠·금고·성소는 붙지 않음)' });
      alt.push({ name: '의식 / 균열 서판 ×3 또는 심연 / 환영 서판 조합', detail: '이미 찍힌 `의식`·`균열` 서판 또는 `심연`·`환영` 서판 3장으로 대체 — `희귀 몬스터 수`·`몬스터 희귀도` 증가 위주' });
    } else if (f.rareDuplicate || f.rarePct != null) {
      standard.push({ name: '희귀 몬스터 수 · 몬스터 희귀도 서판 ×3', detail: '`희귀 몬스터 수` 25~35%↑ · `몬스터 희귀도` 15~20%↑ (`심연 서판`) — 희귀 몬스터가 많을수록 이 맵 옵션의 효율이 커짐' });
      alt.push({ name: '의식 / 균열 서판 ×3 또는 심연 / 환영 서판 조합', detail: '이미 찍힌 `의식`·`균열` 또는 `심연`·`환영` 서판 3장 — `희귀 몬스터 수`·`몬스터 희귀도` 위주' });
    }
    if (f.cleansed) {
      standard.push({ name: '심연 서판 ×3', detail: '`희귀 몬스터 수` 25~35%↑ · `몬스터 희귀도` 15~20%↑ (덤: `심연의 나락 도달 확률` 18~20% → 지하 `빛의 징조`)' });
      alt.push({ name: '의식 / 균열 서판 ×3', detail: '`심연` 아틀라스 0P면 이미 찍힌 콘텐츠 서판 3장으로 대체 — 희귀 몹 수·몹 수 위주' });
    }
    if (f.vault) {
      standard.push({ name: '금고 추가 등장 서판 + 아이템 희귀도 서판', detail: '`지도에 금고 (1~2)개 추가 등장` · `지도에서 발견하는 아이템 희귀도 (8~12)% 증가`' });
      alt.push({ name: '남는 서판 또는 생략', detail: '핵심은 서판보다 맵 안 금고 상자 크래프팅' });
    }
    if (f.citadel) {
      standard.push({ name: '남는 서판 3장 (비싼 서판은 아끼기)', detail: '성채 핵심은 `경로석 출현 확률 135%+` 경로석' });
    }
    if (f.allMagic) {
      standard.push({ name: '무리 규모 · 몬스터 효율 서판 ×3', detail: '`무리 규모`·`몬스터 효율`·`희귀 몬스터 수` 위주 서판 3장 — 마법 몬스터가 많을수록 경험치·드롭 이득' });
      alt.push({ name: '의식 / 균열 서판 ×3', detail: '이미 찍힌 콘텐츠 서판 3장으로 대체 — 마법 몬스터 밀도↑' });
    } else if (f.infiniteRevive) {
      standard.push({ name: '고위험 8모드용 서판 ×3', detail: '`몬스터 희귀도`·`몬스터 효율`·`무리 규모` 위주 3장 — 부활 부담이 없으니 비싼 서판도 아낌없이' });
    } else if (f.rareAffix != null) {
      standard.push({ name: '희귀 몬스터 수 · 몬스터 희귀도 서판 ×3', detail: '`희귀 몬스터 수` 25~35%↑ · `몬스터 희귀도` 15~20%↑ — 희귀 속성 몬스터가 많을수록 이득' });
    }
    var primary = standard.length > 0;
    MG_MECH.forEach(function (x) {
      if (!f[x.key]) return;
      (primary ? alt : standard).push(MG_MECH_TABLET[x.key]);
    });
    if (!standard.length) {
      standard.push({ name: '서판 없이 (또는 이미 찍힌 콘텐츠 서판)', detail: '0카 일반맵엔 비싼 서판을 아끼고, 의식·균열 등 포인트를 찍은 서판 3장만' });
    }
    res.tablets = { standard: standard, alt: alt };

    // ---------- 주의 · 핵심 팁
    if (f.fracturedLake) {
      addTip('tip', '`분열된 호수` 고유 지도 — 각 `조각난 거울`에서 `황혼`·`석양`·`음영`·`어둑한` 반지·목걸이 희귀 아이템 1개씩 제공');
      addTip('tip', '아틀라스 `바스러진 질문` (`분열된 호수` 진입 후 활성) — 지도 내 희귀 몬스터가 1% 확률로 `조각난 거울` 장신구 아이템을 추가로 떨어뜨림');
    }
    if (f.rareDuplicate) addTip('tip', '`희귀 몬스터가 복제됨` — 희귀 몬스터가 2배로 쏟아지는 초대박 옵션! `아이템 희귀도`·`몬스터 희귀도` 효율 폭증, 단 떼로 몰려와 사망 위험↑ (`부활 0`·`치명타`·`추가 카오스` 주의)');
    if (f.rarePct != null) {
      if (f.rarePct >= 100) addTip('tip', '희귀 몬스터 +' + f.rarePct + '% — 100% 이상 특급 희귀도 맵! `아이템 희귀도`·`몬스터 희귀도`·`몬스터 효율` 집중');
      else addTip('tip', '희귀 몬스터 +' + f.rarePct + '% — 희귀 몬스터 수 보너스');
    }
    if (f.fracturedLake || f.rareDuplicate) addTip('warn', '복제된 희귀 몬스터가 떼로 몰려옵니다 — `부활 0`·`치명타`·`추가 카오스` 옵션은 피하고 저항 풀캡 확인 후 진입');
    if (f.cleansed) {
      if (f.cleansedPacks != null) {
        var pkNote = f.cleansedPacks >= 28 ? ' (최대 30에 가까움!)' : (f.cleansedPacks >= 20 && f.cleansedPacks <= 30 ? ' (범위 20~30)' : '');
        addTip('tip', '정화된 몬스터 무리 ' + f.cleansedPacks + '개 추가 등장' + pkNote + ' — `분열의 오브` 파밍 핵심!');
      }
      addTip('tip', '`땅 치유하기` — 정화된 몬스터의 `분열의 오브` 드롭 확률↑ + 정화된 몬스터 무리 +8 (아틀라스 검색: `땅 치유하기`)');
      addTip('tip', '`정화된 자의 선물` → `소환의 원` 선택 — 소환의 원 보스가 5% 확률로 `분열의 오브` (같은 노드에서 성소 / 아즈메리 혼백 중 택1 · 둘 다 `불타는 거석` 완료 후 75레벨 이상 지역 적용)');
      addTip('warn', '`부활 0` 타락 맵은 사망 시 지도 증발 주의 — 저항 풀캡·위험 옵션 확인 후 진입');
    }
    if (f.immuredFury) addTip('tip', '`유폐된 광분` 등장 — 정화 보스라 잡으면 화폐 드롭(희귀도 기반) 기대');
    if (f.gold != null) {
      if (f.gold > 0) addTip('tip', '골드 ' + mgSigned(f.gold) + '% — 거래소 수수료·크래프팅으로 골드가 마르면 이 맵으로 리필');
      else if (f.gold < 0) addTip('warn', '골드 ' + mgSigned(f.gold) + '% — 골드가 오히려 줄어드는 맵');
    }
    if (f.itemRarity != null) {
      if (f.itemRarity > 0) addTip('tip', '아이템 희귀도 ' + mgSigned(f.itemRarity) + '% — 경로석 `아이템 희귀도` 욕심 줄이고 `몬스터 희귀도 · 효율 · 무리 규모` 집중 권장');
      else if (f.itemRarity < 0) addTip('warn', '아이템 희귀도 ' + mgSigned(f.itemRarity) + '% — 경로석 `아이템 희귀도`로 보완하거나 다른 맵에 쓰기');
    }
    if (f.expPct != null) {
      if (f.expPct < 0) addTip('warn', '경험치 획득 ' + mgSigned(f.expPct) + '% — 레벨업 포기 · 드롭/파밍 전용 (부캐/레벨 여유 시 권장)');
      else if (f.expPct > 0) addTip('tip', '경험치 획득 ' + mgSigned(f.expPct) + '% — 레벨업 꿀맵!');
    }
    if (f.vault) {
      addTip('tip', '경로석 자체에 금고 전용 옵션·매찬 미적용 — 싼 T15 넣고 맵 안에서 `연구자`·`화려한`·`보석 상인`·`지도제작자` 금고에 직접 `연금술 → 엑잘` 크래프팅!');
      addTip('tip', '노릴 접미어: `수량 증폭`(연구자·지도제작자 최고) · `희귀도 증폭`(화려한·보석 상인 최고) — 일반·대장장이·방어구 장인 금고는 가볍게');
      addTip('info', '아틀라스 `적의 보물`(희귀 금고 접미어 +1 · 20% 확률 보안 금고) · `공생하는 금고들`(15% 확률로 두 번 열기) 확인');
      addTip('warn', '금고가 `타락함`이면 화폐 부착 불가 — 타락 안 붙은 맵에서 상자 크래프팅');
    }
    if (f.citadel) {
      addTip('tip', '`경로석 출현 확률 135%+` 고가 경로석 투입 구간 — 성채 보스는 위기 조각을 드랍하고, 경로석 출현 확률이 오르면 일정 확률로 위기 조각이 추가로 드랍');
      addTip('info', '구리의 성채=빛바랜 위기 조각 · 철의 성채=고대 위기 조각 · 돌의 성채=풍화된 위기 조각 (15등급 이상 경로석 진입)');
    }
    if (f.corrupted) addTip('warn', '타락 지역 — 타락 속성 주의, 6모드+ 및 사망 주의 (`부활 0`이면 지도 증발)');
    if (f.allMagic) {
      addTip('tip', '`전원 마법+` — 마법 이상 몬스터만 등장해 경험치·드롭·마법 몬스터 희귀도↑ 꿀맵!');
      addTip('tip', '아틀라스 `영겁의 오염` — `마법 몬스터 110% 증폭`·`몬스터 속성 하나당 마법 몬스터가 떨어뜨리는 아이템 희귀도 5% 증가`·`방사능 노출 선도자 서판` 발견 (poe2db 1.0 실존 노드)');
    }
    if (f.monsterLevel != null) addTip('tip', '`몬스터 레벨 +' + f.monsterLevel + '` — 고티어 베이스·상위 드롭 파밍 구간');
    if (f.rareAffix != null) {
      addTip('tip', '`희귀 속성 +' + f.rareAffix + '` — 희귀 몬스터가 무작위 속성을 추가로 보유해 효율·희귀도↑');
      addTip('warn', '희귀 몬스터가 속성을 더 달고 나와 난이도↑ — 저항 풀캡·`부활 0` 주의');
    }
    if (f.infiniteRevive) {
      addTip('tip', '`무한히 부활` — 부담 없이 고티어·고위험 8모드 경로석 투입 가능!');
      addTip('info', '단, 부활 횟수 소모 옵션·지도 완료 조건은 확인하고 진입');
    }
    if (f.nonEquipDrop) addTip('tip', '`장비 외 드롭` — 장비 대신 화폐·특수 아이템이 떨어지는 맵! 화폐/특수 아이템 파밍용으로 분리');
    if (f.hideout) {
      addTip('tip', '`은신처` — 지역의 적을 전멸시키면 개인 은신처 해금!');
      addTip('info', '이미 해금한 은신처라면 싼 경로석으로 가볍게');
    }
    if (f.obelisk) addTip('tip', '`정화의 오벨리스크` — 정화된 지역 추가 효과, 정화된 몬스터 무리·`분열의 오브` 파밍과 함께');
    if (f.greed) addTip('warn', '`커져가는 탐욕` — 플레이어가 보유하는 디벞, 위험 옵션과 겹치면 주의');
    if (f.waystoneModsAdded != null) addTip('tip', '`무작위 경로석 속성 +' + f.waystoneModsAdded + '` — 경로석에 무작위 속성이 추가되는 맵');
    if (dictHits.length) addTip('info', '📖 poe2db 1.0 사전 매칭 — ' + dictHits.map(function (h) { return '`' + h.name + '` (' + h.category + ')'; }).join(' · '));
    MG_MECH.forEach(function (x) { if (f[x.key]) addTip('tip', MG_MECH_TIP[x.key]); });
    if (!matched) {
      addTip('info', '지도 특성 문구를 그대로 붙여넣으면 정화·골드·희귀도·경험치·금고·성채·타락·콘텐츠를 자동으로 분류해 드려요');
    }

    // ---------- 한 줄 요약
    var label, tone;
    if (f.fracturedLake) {
      if (f.rareDuplicate || (f.rarePct != null && f.rarePct >= 100)) { label = '분열된 호수 — 특급 희귀도 맵'; tone = 'good'; }
      else { label = '분열된 호수 — 조각난 거울 파밍'; tone = 'good'; }
    }
    else if (f.rareDuplicate) { label = (f.rarePct != null && f.rarePct >= 100) ? '희귀 복제 — 특급 희귀도 맵' : '희귀 복제 — 초대박 희귀도 맵'; tone = 'good'; }
    else if (f.rarePct != null && f.rarePct >= 100) { label = '특급 희귀도 맵 — 희귀 몬스터 +' + f.rarePct + '%'; tone = 'good'; }
    else if (f.rarePct != null) { label = '희귀 몬스터 +' + f.rarePct + '% 맵'; tone = 'info'; }
    else if (f.cleansed) {
      if (irPos) { label = '정화 + 희귀도 꿀맵'; tone = 'good'; }
      else if (f.gold != null && f.gold > 0) { label = '정화 + 골드 꿀맵'; tone = 'good'; }
      else { label = '정화 맵 — 분열의 오브 파밍'; tone = 'good'; }
    } else if (f.vault) { label = '금고 맵 — 상자 크래프팅'; tone = 'good'; }
    else if (f.citadel) { label = '성채 — 위기 조각 파밍'; tone = 'good'; }
    else if (f.corrupted) { label = '타락 지역 — 사망 주의'; tone = 'warn'; }
    else if (f.expPct != null && f.expPct < 0) { label = '경험치 포기 — 드롭/파밍 전용'; tone = 'warn'; }
    else if (irPos) { label = '아이템 희귀도 맵'; tone = 'info'; }
    else if (f.gold != null && f.gold > 0) { label = '골드 리필 맵'; tone = 'info'; }
    else if (f.immuredFury) { label = '유폐된 광분 — 정화 보스'; tone = 'good'; }
    else if (f.allMagic) { label = '전원 마법+ — 경험치·드롭·마법 몬스터 희귀도↑ 꿀맵'; tone = 'good'; }
    else if (f.infiniteRevive) { label = '무한 부활 — 고위험 8모드 가능'; tone = 'good'; }
    else if (f.rareAffix != null) { label = '희귀 속성 +' + f.rareAffix + ' — 효율·희귀도↑ (난이도 주의)'; tone = 'good'; }
    else if (f.hideout) { label = '은신처 — 전멸 시 개인 은신처 해금'; tone = 'good'; }
    else if (f.nonEquipDrop) { label = '장비 외 드롭 — 화폐/특수 파밍'; tone = 'info'; }
    else if (f.monsterLevel != null) { label = '몬스터 레벨 +' + f.monsterLevel + ' — 고티어 파밍'; tone = 'info'; }
    else if (f.expPct != null && f.expPct > 0) { label = '경험치 +' + f.expPct + '% — 레벨업 꿀맵'; tone = 'good'; }
    else if (f.obelisk) { label = '정화의 오벨리스크 — 정화 추가 효과'; tone = 'info'; }
    else if (f.greed) { label = '커져가는 탐욕 — 주의'; tone = 'warn'; }
    else if (f.waystoneModsAdded != null) { label = '경로석 속성 +' + f.waystoneModsAdded + ' — 추가 경로석 속성'; tone = 'info'; }
    else if (res.dictMatches.length) { label = '사전 매칭 — ' + res.dictMatches[0].name + (res.dictMatches.length > 1 ? ' 외 ' + (res.dictMatches.length - 1) : ''); tone = 'info'; }
    else {
      var mechNames = [];
      MG_MECH.forEach(function (x) { if (f[x.key]) mechNames.push(x.label); });
      if (mechNames.length) { label = '콘텐츠 맵 — ' + mechNames.join(' · '); tone = 'info'; }
      else { label = '일반 지도 — 특수 특성 미감지'; tone = 'neutral'; }
    }
    res.verdict = { label: label, tone: tone };
    return res;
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
    gradeWaystone: gradeWaystone, analyzeText: analyzeText,
    MAP_GUIDE_EXAMPLES: MAP_GUIDE_EXAMPLES, analyzeMapGuide: analyzeMapGuide
  };
});
