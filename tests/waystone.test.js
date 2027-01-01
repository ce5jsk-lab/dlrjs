/* tests/waystone.test.js — 🗺️ 경로석 정규식 생성기 + 가치 판별기 단위 테스트 (Node 20+ 내장 test runner, 외부 패키지 0)
 *
 * 실행: node --test tests/*.test.js   (또는 node --test tests/waystone.test.js)
 * 검증 범위
 *  - minPercentRegex(n): 1~999 전 범위 매칭/비매칭 전수, POE2WAY 실측 5카 원문 문자 단위 재현
 *  - 프리셋 8종 생성·컴파일·길이·단조성, 커스텀 옵션 빌더(AND/OR·등급·위험 옵션 제외)
 *  - MEASURED_RULES(실측 조건표 72개) 무결성과 판별기(하한 P10 / 보통 P50)
 *  - 실제 인게임 표본 3장(망가진 나침반·몽환의 궤적·신비한 진전) 파싱·위험 옵션 감지·등급 판정
 *  - Ctrl+C(메타 줄 없음) / Ctrl+Alt+C(메타 줄 있음) 호환, 여러 장 연속 붙여넣기 분리
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../waystone.js');

// ---------------------------------------------------------------- helpers
/** PoE 창고 검색문을 흉내 낸다: "따옴표 용어" 는 모두 매칭(AND), !용어 는 비매칭. */
function poeTerms(pattern) {
  const pos = [], neg = [];
  const re = /"([^"]+)"/g;
  let m;
  while ((m = re.exec(pattern))) pos.push(m[1]);
  const rest = pattern.replace(/"[^"]+"/g, ' ').trim();
  if (rest) rest.split(/\s+/).forEach((t) => { if (t[0] === '!') neg.push(t.slice(1)); });
  return { pos, neg };
}
function poeMatches(pattern, text) {
  const { pos, neg } = poeTerms(pattern);
  for (const t of pos) assert.ok(new RegExp(t), '용어가 정규식으로 컴파일돼야 한다: ' + t);
  for (const t of pos) if (!new RegExp(t).test(text)) return false;
  for (const t of neg) if (new RegExp(t).test(text)) return false;
  return true;
}

const STAT_LABEL = {};
W.STATS.forEach((s) => { STAT_LABEL[s.key] = s.label; });

/** 합성 경로석 텍스트(실제 인게임 한글 포맷과 같은 골격). stats: {key: number|null} */
function synthWaystone(stats, opts = {}) {
  const tier = opts.tier != null ? opts.tier : 15;
  const lines = ['아이템 종류: 경로석', '아이템 희귀도: 희귀', opts.name || '테스트 경로석', '경로석 (' + tier + '등급)'];
  if (opts.corrupted) lines.push('타락');
  lines.push('--------', '몬스터 레벨: 79', '부활 횟수: 0 (augmented)');
  W.STATS.forEach((s) => {
    const v = stats[s.key];
    if (typeof v === 'number') lines.push(s.label + ': +' + v + '% (augmented)');
  });
  lines.push('--------', '아이템 레벨: 80', '--------');
  (opts.mods || []).forEach((t) => lines.push(t));
  lines.push('--------', '지도 장치에서 사용하면 지도 안으로 이동할 수 있습니다. 경로석은 한 번만 사용할 수 있습니다.');
  return lines.join('\n');
}

function ruleByConds(conds) {
  const sig = JSON.stringify(conds);
  const r = W.MEASURED_RULES.find((x) => JSON.stringify(x.conds) === sig);
  assert.ok(r, '규칙을 찾지 못함: ' + sig);
  return r;
}

const [COMPASS, DREAM, PROGRESS] = W.EXAMPLES;

// ================================================================ 1. minPercentRegex
test('minPercentRegex: 예시 형태(32·110·135 등)가 POE2WAY 실측 표기와 같다', () => {
  assert.equal(W.minPercentRegex(32), '(3[2-9]|[4-9]\\d|\\d{3,})');
  assert.equal(W.minPercentRegex(110), '(1[1-9]\\d|[2-9]\\d\\d)');
  assert.equal(W.minPercentRegex(135), '(13[5-9]|1[4-9]\\d|[2-9]\\d\\d)');
  assert.equal(W.minPercentRegex(30), '([3-9]\\d|\\d{3,})');
  assert.equal(W.minPercentRegex(50), '([5-9]\\d|\\d{3,})');
  assert.equal(W.minPercentRegex(10), '([1-9]\\d|\\d{3,})');
  assert.equal(W.minPercentRegex(1), '([1-9]|\\d{2,})');
  assert.equal(W.minPercentRegex(5), '([5-9]|\\d{2,})');
  assert.equal(W.minPercentRegex(25), '(2[5-9]|[3-9]\\d|\\d{3,})');
  assert.equal(W.minPercentRegex(45), '(4[5-9]|[5-9]\\d|\\d{3,})');
  assert.equal(W.minPercentRegex(70), '([7-9]\\d|\\d{3,})');
  assert.equal(W.minPercentRegex(95), '(9[5-9]|\\d{3,})');
});

test('minPercentRegex: 경계값 전수 검증 (1~999 전 범위 매칭/비매칭 + 100 미만은 1000+ 도 포함)', () => {
  const ns = [1, 5, 10, 18, 25, 30, 32, 45, 50, 70, 95, 100, 105, 110, 135, 150, 200, 999];
  for (const n of ns) {
    const src = W.minPercentRegex(n);
    assert.doesNotThrow(() => new RegExp(src), n + ' 정규식 컴파일');
    assert.ok(!/\(\||\|\||\|\)/.test(src), n + ': 빈 대안 없음');
    const rx = new RegExp('^' + src + '%$');
    for (let v = 1; v <= 999; v++) {
      assert.equal(rx.test(v + '%'), v >= n, `n=${n}, v=${v}`);
    }
    if (n < 100) {
      // 1~2자리 기준은 \d{3,} 로 1000% 이상도 덮는다
      for (const v of [1000, 1001, 1234, 9999]) assert.equal(rx.test(v + '%'), true, `n=${n}, v=${v}`);
    }
  }
  // 4자리 기준도 동작한다
  const r1000 = new RegExp('^' + W.minPercentRegex(1000) + '%$');
  for (const v of [999, 1000, 1005, 1099, 1100, 2000, 9999, 10000]) assert.equal(r1000.test(v + '%'), v >= 1000, 'v=' + v);
  // 0/음수는 1로 보정
  assert.equal(W.minPercentRegex(0), W.minPercentRegex(1));
});

// ================================================================ 2. 프리셋 정규식
test('5카+ 프리셋(15등급)은 POE2WAY 실측 5카 1번 정규식 원문과 100% 동일하다', () => {
  assert.equal(W.buildPresetRegex('5카+', '15'), W.POE2WAY_5KA_ORIGINAL);
  // 원문 구성 확인(15등급 / A그룹 4항 / B그룹 3항)
  const t = poeTerms(W.POE2WAY_5KA_ORIGINAL);
  assert.deepEqual(t.pos, [
    '15등급',
    '터 효.*\\+(3[2-9]|[4-9]\\d|\\d{3,})%|터 희.*\\+([5-9]\\d|\\d{3,})%|현 확.*\\+(13[5-9]|1[4-9]\\d|[2-9]\\d\\d)%|규모:.*\\+([4-9]\\d|\\d{3,})%',
    '터 효.*\\+(1[8-9]|[2-9]\\d|\\d{3,})%|현 확.*\\+(1[1-9]\\d|[2-9]\\d\\d)%|터 희.*\\+([7-9]\\d|\\d{3,})%'
  ]);
});

test('프리셋 8종 × 등급 4종: 비어 있지 않고 new RegExp 컴파일 성공, 길이/경고 배지 일치', () => {
  assert.deepEqual(W.PRESETS.map((p) => p.key), ['1카+', '3카+', '4카+', '5카+', '10카+', '20~30카+', '50카+', '100카+']);
  for (const p of W.PRESETS) {
    for (const g of W.GRADES) {
      const out = W.buildPresetRegex(p.key, g.key);
      assert.ok(out.length > 40, p.key + '/' + g.key + ' 길이');
      assert.doesNotThrow(() => new RegExp(out), p.key + '/' + g.key + ' 컴파일');
      const terms = poeTerms(out);
      assert.equal(terms.pos.length, p.groups.length + (g.token ? 1 : 0));
      if (g.token) assert.equal(terms.pos[0], g.token);
      else assert.ok(!/등급"/.test(out));
      // 5대 보상 약칭이 모두 쓰인다(프리셋은 POE2WAY 원문과 같이 효율·몹희·현확·규모 4종, 아이템 희귀도는 커스텀 빌더·실측 규칙에서 사용)
      assert.ok(terms.pos.every((x) => x.length > 0));
      assert.ok(out.includes('터 효.*\\+'));
      assert.ok(out.includes('터 희.*\\+'));
      assert.ok(out.includes('현 확.*\\+'));
      assert.ok(out.includes('규모:.*\\+'));
      const info = W.regexInfo(out);
      assert.equal(info.length, out.length);
      assert.equal(info.warn, out.length > W.LEN_WARN);
      assert.equal(info.limit, 200);
      assert.equal(W.LEN_WARN, 200);
    }
  }
  // 5카+ 15+16등급은 200자 초과 → 경고 배지, 5카+ 15등급(원문)도 길다
  assert.equal(W.regexInfo(W.buildPresetRegex('5카+', '15+16')).warn, true);
  assert.ok(W.buildPresetRegex('5카+', '15+16').startsWith('"1[56]등급"'));
  // 실측/추정 표기
  assert.equal(W.getPreset('5카+').measured, true);
  assert.equal(W.getPreset('5카+').source, '실측');
  for (const k of ['1카+', '3카+', '4카+']) assert.equal(W.getPreset(k).measured, true, k + ' 실측 기반');
  for (const k of ['10카+', '20~30카+', '50카+', '100카+']) {
    assert.equal(W.getPreset(k).measured, false, k + ' 추정');
    assert.equal(W.getPreset(k).source, '추정');
  }
});

test('프리셋 의미 검증: 5카+ 정규식이 실제 경로석 텍스트와 맞는지(등급 포함)', () => {
  const pat = W.buildPresetRegex('5카+', '15+16');
  // 망가진 나침반(효율 54) → A(효율 32+)·B(효율 18+) 만족 → 5카+ 매칭
  assert.equal(poeMatches(pat, COMPASS.text), true);
  // 몽환의 궤적(효율 26·템희 27·현확 85·규모 15) → A 불만족 → 비매칭
  assert.equal(poeMatches(pat, DREAM.text), false);
  // 신비한 진전 → 비매칭
  assert.equal(poeMatches(pat, PROGRESS.text), false);
  // 효율 31 + 나머지 낮음 → A 불만족
  assert.equal(poeMatches(pat, synthWaystone({ efficiency: 31, monsterRarity: 10, itemRarity: 10, waystoneChance: 50, packSize: 10 }).replace('(15등급)', '(15등급)')), false);
  // 효율 32 → 매칭 / 14등급이면 등급 조건에서 탈락
  assert.equal(poeMatches(pat, synthWaystone({ efficiency: 32 })), true);
  assert.equal(poeMatches(pat, synthWaystone({ efficiency: 60 }, { tier: 14 })), false);
  assert.equal(poeMatches(W.buildPresetRegex('5카+', 'all'), synthWaystone({ efficiency: 60 }, { tier: 14 })), true);
  // 규모 40 + 현확 110 → A(규모 40+)·B(현확 110+) 매칭
  assert.equal(poeMatches(pat, synthWaystone({ packSize: 40, waystoneChance: 110 })), true);
  // 규모 40 단독은 B(효율18|현확110|몹희70) 불만족
  assert.equal(poeMatches(pat, synthWaystone({ packSize: 40, efficiency: 5 })), false);
});

test('프리셋 단조성: 상위 프리셋을 만족하면 하위 프리셋도 반드시 만족한다', () => {
  const vals = [0, 8, 10, 12, 15, 18, 20, 22, 24, 27, 30, 32, 36, 40, 42, 46, 50, 55, 60, 66, 70, 76, 80, 90, 100, 110, 120, 130, 140, 150, 160];
  const keys = W.PRESETS.map((p) => p.key);
  // 결정적 의사난수(셔플 없이 격자 일부만) — 5개 축을 cycling 하며 조합
  let checked = 0;
  for (let a = 0; a < vals.length; a++) {
    for (let b = 0; b < vals.length; b += 3) {
      const stats = {
        efficiency: vals[a], monsterRarity: vals[b],
        itemRarity: vals[(a * 3 + b) % vals.length],
        waystoneChance: vals[(a * 5 + b) % vals.length],
        packSize: vals[(a + b * 2) % vals.length]
      };
      for (let i = keys.length - 1; i >= 1; i--) {
        if (W.presetSatisfied(keys[i], stats)) {
          checked++;
          assert.equal(W.presetSatisfied(keys[i - 1], stats), true,
            keys[i] + ' 만족인데 ' + keys[i - 1] + ' 불만족: ' + JSON.stringify(stats));
        }
      }
    }
  }
  assert.ok(checked > 50, '단조성 검사 표본이 충분해야 한다: ' + checked);
});

// ================================================================ 3. 커스텀 옵션 빌더 · 실측 규칙 정규식
test('커스텀 옵션 빌더: AND(모두 만족) / OR(핵심 중 조합) / 등급 / 위험 옵션 제외', () => {
  const andPat = W.buildCustomRegex({
    grade: '15+16', mode: 'and',
    conds: [{ stat: 'efficiency', min: 30 }, { stat: 'monsterRarity', min: 50 }]
  });
  assert.equal(andPat, '"1[56]등급" "터 효.*\\+([3-9]\\d|\\d{3,})%" "터 희.*\\+([5-9]\\d|\\d{3,})%"');
  assert.equal(poeMatches(andPat, synthWaystone({ efficiency: 35, monsterRarity: 60 })), true);
  assert.equal(poeMatches(andPat, synthWaystone({ efficiency: 35, monsterRarity: 40 })), false);

  const anyPat = W.buildCustomRegex({
    grade: 'all', mode: 'any',
    conds: [{ stat: 'efficiency', min: 30 }, { stat: 'monsterRarity', min: 50 }]
  });
  assert.equal(anyPat, '"터 효.*\\+([3-9]\\d|\\d{3,})%|터 희.*\\+([5-9]\\d|\\d{3,})%"');
  assert.equal(poeMatches(anyPat, synthWaystone({ efficiency: 35 })), true);
  assert.equal(poeMatches(anyPat, synthWaystone({ monsterRarity: 50, efficiency: 0 })), true);
  assert.equal(poeMatches(anyPat, synthWaystone({ efficiency: 29, monsterRarity: 49 })), false);

  // 16등급 전용
  assert.ok(W.buildCustomRegex({ grade: '16', mode: 'any', conds: [{ stat: 'packSize', min: 40 }] }).startsWith('"16등급" '));
  // 위험 옵션 제외 토글
  const exPat = W.buildCustomRegex({ grade: '15', mode: 'any', conds: [{ stat: 'packSize', min: 40 }], excludeDanger: true });
  assert.ok(exPat.endsWith(W.EXCLUSION_SUFFIX));
  for (const term of ['!최대.*저항', '!관통', '!생명력.*회복량', '!치명타', '!추가.*투사체', '!쇠약화']) assert.ok(exPat.includes(term), term);
  assert.equal(poeMatches(exPat, synthWaystone({ packSize: 45 }, { mods: ['지역이 원소 약화 저주에 걸림'] })), false);
  assert.equal(poeMatches(exPat, synthWaystone({ packSize: 45 }, { mods: ['지역에 점화 지대 존재'] })), true);
  // 조건 없음 → 빈 문자열, 잘못된 stat 무시, min 보정
  assert.equal(W.buildCustomRegex({ grade: '15', mode: 'and', conds: [] }), '');
  assert.equal(W.buildCustomRegex({ grade: '15', mode: 'any', conds: [{ stat: 'nope', min: 5 }] }), '');
  assert.equal(W.normalizeMin(0), 1);
  assert.equal(W.normalizeMin('9999'), 999);
  assert.equal(W.conditionRegex('itemRarity', 0), '템 희.*\\+([1-9]|\\d{2,})%');
  assert.throws(() => W.conditionRegex('nope', 10));
  assert.throws(() => W.buildPresetRegex('nope', '15'));
  assert.throws(() => W.buildRuleRegex(9999, '15'));
});

test('실측 규칙별 정규식(buildRuleRegex): 조건 AND + 등급 + 위험 옵션 제외', () => {
  const r = ruleByConds([['efficiency', 18], ['monsterRarity', 50]]);
  assert.equal(r.text, '몬스터 효율 18%+ & 몬스터 희귀도 50%+');
  assert.equal(r.p10, 10);
  assert.equal(r.p50, 60);
  const pat = W.buildRuleRegex(r.id, '15+16');
  assert.equal(pat, '"1[56]등급" "터 효.*\\+(1[8-9]|[2-9]\\d|\\d{3,})%" "터 희.*\\+([5-9]\\d|\\d{3,})%"');
  assert.equal(poeMatches(pat, synthWaystone({ efficiency: 18, monsterRarity: 50 })), true);
  assert.equal(poeMatches(pat, synthWaystone({ efficiency: 18, monsterRarity: 45 })), false);
  const ex = W.buildRuleRegex(r.id, '15', { excludeDanger: true });
  assert.ok(ex.startsWith('"15등급" ') && ex.endsWith(' ' + W.EXCLUSION_SUFFIX));
  assert.equal(poeMatches(ex, synthWaystone({ efficiency: 18, monsterRarity: 50 }, { mods: ['몬스터가 피해의 16%를 관통함'] })), false);
  // 모든 실측 규칙이 유효한 정규식으로 생성된다
  for (const rule of W.MEASURED_RULES) {
    const s = W.buildRuleRegex(rule.id, '15+16');
    assert.ok(s.length > 20);
    assert.doesNotThrow(() => new RegExp(s), '#' + rule.id);
  }
});

// ================================================================ 4. 실측 조건표 무결성
test('MEASURED_RULES: 실측 조건표 전문(고유 72개) — 구조·중복·필터', () => {
  assert.ok(W.MEASURED_RULES.length >= 60, '총 개수 ' + W.MEASURED_RULES.length);
  assert.equal(W.MEASURED_RULES.length, 72);
  const seen = new Set();
  W.MEASURED_RULES.forEach((r, i) => {
    assert.equal(r.id, i + 1, 'id 순번');
    assert.ok(r.conds.length >= 1 && r.conds.length <= 4, '#' + r.id + ' 조건 수');
    assert.ok(Number.isInteger(r.p10) && r.p10 >= 1, '#' + r.id + ' p10');
    assert.ok(Number.isInteger(r.p50) && r.p50 >= r.p10, '#' + r.id + ' p50>=p10');
    assert.equal(r.condCount, r.conds.length);
    assert.equal(r.text, r.conds.map((c) => STAT_LABEL[c[0]] + ' ' + c[1] + '%+').join(' & '));
    assert.ok(r.text.includes('%+'));
    r.conds.forEach((c) => { assert.ok(STAT_LABEL[c[0]], '알 수 없는 stat ' + c[0]); assert.ok(c[1] > 0); });
    const sig = JSON.stringify(r.conds.slice().sort());
    assert.equal(seen.has(sig), false, '중복 조건 ' + sig);
    seen.add(sig);
  });
  // 표시 순서: 보통가(p50) 내림차순
  for (let i = 1; i < W.MEASURED_RULES.length; i++) {
    assert.ok(W.MEASURED_RULES[i - 1].p50 >= W.MEASURED_RULES[i].p50, 'p50 정렬');
  }
  // 대표 실측값 몇 개
  const r1 = ruleByConds([['efficiency', 18], ['monsterRarity', 50]]); assert.deepEqual([r1.p10, r1.p50], [10, 60]);
  const r2 = ruleByConds([['monsterRarity', 60], ['waystoneChance', 115]]); assert.deepEqual([r2.p10, r2.p50], [16, 40]);
  const r3 = ruleByConds([['efficiency', 32]]); assert.deepEqual([r3.p10, r3.p50], [3, 18]);
  const r4 = ruleByConds([['efficiency', 30]]); assert.deepEqual([r4.p10, r4.p50], [3, 16]);
  const r5 = ruleByConds([['waystoneChance', 135]]); assert.deepEqual([r5.p10, r5.p50], [4, 13]);
  const r6 = ruleByConds([['monsterRarity', 25], ['itemRarity', 50]]); assert.deepEqual([r6.p10, r6.p50], [1, 4]);
  // filterRules
  assert.equal(W.filterRules('all').length, 72);
  assert.equal(W.filterRules('p10_10').length, 10);
  assert.ok(W.filterRules('p10_10').every((r) => r.p10 >= 10));
  assert.equal(W.filterRules('p50_40').length, 12);
  assert.ok(W.filterRules('p50_40').every((r) => r.p50 >= 40));
  assert.equal(W.filterRules('conds2').length, 28);
  assert.equal(W.filterRules('conds3').length, 35); // 3옵션 28 + 4옵션 7
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0 };
  W.MEASURED_RULES.forEach((r) => { dist[r.condCount]++; });
  assert.deepEqual(dist, { 1: 9, 2: 28, 3: 28, 4: 7 });
  assert.equal(dist[1] + dist[2] + dist[3] + dist[4], 72);
});

// ================================================================ 5. 판별기 — 실제 표본 3장
test('파싱: 망가진 나침반(실제 인게임 Ctrl+Alt+C 표본) 정확도', () => {
  const items = W.analyzeText(COMPASS.text);
  assert.equal(items.length, 1);
  const it = items[0];
  assert.equal(it.name, '망가진 나침반');
  assert.equal(it.tier, 15);
  assert.equal(it.grade, '15등급');
  assert.equal(it.rarity, '희귀');
  assert.equal(it.monsterLevel, 79);
  assert.equal(it.itemLevel, 82);
  assert.equal(it.revives, 0);
  assert.equal(it.corrupted, false);
  assert.deepEqual(it.stats, { efficiency: 54, monsterRarity: null, itemRarity: null, waystoneChance: 75, packSize: 13 });
  assert.equal(it.options.length, 6); // 접두 3 + 접미 3 (변함없는 자는 두 줄짜리 한 옵션)
  assert.equal(it.options[3].name, '- 변함없는 자');
  assert.equal(it.options[3].lines.length, 2);
  assert.ok(it.options[3].text.includes('상태 이상 한계치') && it.options[3].text.includes('기절 한계치'));
});

test('파싱: 몽환의 궤적·신비한 진전 표본 정확도', () => {
  const d = W.parseWaystone(DREAM.text);
  assert.equal(d.name, '몽환의 궤적');
  assert.equal(d.tier, 15);
  assert.equal(d.monsterLevel, 79);
  assert.equal(d.itemLevel, 80);
  assert.equal(d.revives, 0);
  assert.deepEqual(d.stats, { efficiency: 26, monsterRarity: null, itemRarity: 27, waystoneChance: 85, packSize: 15 });
  assert.equal(d.options.length, 6);
  // 꼬리 주석 "— 변경이 불가능한 값" 제거 확인
  assert.equal(d.options[3].text, '지역에 감전 지대 존재');
  assert.equal(d.options[5].text, '지역이 원소 약화 저주에 걸림');

  const p = W.parseWaystone(PROGRESS.text);
  assert.equal(p.name, '신비한 진전');
  assert.equal(p.tier, 15);
  assert.equal(p.monsterLevel, 79);
  assert.equal(p.itemLevel, 80);
  assert.equal(p.revives, 0);
  assert.deepEqual(p.stats, { efficiency: 16, monsterRarity: 23, itemRarity: 21, waystoneChance: 80, packSize: 14 });
  assert.equal(p.options.length, 6);
});

test('위험·주의 옵션 감지: 실제 표본 3장', () => {
  const c = W.parseWaystone(COMPASS.text);
  assert.equal(c.dangers.length, 0, '망가진 나침반: 🔴 위험 없음');
  const cKeys = c.cautions.map((x) => x.key).sort();
  assert.deepEqual(cKeys, ['ailment', 'ailment', 'ground']);
  assert.ok(c.cautions.some((x) => x.text.includes('중독 유발')));
  assert.ok(c.cautions.some((x) => x.text.includes('출혈 유발')));
  assert.ok(c.cautions.some((x) => x.text.includes('점화 지대')));

  const d = W.parseWaystone(DREAM.text);
  assert.equal(d.dangers.length, 1);
  assert.equal(d.dangers[0].key, 'curse');
  assert.ok(d.dangers[0].text.includes('원소 약화'));
  assert.equal(d.dangers[0].option, '- 침식');
  const dKeys = d.cautions.map((x) => x.key).sort();
  assert.deepEqual(dKeys, ['ailment', 'ground', 'monsterRes']);
  assert.ok(d.cautions.some((x) => x.text.includes('원소 저항 +33')));

  const p = W.parseWaystone(PROGRESS.text);
  assert.equal(p.dangers.length, 0);
  const pKeys = p.cautions.map((x) => x.key).sort();
  assert.deepEqual(pKeys, ['curseEffect', 'flask']);
});

test('위험 옵션 키워드 전수: 🔴 6종 · 🟡 6종이 인게임 한글 문구에 반응한다', () => {
  const mods = [
    '플레이어의 최대 원소 저항 8% 감소',
    '몬스터가 플레이어의 원소 저항을 16% 관통',
    '플레이어의 생명력 및 에너지 보호막 회복량 20% 감소',
    '몬스터의 치명타 확률 100% 증가',
    '몬스터가 추가 투사체를 발사함',
    '지역이 시간의 사슬 저주에 걸림'
  ];
  const it = W.parseWaystone(synthWaystone({ efficiency: 10 }, { mods }));
  assert.deepEqual(it.dangers.map((x) => x.key), ['maxres', 'penetration', 'recovery', 'crit', 'proj', 'curse']);
  const cmods = [
    '지역에 냉각 지대 존재', '플레이어의 플라스크 충전량 30% 감소', '몬스터에게 적용되는 저주 효과 40% 감폭',
    '몬스터의 원소 저항 +30%', '플레이어의 재사용 대기시간 회복 20% 감소', '몬스터가 명중 시 19%의 확률로 중독 유발'
  ];
  const it2 = W.parseWaystone(synthWaystone({ efficiency: 10 }, { mods: cmods }));
  assert.equal(it2.dangers.length, 0);
  assert.deepEqual(it2.cautions.map((x) => x.key).sort(), ['ailment', 'cooldown', 'curseEffect', 'flask', 'ground', 'monsterRes']);
});

test('가치 판별: 망가진 나침반(효율 54%) → 실측 eff 32+ 규칙 매칭 · 하한 3카부터 · 보통 18카', () => {
  const it = W.analyzeText(COMPASS.text)[0];
  const j = it.judge;
  assert.equal(j.verdict.matched, true);
  assert.equal(j.verdict.source, 'measured');
  assert.equal(j.verdict.tag, '실측 기준');
  assert.equal(j.verdict.badge, '하한(90% 이상): 3카부터 · 보통(중간가): 18카');
  assert.equal(j.maxP10, 3);
  assert.equal(j.maxP50, 18);
  // 매칭 규칙: eff 32+ (p10 3 / p50 18), eff 30+ (p10 3 / p50 16) — 효율 외 다른 조건은 없음
  assert.deepEqual(j.matched.map((m) => m.text), ['몬스터 효율 32%+', '몬스터 효율 30%+']);
  assert.equal(j.bestByP50.text, '몬스터 효율 32%+');
  assert.equal(j.bestByP10.text, '몬스터 효율 32%+');
  // 근거: 효율 54% 가 32% 를 넘는다는 증거
  const ev = j.bestByP50.evidence[0];
  assert.equal(ev.stat, 'efficiency'); assert.equal(ev.min, 32); assert.equal(ev.value, 54); assert.equal(ev.ok, true);
  // 아쉬운 점: 0% 옵션 + 몹희 50%+ 미달
  assert.ok(j.gaps.some((g) => g.includes('몬스터 희귀도') && g.includes('0%')));
  assert.ok(j.gaps.some((g) => g.includes('몬스터 희귀도 50%+')));
  assert.equal(j.tierNote, null);
});

test('가치 판별: 몽환의 궤적·신비한 진전 → 실측 조건표 미해당 = 1카 미만 (자사용)', () => {
  for (const ex of [DREAM, PROGRESS]) {
    const it = W.analyzeText(ex.text)[0];
    const j = it.judge;
    assert.equal(j.verdict.matched, false, ex.name);
    assert.equal(j.verdict.source, 'none');
    assert.equal(j.verdict.badge, '1카 미만 (자사용)');
    assert.equal(j.verdict.tag, '실측 조건표 미해당');
    assert.equal(j.matched.length, 0);
    assert.equal(j.maxP10, null);
    assert.equal(j.maxP50, null);
  }
  // 몽환의 궤적: 효율 26·템희 27·현확 85 → 아깝게 미달(조건 1개 부족)에 효율 32%+ 등이 잡힌다
  const dj = W.analyzeText(DREAM.text)[0].judge;
  assert.ok(dj.nearMisses.some((n) => n.missing.stat === 'efficiency' && n.missing.min === 32));
  assert.ok(dj.gaps.some((g) => g.includes('몬스터 희귀도') && g.includes('0%')));
  // 신비한 진전: 5대 옵션이 모두 0% 초과 → 0% 항목 없음
  const pj = W.analyzeText(PROGRESS.text)[0].judge;
  assert.equal(pj.zeroStats.length, 0);
});

test('가치 판별: 합성 케이스 — eff18&mr50(하한 10·보통 60), mr60&ws115(하한 16·보통 40), eff30&ir30 등', () => {
  const a = W.gradeWaystone({ stats: { efficiency: 18, monsterRarity: 50 } });
  assert.equal(a.verdict.badge, '하한(90% 이상): 10카부터 · 보통(중간가): 60카');
  assert.equal(a.maxP10, 10); assert.equal(a.maxP50, 60);
  assert.equal(a.bestByP50.text, '몬스터 효율 18%+ & 몬스터 희귀도 50%+');
  assert.ok(a.matched.some((m) => m.text === '몬스터 희귀도 50%+')); // 단독 조건도 함께 매칭

  const b = W.gradeWaystone({ stats: { monsterRarity: 60, waystoneChance: 115 } });
  assert.equal(b.verdict.badge, '하한(90% 이상): 16카부터 · 보통(중간가): 40카');
  assert.equal(b.maxP10, 16); assert.equal(b.maxP50, 40);
  assert.equal(b.bestByP50.text, '몬스터 희귀도 60%+ & 경로석 출현 확률 115%+');
  assert.equal(b.bestByP10.text, '몬스터 희귀도 60%+ & 경로석 출현 확률 115%+');

  const c = W.gradeWaystone({ stats: { efficiency: 30, itemRarity: 30 } });
  assert.equal(c.verdict.badge, '하한(90% 이상): 7카부터 · 보통(중간가): 20카');
  assert.equal(c.bestByP50.text, '몬스터 효율 30%+ & 아이템 희귀도 30%+');

  // 최고 보통가와 최고 하한가가 서로 다른 규칙에서 나올 수 있다
  const d = W.gradeWaystone({ stats: { monsterRarity: 50, waystoneChance: 110, packSize: 20 } });
  assert.equal(d.verdict.badge, '하한(90% 이상): 13카부터 · 보통(중간가): 40카');
  assert.equal(d.maxP50, 40); assert.equal(d.maxP10, 13);
  assert.equal(d.bestByP50.text, '몬스터 희귀도 50%+ & 경로석 출현 확률 110%+');

  // 아무 조건도 없으면 미해당
  const z = W.gradeWaystone({ stats: {} });
  assert.equal(z.verdict.matched, false);
  assert.equal(z.verdict.badge, '1카 미만 (자사용)');
  assert.equal(z.zeroStats.length, 5);
  // 상위 5개 규칙만 top 에 담긴다
  const many = W.gradeWaystone({ stats: { efficiency: 40, monsterRarity: 70, itemRarity: 60, waystoneChance: 140, packSize: 45 } });
  assert.ok(many.matched.length > 5);
  assert.equal(many.top.length, 5);
  assert.deepEqual(many.top.map((m) => m.ruleId), many.matched.slice(0, 5).map((m) => m.ruleId));
  assert.equal(many.verdict.matched, true);
  assert.equal(many.bestByP50.text, '몬스터 효율 18%+ & 몬스터 희귀도 50%+'); // 최고 보통가 60카 규칙
});

// ================================================================ 6. Ctrl+C / Ctrl+Alt+C · 연속 붙여넣기 · 기타
test('Ctrl+C(메타 줄 없음) vs Ctrl+Alt+C(메타 줄 있음) 양쪽 호환', () => {
  const withMeta = COMPASS.text;
  const noMeta = withMeta.split('\n').filter((l) => !/^\{\s*(접두어|접미어)/.test(l)).join('\n');
  assert.notEqual(withMeta, noMeta);
  const a = W.parseWaystone(withMeta), b = W.parseWaystone(noMeta);
  for (const k of ['name', 'tier', 'grade', 'monsterLevel', 'itemLevel', 'revives']) assert.deepEqual(a[k], b[k], k);
  assert.deepEqual(a.stats, b.stats);
  // 옵션 줄 텍스트(줄 단위)와 위험/주의 감지는 동일
  assert.deepEqual(a.options.reduce((acc, o) => acc.concat(o.lines), []), b.options.reduce((acc, o) => acc.concat(o.lines), []));
  assert.deepEqual(a.dangers.map((d) => d.key), b.dangers.map((d) => d.key));
  assert.deepEqual(a.cautions.map((d) => d.key), b.cautions.map((d) => d.key));
  // 메타 줄이 있을 때만 옵션 이름·종류가 잡힌다
  assert.equal(a.options[0].name, '충격적인');
  assert.equal(a.options[0].kind, 'prefix');
  assert.equal(a.options[4].kind, 'suffix');
  assert.equal(b.options.every((o) => o.name === '' && o.kind === ''), true);
  // 판별 결과도 동일
  assert.deepEqual(W.gradeWaystone(a).verdict, W.gradeWaystone(b).verdict);
  // 앞에 공백 들여쓰기가 붙은 채팅 붙여넣기(각 줄 2칸)도 정상 파싱
  const indented = withMeta.split('\n').map((l) => '  ' + l).join('\n');
  assert.deepEqual(W.parseWaystone(indented).stats, a.stats);
  assert.equal(W.parseWaystone(indented).name, '망가진 나침반');
});

test('여러 장 연속 붙여넣기: 아이템 종류: 경로석 기준으로 자동 분리', () => {
  const all = [COMPASS.text, DREAM.text, PROGRESS.text].join('\n\n');
  const items = W.analyzeText(all);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((x) => x.name), ['망가진 나침반', '몽환의 궤적', '신비한 진전']);
  assert.deepEqual(items.map((x) => x.judge.verdict.matched), [true, false, false]);
  assert.equal(items[0].judge.maxP50, 18);
  // 같은 3장을 메타 줄 없는 Ctrl+C 버전으로 이어 붙여도 3장
  const stripped = [COMPASS.text, DREAM.text, PROGRESS.text].map((t) => t.split('\n').filter((l) => !/^\{/.test(l)).join('\n')).join('\n');
  assert.deepEqual(W.analyzeText(stripped).map((x) => x.name), ['망가진 나침반', '몽환의 궤적', '신비한 진전']);
  // 잡다한 머리말/빈 줄이 섞여도 경로석 블록만 추출
  assert.equal(W.analyzeText('이건 그냥 텍스트\n\n' + DREAM.text + '\n끝').length, 1);
  // 경로석이 아닌 텍스트
  assert.equal(W.analyzeText('아무것도 아님').length, 0);
  assert.equal(W.analyzeText('').length, 0);
});

test('타락 줄 감지 · 15등급 미만 참고 안내 · 16등급', () => {
  const corrupted = COMPASS.text.replace('경로석 (15등급)', '경로석 (15등급)\n타락');
  const it = W.parseWaystone(corrupted);
  assert.equal(it.corrupted, true);
  assert.equal(it.tier, 15);
  // 16등급·14등급
  assert.equal(W.parseWaystone(COMPASS.text.replace('(15등급)', '(16등급)')).tier, 16);
  const low = W.analyzeText(COMPASS.text.replace('(15등급)', '(14등급)'))[0];
  assert.equal(low.tier, 14);
  assert.match(low.judge.tierNote, /14등급/);
  assert.equal(W.analyzeText(COMPASS.text)[0].judge.tierNote, null);
});

test('표본 데이터 자체 검증: EXAMPLES 3장은 waystone.js 안의 실제 인게임 표본과 일치', () => {
  assert.deepEqual(W.EXAMPLES.map((e) => e.name), ['망가진 나침반', '몽환의 궤적', '신비한 진전']);
  for (const ex of W.EXAMPLES) {
    assert.ok(ex.text.includes('아이템 종류: 경로석'));
    assert.ok(ex.text.includes('경로석 (15등급)'));
    assert.ok(ex.text.includes('지도 장치에서 사용하면'));
    assert.equal(W.analyzeText(ex.text).length, 1);
  }
  assert.ok(COMPASS.text.includes('몬스터 효율: +54%'));
  assert.ok(DREAM.text.includes('경로석 출현 확률: +85%'));
  assert.ok(PROGRESS.text.includes('몬스터 희귀도: +23%'));
});
